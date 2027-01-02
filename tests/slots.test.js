'use strict';
// 遊び方の表（core の MODE_TABLE）と、これから足す遊び方の記録の置き場（state の TIER_EXTRAS の、番号 6 の6行と番号 7 の6行）の試験。
// 置き場を足しても、遊べる物・記録・知らせ・問題が前の版と1字も変わらない事と、置き場の中身が消えない事を見る。
// 前の版（main の ec572b5。絶対神ハードまでの版）は before-slots.js が git から読む。state・store・sync には、必ず同じ版の部品を deps で渡す。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const OPEN_LANDS = require('./open-lands.js'), FAKE = require('./fake-lands.js');
const BEFORE = require('./before-slots.js'), { before, skip, isNew, news, trim } = BEFORE;
// この版を出す前に公開していた版と、その1つ前（形の番号 4・3）
const PUBLIC = require('./before.js')('d1b94c32dd694234daf8a5a4ea1792398697160f'), LAST = require('./before-lap2.js');
// 悪魔・宇宙・異次元の置き場を足す前に公開していた版（形の番号 6）
const BEFORE7 = require('./before-slots7.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], CTX = { kotowaza: KOTOWAZA };
const SLOTS = ['oniRest', 'kamiRest', 'lapPlain', 'lapOni', 'lapKami', 'lapZkami'], REST = ['mul', 'dl', 'kj'], EMPTY = SLOTS.filter(key => !(OPEN_LANDS[key] || []).length), ODD = ['constructor', '__proto__', 'toString', '', null, undefined];
const SLOTS7 = ['akuma', 'uchu', 'ijigen', 'lapAkuma', 'lapUchu', 'lapIjigen'];   // 番号 7 の置き場
const viaJson = v => JSON.parse(JSON.stringify(v));
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const D = { tz: 540 }, T0 = '2026-12-29', at = day => Date.parse(day + 'T03:00:00Z');
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 's' + (++ids), mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const duel = strength => ({ type: 'speedEnd', eid: 's' + (++ids), mode: 'vs', rival: 0, strength, shards: 10, won: true, stars: 2, ms: 60000 });
const upTo = (mode, top, land = 'pf') => Array.from({ length: top }, (_, i) => end({ mode, land, stage: i + 1 }));
const oldDeps = () => ({ tz: 540, state: before('state'), core: before('core'), speed: before('speed') });
const same = (a, b, why) => assert.equal(JSON.stringify(a), JSON.stringify(b), why);   // 並びまで同じ

/* ---------- 前の版と1字も同じ ---------- */
// まとめを比べる時に外すのは、後から遊べるようになった遊び方と国の行（trim。前の版には無い）と、tiers.lap2 の open（裏の開いている面の数）だけ。裏（ハード）に開く条件を足したので、裏を遊んでいない国で 1 → 0 に変わる（新しい数は lapopen.test.js が見る）
const withoutLapOpen = full => { const sum = trim(full); return { ...sum, tiers: { ...sum.tiers, lap2: Object.fromEntries(Object.entries(sum.tiers.lap2).map(([land, { open, ...rest }]) => [land, rest])) } }; };
// 架空の記録を、前の版で作る
function oldRecords() {
  const deps = oldDeps(), OLD = deps.state, run = (s, list) => list.reduce((x, ev) => { const r = OLD.applyEvent(x, ev, at(T0), deps); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
  const none = OLD.newState(at(T0), 'x', deps), hard = run(none, [...upTo('stage', 3), ...upTo('ura', 2), ...upTo('ura', 1, 'dl')]), oni = run(hard, upTo('oni', 3)), kami = run(oni, upTo('kami', 2));
  return { none, hard, oni, kami, lap: run(kami, [...upTo('lap2', 2), ...upTo('lap2', 1, 'kj')]), zkami: run(kami, upTo('zkami', 8)), duel: run(kami, [duel('normal'), duel('oni'), duel('kami'), duel('zettai')]) };
}
test('前と同じ: 前の版の記録を読んだ結果・まとめ・指紋が、1字も同じ', { skip }, () => {
  const deps = oldDeps(), OLD = deps.state;
  for (const [name, s] of Object.entries(oldRecords())) {
    same(STATE.validateState(viaJson(s), D), OLD.validateState(viaJson(s), deps), name);
    same(withoutLapOpen(STATE.summary(s, at(T0), D)), withoutLapOpen(OLD.summary(s, at(T0), deps)), name);
    assert.equal(SYNC.fingerprint(s), before('sync').fingerprint(s, deps), name);
  }
});
test('前と同じ: ありえない出来事（遊べない国・知らない遊び方）も混ぜて何百も続けて、記録・知らせ・受けたかが1字も同じ。新しい置き場はできない', { skip }, () => {
  const deps = oldDeps(), OLD = deps.state, rng = CORE.makeRng(20261229), pick = list => list[Math.floor(rng() * list.length)];
  const modes = [...['stage', 'stage', 'ura', 'ura', 'oni', 'oni', 'kami', 'kami', 'zkami', 'zkami', 'lap2', 'trial', 'tower', 'review'], ...EMPTY, ...ODD];
  const tried = new Set(), told = new Set();
  for (let round = 0; round < 12; round++) {
    let a = OLD.newState(at(T0), 'x', deps), b = STATE.newState(at(T0), 'x', D);
    for (let i = 0; i < 160; i++) {
      const mode = pick(modes), land = pick(['pf', 'pf', 'pf', 'pf', ...REST, 'x', undefined]), now = at(T0) + i * 3600000, stage = 1 + Math.floor(rng() * 4), cleared = rng() < 0.85;
      const q = CORE.genQuestion(CORE.LANDS.includes(land) ? land : 'pf', 1 + Math.floor(rng() * 12), CORE.makeRng(i), CTX);
      const ev = rng() < 0.4 ? { type: 'answer', eid: 's' + (++ids), mode, land, d: q.d, solvedBy: pick(['first', 'retry', 'shown']), q, primes: q.factors, marks: { horn: true }, card: q.t }
        : rng() < 0.9 ? end({ mode, land, stage, floor: stage, cleared, stars: cleared ? 1 + Math.floor(rng() * 3) : 0 }) : duel(pick(['normal', 'oni', 'kami', 'zettai', 'constructor']));
      if (isNew(mode, land)) continue;   // 後から遊べるようになった組の回は、前の版が断るので比べない
      const x = OLD.applyEvent(a, ev, now, deps), y = STATE.applyEvent(b, ev, now, D), later = news(y.rewards, b, y.state);
      same([y.applied, y.rewards.filter(r => !later.includes(r)), y.state], [x.applied, x.rewards, x.state], JSON.stringify(ev));
      if (i % 20 === 0) same(withoutLapOpen(STATE.summary(y.state, now, D)), withoutLapOpen(OLD.summary(x.state, now, deps)));
      tried.add(`${ev.type} ${mode} ${land} ${y.applied}`);
      for (const r of y.rewards) if (r.type === 'unlock') told.add(r.what);
      a = x.state; b = y.state;
    }
    assert.deepEqual(SLOTS.filter(key => key in b.tiers), []);
  }
  for (const what of ['runEnd zkami pf true', ...['oni', 'kami', 'zkami'].flatMap(mode => REST.filter(land => !OPEN_LANDS[mode].includes(land)).flatMap(land => [`runEnd ${mode} ${land} false`, `answer ${mode} ${land} false`])), 'runEnd lapKami pf false', 'runEnd constructor pf false', 'runEnd lap2 dl true']) assert.ok(tried.has(what), what);
  for (const what of ['ura', 'oni', 'kami', 'zkami', 'uraStage', 'zkamiStage', 'lap2Stage']) assert.ok(told.has(what), what);
});
test('前と同じ: 6つの遊び方の 遊べる国の8つの面で、始める前の決まり・問題の列・途中・まとめが1字も同じ。遊べない国は、同じ文で始められない', { skip }, () => {
  const OLD = before('core');
  for (const mode of ['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2']) for (const land of [...CORE.LANDS, 'x']) for (const stage of [...STAGES, 0, 9]) {
    if (isNew(mode, land)) continue;
    const params = { mode, land, stage, level: 1 + stage * 5 }, why = JSON.stringify(params), rule = CORE.stageRule(params);
    same(rule, OLD.stageRule(params), why);
    if (!rule) {
      const how = part => { try { return JSON.stringify(part.startRun(params)); } catch (e) { return e.message; } };
      assert.equal(how(CORE), how(OLD), why);
      continue;
    }
    for (let seed = 1; seed <= 12; seed++) {
      const a = OLD.makeRng(seed), b = CORE.makeRng(seed), dice = CORE.makeRng(seed + 700);
      let x = OLD.startRun(params), y = CORE.startRun(params);
      for (let i = 0; i < 20 && !CORE.runSummary(y).done; i++) {
        x = OLD.runNextQuestion(x, a, CTX); y = CORE.runNextQuestion(y, b, CTX);
        const mistakes = dice() < 0.85 ? 0 : 1, solvedBy = mistakes ? (dice() < 0.6 ? 'retry' : 'shown') : 'first';
        same([y, CORE.missLimit(y)], [x, OLD.missLimit(x)], why);
        x = OLD.runAnswer({ ...x, play: { ...x.play, mistakes } }, { solvedBy }); y = CORE.runAnswer({ ...y, play: { ...y.play, mistakes } }, { solvedBy });
        same([y, CORE.runSummary(y)], [x, OLD.runSummary(x)], why);
      }
      assert.ok(CORE.runSummary(y).done, why);
    }
  }
});

/* ---------- 遊び方の表 ---------- */
test('表: 遊べる国には必ず記録の置き場がある（ふつうは tiers の外）。裏は元の遊び方と同じ戦い方で、成績にも図鑑にも入らない。表は書きかえられない', () => {
  const table = CORE.MODE_TABLE, names = Object.keys(table);
  assert.deepEqual(names.slice(0, 6), ['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2'], '地図のボタンの順');
  for (const mode of names) {
    const row = table[mode];
    assert.ok(row.lands.every(land => CORE.LANDS.includes(land)), mode);
    if (mode !== 'stage') assert.deepEqual(row.lands.filter(land => STATE.slotOf(mode, land) === null), [], `${mode} の置き場`);
    assert.equal(row.lap, row.base !== null, mode);
    if (!row.lap) continue;
    const base = table[row.base];
    assert.ok(base && !base.lap, mode);
    assert.deepEqual([row.lives, row.make, row.needsKami, row.record, row.zukan], [base.lives, base.make, base.needsKami, false, false], mode);
  }
  assert.ok(Object.isFrozen(table) && Object.values(table).every(row => Object.isFrozen(row) && Object.isFrozen(row.lands)));
  assert.ok(!Object.isFrozen(CORE.LANDS), '国の並び（CORE.LANDS）は、前と同じ物のまま');
  assert.deepEqual([STATE.slotOf('stage', 'pf'), STATE.slotOf('oni', 'pf'), STATE.slotOf('ura', 'kj'), STATE.slotOf('zkami', 'dl'), STATE.slotOf('kami', 'pf')], [null, 'oni', 'ura', 'zkami', 'kami']);
});
// 国を足す時に直すのは、open-lands.js の自分の国の行だけ（閉じた組は、ほかの試験が表から作る）
test('表: いま遊べる国', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(CORE.MODE_TABLE).map(([mode, { lands }]) => [mode, [...lands]])), OPEN_LANDS);
});
test('表: 「ふつう」のほかは、どの遊び方の どの国にも記録の置き場が1つだけある。鬼と神の森のほかは、別の鍵', () => {
  const pairs = STATE.TIER_EXTRAS.filter(row => row.shape === 'stages').flatMap(row => row.lands.map(land => `${row.mode || row.key} ${land}`)), first = [...CORE.LANDS.map(land => `ura ${land}`), 'oni pf'];
  const want = [...new Set([...Object.keys(CORE.MODE_TABLE), ...SLOTS7])].filter(mode => mode !== 'stage').flatMap(mode => CORE.LANDS.map(land => `${mode} ${land}`));
  assert.deepEqual([...first, ...pairs].sort(), want.sort());
  assert.deepEqual([STATE.slotOf('oni', 'mul'), STATE.slotOf('kami', 'kj'), STATE.slotOf('lapPlain', 'pf'), STATE.slotOf('lapZkami', 'dl')], ['oniRest', 'kamiRest', 'lapPlain', 'lapZkami']);
  for (const mode of ['oniRest', 'kamiRest', 'speedKami', ...ODD]) assert.equal(STATE.slotOf(mode, 'mul'), null, String(mode));
});
test('裏モード: 記録に入れない遊び方の回は、図鑑にもリベンジにも何も渡さず、キラも出ない（ハードの決まりを借りていても）', () => {
  for (const land of CORE.LANDS) for (const stage of STAGES) {
    let run = CORE.startRun({ mode: 'lap2', land, stage, level: 30 });
    const rng = CORE.makeRng(9);
    for (let i = 0; !CORE.runSummary(run).done; i++) {
      run = CORE.runNextQuestion(run, rng, { ...CTX, recent: [] });
      assert.equal(run.kira, false);
      run = CORE.runAnswer(run, { solvedBy: i === 1 ? 'retry' : 'first' });
    }
    assert.deepEqual(CORE.runSummary(run).items, { primes: {}, kiraPrimes: [], cards: [], missed: [] }, `${land} ${stage}`);
  }
});
test('表のつなぎ: 遊べる国のある遊び方には、開く条件がある。前の遊び方のクリアで開く物には、画面の「ひらいた」知らせの名前がある', () => {
  const text = read('adventure-app.js').match(/const UNLOCKS = (\{[\s\S]*?\n  \});/);
  assert.ok(text, 'adventure-app.js の UNLOCKS の書き方が変わった');
  const names = Object.keys(new Function(`return ${text[1]};`)()), open = Object.keys(CORE.MODE_TABLE).filter(mode => mode !== 'stage' && CORE.MODE_TABLE[mode].lands.length);
  assert.deepEqual(open, ['ura', 'oni', 'kami', 'zkami', 'lap2', 'lapPlain', 'lapOni']);
  for (const mode of open) {
    assert.ok(STATE.openRule(mode), `${mode}: 開く条件`);
    if (STATE.openRule(mode).after !== null) assert.ok(names.includes(mode), `${mode}: 知らせの名前`);
  }
});
test('表: 表に無い遊び方（塔・リベンジ・知らない名前）は、成績にも図鑑にも入れる側のまま', () => {
  for (const mode of ['trial', 'tower', 'review', 'chest', ...ODD]) assert.deepEqual([STATE.keeps(mode, 'record'), STATE.keeps(mode, 'zukan')], [true, true], String(mode));
  assert.deepEqual(['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2'].map(mode => [STATE.keeps(mode, 'record'), STATE.keeps(mode, 'zukan')]), [[true, true], [true, true], [false, true], [false, false], [false, false], [false, false]]);
});

