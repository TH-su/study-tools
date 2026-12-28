// 冒険モードの対戦「素数スピード」の中身。1つの数を自分とコンピュータで取り合う。
// 画面・保存・時計・タイマー・Math.random には触らない。時刻 t（ms・進むだけの時計）は出来事に付いて来る。
// 状態は JSON にできる値だけで、渡された状態は書き換えない。同じ種と同じ出来事の列なら必ず同じ結果になる。
// 最後の引数 deps は試験で core を差し替えるための口。ふだんは省く（window.ADV_CORE か ./adventure-core.js を使う）。
// deps に ownNumbers: true を付けると、どの相手でも deps の genQuestion の数が出る（試験で数を決め打ちにする時）。
//
// ■ 公開する物
// RIVALS[0..7]  {base, jitter, miss, dMin, dMax, hints}  反応の基準ms・ばらつき・おてつきの率・出る数の段の幅・体の印（つの・しっぽ・星）を出す相手か
// ONI_BASE[0..7]  強さ「鬼」の時の、相手ごとの反応の基準ms（どの相手も「つよめ」の 0.75倍より速い。1人目の鬼は「つよめ」の4〜5人目なみ）
// UPPER  上の強さ（oni 鬼・kami 神・zettai 絶対神）の、対戦の側の表 {xpMul 経験値の倍率, formula 式で出すか, reveals 1こ取られたら残りを見せるか, pace 相手の速さの表, byPrime 素数の重さで変えるか, miss おてつきの罰}。開く条件と記録の場所は state の SPEED_TIERS
// KAMI_THINK[0..7] / ZETTAI_NEXT[0..7]  神・絶対神の相手が最初の手を打つまでの ms（× 式の種類の重さ）／ 絶対神の相手の2こ目からの ms
//
// ■ 神（'kami'）と絶対神（'zettai'）。対戦（vs）だけ。ひとりに渡しても、今までの数が出る
//   キーは、1・2人目も 6つ（2〜13）になる。3人目からは、ほかの強さと同じ。画面は、相手の番号からキーの数を決めず、speedView の keys を読む
//   数は、かけ算・二乗の差などの「式のすがた」で出る。出る式は2つの強さで同じ（同じ相手・同じ種なら同じ列）。神は、その式でだれかが1こ取ると残りの数が見える。絶対神は最後まで見えない
//   数と残り（n・rem）は、見せてよくなるまで、view にも fx にも出さない（null）。画面は state を直に読まず、speedView と fx だけを読む
//   show  式のかけらの並び [{t:'num',v}・{t:'op',v:'×'|'＋'|'−'}・{t:'sq'}（前の数の右上の小さい 2）]。画面は、この順に組み立てる
//   kind  式の種類 'product' かけ算 ／ 'bundle' くくる ／ 'sq1' 二乗ひく1 ／ 'sqdiff' 二乗の差 ／ 'repeat' くりかえし（3・4けた）／ 'repeat6' くりかえし（6けた）
//   parts 途中の分け方 [[47,49]] のような並び（分けた順。素数まで分け切った段は factors と同じなので入れない。無い時は []）     factors 素数の並び（小さい順）
//   式の「正体」（n・parts・factors）が出るのは、数を割り切った時の fx clear と、対戦が終わった後の speedResult の list だけ
// speedFormulas(rival) → その相手に出る式の全部 [{show, kind, n, parts, factors, chance（出る割合）}]（試験と難しさの表のための口。画面は、強さを選んだ時に先に作っておくためだけに呼び、中身は使わない）
// speedShowText(show) → 式の文字 '48²−1'（生き物の絵の種など）     speedThinkMs(rival, kind, strength) → 相手の考える時間（ばらつきの前）。くりかえしの式だけ、神と絶対神で違う。式で出す強さでなければ RangeError
// speedPenalty(strength) → その強さの対戦の、おてつきの罰 {restMs 休みの長さ, give 相手にわたる こ数}。神・絶対神は give が 2、ほかの強さと ひとりは FREEZE_MS と MISS_GIFT のまま。画面の説明・氷・数の動きは、これを読む
// speedBook(rival) → 神のわざ（見ぬき方の書）。その相手に出る種類だけ [{kind, title, lines:[文…], examples:[{show, n}]}]。例と同じ数になる式は、対戦に出ない
//   外へ渡す show・taken・parts・factors は写し。書き換えても、出題と state は変わらない（speedFormulas の中身は凍っている）
// GOAL / LIMIT_MS{vs,solo} / COUNT_MS / RESUME_COUNT_MS / GAP_MS / FREEZE_MS / GRACE_MS / MIN_REACTION_MS / MISS_GIFT_EVERY / MISS_GIFT / DOUBLE_TAP_MS / PAUSE_FREE / PAUSE_COST   決まりの値
//   PAUSE_FREE       「とめる」が、ただで使える回数（1）。次からは、止めるたびに相手に PAUSE_COST こ（2）入る（ひとりの時は、自分の分が減る。0より下がらない）。
//                    数を見て止め、かんたんな数が出るまで引き直すのを防ぐため。はじめの秒読み（まだ数を見ていない）で止めた分は数えない
//   RESUME_COUNT_MS  「とめる」から戻った後の秒読み。止めた時の数は捨て、秒読みの後に新しい数を出す（止めている間に考えた答えは使えない）
//   MISS_GIFT_EVERY  いつも 1。おてつき1回ごとに、おてつきした側のかけら1こが相手にわたる（自分−1・相手＋1。コンピュータも同じ）。
//                    自分が0この時は、0のまま相手だけ＋1。ひとりの時は、自分の1こが減るだけ（0より下がらない）
//   MISS_GIFT        おてつき1回で動くこ数（いつも 1。神・絶対神の対戦だけは speedPenalty の give）。画面の説明の文が読む。絵は1こずつ動く前提
//   GRACE_MS         相手が取って数が変わってからこの間は、「前の数なら正しかった手」を見のがす。自分で取った直後は見のがさない
//                    神・絶対神では、この間に相手と同じ素数を押した手は、今の数で割れても点にしない（罰なしで「もう1回割れるか」を試せないように）
//   DOUBLE_TAP_MS    自分で取ってからこの間（ちょうどを含む）の同じキーは、今の数で正しくても、点にも罰にもしない（指のふるえ・二重の反応よけ）
// 出る数には、同じ素数で3回以上続けて割れる数（8・24・54 など）は無い。7・8人目（ひとりの段7・8）は core の問題から、左のキーから順に押すだけで得をする数（36・60 など）も除いて出す
// 1〜6人目（ひとりの段1〜6）は、EVEN_MIX の割合で出す（キーと「素数だ！」を決まった順に押すだけでは勝てない）
//
// speedInit({mode:'vs', rival:0..7, strength:'easy'|'normal'|'hard'|'oni'|'kami'|'zettai', seed}, deps?) → state（神・絶対神では deps の ownNumbers は使えない）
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
//     神・絶対神では: number は n が null で show・kind が付く。take・miss の rem は、残りを見せてよくなるまで null（神は1こ目の take から出る）。clear には show・kind・parts・factors が付く（n も出る）
//   {type:'miss', who, by, p, rem}                おてつき。by が 'declare' の時 p は null
//   {type:'gift', to:'you'|'cpu'|'none', taken}   おてつきの罰（miss のすぐ後）。to に1こ渡った。'none' はひとりの時で、1こ くだけて消える
//                                                 taken は、おてつきした側の持ち分から実際に1こ減ったか（0この時は false）。渡して10こになれば続けて done。延長の間は無い
//     神・絶対神では got・lost が付く: got は to に実際に入ったこ数（10こで止まる）、lost は おてつきした側から実際に減ったこ数（0こより下がらない）
//   {type:'overtime'}                             90秒で同点。次の1こを取った方の勝ち
//   {type:'pauseCost', to:'cpu'|'none', n}        PAUSE_FREE 回をこえて止めた分（pause のすぐ前）。'cpu' は相手に n こ入った（10こまで）。'none' はひとりの時で、
//                                                 自分の n こが減った（0この時は 0）。相手が10こになった時と延長の間は、止まらずに done が続く（pause は出ない）
//   {type:'pause'} / {type:'resume'}              resume のすぐ後に count（2・1）が続く
//   {type:'done'}                                 終わり。中身は speedResult で読む
//   罰なしで捨てた手（古い番号・相手が取って 250ms の間の「前の数なら正しかった手」（神・絶対神では、同じ素数なら今の数で正しい手も）・自分で取って 80ms の間の同じキー・おてつきの間）は fx を出さない
//
// speedCpuPlan(state, deps?) → {delay, action:{type:'tap',p}|{type:'declare'}, step} | null
//   反応 ＝ 基準ms × 素数の倍率 × 強さ（easy 1.3・normal 1.0・hard 0.8）× 手かげん × ばらつき（最小 350ms）
//   鬼（oni）は、基準が ONI_BASE、おてつきなし、ばらつきは相手の値の半分。出る数とキーは、ほかの強さと同じ
//   手かげん（hard・oni では無し）は、コンピュータが3こ以上リードで 1.15、5こ以上で 1.3
//   素数の倍率は、いちばん小さい割れる素数が 2・5 → 0.7／3 → 1.0／7 → 1.8／11 → 2.2／13以上 → 2.6。
//   残りが素数の時は 2.6（ただし残りが 2・3・5・7 なら、その素数の倍率のまま）
//   神・絶対神も、おてつき・手かげんなしで、ばらつきは鬼と同じ。式が出た時に考え終わる時刻を1つ決め（KAMI_THINK × 種類の重さ × ばらつき）、1こ目はその時刻ちょうどに打つ。残りの数が見えないうちは、人が先に取っても、それまでは打たない
//     神は、1こ取られて残りが見えたら、その時刻を待たずに鬼と同じ速さで打つ（待つと、1こ当てた人がその間に取り放題になる）。絶対神は最後まで待つ
//     2こ目からは、神は鬼と同じ反応、絶対神は ZETTAI_NEXT × ばらつき（素数の重さで変えない）
//   delay は state の最後の出来事の時刻からの ms。speedStep のすぐ後に呼ぶ。打つ手が無い時（play 以外・solo）は null＝何も予約しない
//
// speedView(state, t) → {mode, rival, phase, hidden, n, rem, step, keys, me, cpu, freeze:{me,cpu}, timeLeft, overtime, countdown, pauseCosts}
//   hidden が true の間（秒読み・止め）は数を出さない（n・rem は null）。freeze・timeLeft は ms。countdown は 3・2・1、秒読みでない時は 0
//   pauseCosts は、つぎに止めると PAUSE_COST こ動くか（止めている画面の「つぎに とめると…」に使う）
//   rival は RIVALS の番号（solo では level−1）
//   神・絶対神では、さらに kami:{show, kind, taken:[{p, who}]}（taken は今の式で取られた順）。hidden の間は kami も null。n・rem は、神は1こ取られるまで、絶対神は最後まで null
//
// speedResult(state) → vs {done, won, me, cpu, margin, stars, timeUp, advice, ms} ／ solo {done, shards, ms}
//   ms は対戦していた時間（整数。次の数までの間は含み、秒読みと止めていた時間は除く）。speedEnd.ms にそのまま渡す
//   margin は me−cpu（負けはマイナス）。timeUp は90秒の打ち切り（延長を含む）で決まった時 true
//   神・絶対神の vs には list も付く: 出た式を出た順に [{show, kind, n, parts, factors}]（とめて捨てた式と、割り切っていない最後の式も入る）。終わる前は null
//   advice は 'easier'（4こ以上の差で負けた）・'harder'（6こ以上の差で勝った）・null。今の強さは見ない
//
// suggestStrength(record) → 'easy'|'normal'|'hard'   勧める強さ。record は state.speed.rivals[i]（まだ無ければ undefined でよい）
//   勝ちが無い → easy ／ やさしめで勝った（どの強さで勝ったか分からない時も）→ normal ／ ふつう以上で勝った → hard（上の強さは勧めない）
//
// speedXp({mode, rival, shards, won, firstWin, replayHalf, strength}) → 経験値（整数）。vs は勝った時だけで、負けは 0
//   strength が 'oni' の時は、同じ式の 1.5倍、'kami' は 2倍、'zettai' は 2.5倍（初勝利の 50 も掛ける前に足す）。replayHalf はほかの強さと同じ半分（端数は切り捨て）。
//     上の強さには★が無いので、いつ半分にするかは勝った回数で決める（state の SPEED_TIERS の halfWins）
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
  // 強さ「鬼」の時の、相手ごとの反応の基準ms（base の代わり）。どの相手も「つよめ」の 0.75倍より速い。前の方の相手ほど差を大きくして、1人目から わり算の要る相手にする。勝率は tests/hard-rates.mjs の表で確かめる
  const ONI_BASE = Object.freeze([1600, 1560, 1380, 1220, 1080, 960, 860, 774]);
  // 神・絶対神の相手が、式を見てから最初の手を打つまでの ms（× 式の種類の重さ × ばらつき）。勝率は tests/speed-kami-rates.mjs の表で確かめる
  const KAMI_THINK = Object.freeze([4000, 3900, 3700, 3500, 3300, 3100, 2800, 2500]);
  // 絶対神の相手の、2こ目からの手の ms（× ばらつき）。神の2こ目からは、鬼と同じ
  const ZETTAI_NEXT = Object.freeze([1500, 1400, 1300, 1200, 1100, 1000, 900, 800]);
  // おてつきの罰。restMs 休みの長さ ／ give 相手にわたる こ数
  const MISS = Object.freeze({ restMs: FREEZE_MS, give: MISS_GIFT });
  const HEAVY_MISS = Object.freeze({ restMs: FREEZE_MS, give: 2 });   // 神・絶対神。軽いと、式を見ずに決まった順で押すだけの人が勝てる
  // 「上の強さ」（対戦の側。開く条件と記録の場所は adventure-state.js の SPEED_TIERS。強さの名前は2つの表でそろえる）
  //   xpMul 経験値の倍率 ／ formula 数を式のすがたで出すか ／ reveals 式の時に、1こ取られたら残りの数を見せるか
  //   pace 相手の反応の基準ms の表（式の時は、2こ目から） ／ byPrime その反応を、素数の重さで変えるか ／ miss おてつきの罰（対戦だけ）
  const UPPER = Object.freeze({
    oni: Object.freeze({ xpMul: 1.5, formula: false, reveals: true, pace: ONI_BASE, byPrime: true, miss: MISS }),
    kami: Object.freeze({ xpMul: 2.0, formula: true, reveals: true, pace: ONI_BASE, byPrime: true, miss: HEAVY_MISS }),
    zettai: Object.freeze({ xpMul: 2.5, formula: true, reveals: false, pace: ZETTAI_NEXT, byPrime: false, miss: HEAVY_MISS })
  });
  // 反応の倍率。上の強さは、反応の基準が専用の表なので 1
  const STRENGTH = Object.freeze({ easy: 1.3, normal: 1.0, hard: 0.8, ...Object.fromEntries(Object.keys(UPPER).map(k => [k, 1])) });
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

  // 神・絶対神のキーは、どの相手も この段（6つ・2〜13）より少なくしない。キーが 4つ・5つだと、式を見ずに1こ当てるだけで、残りを見た目で取り切れる
  const FORMULA_KEY_D = 4;

  // 読み込む順番に縛られないよう、core は呼ばれた時に探す
  function core(deps) {
    if (deps) return deps;
    if (root && root.ADV_CORE) return root.ADV_CORE;
    if (typeof require === 'function') return require('./adventure-core.js');
    throw new Error('adventure-core.js が読み込まれていません');
  }

  /* ---------- 乱数 ---------- */
  // 途中の状態を持たず、種と通し番号から毎回作る。出る数と CPU の手は別の列にして、CPU の手番の数で出る数が変わらないようにする
  const QUESTION = 1, CPU = 2, THINK = 3;
  function rngFor(seed, stream, no, C) {
    let h = Math.imul(seed ^ Math.imul(stream, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(no, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return C.makeRng((h ^ (h >>> 13)) >>> 0);
  }
  const pick = (list, rng) => list[Math.floor(rng() * list.length)];
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  // 数を式のすがたで出す対戦か（神・絶対神。ひとりの時は、強さを渡されても今までどおり）
  const withFormula = s => s.mode === 'vs' && Boolean((own(UPPER, s.strength) || {}).formula);
  // 今の数と残りを、state の外へ出してよいか。式の時は、1こ取られるまで（絶対神は最後まで）出さない。view も fx も、ここだけで決める
  const isOpen = s => !withFormula(s) || (UPPER[s.strength].reveals && s.lastTake !== null);

  /* ---------- 始まり ---------- */
  // 保存の鍵から来た文字の番号（'3'）をそのまま通すと、経験値の rival+1 が '31' になる
  function needRival(i) {
    if (!Number.isInteger(i) || !RIVALS[i]) throw new RangeError(`相手の番号か段が正しくない: ${i}`);
  }
  // その相手との対戦（ひとりの段）に並ぶキー。formula は、式で出す強さか
  const keysFor = (rival, formula, C) => C.pfKeysFor(formula ? Math.max(FORMULA_KEY_D, RIVALS[rival].dMax) : RIVALS[rival].dMax);
  function speedInit(opts, deps) {
    const { mode, seed, strength = 'normal' } = opts;
    if (mode !== 'vs' && mode !== 'solo') throw new RangeError(`mode が正しくない: ${mode}`);
    const rival = mode === 'vs' ? opts.rival : opts.level - 1;
    needRival(rival);
    if (typeof STRENGTH[strength] !== 'number') throw new RangeError(`strength が正しくない: ${strength}`);
    if (!Number.isInteger(seed)) throw new RangeError(`seed が整数でない: ${seed}`);
    const formula = withFormula({ mode, strength });
    if (formula && core(deps).ownNumbers) throw new RangeError('ownNumbers は、式で出す強さ（神・絶対神）では使えない');
    const keys = keysFor(rival, formula, core(deps)).slice();
    if (formula) formulaPool(rival, keys, core(deps));   // 作るのに時間がかかる物を、秒読みの前に済ませる
    return {
      mode, rival, strength, seed,
      keys,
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
      // 式の対戦の時だけある項目。今の式（show・kind・parts）、この式で取られた素数、CPU が考え終わる時刻、出た式の全部（今の式も入る）
      ...(formula && { kami: { show: null, kind: null, parts: null, taken: [], readyAt: null, past: [] } }),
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
  /* ---------- 式のすがた（神・絶対神） ---------- */
  // 式のかけら。画面は、この並びをそのまま組み立てる
  const num = v => Object.freeze({ t: 'num', v }), op = v => Object.freeze({ t: 'op', v }), SQ = Object.freeze({ t: 'sq' });
  const speedShowText = show => show.map(x => (x.t === 'sq' ? '²' : String(x.v))).join('');
  const upTo = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  // 数字の並びの形（A・B・C はちがう数字）に合う数の全部。'ABAB' → 1010・1212・…
  function numbersOf(form) {
    const size = new Set(form).size;
    return upTo(10 ** (size - 1), 10 ** size - 1).map(String).filter(d => new Set(d).size === size).map(d => Number(form.replace(/[A-C]/g, ch => d[ch.charCodeAt(0) - 65])));
  }
  // くりかえしの数。units は、形 → [その形の数が必ず割れる数, それをさらに分けた物]
  const repeats = units => () => Object.entries(units).flatMap(([form, [unit, more]]) => numbersOf(form).map(n => {
    const a = n / unit;
    return { form, show: [num(n)], n, parts: a === 1 ? [] : [[a, unit], ...(more ? [[a, ...more]] : [])] };
  }));
  // 式の種類。weight は考える時間の重さ（強さで違う物は、強さごと）、make は {show, n, parts（途中の分け方を、分けた順に。素数まで分けた物は入れない）} の全部
  const KINDS = {
    product: { weight: 0.8, make: () => upTo(12, 99).flatMap(a => upTo(12, a).map(b => ({ show: [num(a), op('×'), num(b)], n: a * b, parts: [] }))) },
    bundle: {
      weight: 1,
      make: () => upTo(12, 99).flatMap(x => upTo(2, 12).flatMap(a => upTo(2, 12).filter(b => b !== a).flatMap(b => [['＋', a + b], ['−', a - b]].filter(([, k]) => k > 3)
        .map(([sign, k]) => ({ show: [num(x), op('×'), num(a), op(sign), num(x), op('×'), num(b)], n: x * k, parts: [[x, k]] })))))
    },
    sq1: { weight: 0.9, make: () => upTo(12, 120).map(a => ({ show: [num(a), SQ, op('−'), num(1)], n: a * a - 1, parts: [[a - 1, a + 1]] })) },
    sqdiff: { weight: 1, make: () => upTo(16, 120).flatMap(a => upTo(2, 12).map(b => ({ show: [num(a), SQ, op('−'), num(b), SQ], n: a * a - b * b, parts: [[a - b, a + b]] }))) },
    // くりかえしは、割る数がそのまま見えている。神は残りも見えるので、考える時間を長くすると、わざを知らずにただ割る人が、鬼より勝ちやすくなる。
    // 絶対神は残りを頭で追うので、ただ割る人は勝てない。神と同じ短さだと、わざが分かる人も間に合わない
    repeat: { weight: { kami: 0.28, zettai: 0.7 }, make: repeats({ AAA: [111], ABAB: [101], ABBA: [11], AABB: [11] }) },
    repeat6: { weight: { kami: 0.25, zettai: 0.7 }, make: repeats({ ABCABC: [1001, [7, 11, 13]], ABABAB: [10101, [3, 7, 13, 37]] }) }
  };
  // 相手ごとの、式の出し方。式を見ずに決まった順で押すと、おてつきで負けるように決めた（勝率は tests/speed-kami-rates.mjs、割合は speed-kami.test.js で確かめる）
  //   kinds 種類ごとの割合（'種類/形' は、その形だけ。形どうしの割合は、下の上限に合わせて動く）。1つの種類だけだと決まった素数を押すだけで取れるので、形が似ていて割れる素数のちがう物を混ぜる
  //   sizes かけらの数（3〜6こ）ごとの割合。3こが多いと「2こ取られたら素数だ！」が当たり、多すぎると、残りが見えてから割るだけの人が有利になる
  //   hit ある素数で割れる式の割合の上限 ／ again その素数で割れる式のうち、同じ素数でもう1回割れる物の割合の上限。どちらも、書いていない素数は rest
  //     （2 と 5 は、下の1けたを見るだけで分かるので少なくする。二乗の差は、2 で割れれば必ず2回割れるので、その 2 の again だけは守れない）
  //   tail どの式にも、キーに無い素数を1つ入れる
  // 1・2人目は、どのキーも同じくらい外れるようにする（多い素数があると、それを1こ当てて、残りを見た目だけで取り切れる）。2人目は、6この式が作れないので、その分は 3〜5こに回る
  const SIZES = { 3: 0.5, 4: 0.35, 5: 0.12, 6: 0.03 };
  const MIXED = { sizes: SIZES, hit: { 2: 0.2, 5: 0.2, rest: 0.36 }, again: { rest: 0.3 }, kinds: { product: 1, bundle: 1, sq1: 1, sqdiff: 1, 'repeat/AAA': 0.1, 'repeat/ABAB': 0.5, 'repeat/ABBA': 0.4, 'repeat6/ABCABC': 0.8, 'repeat6/ABABAB': 0.2 } };
  const FORMULAS = [
    { sizes: SIZES, hit: { rest: 0.38 }, again: { rest: 0.3 }, tail: true, kinds: { product: 1 } },
    { sizes: SIZES, hit: { rest: 0.38 }, again: { rest: 0.3 }, tail: true, kinds: { bundle: 1 } },
    { sizes: SIZES, hit: { 2: 0.25, 5: 0.25, rest: 0.42 }, again: { rest: 0.3 }, kinds: { sq1: 0.4, sqdiff: 0.6 } },
    { sizes: SIZES, hit: { 2: 0.25, 5: 0.25, rest: 0.4 }, again: { rest: 0.3 }, kinds: { sqdiff: 0.8, sq1: 0.2 } },
    { sizes: { 3: 0.7, 4: 0.25, 5: 0.04, 6: 0.01 }, hit: { 2: 0.2, 5: 0.2, rest: 0.42 }, again: { rest: 0.3 }, kinds: { 'repeat/AAA': 0.1, 'repeat/ABAB': 0.5, 'repeat/ABBA': 0.2, 'repeat/AABB': 0.2 } },
    { sizes: { 3: 0.5, 4: 0.3, 5: 0.14, 6: 0.06 }, hit: { 2: 0.22, 5: 0.22, rest: 0.4 }, again: { rest: 0.25 }, kinds: { 'repeat6/ABCABC': 0.24, 'repeat6/ABABAB': 0.06, 'repeat/AAA': 0.07, 'repeat/ABAB': 0.35, 'repeat/ABBA': 0.14, 'repeat/AABB': 0.14 } },
    MIXED, MIXED
  ];
  const SHOW_MAX = 11;      // 式の字数の上限（幅320 の1行に入る長さ）
  const NUMBER_MAX = 0.03;  // 1つの数が出る割合の上限（少ないと、よく出る数だけ覚えて勝てる）
  const BALANCE_ROUNDS = 100;
  const LAST_MAX = 200;     // キーに無い素数の上限。これより大きいと、最後に残った数が素数かどうかを、見て決められない
  // 数 n を、小さい順の素数の並びにする。式に使えない数（かけらの数・同じ素数が3こ・キーに無い素数が2こ以上か大きすぎる）は null
  function shardsOf(n, keys, C) {
    const list = [];
    for (let rem = n; rem > 1; rem /= list[list.length - 1]) list.push(C.smallestFactor(rem));
    const others = list.filter(p => !keys.includes(p));
    return own(SIZES, list.length) && !hasTriple(n, C) && others.length <= 1 && others.every(p => p <= LAST_MAX) ? list : null;
  }
  // 式の重さを、出し方の割合に合わせる。合わない割合を1つずつ直す事を、全部が合うまでくり返す。exact はちょうど、ほかは上限
  function balance(list, names, { kinds, sizes, hit, again }, keys) {
    const where = test => list.map((f, i) => (test(f, i) ? i : -1)).filter(i => i >= 0), sumOf = o => Object.values(o).reduce((a, b) => a + b, 0);
    const limits = [], limit = (of, goal, more) => { if (of.length && goal < 1) limits.push({ of, goal, ...more }); };
    for (const kind of new Set(list.map(f => f.kind))) limit(where(f => f.kind === kind), sumOf(Object.fromEntries(Object.entries(kinds).filter(([name]) => name.split('/')[0] === kind))) / sumOf(kinds), { exact: true });
    for (const size of Object.keys(sizes)) limit(where(f => f.factors.length === Number(size)), sizes[size] / sumOf(sizes), { exact: true });
    for (const p of keys) {
      const once = where(f => f.n % p === 0), twice = once.filter(i => list[i].n % (p * p) === 0);
      limit(once, own(hit, p) || hit.rest);
      if (twice.length < once.length) limit(twice, own(again, p) || again.rest, { within: once });
    }
    const same = {};
    list.forEach((f, i) => { (same[f.n] = same[f.n] || []).push(i); });
    for (const of of Object.values(same)) limit(of, NUMBER_MAX);
    const groups = {}, group = i => `${names[i]} ${list[i].factors.length}`;
    list.forEach((f, i) => { groups[group(i)] = (groups[group(i)] || 0) + 1; });
    const weights = list.map((f, i) => kinds[names[i]] / groups[group(i)]), sum = of => of.reduce((a, i) => a + weights[i], 0);
    for (let round = 0; round < BALANCE_ROUNDS; round++) {
      let total = weights.reduce((a, b) => a + b, 0);
      for (const { of, goal, exact, within } of limits) {
        const part = sum(of), rest = (within ? sum(within) : total) - part;
        if (!exact && part <= goal * (part + rest)) continue;
        const k = Math.min(3, Math.max(1 / 3, goal * rest / ((1 - goal) * part)));   // 1回で大きく動かしすぎると、ほかの割合が壊れる
        for (const i of of) weights[i] *= k;
        total += (k - 1) * part;
      }
    }
    return weights;
  }
  const formulaPools = {};
  // 相手に出す式の全部 list と、その重さ weights。中身は相手とキーだけで決まるので、1度作ったら使い回す
  function formulaPool(rival, keys, C) {
    const id = `${rival}:${keys.join()}`;
    if (formulaPools[id]) return formulaPools[id];
    const list = [], names = [], known = {}, shown = speedBook(rival).flatMap(b => b.examples.map(x => x.n));
    const factorsOf = n => (n in known ? known[n] : (known[n] = shardsOf(n, keys, C)));
    for (const name of Object.keys(FORMULAS[rival].kinds)) {
      const [kind, form] = name.split('/');
      for (const f of KINDS[kind].make()) {
        const factors = !form || f.form === form ? factorsOf(f.n) : null;
        if (!factors || (FORMULAS[rival].tail && factors.every(p => keys.includes(p))) || shown.includes(f.n) || speedShowText(f.show).length > SHOW_MAX) continue;
        const parts = f.parts.filter(row => row.length < factors.length).map(Object.freeze);   // 素数まで分け切った段は、factors と同じなので入れない
        list.push(Object.freeze({ show: Object.freeze(f.show), kind, n: f.n, parts: Object.freeze(parts), factors: Object.freeze(factors) }));
        names.push(name);
      }
    }
    const weights = balance(list, names, FORMULAS[rival], keys);
    return (formulaPools[id] = { list, weights, total: weights.reduce((a, b) => a + b, 0) });
  }
  const copyShow = show => show.map(x => ({ ...x }));
  // 外へ渡す写し（受け取った側が書き換えても、出題と state は変わらない）
  const copyFormula = ({ show, kind, n, parts, factors }) => ({ show: copyShow(show), kind, n, parts: parts.map(row => row.slice()), factors: factors.slice() });
  function drawFormula(s, rng, C) {
    const { list, weights, total } = formulaPool(s.rival, s.keys, C), used = s.kami.past.map(f => f.n);
    let i;
    // 同じ対戦では、なるべく同じ数を出さない（式の見た目だけ違う物も）。直前と同じ数は、どんな時も出さない
    for (let tries = 0; tries < REDRAW_MAX; tries++) {
      let x = rng() * total;
      for (i = 0; i < list.length - 1 && x >= weights[i]; i++) x -= weights[i];
      const at = used.lastIndexOf(list[i].n);
      if (at < 0 || (tries >= REDRAW_MAX / 2 && at < used.length - 1)) break;
    }
    return list[i];
  }
  function speedFormulas(rival, deps) {
    needRival(rival);
    const C = core(deps), { list, weights, total } = formulaPool(rival, keysFor(rival, true, C), C);
    return list.map((f, i) => ({ ...f, chance: weights[i] / total }));
  }
  // 神のわざ（見ぬき方の書）。examples は文に出る例で、同じ数になる式は対戦に出さない
  const example = (n, ...show) => ({ n, show });
  const BOOKS = {
    product: { title: 'かけ算の わざ', examples: [example(770, num(35), op('×'), num(22))], lines: ['かけ算は 計算しない。べつべつに 分ける', '35×22 は、35 ＝ 5×7、22 ＝ 2×11', 'だから 2、5、7、11 で われる'] },
    bundle: {
      title: 'くくる わざ', examples: [example(370, num(37), op('×'), num(6), op('＋'), num(37), op('×'), num(4)), example(333, num(37), op('×'), num(12), op('−'), num(37), op('×'), num(3))],
      lines: ['同じ数が 2回 出てきたら、くくる', '37×6＋37×4 ＝ 37×(6＋4) ＝ 37×10', 'ひき算も 同じ。37×12−37×3 ＝ 37×(12−3) ＝ 37×9']
    },
    sq1: { title: '二乗ひく1の わざ', examples: [example(2303, num(48), SQ, op('−'), num(1))], lines: ['a²−1 は、1つ小さい数と 1つ大きい数の かけ算', '48²−1 ＝ 47×49', '49 ＝ 7×7 だから、7 で 2回 われる'] },
    sqdiff: { title: '二乗の差の わざ', examples: [example(2695, num(52), SQ, op('−'), num(3), SQ)], lines: ['a²−b² は、ひいた数と たした数の かけ算', '52²−3² ＝ (52−3)×(52＋3) ＝ 49×55', '49 ＝ 7×7、55 ＝ 5×11'] },
    repeat: {
      title: 'くりかえしの わざ', examples: [777, 3434, 1221, 1155].map(n => example(n, num(n))),
      lines: ['3つ 同じ数字は 111 で われる。777 ＝ 7×111、111 ＝ 3×37', '2けたの くりかえしは 101 で われる。3434 ＝ 34×101。101 は 素数', '1221 や 1155 の ならびは 11 で われる。1221 ＝ 11×111、1155 ＝ 11×105']
    },
    repeat6: {
      title: '6けたの わざ', examples: [286286, 343434].map(n => example(n, num(n))),
      lines: ['3けたの くりかえしは 7 と 11 と 13 で われる。286286 ＝ 286×1001、1001 ＝ 7×11×13', '2けたの くりかえしが 3回なら、343434 ＝ 34×10101、10101 ＝ 3×7×13×37']
    }
  };
  function speedBook(rival) {
    needRival(rival);
    const kinds = [...new Set(Object.keys(FORMULAS[rival].kinds).map(name => name.split('/')[0]))];
    return kinds.map(kind => ({ kind, title: BOOKS[kind].title, lines: BOOKS[kind].lines.slice(), examples: BOOKS[kind].examples.map(({ show, n }) => ({ show: copyShow(show), n })) }));
  }
  function drawNumber(s, rng, C) {
    const even = s.rival < EVEN_BANDS.length && !C.ownNumbers;
    let n;
    // 同じ数が続くと、数が変わったことに気づけない
    for (let i = 0; i < REDRAW_MAX; i++) {
      n = even ? evenNumber(s, rng, C) : bandNumber(s, rng, C);
      if (n !== s.n && (even || !mashable(s, n, C))) break;
    }
    return n;
  }
  function nextNumber(s, fx, C) {
    const rng = rngFor(s.seed, QUESTION, ++s.questionNo, C), formula = withFormula(s) ? drawFormula(s, rng, C) : null;
    s.n = s.rem = formula ? formula.n : drawNumber(s, rng, C);
    if (formula) {
      const { show, kind, parts } = formula;
      s.kami = { show, kind, parts, taken: [], readyAt: s.t + thinkTime(s, kind, C), past: [...s.kami.past, formula] };
    }
    s.lastTake = null;
    s.phase = 'play';
    s.phaseEndsAt = null;
    const cpu = changeStep(s);
    fx.push(formula ? { type: 'number', n: null, step: s.step, show: copyShow(formula.show), kind: formula.kind } : { type: 'number', n: s.n, step: s.step });
    return cpu;
  }
  // 先の時刻も過ぎた時刻も、同じだけ後ろへずらす（その間の時間は無かったことになる）
  function shift(s, ms) {
    for (const key of ['phaseEndsAt', 'deadline']) if (s[key] !== null) s[key] += ms;
    s.stepAt += ms;
    s.freeAt.me += ms;
    s.freeAt.cpu += ms;
    if (s.kami && s.kami.readyAt !== null) s.kami = { ...s.kami, readyAt: s.kami.readyAt + ms };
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
    if (s.kami) s.kami = { ...s.kami, taken: [...s.kami.taken, { p, who: ev.who }] };
    const point = ++s.points[ev.who];
    const cpu = changeStep(s);
    fx.push({ type: 'take', who: ev.who, by: ev.type, p, rem: isOpen(s) ? s.rem : null, point, step: s.step });
    if (s.rem === 1) {
      fx.push({ type: 'clear', who: ev.who, n: s.n, ...(s.kami && copyFormula(s.kami.past[s.kami.past.length - 1])) });
      s.phase = 'gap';
      s.phaseEndsAt = s.t + GAP_MS;
    }
    if (s.overtime || (s.mode === 'vs' && point >= GOAL)) finish(s, fx);
    return cpu;
  }
  // その強さの、対戦のおてつきの罰。上の強さでなければ、ふつうの罰
  const speedPenalty = strength => ({ ...(own(UPPER, strength) || { miss: MISS }).miss });
  const penaltyOf = s => (s.mode === 'vs' ? speedPenalty(s.strength) : MISS);
  // おてつきの罰のかけら。ひとりの時は相手がいないので、減るだけ。延長は「次の1こを取った方の勝ち」なので、おてつきでは決めない
  function giveShard(s, fx, from) {
    if (s.overtime) return;
    const { give } = penaltyOf(s), lost = Math.min(give, s.points[from]);
    s.points[from] -= lost;
    if (s.mode === 'solo') {
      fx.push({ type: 'gift', to: 'none', taken: lost > 0 });
      return;
    }
    const to = from === 'me' ? 'cpu' : 'me', got = Math.min(give, GOAL - s.points[to]);
    s.points[to] += got;
    fx.push({ type: 'gift', to: to === 'me' ? 'you' : 'cpu', taken: lost > 0, ...(s.kami && { got, lost }) });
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
    if (s.kami && last && last.who !== ev.who && ev.type === 'tap' && ev.p === last.p && since < GRACE_MS) return passed();   // 相手と同じ素数を、罰なしで試させない
    if (isRight(ev, s.rem, C)) return takeShard(s, fx, ev, ev.type === 'tap' ? ev.p : s.rem);
    // 相手が取ったのと入れちがいに押した手（前の数なら正しかった手）だけは見のがす
    if (last && last.who !== ev.who && since < GRACE_MS && isRight(ev, last.from, C)) return passed();
    s.freeAt[ev.who] = s.t + penaltyOf(s).restMs;
    fx.push({ type: 'miss', who: ev.who, by: ev.type, p: ev.type === 'tap' ? ev.p : null, rem: isOpen(s) ? s.rem : null });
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
    if (s.strength === 'hard' || own(UPPER, s.strength)) return 1;
    const row = MERCY.find(([lead]) => s.points.cpu - s.points.me >= lead);
    return row ? row[1] : 1;
  }
  // 鬼・神・絶対神は、おてつきをせず、ばらつきが半分で、反応の基準が専用の表になる。鬼の、出る数とキーは同じ
  function opponentOf(s) {
    const rival = RIVALS[s.rival];
    if (!own(UPPER, s.strength)) return rival;
    return { base: UPPER[s.strength].pace[s.rival], jitter: rival.jitter / 2, miss: 0 };
  }
  function speedThinkMs(rival, kind, strength) {
    if (!withFormula({ mode: 'vs', strength })) throw new RangeError(`式で出す強さではない: ${strength}`);   // 渡し忘れを、短い時間のまま通さない
    const { weight } = KINDS[kind];
    return KAMI_THINK[rival] * (typeof weight === 'number' ? weight : weight[strength]);
  }
  // 式が出てから、考え終わるまでの ms。式の番号だけで決め、手番の数では変わらない
  function thinkTime(s, kind, C) {
    const rng = rngFor(s.seed, THINK, s.questionNo, C);
    return speedThinkMs(s.rival, kind, s.strength) * (1 + (rng() * 2 - 1) * opponentOf(s).jitter);
  }
  function speedCpuPlan(s, deps) {
    if (s.mode !== 'vs' || s.phase !== 'play') return null;
    const C = core(deps), rival = opponentOf(s);
    const rng = rngFor(s.seed, CPU, s.cpuTurn, C);
    const prime = C.isPrime(s.rem);
    const p = C.smallestFactor(s.rem);
    const flat = own(UPPER, s.strength) && !UPPER[s.strength].byPrime;   // 残りの数を見せない絶対神では、相手の次の手も、素数の重さで変えない
    const weight = flat ? 1 : prime && p > EASY_PRIME_MAX ? HARD_WEIGHT : FACTOR_WEIGHT[p] || HARD_WEIGHT;
    const wobble = 1 + (rng() * 2 - 1) * rival.jitter;
    const reaction = Math.max(MIN_REACTION_MS, rival.base * weight * STRENGTH[s.strength] * mercy(s) * wobble);
    // 式の1こ目は、考え終わる時刻ちょうど。その後も、残りの数が見えないうちは、人が先に取った時も、考え終わるまでは打たない。神で残りが見えた後は、鬼と同じ
    const moveAt = isOpen(s) ? s.cpuFrom + reaction : s.lastTake === null ? s.kami.readyAt : Math.max(s.cpuFrom + reaction, s.kami.readyAt);
    const right = prime ? { type: 'declare' } : { type: 'tap', p };
    return {
      delay: Math.max(MIN_REACTION_MS, Math.round(moveAt - s.t)),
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
      n: hidden || !isOpen(s) ? null : s.n,
      rem: hidden || !isOpen(s) ? null : s.rem,
      step: s.step,
      keys: s.keys,
      me: s.points.me, cpu: s.points.cpu,
      freeze: { me: s.t === null ? 0 : left(s.freeAt.me), cpu: s.t === null ? 0 : left(s.freeAt.cpu) },
      timeLeft: s.deadline === null ? LIMIT_MS[s.mode] : left(s.deadline),
      overtime: s.overtime,
      countdown,
      pauseCosts: s.pauses >= PAUSE_FREE,
      ...(s.kami && { kami: hidden ? null : { show: copyShow(s.kami.show), kind: s.kami.kind, taken: s.kami.taken.map(x => ({ ...x })) } }),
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
    return { done, won, me, cpu, margin, stars, timeUp: done && s.t >= s.deadline, advice: done ? adviceFor(margin) : null, ms, ...(s.kami && { list: done ? s.kami.past.map(copyFormula) : null }) };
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
    return Math.floor(total * (own(UPPER, strength) || { xpMul: 1 }).xpMul * (replayHalf ? 0.5 : 1));
  }

  const api = {
    RIVALS, ONI_BASE, UPPER, KAMI_THINK, ZETTAI_NEXT, GOAL, LIMIT_MS, COUNT_MS, RESUME_COUNT_MS, GAP_MS, FREEZE_MS, GRACE_MS, MIN_REACTION_MS, MISS_GIFT_EVERY, MISS_GIFT, DOUBLE_TAP_MS, PAUSE_FREE, PAUSE_COST,
    speedInit, speedStep, speedCpuPlan, speedView, speedResult, suggestStrength, speedXp, speedPenalty, speedFormulas, speedShowText, speedThinkMs, speedBook,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_SPEED = api;
})(typeof window !== 'undefined' ? window : null);
