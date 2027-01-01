// かけ算の峠・分配の塔の、神ハードと絶対神ハードの難しさの表を出す道具（試験ではない）。
//   node tests/kami-rates.mjs mul|dl      神
//   node tests/zkami-rates.mjs mul|dl     絶対神（神との比べも）
//   node tests/land-rates.mjs time        最初の1問が出るまでの時間（回すたびに変わるので、表とは分ける）
// 種はこのファイルに書いた数だけで決まる。何度回しても同じ表になる。線から1つでも外れたら ✖ を出して終了コード 1。
// (1) 考えない解き手は、どの間も 2% 未満。正しい解き手は 100%。絶対神は、同じ解き手で 絶対神 ≦ 神
//     出せる札が無くなった解き手は、止まらずに でたらめの札へ替える（止まっただけの 0% を、解けない証拠にしない）。替えた回の割合は別の列に出す
// (2) 計算を1手ごとに 3% でまちがえる解き手（見える値では直らない）で、神 ≦ その国の鬼の同じ面、絶対神 ≦ 神。鬼の側は hard-rates.mjs の「じょうず」と同じ種・同じ回数
// (3) 置きまちがえる解き手（zkami-rates.mjs の (c) と同じ）で、絶対神 ＜ 神・8面は神の半分以下
// (4) 作れる問題は、1回の中でその形が出うる回数の 10倍以上で、1つの面に 5000 まで
// (5) 1回の経験値（全部いっぱつ・レベル99）は 2000 以下（記録に入る1回の上限）
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { SOLVERS, playRuns, placed, think, split, numbersIn, randomCards, isTried, fermatFacts } from './kami-rates.mjs';
import { slipRate, supply, SLIPS } from './zkami-rates.mjs';
import { calcRate, slipHand, CALC_SLIP } from './hard-rates.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), KAMI = require('../adventure-kami.js');
const STAGES = Array.from({ length: CORE.RULES.STAGES }, (_, i) => i + 1), BOSS = CORE.RULES.BOSS_STAGE;
const RUNS = 2000, CALC_RUNS = 20000, LINE = 0.02, TIMES = 10, POOL_MAX = 5000, XP_MAX = 2000, LAND_SEED = { mul: 1, dl: 2 };
const NAMES = { mul: 'かけ算の峠', dl: '分配の塔' }, TIERS = { kami: '神', zkami: '絶対神' };

/* ---------- 1問の手数 ---------- */
// 書のやり方の中の「数の計算」だけを数える（えらぶ・くらべる・ならべる は数えない）。数字を見る前に決めた。表に合わせて変えない
//   素因数分解は、わる回数（素因数の数 − 1） ／ まとめは、かっこの中のたし算 1手を足す
//   二乗の差は、ひく・何の2乗か・ひく・たす の4手。ヒントが無い時は、平方数を1つためすごとに 2乗と ひき算の2手、あとの3手
const cuts = list => list.reduce((n, x) => n + split(x).length - 1, 0);
const STEPS = {
  lcm: q => cuts(q.nums), gcd: q => cuts(q.nums), square: q => cuts([q.n]), times: q => cuts(q.nums), fill: q => cuts([...q.left, ...q.right]),
  bundle: q => cuts([q.a, q.parts[0] + q.parts[1]]) + 1,
  fermat: q => (q.help ? 4 : 2 * ((q.answer[0] + q.answer[1]) / 2 - Math.ceil(Math.sqrt(q.n)) + 1) + 3)
};
export const stepsOf = q => STEPS[q.kind](q);
// 1手ごとに slip でまちがえる解き手のクリア率と、1問の手数の平均。正解の札は本物の口で置く
export function calcSlip(tier, land, stage, slip, runs = CALC_RUNS) {
  const rng = CORE.makeRng(stage * 1000 + LAND_SEED[land] * 7 + (tier === 'zkami' ? 500 : 0));
  let cleared = 0, steps = 0, asked = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode: tier, land, stage });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, {});
      const n = stepsOf(run.q), ok = (1 - slip) ** n;
      steps += n; asked++;
      while (CORE.missesLeft(run) > 0 && rng() >= ok) run = { ...run, play: { ...run.play, mistakes: run.play.mistakes + 1 } };
      if (CORE.missesLeft(run) > 0) run = { ...run, play: KAMI.kamiAct(run.q, placed(run.q, run.play, think(run.q)), { type: 'send' }).play };
      run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
    }
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return { rate: cleared / runs, steps: steps / asked };
}

