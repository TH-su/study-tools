// 冒険モードの対戦「素数スピード」の中身。1つの数を自分とコンピュータで取り合う。
// 画面・保存・時計・タイマー・Math.random には触らない。時刻 t（ms・進むだけの時計）は出来事に付いて来る。
// 状態は JSON にできる値だけで、渡された状態は書き換えない。同じ種と同じ出来事の列なら必ず同じ結果になる。
// 最後の引数 deps は試験で core を差し替えるための口。ふだんは省く（window.ADV_CORE か ./adventure-core.js を使う）。
// deps に ownNumbers: true を付けると、どの相手でも deps の genQuestion の数が出る（試験で数を決め打ちにする時）。
//
// ■ 公開する物
// RIVALS[0..7]  {base, jitter, miss, dMin, dMax, hints}  反応の基準ms・ばらつき・おてつきの率・出る数の段の幅・体の印（つの・しっぽ・星）を出す相手か
// ONI_BASE[0..7]  強さ「鬼」の時の、相手ごとの反応の基準ms（どの相手も「つよめ」の 0.75倍より速い。1人目の鬼は「つよめ」の4〜5人目なみ）
// GOAL / LIMIT_MS{vs,solo} / COUNT_MS / RESUME_COUNT_MS / GAP_MS / FREEZE_MS / GRACE_MS / MIN_REACTION_MS / MISS_GIFT_EVERY / MISS_GIFT / DOUBLE_TAP_MS / PAUSE_FREE / PAUSE_COST   決まりの値
//   PAUSE_FREE       「とめる」が、ただで使える回数（1）。次からは、止めるたびに相手に PAUSE_COST こ（2）入る（ひとりの時は、自分の分が減る。0より下がらない）。
//                    数を見て止め、かんたんな数が出るまで引き直すのを防ぐため。はじめの秒読み（まだ数を見ていない）で止めた分は数えない
//   RESUME_COUNT_MS  「とめる」から戻った後の秒読み。止めた時の数は捨て、秒読みの後に新しい数を出す（止めている間に考えた答えは使えない）
//   MISS_GIFT_EVERY  いつも 1。おてつき1回ごとに、おてつきした側のかけら1こが相手にわたる（自分−1・相手＋1。コンピュータも同じ）。
//                    自分が0この時は、0のまま相手だけ＋1。ひとりの時は、自分の1こが減るだけ（0より下がらない）
//   MISS_GIFT        おてつき1回で動くこ数（いつも 1）。画面の説明の文が読む。絵は1こずつ動く前提
//   GRACE_MS         相手が取って数が変わってからこの間は、「前の数なら正しかった手」を見のがす。自分で取った直後は見のがさない
//   DOUBLE_TAP_MS    自分で取ってからこの間（ちょうどを含む）の同じキーは、今の数で正しくても、点にも罰にもしない（指のふるえ・二重の反応よけ）
// 出る数には、同じ素数で3回以上続けて割れる数（8・24・54 など）は無い。7・8人目（ひとりの段7・8）は core の問題から、左のキーから順に押すだけで得をする数（36・60 など）も除いて出す
// 1〜6人目（ひとりの段1〜6）は、EVEN_MIX の割合で出す（キーと「素数だ！」を決まった順に押すだけでは勝てない）
//
// speedInit({mode:'vs', rival:0..7, strength:'easy'|'normal'|'hard'|'oni', seed}, deps?) → state
// speedInit({mode:'solo', level:1..8, seed}, deps?) → state      phase は count（start が来るまで時間は進まない）
//
// speedStep(state, event, deps?) → {state, fx:[…], cpu:'replan'|null}
//   event  {type:'start'|'tick'|'pause'|'resume', t}
//          {type:'tap', t, who:'me'|'cpu', p, step}   素数のキー p を押した
//          {type:'declare', t, who:'me'|'cpu', step}  「素数だ！」
//          step は「押した時に見えていた数の番号」＝ speedView(…).step（CPU の手は plan.step）
//   phase  count 秒読み → play ⇄ gap 次の数までの間 ／ paused 止め ／ done 終わり
//          時間で変わる物（秒読みの終わり・次の数・打ち切り）は tick が届いた時に動く
//          resume の後は count（はじめの秒読みの途中で止めた時は、その続き）。残り時間と おてつきの休みは、次の数が出るまで減らない
//   cpu    'replan' の時は、予約してある CPU の手を捨てて speedCpuPlan を呼び直す。null の時は予約に触らない
//
// fx の種類（起きた順）
//   {type:'count', n}                             秒読みの数字が n になった（3・2・1）
//   {type:'number', n, step}                      新しい数が出た
//   {type:'take', who, by, p, rem, point, step}   かけらを1こ取った。by は 'tap'|'declare'、p は取った素数、rem は残り、point は取った人の点
//   {type:'clear', who, n}                        数 n を割り切った（最後の1こを取ったのが who）
//   {type:'miss', who, by, p, rem}                おてつき。by が 'declare' の時 p は null
//   {type:'gift', to:'you'|'cpu'|'none', taken}   おてつきの罰（miss のすぐ後）。to に1こ渡った。'none' はひとりの時で、1こ くだけて消える
//                                                 taken は、おてつきした側の持ち分から実際に1こ減ったか（0この時は false）。渡して10こになれば続けて done。延長の間は無い
//   {type:'overtime'}                             90秒で同点。次の1こを取った方の勝ち
//   {type:'pauseCost', to:'cpu'|'none', n}        PAUSE_FREE 回をこえて止めた分（pause のすぐ前）。'cpu' は相手に n こ入った（10こまで）。'none' はひとりの時で、
//                                                 自分の n こが減った（0この時は 0）。相手が10こになった時と延長の間は、止まらずに done が続く（pause は出ない）
//   {type:'pause'} / {type:'resume'}              resume のすぐ後に count（2・1）が続く
//   {type:'done'}                                 終わり。中身は speedResult で読む
//   罰なしで捨てた手（古い番号・相手が取って 250ms の間の「前の数なら正しかった手」・自分で取って 80ms の間の同じキー・おてつきの間）は fx を出さない
//
// speedCpuPlan(state, deps?) → {delay, action:{type:'tap',p}|{type:'declare'}, step} | null
//   反応 ＝ 基準ms × 素数の倍率 × 強さ（easy 1.3・normal 1.0・hard 0.8）× 手かげん × ばらつき（最小 350ms）
//   鬼（oni）は、基準が ONI_BASE、おてつきなし、ばらつきは相手の値の半分。出る数とキーは、ほかの強さと同じ
//   手かげん（hard・oni では無し）は、コンピュータが3こ以上リードで 1.15、5こ以上で 1.3
//   素数の倍率は、いちばん小さい割れる素数が 2・5 → 0.7／3 → 1.0／7 → 1.8／11 → 2.2／13以上 → 2.6。
//   残りが素数の時は 2.6（ただし残りが 2・3・5・7 なら、その素数の倍率のまま）
//   delay は state の最後の出来事の時刻からの ms。speedStep のすぐ後に呼ぶ。打つ手が無い時（play 以外・solo）は null＝何も予約しない
//
// speedView(state, t) → {mode, rival, phase, hidden, n, rem, step, keys, me, cpu, freeze:{me,cpu}, timeLeft, overtime, countdown, pauseCosts}
//   hidden が true の間（秒読み・止め）は数を出さない（n・rem は null）。freeze・timeLeft は ms。countdown は 3・2・1、秒読みでない時は 0
//   pauseCosts は、つぎに止めると PAUSE_COST こ動くか（止めている画面の「つぎに とめると…」に使う）
//   rival は RIVALS の番号（solo では level−1）
//
// speedResult(state) → vs {done, won, me, cpu, margin, stars, timeUp, advice, ms} ／ solo {done, shards, ms}
//   ms は対戦していた時間（整数。次の数までの間は含み、秒読みと止めていた時間は除く）。speedEnd.ms にそのまま渡す
//   margin は me−cpu（負けはマイナス）。timeUp は90秒の打ち切り（延長を含む）で決まった時 true
//   advice は 'easier'（4こ以上の差で負けた）・'harder'（6こ以上の差で勝った）・null。今の強さは見ない
//
// suggestStrength(record) → 'easy'|'normal'|'hard'   勧める強さ。record は state.speed.rivals[i]（まだ無ければ undefined でよい）
//   勝ちが無い → easy ／ やさしめで勝った（どの強さで勝ったか分からない時も）→ normal ／ ふつう以上で勝った → hard（oni は勧めない）
//
// speedXp({mode, rival, shards, won, firstWin, replayHalf, strength}) → 経験値（整数）。vs は勝った時だけで、負けは 0
//   strength が 'oni' の時は、同じ式の 1.5倍（初勝利の 50 も掛ける前に足す）。replayHalf はほかの強さと同じ半分（端数は切り捨て）。
//     鬼には★が無いので、いつ半分にするかは勝った回数で決める（state の ONI_HALF_WINS）
(function (root) {
  'use strict';

  const GOAL = 10;
  const LIMIT_MS = Object.freeze({ vs: 90000, solo: 60000 });
  const COUNT_MS = 3000;
  const RESUME_COUNT_MS = 1500;
  const GAP_MS = 800;
  const FREEZE_MS = 1000;
  const GRACE_MS = 250;
  const MIN_REACTION_MS = 350;
  const DOUBLE_TAP_MS = 80;
  const MISS_GIFT_EVERY = 1;   // おてつき何回ごとに罰のかけらが動くか（画面の説明が読む。中身は1回ごとだけ）
  const MISS_GIFT = 1;         // その時に動くこ数
  const PAUSE_FREE = 1, PAUSE_COST = 2;
  const SOLO_XP_MAX = 60;

  const RIVALS = Object.freeze([
    { base: 4200, jitter: 0.30, miss: 0.12, dMin: 1, dMax: 2, hints: true },
    { base: 3300, jitter: 0.28, miss: 0.105, dMin: 2, dMax: 3, hints: true },
    { base: 2650, jitter: 0.26, miss: 0.09, dMin: 2, dMax: 4, hints: false },
    { base: 2200, jitter: 0.24, miss: 0.075, dMin: 3, dMax: 5, hints: false },
    { base: 1870, jitter: 0.21, miss: 0.06, dMin: 4, dMax: 6, hints: false },
    { base: 1630, jitter: 0.18, miss: 0.045, dMin: 5, dMax: 7, hints: false },
    { base: 1440, jitter: 0.15, miss: 0.03, dMin: 6, dMax: 8, hints: false },
    { base: 1290, jitter: 0.12, miss: 0.02, dMin: 7, dMax: 9, hints: false },
  ].map(Object.freeze));
  const STRENGTH = Object.freeze({ easy: 1.3, normal: 1.0, hard: 0.8, oni: 1.0 });
  // 強さ「鬼」の時の、相手ごとの反応の基準ms（base の代わり）。どの相手も「つよめ」の 0.75倍より速い。前の方の相手ほど差を大きくして、1人目から わり算の要る相手にする。勝率は tests/hard-rates.mjs の表で確かめる
  const ONI_BASE = Object.freeze([1600, 1560, 1380, 1220, 1080, 960, 860, 774]);
  const ONI_XP_MUL = 1.5;
  // 人が解く時の手間に合わせた、反応の倍率（いちばん小さい割れる素数で決める）
  const FACTOR_WEIGHT = Object.freeze({ 2: 0.7, 3: 1.0, 5: 0.7, 7: 1.8, 11: 2.2 });
  const HARD_WEIGHT = 2.6;   // 13以上と、残りが素数の時
  const EASY_PRIME_MAX = 7;  // ここまでの素数は、残りがその数だけになっても見てすぐ分かる
  // 手かげん。コンピュータのリードがこの数以上なら、考える時間をのばす（大きいリードから見る・つよめでは使わない）
  const MERCY = Object.freeze([[5, 1.3], [3, 1.15]]);
  // 1〜6人目（ひとりの段1〜6）に出す数。素数 27%・同じ素数2つの積 48%・3つの積 18%・ちがう素数2つの積 7% で、それぞれの中はどの数も同じ割合。
  // キーが少ない相手に 6・10・30 のような数が多いと、数を見ずに「2→3→5→素数だ！」と順に押すだけで取り切れて勝てる。
  // どのキーも「素数だ！」も同じくらい外れやすくして、決まった順に押すと おてつきで負けるようにする。割合は、短い並びの総当たりで測って決めた
  // cap は数の上限、use は積に使ういちばん大きい素数。素数の生き物は、キーより大きく cap の半分まで（キーで割れるか試せば素数と分かる大きさ）
  const EVEN_MIX = Object.freeze({ prime: 0.27, square: 0.48, triple: 0.18, pair: 0.07 });
  const EVEN_BANDS = Object.freeze([{ cap: 100, use: 7 }, { cap: 200, use: 7 }, { cap: 400, use: 11 }, { cap: 400, use: 13 }, { cap: 700, use: 13 }, { cap: 1000, use: 17 }].map(Object.freeze));
  const REDRAW_MAX = 200;    // 出さない数に当たった時の引き直しの上限

  // 読み込む順番に縛られないよう、core は呼ばれた時に探す
  function core(deps) {
    if (deps) return deps;
    if (root && root.ADV_CORE) return root.ADV_CORE;
    if (typeof require === 'function') return require('./adventure-core.js');
    throw new Error('adventure-core.js が読み込まれていません');
  }

  /* ---------- 乱数 ---------- */
  // 途中の状態を持たず、種と通し番号から毎回作る。出る数と CPU の手は別の列にして、CPU の手番の数で出る数が変わらないようにする
  const QUESTION = 1, CPU = 2;
  function rngFor(seed, stream, no, C) {
    let h = Math.imul(seed ^ Math.imul(stream, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(no, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return C.makeRng((h ^ (h >>> 13)) >>> 0);
  }
  const pick = (list, rng) => list[Math.floor(rng() * list.length)];

  /* ---------- 始まり ---------- */
  // 保存の鍵から来た文字の番号（'3'）をそのまま通すと、経験値の rival+1 が '31' になる
  function needRival(i) {
    if (!Number.isInteger(i) || !RIVALS[i]) throw new RangeError(`相手の番号か段が正しくない: ${i}`);
  }
  function speedInit(opts, deps) {
    const { mode, seed, strength = 'normal' } = opts;
    if (mode !== 'vs' && mode !== 'solo') throw new RangeError(`mode が正しくない: ${mode}`);
    const rival = mode === 'vs' ? opts.rival : opts.level - 1;
    needRival(rival);
    if (typeof STRENGTH[strength] !== 'number') throw new RangeError(`strength が正しくない: ${strength}`);
    if (!Number.isInteger(seed)) throw new RangeError(`seed が整数でない: ${seed}`);
    return {
      mode, rival, strength, seed,
      keys: core(deps).pfKeysFor(RIVALS[rival].dMax).slice(),
      phase: 'count',
      resumeTo: null,      // 止めた時の phase
      t: null,             // 最後の出来事の時刻。null は start の前
      phaseEndsAt: null,   // 秒読みの終わり・次の数が出る時刻
      deadline: null,
      overtime: false,
      countShown: 0,
      questionNo: 0,
      n: null, rem: null,
      lastTake: null,      // 今の残りにした手 {who, p, from（割られる前の残り）}。新しい数が出た時は null
      step: 0, stepAt: 0,  // 数の番号と、その数になった時刻
      points: { me: 0, cpu: 0 },
      freeAt: { me: 0, cpu: 0 },   // この時刻から手が打てる
      pauses: 0,           // 数を見てから止めた回数
      cpuTurn: 0, cpuFrom: 0,      // CPU の手番の番号と、考え始める時刻
    };
  }

  /* ---------- 状態を進める部品（s は speedStep が作った写しなので書き換えてよい） ---------- */
  // 手番の番号を進めるので、おてつきの後に同じ乱数で同じまちがいを繰り返さない
  function giveCpuTurn(s) {
    if (s.mode !== 'vs') return null;
    s.cpuTurn++;
    s.cpuFrom = Math.max(s.t, s.freeAt.cpu);
    return 'replan';
  }
  function changeStep(s) {
    s.step++;
    s.stepAt = s.t;
    return giveCpuTurn(s);
  }
  function showCount(s, fx) {
    const n = countdownAt(s, s.t);
    if (n === s.countShown) return;
    s.countShown = n;
    fx.push({ type: 'count', n });
  }
  // 同じ素数で3回以上続けて割れる数は、同じキーの連打で取れるので出さない
  function hasTriple(n, C) {
    for (let rem = n; rem > 1;) {
      const p = C.smallestFactor(rem);
      if (n % (p * p * p) === 0) return true;
      while (rem % p === 0) rem /= p;
    }
    return false;
  }
  // 数を見ずにキーを左から順に押した時に、差し引きで増える数（当たれば続けて押す・外れれば1こ減る）
  function blindGain(n, keys) {
    let rem = n, gain = 0;
    for (const p of keys) {
      while (rem % p === 0) { rem /= p; gain++; }
      if (rem === 1) break;
      gain--;
    }
    return gain;
  }
  // 連打で取れてしまう数（7・8人目の数のふるい）
  const mashable = (s, n, C) => hasTriple(n, C) || (s.rival >= EVEN_BANDS.length && blindGain(n, s.keys) > 0);
  // 1〜6人目に出す数を、種類ごとに並べた表。中身は相手とキーだけで決まるので、1度作ったら使い回す
  const evenPools = {};
  function evenPool(rival, keys, C) {
    const id = `${rival}:${keys.join()}`;
    if (evenPools[id]) return evenPools[id];
    const { cap, use } = EVEN_BANDS[rival], pool = { prime: [], square: [], triple: [], pair: [] };
    for (let n = 2; n <= cap; n++) {
      const factors = [];
      for (let rem = n; rem > 1; rem /= factors[factors.length - 1]) factors.push(C.smallestFactor(rem));
      const count = factors.length, big = factors[count - 1];
      if (count === 1) { if (n > keys[keys.length - 1] && n <= cap / 2) pool.prime.push(n); }
      else if (big > use || count > 3 || hasTriple(n, C)) continue;
      else if (count === 3) pool.triple.push(n);
      else pool[factors[0] === big ? 'square' : 'pair'].push(n);
    }
    return (evenPools[id] = pool);
  }
  function evenNumber(s, rng, C) {
    const pool = evenPool(s.rival, s.keys, C), kinds = Object.keys(EVEN_MIX);
    let x = rng(), i = 0;
    while (i < kinds.length - 1 && x >= EVEN_MIX[kinds[i]]) x -= EVEN_MIX[kinds[i++]];
    return pick(pool[kinds[i]], rng);
  }
  function bandNumber(s, rng, C) {
    const { dMin, dMax } = RIVALS[s.rival];
    return C.genQuestion('pf', dMin + Math.floor(rng() * (dMax - dMin + 1)), rng, {}).n;
  }
  function nextNumber(s, fx, C) {
    const even = s.rival < EVEN_BANDS.length && !C.ownNumbers;
    const rng = rngFor(s.seed, QUESTION, ++s.questionNo, C);
    let n;
    // 同じ数が続くと、数が変わったことに気づけない
    for (let i = 0; i < REDRAW_MAX; i++) {
      n = even ? evenNumber(s, rng, C) : bandNumber(s, rng, C);
      if (n !== s.n && (even || !mashable(s, n, C))) break;
    }
    s.n = s.rem = n;
    s.lastTake = null;
    s.phase = 'play';
    s.phaseEndsAt = null;
    const cpu = changeStep(s);
    fx.push({ type: 'number', n, step: s.step });
    return cpu;
  }
  // 先の時刻も過ぎた時刻も、同じだけ後ろへずらす（その間の時間は無かったことになる）
  function shift(s, ms) {
    for (const key of ['phaseEndsAt', 'deadline']) if (s[key] !== null) s[key] += ms;
    s.stepAt += ms;
    s.freeAt.me += ms;
    s.freeAt.cpu += ms;
  }
  function finish(s, fx) {
    s.phase = 'done';
    s.phaseEndsAt = null;
    fx.push({ type: 'done' });
  }
  // 時間で起きる変化。どれも「届いた tick の時刻」から数える（遅れた tick で、見えていない間の時間を引かない）
  function passTime(s, fx, C) {
    if (s.phase === 'count') {
      if (s.t < s.phaseEndsAt) { showCount(s, fx); return null; }
      if (s.deadline === null) s.deadline = s.t + LIMIT_MS[s.mode];
      else shift(s, s.t - s.phaseEndsAt);   // 止めた後の秒読み。遅れて届いた tick の分も、残り時間から引かない
      return nextNumber(s, fx, C);
    }
    if (!s.overtime && s.t >= s.deadline) {
      if (s.mode === 'solo' || s.points.me !== s.points.cpu) { finish(s, fx); return null; }
      s.overtime = true;
      fx.push({ type: 'overtime' });
    }
    return s.phase === 'gap' && s.t >= s.phaseEndsAt ? nextNumber(s, fx, C) : null;
  }

  /* ---------- 手 ---------- */
  function takeShard(s, fx, ev, p) {
    s.lastTake = { who: ev.who, p, from: s.rem };
    s.rem /= p;
    const point = ++s.points[ev.who];
    const cpu = changeStep(s);
    fx.push({ type: 'take', who: ev.who, by: ev.type, p, rem: s.rem, point, step: s.step });
    if (s.rem === 1) {
      fx.push({ type: 'clear', who: ev.who, n: s.n });
      s.phase = 'gap';
      s.phaseEndsAt = s.t + GAP_MS;
    }
    if (s.overtime || (s.mode === 'vs' && point >= GOAL)) finish(s, fx);
    return cpu;
  }
  // おてつきの罰のかけら。ひとりの時は相手がいないので、減るだけ。延長は「次の1こを取った方の勝ち」なので、おてつきでは決めない
  function giveShard(s, fx, from) {
    if (s.overtime) return;
    const taken = s.points[from] > 0;
    if (taken) s.points[from] -= MISS_GIFT;
    if (s.mode === 'solo') {
      fx.push({ type: 'gift', to: 'none', taken });
      return;
    }
    const to = from === 'me' ? 'cpu' : 'me';
    s.points[to] += MISS_GIFT;
    fx.push({ type: 'gift', to: to === 'me' ? 'you' : 'cpu', taken });
    if (s.points[to] >= GOAL) finish(s, fx);
  }
  const isRight = (ev, rem, C) => (ev.type === 'tap' ? rem % ev.p === 0 : C.isPrime(rem));
  function playHand(s, fx, ev, C) {
    if (ev.step !== s.step) return null;
    // CPU の手が効かなかった時は必ず次の手番を渡す（渡さないと CPU が止まったままになる）
    const passed = () => (ev.who === 'cpu' ? giveCpuTurn(s) : null);
    if (s.t < s.freeAt[ev.who]) return passed();
    if (ev.type === 'tap' && !s.keys.includes(ev.p)) return passed();
    const last = s.lastTake, since = s.t - s.stepAt;
    if (last && last.who === ev.who && ev.type === 'tap' && ev.p === last.p && since <= DOUBLE_TAP_MS) return passed();
    if (isRight(ev, s.rem, C)) return takeShard(s, fx, ev, ev.type === 'tap' ? ev.p : s.rem);
    // 相手が取ったのと入れちがいに押した手（前の数なら正しかった手）だけは見のがす
    if (last && last.who !== ev.who && since < GRACE_MS && isRight(ev, last.from, C)) return passed();
    s.freeAt[ev.who] = s.t + FREEZE_MS;
    fx.push({ type: 'miss', who: ev.who, by: ev.type, p: ev.type === 'tap' ? ev.p : null, rem: s.rem });
    giveShard(s, fx, ev.who);
    // 渡して決着した時は、予約してある CPU の手を捨てさせる
    return s.phase === 'done' ? giveCpuTurn(s) : passed();
  }

  /* ---------- 出来事 ---------- */
  function begin(s, fx) {
    s.phaseEndsAt = s.t + COUNT_MS;
    showCount(s, fx);
    return null;
  }
  function payForPause(s, fx) {
    if (s.mode === 'solo') {
      const n = Math.min(PAUSE_COST, s.points.me);
      s.points.me -= n;
      fx.push({ type: 'pauseCost', to: 'none', n });
      return;
    }
    const n = Math.min(PAUSE_COST, GOAL - s.points.cpu);
    s.points.cpu += n;
    fx.push({ type: 'pauseCost', to: 'cpu', n });
    if (!s.overtime && s.points.cpu < GOAL) return;
    if (s.phase === 'count') shift(s, s.t - s.phaseEndsAt);   // 秒読みの残りの分を、対戦していた時間から引かない
    finish(s, fx);
  }
  function pause(s, fx) {
    if (s.deadline !== null && ++s.pauses > PAUSE_FREE) payForPause(s, fx);
    if (s.phase === 'done') return giveCpuTurn(s);
    s.resumeTo = s.phase;
    s.phase = 'paused';
    fx.push({ type: 'pause' });
    return null;
  }
  // 止める前の数は捨て、秒読みから始める（止めている間に考えた答えを使えないように）。コンピュータも新しい数から考え直す
  function resume(s, fx, pausedAt) {
    shift(s, s.t - pausedAt);
    fx.push({ type: 'resume' });
    if (s.resumeTo !== 'count') {
      shift(s, RESUME_COUNT_MS);
      s.phaseEndsAt = s.t + RESUME_COUNT_MS;
      s.countShown = 0;
    }
    s.phase = 'count';
    s.resumeTo = null;
    showCount(s, fx);
    return s.mode === 'vs' ? 'replan' : null;
  }
  function accepts(state, type) {
    const { phase } = state;
    const started = state.t !== null;
    switch (type) {
      case 'start': return !started;
      case 'tap': case 'declare': return phase === 'play';
      case 'resume': return phase === 'paused';
      case 'tick': case 'pause': return started && phase !== 'paused' && phase !== 'done';
      default: throw new RangeError(`知らない出来事: ${type}`);
    }
  }
  function speedStep(state, ev, deps) {
    if (!Number.isFinite(ev.t)) throw new RangeError(`出来事の時刻 t が数でない: ${ev.t}`);
    const isHand = ev.type === 'tap' || ev.type === 'declare';
    if (isHand && ev.who !== 'me' && ev.who !== 'cpu') throw new RangeError(`who が正しくない: ${ev.who}`);
    if (!accepts(state, ev.type)) return { state, fx: [], cpu: null };

    const C = core(deps), fx = [];
    const s = { ...state, points: { ...state.points }, freeAt: { ...state.freeAt } };
    s.t = state.t === null ? ev.t : Math.max(state.t, ev.t);
    let cpu;
    if (ev.type === 'start') cpu = begin(s, fx);
    else if (ev.type === 'pause') cpu = pause(s, fx);
    else if (ev.type === 'resume') cpu = resume(s, fx, state.t);
    else {
      cpu = passTime(s, fx, C);
      if (isHand && s.phase === 'play') cpu = playHand(s, fx, ev, C) || cpu;
    }
    return { state: s, fx, cpu };
  }

  /* ---------- CPU の手 ---------- */
  function wrongHand(s, rng) {
    const wrong = s.keys.filter(p => s.rem % p !== 0);
    // どのキーでも割れる数（30 など）では、早すぎる「素数だ！」がまちがいになる
    return wrong.length ? { type: 'tap', p: pick(wrong, rng) } : { type: 'declare' };
  }
  function mercy(s) {
    if (s.strength === 'hard' || s.strength === 'oni') return 1;
    const row = MERCY.find(([lead]) => s.points.cpu - s.points.me >= lead);
    return row ? row[1] : 1;
  }
  // 鬼は、おてつきをせず、ばらつきが半分で、反応の基準が専用の表になる。出る数とキーは同じ
  function opponentOf(s) {
    const rival = RIVALS[s.rival];
    return s.strength === 'oni' ? { base: ONI_BASE[s.rival], jitter: rival.jitter / 2, miss: 0 } : rival;
  }
  function speedCpuPlan(s, deps) {
    if (s.mode !== 'vs' || s.phase !== 'play') return null;
    const C = core(deps), rival = opponentOf(s);
    const rng = rngFor(s.seed, CPU, s.cpuTurn, C);
    const prime = C.isPrime(s.rem);
    const p = C.smallestFactor(s.rem);
    const weight = prime && p > EASY_PRIME_MAX ? HARD_WEIGHT : FACTOR_WEIGHT[p] || HARD_WEIGHT;
    const wobble = 1 + (rng() * 2 - 1) * rival.jitter;
    const reaction = Math.max(MIN_REACTION_MS, rival.base * weight * STRENGTH[s.strength] * mercy(s) * wobble);
    const right = prime ? { type: 'declare' } : { type: 'tap', p };
    return {
      delay: Math.max(MIN_REACTION_MS, Math.round(s.cpuFrom + reaction - s.t)),
      action: rng() < rival.miss ? wrongHand(s, rng) : right,
      step: s.step,
    };
  }

  /* ---------- 画面が読む物 ---------- */
  function countdownAt(s, t) {
    return Math.max(1, Math.ceil((s.phaseEndsAt - t) / 1000));
  }
  // 残り時間などを数える時の時刻。止めた後の秒読みの間は、数が出る時刻で止めておく
  const playClock = (s, now) => (s.deadline !== null && (s.phase === 'count' || s.resumeTo === 'count') ? s.phaseEndsAt : now);
  function speedView(s, t) {
    const phase = s.phase === 'paused' ? s.resumeTo : s.phase;
    const now = s.phase === 'paused' || s.phase === 'done' ? s.t : t;   // 止め・終わりの間は時計を進めない
    const hidden = s.phase === 'paused' || s.phase === 'count';
    const left = at => Math.max(0, at - playClock(s, now));
    let countdown = 0;
    if (phase === 'count') countdown = s.t === null ? COUNT_MS / 1000 : countdownAt(s, now);
    return {
      mode: s.mode, rival: s.rival, phase: s.phase, hidden,
      n: hidden ? null : s.n,
      rem: hidden ? null : s.rem,
      step: s.step,
      keys: s.keys,
      me: s.points.me, cpu: s.points.cpu,
      freeze: { me: s.t === null ? 0 : left(s.freeAt.me), cpu: s.t === null ? 0 : left(s.freeAt.cpu) },
      timeLeft: s.deadline === null ? LIMIT_MS[s.mode] : left(s.deadline),
      overtime: s.overtime,
      countdown,
      pauseCosts: s.pauses >= PAUSE_FREE,
    };
  }

  /* ---------- 結果と経験値 ---------- */
  function speedResult(s) {
    const done = s.phase === 'done';
    const { me, cpu } = s.points;
    // 期限は止めた時間ぶん後ろへずれているので、期限から逆算すると止めていた時間が除かれる
    const ms = s.deadline === null ? 0 : Math.round(playClock(s, s.t) - (s.deadline - LIMIT_MS[s.mode]));
    if (s.mode === 'solo') return { done, shards: me, ms };
    const margin = me - cpu;
    const won = done && margin > 0;
    const stars = !won ? 0 : margin >= 5 ? 3 : margin >= 2 ? 2 : 1;
    return { done, won, me, cpu, margin, stars, timeUp: done && s.t >= s.deadline, advice: done ? adviceFor(margin) : null, ms };
  }
  function adviceFor(margin) {
    if (margin <= -4) return 'easier';
    return margin >= 6 ? 'harder' : null;
  }
  function suggestStrength(record) {
    if (!record || !(record.wins > 0)) return 'easy';
    return record.beat === 'normal' || record.beat === 'hard' ? 'hard' : 'normal';
  }
  function speedXp({ mode, rival, shards, won, firstWin, replayHalf, strength }) {
    if (mode === 'solo') return Math.min(SOLO_XP_MAX, shards * 2);
    needRival(rival);
    if (!won) return 0;   // 負けても入ると、数を見ない連打だけでレベルが上がる
    const total = shards * (4 + 2 * (rival + 1)) + 30 + (firstWin ? 50 : 0);
    return Math.floor(total * (strength === 'oni' ? ONI_XP_MUL : 1) * (replayHalf ? 0.5 : 1));
  }

  const api = {
    RIVALS, ONI_BASE, GOAL, LIMIT_MS, COUNT_MS, RESUME_COUNT_MS, GAP_MS, FREEZE_MS, GRACE_MS, MIN_REACTION_MS, MISS_GIFT_EVERY, MISS_GIFT, DOUBLE_TAP_MS, PAUSE_FREE, PAUSE_COST,
    speedInit, speedStep, speedCpuPlan, speedView, speedResult, suggestStrength, speedXp,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_SPEED = api;
})(typeof window !== 'undefined' ? window : null);