test('表: 開く条件は、前の遊び方と面の数で渡る。条件の無い遊び方は null', () => {
  assert.deepEqual(['ura', 'oni', 'kami', 'zkami'].map(STATE.openRule), [{ after: 'stage', at: 2 }, { after: 'ura', at: 2 }, { after: 'oni', at: 2 }, { after: 'kami', at: 2 }]);
  assert.deepEqual(STATE.openRule('lap2'), { after: 'ura', at: 8, all: true });   // all は、開いたら全部の面が開く印（地図の立つ所が使う）。前は after が null（はじめから開いている）。その国のハードのボスで開く形に変わった
  assert.deepEqual(STATE.openRule('lapPlain'), { after: 'ura', at: 8, all: true });
  assert.deepEqual(STATE.openRule('lapOni'), { after: 'ura', at: 8, upto: 'oni' });   // upto は、この遊び方でクリアした面まで開く印
  for (const mode of ['stage', 'tower', 'lapKami', 'lapZkami', ...ODD]) assert.equal(STATE.openRule(mode), null, String(mode));
});
test('表: ちからだめしで ステージ3へ飛びこえた国でも、クリアが無くてもハードが開く', () => {
  const s = STATE.applyEvent(STATE.newState(at(T0), 'x', D), end({ mode: 'trial', land: 'dl', stage: 3 }), at(T0), D).state;
  assert.deepEqual([s.lands.dl.stages[2].clears, STATE.tierOpen(s, 'ura', 'dl'), STATE.tierOpen(s, 'ura', 'pf')], [0, 1, 0]);
});

