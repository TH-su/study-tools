'use strict';
// ことわざの里の鬼ハード（mode 'oni'・land 'kj'）と、その裏（mode 'lapOni'）の試験。決まり・出る問題・始めから終わりまで・開く条件・記録・難しさの線。
// これを足す前の版（main の 9b9ea95）は before-onikj.js が git から読む。画面の流れは overlay-check.mjs と lap2-check.mjs。
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-onikj.js');

const ONI = 'oni', LAP = 'lapOni', LAND = 'kj', STAGES = [1, 2, 3, 4, 5, 6, 7, 8], BOSS = 8;
// 仕様の表（面 1〜8）
const TOTALS = [11, 12, 7, 8, 9, 10, 11, 12], LIVES = [2, 2, 1, 1, 1, 1, 1, 1];
const D = { tz: 540 }, T0 = Date.parse('2027-01-01T03:00:00Z'), CTX = { kotowaza: KOTOWAZA, recent: [] };
const rule = (mode, stage, land = LAND, level = 1) => CORE.stageRule({ mode, land, stage, level });
const newRun = (mode, stage, over) => CORE.startRun({ mode, land: LAND, stage, ...over });
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'k' + (++ids), mode: ONI, land: LAND, stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const upTo = (mode, top) => Array.from({ length: top }, (_, i) => end({ mode, stage: i + 1 }));
const apply = (s, ev) => { const r = STATE.applyEvent(s, ev, T0, D); assert.ok(r.applied, JSON.stringify(ev)); return r.state; };
const from = events => events.reduce(apply, STATE.newState(T0, 'x', D));
const open = (s, mode, land = LAND) => STATE.tierOpen(s, mode, land);
// 1回を最後まで遊ぶ。wrongs[i] は i 問目の おてつきの数
function playRun(mode, stage, { wrongs = [], seed = 1, level = 1 } = {}) {
  const rng = CORE.makeRng(seed);
  let run = newRun(mode, stage, { level });
  for (let i = 0; !CORE.runSummary(run).done; i++) {
    run = CORE.runNextQuestion(run, rng, CTX);
    run = CORE.runAnswer({ ...run, play: { mistakes: wrongs[i] || 0 } }, { solvedBy: wrongs[i] ? 'retry' : 'first' });
  }
  return run;
}

/* ---------- 決まり ---------- */
test('決まり: 鬼の問題の数・いのちは仕様の表のとおり。段は12だけ・8面だけボス・まもりは無い・しばりの印は付かない', () => {
  assert.deepEqual(STAGES.map(stage => rule(ONI, stage)), STAGES.map((stage, i) => ({ total: TOTALS[i], needFirst: null, maxShown: 0, ds: [12], boss: stage === BOSS, shields: null, lives: LIVES[i] })));
});
test('決まり: 裏は、どの面も鬼と同じ数で、「選ぶ数が6つ」の印（six）だけが足される', () => {
  for (const stage of STAGES) for (const level of [1, 45]) assert.deepEqual(rule(LAP, stage, LAND, level), { ...rule(ONI, stage, LAND, level), binds: { six: true } }, `${stage}面`);
});
test('決まり: 1回の問題のいちばん多い数は、全部の遊び方で12・段の成績に入る遊び方で10のまま（同期が途中の1回分を見分ける数）', () => {
  assert.equal(CORE.longestRun(), 12);
  assert.equal(CORE.longestRun(mode => STATE.keeps(mode, 'record')), 10);
});

