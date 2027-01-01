'use strict';
// 神・絶対神の、間の名前・一言・問題の数・いのちを、国つきの1つの口（core の kamiRoom）から引く形の試験。
// この形に直す前の版（main の 7c03de9）は before-kami-lands.js が git から読む。森の神の問題そのものは kami.test.js・zkami.test.js が、画面の流れは overlay-check.mjs が見る。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const STATE = require('../adventure-state.js');
const { before, skip, isNew } = require('./before-kami-lands.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], CTX = { recent: [], kotowaza: require('../kotowaza-data.js') };
const MODES = Object.keys(CORE.MODE_TABLE), TIERS = ['kami', 'zkami'], ODD = ['constructor', '__proto__', '', null, undefined];
const PAIRS = MODES.flatMap(mode => CORE.LANDS.map(land => ({ mode, land })));
const PLAYABLE = PAIRS.filter(({ mode, land }) => CORE.MODE_TABLE[mode].lands.includes(land));
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

/* ---------- 前の版と同じ ---------- */
// 1回ぶんの問題・1問ごとの結果・まとめ。slip は、2問目で1回おてつきする
function play(core, params, seed, slip) {
  const rng = core.makeRng(seed), list = [];
  let run = core.startRun(params);
  while (!core.runSummary(run).done) {
    run = core.runNextQuestion(run, rng, CTX);
    list.push(run.q);
    const missed = slip && list.length === 2;
    run = core.runAnswer(missed ? { ...run, play: { ...run.play, mistakes: 1 } } : run, { solvedBy: missed ? 'retry' : 'first' });
  }
  return { list, results: run.results, sum: core.runSummary(run) };
}
test('前の版と同じ: 前から遊べる遊び方と国の全部の、8つの面の、1回ぶんの問題・結果・まとめ', { skip }, () => {
  const old = before('core'), kept = PLAYABLE.filter(({ mode, land }) => !isNew(mode, land));
  assert.ok(TIERS.every(tier => kept.some(x => x.mode === tier && x.land === 'pf')), '森の神・絶対神を比べている');
  for (const room of kept) for (const stage of STAGES) for (const [seed, slip] of [[5, false], [91, true]]) {
    const params = { ...room, stage, level: 20 };
    assert.equal(JSON.stringify(play(CORE, params, seed, slip)), JSON.stringify(play(old, params, seed, slip)), JSON.stringify([params, seed]));
  }
});
test('前の版と同じ: 始める前の決まり（遊べない国・無い面の null も）と、1回の いちばん多い問題数', { skip }, () => {
  const old = before('core'), record = mode => STATE.keeps(mode, 'record');
  for (const room of PAIRS.filter(({ mode, land }) => !isNew(mode, land))) for (const stage of [0, ...STAGES, 9, 1.5, '1', null]) for (const level of [1, 45]) {
    const params = { ...room, stage, level };
    assert.equal(JSON.stringify(CORE.stageRule(params)), JSON.stringify(old.stageRule(params)), JSON.stringify(params));
  }
  assert.deepEqual([CORE.longestRun(), CORE.longestRun(record)], [old.longestRun(), old.longestRun(record)]);
});

/* ---------- 間を引く口 ---------- */
test('間: 遊べる国の神・絶対神には、8面ぶんの間（名前・一言・問題の数・いのち）が必ずあり、その数で始まる', () => {
  const rooms = PLAYABLE.filter(({ mode }) => CORE.MODE_TABLE[mode].make);
  assert.ok(TIERS.every(tier => rooms.some(x => x.mode === tier)), '神・絶対神とも、遊べる国がある');
  for (const { mode, land } of rooms) for (const stage of STAGES) {
    const room = CORE.kamiRoom(mode, land, stage), at = `${mode} ${land} ${stage}面`;
    assert.ok(room && room.name && room.line && room.questions > 0 && room.lives > 0, at);
    const { total, lives } = CORE.stageRule({ mode, land, stage });
    assert.deepEqual([total, lives], [room.questions, room.lives], at);
  }
});
test('間: 森は、神の部品の表の物。神と絶対神を取り違えない', () => {
  for (const tier of TIERS) for (const stage of STAGES) {
    const { name, line, questions, lives } = KAMI.kamiStage(stage, tier);
    assert.deepEqual(CORE.kamiRoom(tier, 'pf', stage), { name, line, questions, lives }, `${tier} ${stage}面`);
  }
  assert.notEqual(CORE.kamiRoom('kami', 'pf', 1).name, CORE.kamiRoom('zkami', 'pf', 1).name);
});
test('間: 神の段でない遊び方・遊べない国・無い面・知らない名前は null', () => {
  for (const { mode, land } of PAIRS.filter(({ mode, land }) => !CORE.MODE_TABLE[mode].make || !CORE.MODE_TABLE[mode].lands.includes(land))) assert.equal(CORE.kamiRoom(mode, land, 1), null, `${mode} ${land}`);
  for (const stage of [0, 9, 1.5, '1', null, undefined]) assert.equal(CORE.kamiRoom('kami', 'pf', stage), null, String(stage));
  for (const odd of ODD) assert.deepEqual([CORE.kamiRoom(odd, 'pf', 1), CORE.kamiRoom('kami', odd, 1)], [null, null], String(odd));
});

/* ---------- 間や神の部品が無い時 ---------- */
// Node の require では いつも部品があるので、window だけの場所に core を読ませる。kami は そこに置く部品（省くと無し）。opened は、神の遊べる国を4つに広げた core
function coreIn({ kami, opened } = {}) {
  const source = read('adventure-core.js'), text = opened ? source.replace(/(\n    kami: modeRow\(null, )openLands\(\{[^}]*\}\)/, '$1LANDS') : source;
  if (opened) assert.notEqual(text, source, 'adventure-core.js の神の行の書き方が変わった');
  const box = vm.createContext({ window: kami ? { ADV_KAMI: kami } : {} });
  vm.runInContext(text, box);
  return box.window.ADV_CORE;
}
test('間の無い面: 落ちずに、始められない（ほかの面は始まる）', () => {
  const lacking = { ...KAMI, kamiStage: (stage, tier) => (stage === 3 ? null : KAMI.kamiStage(stage, tier)) }, core = coreIn({ kami: lacking });
  for (const mode of TIERS) {
    const params = { mode, land: 'pf', stage: 3 };
    assert.deepEqual([core.kamiRoom(mode, 'pf', 3), core.stageRule(params)], [null, null]);
    assert.throws(() => core.startRun(params), /始められない遊び方です/);
    assert.ok(core.stageRule({ ...params, stage: 2 }).total > 0 && core.startRun({ ...params, stage: 2 }));
  }
});
test('神の部品が無い時: 1回の いちばん多い問題数は、神の遊べる国が増えても落ちずに同じ。部品がある時とも同じ', () => {
  const record = mode => STATE.keeps(mode, 'record');
  for (const opts of [{}, { opened: true }, { kami: KAMI }]) { const core = coreIn(opts); assert.deepEqual([core.longestRun(), core.longestRun(record)], [12, 10], Object.keys(opts).join()); }
  const core = coreIn({ opened: true });
  for (const land of CORE.LANDS) assert.throws(() => core.startRun({ mode: 'kami', land, stage: 1 }), /adventure-kami\.js/, land);   // 広げた国でも、部品が要る
  const shut = PAIRS.filter(({ mode, land }) => CORE.MODE_TABLE[mode].make && !CORE.MODE_TABLE[mode].lands.includes(land)), bare = coreIn();
  for (const { mode, land } of shut) assert.equal(bare.kamiRoom(mode, land, 1), null, `${mode} ${land}: 遊べない国は、部品を呼ぶ前に閉じている`);
});
