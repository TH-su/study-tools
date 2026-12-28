// ハード・鬼ハード・裏モードと、素数スピードの「鬼」が、どのくらい難しいかの表を出す道具（試験ではない）。
//   node tests/hard-rates.mjs            全部
//   node tests/hard-rates.mjs forest     森だけ（ほかに lands 峠・分配・里 ／ speed 素数スピード）
// 模擬の遊び手に、core・speed の本物の口で遊ばせて数える。種を決めてあるので、何度回しても同じ表になる。
// 遊び手の率は仮置き（材料は公開の素数当てゲームの実測で、大人も含む）。実機の手ざわりは、この表では分からない。
// 満たす線を1つでも外れたら、その行を ✖ で出して終了コード 1。hard.test.js も、ここの数え方を借りる
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const KOTOWAZA = require('../kotowaza-data.js');

const STAGES = Array.from({ length: CORE.RULES.STAGES }, (_, i) => i + 1);
const RUNS = 2000, DUELS = 1000;
const pct = v => `${(v * 100).toFixed(1)}%`;
const pickOne = (list, rng) => list[Math.floor(rng() * list.length)];

/* ---------- 森 ---------- */
// slip キーの押しまちがい（1手ごと）
// lure 残りが合成数の時に「素数だ！」と言ってしまう率。three 3×（13以上の素数）、ほかは いちばん小さい割れる素数ごと
// doubt 残りが 47 より大きい素数の時に、キーを押してしまう率
export const PLAYERS = {
  完ぺき: { slip: 0, lure: { three: 0, 7: 0, 11: 0, 17: 0 }, doubt: 0 },
  じょうず: { slip: 0.03, lure: { three: 0.08, 7: 0.10, 11: 0.20, 17: 0.30 }, doubt: 0.10 },
  ふつう: { slip: 0.08, lure: { three: 0.25, 7: 0.20, 11: 0.35, 17: 0.50 }, doubt: 0.25 }
};
function lureOf(rem, p, lure) {
  if (p === 3) return rem / 3 >= 13 && CORE.isPrime(rem / 3) ? lure.three : 0;
  if (p < 7) return 0;
  return p === 7 ? lure[7] : p < 17 ? lure[11] : lure[17];
}
// 次の1手。「素数だ！」が違った後は、合成数だと分かっているので、同じ残りには もう言わない
function nextMove(q, st, who, told, rng) {
  const p = CORE.smallestFactor(st.rem), prime = p === st.rem, wrong = q.keys.filter(k => st.rem % k !== 0);
  if (prime && !q.keys.includes(p)) return rng() < who.doubt ? { type: 'tap', p: pickOne(q.keys, rng) } : { type: 'declare' };
  if (!prime && !told && rng() < lureOf(st.rem, p, who.lure)) return { type: 'declare' };
  if (wrong.length && rng() < who.slip) return { type: 'tap', p: pickOne(wrong, rng) };
  return prime ? { type: 'declare' } : { type: 'tap', p };
}
// 裏モード（q.blind）で、割った後の残りを覚えまちがえる率（1度でも割った後の、1手ごと）。覚えまちがえた手は、割れないキーを押す。完ぺきの遊び手は覚えまちがえない。値は仮置き
export const FORGET = 0.05;
function solveForest(run, who, rng, memory) {
  let toldAt = 0;
  while (CORE.missesLeft(run) > 0) {
    const { q, play } = run, wrong = q.keys.filter(k => play.rem % k !== 0);
    const lost = q.blind && who !== PLAYERS.完ぺき && play.taken.length > 0 && memory() < FORGET && wrong.length > 0;
    const r = CORE.pfAct(q, play, lost ? { type: 'tap', p: pickOne(wrong, memory) } : nextMove(q, play, who, toldAt === play.rem, rng));
    if (r.result === 'miss' && r.hint.startsWith('まだ われるよ')) toldAt = play.rem;
    run = { ...run, play: r.st };
    if (r.result === 'finished') break;
  }
  return CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
}
// seedAs は、種を借りる遊び方。裏は、ハードと同じ問題で比べる（覚えまちがいの乱数は、問題の列を変えないように別に持つ）
export function forestRate(mode, stage, name, runs = RUNS, seedAs = mode) {
  const rng = CORE.makeRng(stage * 1000 + seedAs.length * 17 + name.length), memory = CORE.makeRng(stage * 1000 + name.length + 500000);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode, land: 'pf', stage });
    while (!CORE.runSummary(run).done) run = solveForest(CORE.runNextQuestion(run, rng, {}), PLAYERS[name], rng, memory);
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
const HANDS_MAX = 200;   // 1問の手数の上限。こえたら例外（決まりをこわした時に、終わらなくならないように）
// 残りを覚えない解き手（裏の森）を遊ばせる。hand(q, press) は1問の解き方。press(手, あける時間ms) は結果を返し、もう答えられない時は null
function blindRate(stage, runs, hand) {
  const rng = CORE.makeRng(stage * 1000 + 77);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode: 'lap2', land: 'pf', stage });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, {});
      const { q } = run;
      let t = 0, done = false, hands = 0;
      hand(q, (action, gap = 1000) => {
        if (done || CORE.missesLeft(run) === 0) return null;
        if (++hands > HANDS_MAX) throw new Error(`1問で ${HANDS_MAX} 手をこえた: ${stage}面 ${q.n}`);
        t += gap;
        const r = CORE.pfAct(q, run.play, { ...action, t });
        run = { ...run, play: r.st };
        done = r.result === 'finished';
        return r.result;
      });
      run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
    }
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
const DECLARE = { type: 'declare' }, tapOf = p => ({ type: 'tap', p }), dividing = q => q.keys.filter(p => q.n % p === 0);
// はじめの数を割る素数だけは分かり、小さい順に gap ミリ秒おきに押して、最後に「素数だ！」と言う。way は、次の素数へ移る時:
//   'miss' はずれと言われるまで同じキーを押し続ける ／ 'silent' 反応が無くなったら移る（連打の返事を手がかりにする） ／ 'once' どの素数も1回だけ
export function mashRate(stage, way, gap, runs = RUNS) {
  return blindRate(stage, runs, (q, press) => {
    for (const p of dividing(q)) for (let more = true; more;) {
      const got = press(tapOf(p), gap);
      more = got !== null && got !== 'finished' && (way === 'miss' ? got !== 'miss' : way === 'silent' && got === 'divided');
    }
    while (press(DECLARE) === 'miss');
  });
}
// 数の形: 小さい順の素数ごとの、使う回数（2×2×3×7 → '211'）
export const shapeOf = q => dividing(q).map(p => q.factors.filter(f => f === p).length).join('');
// その面で出る形の割合 [[形, 割合], …]（多い順）
export function shapeShares(stage, count = 40000) {
  const rng = CORE.makeRng(stage * 7919), seen = new Map();
  for (let i = 0; i < count; i++) {
    const shape = shapeOf(CORE.runNextQuestion(CORE.startRun({ mode: 'lap2', land: 'pf', stage }), rng, {}).q);
    seen.set(shape, (seen.get(shape) || 0) + 1);
  }
  return [...seen].map(([shape, n]) => [shape, n / count]).sort((a, b) => b[1] - a[1]);
}
const isOneLeft = (shape, took) => shape.reduce((sum, n, i) => sum + n - took[i], 0) === 1;   // 残りが素数1つ（「素数だ！」が当たる）
// 今の割り方 took から先で、いちばん当たりやすい次の手（押す素数の番号。「素数だ！」は -1）。もう分からなければ -1
function bestPress(open, took) {
  const share = new Map(open.map(([shape, v]) => [shape.join(), v])), most = took.map((_, i) => Math.max(0, ...open.map(([shape]) => shape[i]))), seen = new Map();
  const best = at => {   // at まで割った後に、これから当たる割合と、次の手
    const key = at.join();
    if (seen.has(key)) return seen.get(key);
    const next = at.map((n, i) => (n < most[i] ? at.map((m, k) => m + (k === i ? 1 : 0)) : null));
    let out = [next.reduce((sum, to) => sum + ((to && share.get(to.join())) || 0), 0), -1];
    next.forEach((to, i) => {
      if (!to) return;
      const v = (share.get(to.join()) || 0) + best(to)[0];
      if (v > out[0]) out = [v, i];
    });
    seen.set(key, out);
    return out;
  };
  return best(took)[1];
}
// 決まった押し方をする解き手。残りは計算しない。way は:
//   'best' いちばん得な手。割れる素数の数だけは見えているので、出る形の割合から、いちばん当たりやすい押す順を選ぶ（素数を押し切っても、残りが素数1つの時に「素数だ！」と言っても当たるので、1つの順が いくつもの形に当たる）。
//          はずれたら、返事に合う形だけを残して選び直す
//   'most' いちばん多い形を そのまま押す（割れる素数の数が同じ物の中で）。はずれたら、2番目・3番目に多い形の残りを押す
//   'two' いちばん小さい素数を2回・ほかを1回ずつ ／ 'twoRetry' それで はずれた後だけ、小さい順に1つずつ押し足す
export function guessRate(stage, way, runs = RUNS) {
  const shares = way === 'best' || way === 'most' ? shapeShares(stage).map(([shape, v]) => [[...shape].map(Number), v]) : null;
  return blindRate(stage, runs, (q, press) => {
    const primes = dividing(q);
    if (way === 'best') {
      const took = primes.map(() => 0);
      let open = shares.filter(([shape]) => shape.length === primes.length);   // まだありうる形
      for (;;) {
        const at = bestPress(open, took);
        const got = press(at < 0 ? DECLARE : tapOf(primes[at]));
        if (got === null || got === 'finished') return;
        if (got === 'divided') { took[at]++; open = open.filter(([shape]) => shape[at] >= took[at]); }
        else open = open.filter(([shape]) => (at < 0 ? !isOneLeft(shape, took) : shape[at] === took[at]));
      }
    }
    if (way === 'most') {
      const took = primes.map(() => 0);
      for (const [shape] of shares.filter(([s]) => s.length === primes.length && s.reduce((a, b) => a + b, 0) > 1)) {
        if (shape.some((n, i) => n < took[i])) continue;   // もう多く割ったので、この形ではない
        const taps = shape.flatMap((n, i) => Array(n - took[i]).fill(i));
        let got = taps.length ? 'divided' : null;
        while (got === 'divided') {
          const at = taps.shift();
          got = press(taps.length ? tapOf(primes[at]) : DECLARE);
          if (got === 'divided') took[at]++;
          if (got === null || got === 'finished') return;
        }
      }
      while (!['finished', null].includes(press(DECLARE)));
      return;
    }
    let plan = [primes[0], ...primes].map(tapOf).concat(DECLARE), next = 0;
    for (;;) {
      const action = plan.shift() || DECLARE, got = press(action);
      if (got === null || got === 'finished') return;
      if (way === 'twoRetry' && action === DECLARE) plan = [tapOf(primes[next++ % primes.length]), DECLARE];
    }
  });
}
export const MASH_HANDS = [['miss', 200, 'はずれるまで連打 200ms'], ['miss', 900, '同 900ms'], ['silent', 200, '反応が無ければ次へ 200ms'], ['once', 900, '1回ずつ 900ms']];
export const GUESS_HANDS = [['most', 'いちばん多い形を そのまま'], ['best', 'いちばん得な決まった手'], ['two', '小さい素数だけ2回'], ['twoRetry', '同・はずれた後だけ押し足す']];
export const mashLine = stage => (stage >= 7 ? 0.02 : 0.05);   // どの解き手も、クリア率はこれ未満
// 鬼の線 [下, 上]（じょうずの遊び手）
export const ONI_LINES = stage => (stage <= 3 ? [0.30, 0.60] : stage <= 6 ? [0.10, 0.30] : stage === 7 ? [0, 0.15] : [0, 0.05]);

