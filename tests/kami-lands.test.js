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
const { before, skip, isNew } = require('./before-kami-lands.js'), FAKE = require('./fake-lands.js');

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

/* ---------- 国を渡す口 ---------- */
// 仮の国の表（fake-lands.js）を差した部品。期待する値は、ここに手で書く（表から作ると、森の物が出ていても気づけない）
function fakePage() {
  const box = vm.createContext({ window: {} });
  for (const text of [FAKE.coreSource(), FAKE.kamiSource()]) vm.runInContext(text, box);
  return { core: box.window.ADV_CORE, kami: box.window.ADV_KAMI };
}
// 種類と形ごとに、作れる問題を出し切るまで出した印の列。past は、その種類・その形が次に出るように作る（zkami-rates.mjs の supply と同じやり方を、渡した部品と国で）
function supplyOf(part, tier, stage, land, { order, forms }) {
  const kinds = Object.keys(forms);
  return kinds.flatMap(kind => Object.keys(forms[kind]).map(form => {
    const others = Object.keys(forms[kind]).filter(f => f !== form).map(f => ({ kind, form: f }));
    const past = order ? new Array(order.findIndex(x => x[0] === kind && x[1] === form)).fill({}) : others.concat(kinds.filter(k => k !== kind).flatMap(k => new Array(others.length + 1).fill({ kind: k })));
    const seen = new Set(), rng = CORE.makeRng(1), recent = { get length() { return seen.size; }, lastIndexOf: key => (seen.has(key) ? 0 : -1) };
    for (;;) {
      const q = part.kamiQuestion(stage, rng, { tier, land, past, recent }), key = part.kamiKey(q);
      assert.deepEqual([q.kind, q.form], [kind, form]);
      if (seen.has(key)) return { kind, form, list: [...seen] };
      seen.add(key);
    }
  }));
}
const plain = v => JSON.parse(JSON.stringify(v));   // 別の場所（vm）の物を、中身だけで比べる
test('国を渡す口: 間は、渡した国の物。その国の その段に無い面は、森の間で埋めず、始められない', () => {
  const { core } = fakePage(), room = (...at) => plain(core.kamiRoom(...at));
  assert.deepEqual(room('kami', 'mul', 1), { name: '仮・峠の間', line: '仮の 峠の 一言', questions: 2, lives: 3 });
  assert.deepEqual(room('kami', 'mul', 2), { name: '仮・峠の まぜまぜの間', line: '仮の 峠の まぜた 一言', questions: 3, lives: 1 });
  assert.deepEqual(room('zkami', 'mul', 1), { name: '仮・真・峠の間', line: '仮の 真の 一言', questions: 4, lives: 1 });
  assert.deepEqual(room('kami', 'dl', 1), { name: '仮・塔の間', line: '仮の 塔の 一言', questions: 3, lives: 2 });
  for (const [mode, land, stage] of [['kami', 'mul', 3], ['zkami', 'mul', 2], ['zkami', 'dl', 1], ['kami', 'kj', 1]]) {
    assert.deepEqual([room(mode, land, stage), core.stageRule({ mode, land, stage })], [null, null], `${mode} ${land} ${stage}面`);
    assert.throws(() => core.startRun({ mode, land, stage }), /始められない遊び方です/);
  }
  for (const tier of TIERS) for (const stage of STAGES) assert.deepEqual(room(tier, 'pf', stage), plain(CORE.kamiRoom(tier, 'pf', stage)), `森 ${tier} ${stage}面`);
});
test('国を渡す口: 出る問題は、渡した国の表の種類と数の範囲で、q.land がその国。最後まで解ける。国の控えが混ざらず、森の問題は そのまま', () => {
  const { core, kami } = fakePage(), nums = [];
  const solveAll = (mode, land, stage) => {
    const rng = core.makeRng(7), list = [];
    let run = core.startRun({ mode, land, stage });
    while (!core.runSummary(run).done) {
      run = core.runNextQuestion(run, rng, { recent: [] });
      const { q } = run;
      let { play } = run;
      for (const p of q.answer) play = kami.kamiAct(q, play, { type: 'put', p }).play;
      const sent = kami.kamiAct(q, play, { type: 'send' });
      assert.equal(sent.result, 'solved', core.questionKey(q));
      list.push(q);
      run = core.runAnswer({ ...run, play: sent.play }, { solvedBy: 'first' });
    }
    assert.equal(core.runSummary(run).cleared, true);
    return list;
  };
  const firstPf = JSON.stringify(solveAll('kami', 'pf', 1));   // 森の1面を先に出す。峠の仮の1面は、同じ種類・同じ形で 数の範囲だけがちがう
  for (const [mode, land, stage, count, kinds] of [['kami', 'mul', 1, 2, ['lcm']], ['kami', 'mul', 2, 3, ['fermat', 'kari', 'square']], ['zkami', 'mul', 1, 4, ['fermat', 'kari']], ['kami', 'dl', 1, 3, ['gcd']]]) {
    const list = solveAll(mode, land, stage), at = `${mode} ${land} ${stage}面`;
    assert.deepEqual([list.length, [...new Set(list.map(q => q.kind))].sort()], [count, kinds], at);
    for (const q of list) { assert.deepEqual([q.land, q.d, q.kami, q.blind === true], [land, 12, true, mode === 'zkami'], at); if (q.kind === 'lcm') nums.push(...q.nums); }
  }
  for (let seed = 1; seed <= 60; seed++) nums.push(...kami.kamiQuestion(1, core.makeRng(seed), { land: 'mul' }).nums);
  assert.ok(nums.length > 100 && Math.max(...nums) <= 30, `峠の数は 30 まで: ${Math.max(...nums)}`);
  const forest = Array.from({ length: 60 }, (_, i) => kami.kamiQuestion(1, core.makeRng(i + 1), { land: 'pf' }));
  assert.ok(Math.max(...forest.flatMap(q => q.nums)) > 30, '森の数は、峠の範囲に しぼられない');
  assert.equal(JSON.stringify(solveAll('kami', 'pf', 1)), firstPf);
  const other = fakePage(), list = (part, land) => JSON.stringify(Array.from({ length: 20 }, (_, i) => part.kamiQuestion(1, CORE.makeRng(i), { land })));   // まだ何も出していない部品で、峠を先に出す
  assert.notEqual(list(other.kami, 'mul'), list(KAMI, 'pf'));
  assert.equal(list(other.kami, 'pf'), list(KAMI, 'pf'), '峠を先に出しても、森の問題の列は同じ');
});
test('国を渡す口: 書の頁は、その面に出る種類の分。国の頁があれば国の言い方、無ければ森の頁。立方数・つぎの平方数の行も国ごと', () => {
  const { kami } = fakePage(), pages = (...at) => plain(kami.kamiPages(...at)), last = page => page.lines[page.lines.length - 1];
  const list = pages(2, 'kami', 'mul');
  assert.deepEqual(list.map(x => [x.kind, x.title]), [['kari', '仮の ひでん'], ['square', '平方の ひでん'], ['fermat', '二乗の差の ひでん']]);
  assert.deepEqual([list[0].lines, list[0].examples], [['仮の 1行目', '仮の 2行目', '仮の 3行目'], ['kami:kari:12,18']]);
  assert.match(last(list[1]), /^3回 かけた数は/);
  assert.match(last(list[2]), /つぎの 数の 平方数で もういちど/);
  assert.deepEqual([pages(1, 'kami', 'dl')[0].title, pages(2, 'kami', 'pf')[0].title], ['仮の 塔の ひでん', 'わかちあいの ひでん']);
  assert.deepEqual([pages(2, 'kami', 'kj'), pages(9, 'kami', 'pf')], [[], []]);
});
test('書の例: 抜くのは、その国の頁の例だけ。塔の頁に例を足しても、森の作れる問題は減らない', () => {
  const { kami } = fakePage(), keys = (stage, land) => supplyOf(kami, 'kami', stage, land, { order: null, forms: { gcd: land === 'pf' ? { two: 1, three: 1 } : { two: 1 } } }).flatMap(x => x.list);
  const tower = keys(1, 'dl'), forest = keys(2, 'pf');
  const has = list => ['kami:gcd:60,84', 'kami:gcd:72,120'].map(key => list.includes(key));   // 塔の例・森の例（どちらも、両方の国の範囲に入る）
  assert.deepEqual([has(tower), has(forest)], [[false, true], [true, false]], '塔は塔の例だけ、森は森の例だけを抜く');
  assert.deepEqual(forest, supplyOf(KAMI, 'kami', 2, 'pf', KAMI.MAKE_RULES.kami[2]).flatMap(x => x.list));
});
test('前の版と同じ: 森の神・絶対神の、全部の面の、作れる問題の一覧（種類と形ごとに、出し切るまで出した列）と書の頁', { skip }, () => {
  const old = before('kami');
  for (const tier of TIERS) for (const stage of STAGES) {
    const rule = old.MAKE_RULES[tier][stage], now = supplyOf(KAMI, tier, stage, 'pf', rule), was = supplyOf(old, tier, stage, undefined, rule), at = `${tier} ${stage}面`;
    assert.ok(now.length > 0 && now.every(x => x.list.length >= rule.questions), at);
    assert.equal(JSON.stringify(now), JSON.stringify(was), at);
    const { square = {}, fermat = {} } = rule.forms;   // 前の版の画面が していた決め方
    assert.deepEqual(KAMI.kamiPages(stage, tier), Object.keys(rule.forms).map(kind => old.kamiBook(kind, Boolean(square.cube), Object.values(fermat).some(range => range.near))), at);
  }
});
test('国を渡す口: 国を省いた呼び方は森で、前の版の部品と同じ。知らない国は、森で埋めない', { skip }, () => {
  const old = before('kami');
  for (const tier of TIERS) for (const stage of STAGES) {
    assert.deepEqual([KAMI.kamiStage(stage, tier), KAMI.kamiStage(stage, tier, 'pf')], [old.kamiStage(stage, tier), old.kamiStage(stage, tier)]);
    for (const seed of [3, 44, 2027]) for (const opts of [{}, { land: 'pf' }]) assert.equal(JSON.stringify(KAMI.kamiQuestion(stage, CORE.makeRng(seed), { tier, ...opts })), JSON.stringify(old.kamiQuestion(stage, CORE.makeRng(seed), { tier })), `${tier} ${stage}面 種${seed}`);
  }
  for (const land of ['nazo', 'constructor', '__proto__', '']) {
    assert.deepEqual([KAMI.kamiStage(1, 'kami', land), KAMI.kamiPages(1, 'kami', land)], [null, []], land);
    assert.throws(() => KAMI.kamiQuestion(1, CORE.makeRng(1), { land }), /無いステージです/, land);
  }
});