/* ---------- 食い違いの窓が読む口 ---------- */
test('heldStages: 遊べない国の分も数える。まだ無い置き場・知らない鍵は []、欠けた国や合わない中身があっても落ちない', () => {
  const s = upTo('ura', 2).reduce((x, ev) => STATE.applyEvent(x, ev, at(T0), D).state, STATE.newState(at(T0), 'x', D)), put = zkami => ({ ...s, tiers: { ...s.tiers, zkami } });
  const st = { stars: 2, clears: 1, plays: 3 };
  assert.deepEqual(STATE.heldStages(put({ kj: { stages: { 2: st } } }), 'zkami'), [st]);
  for (const bad of [null, 5, [], { pf: null }, { pf: {} }, { pf: { stages: [] } }]) assert.deepEqual(STATE.heldStages(put(bad), 'zkami'), []);
  assert.deepEqual(STATE.heldStages(put({ pf: { stages: { 1: null, 2: { plays: 'x', clears: -1 } } } }), 'zkami'), [{ stars: 0, clears: 0, plays: 0 }, { stars: 0, clears: 0, plays: 0 }]);
  for (const key of ['zkami', 'speedKami', 'ura', ...ODD]) assert.deepEqual(STATE.heldStages(s, key), [], String(key));
  assert.deepEqual([STATE.heldStages(STATE.newState(at(T0), 'x', D), 'zkami'), STATE.heldStages(null, 'zkami')], [[], []]);
});

/* ---------- 神の部品（adventure-kami.js）が読めない時 ---------- */
test('神の部品が要る遊び方のうち、いま遊べる物の全部に、部品が読めない回の知らせに使う名前がある（画面の MAKE_NAMES）', () => {
  const names = read('adventure-app.js').match(/MAKE_NAMES = Object\.freeze\((\{[^}]*\})\)/);
  assert.ok(names, 'adventure-app.js の MAKE_NAMES の書き方が変わった');
  assert.deepEqual(Object.keys(new Function(`return ${names[1]};`)()), Object.keys(CORE.MODE_TABLE).filter(mode => CORE.MODE_TABLE[mode].needsKami && CORE.MODE_TABLE[mode].lands.length));
});
// Node の require では いつも部品があるので、window だけの場所で、部品を読ませずに見る
const page = (...files) => { const box = vm.createContext({ window: {} }); for (const f of files) vm.runInContext(read(f), box); return box.window; };
test('神の部品が無い時: 1回の いちばん多い問題数は、落ちずに今と同じ 12 と 10。森の神は部品の名前つきで始められず、ほかの遊び方は始まる', () => {
  const { ADV_CORE: core, ADV_STATE: state } = page('adventure-core.js', 'adventure-state.js'), shut = vm.createContext({ window: {} });
  vm.runInContext(FAKE.shutSource(), shut);   // 里を「まだ遊べない国」に閉じた core
  assert.deepEqual([core.longestRun(), core.longestRun(mode => state.keeps(mode, 'record'))], [12, 10]);
  for (const mode of ['kami', 'zkami']) {
    assert.throws(() => core.startRun({ mode, land: 'pf', stage: 1 }), /adventure-kami\.js/);
    assert.equal(shut.window.ADV_CORE.stageRule({ mode, land: FAKE.SHUT, stage: 1 }), null, '遊べない国は、部品を呼ぶ前に閉じている');
  }
  for (const mode of ['stage', 'ura', 'oni', 'lap2']) assert.ok(core.startRun({ mode, land: 'pf', stage: 1 }));
});