/* ---------- 出し方 ---------- */
const misses = [];
const say = text => process.stdout.write(text + '\n');
const check = (ok, what) => { if (!ok) misses.push(what); return ok ? '' : ' ✖'; };
function table(title, heads, rows) {
  say(`\n### ${title}\n\n| ${heads.join(' | ')} |\n|${heads.map(() => '---').join('|')}|`);
  for (const row of rows) say(`| ${row.join(' | ')} |`);
}
const stageName = stage => (stage === CORE.RULES.BOSS_STAGE ? 'ボス' : String(stage));

// 裏は、ハードよりクリア率が低い。両方とも 0% か 100% に張り付いた所だけは、同じを許して並べる
const stuck = [];
function harder(lap, hard, where) {
  if (lap === hard && (lap === 0 || lap === 1)) { stuck.push(where); return true; }
  return lap < hard;
}

// 裏の線: じょうずの遊び手で、鬼のクリア率の何倍より低いか
export const oniShare = stage => (stage < 7 ? 1 : 0.8);
function forest() {
  const names = Object.keys(PLAYERS), modes = [['stage', 'ふつう'], ['ura', 'ハード'], ['oni', '鬼'], ['lap2', '裏']];
  const rows = STAGES.map(stage => {
    const rate = Object.fromEntries(modes.map(([mode]) => [mode, Object.fromEntries(names.map(name => [name, forestRate(mode, stage, name, RUNS, mode === 'lap2' ? 'ura' : mode)]))]));
    return [stageName(stage), ...modes.flatMap(([mode]) => names.map(name => {
      const v = rate[mode][name], where = `森 ${mode} ${stageName(stage)} ${name} ${pct(v)}`;
      let ok = name !== '完ぺき' || v === 1;
      if (name === 'じょうず' && mode === 'ura') ok = v < rate.stage[name];
      if (name === 'じょうず' && mode === 'oni') ok = v >= ONI_LINES(stage)[0] && v <= ONI_LINES(stage)[1];
      if (name !== '完ぺき' && mode === 'lap2') ok = harder(v, rate.ura[name], where);
      if (name === 'じょうず' && mode === 'lap2') ok = ok && v < rate.oni[name] * oniShare(stage);
      if (name === 'ふつう' && mode === 'oni' && stage === CORE.RULES.BOSS_STAGE) ok = v < 0.01;
      return pct(v) + check(ok, where);
    }))];
  });
  table(`素因数の森のクリア率（1ます ${RUNS}回）`, ['ステージ', ...modes.flatMap(([, label]) => names.map(name => `${label}・${name}`))], rows);
  table('森の裏の、残りを覚えない解き手のクリア率', ['ステージ', ...MASH_HANDS.map(([, , label]) => label)], STAGES.map(stage => {
    const rate = MASH_HANDS.map(([way, gap]) => mashRate(stage, way, gap)), [, , silent, once] = rate;
    if (silent > once) misses.push(`連打の得 ${stageName(stage)} ${pct(silent)}・1回ずつ ${pct(once)}`);
    return [stageName(stage), ...rate.map((v, i) => pct(v) + check(v < mashLine(stage), `残りを覚えない解き手 ${stageName(stage)} ${MASH_HANDS[i][2]} ${pct(v)}`))];
  }));
  table('森の裏の、決まった押し方をする解き手のクリア率と、出る形の割合', ['ステージ', ...GUESS_HANDS.map(([, label]) => label), '多い形（2×2×3×7 は 211）'], STAGES.map(stage => [
    stageName(stage),
    ...GUESS_HANDS.map(([way, label]) => { const v = guessRate(stage, way); return pct(v) + check(v < mashLine(stage), `決まった押し方 ${stageName(stage)} ${label} ${pct(v)}`); }),
    shapeShares(stage).slice(0, 5).map(([shape, v]) => `${shape} ${pct(v)}`).join('・')
  ]));
}