/* ---------- 出る問題 ---------- */
const drawMany = (mode, stage, count) => { const rng = CORE.makeRng(stage * 31), run = newRun(mode, stage); return Array.from({ length: count }, () => CORE.runNextQuestion(run, rng, CTX).q); };
const right = q => (q.form === 't2m' ? q.explain.m : q.explain.t);
test('鬼の問題: どの面も、答えが1つだけの4択で、段12・ヒントなし。5つの型が全部出る', () => {
  for (const stage of STAGES) {
    const list = drawMany(ONI, stage, 1500);
    for (const q of list) assert.deepEqual([q.land, q.d, q.choices.length, new Set(q.choices).size, q.choices.filter(c => c === right(q)).length, q.choices[q.answerIndex], q.nohint, 'six' in q], ['kj', 12, 4, 4, 1, right(q), true, false], `${stage}面 ${q.form} ${q.t}`);
    assert.deepEqual([...new Set(list.map(q => q.form))].sort(), ['blank', 'm2t', 'opp', 'sim', 't2m'], `${stage}面`);
  }
});
test('裏の問題: どの面も、答えが1つだけの6択で、重なりなし・ヒントなし。意味の文を選ぶ型は出ない（ほかの4つは出る）', () => {
  for (const stage of STAGES) {
    const list = drawMany(LAP, stage, 1500);
    for (const q of list) assert.deepEqual([q.land, q.d, q.choices.length, new Set(q.choices).size, q.choices.filter(c => c === right(q)).length, q.choices[q.answerIndex], q.nohint, q.six], ['kj', 12, 6, 6, 1, right(q), true, true], `${stage}面 ${q.form} ${q.t}`);
    assert.deepEqual([...new Set(list.map(q => q.form))].sort(), ['blank', 'm2t', 'opp', 'sim'], `${stage}面`);
  }
});
test('前からある里の問題: 段1〜12 の どの種でも、問題と その次の乱数が、鬼を足す前の版と1字も変わらない', { skip }, () => {
  const old = before('core');
  for (let d = 1; d <= 12; d++) for (let seed = 1; seed <= 150; seed++) {
    const read = core => { const rng = core.makeRng(seed * 13 + d), q = core.genQuestion('kj', d, rng, CTX); return JSON.stringify([q, rng(), core.questionFromRef(core.questionRef(q), rng, CTX), rng()]); };
    assert.equal(read(CORE), read(old), `段${d} 種${seed}`);
  }
});
// 1回の中で、前に問いになった見出しが、後の問題の答えになった数
const repeats = qs => qs.filter((q, i) => qs.slice(0, i).some(x => x.t === q.explain.t)).length;
test('同じ回で もう問いになった見出しは、後の問題の答えにならない（鬼・裏）。段12 をそのまま続けて出すと、そうなる回がある', () => {
  const RUNS = 400, counts = { [ONI]: 0, [LAP]: 0 };
  let plain = 0;
  for (let seed = 1; seed <= RUNS; seed++) {
    for (const mode of [ONI, LAP]) counts[mode] += repeats(playRun(mode, BOSS, { seed }).results.map(r => r.q));
    const rng = CORE.makeRng(seed), qs = [];
    while (qs.length < TOTALS[BOSS - 1]) qs.push(CORE.genQuestion('kj', 12, rng, { kotowaza: KOTOWAZA, recent: qs.map(CORE.questionKey) }));
    plain += repeats(qs);
  }
  assert.ok(plain >= 10, `比べる元で起きていない: ${plain}回`);
  assert.deepEqual(counts, { [ONI]: 0, [LAP]: 0 }, `段12 をそのまま出すと ${plain}回`);
});
test('全部の見出しが もう出ていて避けられない時も、問題は出る（引き直しは、いつか止まる）', () => {
  const recent = KOTOWAZA.map(x => `kj:${x.t}`);
  for (const mode of [ONI, LAP]) assert.equal(CORE.genOniQuestion(1, CORE.makeRng(1), { kotowaza: KOTOWAZA, recent }, LAND, mode).land, LAND);
});

/* ---------- 始めから終わりまで ---------- */
test('全部解くとクリア。おてつき0で★3、あれば★2。おまけは森の鬼と同じ。鬼で正解した札は図鑑に入り、裏は入らない。どちらもリベンジに残らない', () => {
  for (const stage of STAGES) for (const level of [1, 45]) for (const mode of [ONI, LAP]) {
    const run = playRun(mode, stage, { level }), sum = CORE.runSummary(run), why = `${mode} ${stage}面`;
    assert.deepEqual([sum.cleared, sum.stars, sum.answered, sum.livesLeft], [true, 3, TOTALS[stage - 1], LIVES[stage - 1]], why);
    assert.deepEqual(sum.items, { primes: {}, kiraPrimes: [], cards: mode === ONI ? run.results.map(r => r.q.t) : [], missed: [] }, why);
    const forest = CORE.startRun({ mode: ONI, land: 'pf', stage, level });
    let f = forest;
    const rng = CORE.makeRng(1);
    while (!CORE.runSummary(f).done) f = CORE.runAnswer(CORE.runNextQuestion(f, rng, CTX), { solvedBy: 'first' });
    assert.equal(sum.xp.bonus, CORE.runSummary(f).xp.bonus, why);
    if (LIVES[stage - 1] === 2) {
      const once = CORE.runSummary(playRun(mode, stage, { level, wrongs: [0, 1] }));
      assert.deepEqual([once.cleared, once.stars, once.livesLeft, once.items.missed], [true, 2, 1, []], why);
    }
  }
});
test('いのちが尽きたら、その場で終わり。経験値も★も無く、残りの問題の数を言える。まちがえた問題は札にもリベンジにも入らない', () => {
  for (const stage of STAGES) for (const mode of [ONI, LAP]) {
    const lives = LIVES[stage - 1], wrongs = lives === 2 ? [0, 1, 1] : [0, 1], run = playRun(mode, stage, { wrongs }), sum = CORE.runSummary(run), done = lives === 2 ? 2 : 1;
    assert.deepEqual([sum.done, sum.cleared, sum.stars, sum.livesLeft, sum.answered, sum.xp.total, sum.toGo.questions], [true, false, 0, 0, done + 1, 0, TOTALS[stage - 1] - done], `${mode} ${stage}面`);
    assert.deepEqual([sum.items.cards, sum.items.missed], [mode === ONI ? run.results.slice(0, done).map(r => r.q.t) : [], []], `${mode} ${stage}面`);
    assert.equal(CORE.runNextQuestion(run, CORE.makeRng(1), CTX), run);
  }
});