/* ---------- 置き場の入った記録（この版の出来事では作れないので、手で作る） ---------- */
const V6 = 'adv_tiers_v6', MAIN = 'adv_state_v1';
const good = r => { assert.deepEqual([r.ok, r.problem, r.applied], [true, null, true]); return r; };
const played = () => [...upTo('stage', 3), ...upTo('ura', 3), ...upTo('oni', 2), ...upTo('kami', 2), ...upTo('zkami', 1), ...upTo('lap2', 2, 'mul'), duel('normal'), duel('oni'), duel('kami')];
const fresh = () => STATE.newState(at(T0), 'x', D);
const runAll = (s, events, part = STATE, deps = D) => events.reduce((x, ev) => good({ ok: true, problem: null, ...part.applyEvent(x, ev, at(T0), deps) }).state, s);
// 後から足した置き場から読む行を外した、まとめ。その置き場の進みで開く遊び方（例: 峠の絶対神は、峠の神 kamiRest で開く）は、open（開いている面の数）だけを外す
const inSlot = (mode, land) => SLOTS.includes(STATE.slotOf(mode, land)), openedBySlot = (mode, land) => { const { after } = STATE.openRule(mode) || {}; return Boolean(after) && inSlot(after, land); };
const withoutOpen = ({ open, ...rest }) => rest;
const withoutSlots = sum => ({ ...sum, tiers: Object.fromEntries(Object.entries(sum.tiers).map(([mode, rows]) => [mode, Array.isArray(rows) ? rows : Object.fromEntries(Object.entries(rows).filter(([land]) => !inSlot(mode, land)).map(([land, row]) => [land, openedBySlot(mode, land) ? withoutOpen(row) : row]))])) });
const only = (s, keys = SLOTS) => Object.fromEntries(keys.filter(key => s.tiers && key in s.tiers).map(key => [key, s.tiers[key]]));
// 置き場 keys に、鍵と国と面で違う数を入れた記録。読み直して直す所が無い事を見てから使う
function slotted(s, keys = SLOTS) {
  const made = viaJson(s);
  keys.forEach((key, k) => {
    const { lands } = STATE.TIER_EXTRAS.find(row => row.key === key);
    made.tiers[key] = Object.fromEntries(lands.map((land, l) => [land, { stages: Object.fromEntries(STAGES.map(i => [i, { stars: (k + l + i) % 4, clears: k + l + i, plays: 10 * k + l + i }])) }]));
  });
  const r = STATE.validateState(made, D);
  assert.deepEqual([r.ok, r.fixed, only(r.state, keys)], [true, [], only(made, keys)]);
  return r.state;
}
const tab = (st, deps = D, store = STORE) => { const s = store.create({ ...deps, newId: () => 'save-' + (++ids) }); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const depsOf = version => ({ tz: 540, state: version.before('state'), core: version.before('core'), speed: version.before('speed') });
const VERSIONS = [['絶対神まで（番号 5）', BEFORE, 5], ['公開中の版（番号 4）', PUBLIC, 4], ['その1つ前（番号 3）', LAST, 3]], skipAll = skip || PUBLIC.skip || LAST.skip;

test('置き場の入った記録: 出来事を書く・読み直す・控えから戻す・書き出して読み込む、のどれでも中身が1字も変わらない。まとめは、後から足した置き場の行のほかは、置き場が無い時と同じ', () => {
  const plain = runAll(fresh(), played()), full = slotted(plain), want = JSON.stringify(only(full));
  same(withoutSlots(STATE.summary(full, at(T0), D)), withoutSlots(STATE.summary(plain, at(T0), D)));
  assert.deepEqual(Object.keys(STATE.summary(full, at(T0), D).tiers), ['ura', 'oni', 'speedOni', 'kami', 'speedKami', 'speedZettai', 'lap2', 'zkami', 'lapPlain', 'lapOni']);
  const next = runAll(full, played());
  assert.equal(JSON.stringify(only(next)), want);
  same({ ...next, tiers: { ...next.tiers, ...Object.fromEntries(SLOTS.map(key => [key, undefined])) } }, runAll(plain, played().map((ev, i) => ({ ...ev, eid: next.applied.at(i - played().length) }))), 'ほかの記録は、置き場が無い時と同じに進む');
  same(STATE.validateState(viaJson(next), D).state, next);
  const st = STORE.memoryStorage(), a = tab(st);
  assert.equal(a.replace(full, at(T0), 'import').ok, true);
  for (const ev of played()) good(a.commit(ev, at(T0)));
  assert.deepEqual([JSON.stringify(only(a.get())), JSON.stringify(only(JSON.parse(st.getItem(MAIN)))), JSON.stringify(only(JSON.parse(st.getItem(V6))))], [want, want, want]);
  const again = tab(st);
  assert.deepEqual([again.first.status, again.first.fixed, JSON.stringify(only(again.get()))], ['ok', [], want]);
  assert.equal(JSON.stringify(only(again.importCheck(again.exportText()).state)), want);
  assert.equal(again.replace(fresh(), at(T0), 'reset').ok, true);
  assert.deepEqual([st.getItem(V6), only(again.get())], [null, {}], '最初からにすると、置き場の控えも消える');
  assert.equal(again.restoreFrom('prev', at(T0)).ok, true);
  assert.equal(JSON.stringify(only(again.get())), want);
});
test('置き場の入った記録: 壊れた中身は、その置き場だけを直す。まるごと合わない時は項目を作らない（空で埋めると、控えから戻せない）', () => {
  const full = slotted(runAll(fresh(), played()));
  for (const key of SLOTS) {
    const { lands } = STATE.TIER_EXTRAS.find(row => row.key === key), others = SLOTS.filter(k => k !== key), load = v => STATE.validateState({ ...viaJson(full), tiers: { ...viaJson(full.tiers), [key]: v } }, D);
    for (const bad of [null, 5, 'x', []]) {
      const r = load(bad);
      assert.deepEqual([r.ok, r.fixed, key in r.state.tiers, only(r.state)], [true, [`tiers.${key}`], false, only(full, others)]);
    }
    const r = load({ [lands[0]]: { stages: { 2: { stars: 9, clears: 1, plays: 'x' } } } });
    assert.deepEqual([r.fixed, r.state.tiers[key][lands[0]].stages[2], Object.keys(r.state.tiers[key]), only(r.state, others)], [[`tiers.${key}.${lands[0]}.2.stars`, `tiers.${key}.${lands[0]}.2.plays`], { stars: 0, clears: 1, plays: 0 }, lands, only(full, others)]);
  }
});
test('まだ遊べない: 表の遊べる国に無い組の全部と、置き場の名前は、終わりも答えも断り、閉じていて、始められない（置き場に記録があっても）', () => {
  const plain = runAll(fresh(), played()), closed = [...Object.keys(CORE.MODE_TABLE).flatMap(mode => CORE.LANDS.filter(land => !CORE.MODE_TABLE[mode].lands.includes(land)).map(land => [mode, land])), ...['oniRest', 'kamiRest'].flatMap(mode => CORE.LANDS.map(land => [mode, land]))];
  assert.ok(closed.length > 8, '遊べない組が、表から取れている');   // 8 は、置き場の名前の分
  for (const s of [fresh(), plain, slotted(plain)]) for (const [mode, land] of closed) {
    const q = { land, d: 1 }, why = `${mode} ${land}`;
    for (const ev of [end({ mode, land }), end({ mode, land, cleared: false, stars: 0 }), { type: 'answer', eid: 's' + (++ids), mode, land, d: 1, solvedBy: 'first', q }, { type: 'answer', eid: 's' + (++ids), mode, land, d: 1, solvedBy: 'shown', q }]) {
      const r = STATE.applyEvent(s, ev, at(T0), D);
      assert.deepEqual([r.applied, r.rewards, r.state === s], [false, [], true], `${why} ${ev.type}`);
    }
    assert.deepEqual([STATE.tierOpen(s, mode, land), STATE.tierStage(s, mode, land, 1), CORE.stageRule({ mode, land, stage: 1 })], [0, { stars: 0, clears: 0, plays: 0 }, null], why);
    assert.throws(() => CORE.startRun({ mode, land, stage: 1 }), /始められない遊び方です/, why);
  }
});
test('控え: 前の版の窓が2回保存して置き場を全部の所から消しても、今の版で開くと adv_tiers_v6 から戻る（1つずつでも、6つ全部でも）', { skip: skipAll }, () => {
  for (const [name, version] of VERSIONS) for (const keys of [...SLOTS.map(key => [key]), SLOTS]) {
    const why = `${name} ${keys.join()}`, st = STORE.memoryStorage(), a = tab(st);
    assert.equal(a.replace(slotted(runAll(fresh(), played()), keys), at(T0), 'import').ok, true);
    const want = viaJson(a.get().tiers), old = tab(st, depsOf(version), version.before('store'));
    assert.deepEqual([old.first.status, old.first.fixed], ['ok', []], why);
    for (let i = 0; i < 2; i++) good(old.commit(end({ mode: 'ura', stage: 1 }), at(T0)));
    for (const key of [MAIN, MAIN + '_bak']) assert.deepEqual(only(JSON.parse(st.getItem(key))), {}, `${why}: ${key} からは消えている`);
    const now = tab(st);
    assert.deepEqual([now.first.status, now.first.fixed], ['ok', []], why);
    good(now.commit(end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 }), at(T0)));
    const got = JSON.parse(st.getItem(MAIN)).tiers;
    assert.deepEqual([Object.keys(got), { ...got, ura: null }, got.ura.pf.stages[1].clears], [Object.keys(want), { ...want, ura: null }, 3], `${why}: 前の版で遊んだ分も残る`);
  }
});