/* ---------- 峠・分配・里 ---------- */
// 1問ごとに、率 p で分かる。里で分からない時は、残った選択肢を当てずっぽう
function solveByRate(run, p, rng) {
  const { land } = run.q, guess = land === 'kj' ? run.q.choices.length : 0;
  let left = CORE.missesLeft(run), miss = 0;
  for (; left > 0; left--, miss++) if (rng() < p || (guess && rng() < 1 / (guess - miss))) return CORE.runAnswer(run, { solvedBy: miss ? 'retry' : 'first' });
  return CORE.runAnswer(run, { solvedBy: 'shown' });
}
export function landRate(mode, land, stage, p, seedAs = mode, runs = RUNS) {
  const rng = CORE.makeRng(stage * 100 + Math.round(p * 100) + land.charCodeAt(0) * 7 + seedAs.length);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode, land, stage });
    while (!CORE.runSummary(run).done) run = solveByRate(CORE.runNextQuestion(run, rng, { kotowaza: KOTOWAZA }), p, rng);
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
function lands() {
  const rates = [0.70, 0.85, 0.95, 1], rows = [];
  for (const land of ['mul', 'dl', 'kj']) for (const stage of [1, 4, 7, 8]) {
    const cells = rates.flatMap(p => {
      const plain = landRate('stage', land, stage, p), ura = landRate('ura', land, stage, p);
      return [pct(plain), pct(ura) + check(p === 1 ? ura === 1 && plain === 1 : ura < plain, `${land} ${stage} いっぱつ率${p}: ふつう ${pct(plain)}・ハード ${pct(ura)}`)];
    });
    rows.push([CORE.LAND_NAMES[land], stageName(stage), ...cells]);
  }
  table(`峠・分配・里のクリア率（1ます ${RUNS}回）`, ['国', 'ステージ', ...rates.flatMap(p => [`${p.toFixed(2)} ふつう`, `${p.toFixed(2)} ハード`])], rows);
  // 裏。この遊び手の いっぱつ率は、問題の段が上がっても変わらない。だから、率の差は クリアの決まり（1〜3面は問題が2問多い・4面からは全部いっぱつ・7面とボスは その場で終わる）だけから出る
  const lap = [];
  for (const land of ['mul', 'dl', 'kj']) for (const stage of STAGES) {
    lap.push([CORE.LAND_NAMES[land], stageName(stage), ...rates.flatMap(p => {
      const hard = landRate('ura', land, stage, p), v = landRate('lap2', land, stage, p, 'ura');
      return [pct(hard), pct(v) + check(p === 1 ? v === 1 : harder(v, hard, `${land} ${stageName(stage)} いっぱつ率${p}`), `${land} ${stageName(stage)} いっぱつ率${p}: ハード ${pct(hard)}・裏 ${pct(v)}`)];
    })]);
  }
  table(`峠・分配・里の裏モードのクリア率（1ます ${RUNS}回）`, ['国', 'ステージ', ...rates.flatMap(p => [`${p.toFixed(2)} ハード`, `${p.toFixed(2)} 裏`])], lap);
}

