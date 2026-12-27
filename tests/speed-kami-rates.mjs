// 素数スピードの「神」と「絶対神」が、どのくらい難しいかの表を出す道具（試験ではない）。
//   node tests/speed-kami-rates.mjs            2つとも
//   node tests/speed-kami-rates.mjs kami       神だけ（zettai で絶対神だけ）
// 作り物の人に、本物の口（speedInit・speedStep・speedCpuPlan）で対戦させて勝率を数える。対戦の進め方は hard-rates.mjs の winRate を借りる。
// 種を決めてあるので、何度回しても同じ表になる。線を1つでも外れたら ✖ を出して終了コード 1。speed-kami.test.js も、ここの型と線を借りる
// 「線なし」の型は、数字を見るだけ。ここに無い遊び方と、実機の手ざわりは、この表では分からない
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { winRate, quickHand, weightOf } from './hard-rates.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const DUELS = 1000;

/* ---------- 人の型 ---------- */
// 手は (様子, この数で外した回数, 乱数) → [押すまでのms, 手]。人は、画面に見えない物（相手が考え終わる時刻 readyAt）を使わない
const wait = [Infinity, { type: 'declare' }];
const DECLARE = 'declare', move = p => (p === DECLARE ? { type: 'declare' } : { type: 'tap', p });
const wobble = rng => 0.75 + 0.5 * rng();                                       // 人のばらつき（hard-rates.mjs の人と同じ）
const rightMove = s => { const p = CORE.smallestFactor(s.rem); return move(p === s.rem ? DECLARE : p); };
const remShown = s => SPEED.speedView(s, s.t).rem !== null;                     // 残りの数が画面に出ているか（神で1こ取られた後）
const fromNow = (s, at) => Math.max(0, at - Math.max(s.t, s.freeAt.me));
// 残りの数が見えている時の割り算。速さは、鬼の「H×1.00」の人と同じ
const divide = (s, missed, rng) => quickHand(SPEED.ONI_BASE[s.rival])(s, missed, rng);
// 式ごとに覚えておく事がある型。make は式が出た時に1回だけ動く
const perFormula = make => {
  let id = null, hand = null;
  return (s, missed, rng) => {
    const now = [s.seed, s.rival, s.strength, s.questionNo].join();
    if (now !== id) { id = now; hand = make(s, rng); }
    return hand(s, missed, rng);
  };
};
// 見ぬく人: 式を見て、割れる素数が全部分かる。考える時間も次の手も、相手の k 倍の時間（おてつきなし）
const seer = k => perFormula((s0, rng0) => {
  const ready = s0.t + SPEED.speedThinkMs(s0.rival, s0.kami.kind) * k * wobble(rng0);
  return (s, missed, rng) => {
    if (remShown(s)) return [SPEED.ONI_BASE[s.rival] * k * weightOf(s.rem) * wobble(rng), rightMove(s)];
    return [Math.max(fromNow(s, ready), s.lastTake ? SPEED.ZETTAI_NEXT[s.rival] * k * wobble(rng) : 0), rightMove(s)];
  };
});
// 計算する人: 12〜20秒かけて式を数にしてから割る。peek は、待つうちに残りの数が見えたら、すぐ割り始める人
const reckon = peek => perFormula((s0, rng0) => {
  const ready = s0.t + 12000 + 8000 * rng0();
  return (s, missed, rng) => {
    const [ms, act] = divide(s, missed, rng);
    return peek && remShown(s) ? [ms, act] : [Math.max(fromNow(s, ready), s.t >= ready ? ms : 0), act];
  };
});
// 並びを順に押す人。stick は、当たったら同じ素数をもう1度押す。then は、残りの数が見えたら割り算に切りかえる
const press = (listOf, ms, { stick = false, then = null } = {}) => perFormula(s0 => {
  const list = listOf(s0);
  let i = -1;
  return (s, missed, rng) => {
    if (then && remShown(s)) return then(s, missed, rng);
    if (!(stick && i >= 0 && s.lastTake && s.lastTake.who === 'me' && s.lastTake.p === list[i])) i++;
    return i < list.length ? [ms, move(list[i])] : wait;
  };
});
const onKeys = list => s => list.filter(p => s.keys.includes(p));
// 相手が取った直後に押す人
const afterCpu = (low, high, pick) => (s, missed, rng) => (s.lastTake && s.lastTake.who === 'cpu' ? [low + (high - low) * rng(), move(pick(s))] : wait);
// 見れば分かる素数（下の1けた・各位の和）だけは式のまま分かって 1.2秒で押し、ほかは待つ。残りが見えたら割る
const glance = list => (s, missed, rng) => {
  if (remShown(s)) return divide(s, missed, rng);
  const p = list.find(k => s.rem % k === 0);
  return p ? [1200 * wobble(rng), move(p)] : wait;
};
// くりかえしの形だけ見分けて、その形で必ず割れる素数から押し、後は当てずっぽう。残りが見えたら割る
const MARKS = { AAA: [3], ABAB: [], ABBA: [11], AABB: [11], ABCABC: [7, 11, 13], ABABAB: [3, 7, 13] };
const shapeOf = s => {
  const seen = [];
  return s.kami.show.length > 1 ? null : [...String(s.kami.show[0].v)].map(d => 'ABC'[seen.includes(d) ? seen.indexOf(d) : seen.push(d) - 1]).join('');
};
const byShape = s => onKeys([...new Set([...(MARKS[shapeOf(s)] || []), 3, 5, 7, 2])])(s);