test('控え: 戻す元は、adv_tiers_v6 だけでなく、ほかの控えの鍵と、この窓のメモリも前と同じに使う', () => {
  const full = slotted(runAll(fresh(), played())), lose = st => { const box = JSON.parse(st.getItem(MAIN)); for (const key of SLOTS) delete box.tiers[key]; st.setItem(MAIN, JSON.stringify(box)); };
  const make = () => { const st = STORE.memoryStorage(), a = tab(st); assert.equal(a.replace(full, at(T0), 'import').ok, true); lose(st); return { st, a }; };
  const other = make();
  other.st.removeItem(V6);
  same(only(tab(other.st).get()), only(full), 'ほかの鍵の控えから');
  const mine = make();
  for (let i = 0; i < mine.st.length;) { const key = mine.st.key(i); if (key === MAIN) i++; else mine.st.removeItem(key); }
  good(mine.a.commit(tower(), at(T0)));
  same(only(JSON.parse(mine.st.getItem(MAIN))), viaJson(only(full)), 'メモリから');
});
for (const [where, saves] of [['bak', 1], ['day', 2]]) test(`控え: 専用の控え（adv_tiers_*）が全部無く、置き場が ${where} だけに残っている時も、開くと戻る`, { skip }, () => {
  const st = STORE.memoryStorage(), a = tab(st), key = `${MAIN}_${where}`, holds = k => (st.getItem(k) || '').includes('"lapPlain"');
  assert.equal(a.replace(slotted(runAll(fresh(), played()), ['lapPlain']), at(T0), 'import').ok, true);
  const want = viaJson(a.get().tiers.lapPlain), old = tab(st, oldDeps(), before('store'));
  // 次の日に前の版が保存する。1回目は、置き場のある本体を bak と day に写してから消す。2回目で bak からも消える
  for (let i = 0; i < saves; i++) good(old.commit(tower(), at('2026-12-30')));
  const keys = () => Array.from({ length: st.length }, (_, i) => st.key(i));
  for (const k of keys()) if (k.startsWith('adv_tiers_') || (k !== key && k !== MAIN && holds(k))) st.removeItem(k);
  assert.deepEqual(keys().filter(holds), [key]);
  const now = STORE.create({ ...D, newId: () => 'save-' + (++ids) });
  assert.equal(now.open({ storage: st, now: at('2026-12-30') }).status, 'ok');
  assert.deepEqual(now.get().tiers.lapPlain, want);
  good(now.commit(tower(), at('2026-12-30')));
  assert.deepEqual(JSON.parse(st.getItem(MAIN)).tiers.lapPlain, want, '次の保存で、本体にも戻る');
});
test('控え: 戻す物が無い時の保存は、控えを読み解かない（形の確かめは、前の版で5つの項目がそろった記録と同じ回数）', { skip }, () => {
  const count = (store, deps, ...more) => {
    let n = 0;
    const state = { ...deps.state, validateState: (...a) => { n++; return deps.state.validateState(...a); } }, st = STORE.memoryStorage(), a = tab(st, { ...deps, state }, store);
    assert.equal(a.replace(runAll(fresh(), [...played(), ...more]), at(T0), 'import').ok, true);
    good(a.commit(end(), at(T0)));
    n = 0;
    good(a.commit(end(), at(T0)));
    return n;
  };
  const now = { ...D, state: STATE, core: CORE }, all = duel('zettai');
  assert.deepEqual([count(STORE, now, all), count(STORE, now), count(before('store'), oldDeps(), all)], [2, 2, 2]);
});