/* ---------- 素数スピード ---------- */
const WEIGHT = { 2: 0.7, 3: 1.0, 5: 0.7, 7: 1.8, 11: 2.2 };   // 素数の重さ（adventure-speed.js の説明の表の写し）
export const weightOf = rem => {
  const p = CORE.smallestFactor(rem);
  return p === rem && p > 7 ? 2.6 : WEIGHT[p] || 2.6;
};
// 人の模型: 反応 ＝ base × 素数の重さ × ばらつき 0.25・おてつき 3%
export const quickHand = base => (s, missed, rng) => {
  const wrong = s.keys.filter(p => s.rem % p !== 0), p = CORE.smallestFactor(s.rem);
  const move = wrong.length && rng() < 0.03 ? { type: 'tap', p: pickOne(wrong, rng) } : p === s.rem ? { type: 'declare' } : { type: 'tap', p };
  return [base * weightOf(s.rem) * (0.75 + 0.5 * rng()), move];
};
// hand(様子, この数で外した回数, 乱数) → [押すまでのms, 手, again]。again が true なら、罰なしで捨てられた手の後にも、もう一度聞く
function duel(rival, strength, hand, seed) {
  let s = SPEED.speedInit({ mode: 'vs', rival, strength, seed }), t = 0, cpu = null, mine = null, key = '', no = 0, missed = 0;
  const rng = CORE.makeRng(seed * 31 + 7);
  const send = ev => {
    const r = SPEED.speedStep(s, { t, ...ev });
    s = r.state;
    if (r.fx.some(f => f.type === 'miss' && f.who === 'me')) missed++;
    if (r.cpu !== 'replan') return;
    const plan = SPEED.speedCpuPlan(s);
    cpu = plan && { at: t + plan.delay, ev: { ...plan.action, who: 'cpu', step: plan.step } };
  };
  send({ type: 'start' });
  while (s.phase !== 'done') {
    if (s.questionNo !== no) { no = s.questionNo; missed = 0; }
    if (s.phase === 'play' && key !== `${s.step}/${s.freeAt.me}`) {
      key = `${s.step}/${s.freeAt.me}`;
      const [ms, move, again] = hand(s, missed, rng);
      mine = { at: Math.max(t, s.freeAt.me) + ms, again, ev: { ...move, who: 'me', step: s.step } };
    }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ at, ev: { type: 'tick' } }));
    const next = [...due, cpu, mine].filter(Boolean).reduce((a, b) => (b.at < a.at ? b : a));
    if (next === cpu) cpu = null;
    if (next === mine) { if (mine.again) key = ''; mine = null; }
    t = Math.max(t, next.at);
    send(next.ev);
  }
  return SPEED.speedResult(s);
}
// base は人の反応の基準ms か、手を決める関数。from は最初の種
export function winRate(rival, strength, base, duels = DUELS, from = 1) {
  return duelStats(rival, strength, typeof base === 'function' ? base : quickHand(base), duels, from).won;
}
// 勝率 won と、点の差（自分−相手）の平均を ばらつきで割った値 edge。少ない回数で、強い手と弱い手を分ける時に使う
export function duelStats(rival, strength, hand, duels, from) {
  let won = 0, sum = 0, squares = 0;
  for (let i = 0; i < duels; i++) {
    const r = duel(rival, strength, hand, from + i);
    if (r.won) won++;
    sum += r.margin; squares += r.margin * r.margin;
  }
  const mean = sum / duels;
  return { won: won / duels, edge: mean / Math.sqrt(squares / duels - mean * mean + 0.01) };
}
// 鬼の線。相手の反応の基準（ONI_BASE）の何倍の速さの人か → 勝率の [下, 上]
export const SPEED_LINES = [[0.85, 0.85, 1], [1, 0.25, 0.60], [1.15, 0, 0.08]];
// わり算をしない手（2・3・5 で割れるかだけを見る）。[名前, 手, 勝率の上（線の無い物は null）]
const wait = [Infinity, { type: 'declare' }];
const byLook = (ms, otherwise) => s => {
  const p = [2, 3, 5].find(k => s.rem % k === 0);
  return p ? [ms, { type: 'tap', p }] : otherwise(s.rem) ? [ms, { type: 'declare' }] : wait;
};
export const LAZY_HANDS = [
  ['2・3・5 と 47までの素数だけ押す（1.3秒）', byLook(1300, rem => rem <= 47 && CORE.isPrime(rem)), 0.50],
  ['2・3・5 以外は全部「素数だ！」（0.7秒）', byLook(700, () => true), null]
];
function speed() {
  const who = i => `${i + 1}人目`;
  table(`素数スピード「鬼」の勝率（1ます ${DUELS}戦・H は人の反応の基準 ms・倍率は相手の基準との比）`,
    ['相手', '相手の基準', ...SPEED_LINES.map(([k]) => `H×${k.toFixed(2)} 鬼`), 'H×1.00 つよめ'],
    SPEED.ONI_BASE.map((base, i) => {
      const rates = SPEED_LINES.map(([k]) => winRate(i, 'oni', base * k)), hard = winRate(i, 'hard', base);
      const cells = SPEED_LINES.map(([k, low, high], n) => pct(rates[n]) + check(rates[n] >= low && rates[n] <= high, `素数スピード ${who(i)} H×${k} 鬼 ${pct(rates[n])}`));
      return [who(i), String(base), ...cells, pct(hard) + check(rates[1] < hard, `素数スピード ${who(i)} 鬼 ${pct(rates[1])} が つよめ ${pct(hard)} より低くない`)];
    }));
  table('わり算をしない手の、鬼の勝率（1つ目は、どの相手でも 50% 以下。2つ目は大人の速さなので線は無い）', ['相手', ...LAZY_HANDS.map(([name]) => name)],
    SPEED.ONI_BASE.map((_, i) => [who(i), ...LAZY_HANDS.map(([name, hand, high]) => {
      const v = winRate(i, 'oni', hand);
      return pct(v) + (high === null ? '' : check(v <= high, `素数スピード ${who(i)} ${name} 鬼 ${pct(v)}`));
    })]));
  const bases = [1000, 1300, 1600];
  table('参考: 同じ速さの人の勝率（線は無い）', ['相手', ...bases.flatMap(h => [`H${h} つよめ`, `H${h} 鬼`])],
    SPEED.ONI_BASE.map((_, i) => [who(i), ...bases.flatMap(h => [pct(winRate(i, 'hard', h)), pct(winRate(i, 'oni', h))])]));
}

/* ---------- 入口 ---------- */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parts = { forest, lands, speed }, names = process.argv.slice(2);
  const unknown = names.filter(name => !Object.prototype.hasOwnProperty.call(parts, name));
  if (unknown.length) {
    process.stderr.write(`知らない名前: ${unknown.join('・')}（使える名前: ${Object.keys(parts).join('・')}）\n`);
    process.exit(2);
  }
  for (const name of names.length ? names : Object.keys(parts)) parts[name]();
  if (stuck.length) say(`\n両方とも 0% か 100% の所（同じを許した） ${stuck.length}件\n${stuck.map(x => `・${x}`).join('\n')}`);
  say(misses.length ? `\n満たしていない線 ${misses.length}件\n${misses.map(x => `✖ ${x}`).join('\n')}` : '\n線は全部みたした');
  process.exitCode = misses.length ? 1 : 0;
}
