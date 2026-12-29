'use strict';
// 絶対神ハード（mode 'zkami'）の試験。神の表・見せない印・記録・控え・クラウド保存と、今までの遊び方が前の版と同じ事を見る。
// 答えの検算と解き手は kami-rates.mjs の物を借りる。
// 前の版（ed8857f）は before-zkami.js が git から読む。前の版の core も、「つくる」問題は今の版の adventure-kami.js を読むので（before.js の頭）、問題と手は before('kami') とじかに比べる。
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const STATE = require('../adventure-state.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-zkami.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8];
const viaJson = v => JSON.parse(JSON.stringify(v));
const CTX = { kotowaza: KOTOWAZA };
const put = p => ({ type: 'put', p }), SEND = { type: 'send' }, BACK = { type: 'back' };

/* ---------- 今までの遊び方は、前の版と1つも変わらない ---------- */
// 1回分を、問題と過去を積みながら出す。answer は、前に出た問題の印と q
function roomOf(part, stage, rng, extra) {
  const past = [], recent = [];
  for (let i = 0; i < 8; i++) { const q = part.kamiQuestion(stage, rng, { recent: recent.slice(), past: past.slice(), ...extra }); past.push(q); recent.push(part.kamiKey(q)); }
  return past;
}
test('神: 問題の列・手の答え・見える値・一言・書は、前の版と同じ', { skip }, () => {
  const OLD = before('kami');
  for (const stage of STAGES) {
    assert.deepEqual(KAMI.kamiStage(stage), OLD.kamiStage(stage));
    for (let seed = 1; seed <= 40; seed++) {
      const list = roomOf(KAMI, stage, CORE.makeRng(seed)), was = roomOf(OLD, stage, CORE.makeRng(seed)), dice = CORE.makeRng(seed + 500);
      assert.deepEqual(list, was);
      for (const q of list) {
        const cards = Array.from({ length: q.need || 1 + Math.floor(dice() * 5) }, () => q.keys[Math.floor(dice() * q.keys.length)]);
        const hands = [...cards.map(put), SEND, SEND, BACK, ...cards.slice(-1).map(put), { type: 'clear' }, ...(q.answer || []).map(put), SEND, BACK];
        let a = KAMI.kamiStart(q), b = OLD.kamiStart(q);
        for (const hand of hands) {
          const x = KAMI.kamiAct(q, a, hand), y = OLD.kamiAct(q, b, hand);
          assert.deepEqual(x, y);
          a = x.play; b = y.play;
          assert.deepEqual([KAMI.kamiShown(q, a), KAMI.kamiShownLine(q, a), KAMI.kamiCan(q, a)], [OLD.kamiShown(q, b), OLD.kamiShownLine(q, b), OLD.kamiCan(q, b)]);
        }
      }
    }
  }
  assert.deepEqual(KAMI.KAMI_RULES, OLD.KAMI_RULES);
  for (const kind of KAMI.KAMI_KINDS) assert.deepEqual([KAMI.kamiBook(kind), KAMI.kamiBook(kind, true)], [OLD.kamiBook(kind), OLD.kamiBook(kind, true)]);
});
test('core: どの遊び方も、同じ種なら問題の列・途中・結果・決まりの全部が前の版と同じ', { skip }, () => {
  const OLD = before('core'), refs = CORE.LANDS.map((land, i) => OLD.questionRef(OLD.genQuestion(land, 4 + i, OLD.makeRng(i), CTX)));
  const list = [
    ...['stage', 'ura', 'lap2', 'trial', 'chest'].flatMap(mode => CORE.LANDS.flatMap(land => STAGES.flatMap(stage => [1, 45].map(level => ({ mode, land, stage, level }))))),
    ...['oni', 'kami'].flatMap(mode => STAGES.flatMap(stage => [1, 45].flatMap(level => [false, true].map(replayHalf => ({ mode, land: 'pf', stage, level, replayHalf }))))),
    ...Array.from({ length: 40 }, (_, i) => ({ mode: 'tower', floor: i + 1, level: 20 })), { mode: 'review', questions: refs }
  ];
  list.forEach((params, no) => {
    const a = OLD.makeRng(no + 1), b = CORE.makeRng(no + 1), dice = CORE.makeRng(no + 9000), cut = [0.95, 0.7, 0.4][no % 3], at = JSON.stringify(params);
    let x = OLD.startRun(params), y = CORE.startRun(params);
    for (let guard = 0; guard < 20; guard++) {
      assert.deepEqual([y, CORE.runSummary(y)], [x, OLD.runSummary(x)], at);
      if (CORE.runSummary(y).done) break;
      x = OLD.runNextQuestion(x, a, CTX); y = CORE.runNextQuestion(y, b, CTX);
      assert.deepEqual([y, CORE.missLimit(y)], [x, OLD.missLimit(x)], at);
      const mistakes = dice() < cut ? 0 : 1, solvedBy = mistakes ? (dice() < 0.6 ? 'retry' : 'shown') : 'first';
      x = OLD.runAnswer({ ...x, play: { ...x.play, mistakes } }, { solvedBy }); y = CORE.runAnswer({ ...y, play: { ...y.play, mistakes } }, { solvedBy });
    }
    assert.ok(CORE.runSummary(y).done, at);
    if (params.stage && !['chest', 'trial'].includes(params.mode)) assert.deepEqual(CORE.stageRule(params), OLD.stageRule(params));
  });
});
const D = { tz: 540 }, T0 = '2026-12-29', at = day => Date.parse(day + 'T03:00:00Z');
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'z' + (++ids), mode: 'zkami', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const fresh = () => STATE.newState(at(T0), 'x', D);
const apply = (s, ev, day = T0) => STATE.applyEvent(s, ev, at(day), D);
const runAll = (s, events) => events.reduce((x, ev) => { const r = apply(x, ev); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
const upTo = (mode, top) => Array.from({ length: top }, (_, i) => end({ mode, stage: i + 1 }));
test('記録: 絶対神を遊んでいない間は、前の版と同じ記録・同じ知らせ（どの遊び方の、どの順の終わりでも）', { skip }, () => {
  const OLD = before('state'), deps = { tz: 540, core: before('core'), speed: before('speed') }, rng = CORE.makeRng(20261229), pick = list => list[Math.floor(rng() * list.length)];
  for (let round = 0; round < 30; round++) {
    let a = OLD.newState(at(T0), 'x', deps), b = STATE.newState(at(T0), 'x', D);
    for (let i = 0; i < 120; i++) {
      const mode = pick(['stage', 'stage', 'ura', 'ura', 'oni', 'kami', 'lap2']), land = ['oni', 'kami'].includes(mode) ? 'pf' : pick(['pf', 'pf', 'mul', 'dl', 'kj']);
      const ev = end({ mode, land, stage: 1 + Math.floor(rng() * 4), cleared: rng() < 0.8, stars: 1 + Math.floor(rng() * 3) });
      const x = OLD.applyEvent(a, ev, at(T0) + i * 1000, deps), y = STATE.applyEvent(b, ev, at(T0) + i * 1000, D);
      const told = y.rewards.filter(r => !/^zkami/.test(r.what || ''));   // 神のステージ2のクリアで、絶対神が開いた知らせだけは増える
      assert.deepEqual([y.applied, told, y.state], [x.applied, x.rewards, x.state], JSON.stringify(ev));
      a = x.state; b = y.state;
    }
  }
});