/* ---------- 開く条件と記録 ---------- */
test('開く条件: 里の鬼は里のハードの2面で開く。ほかの国のハードでは開かない', () => {
  const plain = upTo('stage', 2);
  assert.equal(open(from([...plain, ...upTo('ura', 1)]), ONI), 0);
  assert.equal(open(from([...plain, ...upTo('ura', 2)]), ONI), 1);
  assert.equal(open(from([...plain, ...upTo('ura', 2)]), ONI, 'pf'), 0);
  assert.equal(open(from([...upTo('stage', 2), ...upTo('ura', 8)].map(ev => ({ ...ev, land: 'pf' }))), ONI), 0);
});
test('開く条件: 里の裏（鬼ハード）は、里のハードのボスの後、里の鬼でクリアした面まで開く', () => {
  const plain = upTo('stage', 2);
  assert.equal(open(from([...plain, ...upTo('ura', 7), ...upTo(ONI, 3)]), LAP), 0);
  assert.equal(open(from([...plain, ...upTo('ura', 8)]), LAP), 0);
  assert.equal(open(from([...plain, ...upTo('ura', 8), ...upTo(ONI, 3)]), LAP), 3);
});
test('記録: 里の鬼は oniRest・里の裏（鬼ハード）は lapOni に入り、読み直しても同じ。森の鬼の記録は変わらない', () => {
  const forest = [...upTo('stage', 2), ...upTo('ura', 8), ...upTo(ONI, 2)].map(ev => ({ ...ev, land: 'pf' }));
  const base = from([...forest, ...upTo('stage', 2), ...upTo('ura', 8)]);
  const s = [end({ stage: 1, stars: 3 }), end({ stage: 2, cleared: false, stars: 0 }), end({ mode: LAP, stage: 1, stars: 2 })].reduce(apply, base);
  assert.deepEqual([s.tiers.oniRest.kj.stages[1], s.tiers.oniRest.kj.stages[2]], [{ stars: 3, clears: 1, plays: 1 }, { stars: 0, clears: 0, plays: 1 }]);
  assert.deepEqual(s.tiers.lapOni.kj.stages[1], { stars: 2, clears: 1, plays: 1 });
  assert.deepEqual([s.tiers.oni, s.tiers.ura], [base.tiers.oni, base.tiers.ura]);
  const read = STATE.validateState(JSON.parse(JSON.stringify(s)), D);
  assert.deepEqual([read.fixed, JSON.stringify(read.state)], [[], JSON.stringify(s)]);
});
test('記録: 里の鬼の正解は札に数え、裏は数えない。どちらも、まちがいを苦手・リベンジに入れない', () => {
  const base = from([...upTo('stage', 2), ...upTo('ura', 8), ...upTo(ONI, 1)]), { q } = CORE.runNextQuestion(newRun(ONI, 1), CORE.makeRng(1), CTX);
  const answer = (mode, solvedBy) => apply(base, { type: 'answer', eid: 'a' + (++ids), mode, land: LAND, d: q.d, solvedBy, q: CORE.questionRef(q), primes: [], kira: false, card: q.t, marks: {} });
  assert.deepEqual([Object.keys(answer(ONI, 'first').cards), Object.keys(answer(ONI, 'shown').cards), Object.keys(answer(LAP, 'first').cards)], [[q.t], [], []]);
  for (const mode of [ONI, LAP]) for (const k of ['stats', 'rating', 'review']) assert.deepEqual(answer(mode, 'shown')[k], base[k], `${mode} ${k}`);
});

/* ---------- 難しさの線 ---------- */
// 計算の方だけ。CORE を回した率と計算が合う事は `hard-rates.mjs kj` が見る
test('難しさ（計算）: 鬼は面が進むほど下がり、どの面もハードより低い。裏は鬼より低い。全部分かる子は必ずクリアできる', async () => {
  const { KJ_RATES, kjHardRate, kjLifeRate } = await import('./hard-rates.mjs');
  assert.deepEqual(KJ_RATES, [0.70, 0.85, 0.95]);
  for (const p of KJ_RATES) {
    const oni = STAGES.map(stage => kjLifeRate(ONI, stage, p)), lap = STAGES.map(stage => kjLifeRate(LAP, stage, p));
    STAGES.forEach((stage, i) => {
      assert.ok(i === 0 || oni[i] < oni[i - 1], `率${p} ${stage}面 ${oni[i - 1]}→${oni[i]}`);
      assert.ok(oni[i] < kjHardRate(stage, p), `率${p} ${stage}面 鬼 ${oni[i]}・ハード ${kjHardRate(stage, p)}`);
      assert.ok(lap[i] < oni[i], `率${p} ${stage}面 鬼 ${oni[i]}・裏 ${lap[i]}`);
    });
  }
  for (const mode of [ONI, LAP]) for (const stage of STAGES) {
    assert.ok(Math.abs(kjLifeRate(mode, stage, 1) - 1) < 1e-12);
    assert.ok(kjLifeRate(mode, stage, 0) < 0.005, `でたらめ ${mode} ${stage}面`);
  }
});
