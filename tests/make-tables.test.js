'use strict';
// 「つくる」遊び方（神・絶対神）の、表から作る所の試験。次の国・次の段を足しやすくする整理の前の値（bd42a7d）を、手で書いて固定してある。
//   札の並べ替え（adventure-kami.js の OPS の order）・遊び方ごとの決まり（core の PLANS）・国ごとの言い方（adventure-app.js の MAKE_TEXTS）
// おうちの方へ の行と文は extra-check.mjs、食い違いの窓の行の並びは lap2-check.mjs が、同じように固定している。
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], sorted = list => list.slice().sort((a, b) => a - b);

/* ---------- 札の並べ替え ---------- */
// 札を cards の順に置いて「できた！」まで進めた1問の、手の中身と、結果に残る1行
function solve(params, pickQuestion, cardsOf) {
  for (let seed = 1; seed < 400; seed++) {
    const run = CORE.runNextQuestion(CORE.startRun(params), CORE.makeRng(seed), { recent: [] }), { q } = run;
    if (!pickQuestion(q)) continue;
    let { play } = run;
    for (const p of cardsOf(q)) play = KAMI.kamiAct(q, play, { type: 'put', p }).play;
    const sent = KAMI.kamiAct(q, play, { type: 'send' });
    assert.equal(sent.result, 'solved');
    const done = CORE.runAnswer({ ...run, play: sent.play }, { solvedBy: 'first' });
    return { q, play: sent.play, row: done.results[0] };
  }
  throw new Error('合う問題が出なかった');
}
test('札の並び: 大きい順に置いて解いても、結果に残る札は小さい順（かけ算の札・たし算の札）。画面の札は、置いた順のまま', () => {
  const mul = solve({ mode: 'kami', land: 'pf', stage: 1 }, q => q.op === 'mul' && new Set(q.answer).size > 1, q => sorted(q.answer).reverse());
  assert.deepEqual([mul.row.built, mul.play.built], [sorted(mul.q.answer), sorted(mul.q.answer).reverse()]);
  const pairOf = q => { const a = q.keys.find(p => q.keys.includes(q.n - p) && p < q.n - p); return a ? [q.n - a, a] : null; };
  const add = solve({ mode: 'kami', land: 'pf', stage: 5 }, q => q.op === 'add' && q.form === 'any' && pairOf(q), pairOf), [big, small] = pairOf(add.q);
  assert.deepEqual([add.row.built, add.play.built], [[small, big], [big, small]]);
  assert.equal(KAMI.kamiAnswer(add.q, [big, small]), `${small} ＋ ${big} ＝ ${add.q.n}`, '答えの式も小さい順');
});
test('札の並び: 順番だけを入れかえた同じ札は、もう一度 送れない', () => {
  const run = CORE.runNextQuestion(CORE.startRun({ mode: 'kami', land: 'pf', stage: 1 }), CORE.makeRng(1), { recent: [] }), { q } = run, [a, b] = q.keys;
  const place = (play, list) => list.reduce((x, p) => KAMI.kamiAct(q, x, { type: 'put', p }).play, play);
  const missed = KAMI.kamiAct(q, place(run.play, [b, b, a]), { type: 'send' });
  assert.equal(missed.result, 'miss');
  const again = place(KAMI.kamiAct(q, missed.play, { type: 'clear' }).play, [a, b, b]);
  assert.equal(KAMI.kamiCan(q, again).send, false);
});

test('札の並び: つくり方の行に別の並び（ここでは 置いた順のまま）を書くと、結果の札・答えの式・「同じ札か」の全部が それに従う', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), text = read('adventure-kami.js'), swapped = text.replace('add: { ...BASE_OP, ', 'add: { ...BASE_OP, order: list => list.slice(), ');
  assert.notEqual(swapped, text, 'adventure-kami.js の OPS の書き方が変わった');
  const box = vm.createContext({ window: {} });
  for (const source of [read('adventure-core.js'), swapped]) vm.runInContext(source, box);
  const { ADV_CORE: core, ADV_KAMI: kami } = box.window, rng = core.makeRng(1), pair = q => [q.n - 3, 3];
  let run;
  do run = core.runNextQuestion(core.startRun({ mode: 'kami', land: 'pf', stage: 5 }), rng, { recent: [] }); while (!(run.q.form === 'any' && run.q.keys.includes(run.q.n - 3) && run.q.n > 6));
  const { q } = run, put = list => list.reduce((play, p) => kami.kamiAct(q, play, { type: 'put', p }).play, kami.kamiStart(q)), sent = kami.kamiAct(q, put(pair(q)), { type: 'send' });
  assert.equal(sent.result, 'solved');
  assert.equal(core.runAnswer({ ...run, play: sent.play }, { solvedBy: 'first' }).results[0].built.join(), pair(q).join());
  assert.equal(kami.kamiAnswer(q, pair(q)), `${q.n - 3} ＋ 3 ＝ ${q.n}`);
  assert.equal(kami.kamiCan(q, { ...put(pair(q).reverse()), judged: pair(q) }).send, true, '順番がちがえば、別の札');
});