/* ---------- クラウド保存（受け口は、本物の gas/adventure-sync.js の判定 judge_ を使う偽物。外へは通信しない） ---------- */
const G = vm.createContext({});
vm.runInContext(read('gas/adventure-sync.js'), G);
const TOKEN = 'kakuu-no-aikotoba-0123456789', PLACE = 'https://script.google.com/macros/s/KAKUU_noBasho-1/exec';
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };
function makeCloud() {   // 時計は手で進める
  const c = { cur: G.blank_(), now: at(T0), timers: [], shapes: [] };
  c.state = () => JSON.parse(c.cur.text);
  c.fetch = async (url, init) => {
    const body = JSON.parse(init.body), r = G.judge_(c.cur, body, TOKEN), text = JSON.stringify(r.out);
    if (r.next) { c.cur = r.next; c.shapes.push(body.shape); }
    return { json: async () => JSON.parse(text) };
  };
  c.pass = async ms => {
    const until = c.now + ms;
    for (await settle(); ; await settle()) {
      const due = c.timers.filter(t => t.at <= until).sort((x, y) => x.at - y.at)[0];
      if (!due) break;
      c.now = Math.max(c.now, due.at);
      c.timers = c.timers.filter(t => t !== due);
      due.f();
    }
    c.now = until;
  };
  return c;
}
async function device(c, { version = null, storage = STORE.memoryStorage() } = {}) {
  const d = { storage, adopts: [] }, deps = version ? depsOf(version) : D, of = (name, mine) => (version ? version.before(name) : mine);
  storage.setItem('advcfg_sync', JSON.stringify({ u: PLACE, t: TOKEN }));
  d.store = of('store', STORE).create({ ...deps, newId: () => 'save-' + (++ids) });
  d.store.open({ storage, now: c.now });
  d.sync = of('sync', SYNC).create({
    store: d.store, state: of('state', STATE), core: of('core', CORE), storage, now: () => c.now, fetch: c.fetch, random: () => ((++ids * 7919) % 1000) / 1000,
    setTimeout: (f, ms) => { const t = { f, at: c.now + ms }; c.timers.push(t); return t; }, clearTimeout: t => { c.timers = c.timers.filter(x => x !== t); }, onAdopt: kind => d.adopts.push(kind)
  });
  d.put = async (...events) => { for (const ev of events) good(d.store.commit(ev, c.now)); d.sync.touch(); await c.pass(5000); return d; };
  d.kind = () => d.sync.status().kind;
  d.again = o => device(c, { ...o, storage });
  d.sync.boot(); await settle();
  return d;
}
const tower = () => end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 });
test('クラウド: 前の版が進めた記録（番号 3・4・5）を聞かずに取り込んでも、手元の置き場6つは載ったまま残り、1回だけ送り直す。番号 6 の記録には載せない', { skip: skipAll }, async () => {
  for (const [name, version, shape] of VERSIONS) for (const cloudShape of [shape, 6]) {
    const why = `${name} クラウドの番号 ${cloudShape}`, carried = cloudShape < 6, c = makeCloud(), old = await device(c, { version });
    await old.put(...upTo('stage', 3), ...upTo('ura', 3));
    assert.deepEqual([old.kind(), c.cur.shape], ['ok', shape], why);
    const mine = slotted(old.store.get());
    old.storage.setItem(V6, JSON.stringify({ saveId: mine.saveId, xp: mine.xp, tiers: mine.tiers }));
    const other = await device(c, { version }); await other.put(tower());
    c.cur = { ...c.cur, shape: cloudShape };
    const n = c.shapes.length, a = await old.again();
    assert.deepEqual([a.adopts, only(a.store.get())], [['boot'], carried ? only(mine) : {}], why);
    await c.pass(65000);
    assert.deepEqual([a.kind(), c.shapes.slice(n), only(c.state())], ['ok', carried ? [7] : [], carried ? viaJson(only(mine)) : {}], why);
    await c.pass(65000); await a.sync.syncNow();
    assert.equal(c.shapes.length - n, carried ? 1 : 0, `${why}: くり返し送らない`);
  }
});
test('クラウド: 置き場の入った記録がもう1台へ届く。前の版の端末は「新しい版」で止まり、書けず、消せない', { skip: skipAll }, async () => {
  for (const [name, version] of VERSIONS) {
    const c = makeCloud(), st = STORE.memoryStorage();
    assert.equal(tab(st).replace(slotted(runAll(fresh(), played())), at(T0), 'import').ok, true);
    const a = await device(c, { storage: st });
    await a.put(tower());
    assert.deepEqual([a.kind(), c.cur.shape, Object.keys(only(c.state()))], ['ok', 7, SLOTS], name);
    const b = await device(c);
    assert.deepEqual([b.kind(), b.store.get().tiers], ['ok', viaJson(a.store.get().tiers)], name);
    const old = await a.again({ version }), text = c.cur.text;
    assert.equal(old.kind(), 'newer', name);
    await old.put(end({ mode: 'ura' })); old.sync.flush(); await c.pass(5000);
    assert.equal(c.cur.text, text, name);
  }
});

/* ---------- 悪魔・宇宙・異次元と、その裏の置き場（番号 7）。遊び方の表（core の MODE_TABLE）に行が無くても、落ちず、消さず、作らない ---------- */
const V7 = 'adv_tiers_v7', VERSIONS7 = [['公開中の版（番号 6）', BEFORE7, 6], ['絶対神まで（番号 5）', BEFORE, 5]], skip7 = skip || BEFORE7.skip;
const filled = () => slotted(slotted(runAll(fresh(), played())), SLOTS7);   // 番号 6 と 7 の置き場12が、全部入った記録
const only7 = s => only(s, SLOTS7), main = st => JSON.parse(st.getItem(MAIN)), keysOf = st => Array.from({ length: st.length }, (_, i) => st.key(i));
const without7 = s => ({ ...s, tiers: Object.fromEntries(Object.entries(s.tiers).filter(([key]) => !SLOTS7.includes(key))) });
const holds7 = (s, why) => assert.deepEqual(Object.keys(only7(s)), SLOTS7, why);   // 空どうしを比べて合格にしないため