/* ---------- 考えない解き手 ---------- */
const fresh = (lists, seen) => lists.find(cards => cards.length && !isTried(cards, seen)) || null;
// 2つの数の差を素因数分解して置く（小さい差から）
function gaps(q, rng, { seen }) {
  const list = q.nums.flatMap((a, i) => q.nums.slice(i + 1).map(b => b - a)).sort((a, b) => a - b);
  return fresh(list.map(split).filter(cards => cards.every(p => p <= 47)), seen);
}
// seed は種（変えない）・kind はその種類だけの手（ほかの種類の問題では「早とちり」と同じ札）・free は線を当てない
export const LAND_SOLVERS = {
  ...Object.fromEntries(Object.entries(SOLVERS).filter(([, s]) => !s.right).map(([name, s], i) => [name, { seed: i, cards: s.cards, kind: i < 4 ? undefined : 'fermat', free: s.free === true }])),
  '項の差を分けて置く': { seed: 21, kind: 'gcd', cards: gaps },
  'いちばん小さい項を分けて置く': { seed: 22, kind: 'gcd', cards: (q, rng, { seen }) => fresh([...q.nums].sort((a, b) => a - b).map(split), seen) },
  '右の数を分けて置く': { seed: 23, kind: 'fill', cards: (q, rng, { seen }) => fresh([q.right.flatMap(split), ...q.right.map(split)], seen) },
  '外の数と かっこの中の片方': { seed: 24, kind: 'bundle', cards: (q, rng, { seen }) => fresh(q.parts.map(p => split(q.a * p)).filter(cards => cards.every(x => x <= 47)), seen) },
  '式の数を全部 分けて置く': { seed: 25, cards: q => numbersIn(q).flatMap(split).slice(0, KAMI.KAMI_MAX_CARDS), free: true }
};
const kindsAt = (tier, land, stage) => Object.keys(KAMI.LAND_RULES[land][tier][stage].forms);
// 解き手1人の { rate, swapped でたらめに替えた回の割合 }。その種類が出ない間は null
export function wildRate(tier, land, stage, name, runs = RUNS) {
  const { seed, cards, kind } = LAND_SOLVERS[name];
  if (kind && !kindsAt(tier, land, stage).includes(kind)) return null;
  const rng = CORE.makeRng(LAND_SEED[land] * 100000 + stage * 100 + seed);
  let swaps = 0;
  const hand = (q, r, ctx) => {
    const sendable = list => { const now = list && list.length ? placed(q, KAMI.kamiStart(q), list) : null; return Boolean(now) && KAMI.kamiCan(q, now).send && !isTried(list, ctx.seen); };
    let list = (kind && q.kind !== kind ? SOLVERS.早とちり.cards : cards)(q, r, ctx);
    if (!sendable(list)) swaps++;
    while (!sendable(list)) list = randomCards(q, r);   // かけた数が大きすぎて置けない札も、選び直す
    return list;
  };
  const { rate, stuck } = playRuns({ tier, land, stage }, hand, rng, runs);
  return { rate, stuck, swaps: swaps / runs };
}

/* ---------- 1回の経験値 ---------- */
export function fullXp(tier, land, stage) {
  const rng = CORE.makeRng(1);
  let run = CORE.startRun({ mode: tier, land, stage, level: 99 });
  while (!CORE.runSummary(run).done) run = CORE.runAnswer(CORE.runNextQuestion(run, rng, {}), { solvedBy: 'first' });
  return CORE.runSummary(run).xp.total;
}

