// 冒険モードの対戦「素数スピード」の中身。1つの数を自分とコンピュータで取り合う。
// 画面・保存・時計・タイマー・Math.random には触らない。時刻 t（ms・進むだけの時計）は出来事に付いて来る。
// 状態は JSON にできる値だけで、渡された状態は書き換えない。同じ種と同じ出来事の列なら必ず同じ結果になる。
// 最後の引数 deps は試験で core を差し替えるための口。ふだんは省く（window.ADV_CORE か ./adventure-core.js を使う）。
//
// ■ 公開する物
// RIVALS[0..7]  {base, jitter, miss, dMin, dMax, hints}  反応の基準ms・ばらつき・おてつきの率・出る数の段の幅・体の印（つの・しっぽ・星）を出す相手か
// GOAL / LIMIT_MS{vs,solo} / COUNT_MS / GAP_MS / FREEZE_MS / GRACE_MS / MIN_REACTION_MS / MISS_GIFT_EVERY / DOUBLE_TAP_MS   決まりの値
//   MISS_GIFT_EVERY  おてつきがこの回数になるたび、おてつきした側のかけら1こが相手にわたる（自分−1・相手＋1。コンピュータも同じ）。
//                    自分が0この時は、0のまま相手だけ＋1
//   GRACE_MS         相手が取って数が変わってからこの間は、「前の数なら正しかった手」を見のがす。自分で取った直後は見のがさない
//   DOUBLE_TAP_MS    自分で取ってからこの間（ちょうどを含む）の同じキーは、今の数で正しくても、点にも罰にもしない（指のふるえ・二重の反応よけ）
// 出る数には、同じ素数で3回以上続けて割れる数（8・24・54 など）は無い
//
// speedInit({mode:'vs', rival:0..7, strength:'easy'|'normal'|'hard', seed}, deps?) → state
// speedInit({mode:'solo', level:1..8, seed}, deps?) → state      phase は count（start が来るまで時間は進まない）
//
// speedStep(state, event, deps?) → {state, fx:[…], cpu:'replan'|null}
//   event  {type:'start'|'tick'|'pause'|'resume', t}
//          {type:'tap', t, who:'me'|'cpu', p, step}   素数のキー p を押した
//          {type:'declare', t, who:'me'|'cpu', step}  「素数だ！」
//          step は「押した時に見えていた数の番号」＝ speedView(…).step（CPU の手は plan.step）
//   phase  count 秒読み → play ⇄ gap 次の数までの間 ／ paused 止め ／ done 終わり
//          時間で変わる物（秒読みの終わり・次の数・打ち切り）は tick が届いた時に動く
//   cpu    'replan' の時は、予約してある CPU の手を捨てて speedCpuPlan を呼び直す。null の時は予約に触らない
//
// fx の種類（起きた順）
//   {type:'count', n}                             秒読みの数字が n になった（3・2・1）
//   {type:'number', n, step}                      新しい数が出た
//   {type:'take', who, by, p, rem, point, step}   かけらを1こ取った。by は 'tap'|'declare'、p は取った素数、rem は残り、point は取った人の点
//   {type:'clear', who, n}                        数 n を割り切った（最後の1こを取ったのが who）
//   {type:'miss', who, by, p, rem}                おてつき。by が 'declare' の時 p は null
//   {type:'gift', to:'you'|'cpu', taken}          おてつきの罰で、to に1こ渡った。taken は、おてつきした側の持ち分から実際に1こ減ったか（0この時は false）（miss のすぐ後。渡して10こになれば続けて done）。ひとりの時と延長の間は無い
//   {type:'overtime'}                             90秒で同点。次の1こを取った方の勝ち
//   {type:'pause'} / {type:'resume'}
//   {type:'done'}                                 終わり。中身は speedResult で読む
//   罰なしで捨てた手（古い番号・相手が取って 250ms の間の「前の数なら正しかった手」・自分で取って 80ms の間の同じキー・おてつきの間）は fx を出さない
//
// speedCpuPlan(state, deps?) → {delay, action:{type:'tap',p}|{type:'declare'}, step} | null
//   反応 ＝ 基準ms × 素数の倍率 × 強さ（easy 1.3・normal 1.0・hard 0.8）× 手かげん × ばらつき（最小 350ms）
//   手かげん（hard では無し）は、コンピュータが3こ以上リードで 1.15、5こ以上で 1.3
//   素数の倍率は、いちばん小さい割れる素数が 2・5 → 0.7／3 → 1.0／7 → 1.8／11 → 2.2／13以上 → 2.6。
//   残りが素数の時は 2.6（ただし残りが 2・3・5・7 なら、その素数の倍率のまま）
//   delay は state の最後の出来事の時刻からの ms。speedStep のすぐ後に呼ぶ。打つ手が無い時（play 以外・solo）は null＝何も予約しない
//
// speedView(state, t) → {mode, rival, phase, hidden, n, rem, step, keys, me, cpu, misses:{you,cpu}, freeze:{me,cpu}, timeLeft, overtime, countdown}
//   hidden が true の間（秒読み・止め）は数を出さない（n・rem は null）。freeze・timeLeft は ms。countdown は 3・2・1、秒読みでない時は 0
//   rival は RIVALS の番号（solo では level−1）
//   misses は、あと何回おてつきすると相手に1こ渡すか（1〜MISS_GIFT_EVERY）
//
// speedResult(state) → vs {done, won, me, cpu, margin, stars, timeUp, advice, ms} ／ solo {done, shards, ms}
//   ms は対戦していた時間（整数。次の数までの間は含み、秒読みと止めていた時間は除く）。speedEnd.ms にそのまま渡す
//   margin は me−cpu（負けはマイナス）。timeUp は90秒の打ち切り（延長を含む）で決まった時 true
//   advice は 'easier'（4こ以上の差で負けた）・'harder'（6こ以上の差で勝った）・null。今の強さは見ない
//
// suggestStrength(record) → 'easy'|'normal'|'hard'   勧める強さ。record は state.speed.rivals[i]（まだ無ければ undefined でよい）
//   勝ちが無い → easy ／ やさしめで勝った（どの強さで勝ったか分からない時も）→ normal ／ ふつう以上で勝った → hard
//
// speedXp({mode, rival, shards, won, firstWin, replayHalf}) → 経験値（整数）
(function (root) {
  'use strict';

  const GOAL = 10;
  const LIMIT_MS = Object.freeze({ vs: 90000, solo: 60000 });
  const COUNT_MS = 3000;
  const GAP_MS = 800;
  const FREEZE_MS = 1000;
  const GRACE_MS = 250;
  const MIN_REACTION_MS = 350;
  const DOUBLE_TAP_MS = 80;
  const MISS_GIFT_EVERY = 1;   // おてつきがこの回数になるたび、自分のかけらが1こ相手にわたる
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
  const STRENGTH = Object.freeze({ easy: 1.3, normal: 1.0, hard: 0.8 });
  // 人が解く時の手間に合わせた、反応の倍率（いちばん小さい割れる素数で決める）
  const FACTOR_WEIGHT = Object.freeze({ 2: 0.7, 3: 1.0, 5: 0.7, 7: 1.8, 11: 2.2 });
  const HARD_WEIGHT = 2.6;   // 13以上と、残りが素数の時
  const EASY_PRIME_MAX = 7;  // ここまでの素数は、残りがその数だけになっても見てすぐ分かる
  // 手かげん。コンピュータのリードがこの数以上なら、考える時間をのばす（大きいリードから見る・つよめでは使わない）
  const MERCY = Object.freeze([[5, 1.3], [3, 1.15]]);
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
      missCount: { me: 0, cpu: 0 },   // 前に渡してからの おてつきの数
      freeAt: { me: 0, cpu: 0 },   // この時刻から手が打てる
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
  function nextNumber(s, fx, C) {
    const { dMin, dMax } = RIVALS[s.rival];
    const rng = rngFor(s.seed, QUESTION, ++s.questionNo, C);
    let n;
    // 同じ数が続くと、数が変わったことに気づけない
    for (let i = 0; i < REDRAW_MAX; i++) {
      n = C.genQuestion('pf', dMin + Math.floor(rng() * (dMax - dMin + 1)), rng, {}).n;
      if (n !== s.n && !hasTriple(n, C)) break;
    }
    s.n = s.rem = n;
    s.lastTake = null;
    s.phase = 'play';
    s.phaseEndsAt = null;
    const cpu = changeStep(s);
    fx.push({ type: 'number', n, step: s.step });
    return cpu;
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
      s.deadline = s.t + LIMIT_MS[s.mode];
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
  // おてつきの罰のかけら。ひとりの時は相手がいないので渡さない。延長は「次の1こを取った方の勝ち」なので、おてつきでは決めない
  function giveShard(s, fx, from) {
    if (s.mode !== 'vs' || s.overtime || ++s.missCount[from] < MISS_GIFT_EVERY) return;
    s.missCount[from] = 0;
    const to = from === 'me' ? 'cpu' : 'me';
    const taken = s.points[from] > 0;
    if (taken) s.points[from]--;
    s.points[to]++;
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
  function pause(s, fx) {
    s.resumeTo = s.phase;
    s.phase = 'paused';
    fx.push({ type: 'pause' });
    return null;
  }
  // 止めていた時間ぶん、先の時刻も過ぎた時刻も全部ずらす。CPU が考えていた分は残る（止めても相手は遅くならない）
  function resume(s, fx, pausedAt) {
    const d = s.t - pausedAt;
    for (const key of ['phaseEndsAt', 'deadline']) if (s[key] !== null) s[key] += d;
    s.stepAt += d;
    s.cpuFrom += d;
    s.freeAt.me += d;
    s.freeAt.cpu += d;
    s.phase = s.resumeTo;
    s.resumeTo = null;
    fx.push({ type: 'resume' });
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
    const s = { ...state, points: { ...state.points }, missCount: { ...state.missCount }, freeAt: { ...state.freeAt } };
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
    if (s.strength === 'hard') return 1;
    const row = MERCY.find(([lead]) => s.points.cpu - s.points.me >= lead);
    return row ? row[1] : 1;
  }
  function speedCpuPlan(s, deps) {
    if (s.mode !== 'vs' || s.phase !== 'play') return null;
    const C = core(deps), rival = RIVALS[s.rival];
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
  function speedView(s, t) {
    const phase = s.phase === 'paused' ? s.resumeTo : s.phase;
    const now = s.phase === 'paused' || s.phase === 'done' ? s.t : t;   // 止め・終わりの間は時計を進めない
    const hidden = s.phase === 'paused' || s.phase === 'count';
    const left = at => Math.max(0, at - now);
    let countdown = 0;
    if (phase === 'count') countdown = s.t === null ? COUNT_MS / 1000 : countdownAt(s, now);
    return {
      mode: s.mode, rival: s.rival, phase: s.phase, hidden,
      n: hidden ? null : s.n,
      rem: hidden ? null : s.rem,
      step: s.step,
      keys: s.keys,
      me: s.points.me, cpu: s.points.cpu,
      misses: { you: MISS_GIFT_EVERY - s.missCount.me, cpu: MISS_GIFT_EVERY - s.missCount.cpu },
      freeze: { me: s.t === null ? 0 : left(s.freeAt.me), cpu: s.t === null ? 0 : left(s.freeAt.cpu) },
      timeLeft: s.deadline === null ? LIMIT_MS[s.mode] : left(s.deadline),
      overtime: s.overtime,
      countdown,
    };
  }

  /* ---------- 結果と経験値 ---------- */
  function speedResult(s) {
    const done = s.phase === 'done';
    const { me, cpu } = s.points;
    // 期限は止めた時間ぶん後ろへずれているので、期限から逆算すると止めていた時間が除かれる
    const ms = s.deadline === null ? 0 : Math.round(s.t - (s.deadline - LIMIT_MS[s.mode]));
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
  function speedXp({ mode, rival, shards, won, firstWin, replayHalf }) {
    if (mode === 'solo') return Math.min(SOLO_XP_MAX, shards * 2);
    needRival(rival);
    const total = shards * (4 + 2 * (rival + 1)) + (won ? 30 + (firstWin ? 50 : 0) : 0);
    return replayHalf ? total / 2 : total;   // total はいつも偶数
  }

  const api = {
    RIVALS, GOAL, LIMIT_MS, COUNT_MS, GAP_MS, FREEZE_MS, GRACE_MS, MIN_REACTION_MS, MISS_GIFT_EVERY, DOUBLE_TAP_MS,
    speedInit, speedStep, speedCpuPlan, speedView, speedResult, suggestStrength, speedXp,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_SPEED = api;
})(typeof window !== 'undefined' ? window : null);