/* ---------- 遊び方ごとの決まり ---------- */
// 面ごとの「問題の数/いのち」
const ROOMS = {
  kami: { pf: '6/3 6/3 6/2 6/2 7/2 8/2 6/2 7/1', mul: '6/3 6/3 6/2 7/2 7/2 7/1 8/1 9/1', dl: '6/3 6/2 6/3 7/2 6/2 6/3 6/1 7/1' },
  zkami: { pf: '7/2 7/2 7/2 7/1 8/1 8/1 8/1 9/1', mul: '7/2 7/2 7/2 7/1 7/1 8/1 8/1 9/1', dl: '7/2 7/2 7/2 7/1 8/1 7/2 8/1 9/1' }
};
test('決まり: 神・絶対神の、問題の数・いのち・しばり・クリアのおまけが、整理の前と同じ', () => {
  for (const [mode, lands] of Object.entries(ROOMS)) for (const [land, want] of Object.entries(lands)) {
    const rules = STAGES.map(stage => CORE.stageRule({ mode, land, stage })), at = `${mode} ${land}`;
    assert.equal(rules.map(r => `${r.total}/${r.lives}`).join(' '), want, at);
    rules.forEach((r, i) => assert.deepEqual({ ...r, total: 0, lives: 0 }, { total: 0, needFirst: null, maxShown: 0, ds: [12], boss: i === 7, shields: null, lives: 0, ...(mode === 'zkami' ? { binds: { blind: true, nobook: true } } : {}) }, at));
    for (const [stage, bonus] of [[1, 420], [8, 840]]) {
      let run = CORE.startRun({ mode, land, stage });
      const rng = CORE.makeRng(3);
      while (!CORE.runSummary(run).done) { run = CORE.runNextQuestion(run, rng, { recent: [] }); run = CORE.runAnswer({ ...run, play: { ...run.play, built: run.q.keys.slice(0, 2) } }, { solvedBy: 'first' }); }
      const sum = CORE.runSummary(run);
      assert.deepEqual([sum.cleared, sum.stars, sum.xp.bonus], [true, 3, bonus], `${at} ${stage}面`);
    }
  }
});
test('決まり: 「つくる」遊び方は、遊べる国があれば、どれも8つの面が始められる（表に1行足すだけで、決まりが付く）', () => {
  const making = Object.entries(CORE.MODE_TABLE).filter(([, row]) => row.make && !row.lap);
  assert.ok(making.length >= 2);
  for (const [mode, { lands }] of making) for (const land of lands) for (const stage of STAGES) assert.equal(CORE.startRun({ mode, land, stage }).mode, mode);
});

/* ---------- 国ごとの言い方 ---------- */
// 画面の表は DOM の要る部品の中にあるので、表の所だけを切り出して読む
test('国ごとの言い方: 「つくる」遊び方を遊べる国の全部に、3つの文（地図の1行・ボスに かった時・おうちの方へ）がある。今ある3つの国の文は、整理の前と同じ', () => {
  const found = fs.readFileSync(path.join(__dirname, '..', 'adventure-app.js'), 'utf8').match(/const MAKE_TEXTS = (\{[\s\S]*?\n  \});/);
  assert.ok(found, 'adventure-app.js の MAKE_TEXTS の書き方が変わった');
  const table = new Function(`return ${found[1]};`)(), lands = [...new Set(Object.values(CORE.MODE_TABLE).filter(row => row.make).flatMap(row => row.lands))];
  assert.ok(lands.length >= 3);
  for (const land of lands) assert.deepEqual(['about', 'of', 'what'].filter(key => !(table[land] && typeof table[land][key] === 'string' && table[land][key].trim())), [], `${land} に無い文`);
  assert.deepEqual([table.pf, table.mul, table.dl], [
    { about: '素数を おいて、ぴったりの 数を つくろう', of: '数を つくる', what: '最小公倍数・最大公約数・平方数・約数の個数などの条件に合う数' },
    { about: '素数を おいて、かけ算を 組みなおそう', of: 'かけ算の', what: 'かけ算と同じ数や、式の左右がつり合う数' },
    { about: '素数を おいて、くくった 数を つくろう', of: '分配の', what: 'くくり出せるいちばん大きい数や、まとめて計算した数' }
  ]);
});