/* ---------- 表 ---------- */
export function printLand(tier, land) {
  const say = text => process.stdout.write(text + '\n'), pct = v => (v * 100).toFixed(2) + '%', table = (head, rows) => say([head, head.map(() => '---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n'));
  if (!NAMES[land] || !CORE.MODE_TABLE[tier].lands.includes(land)) { say(`まだ遊べない国です: ${land}（使えるのは ${Object.keys(NAMES).join('・')}）`); process.exitCode = 1; return; }
  let missed = 0;
  const check = ok => { if (!ok) missed++; return ok ? '' : ' ✖'; }, up = tier === 'zkami', where = stage => (stage === BOSS ? 'ボス' : String(stage));
  say(`### ${NAMES[land]}の${TIERS[tier]} (1) 考えない解き手のクリア率（1ます ${RUNS}回${up ? '・「絶対神／神」' : ''}。［ ］は、1回の中で でたらめの札に替えた回数の平均）\n`);
  const names = Object.keys(LAND_SOLVERS);
  table(['ステージ', '名前', '問題・いのち', ...names, '正しく考える', '止まった回'], STAGES.map(stage => {
    const { name, questions, lives } = KAMI.kamiStage(stage, tier, land);
    let halted = 0;
    const cells = names.map(who => {
      const got = wildRate(tier, land, stage, who), was = up ? wildRate('kami', land, stage, who) : null;
      if (!got) return '—';
      halted += got.stuck;
      return `${pct(got.rate)}${was ? `／${pct(was.rate)}` : ''} [${got.swaps.toFixed(1)}]${LAND_SOLVERS[who].free ? '（線なし）' : check(got.rate < LINE && (!was || got.rate <= was.rate))}`;
    });
    const right = playRuns({ tier, land, stage }, think, CORE.makeRng(stage), RUNS).rate;
    return [where(stage), name, `${questions}・${lives}`, ...cells, pct(right) + check(right === 1), pct(halted) + check(halted === 0)];
  }));
  say(`\n### (2) 計算を1手ごとに 3% でまちがえる解き手（1ます ${CALC_RUNS}回。面が進むほど下がるかには、線を当てない）\n`);
  const oni = STAGES.map(stage => calcRate('oni', land, stage, slipHand(CALC_SLIP.じょうず), CALC_RUNS)), kami = STAGES.map(stage => calcSlip('kami', land, stage, CALC_SLIP.じょうず)), mine = up ? STAGES.map(stage => calcSlip('zkami', land, stage, CALC_SLIP.じょうず)) : kami;
  table(['ステージ', '鬼', '神', ...(up ? ['絶対神'] : []), '1問の手数の平均'], STAGES.map((stage, i) => [where(stage), pct(oni[i]), pct(kami[i].rate) + check(kami[i].rate <= oni[i]), ...(up ? [pct(mine[i].rate) + check(mine[i].rate <= kami[i].rate)] : []), mine[i].steps.toFixed(2)]));
  say('\n### (3) 置きまちがえる解き手（札1枚ごと）\n');
  table(['まちがえる率', ...STAGES.map(where)], SLIPS.flatMap(e => {
    const was = STAGES.map(stage => slipRate('kami', stage, e, { land })), now = up ? STAGES.map(stage => slipRate('zkami', stage, e, { land })) : null;
    return [[`神 ${e * 100}%`, ...was.map(pct)], ...(now ? [[`絶対神 ${e * 100}%`, ...now.map((v, i) => pct(v) + check(v < was[i] && (STAGES[i] !== BOSS || v <= was[i] / 2)))]] : [])];
  }));
  say('\n### (4) 作れる問題の数\n');
  table(['ステージ', '種類・形', '作れる問題', '1回に出うる回数', '何倍か', '答えの札', '面の合計'], STAGES.flatMap(stage => {
    const list = supply(tier, stage, land), total = list.reduce((n, x) => n + x.all.length, 0);
    return list.map(({ kind, form, all, most }, i) => { const sizes = all.map(q => q.answer.length); return [where(stage), `${kind} ${form}`, all.length, most, (all.length / most).toFixed(1) + check(all.length >= most * TIMES), `${Math.min(...sizes)}〜${Math.max(...sizes)}枚`, i ? '' : total + check(total <= POOL_MAX)]; });
  }));
  say('\n### (5) 1回の経験値（全部いっぱつ・レベル99）\n');
  table(['ステージ', ...STAGES.map(where)], [['経験値', ...STAGES.map(stage => { const v = fullXp(tier, land, stage); return v + check(v <= XP_MAX); })]]);
  const fermat = STAGES.filter(stage => kindsAt(tier, land, stage).includes('fermat'));
  if (fermat.length) say(`\n### 二乗の差の問題（1ます ${RUNS}問・率は、1問を最初の1回で当てる率）\n`);
  for (const stage of fermat) { const { all, near, hit } = fermatFacts(stage, RUNS, tier, land); say(`- ${where(stage)}: 出うる問題 ${all}種類 ／ 答えが何番目に近いか→問題数 ${Object.entries(near).map(([k, n]) => `${k}→${n}`).join('・')} ／ ${Object.entries(hit).map(([k, v]) => `${k} ${pct(v)}`).join('・')}`); }
  say(missed ? `\n満たしていない線 ${missed}件` : '\n線は全部みたした');
  process.exitCode = missed ? 1 : 0;
}
// 読み込んだばかりの部品で、その面の最初の1問（問題の一覧づくりから）と、次の1問にかかる時間
function printTimes() {
  const file = require.resolve('../adventure-kami.js'), was = require.cache[file];
  for (const land of Object.keys(NAMES)) for (const tier of Object.keys(TIERS)) {
    if (!KAMI.LAND_RULES[land]) continue;
    process.stdout.write(`${NAMES[land]} ${TIERS[tier]}: ${STAGES.map(stage => {
      delete require.cache[file];
      const part = require(file), { forms, order } = part.LAND_RULES[land][tier][stage], rng = CORE.makeRng(1), count = order ? order.length : Object.keys(forms).length, past = [], times = [];
      for (let i = 0; i < count; i++) { const a = performance.now(); past.push(part.kamiQuestion(stage, rng, { tier, land, past })); times.push(performance.now() - a); }
      return `${stage}面 ${Math.max(...times).toFixed(1)}ms`;
    }).join('・')}\n`);
  }
  require.cache[file] = was;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) printTimes();
