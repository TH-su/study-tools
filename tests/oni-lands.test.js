'use strict';
// かけ算の峠（mul）・分配の塔（dl）の 鬼ハードと 裏（鬼ハード）の試験。前の版と問題の列が同じ事・決まりの表・出る問題の段・開く条件と知らせ・記録・でたらめの手。
// これを足す前の版（main の 9b9ea95）は before-oni-lands.js が git から読む。どの国も同じ決まり（開く面の全部の組・公開中の版との同期など）は laponi.test.js が、画面の流れは overlay-check.mjs が見る。
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const { before, skip } = require('./before-oni-lands.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], CTX = { recent: [], kotowaza: require('../kotowaza-data.js') }, OVER = 13;
const QUESTIONS = [7, 7, 7, 6, 6, 6, 5, 7], LIVES = [3, 3, 3, 2, 2, 2, 1, 1];
const numbers = q => q.prompt.match(/[0-9]+/g).map(Number), isIn = (n, [low, high]) => n >= low && n <= high;
// 決まりから手で書いた物（製品の表から作ると、表のまちがいに気づけない）。oni・lap は面ごとの段、fits は その段の問題の形と数の範囲。13 は「いちばん上の段の上」で、問題の d は 12
const LANDS = {
  mul: {
    oni: [[9], [9, 10], [10], [10, 11], [11], [11, 12], [12], [12]],
    lap: [[10], [10, 11], [11], [11, 12], [12], [12, 13], [13], [13]],
    form: /^[0-9]+×[0-9]+＝□$/, answer: ([a, b]) => a * b, most: 999999,
    fits: { 9: [[101, 999], [2, 9]], 10: [[101, 299], [11, 39]], 11: [[101, 999], [11, 99]], 12: [[101, 299], [101, 299]], 13: [[301, 999], [301, 999]] },
    level: q => (q.d < 12 ? q.d : numbers(q)[0] > 299 ? OVER : 12), check: (q, level) => numbers(q).every((n, i) => isIn(n, LANDS.mul.fits[level][i]))
  },
  // 分配の fits は、式に出てくる順の数の範囲（12・13 の2つ目は、ax＋N の N。答えの範囲は check で見る）
  dl: {
    oni: [[9, 10, 11], [10, 11, 12], [11, 12], [10, 11, 12], [11, 12], [11, 12, 13], [11, 12], [12, 13]],
    lap: [[11, 12], [11, 12, 13], [12, 13], [11, 12, 13], [12, 13], [13], [12, 13], [13]],
    form: /^([0-9]+\(x＋[0-9]+\)＝[0-9]+x＋□|[0-9]+\(x＋[0-9]+\)＋[0-9]+\(x＋[0-9]+\)＝[0-9]+x＋□|[0-9]+\([0-9]+x＋[0-9]+\)＝[0-9]+x＋□|([0-9]+)x＋[0-9]+＝\2\(x＋□\))$/, most: 9999,
    answer: ([a, b, c, e], { d }) => ({ 9: a * b, 10: a * b + c * e, 11: a * c, 12: b / a })[d],
    fits: { 9: [[12, 19], [7, 19]], 10: [[12, 19], [4, 12], [2, 9], [2, 9]], 11: [[13, 19], [2, 9], [12, 29]], 12: [[12, 24], [144, 936]], 13: [[52, 99], [1000, 9999]] },
    level: q => (q.d < 12 ? q.d : numbers(q)[0] > 24 ? OVER : 12),
    check: (q, level) => LANDS.dl.fits[level].every((range, i) => isIn(numbers(q)[i], range)) && (level !== OVER || isIn(q.answer, [21, 49])) && (level !== 12 || isIn(q.answer, [12, 39]))
  }
};
const NAMES = Object.keys(LANDS);
const rule = (mode, land, stage, level = 1) => CORE.stageRule({ mode, land, stage, level });
// 1回ぶんの問題。答えは全部いっぱつ
function play(core, params, seed) {
  const rng = core.makeRng(seed), list = [];
  let run = core.startRun(params);
  while (!core.runSummary(run).done) { run = core.runNextQuestion(run, rng, CTX); list.push(run.q); run = core.runAnswer(run, { solvedBy: 'first' }); }
  return { list, sum: core.runSummary(run) };
}
const draw = (mode, land, stage, count) => { const rng = CORE.makeRng(stage * 31), run = CORE.startRun({ mode, land, stage }); return Array.from({ length: count }, () => CORE.runNextQuestion(run, rng, CTX).q); };

/* ---------- 前の版と同じ ---------- */
test('前の版と同じ: かけ算・分配の1問ずつの列。全部の段・複数の種', { skip }, () => {
  const old = before('core');
  for (const land of ['mul', 'dl']) for (let d = 1; d <= 12; d++) for (const seed of [1, 77, 2027]) {
    const list = core => { const rng = core.makeRng(seed); return Array.from({ length: 200 }, () => core.genQuestion(land, d, rng, CTX)); };
    assert.equal(JSON.stringify(list(CORE)), JSON.stringify(list(old)), `${land} 段${d} 種${seed}`);
  }
});
test('前の版と同じ: ふつう・ハード・裏（ハード）・裏（ふつう）と、森の鬼・森の裏（鬼）の、1回ぶんの問題とまとめ', { skip }, () => {
  const old = before('core');
  for (const [mode, lands] of [...['stage', 'ura', 'lap2', 'lapPlain'].map(m => [m, CORE.LANDS]), ['oni', ['pf']], ['lapOni', ['pf']]]) for (const land of lands) for (const stage of STAGES) for (const seed of [5, 91]) {
    const params = { mode, land, stage, level: 20 };
    assert.equal(JSON.stringify(play(CORE, params, seed)), JSON.stringify(play(old, params, seed)), JSON.stringify([params, seed]));
  }
});

/* ---------- 決まり ---------- */
test('決まり: 問題の数・いのち・段は表のとおり。段は12まで。裏（鬼）は、ヒントが出ない事だけがちがう', () => {
  for (const land of NAMES) for (const stage of STAGES) for (const level of [1, 45]) {
    const at = `${land} ${stage}面`, oni = rule('oni', land, stage, level), { binds, ...lap } = rule('lapOni', land, stage, level), ds = [...new Set(LANDS[land].oni[stage - 1].map(d => Math.min(d, 12)))];
    assert.deepEqual(oni, { total: QUESTIONS[stage - 1], needFirst: null, maxShown: 0, ds, boss: stage === 8, shields: null, lives: LIVES[stage - 1] }, at);
    assert.deepEqual([lap, binds], [oni, { nohint: true }], at);
  }
});
test('決まり: おまけは12までの段で決まる。★・いのちの数え方・図鑑に渡す物', () => {
  for (const land of NAMES) for (const stage of STAGES) {
    const { sum } = play(CORE, { mode: 'oni', land, stage }, 3), lap = play(CORE, { mode: 'lapOni', land, stage }, 3).sum, forest = play(CORE, { mode: 'oni', land: 'pf', stage }, 3).sum, at = `${land} ${stage}面`;
    assert.deepEqual([sum.cleared, sum.stars, sum.livesLeft, lap.stars, lap.xp.bonus], [true, 3, LIVES[stage - 1], 3, sum.xp.bonus], at);
    if (rule('oni', land, stage).ds.includes(12)) assert.equal(sum.xp.bonus, stage === 8 ? 560 : 280, at); else assert.ok(sum.xp.bonus > 0 && sum.xp.bonus < forest.xp.bonus, at);
    assert.deepEqual([sum.items.missed, lap.items], [[], { primes: {}, kiraPrimes: [], cards: [], missed: [] }], at);
  }
});
test('いのち: おてつきで減り、尽きたら その場で終わる。まちがえた問題はリベンジに残らない', () => {
  for (const land of NAMES) for (const mode of ['oni', 'lapOni']) for (const stage of STAGES) {
    const lives = LIVES[stage - 1], run = CORE.runNextQuestion(CORE.startRun({ mode, land, stage }), CORE.makeRng(stage), CTX), slip = n => ({ ...run, play: { ...run.play, mistakes: n } });
    for (let n = 0; n <= lives; n++) assert.equal(CORE.missesLeft(slip(n)), lives - n);
    const sum = CORE.runSummary(CORE.runAnswer(slip(lives), { solvedBy: 'first' }));
    assert.deepEqual([sum.done, sum.cleared, sum.xp.total, sum.toGo.questions, sum.items.missed], [true, false, 0, QUESTIONS[stage - 1], []], `${mode} ${land} ${stage}面`);
    if (lives > 1) assert.equal(CORE.runSummary(CORE.runAnswer(slip(1), { solvedBy: 'retry' })).livesLeft, lives - 1);
  }
});

/* ---------- 出る問題 ---------- */
test('出題: どの面も、表の段の問題だけが、どの段も出る。裏（鬼）は裏の段。数の範囲・答え・印も決まりどおり', () => {
  for (const land of NAMES) for (const [mode, rows] of [['oni', LANDS[land].oni], ['lapOni', LANDS[land].lap]]) for (const stage of STAGES) {
    const { form, answer, level, check, most } = LANDS[land], seen = new Set(), at = `${mode} ${land} ${stage}面`;
    for (const q of draw(mode, land, stage, 600)) {
      const lv = level(q), why = `${at} ${q.prompt}`;
      seen.add(lv);
      assert.ok(form.test(q.prompt) && check(q, lv), why);
      assert.deepEqual([q.land, q.d, q.answer, q.nohint === true, 'blind' in q || 'once' in q], [land, Math.min(lv, 12), answer(numbers(q), q), mode === 'lapOni', false], why);
      assert.ok(Number.isInteger(q.answer) && q.answer > 0 && q.answer <= most && q.explain.length > 1 && q.hint, why);
      assert.ok(CORE.checkNumber(q, String(q.answer)).ok && !CORE.checkNumber(q, String(q.answer + 1)).ok, why);
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), rows[stage - 1], at);
  }
});
test('出題: 同じ回に同じ問題は出ない。いちばん上の段の上の問題も、残す形にして元に戻せる', () => {
  for (const land of NAMES) for (const stage of STAGES) for (const mode of ['oni', 'lapOni']) for (let seed = 1; seed <= 20; seed++) {
    const { list } = play(CORE, { mode, land, stage }, seed);
    assert.equal(new Set(list.map(CORE.questionKey)).size, list.length, `${mode} ${land} ${stage}面 種${seed}`);
    for (const q of list) { const back = CORE.questionFromRef(JSON.parse(JSON.stringify(CORE.questionRef(q))), CORE.makeRng(1), CTX); assert.deepEqual([back.prompt, back.answer, back.d, back.explain], [q.prompt, q.answer, q.d, q.explain]); }
  }
});