test('番号 7 の置き場: 出来事を書く・読み直す・書き出して読み込む・最初からにして戻す、のどれでも中身が1字も変わらない。ほかの記録とまとめは、置き場が無い時と同じ', () => {
  const full = filled(), want = JSON.stringify(only7(full)), events = [...played(), tower()];
  holds7(full);
  same(STATE.summary(full, at(T0), D), STATE.summary(without7(full), at(T0), D), 'まとめに出ない');
  const st = STORE.memoryStorage(), a = tab(st);
  assert.equal(a.replace(full, at(T0), 'import').ok, true);
  const plain = without7(a.get());
  for (const ev of events) good(a.commit(ev, at(T0)));
  same(without7(a.get()), runAll(plain, events), 'ほかの記録は、置き場が無い時と同じに進む');
  for (const key of [MAIN, 'adv_tiers_v1', V6, V7]) assert.equal(JSON.stringify(only7(JSON.parse(st.getItem(key)))), want, key);
  const text = st.getItem(MAIN), again = tab(st);
  assert.deepEqual([again.first.status, again.first.fixed, JSON.stringify(again.get())], ['ok', [], text]);
  assert.equal(JSON.stringify(only7(again.importCheck(again.exportText()).state)), want);
  assert.equal(again.replace(fresh(), at(T0), 'reset').ok, true);
  assert.deepEqual([st.getItem(V7), only7(again.get())], [null, {}], '最初からにすると、置き場の控えも消える');
  assert.equal(again.restoreFrom('prev', at(T0)).ok, true);
  assert.equal(JSON.stringify(only7(again.get())), want);
});
test('番号 7 の置き場: 無い記録は、読んでも保存しても項目ができない。保存した文字は、公開中の版と1字も同じ', { skip: skip7 }, () => {
  for (const s of [fresh(), runAll(fresh(), played()), slotted(runAll(fresh(), played()))]) {
    const events = [end(), end({ mode: 'ura' }), end({ mode: 'oni' }), tower()];
    const saved = (deps, store) => { const st = STORE.memoryStorage(); st.setItem(MAIN, JSON.stringify(s)); const a = tab(st, deps, store); assert.deepEqual([a.first.status, a.first.fixed], ['ok', []]); same(a.get(), s); for (const ev of events) good(a.commit(ev, at(T0))); return st; };
    const now = saved(D, STORE), old = saved(depsOf(BEFORE7), BEFORE7.before('store'));
    assert.deepEqual(keysOf(now).sort(), keysOf(old).sort(), '控えの鍵も増えない');
    for (const key of keysOf(old)) assert.equal(now.getItem(key), old.getItem(key), key);
    for (const key of SLOTS7) assert.ok(!now.getItem(MAIN).includes(`"${key}"`), key);
  }
});
test('番号 7 の置き場: 壊れた中身は、その置き場だけを直す。まるごと合わない時は項目を作らない', () => {
  const full = filled();
  for (const key of SLOTS7) {
    const load = v => STATE.validateState({ ...viaJson(full), tiers: { ...viaJson(full.tiers), [key]: v } }, D), others = Object.keys(full.tiers).filter(k => k !== key);
    for (const bad of [null, 5, 'x', []]) {
      const r = load(bad);
      assert.deepEqual([r.ok, r.fixed, r.state.tiers], [true, [`tiers.${key}`], only(full, others)]);
    }
    const r = load({ pf: { stages: { 2: { stars: 9, clears: 1, plays: 'x' } } } });
    assert.deepEqual([r.fixed, r.state.tiers[key].pf.stages[2], Object.keys(r.state.tiers[key]), only(r.state, others)], [[`tiers.${key}.pf.2.stars`, `tiers.${key}.pf.2.plays`], { stars: 0, clears: 1, plays: 0 }, CORE.LANDS, only(full, others)]);
  }
});
test('番号 7 の置き場: 遊べない国の回は、終わりも答えも断り、置き場も作らない。閉じていて、始められない。食い違いの窓が読む口は、中身を数える', () => {
  const closed = SLOTS7.flatMap(mode => CORE.LANDS.filter(land => !(CORE.MODE_TABLE[mode] || { lands: [] }).lands.includes(land)).map(land => [mode, land]));
  assert.ok(closed.length > 0);
  for (const s of [fresh(), runAll(fresh(), played()), filled()]) for (const [mode, land] of closed) {
    const q = { land, d: 1 }, why = `${mode} ${land}`, before = JSON.stringify(s);
    for (const ev of [end({ mode, land }), end({ mode, land, cleared: false, stars: 0 }), ...['first', 'retry', 'shown'].map(solvedBy => ({ type: 'answer', eid: 's' + (++ids), mode, land, d: 1, solvedBy, q }))]) {
      const r = STATE.applyEvent(s, ev, at(T0), D);
      assert.deepEqual([r.applied, r.rewards, r.state === s], [false, [], true], `${why} ${ev.type}`);
    }
    assert.deepEqual([STATE.slotOf(mode, land), STATE.tierOpen(s, mode, land), STATE.tierStage(s, mode, land, 1), CORE.stageRule({ mode, land, stage: 1 })], [mode, 0, { stars: 0, clears: 0, plays: 0 }, null], why);
    assert.throws(() => CORE.startRun({ mode, land, stage: 1 }), /始められない遊び方です/, why);
    assert.equal(JSON.stringify(s), before, why);
  }
  const full = filled();
  for (const key of SLOTS7) assert.deepEqual([STATE.heldStages(full, key), STATE.heldStages(fresh(), key)], [CORE.LANDS.flatMap(land => Object.values(full.tiers[key][land].stages)), []], key);
});
test('番号 7 の控え: 公開中の版・その前の版の窓が2回保存すると、本体と bak から置き場が消える。今の版で開くと adv_tiers_v7 から戻り、前の版で遊んだ分も残る', { skip: skip7 }, () => {
  for (const [name, version] of VERSIONS7) for (const keys of [...SLOTS7.map(key => [key]), SLOTS7]) {
    const why = `${name} ${keys.join()}`, st = STORE.memoryStorage(), a = tab(st);
    assert.equal(a.replace(slotted(runAll(fresh(), played()), keys), at(T0), 'import').ok, true);
    const want = viaJson(a.get().tiers), copy = st.getItem(V7), old = tab(st, depsOf(version), version.before('store'));
    assert.deepEqual([Object.keys(only7({ tiers: want })), old.first.status, old.first.fixed], [keys, 'ok', []], why);
    for (let i = 0; i < 2; i++) good(old.commit(end({ mode: 'ura', stage: 1 }), at(T0)));
    for (const key of [MAIN, MAIN + '_bak', 'adv_tiers_v1']) assert.deepEqual(only7(JSON.parse(st.getItem(key))), {}, `${why}: ${key} からは消えている`);
    assert.equal(st.getItem(V7), copy, `${why}: 前の版は、知らない鍵を書き換えない`);
    const now = tab(st);
    assert.deepEqual([now.first.status, now.first.fixed], ['ok', []], why);
    good(now.commit(tower(), at(T0)));
    const got = main(st).tiers;
    assert.deepEqual([Object.keys(got), { ...got, ura: null }, got.ura.pf.stages[1].clears], [Object.keys(want), { ...want, ura: null }, 3], why);
  }
});
test('番号 7 の控え: adv_tiers_v7 が無い時も、壊れている時も、ほかの鍵の控えと、この窓のメモリから戻る', () => {
  const full = filled(), want = viaJson(only7(full));
  const make = () => { const st = STORE.memoryStorage(), a = tab(st); assert.equal(a.replace(full, at(T0), 'import').ok, true); st.setItem(MAIN, JSON.stringify(without7(main(st)))); return { st, a }; };
  for (const [name, text] of [['無い', null], ['途中で切れた', '{"saveId":'], ['中身が無い', JSON.stringify({ saveId: full.saveId, xp: full.xp, tiers: {} })], ['形が違う', '5']]) {
    const { st } = make();
    if (text === null) st.removeItem(V7); else st.setItem(V7, text);
    const now = tab(st);
    assert.deepEqual([now.first.status, now.first.fixed, viaJson(only7(now.get()))], ['ok', [], want], name);
    good(now.commit(tower(), at(T0)));
    assert.deepEqual([only7(main(st)), only7(JSON.parse(st.getItem(V7)))], [want, want], `${name}: 次の保存で、本体にも専用の控えにも戻る`);
  }
  const { st, a } = make();
  for (const key of keysOf(st)) if (key !== MAIN) st.removeItem(key);
  good(a.commit(tower(), at(T0)));
  assert.deepEqual(only7(main(st)), want, 'メモリから');
});
for (const [where, saves] of [['bak', 1], ['day', 2]]) test(`番号 7 の控え: 専用の控え（adv_tiers_*）が全部無く、置き場が ${where} だけに残っている時も、開くと戻る`, { skip: skip7 }, () => {
  const st = STORE.memoryStorage(), a = tab(st), key = `${MAIN}_${where}`, holds = k => (st.getItem(k) || '').includes('"ijigen"');
  assert.equal(a.replace(filled(), at(T0), 'import').ok, true);
  const want = viaJson(only7(a.get())), old = tab(st, depsOf(BEFORE7), BEFORE7.before('store'));
  holds7(a.get());
  // 次の日に公開中の版が保存する。1回目は、置き場のある本体を bak と day に写してから消す。2回目で bak からも消える
  for (let i = 0; i < saves; i++) good(old.commit(tower(), at('2026-12-30')));
  for (const k of keysOf(st)) if (k.startsWith('adv_tiers_') || (k !== key && k !== MAIN && holds(k))) st.removeItem(k);
  assert.deepEqual(keysOf(st).filter(holds), [key]);
  const now = STORE.create({ ...D, newId: () => 'save-' + (++ids) });
  assert.equal(now.open({ storage: st, now: at('2026-12-30') }).status, 'ok');
  assert.deepEqual(viaJson(only7(now.get())), want);
  good(now.commit(tower(), at('2026-12-30')));
  assert.deepEqual(only7(main(st)), want, '次の保存で、本体にも戻る');
});
test('番号 7 のクラウド: 前の版が進めた記録（番号 5・6）を聞かずに取り込んでも、手元の置き場6つは載ったまま残り、1回だけ送り直す。番号 7 の記録には載せない', { skip: skip7 }, async () => {
  for (const [name, version, shape] of VERSIONS7) for (const cloudShape of [shape, 7]) {
    const why = `${name} クラウドの番号 ${cloudShape}`, carried = cloudShape < 7, c = makeCloud(), old = await device(c, { version });
    await old.put(...upTo('stage', 3), ...upTo('ura', 3));
    assert.deepEqual([old.kind(), c.cur.shape], ['ok', shape], why);
    const mine = slotted(old.store.get(), SLOTS7);
    holds7(mine, why);
    old.storage.setItem(V7, JSON.stringify({ saveId: mine.saveId, xp: mine.xp, tiers: mine.tiers }));
    const other = await device(c, { version }); await other.put(tower());
    c.cur = { ...c.cur, shape: cloudShape };
    const n = c.shapes.length, a = await old.again();
    assert.deepEqual([a.adopts, only7(a.store.get())], [['boot'], carried ? only7(mine) : {}], why);
    await c.pass(65000);
    assert.deepEqual([a.kind(), c.shapes.slice(n), only7(c.state())], ['ok', carried ? [7] : [], carried ? viaJson(only7(mine)) : {}], why);
    await c.pass(65000); await a.sync.syncNow();
    assert.equal(c.shapes.length - n, carried ? 1 : 0, `${why}: くり返し送らない`);
  }
});
test('番号 7 のクラウド: 置き場の入った記録がもう1台へ1字も同じに届く。前の版の端末は「新しい版」で止まり、書けず、消せない。今の版で開き直すと、両方そろう', { skip: skip7 }, async () => {
  for (const [name, version] of VERSIONS7) {
    const c = makeCloud(), st = STORE.memoryStorage();
    assert.equal(tab(st).replace(filled(), at(T0), 'import').ok, true);
    const a = await device(c, { storage: st });
    await a.put(tower());
    holds7(c.state(), name);
    assert.deepEqual([a.kind(), c.cur.shape], ['ok', 7], name);
    const b = await device(c), want = viaJson(only7(a.store.get()));
    assert.deepEqual([b.kind(), b.store.get().tiers], ['ok', viaJson(a.store.get().tiers)], name);
    const old = await a.again({ version }), text = c.cur.text, clears = () => c.state().tiers.ura.pf.stages[1].clears, was = clears();
    assert.equal(old.kind(), 'newer', name);
    await old.put(end({ mode: 'ura' })); await old.put(end({ mode: 'ura' })); old.sync.flush(); await c.pass(5000);
    assert.equal(c.cur.text, text, name);
    assert.deepEqual(only7(main(st)), {}, `${name}: 端末の本体からは消えている`);
    const back = await a.again(); await c.pass(65000);
    assert.deepEqual([back.kind(), viaJson(only7(back.store.get())), only7(c.state()), clears()], ['ok', want, want, was + 2], name);
  }
});
test('番号 7 のクラウド: 置き場のある端末が、もう1台の進めた置き場つきの記録を聞かずに取り込んでも、両方の分がある', async () => {
  const c = makeCloud(), st = STORE.memoryStorage();
  assert.equal(tab(st).replace(filled(), at(T0), 'import').ok, true);
  const a = await device(c, { storage: st });
  await a.put(tower());
  const first = viaJson(only7(a.store.get())), b = await device(c);
  holds7({ tiers: first });
  // まだ遊べないので、もう1台の進みは手で入れる（鍵ごとに違う面を、1回クリアした形）
  const box = main(b.storage), want = viaJson(first);
  SLOTS7.forEach((key, k) => { for (const tiers of [box.tiers, want]) { const s = tiers[key].kj.stages[k + 1]; s.clears += 1; s.plays += 1; } });
  b.storage.setItem(MAIN, JSON.stringify(box));
  const ahead = await b.again();
  await ahead.put(tower());
  assert.notDeepEqual(want, first);
  assert.deepEqual([ahead.kind(), only7(c.state())], ['ok', want]);
  const back = await a.again(), n = c.shapes.length;
  await c.pass(65000);
  assert.deepEqual([back.adopts, back.kind(), viaJson(only7(back.store.get())), only7(main(st)), only7(c.state()), c.shapes.length - n], [['boot'], 'ok', want, want, want, 0]);
});