// [名前, 手, [下, 上] か null（線なし）]
export const TYPES = [
  ['見ぬく×0.85', seer(0.85), [0.85, 1]],
  ['見ぬく×1.00', seer(1), [0.25, 0.60]],
  ['見ぬく×1.15', seer(1.15), [0, 0.08]],
  ['計算する', reckon(false), [0, 0.05]],
  ['左から順', press(s => [...s.keys, ...s.keys, ...s.keys], 700), [0, 0.05]],
  ['左から順・当たれば2度', press(s => [...s.keys, DECLARE], 700, { stick: true }), [0, 0.05]],
  ['印だけ', press(onKeys([7, 11, 13, 3, 37]), 700), [0, 0.05]],
  ['印だけ・当たれば2度', press(onKeys([7, 11, 13, 3, 37]), 700, { stick: true }), [0, 0.05]],
  ['まねる 0.1〜0.2秒', afterCpu(100, 200, s => s.lastTake.p), [0, 0.05]],
  ['まねる 0.5〜0.7秒', afterCpu(500, 700, s => s.lastTake.p), [0, 0.05]],
  ['素数だ！連打', (s, missed, rng) => (s.lastTake ? [300 + 300 * rng(), move(DECLARE)] : wait), [0, 0.05]],
  ['計算の間に残りが見えたら割る', reckon(true), null],
  ['左から順→見えたら割る', press(s => s.keys, 700, { then: divide }), null],
  ['3から当てる→割る', press(onKeys([3, 5, 7, 2]), 700, { then: divide }), null],
  ['7から当てる→割る', press(onKeys([7, 3, 5, 2, 11]), 700, { then: divide }), null],
  ['11から当てる→割る', press(onKeys([11, 3, 7, 13, 5, 2]), 700, { then: divide }), null],
  ['形の印から→割る', press(byShape, 900, { then: divide }), null],
  ['2・5だけ分かる→割る', glance([2, 5]), null],
  ['2・3・5だけ分かる→割る', glance([2, 3, 5]), null]
];
export const rateOf = (rival, strength, hand, duels = DUELS) => winRate(rival, strength, hand, duels);

/* ---------- 出し方 ---------- */
const NAMES = { kami: '神', zettai: '絶対神' };
const say = text => process.stdout.write(text + '\n');
const pct = v => `${(v * 100).toFixed(1)}%`;
function show(strength, misses) {
  const rivals = SPEED.RIVALS.map((_, i) => i);
  say(`\n### ${NAMES[strength]}の勝率（1ます ${DUELS}戦）\n\n| 型 | 線 | ${rivals.map(i => `${i + 1}人目`).join(' | ')} |\n|---|---|${rivals.map(() => '---').join('|')}|`);
  for (const [name, hand, line] of TYPES) {
    const cells = rivals.map(i => {
      const v = rateOf(i, strength, hand), ok = !line || (v >= line[0] && v <= line[1]);
      if (!ok) misses.push(`${NAMES[strength]} ${i + 1}人目 ${name} ${pct(v)}`);
      return pct(v) + (ok ? '' : ' ✖');
    });
    say(`| ${name} | ${line ? line.map(v => Math.round(v * 100)).join('〜') + '%' : '線なし'} | ${cells.join(' | ')} |`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const wanted = process.argv.slice(2), misses = [];
  if (wanted.some(name => !NAMES[name])) { say(`使い方: node tests/speed-kami-rates.mjs [${Object.keys(NAMES).join('|')}]`); process.exit(2); }
  say(`考える時間の基準ms ${SPEED.KAMI_THINK.join('・')} ／ 絶対神の次の手の基準ms ${SPEED.ZETTAI_NEXT.join('・')}`);
  for (const strength of wanted.length ? wanted : Object.keys(NAMES)) show(strength, misses);
  say(misses.length ? `\n線を外れた所 ${misses.length}件\n${misses.map(x => '✖ ' + x).join('\n')}` : '\n線は全部満たした');
  process.exitCode = misses.length ? 1 : 0;
}
