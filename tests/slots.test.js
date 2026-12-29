'use strict';
// 遊び方の表（core の MODE_TABLE）と、これから足す遊び方の記録の置き場（state の TIER_EXTRAS の後ろの6行）の試験。
// 置き場を足しても、遊べる物・記録・知らせ・問題が前の版と1字も変わらない事と、置き場の中身が消えない事を見る。
// 前の版（e70f475。絶対神ハードまでの版）は before-slots.js が git から読む。state・store・sync には、必ず同じ版の部品を deps で渡す。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-slots.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], CTX = { kotowaza: KOTOWAZA };
const SLOTS = ['oniRest', 'kamiRest', 'lapPlain', 'lapOni', 'lapKami', 'lapZkami'], REST = ['mul', 'dl', 'kj'], ODD = ['constructor', '__proto__', 'toString', '', null, undefined];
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
    same(STATE.summary(s, at(T0), D), OLD.summary(s, at(T0), deps), name);
    assert.equal(SYNC.fingerprint(s), before('sync').fingerprint(s, deps), name);
  }
});
test('前と同じ: ありえない出来事（遊べない国・知らない遊び方）も混ぜて何百も続けて、記録・知らせ・受けたかが1字も同じ。新しい置き場はできない', { skip }, () => {
  const deps = oldDeps(), OLD = deps.state, rng = CORE.makeRng(20261229), pick = list => list[Math.floor(rng() * list.length)];
  const modes = [...['stage', 'stage', 'ura', 'ura', 'oni', 'oni', 'kami', 'kami', 'zkami', 'zkami', 'lap2', 'trial', 'tower', 'review'], ...SLOTS, ...ODD];
  const tried = new Set(), told = new Set();
  for (let round = 0; round < 12; round++) {
    let a = OLD.newState(at(T0), 'x', deps), b = STATE.newState(at(T0), 'x', D);
    for (let i = 0; i < 160; i++) {
      const mode = pick(modes), land = pick(['pf', 'pf', 'pf', 'pf', ...REST, 'x', undefined]), now = at(T0) + i * 3600000, stage = 1 + Math.floor(rng() * 4), cleared = rng() < 0.85;
      const q = CORE.genQuestion(CORE.LANDS.includes(land) ? land : 'pf', 1 + Math.floor(rng() * 12), CORE.makeRng(i), CTX);
      const ev = rng() < 0.4 ? { type: 'answer', eid: 's' + (++ids), mode, land, d: q.d, solvedBy: pick(['first', 'retry', 'shown']), q, primes: q.factors, marks: { horn: true }, card: q.t }
        : rng() < 0.9 ? end({ mode, land, stage, floor: stage, cleared, stars: cleared ? 1 + Math.floor(rng() * 3) : 0 }) : duel(pick(['normal', 'oni', 'kami', 'zettai', 'constructor']));
      const x = OLD.applyEvent(a, ev, now, deps), y = STATE.applyEvent(b, ev, now, D);
      same([y.applied, y.rewards, y.state], [x.applied, x.rewards, x.state], JSON.stringify(ev));
      if (i % 20 === 0) same(STATE.summary(y.state, now, D), OLD.summary(x.state, now, deps));
      tried.add(`${ev.type} ${mode} ${land} ${y.applied}`);
      for (const r of y.rewards) if (r.type === 'unlock') told.add(r.what);
      a = x.state; b = y.state;
    }
    assert.deepEqual(SLOTS.filter(key => key in b.tiers), []);
  }
  for (const what of ['runEnd zkami pf true', 'runEnd oni mul false', 'answer kami kj false', 'runEnd lapPlain pf false', 'runEnd constructor pf false', 'runEnd lap2 dl true']) assert.ok(tried.has(what), what);
  for (const what of ['ura', 'oni', 'kami', 'zkami', 'uraStage', 'zkamiStage', 'lap2Stage']) assert.ok(told.has(what), what);
});
test('前と同じ: 6つの遊び方の 遊べる国の8つの面で、始める前の決まり・問題の列・途中・まとめが1字も同じ。遊べない国は、同じ文で始められない', { skip }, () => {
  const OLD = before('core');
  for (const mode of ['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2']) for (const land of [...CORE.LANDS, 'x']) for (const stage of [...STAGES, 0, 9]) {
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
test('表: 表に無い遊び方（塔・リベンジ・知らない名前）は、成績にも図鑑にも入れる側のまま', () => {
  for (const mode of ['trial', 'tower', 'review', 'chest', ...ODD]) assert.deepEqual([STATE.keeps(mode, 'record'), STATE.keeps(mode, 'zukan')], [true, true], String(mode));
  assert.deepEqual(['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2'].map(mode => [STATE.keeps(mode, 'record'), STATE.keeps(mode, 'zukan')]), [[true, true], [true, true], [false, true], [false, false], [false, false], [false, false]]);
});

test('表: 開く条件は、前の遊び方と面の数で渡る。条件の無い遊び方は null', () => {
  assert.deepEqual(['ura', 'oni', 'kami', 'zkami'].map(STATE.openRule), [{ after: 'stage', at: 2 }, { after: 'ura', at: 2 }, { after: 'oni', at: 2 }, { after: 'kami', at: 2 }]);
  assert.equal(STATE.openRule('lap2').after, null);
  for (const mode of ['stage', 'tower', 'lapPlain', 'lapOni', 'lapKami', 'lapZkami', ...ODD]) assert.equal(STATE.openRule(mode), null, String(mode));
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
  const { ADV_CORE: core, ADV_STATE: state } = page('adventure-core.js', 'adventure-state.js');
  assert.deepEqual([core.longestRun(), core.longestRun(mode => state.keeps(mode, 'record'))], [12, 10]);
  for (const mode of ['kami', 'zkami']) {
    assert.throws(() => core.startRun({ mode, land: 'pf', stage: 1 }), /adventure-kami\.js/);
    assert.equal(core.stageRule({ mode, land: 'mul', stage: 1 }), null, '遊べない国は、部品を呼ぶ前に閉じている');
  }
  for (const mode of ['stage', 'ura', 'oni', 'lap2']) assert.ok(core.startRun({ mode, land: 'pf', stage: 1 }));
});