/* ---------- 開く面・知らせ・記録 ---------- */
const D = { tz: 540 }, T0 = Date.parse('2027-01-01T03:00:00Z');
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'o' + (++ids), stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const upTo = (mode, land, top) => Array.from({ length: top }, (_, i) => end({ mode, land, stage: i + 1 }));
const apply = (s, ev) => { const r = STATE.applyEvent(s, ev, T0, D); assert.ok(r.applied, JSON.stringify(ev)); return r; };
const runAll = (s, events) => events.reduce((x, ev) => apply(x, ev).state, s), fresh = () => STATE.newState(T0, 'x', D);
const told = r => r.rewards.filter(x => x.type === 'unlock').map(({ what, land, stage }) => [what, land, ...(stage ? [stage] : [])].join(' '));
test('開く面: その国のハードの2面で鬼が開き、知らせに国が付く。ほかの国は開かない。裏（鬼）は、ハードのボスと、鬼の同じ面まで', () => {
  for (const land of NAMES) {
    const near = runAll(fresh(), [...upTo('stage', land, 8), ...upTo('ura', land, 1)]), second = apply(near, end({ mode: 'ura', land, stage: 2 })), open = (s, mode, l = land) => STATE.tierOpen(s, mode, l);
    assert.deepEqual([open(near, 'oni'), open(second.state, 'oni'), open(second.state, 'oni', 'pf')], [0, 1, 0]);
    assert.deepEqual(told(second), [`uraStage ${land} 3`, `oni ${land}`]);
    const first = apply(second.state, end({ mode: 'oni', land }));
    assert.deepEqual([told(first), open(first.state, 'oni'), open(first.state, 'lapOni'), STATE.openNeed(first.state, 'lapOni', land)], [[`oniStage ${land} 2`], 2, 0, { mode: 'ura', stage: 8 }]);
    const boss = runAll(first.state, [3, 4, 5, 6, 7, 8].map(stage => end({ mode: 'ura', land, stage })));
    assert.deepEqual([open(boss, 'lapOni'), STATE.openNeed(boss, 'lapOni', land, 2)], [1, { mode: 'oni', stage: 2 }]);
    assert.equal(open(apply(boss, end({ mode: 'oni', land, stage: 2 })).state, 'lapOni'), 2);
  }
});
test('記録: 終わりは鬼・裏（鬼）の所だけに残り、ちから・苦手・リベンジ・図鑑は動かない。読み直しても直す所は無い', () => {
  for (const land of NAMES) for (const mode of ['oni', 'lapOni']) {
    const s = runAll(fresh(), [...upTo('stage', land, 8), ...upTo('ura', land, 8), ...upTo('oni', land, 3), end({ mode: 'lapOni', land })]), { q } = CORE.runNextQuestion(CORE.startRun({ mode, land, stage: 2 }), CORE.makeRng(1), CTX);
    const next = runAll(s, [{ type: 'answer', eid: 'a' + (++ids), mode, land, d: q.d, solvedBy: 'shown', q: CORE.questionRef(q) }, end({ mode, land, stage: 2, stars: 3 })]), slot = STATE.slotOf(mode, land);
    assert.deepEqual(Object.keys(next.tiers).filter(k => JSON.stringify(next.tiers[k]) !== JSON.stringify(s.tiers[k])), [slot], `${mode} ${land}`);
    assert.equal(STATE.tierStage(next, mode, land, 2).stars, 3);
    for (const k of ['stats', 'rating', 'review', 'primes', 'marks', 'cards', 'lands']) assert.deepEqual(next[k], s[k], `${mode} ${land} ${k}`);
    const read = STATE.validateState(JSON.parse(JSON.stringify(next)), D);
    assert.deepEqual([read.fixed, JSON.stringify(read.state)], [[], JSON.stringify(next)]);
  }
});

/* ---------- 難しさの線 ---------- */
// 率の表は `hard-rates.mjs oniLands` が多い回数で出す。ここは線の固定だけなので、回数を少なくする
test('難しさ: 完ぺきの遊び手は必ずクリアでき、でたらめに打つ手では ほとんどクリアできない', async () => {
  const { calcRate, slipHand, wildHands, mashLine } = await import('./hard-rates.mjs');
  for (const land of NAMES) for (const stage of STAGES) for (const mode of ['oni', 'lapOni']) {
    assert.equal(calcRate(mode, land, stage, slipHand(0), 50), 1, `${mode} ${land} ${stage}面`);
    for (const [label, hand] of wildHands(land)) { const v = calcRate(mode, land, stage, hand, 500); assert.ok(v < mashLine(stage), `${mode} ${land} ${stage}面 ${label} ${v}`); }
  }
});
