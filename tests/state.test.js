'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../adventure-state.js');

/* ---------- 小さな偽物（規則の試験用。実物との通しはこのファイルの最後） ---------- */
// レベルは 100 ごとに1つ
const fakeCore = {
  levelFromXp: xp => { const level = Math.min(99, Math.floor(xp / 100) + 1); return { level, into: xp % 100, need: 100 }; },
  titleFor: l => (l >= 5 ? { no: 2, name: 'に', level: 5 } : { no: 1, name: 'いち', level: 1 }),
  companionFormFor: l => (l >= 5 ? 2 : 1),
  unlocksAt: l => ({ 2: ['speed'], 3: ['trial'], 5: ['tower'] }[l] || []),
  updateRating: (r, first, d) => { fakeCore.calls.push([r, first, d]); return first ? r + 0.5 : Math.max(1, r - 0.5); },
  isPrime: n => { if (n < 2) return false; for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; },
  towerStartFloor: r => Math.round(r * 10),   // 20節。平均のちからが渡ることを見る
  // 21節: 実物と違う数を混ぜ、state が自分の数を持っていないことを見る（ちからは、レベル7で 1.5倍・4階）
  RULES: { STAGES: 8, D_MAX: 12, BOSS_STAGE: 8, REVIEW_QUESTIONS: 2, REVIEW_XP_RUNS_PER_DAY: 2 },
  perks: l => ({ comboMul: 1, bossShields: 3, towerSkip: l >= 7 ? 4 : 2, clearMul: 1, xpMul: l >= 7 ? 1.5 : 1 }),
  withPerk: (xp, mul) => Math.floor(xp * mul),
  questionKey: q => q.land + ':' + (q.land === 'pf' ? q.n : q.land === 'kj' ? q.t : q.prompt),
  questionRef: q => (q.land === 'pf' ? { land: 'pf', d: q.d, n: q.n } : q.land === 'kj' ? { land: 'kj', d: q.d, t: q.t, form: q.form } : q),
  calls: []
};
const fakeSpeed = { speedXp: a => { fakeSpeed.last = a; return a.replayHalf ? 10 : 20 + (a.firstWin ? 50 : 0); } };
const D = { core: fakeCore, speed: fakeSpeed, tz: 540 };
const at = (day, h = 12) => Date.parse(day + 'T00:00:00Z') + (h - 9) * 3600000;   // 日本時間の h 時
const T0 = '2026-12-25';
const fresh = (over = {}) => ({ ...S.newState(at(T0), 'save-1', D), ...over });
let seq = 0;
const eid = () => 'e' + (++seq);
const answer = o => ({ type: 'answer', eid: eid(), mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', combo: 1, q: { land: 'pf', d: 1, n: 12 }, primes: [], ...o });
const xpOf = total => ({ first: total, retry: 0, bonus: 0, total });
const runEnd = o => ({ type: 'runEnd', eid: eid(), mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, xp: xpOf(0), comboMax: 0, ms: 1000, ...o });
// 21節: 経験値だけを増やす出来事（塔の1階をクリア）
const gain = (total, o) => runEnd({ mode: 'tower', land: undefined, stage: undefined, floor: 1, xp: xpOf(total), ...o });
const vs = o => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, shards: 10, won: true, stars: 1, ms: 1000, ...o });
const apply = (s, ev, day = T0) => S.applyEvent(s, ev, typeof day === 'number' ? day : at(day), D);
const run = (s, evs, day = T0) => evs.reduce((x, ev) => { const r = apply(x, ev, day); assert.ok(r.applied, ev.type); return r.state; }, s);
const types = r => r.rewards.map(x => x.type);
const find = (r, type) => r.rewards.filter(x => x.type === type);
// クエストの報酬が混ざらないよう、今日のクエストを済みにした記録
function quiet(s, day = T0) {
  const r = run(s, [{ type: 'settings', eid: eid(), patch: { sound: 'low' } }], day);
  const q = r.days[day].quests;
  q.done = q.ids.slice(); q.all = true;
  return r;
}
const withQuests = (ids, over) => {
  const s = quiet(fresh(over));
  s.days[T0].quests = { ids, prog: {}, done: [], all: false };
  return s;
};
const freeze = o => { if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };

/* ---------- 日付 ---------- */
test('dayKey は土地の日付。時差を差し替えられる', () => {
  const t = Date.parse('2026-12-31T15:30:00Z');
  assert.equal(S.dayKey(t, 540), '2027-01-01');
  assert.equal(S.dayKey(t, 0), '2026-12-31');
  assert.equal(S.dayKey(t, -600), '2026-12-31');
  assert.equal(S.dayKey(new Date(2026, 11, 25, 0, 5).getTime()), '2026-12-25');
  assert.equal(S.dayKey(new Date(2026, 11, 25, 23, 55).getTime()), '2026-12-25');
  assert.equal(S.addDays('2028-02-28', 2), '2028-03-01');
  assert.equal(S.dayDiff('2027-01-01', '2026-12-25'), 7);
});

/* ---------- 共通の決まり ---------- */
test('newState は約束の形で、validateState が何も直さない', () => {
  const s = S.newState(5, 'abc');
  assert.deepEqual(Object.keys(s), ['v', 'saveId', 'createdAt', 'name', 'onboarded', 'xp', 'lands', 'last', 'tower', 'rating', 'primes', 'cards',
    'marks', 'review', 'days', 'streak', 'speed', 'stats', 'settings', 'applied']);
  assert.deepEqual(s.lands.kj.stages[8], { stars: 0, clears: 0, chest: 'none' });
  assert.equal(s.streak.tickets, 1);
  const r = S.validateState(s, D);
  assert.deepEqual([r.ok, r.fatal, r.newer, r.fixed], [true, false, false, []]);
  assert.deepEqual(r.state, s);
});

test('渡した state を書き換えない。同じ eid は1度だけ', () => {
  const s = freeze(fresh());
  const ev = answer({ solvedBy: 'retry', primes: [2, 2, 3], marks: { horn: true } });
  const once = apply(s, ev);
  assert.equal(once.applied, true);
  const twice = apply(freeze(once.state), ev);
  assert.equal(twice.applied, false);
  assert.deepEqual(twice.rewards, []);
  assert.equal(twice.state, once.state);
});

test('applied は直近300', () => {
  let s = fresh();
  for (let i = 0; i < 305; i++) s = apply(s, { type: 'settings', eid: 'x' + i, patch: { sound: 'low' } }).state;
  assert.equal(s.applied.length, 300);
  assert.equal(s.applied[0], 'x5');
});

test('知らない type・形の合わない出来事は何も変えない', () => {
  const s = freeze(fresh());
  const bad = [
    null, undefined, 'x', [], {}, { type: 'answer' }, { type: 'toString', eid: 'a' }, { type: '__proto__', eid: 'a' }, { type: 'nazo', eid: 'a' },
    answer({ eid: '' }), answer({ eid: 7 }), answer({ mode: 'x' }), answer({ land: 'constructor' }), answer({ d: 0 }), answer({ d: 13 }), answer({ d: 1.5 }),
    answer({ solvedBy: 'x' }), answer({ solvedBy: 'retry', q: null }), answer({ solvedBy: 'retry', q: { land: 'pf', d: 1, n: 'a' } }), answer({ mode: 'review', q: undefined }),
    answer({ land: 'mul', solvedBy: 'shown', q: { prompt: 'x' } }), answer({ land: 'kj', solvedBy: 'shown', q: { land: 'kj', d: 1, t: 'あ' } }), answer({ solvedBy: 'shown', q: { land: 'mul', d: 1, n: 12 } }), answer({ solvedBy: 'shown', q: { land: 'pf', n: 12 } }),
    runEnd({ mode: 'chest' }), runEnd({ stage: 9 }), runEnd({ land: 'x' }), runEnd({ mode: 'trial', stage: undefined }), runEnd({ mode: 'tower', floor: 0 }),
    vs({ rival: 8 }), vs({ rival: '0' }), vs({ shards: -1 }), vs({ shards: NaN }), vs({ mode: 'solo' }), vs({ mode: 'solo', level: 9 }), vs({ mode: 'x' }),
    { type: 'chest', eid: 'c', land: 'pf', stage: 1, solved: true },
    { type: 'settings', eid: 's', patch: { sound: 'loud', nazo: 1 } }, { type: 'settings', eid: 's' }, { type: 'profile', eid: 'p' }
  ];
  for (const ev of bad) {
    const r = apply(s, ev);
    assert.equal(r.applied, false, JSON.stringify(ev));
    assert.equal(r.state, s);
    assert.deepEqual(r.rewards, []);
  }
});

test('外から来た経験値は、整数・0以上・2000まで（21節: runEnd の xp.total だけを読む）', () => {
  for (const [total, want] of [[12.9, 12], [-5, 0], [NaN, 0], ['10', 0], [undefined, 0], [1e9, 2000], [Infinity, 2000]]) {
    const r = apply(quiet(fresh()), gain(total));
    assert.equal(r.state.xp, want, String(total));
    assert.equal(find(r, 'xp').length, want ? 1 : 0);
  }
  for (const xp of [undefined, null, 50, '50', [50], { first: 50 }]) assert.equal(apply(quiet(fresh()), runEnd({ xp })).state.xp, 0, JSON.stringify(xp));
});

test('21節: 経験値が入るのは、クリアした回の終わりだけ。答え・届かなかった回は、数を渡しても0', () => {
  const s = quiet(fresh());
  for (const solvedBy of ['first', 'retry', 'shown']) for (const xp of [10, xpOf(10)]) {
    const r = apply(s, answer({ solvedBy, xp }));
    assert.deepEqual([r.applied, r.state.xp, find(r, 'xp')], [true, 0, []]);
  }
  for (const [mode, o] of [['stage', {}], ['trial', { stage: 2 }], ['tower', { floor: 1 }], ['review', { firstCount: 2 }]]) {
    assert.equal(apply(s, runEnd({ mode, ...o, xp: xpOf(70) })).state.xp, 70, mode);
    for (const cleared of [false, undefined, 1, 'true']) assert.equal(apply(s, runEnd({ mode, ...o, cleared, xp: xpOf(70) })).state.xp, 0, mode);
  }
  assert.equal(apply(s, runEnd({ bonusXp: 40 })).state.xp, 0, '前の形の項目は読まない');
  assert.deepEqual(find(apply(s, runEnd({ xp: { first: 30, retry: 5, bonus: 40, total: 75 } })), 'xp'), [{ type: 'xp', n: 75 }]);
});

test('21節: リベンジで経験値が入るのは、1日に core の決めた回数まで。次の日は戻る', () => {
  const back = o => runEnd({ mode: 'review', land: undefined, stage: undefined, xp: xpOf(60), firstCount: 2, ...o });
  const left = (s, day = T0) => S.summary(s, at(day), D).reviewXpLeft;
  let s = quiet(fresh());
  assert.equal(left(s), 2);
  s = run(s, [back({ cleared: false }), back({ xp: xpOf(0) }), back({ firstCount: 1 }), back({ firstCount: undefined })]);   // 21節: 問題の少ない回も入らない
  assert.deepEqual([s.xp, left(s)], [0, 2], '入らなかった回は数えない');
  s = run(s, [back(), back()]);
  assert.deepEqual([s.xp, left(s)], [120, 0]);
  s = run(s, [back()]);
  assert.deepEqual([s.xp, s.days[T0].plays], [120, 7], '遊んだ回数には入る');
  assert.deepEqual(S.validateState(s, D).fixed, []);
  s = quiet(s, '2026-12-26');
  assert.equal(left(s, '2026-12-26'), 2);
  assert.equal(run(s, [back()], '2026-12-26').xp, 180);
});

test('21節: 相棒のちから（xpMul）は、対戦とクエストの経験値にも1度だけ掛かる。回の分は core で済み', () => {
  const s = quiet(fresh({ xp: 600 }));   // 偽物の core のレベル7
  assert.equal(find(apply(s, vs({})), 'xp')[0].n, 105);   // (20＋50)×1.5
  assert.equal(find(apply(s, gain(40)), 'xp')[0].n, 40);
  const q = withQuests(['combo5', 'star3', 'stage2'], { xp: 600 });
  q.days[T0].quests.prog.stage2 = 1;
  const r = apply(q, runEnd({ stars: 3, comboMax: 5, xp: xpOf(10) }));
  assert.deepEqual([...find(r, 'quest'), ...find(r, 'questAll')].map(x => x.xp), [45, 45, 45, 75]);
  assert.equal(r.state.xp - 600, 10 + 45 * 3 + 75, '知らせの合計と、増えた分は同じ');
});

/* ---------- answer ---------- */
test('answer: その日の数・stats・ちから', () => {
  fakeCore.calls.length = 0;
  let s = quiet(fresh());
  s = run(s, [answer({ land: 'mul', d: 3 }), answer({ land: 'mul', d: 3, solvedBy: 'shown', q: mulQ('7×8＝□') }), answer({ land: 'mul', d: 5, mode: 'chest' })]);
  assert.deepEqual(s.stats.mul, { 3: { n: 2, first: 1 }, 5: { n: 1, first: 1 } });
  assert.deepEqual([s.days[T0].solved, s.days[T0].first, s.days[T0].xp, s.days[T0].plays], [3, 2, 0, 0]);
  assert.deepEqual(fakeCore.calls, [[1, true, 3], [1.5, false, 3]]);   // たからばこでは動かさない
  assert.equal(s.rating.mul, 1);
});
const mulQ = (prompt, d = 3) => ({ land: 'mul', d, prompt, answer: 56, explain: ['＝56'], hint: 'わけよう' });

test('answer: 素数の図鑑・キラ・解き方を見た時は数えない', () => {
  let r = apply(quiet(fresh()), answer({ primes: [2, 2, 3, 4, 1009, 'x'], kira: false }));
  assert.deepEqual(find(r, 'zukan'), [{ type: 'zukan', kind: 'prime', key: 2 }, { type: 'zukan', kind: 'prime', key: 3 }]);
  assert.deepEqual(r.state.primes, { 2: { first: T0, count: 2, kira: false }, 3: { first: T0, count: 1, kira: false } });
  r = apply(r.state, answer({ primes: [2, 5], kira: true, solvedBy: 'retry' }), '2026-12-26');
  assert.deepEqual(find(r, 'kira'), [{ type: 'kira', p: 2 }, { type: 'kira', p: 5 }]);
  assert.equal(r.state.primes[2].first, T0);
  r = apply(r.state, answer({ primes: [2], kira: true }), '2026-12-26');
  assert.deepEqual(find(r, 'kira'), []);
  const shown = apply(r.state, answer({ primes: [7], kira: true, solvedBy: 'shown', marks: { horn: true } }), '2026-12-26');
  assert.equal(shown.state.primes[7], undefined);
  assert.equal(shown.state.marks.horn, 0);
});

test('answer: 体の印は5で1度だけ知らせる', () => {
  let s = quiet(fresh()), told = 0;
  for (let i = 1; i <= 7; i++) {
    const r = apply(s, answer({ marks: { horn: true, tail: false, spot: i === 1 } }));
    if (find(r, 'secret').length) { told++; assert.equal(i, 5); assert.deepEqual(find(r, 'secret'), [{ type: 'secret', mark: 'horn' }]); }
    s = r.state;
  }
  assert.equal(told, 1);
  assert.deepEqual(s.marks, { horn: 7, tail: 0, spot: 1 });
});

test('answer: ことわざの札は別の日のいっぱつで銅・銀・金', () => {
  const kj = o => answer({ land: 'kj', q: { land: 'kj', d: 1, t: '石の上にも三年', form: 'm2t' }, card: '石の上にも三年', ...o });
  const rank = s => S.cardRank(s.cards['石の上にも三年']);
  let r = apply(quiet(fresh()), kj({ solvedBy: 'shown' }));
  assert.equal(rank(r.state), 0);
  r = apply(r.state, kj({ solvedBy: 'retry' }));
  assert.deepEqual(find(r, 'zukan'), [{ type: 'zukan', kind: 'card', key: '石の上にも三年' }]);
  assert.equal(rank(r.state), 1);
  let s = run(r.state, [kj(), kj(), kj()]);
  assert.deepEqual(s.cards['石の上にも三年'], { seen: 4, first: 1, lastDay: T0 });
  assert.equal(rank(s), 1);
  s = run(s, [kj()], '2026-12-26'); assert.equal(rank(s), 2);
  s = run(s, [kj()], '2026-12-27'); assert.equal(rank(s), 3);
  // 時計を進めて戻しても上がらず、次の日からまた数える
  s = run(quiet(fresh()), [kj()], '2027-12-25');
  s = run(s, [kj()], T0); assert.equal(s.cards['石の上にも三年'].first, 1);
  s = run(s, [kj()], '2026-12-26'); assert.equal(s.cards['石の上にも三年'].first, 2);
  assert.equal(apply(s, kj({ card: '__proto__' })).applied, true);
  assert.equal(S.cardRank(undefined), 0);
});

/* ---------- リベンジ ---------- */
test('リベンジ: 入る・同じ問題はまとまる・残す中身', () => {
  let s = run(quiet(fresh()), [
    answer({ solvedBy: 'retry', q: { land: 'pf', n: 60, d: 2, keys: [2, 3], hint: 'x' } }),
    answer({ solvedBy: 'shown', q: { land: 'pf', d: 4, n: 60 }, d: 4, mode: 'tower' }),
    answer({ land: 'kj', solvedBy: 'shown', q: { land: 'kj', d: 1, t: 'あ', form: 'm2t', choices: ['あ'] } }),
    answer({ land: 'kj', solvedBy: 'shown', q: { land: 'kj', d: 1, t: 'あ', form: 't2m' } }),
    answer({ land: 'mul', solvedBy: 'shown', q: mulQ('7×8＝□'), mode: 'chest' }),
    answer({ land: 'mul', solvedBy: 'shown', q: mulQ('7×8＝□', 5), mode: 'trial' })
  ]);
  assert.deepEqual(s.review.map(r => r.id), ['pf:60', 'kj:あ', 'mul:7×8＝□']);
  assert.deepEqual(s.review[0], { id: 'pf:60', land: 'pf', d: 4, q: { land: 'pf', d: 4, n: 60 }, due: '2026-12-26', step: 0 });
  assert.deepEqual(s.review[1].q, { land: 'kj', d: 1, t: 'あ', form: 't2m' });
  assert.deepEqual(s.review[2].q, mulQ('7×8＝□', 5));
  // いっぱつなら入らない・review 以外の正解では進まない
  s = run(s, [answer({ q: { land: 'pf', d: 4, n: 60 } })], '2026-12-26');
  assert.equal(s.review[0].step, 0);
});

test('リベンジ: 1日→3日→7日→卒業。まちがえたら最初へ', () => {
  const q = { land: 'pf', d: 2, n: 60 };
  const ok = () => answer({ mode: 'review', q, d: 2 });
  let s = run(quiet(fresh()), [answer({ solvedBy: 'retry', q, d: 2 })]);
  assert.equal(S.reviewDue(s, at(T0), D).length, 0);
  assert.equal(S.reviewDue(s, at('2026-12-26'), D)[0].id, 'pf:60');
  s = run(s, [ok()], '2026-12-26');
  assert.deepEqual([s.review[0].due, s.review[0].step], ['2026-12-29', 1]);
  s = run(s, [ok()], '2026-12-26');   // 同じ日にもう1度送られても2段進まない
  assert.equal(s.review[0].step, 1);
  s = run(s, [ok()], '2026-12-29');
  assert.deepEqual([s.review[0].due, s.review[0].step], ['2027-01-05', 2]);
  const back = run(s, [answer({ mode: 'review', q, d: 2, solvedBy: 'retry' })], '2027-01-05');
  assert.deepEqual([back.review[0].due, back.review[0].step], ['2027-01-06', 0]);
  const r = apply(s, ok(), '2027-01-05');
  assert.deepEqual(find(r, 'graduate'), [{ type: 'graduate', id: 'pf:60' }]);
  assert.deepEqual(r.state.review, []);
});

test('リベンジ: 上限60は古い物から外す。もう一度まちがえた物は新しい扱い', () => {
  let s = quiet(fresh());
  for (let n = 100; n < 160; n++) s = run(s, [answer({ solvedBy: 'shown', q: { land: 'pf', d: 3, n } })]);
  s = run(s, [answer({ solvedBy: 'shown', q: { land: 'pf', d: 3, n: 100 } }), answer({ solvedBy: 'shown', q: { land: 'pf', d: 3, n: 999 } })]);
  assert.equal(s.review.length, 60);
  assert.equal(s.review[0].id, 'pf:102');
  assert.deepEqual(s.review.slice(-2).map(r => r.id), ['pf:100', 'pf:999']);
});

test('リベンジ: 期限は今日＋7日まで（時計を進めて戻した時）', () => {
  let s = run(fresh(), [answer({ solvedBy: 'shown' })], '2028-01-01');
  assert.equal(s.review[0].due, '2028-01-02');
  // 21節: 直すのは遊びを終えた時だけ。設定を変えただけ・答えただけでは動かさない
  s = run(s, [answer({}), { type: 'settings', eid: eid(), patch: { sound: 'low' } }], T0);
  assert.equal(s.review[0].due, '2028-01-02');
  for (const end of [runEnd({ cleared: false }), vs({})]) assert.equal(run(s, [end], T0).review[0].due, '2027-01-01');
  // 時計が過去へずれている間に設定を変えても、期限は残る
  const kept = run(run(fresh(), [answer({ solvedBy: 'shown' })]), [{ type: 'settings', eid: eid(), patch: { sound: 'low' } }], '2001-01-01');
  assert.equal(kept.review[0].due, '2026-12-26');
});

/* ---------- runEnd ---------- */
test('runEnd: ★は最大値・開く・初めての★3だけ たからばこ', () => {
  let r = apply(quiet(fresh()), runEnd({ stars: 2, xp: xpOf(30) }));
  assert.deepEqual(r.rewards.filter(x => x.type !== 'streak'), [{ type: 'xp', n: 30 }, { type: 'stars', land: 'pf', stage: 1, stars: 2, best: 2 }, { type: 'unlock', what: 'stage', land: 'pf', stage: 2 }]);
  r = apply(r.state, runEnd({ stars: 1 }));
  assert.deepEqual(find(r, 'stars'), [{ type: 'stars', land: 'pf', stage: 1, stars: 1, best: 2 }]);
  assert.deepEqual(find(r, 'unlock'), []);
  r = apply(r.state, runEnd({ stars: 3 }));
  assert.deepEqual(find(r, 'chestReady'), [{ type: 'chestReady', land: 'pf', stage: 1 }]);
  r = apply(r.state, runEnd({ stars: 3 }));
  assert.deepEqual(find(r, 'chestReady'), []);
  assert.deepEqual(r.state.lands.pf.stages[1], { stars: 3, clears: 4, chest: 'ready' });
  // ★だけが壊れて 0 に戻った時も、開け終わった たからばこは戻らない
  const reset = structuredClone(r.state);
  Object.assign(reset.lands.pf.stages[1], { stars: 0, chest: 'done' });
  assert.equal(apply(reset, runEnd({ stars: 3 })).state.lands.pf.stages[1].chest, 'done');
  // クリアしていなければ★も開くも無いが、終えた回数には入る
  r = apply(r.state, runEnd({ stage: 2, cleared: false, stars: 3 }));
  assert.deepEqual(r.state.lands.pf.stages[2], { stars: 0, clears: 0, chest: 'none' });
  assert.equal(r.state.days[T0].plays, 5);
  // 8つ目の先は無い
  r = apply(r.state, runEnd({ stage: 8, land: 'kj' }));
  assert.equal(r.state.lands.kj.open, 8);
  assert.equal(r.state.last.land, 'kj');
});

test('runEnd: ちからだめしは受けた先を開けるだけ', () => {
  let r = apply(quiet(fresh()), runEnd({ mode: 'trial', stage: 4, land: 'dl', stars: 3 }));
  assert.equal(r.state.lands.dl.open, 4);
  assert.equal(r.state.lands.dl.stages[4].clears, 0);
  assert.deepEqual(r.rewards.filter(x => x.type !== 'streak'), [{ type: 'unlock', what: 'stage', land: 'dl', stage: 4 }]);
  r = apply(r.state, runEnd({ mode: 'trial', stage: 6, land: 'dl', cleared: false }));
  assert.equal(r.state.lands.dl.open, 4);
  assert.equal(r.state.days[T0].plays, 2);
  assert.equal(r.state.streak.count, 1);
});

test('runEnd: 塔は最大値。2つのタブで同じ階を終えても1階だけ', () => {
  let r = apply(quiet(fresh()), runEnd({ mode: 'tower', floor: 1, land: undefined, stage: undefined }));
  assert.deepEqual(find(r, 'towerUp'), [{ type: 'towerUp', floor: 2, best: 1 }]);
  r = apply(r.state, runEnd({ mode: 'tower', floor: 1 }));
  assert.deepEqual(r.state.tower, { floor: 2, best: 1 });
  assert.deepEqual(find(r, 'towerUp'), []);
  r = apply(r.state, runEnd({ mode: 'tower', floor: 2, cleared: false }));
  assert.deepEqual(r.state.tower, { floor: 2, best: 1 });
});

test('runEnd: 時間は1回30分まで', () => {
  const s = run(quiet(fresh()), [runEnd({ ms: 9e9 }), runEnd({ ms: -5 }), runEnd({ ms: 60000 })]);
  assert.equal(s.days[T0].ms, 31 * 60000);
});

test('chest: ready の時だけ1度・解けた時だけ、渡された経験値（21節）', () => {
  const s = run(quiet(fresh()), [runEnd({ stars: 3 }), runEnd({ stars: 3, stage: 2 })]);
  const open = o => ({ type: 'chest', eid: eid(), land: 'pf', stage: 1, solved: true, xp: xpOf(70), ...o });
  const r = apply(s, open());
  assert.deepEqual(r.rewards, [{ type: 'xp', n: 70 }]);
  assert.equal(r.state.lands.pf.stages[1].chest, 'done');
  assert.equal(apply(r.state, open()).applied, false);
  const miss = apply(r.state, open({ stage: 2, solved: false }));
  assert.equal(miss.state.xp, r.state.xp);
  assert.equal(miss.state.lands.pf.stages[2].chest, 'done');
});

/* ---------- 対戦 ---------- */
test('speedEnd: 初勝利・再戦・次の相手・自己ベスト', () => {
  const rivals = x => find(x, 'unlock').filter(u => u.what === 'rival');   // レベルで開く物は別の試験で見る
  let r = apply(quiet(fresh()), vs({ won: false, stars: 0 }));
  assert.equal(fakeSpeed.last.firstWin, false);
  assert.deepEqual(rivals(r), []);
  r = apply(r.state, vs({ stars: 3 }));
  assert.deepEqual(fakeSpeed.last, { mode: 'vs', shards: 10, rival: 0, won: true, firstWin: true, replayHalf: false });
  assert.deepEqual(rivals(r), [{ type: 'unlock', what: 'rival', rival: 1 }]);
  r = apply(r.state, vs({ stars: 1 }));
  assert.equal(fakeSpeed.last.replayHalf, true);
  assert.equal(fakeSpeed.last.firstWin, false);
  assert.deepEqual(rivals(r), []);
  assert.deepEqual(r.state.speed.rivals[0], { wins: 2, losses: 1, stars: 3 });
  assert.deepEqual(rivals(apply(r.state, vs({ rival: 7 }))), []);
  const solo = n => ({ type: 'speedEnd', eid: eid(), mode: 'solo', level: 3, shards: n, ms: 60000 });
  const before = r.state.days[T0].plays;
  const s = run(r.state, [solo(12), solo(9)]);
  assert.equal(s.speed.soloBest[3], 12);
  assert.equal(s.days[T0].plays, before + 2);
});

/* ---------- 設定・名前 ---------- */
test('settings と profile（20節: 名前は12文字まで・ふりがな）', () => {
  let s = run(fresh(), [{ type: 'settings', eid: eid(), patch: { sound: 'off', dailyLimit: 3, cpu: 'nazo', __proto__: { sky: 'day' } } }]);
  assert.deepEqual([s.settings.sound, s.settings.dailyLimit, s.settings.cpu, s.settings.sky], ['off', 3, 'normal', 'auto']);
  s = run(s, [{ type: 'profile', eid: eid(), name: '  ' + '🐣'.repeat(30) }, { type: 'profile', eid: eid(), onboarded: true }]);
  assert.equal(Array.from(s.name).length, 12);
  assert.equal(S.NAME_MAX, 12);
  assert.equal(s.onboarded, true);
  assert.deepEqual(S.validateState(s, D).fixed, []);
  assert.equal(s.settings.furigana, true);
  s = run(s, [{ type: 'settings', eid: eid(), patch: { furigana: false } }]);
  assert.equal(s.settings.furigana, false);
  for (const furigana of ['false', 0, null]) assert.equal(apply(s, { type: 'settings', eid: eid(), patch: { furigana } }).applied, false);
  // 前の上限（20文字）で付けた名前は、切らずに読める。21文字は形が合わない
  assert.equal(S.validateState({ ...s, name: 'あ'.repeat(20) }, D).state.name, 'あ'.repeat(20));
  assert.deepEqual(S.validateState({ ...s, name: 'あ'.repeat(20) }, D).fixed, []);
  assert.deepEqual(S.validateState({ ...s, name: 'あ'.repeat(21) }, D).fixed, ['name']);
});

/* ---------- レベル ---------- */
test('レベルアップ・称号・進化・開く物は境目で1度だけ', () => {   // 21節: 経験値は回の終わりで入る
  const rest = r => r.rewards.filter(x => !['streak', 'towerUp'].includes(x.type));
  let r = apply(quiet(fresh({ xp: 98 })), gain(1));
  assert.deepEqual(rest(r), [{ type: 'xp', n: 1 }]);
  r = apply(r.state, gain(1));
  assert.deepEqual(rest(r), [{ type: 'xp', n: 1 }, { type: 'levelup', from: 1, to: 2 }, { type: 'unlock', what: 'speed' }]);
  r = apply(r.state, gain(1));
  assert.deepEqual(rest(r), [{ type: 'xp', n: 1 }]);
  // 何段も飛んだ時も levelup は1つ、開く物は全部
  r = apply(r.state, gain(400));
  assert.deepEqual(rest(r).slice(1), [{ type: 'levelup', from: 2, to: 6 }, { type: 'title', no: 2 }, { type: 'evolve', from: 1, to: 2 },
    { type: 'unlock', what: 'trial' }, { type: 'unlock', what: 'tower' }]);
});

/* ---------- クエスト ---------- */
test('クエストの報酬は1度だけ・3つで50・その経験値でもレベルが上がる', () => {
  let s = withQuests(['stage2', 'combo5', 'star3']);
  let r = apply(s, runEnd({ stars: 3, comboMax: 6 }));
  assert.deepEqual(find(r, 'quest'), [{ type: 'quest', id: 'star3', xp: 30 }, { type: 'quest', id: 'combo5', xp: 30 }]);
  assert.equal(r.state.days[T0].quests.prog.combo5, 5);
  r = apply(r.state, runEnd({ stars: 3, comboMax: 6 }));
  assert.deepEqual(find(r, 'quest'), [{ type: 'quest', id: 'stage2', xp: 30 }]);
  assert.deepEqual(find(r, 'questAll'), [{ type: 'questAll', xp: 50 }]);
  assert.equal(r.state.xp, 140);
  assert.equal(r.state.days[T0].xp, 140);
  assert.equal(types(r).indexOf('levelup'), types(r).indexOf('questAll') + 1);
  r = apply(r.state, runEnd({ stars: 3, stage: 2, comboMax: 9 }));
  assert.deepEqual([...find(r, 'quest'), ...find(r, 'questAll')], []);
});

test('クエストの進み: いっぱつ・コンボ・リベンジ・ちがう国・対戦・塔', () => {
  const p = s => s.days[T0].quests.prog;
  // 21節: 答えでは進まない。クリアした回の終わりで、その回の分だけ進む
  let s = withQuests(['first10', 'combo5', 'review3']);
  const back = o => runEnd({ mode: 'review', land: undefined, stage: undefined, xp: xpOf(9), firstCount: 2, comboMax: 2, ...o });
  s = run(s, [answer({ combo: 9 }), answer({ mode: 'review', combo: 9 }), runEnd({ cleared: false, firstCount: 4, comboMax: 4 }), back({ cleared: false }), back({ xp: xpOf(0) })]);
  assert.deepEqual([p(s), s.xp], [{}, 0]);
  s = run(s, [runEnd({ firstCount: 3, comboMax: 3 })]);
  assert.deepEqual(p(s), { first10: 3, combo5: 3 });
  s = run(s, [runEnd({ mode: 'tower', floor: 1, firstCount: 4, comboMax: 2 }), back({})]);
  assert.deepEqual(p(s), { first10: 9, combo5: 3, review3: 1 });
  assert.deepEqual(run(s, [back({})]).days[T0].quests.done, ['review3', 'first10']);
  // 1日の回数を使い切った後のリベンジは、経験値が入らないので数えない
  const spent = structuredClone(s);
  spent.days[T0].reviewXp = 2;
  assert.deepEqual(p(run(spent, [back({})])), p(s));
  // たからばこは、いっぱつの時だけ1つ
  s.lands.pf.stages[1].chest = 'ready';
  const chest = solved => ({ type: 'chest', eid: eid(), land: 'pf', stage: 1, solved, xp: xpOf(0) });
  assert.deepEqual([p(run(s, [chest(false)])).first10, run(s, [chest(true)]).days[T0].quests.done], [9, ['review3', 'first10']]);
  s = withQuests(['lands2', 'speed1', 'tower1']);
  s = run(s, [runEnd({}), runEnd({})]);
  assert.deepEqual(p(s), { lands2: 1 });
  s = run(s, [vs({ won: false })]);
  assert.equal(p(s).speed1, undefined);
  s = run(s, [runEnd({ mode: 'tower', floor: 1, cleared: false }), runEnd({ land: 'kj' }), vs({}), runEnd({ mode: 'tower', floor: 1 })]);
  assert.deepEqual(s.days[T0].quests.done, ['lands2', 'speed1', 'tower1']);
});

// 状態の組み合わせ × 60日
function questIds(over, day) {
  return S.summary(over, at(day), D).quests.map(q => q.id);
}
test('クエスト: 同じ日は同じ3つ・日で変わる・ホームと記録で同じ', () => {
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const day = S.addDays(T0, i), s = fresh({ xp: 1000 });
    const ids = questIds(s, day);
    assert.equal(new Set(ids).size, 3);
    seen.add(ids.join());
    // 最初の出来事が設定の変更でも、朝に見えていた3つのまま
    const after = apply(s, { type: 'settings', eid: 'x', patch: { dailyLimit: 3 } }, day).state;
    assert.deepEqual(after.days[day].quests.ids, ids);
    assert.deepEqual(questIds(run(after, [runEnd({ stars: 3 })], day), day), ids);
  }
  assert.ok(seen.size > 10);
});

test('クエスト: 達成できない物を出さない・いつも3つある', () => {
  const allStars = () => { const s = fresh(); for (const l of Object.values(s.lands)) { l.open = 8; for (const st of Object.values(l.stages)) { st.stars = 3; st.clears = 1; } } return s.lands; };
  const dueItems = n => Array.from({ length: n }, (_, i) => ({ id: 'pf:' + (10 + i), land: 'pf', d: 1, q: { land: 'pf', d: 1, n: 10 + i }, due: T0, step: 0 }));
  const cost = { stage2: ['stage', 2], first10: ['stage', 3], combo5: ['stage', 1], lands2: ['stage', 2], star3: ['stage', 1], review3: ['review', 1], speed1: ['vs', 1], tower1: ['tower', 1] };
  const everSeen = new Set();
  for (const xp of [0, 100, 200, 400, 5000]) for (const stars of [false, true]) for (const due of [0, 2, 3]) for (const dailyLimit of [0, 3, 5, 10]) {
    const s = fresh({ xp, review: dueItems(due) });
    if (stars) s.lands = allStars();
    s.settings.dailyLimit = dailyLimit;
    for (let i = 0; i < 40; i++) {
      const ids = questIds(s, S.addDays(T0, i));
      const note = JSON.stringify({ xp, stars, due, dailyLimit, i, ids });
      assert.equal(ids.length, 3, note);
      if (xp < 100) assert.ok(!ids.includes('speed1'), note);
      if (xp < 400) assert.ok(!ids.includes('tower1'), note);
      if (due < 3) assert.ok(!ids.includes('review3'), note);
      if (stars) assert.ok(!ids.includes('star3'), note);
      if (dailyLimit) {
        const most = {};
        for (const id of ids) most[cost[id][0]] = Math.max(most[cost[id][0]] || 0, cost[id][1]);
        assert.ok(Object.values(most).reduce((a, b) => a + b, 0) <= dailyLimit, note);
      }
      ids.forEach(id => everSeen.add(id));
    }
  }
  assert.equal(everSeen.size, S.QUESTS.length);
});

/* ---------- 連続日数 ---------- */
const days = (n, from = T0) => Array.from({ length: n }, (_, i) => S.addDays(from, i));
const playDays = (s, list) => list.reduce((x, d) => run(x, [runEnd({})], d), s);

test('連続日数: 続く・同じ日は1度・7日で券・最大2枚・節目', () => {
  let s = fresh(), miles = [], gained = [];
  for (const d of days(101)) {
    const r = apply(s, runEnd({}), d);
    const [st] = find(r, 'streak');
    if (st.milestone) miles.push(st.milestone);
    if (st.ticketGained) gained.push(st.count);
    const again = apply(r.state, vs({}), d);
    assert.deepEqual(find(again, 'streak'), []);
    s = again.state;
  }
  assert.equal(s.streak.count, 101);
  assert.deepEqual(miles, [3, 7, 14, 30, 50, 100]);
  assert.deepEqual(gained, [7]);
  assert.equal(s.streak.tickets, 2);
});

test('連続日数: 休みは券で続く。足りなければ数え直し（券は減らさない）', () => {
  let s = playDays(fresh(), days(3));
  let r = apply(s, runEnd({}), S.addDays(T0, 4));   // 1日休み・券1枚
  assert.deepEqual(find(r, 'streak')[0], { type: 'streak', count: 4, milestone: 0, ticketUsed: 1, ticketGained: false, restart: false });
  assert.equal(r.state.streak.tickets, 0);
  const look = d => S.summary(r.state, at(S.addDays(T0, d)), D).streak;
  assert.deepEqual(look(5), { count: 4, best: 4, tickets: 0, today: false, broken: false });
  assert.deepEqual(look(6), { count: 0, best: 4, tickets: 0, today: false, broken: true });
  r = apply(r.state, runEnd({}), S.addDays(T0, 6));  // 券が無い
  assert.deepEqual([r.state.streak.count, r.state.streak.best, find(r, 'streak')[0].restart], [1, 4, true]);
  s = playDays(fresh(), days(7));
  assert.equal(s.streak.tickets, 2);
  assert.equal(run(s, [runEnd({})], S.addDays(T0, 9)).streak.tickets, 0);   // 2日休み・2枚
  assert.deepEqual(run(s, [runEnd({})], S.addDays(T0, 10)).streak, { count: 1, last: S.addDays(T0, 10), tickets: 2, best: 7 });
  assert.equal(find(apply(fresh(), runEnd({})), 'streak')[0].restart, false);
});

test('連続日数: 何か1つ終えたら1日。とちゅうでやめた日と、たからばこだけの日は数えない', () => {
  const solo = () => ({ type: 'speedEnd', eid: eid(), mode: 'solo', level: 1, shards: 3 });
  const ends = [runEnd({}), runEnd({ cleared: false }), runEnd({ mode: 'tower', floor: 1, cleared: false }), runEnd({ mode: 'review' }),
    runEnd({ mode: 'trial', stage: 2, cleared: false }), vs({ won: false }), solo()];
  for (const ev of ends) {
    const r = apply(fresh(), ev);
    assert.equal(r.state.streak.count, 1, JSON.stringify(ev));
    assert.equal(r.state.days[T0].plays, 1);
    assert.equal(find(r, 'streak').length, 1);
    assert.deepEqual(find(apply(r.state, solo()), 'streak'), []);   // 同じ日の2つ目は数えない
  }
  // 復習だけの日をはさんでも続き、お休み券を使わない
  let s = run(fresh(), [runEnd({})]);
  s = run(s, [runEnd({ mode: 'review' })], S.addDays(T0, 1));
  s = run(s, [runEnd({})], S.addDays(T0, 2));
  assert.deepEqual([s.streak.count, s.streak.tickets], [3, 1]);

  const ready = fresh();
  ready.lands.pf.stages[1] = { stars: 3, clears: 1, chest: 'ready' };
  const none = run(ready, [answer({}), answer({ mode: 'chest' }), { type: 'chest', eid: eid(), land: 'pf', stage: 1, solved: true }]);
  assert.deepEqual([none.streak.count, none.days[T0].plays], [0, 0]);
});

test('ひとりのタイムアタック: 1日の上限に数え、「1回 かとう」のクエストには数えない', () => {
  const solo = () => ({ type: 'speedEnd', eid: eid(), mode: 'solo', level: 1, shards: 30, won: true });
  let s = withQuests(['speed1', 'combo5', 'star3']);
  s.settings.dailyLimit = 3;
  s = run(s, [solo(), solo()]);
  assert.equal(S.summary(s, at(T0), D).limitReached, false);
  s = run(s, [solo()]);
  assert.equal(S.summary(s, at(T0), D).limitReached, true);
  assert.deepEqual(s.days[T0].quests.done, []);
  assert.deepEqual(run(s, [vs({})]).days[T0].quests.done, ['speed1']);
});

test('時計を先へ進めて戻す', () => {
  let s = playDays(fresh(), days(2));
  s = run(s, [runEnd({})], S.addDays(T0, 2));       // 明日の日付で遊ぶ
  const back = apply(s, runEnd({}), S.addDays(T0, 1));
  assert.deepEqual(find(back, 'streak'), []);
  assert.equal(back.state.streak.last, S.addDays(T0, 2));
  assert.deepEqual(find(apply(back.state, runEnd({}), S.addDays(T0, 2)), 'streak'), []);
  let far = run(back.state, [runEnd({})], '2030-01-01');
  assert.equal(far.streak.last, '2030-01-01');
  far = run(far, [runEnd({})], S.addDays(T0, 3));
  assert.deepEqual([far.streak.count, far.streak.last], [1, S.addDays(T0, 3)]);
  assert.equal(run(far, [runEnd({})], S.addDays(T0, 4)).streak.count, 2);
});

test('日付の変わり目（夜中の前後）と、400件をこえた日の片づけ（検品: 日付の遠さでは消さない）', () => {
  let s = run(fresh(), [runEnd({})], at(T0, 23.99));
  s = run(s, [runEnd({})], at('2026-12-26', 0.01));
  assert.deepEqual(Object.keys(s.days), [T0, '2026-12-26']);
  assert.equal(s.streak.count, 2);
  assert.ok(run(s, [runEnd({})], S.addDays(T0, 400)).days[T0]);
  assert.ok(run(s, [runEnd({})], S.addDays(T0, 401)).days[T0]);
  for (let i = 2; i < 400; i++) s.days[S.addDays(T0, i)] = structuredClone(s.days[T0]);
  assert.equal(Object.keys(s.days).length, 400);
  const next = run(s, [runEnd({})], S.addDays(T0, 400));
  assert.deepEqual([Object.keys(next.days).length, next.days[T0], Boolean(next.days['2026-12-26'])], [400, undefined, true]);
  const past = run(s, [runEnd({})], '2001-01-01');   // 時計が過去の時も、今日の分は消えない
  assert.deepEqual([Object.keys(past.days).length, past.days['2001-01-01'].plays], [400, 1]);
});

test('検品: 時計が大きくずれている間に設定を変えても、日の記録と連続日数は残る', () => {
  const before = playDays(fresh(), days(30));
  const set = () => ({ type: 'settings', eid: eid(), patch: { sound: 'low' } });
  const far = run(before, [set()], S.addDays(T0, 529));   // 500日先
  for (const d of days(30)) assert.deepEqual(far.days[d], before.days[d]);
  assert.equal(run(far, [runEnd({})], S.addDays(T0, 30)).streak.count, 31);
  const past = run(before, [set(), answer({})], '2001-01-01');
  assert.deepEqual(past.streak, before.streak);
  const back = run(past, [runEnd({})], S.addDays(T0, 30));   // 時計を直して次の日に遊ぶ
  assert.equal(back.streak.count, 31);
  for (const d of days(30)) assert.deepEqual(back.days[d], before.days[d]);
});

/* ---------- 導く値 ---------- */
test('1日の回数の上限は終えた回数で数える', () => {
  let s = run(fresh(), [{ type: 'settings', eid: eid(), patch: { dailyLimit: 3 } }, answer({}), runEnd({ mode: 'review' }), vs({})]);
  assert.equal(S.summary(s, at(T0), D).limitReached, false);
  s = run(s, [runEnd({ mode: 'trial', stage: 2, cleared: false })]);
  assert.equal(S.summary(s, at(T0), D).limitReached, true);
  assert.equal(S.summary(s, at('2026-12-26'), D).limitReached, false);
});

test('nextTarget', () => {
  const s = fresh();
  const clearAll = land => { s.lands[land].open = 8; for (const st of Object.values(s.lands[land].stages)) st.clears = 1; };
  assert.deepEqual(S.nextTarget(s, D), { kind: 'stage', land: 'pf', stage: 1 });
  s.last.land = 'dl'; s.lands.dl.open = 5;   // とばした先
  assert.deepEqual(S.nextTarget(s, D), { kind: 'stage', land: 'dl', stage: 5 });
  clearAll('dl'); s.lands.pf.open = 3; s.lands.mul.open = 2; s.lands.kj.open = 2;
  assert.deepEqual(S.nextTarget(s, D), { kind: 'stage', land: 'mul', stage: 2 });
  ['pf', 'mul', 'kj'].forEach(clearAll); s.tower.floor = 12;
  assert.deepEqual(S.nextTarget(s, D), { kind: 'tower', floor: 12 });
});

test('21節: つまずいた時の案内（fails・やさしい回・ボスの練習）', () => {   // 20節の「1つ手前で練習」はやめた
  const lose = o => runEnd({ cleared: false, stars: 0, ...o });
  let s = quiet(fresh());
  s = run(s, [runEnd({}), runEnd({ stage: 2 })]);   // open は 3
  assert.equal(s.lands.pf.open, 3);
  s = run(s, [lose({ stage: 3 }), lose({ land: 'mul' }), lose({ mode: 'review' }), lose({ mode: 'tower', floor: 1 })]);
  assert.deepEqual([s.lands.pf.fails, s.lands.mul.fails, s.lands.dl.fails, s.lands.kj.fails], [1, 1, 0, 0], '国の無い遊びは数えない');
  s.last.land = 'pf';
  assert.deepEqual(S.nextTarget(s, D), { kind: 'stage', land: 'pf', stage: 3 });
  // その国のどの回の届かずも数える（前のステージ・ちからだめし）
  for (const second of [lose({ stage: 3 }), lose({ stage: 1 }), lose({ mode: 'trial', stage: 5 })]) {
    const t = run(s, [second]);
    assert.deepEqual([t.lands.pf.fails, S.nextTarget(t, D)], [2, { kind: 'stage', land: 'pf', stage: 3, assist: true }]);
    assert.deepEqual(S.summary(t, at(T0), D).next, S.nextTarget(t, D));
    // その国で何かをクリアしたら、もとの行き先へ（ほかの国のクリアでは戻らない）
    assert.deepEqual(run(t, [runEnd({ stage: 2 })]).lands.pf.fails, 0);
    assert.equal(run(t, [runEnd({ land: 'dl', mode: 'trial', stage: 3 })]).lands.pf.fails, 2);
    assert.equal(run(t, [runEnd({ mode: 'trial', stage: 5 })]).lands.pf.fails, 0);
  }
  // ステージ1でも、やさしい回になる
  s = run(s, [lose({ land: 'dl' }), lose({ land: 'dl' }), lose({ land: 'dl' })]);
  assert.deepEqual([s.lands.dl.fails, S.nextTarget(s, D)], [3, { kind: 'stage', land: 'dl', stage: 1, assist: true }]);
});

test('21節: ボスにつまずいた時の案内（bossFails・practiced）', () => {
  const BOSS = { kind: 'stage', land: 'pf', stage: 8 }, lose = o => runEnd({ cleared: false, stars: 0, stage: 8, ...o }), next = s => S.nextTarget(s, D);
  const atBoss = (stars = [2, 1, 2]) => {
    const s = quiet(fresh());
    s.lands.pf.open = 8;
    stars.forEach((n, i) => { s.lands.pf.stages[5 + i] = { stars: n, clears: 1, chest: 'none' }; });
    return s;
  };
  const counts = s => [s.lands.pf.bossFails, s.lands.pf.practiced, s.lands.pf.fails];
  // 練習先は 5〜7 で★のいちばん少ない所。同じなら番号の大きい方
  for (const [stars, stage] of [[[1, 2, 3], 5], [[2, 1, 1], 7], [[3, 3, 3], 7], [[2, 1, 2], 6]]) {
    const s = run(atBoss(stars), [lose(), lose()]);
    assert.deepEqual([counts(s), next(s)], [[2, false, 0], { ...BOSS, stage, practice: true, reason: 'boss' }]);
  }
  let s = run(atBoss(), [lose()]);
  assert.deepEqual([counts(s), next(s)], [[1, false, 0], BOSS]);
  s = run(s, [lose()]);
  const practice = { ...BOSS, stage: 6, practice: true, reason: 'boss' };
  // 練習に届かない間は練習のまま。続けて2回届かなければ、練習もやさしい回になる
  const stuck = run(s, [lose({ stage: 6 })]);
  assert.deepEqual([counts(stuck), next(stuck), next(run(stuck, [lose({ stage: 6 })]))], [[2, false, 1], practice, { ...practice, assist: true }]);
  // 練習にならないクリア（手前すぎるステージ・ほかの国・ちからだめし・塔）では、ボスへ戻らない
  for (const other of [runEnd({ stage: 4 }), runEnd({ land: 'mul', stage: 7 }), runEnd({ mode: 'trial', stage: 7 }), gain(0)]) assert.equal(run(s, [other]).lands.pf.practiced, false);
  // 練習を1度クリアしたら、数は残したままボスへ。その後は届かなくても、練習には戻さない
  s = run(s, [runEnd({ stage: 6 })]);
  assert.deepEqual([counts(s), next(s)], [[2, true, 0], BOSS]);
  s = run(s, [lose()]);
  assert.deepEqual([counts(s), next(s)], [[3, true, 0], BOSS]);
  s = run(s, [lose()]);
  assert.deepEqual([counts(s), next(s)], [[4, true, 0], { ...BOSS, assist: true }]);
  s = run(s, [runEnd({ stage: 8 })]);
  assert.deepEqual(counts(s), [0, false, 0]);
  assert.equal(run(s, [runEnd({ stage: 7 })]).lands.pf.practiced, false, 'ボスでつまずいていない時の印は付けない');
});

/* ---------- 回り道（3巡目 C-2・C-3） ---------- */
const lost = o => runEnd({ cleared: false, stars: 0, ...o }), nextOf = (s, more) => S.nextTarget(s, { ...D, ...more });
const lostTower = () => runEnd({ mode: 'tower', land: undefined, stage: undefined, floor: 1, cleared: false, stars: 0 });
const detour = (land, stage, reason) => ({ kind: 'stage', land, stage, detour: true, reason });
// 森のステージ stage が先頭。手前は★1でクリア済み
function atStage(stage, stars = 1) {
  const s = quiet(fresh());
  s.lands.pf.open = stage;
  for (let i = 1; i < stage; i++) s.lands.pf.stages[i] = { stars, clears: 1, chest: 'none' };
  return s;
}
const lose4 = (s, stage) => run(s, [1, 2, 3, 4].map(() => lost({ stage })));

test('回り道: ヒントつきでも届かない → 別の国 → クリアしたら元へ（ヒントつき）→ 届かなければ また回り道', () => {
  const hinted = { kind: 'stage', land: 'pf', stage: 6, assist: true };
  let s = run(atStage(6), [lost({ stage: 6 }), lost({ stage: 6 }), lost({ stage: 6 })]);
  assert.deepEqual([s.lands.pf.fails, nextOf(s)], [3, hinted], '4回までは、ヒントつきのまま');
  s = run(s, [lost({ stage: 6 })]);
  assert.deepEqual(nextOf(s), detour('mul', 1, 'detour'));
  assert.deepEqual(S.summary(s, at(T0), D).next, nextOf(s));
  for (let round = 1; round <= 3; round++) {
    s = run(s, [runEnd({ land: 'mul', stage: round })]);
    assert.deepEqual([s.last.land, nextOf(s)], ['pf', hinted], `${round}回目の回り道の後は元へ`);
    s = run(s, [lost({ stage: 6 })]);
    assert.equal(nextOf(s).detour, true, `${round}回目`);
  }
  // 3つ進んだので、いちばん進んでいない国は分配の塔に変わっている
  assert.deepEqual(nextOf(s), detour('dl', 1, 'detour'));
  s = run(s, [runEnd({ stage: 6 })]);
  assert.deepEqual([s.lands.pf.fails, s.last.back, nextOf(s)], [0, '', { kind: 'stage', land: 'pf', stage: 7 }], '届いたら、ふつうに先へ');
});
test('回り道: 直前に終えた回が、そのステージの届かなかった回でなければ出さない', () => {
  const s = lose4(atStage(6), 6), base = { kind: 'stage', land: 'pf', stage: 6, assist: true };
  for (const other of [lost({ stage: 3 }), lost({ mode: 'trial', stage: 6 }), lost({ mode: 'review' }), lostTower()]) {
    assert.deepEqual(nextOf(run(s, [other])), base, `${other.mode} ${other.stage}`);
  }
  // 対戦は、地図の回の数えに入らない
  assert.equal(nextOf(run(s, [vs()])).detour, true);
  // 回り道でも届かなかった時は、そのまま その国を（続けて届かなければヒントつきで）。クリアしたら元へ戻る
  let t = run(s, [lost({ land: 'mul' })]);
  assert.deepEqual([t.last.land, nextOf(t)], ['mul', { kind: 'stage', land: 'mul', stage: 1 }]);
  t = run(t, [lost({ land: 'mul' })]);
  assert.deepEqual(nextOf(t), { kind: 'stage', land: 'mul', stage: 1, assist: true });
  assert.deepEqual(nextOf(run(t, [runEnd({ land: 'mul' })])), base);
});
test('回り道の行き先: いちばん進んでいない国・行き止まりの国は選ばない・無ければ1つ手前（★3ならもっと手前）・どこも無ければ元のまま', () => {
  const s = lose4(atStage(6), 6), with_ = fn => { const t = JSON.parse(JSON.stringify(s)); fn(t.lands); return t; };
  const close = l => { l.open = 8; for (const st of Object.values(l.stages)) { st.stars = 3; st.clears = 1; } };
  assert.deepEqual(nextOf(with_(l => { l.mul.open = 4; l.dl.open = 2; l.kj.open = 2; })), detour('dl', 2, 'detour'));
  assert.deepEqual(nextOf(with_(l => { l.mul.fails = 4; })), detour('dl', 1, 'detour'));
  assert.deepEqual(nextOf(with_(l => { l.mul.fails = 3; })), detour('mul', 1, 'detour'), 'ヒントつきの国でも、回り道は ふつうの回');
  assert.deepEqual(nextOf(with_(l => { close(l.mul); l.dl.open = 7; l.kj.open = 7; })), detour('dl', 7, 'detour'), '全部クリアした国は飛ばす');
  assert.deepEqual(nextOf(s, { without: ['mul', 'dl'] }), detour('kj', 1, 'detour'), '選ばない国を渡せる');
  const alone = fn => with_(l => { for (const k of ['mul', 'dl', 'kj']) l[k].fails = 4; if (fn) fn(l.pf.stages); });
  assert.deepEqual(nextOf(alone()), detour('pf', 5, 'stars'));
  assert.deepEqual(nextOf(alone(st => { st[5].stars = 3; st[4].stars = 2; })), detour('pf', 4, 'stars'));
  assert.deepEqual(nextOf(alone(st => { for (let i = 1; i <= 5; i++) st[i].stars = 3; })), { kind: 'stage', land: 'pf', stage: 6, assist: true });
});
test('回り道: 同じ国の手前をクリアしても、元のステージはヒントつきのまま・また届かなければ また回り道', () => {
  let s = atStage(6);
  for (const land of ['mul', 'dl', 'kj']) s.lands[land].fails = 4;
  s = lose4(s, 6);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(nextOf(s), detour('pf', 5, 'stars'));
    s = run(s, [runEnd({ stage: 5 })]);
    assert.deepEqual([nextOf(s), s.lands.pf.fails], [{ kind: 'stage', land: 'pf', stage: 6, assist: true }, 4 + i]);
    s = run(s, [lost({ stage: 6 })]);
  }
  assert.equal(run(s, [runEnd({ stage: 6 })]).lands.pf.fails, 0);
});
test('回り道: ボスはヒントつきを2回しても届かない時（6回）から。ボスの練習で行き止まりの時も出す', () => {
  let s = run(atStage(8), [lost({ stage: 8 }), lost({ stage: 8 }), runEnd({ stage: 7 })]);
  for (let n = 3; n <= 5; n++) { s = run(s, [lost({ stage: 8 })]); assert.equal(nextOf(s).detour, undefined, `${n}回`); }
  s = run(s, [lost({ stage: 8 })]);
  assert.deepEqual([s.lands.pf.bossFails, nextOf(s)], [S.BOSS_DETOUR_AT, detour('mul', 1, 'detour')]);
  s = run(s, [runEnd({ land: 'mul' })]);
  assert.deepEqual(nextOf(s), { kind: 'stage', land: 'pf', stage: 8, assist: true });
  // 練習のステージ（7）に続けて届かない
  const drill = lose4(run(atStage(8), [lost({ stage: 8 }), lost({ stage: 8 })]), 7);
  assert.deepEqual(nextOf(drill), detour('mul', 1, 'detour'));
  assert.deepEqual(nextOf(run(drill, [runEnd({ land: 'mul' })])), { kind: 'stage', land: 'pf', stage: 7, practice: true, reason: 'boss', assist: true });
});
test('回り道: 塔に続けて2回届かない時は、★のいちばん少ないステージ（同じなら番号の大きい所）と交互に', () => {
  const s0 = quiet(fresh());
  for (const land of ['pf', 'mul', 'dl', 'kj']) { s0.lands[land].open = 8; for (const st of Object.values(s0.lands[land].stages)) Object.assign(st, { stars: 3, clears: 1 }); }
  const tower = { kind: 'tower', floor: 1 }, three = run(s0, [lostTower(), lostTower(), lostTower()]);
  assert.deepEqual([three.last.towerFails, nextOf(three)], [3, tower], '全部★3なら塔のまま');
  for (const [land, stage, stars] of [['pf', 2, 2], ['dl', 3, 1], ['kj', 5, 1], ['mul', 5, 1]]) s0.lands[land].stages[stage].stars = stars;
  let s = run(s0, [lostTower()]);
  assert.deepEqual(nextOf(s), tower);
  s = run(s, [lostTower()]);
  assert.deepEqual(nextOf(s), detour('mul', 5, 'stars'));
  assert.deepEqual(nextOf(s, { without: ['mul'] }), detour('kj', 5, 'stars'));
  s = run(s, [runEnd({ land: 'mul', stage: 5, stars: 2 })]);
  assert.deepEqual(nextOf(s), tower, 'クリアしたら塔へ');
  s = run(s, [lostTower()]);
  assert.deepEqual(nextOf(s), detour('kj', 5, 'stars'), '1回届かなければ、また回り道');
  // 回り道のステージに続けて届かない時は、ほかのステージを先に
  assert.deepEqual(nextOf(run(s, [lost({ land: 'kj', stage: 5 }), lost({ land: 'kj', stage: 5 }), lostTower()])), detour('dl', 3, 'stars'));
  s = run(s, [runEnd({ mode: 'tower', floor: 1 }), lostTower()]);
  assert.deepEqual([s.last.towerFails, nextOf(s)], [1, { kind: 'tower', floor: 2 }], 'のぼれたら、数えなおす');
  // まだ国が残っている時に えらんだ塔では、行き先は国のまま
  assert.deepEqual(nextOf(run(fresh(), [lostTower(), lostTower()])), { kind: 'stage', land: 'pf', stage: 1 });
});
test('回り道の材料: 前の版の記録には無い物として読む・こわれた値は既定へ', () => {
  const s = lose4(atStage(6), 6), old = JSON.parse(JSON.stringify(s));
  assert.deepEqual(S.validateState(JSON.parse(JSON.stringify(s)), D), { ok: true, state: s, fatal: false, newer: false, fixed: [] });
  old.last = { land: 'pf' };
  const r = S.validateState(old, D);
  assert.deepEqual([r.fixed, r.state.last, nextOf(r.state)], [[], { land: 'pf', run: null, back: '', towerFails: 0 }, { kind: 'stage', land: 'pf', stage: 6, assist: true }]);
  for (const [key, bad] of [['run', 'x'], ['run', { mode: 'stage', land: 'xx', stage: 1, cleared: false }], ['run', { mode: 'stage', land: 'pf', stage: 9, cleared: false }], ['run', { mode: 'tower' }], ['back', 'xx'], ['back', null], ['towerFails', -1]]) {
    const got = S.validateState({ ...old, last: { ...s.last, [key]: bad } }, D);
    assert.deepEqual([got.ok, got.fixed, got.state.last[key]], [true, [`last.${key}`], S.newState(0, 'x', D).last[key]], `${key} ${JSON.stringify(bad)}`);
  }
});

test('20節: 塔は climb の数だけのぼる（21節: 相棒のちからの towerSkip まで）', () => {
  const tower = o => runEnd({ mode: 'tower', land: undefined, stage: undefined, ...o });
  let r = apply(quiet(fresh()), tower({ floor: 1, climb: 2 }));
  assert.deepEqual([r.state.tower, find(r, 'towerUp')], [{ floor: 3, best: 2 }, [{ type: 'towerUp', floor: 3, best: 2 }]]);
  for (const climb of [1, undefined, 0, 3, 9, '2']) assert.deepEqual(apply(r.state, tower({ floor: 3, climb })).state.tower, { floor: 4, best: 3 }, String(climb));
  assert.deepEqual(apply(r.state, tower({ floor: 3, climb: 2, cleared: false })).state.tower, r.state.tower);
  // レベル7のちからは4階まで（引き上げの階より上で見る）
  const high = quiet(fresh({ xp: 600, tower: { floor: 60, best: 59 } }));
  for (const [climb, floor] of [[4, 64], [3, 63], [5, 61]]) assert.equal(apply(high, tower({ floor: 60, climb })).state.tower.floor, floor);
});

test('21節: 塔が開いた時と、回が終わるたびに、ちからの平均に合う階まで引き上げる（下げない・知らせは出さない）', () => {
  // 偽物の core はレベル5（経験値400）で塔が開き、はじめの階は平均×10
  const strong = { ...quiet(fresh({ xp: 399 })), rating: { pf: 2, mul: 3, dl: 4, kj: 5 } };
  assert.deepEqual(apply(strong, runEnd({})).state.tower, { floor: 1, best: 0 }, '開く前は動かない');
  let r = apply(strong, runEnd({ xp: xpOf(1) }));
  assert.ok(find(r, 'unlock').some(x => x.what === 'tower'));
  assert.deepEqual([r.state.tower, find(r, 'towerUp')], [{ floor: 35, best: 0 }, []]);
  assert.deepEqual(S.validateState(r.state, D).state.tower, r.state.tower);
  // 前に少しのぼっていても引き上げる
  assert.deepEqual(apply({ ...strong, tower: { floor: 3, best: 2 } }, runEnd({ xp: xpOf(1) })).state.tower, { floor: 35, best: 2 });
  // その後も、どの遊びの終わりでも（届かなかった回でも）
  const stronger = { ...r.state, rating: { pf: 6, mul: 6, dl: 6, kj: 6 } };
  for (const end of [runEnd({ cleared: false }), runEnd({ mode: 'review', cleared: false }), vs({ won: false }), { type: 'speedEnd', eid: eid(), mode: 'solo', level: 1, shards: 3 }, runEnd({ mode: 'tower', floor: 35, cleared: false })]) {
    assert.equal(apply(stronger, end).state.tower.floor, 60, `${end.type} ${end.mode}`);
  }
  for (const other of [answer({ mode: 'chest' }), { type: 'settings', eid: eid(), patch: { sound: 'low' } }]) assert.equal(apply(stronger, other).state.tower.floor, 35, '遊びの終わりだけ');
  // ちからが下がっても下げない
  assert.equal(apply({ ...stronger, rating: { pf: 1, mul: 1, dl: 1, kj: 1 } }, runEnd({})).state.tower.floor, 35);
  // ちょうど塔の階をのぼった時は、のぼった先と引き上げの高い方
  assert.deepEqual(apply({ ...stronger, tower: { floor: 80, best: 79 } }, runEnd({ mode: 'tower', floor: 80 })).state.tower, { floor: 81, best: 80 });
});

test('20節: 数の体のひみつは5つで開き、目はほかの3つが開いたら開く', () => {
  const s = fresh({ marks: { horn: 5, tail: 4, spot: 9 } });
  assert.deepEqual(S.secrets(s), {
    horn: { open: true, count: 5, need: 5 }, tail: { open: false, count: 4, need: 5 }, spot: { open: true, count: 9, need: 5 }, eyes: { open: false, count: 2, need: 3 }
  });
  s.marks.tail = S.SECRET_AT;
  assert.deepEqual(S.secrets(s).eyes, { open: true, count: 3, need: 3 });
});

test('20節: 勝った強さを残し、次に勧める強さが上がる。前の形の記録は「ふつう」から', () => {
  const { suggestStrength } = require('../adventure-speed.js');
  const told = s => suggestStrength(s.speed.rivals[0]);
  let s = quiet(fresh());
  assert.equal(told(s), 'easy');
  s = run(s, [vs({ won: false, strength: 'hard' })]); assert.equal(told(s), 'easy');
  assert.equal(told(run(s, [vs({})])), 'normal', '強さの分からない勝ち');
  s = run(s, [vs({ strength: 'easy' })]); assert.equal(told(s), 'normal');
  s = run(s, [vs({ strength: 'normal' }), vs({ strength: 'easy' }), vs({ strength: 'nazo' })]);
  assert.deepEqual([told(s), s.speed.rivals[0].beat], ['hard', 'normal']);
  assert.deepEqual([S.validateState(s, D).fixed, S.validateState(s, D).state], [[], s]);
  s.speed.rivals[0].beat = 'nazo';
  assert.deepEqual([S.validateState(s, D).fixed, 'beat' in S.validateState(s, D).state.speed.rivals[0]], [['speed.rivals.0.beat'], false]);
});

test('rankName・weakList・isRivalOpen', () => {
  const s = fresh();
  assert.equal(S.rankName(s), 'みならい');
  s.lands.mul.stages[1].clears = 1; assert.equal(S.rankName(s), '8級');
  s.lands.kj.stages[7].clears = 1; assert.equal(S.rankName(s), '2級');
  s.lands.kj.stages[8].clears = 1; assert.equal(S.rankName(s), '1級');
  for (const [best, name] of [[9, '1級'], [10, '初段'], [19, '初段'], [20, '二段'], [100, '十段'], [110, '十一段'], [250, '二十五段'], [1000, '百段']]) {
    s.tower.best = best; assert.equal(S.rankName(s), name);
  }
  s.stats.pf = { 1: { n: 4, first: 0 }, 2: { n: 5, first: 3 }, 3: { n: 10, first: 5 } };
  s.stats.dl = { 12: { n: 5, first: 1 } };
  assert.deepEqual(S.weakList(s).levels.map(x => [x.land, x.d]), [['dl', 12], ['pf', 3]]);
  assert.equal(S.isRivalOpen(s, 0, D), false);
  s.xp = 100;
  assert.deepEqual([S.isRivalOpen(s, 0, D), S.isRivalOpen(s, 1, D)], [true, false]);
  s.speed.rivals[0] = { wins: 1, losses: 0, stars: 1 };
  assert.deepEqual(S.summary(s, at(T0), D).rivalsOpen, [true, true, false, false, false, false, false, false]);
});

test('summary は渡した state を変えない', () => {
  const s = freeze(run(fresh(), [answer({ solvedBy: 'shown' })]));
  const m = S.summary(s, at('2026-12-26'), D);
  assert.deepEqual([m.day, m.reviewDue, m.level, m.today.solved, m.quests.length], ['2026-12-26', 1, 1, 0, 3]);
  assert.deepEqual(m.unlocks, { speed: false, trial: false, tower: false, solo: false });   // 21節: ひとりを足した
  assert.equal(m.reviewXpLeft, 2);
});

/* ---------- 形の確かめ ---------- */
test('validateState: 全体が壊れている物', () => {
  const s = fresh();
  for (const x of [null, undefined, 5, 'x', [], {}, { xp: 3 }, { v: 1 }, { ...s, v: '1' }, { ...s, v: 0 }, { ...s, v: null }, { ...s, xp: '5' }, { ...s, xp: NaN }, { ...s, xp: null }]) {
    const r = S.validateState(x, D);
    assert.deepEqual([r.ok, r.fatal, r.newer, r.state], [false, true, false, null], JSON.stringify(x));
  }
  const newer = S.validateState({ v: 2, nazo: 1 }, D);
  assert.deepEqual([newer.ok, newer.fatal, newer.newer], [false, false, true]);
});

test('20節: 前の形の記録（fails・furigana が無い）は、壊れた物と数えずに既定で埋めて読む', () => {
  const old = run(fresh(), [answer({}), runEnd({ stars: 2 })]);
  const want = structuredClone(old);
  delete old.settings.furigana;
  for (const l of Object.values(old.lands)) { delete l.fails; delete l.bossFails; delete l.practiced; }   // 後の2つは21節で足した項目
  delete old.days[T0].reviewXp;   // 21節で足した項目
  const r = S.validateState(old, D);
  assert.deepEqual([r.ok, r.fixed, r.state], [true, [], want]);
  assert.ok(apply(r.state, answer({})).applied);
  old.settings.furigana = 'yes'; old.lands.kj.fails = -1; old.lands.kj.bossFails = 'x'; old.lands.kj.practiced = 1; old.days[T0].reviewXp = 'x';
  assert.deepEqual(S.validateState(old, D).fixed.sort(), [`days.${T0}.reviewXp`, 'lands.kj.bossFails', 'lands.kj.fails', 'lands.kj.practiced', 'settings.furigana']);
});

test('validateState: 項目だけ直す', () => {
  const good = run(fresh(), [answer({ solvedBy: 'retry', primes: [2, 3] }), runEnd({ stars: 3 }), vs({}), answer({ land: 'kj', q: { land: 'kj', d: 1, t: 'あ', form: 'm2t' }, card: 'あ' })]);
  assert.deepEqual(S.validateState(good, D).fixed, []);
  assert.deepEqual(S.validateState(good, D).state, good);
  // [壊し方, 直した後の見方, 期待]
  const cases = [
    [s => { s.xp = -5; }, s => s.xp, 0],
    [s => { s.xp = 1e300; }, s => s.xp, 1e9],
    [s => { s.xp = 12.7; }, s => s.xp, 12],
    [s => { delete s.lands; }, s => s.lands.pf.open, 1],
    [s => { s.lands = []; }, s => s.lands.kj.stages[8].stars, 0],
    [s => { s.lands.pf.stages[1].stars = 9; }, s => s.lands.pf.stages[1], { stars: 0, clears: 1, chest: 'ready' }],
    [s => { s.lands.pf.open = 'x'; }, s => s.lands.pf.open, 2],
    [s => { s.last.land = 'constructor'; }, s => s.last.land, 'pf'],
    [s => { s.rating.dl = 99; }, s => s.rating.dl, 1],
    [s => { s.primes[1009] = { first: T0, count: 1, kira: false }; }, s => Object.keys(s.primes), ['2', '3']],
    [s => { s.primes[4] = { first: T0, count: 1, kira: false }; }, s => Object.keys(s.primes), ['2', '3']],
    [s => { s.primes[2].count = -1; }, s => s.primes[2].count, 1],
    [s => { s.review.push({ id: 'x' }, null, s.review[0]); }, s => s.review.length, 1],
    [s => { s.review = 'x'; }, s => s.review, []],
    [s => { s.days['2026-02-30'] = {}; }, s => Object.keys(s.days), [T0]],
    [s => { s.days[T0].quests = null; }, s => s.days[T0].quests.ids, []],
    [s => { s.streak.tickets = 50; }, s => s.streak.tickets, 1],
    [s => { s.speed.rivals[9] = { wins: 1 }; }, s => Object.keys(s.speed.rivals), ['0']],
    [s => { s.stats.pf[1] = { n: 1, first: 5 }; s.stats.pf[13] = {}; }, s => s.stats.pf, { 1: { n: 1, first: 1 } }],
    [s => { s.settings.dailyLimit = 4; }, s => s.settings.dailyLimit, 0],
    [s => { s.applied.push(5, ''); }, s => s.applied.length, 4],
    [s => { s.name = { a: 1 }; }, s => s.name, '']
  ];
  for (const [breakIt, look, want] of cases) {
    const s = structuredClone(good);
    breakIt(s);
    const r = S.validateState(s, D);
    assert.equal(r.ok, true, String(breakIt));
    assert.ok(r.fixed.length > 0, String(breakIt));
    assert.deepEqual(look(r.state), want, String(breakIt));
    assert.equal(r.state.cards['あ'].seen, 1);   // ほかの項目は残る
    assert.deepEqual(S.validateState(r.state, D).fixed, []);
    assert.ok(apply(r.state, answer({})).applied);
  }
  // 知らない見出しの札は残す。型の親を差し替える名前は外す
  const s = JSON.parse(JSON.stringify(good).replace('"cards":{', '"cards":{"もう無い見出し":{"seen":2,"first":1,"lastDay":"2026-12-01"},"__proto__":{"seen":1},'));
  const r = S.validateState(s, D);
  assert.equal(r.state.cards['もう無い見出し'].seen, 2);
  assert.equal(Object.getPrototypeOf(r.state.cards), Object.prototype);
  assert.deepEqual(r.fixed, ['cards.__proto__']);
});

/* ---------- 実物の core・speed で ---------- */
test('実物: レベルの境目（40 で Lv2）と、国ごとの問題をそのまま渡せる', () => {
  const core = require('../adventure-core.js');
  const speed = require('../adventure-speed.js');
  const KOTOWAZA = require('../kotowaza-data.js');
  const R = (s, ev, day = T0) => S.applyEvent(s, ev, at(day), { tz: 540 });
  let r = R(fresh({ xp: 39 }), gain(1));   // 21節: 経験値は回の終わりで入る
  assert.deepEqual(r.rewards.filter(x => !['quest', 'streak', 'towerUp'].includes(x.type)), [{ type: 'xp', n: 1 }, { type: 'levelup', from: 1, to: 2 }, { type: 'unlock', what: 'speed' }]);
  // 1つの出来事で上がれるだけ上がり、称号・姿（20節: 3番目の姿はレベル10）・開く物が core の表と合う
  r = R(fresh({ xp: core.totalForLevel(10) - 1 }), gain(1));
  assert.deepEqual(find(r, 'evolve'), [{ type: 'evolve', from: 2, to: 3 }]);
  r = R(fresh({ xp: core.totalForLevel(5) - 1 }), gain(1));
  assert.equal(find(r, 'title')[0].no, core.titleFor(5).no);
  assert.deepEqual(find(r, 'unlock'), [{ type: 'unlock', what: 'tower' }]);
  assert.deepEqual(find(R(fresh({ xp: core.totalForLevel(7) - 1 }), gain(1)), 'unlock'), [{ type: 'unlock', what: 'solo' }]);   // 21節
  assert.equal(R(quiet(fresh({ xp: 1e6 })), gain(10)).state.xp, 1e6 + 10);

  const rng = core.makeRng(7);
  let s = fresh();
  for (const land of core.LANDS) for (let d = 1; d <= 12; d++) {
    const q = core.genQuestion(land, d, rng, { kotowaza: KOTOWAZA });
    r = R(s, answer({ land, d, q, solvedBy: 'shown' }));
    assert.equal(r.applied, true, land + d);
    s = r.state;
    const item = s.review.at(-1);
    const again = core.questionFromRef(item.q, rng, { kotowaza: KOTOWAZA });
    assert.deepEqual([item.id, core.questionKey(again), item.d], [core.questionKey(q), core.questionKey(q), q.d]);
    assert.deepEqual(item.q, core.questionRef(q));
    assert.deepEqual(R(s, answer({ land, d, q: core.questionRef(q), solvedBy: 'shown' })).state.review.map(x => x.id), s.review.map(x => x.id));
  }
  assert.deepEqual(S.validateState(s).fixed, []);
  // 対戦の経験値は speed の式のまま
  r = R(quiet(fresh()), vs({ rival: 2, shards: 10, stars: 3 }));
  assert.equal(find(r, 'xp')[0].n, speed.speedXp({ mode: 'vs', rival: 2, shards: 10, won: true, firstWin: true, replayHalf: false }));
});

test('20節: 全問まちがい役は、4つの国で何も開かず、経験値0・レベル1のまま（どの日のクエストでも）', () => {
  const core = require('../adventure-core.js');
  const ctx = { kotowaza: require('../kotowaza-data.js') }, rng = core.makeRng(31);
  const drawn = new Set();
  for (let i = 0; i < 30; i++) {
    let s = fresh();
    const now = at(S.addDays(T0, i));
    for (let round = 0; round < 3; round++) for (const land of core.LANDS) {
      const stage = s.lands[land].open;
      let trip = core.startRun({ mode: 'stage', land, stage });
      const send = ev => { const r = S.applyEvent(s, { eid: eid(), ...ev }, now, { tz: 540 }); assert.ok(r.applied); s = r.state; };
      while (!core.runSummary(trip).done) {
        trip = core.runAnswer(core.runNextQuestion(trip, rng, ctx), { solvedBy: 'shown' });
        const got = trip.results.at(-1);
        send({ type: 'answer', mode: 'stage', land, d: got.d, solvedBy: 'shown', combo: got.combo, q: got.q, primes: got.q.factors || [], kira: got.kira, card: got.q.t });
      }
      const end = core.runSummary(trip);
      send({ type: 'runEnd', mode: 'stage', land, stage, cleared: end.cleared, stars: end.stars, xp: end.xp, firstCount: end.firstCount, comboMax: end.comboMax, ms: 60000 });
    }
    const m = S.summary(s, now, { tz: 540 });
    m.quests.forEach(q => drawn.add(q.id));
    assert.deepEqual([m.xp, m.level], [0, 1], m.quests.map(q => q.id).join());
    for (const l of Object.values(s.lands)) {
      assert.deepEqual([l.open, l.fails], [1, 3]);
      assert.ok(Object.values(l.stages).every(st => st.stars === 0 && st.clears === 0 && st.chest === 'none'));
    }
    assert.equal(s.tower.floor, 1);
  }
  assert.ok(drawn.has('lands2'), 'ちがう国の課題が出た日も確かめる');
});

/* ---------- 21節の合格の線（21-8 と、それを置き直した 21-9）: 遊び方 × 遊ぶ子の型。問題も答えも記録も、core・state の本物の口を通す ---------- */
// 対戦・「とめる」・ひとりタイムアタックは speed.test.js、分配の重さと塔の段の並びは core.test.js にある
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const KOTOWAZA_DATA = require('../kotowaza-data.js');
const REAL = { tz: 540 };
const NUMBER_LANDS = ['pf', 'mul', 'dl'];
const average = list => list.reduce((a, b) => a + b, 0) / list.length;
const pct = v => `${(v * 100).toFixed(2)}%`;

/* ---- 役: (問題, ヒントが先に出ているか, 乱数) → 'first'・'retry'・'shown' ---- */
// 森は1押しずつ本物の判定（pfAct）に通す。next(問題, 外れた数, 乱数, 今の様子) は押すキー。'd' は「素数だ！」
const forest = next => (q, eased, rng) => {
  let st = CORE.pfStart(q), missed = 0;
  for (;;) {
    const key = next(q, missed, rng, st), r = CORE.pfAct(q, st, key === 'd' ? { type: 'declare' } : { type: 'tap', p: key });
    st = r.st;
    if (r.result === 'finished') return st.mistakes ? 'retry' : 'first';
    if (r.result === 'miss' && (missed = st.mistakes) >= CORE.MISS_LIMIT.pf) return 'shown';
  }
};
const guessChoice = (q, eased, rng) => {   // a3: 外れた物は次に選ばない
  const left = q.choices.map((_, i) => i);
  for (let miss = 0; miss < CORE.MISS_LIMIT.kj; miss++) if (left.splice(Math.floor(rng() * left.length), 1)[0] === q.answerIndex) return miss ? 'retry' : 'first';
  return 'shown';
};
const guessNumber = (q, eased, rng) => {   // a4: 1〜3けたの数字をでたらめに
  for (let miss = 0; miss < CORE.MISS_LIMIT[q.land]; miss++) {
    const text = Array.from({ length: 1 + Math.floor(rng() * 3) }, () => Math.floor(rng() * 10)).join('');
    if (CORE.checkNumber(q, text).ok) return miss ? 'retry' : 'first';
  }
  return 'shown';
};
const pickKey = (list, rng) => list[Math.floor(rng() * list.length)];
const rate = p => (q, eased, rng) => (rng() < p ? 'first' : rng() < p ? 'retry' : 'shown');   // 2回目に解ける割合も同じ
const byLand = (pf, number, kj) => (q, eased, rng) => ({ pf, mul: number, dl: number, kj })[q.land](q, eased, rng);
const BLIND = {
  '森で小さい順': byLand(forest((q, missed) => (missed < q.keys.length ? q.keys[missed] : 'd')), guessNumber, guessChoice),
  '森ででたらめ': byLand(forest((q, missed, rng) => pickKey([...q.keys, 'd'], rng)), guessNumber, guessChoice)
};
// 「素数だ！」を先に押し、違ったらキーを順に押す
const PRIME_FIRST = {
  '「素数だ！」→小さい順': byLand(forest((q, missed) => (missed ? q.keys[missed - 1] : 'd')), guessNumber, guessChoice),
  '「素数だ！」→大きい順': byLand(forest((q, missed) => (missed ? q.keys[q.keys.length - missed] : 'd')), guessNumber, guessChoice)
};
const NEEDS_HINT = (q, eased) => (eased ? 'first' : 'retry');   // b1
const SLOW = byLand(forest((q, missed, rng, st) => {              // b2: 1押し75%。まちがいの後の1押しは95%
  const p = CORE.smallestFactor(st.rem), right = q.keys.includes(p) ? p : 'd', wrong = q.keys.filter(k => st.rem % k !== 0);
  const sure = st.mistakes > (st.seen || 0);
  st.seen = st.mistakes;
  return rng() < (sure ? 0.95 : 0.75) || !wrong.length ? right : pickKey(wrong, rng);
}), rate(0.6), rate(0.6));
const SKILLED_CHILD = rate(0.85);                                 // c

/* ---- 1回ぶん（記録を通さない） ---- */
function trip(params, solve, rng) {
  let run = CORE.startRun(params);
  while (!CORE.runSummary(run).done) {
    run = CORE.runNextQuestion(run, rng, { kotowaza: KOTOWAZA_DATA });
    run = CORE.runAnswer(run, { solvedBy: solve(run.q, run.eased, rng) });
  }
  return CORE.runSummary(run);
}
const clearRate = (params, solve, n, seed) => {
  const rng = CORE.makeRng(seed);
  let cleared = 0;
  for (let i = 0; i < n; i++) if (trip(params, solve, rng).cleared) cleared++;
  return cleared / n;
};
// 線A（21-9）: 経験値とクエストを進めてよい出来事は、この5つだけ
const isSuccess = (ev, before) => ({
  runEnd: () => ev.cleared === true && (ev.mode !== 'review' || (ev.firstCount >= CORE.RULES.REVIEW_QUESTIONS && ev.xp.total > 0)),
  chest: () => ev.solved === true && before.lands[ev.land].stages[ev.stage].chest === 'ready',
  speedEnd: () => (ev.mode === 'solo' ? ev.shards > 0 : ev.won === true)
}[ev.type] || (() => false))();
function assertEarned(before, ev, after, day) {
  if (isSuccess(ev, before)) return;
  const quests = s => { const d = s.days[day]; return d ? [d.quests.prog, d.quests.done, d.quests.all] : [{}, [], false]; };
  assert.equal(after.xp, before.xp, `${ev.type} ${ev.mode} で経験値が増えた`);
  assert.deepEqual(quests(after), quests(before), `${ev.type} ${ev.mode} でクエストが進んだ`);
}
/* ---- 記録つきで遊ぶ子 ---- */
function child(solve, seed, over) {
  const rng = CORE.makeRng(seed);
  let s = fresh(over), now = at(T0), day = T0, no = 0, recent = [];
  const tally = {};   // 遊び方 → {n: 回数, ok: うまくいった回数, xp}。課題の分は 'クエスト' に分ける
  const add = (name, o) => { const row = tally[name] || (tally[name] = { n: 0, ok: 0, xp: 0 }); for (const k of Object.keys(o)) row[k] += o[k]; };
  const send = (ev, name) => {
    const before = s, r = S.applyEvent(s, ev, now, REAL);
    assert.ok(r.applied, ev.eid);
    s = r.state;
    assertEarned(before, ev, s, day);
    const sum = kinds => r.rewards.filter(x => kinds.includes(x.type)).reduce((n, x) => n + (x.n || x.xp), 0);
    if (name) add(name, { n: 1, ok: isSuccess(ev, before) ? 1 : 0, xp: sum(['xp']) });
    add('クエスト', { ok: r.rewards.filter(x => x.type === 'quest').length, xp: sum(['quest', 'questAll']) });
  };
  const me = {
    tally,
    get s() { return s; }, get now() { return now; }, get level() { return CORE.levelFromXp(s.xp).level; },
    // 古い日・済んだ回の番号・図鑑は片づける（模擬を速くするため。経験値の数え方には使わない所だけ）
    set day(to) { day = to; now = at(day); s = { ...s, days: {} }; },
    play(params) {
      // リベンジの控え（60件まで）は写すのに時間がかかるので、リベンジのほかの遊びの間はどけておき、終わってから state と同じ決まりでまとめる
      const { mode, land, stage, floor } = params, aside = mode === 'review' ? [] : s.review;
      s = { ...s, applied: [], primes: {}, cards: {}, review: mode === 'review' ? s.review : [] };
      const id = `s${++no}`, stars = mode === 'stage' ? s.lands[land].stages[stage].stars : 0;
      let run = CORE.startRun({ ...params, level: me.level, replayHalf: stars === 3 }), n = 0;
      while (!CORE.runSummary(run).done) {
        run = CORE.runNextQuestion(run, rng, { kotowaza: KOTOWAZA_DATA, recent });
        const { q } = run;
        run = CORE.runAnswer(run, { solvedBy: solve(q, run.eased, rng) });
        const got = run.results.at(-1);
        recent = [...recent, CORE.questionKey(q)].slice(-12);
        send({ type: 'answer', eid: `${id}:${++n}`, mode, land: q.land, d: got.d, solvedBy: got.solvedBy,
          q: mode === 'review' ? run.questions[n - 1] : CORE.questionRef(q), primes: q.factors || [], kira: got.kira, card: q.t, marks: {} });
      }
      const sum = CORE.runSummary(run);
      if (mode === 'chest') send({ type: 'chest', eid: `${id}:end`, land, stage, solved: sum.cleared, xp: sum.xp }, 'たからばこ');
      else send({ type: 'runEnd', eid: `${id}:end`, mode, land, stage, floor, cleared: sum.cleared, stars: sum.stars, climb: sum.climb, xp: sum.xp,
        firstCount: sum.firstCount, comboMax: sum.comboMax, ms: 60000 }, { stage: stage === 8 ? 'ボス' : 'ステージ', trial: 'ちからだめし', tower: '塔', review: 'リベンジ' }[mode]);
      if (aside.length) s = { ...s, review: [...aside.filter(old => !s.review.some(x => x.id === old.id)), ...s.review].slice(-60) };
      return sum;
    },
    duel(opts, hand) {
      const got = duel({ ...opts, seed: seed * 10000 + ++no }, hand);
      send({ type: 'speedEnd', eid: `s${no}`, ...opts, shards: got.mode === 'solo' ? got.shards : got.me, won: got.won, stars: got.stars, ms: got.ms }, opts.mode === 'solo' ? 'ひとり' : '対戦');
    }
  };
  return me;
}
// 素数スピードの1戦。hand(様子, この数で外した回数, 乱数) → [押すまでのms, 手]
function duel(opts, hand) {
  let s = SPEED.speedInit(opts), t = 0, cpu = null, mine = null, key = '', no = 0, missed = 0;
  const rng = CORE.makeRng(opts.seed);
  const send = ev => {
    const r = SPEED.speedStep(s, { t, ...ev });
    s = r.state;
    if (r.cpu === 'replan') { const plan = SPEED.speedCpuPlan(s); cpu = plan && { at: t + plan.delay, ev: { ...plan.action, who: 'cpu', step: plan.step } }; }
    return r.fx;
  };
  send({ type: 'start' });
  while (s.phase !== 'done') {
    if (s.questionNo !== no) { no = s.questionNo; missed = 0; }
    if (s.phase === 'play' && key !== `${s.step}/${s.freeAt.me}`) {
      key = `${s.step}/${s.freeAt.me}`;
      const [ms, move] = hand(s, missed, rng);
      mine = { at: Math.max(t, s.freeAt.me) + ms, ev: { ...move, who: 'me', step: s.step } };
    }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(v => v !== null).map(v => ({ at: v, ev: { type: 'tick' } }));
    const next = [...due, cpu, mine].filter(Boolean).reduce((a, b) => (b.at < a.at ? b : a));
    if (next === cpu) cpu = null;
    if (next === mine) mine = null;
    t = Math.max(t, next.at);
    if (send(next.ev).some(f => f.type === 'miss' && f.who === 'me')) missed++;
  }
  return { mode: opts.mode, ...SPEED.speedResult(s) };
}
const handOf = (s, i) => (i < s.keys.length ? { type: 'tap', p: s.keys[i] } : { type: 'declare' });
const MASH_LEFT = (s, missed) => [200, handOf(s, missed % (s.keys.length + 1))];   // 左から200msの連打
// speed.test.js の「上手な人」と同じ速さとまちがい
const QUICK = (s, missed, rng) => {
  const p = CORE.smallestFactor(s.rem), ms = s.rem === p && p > 7 ? 4200 : { 2: 800, 3: 1300, 5: 800, 7: 2800, 11: 3300 }[p] || 4200;
  const wrong = s.keys.filter(k => s.rem % k !== 0), slip = wrong.length > 0 && rng() < 0.05;
  return [ms * (0.75 + 0.5 * rng()), slip ? { type: 'tap', p: pickKey(wrong, rng) } : CORE.isPrime(s.rem) ? { type: 'declare' } : { type: 'tap', p }];
};
// 勧められた行き先のとおりに、1つの国を最後まで。ステージごとの、クリアまでの回数（練習の回も数える）
// そのステージだけを、クリアするまでの回数
function runsToClear(land, stage, solve, seed) {
  const me = child(solve, seed);
  me.s.last.land = land;
  me.s.lands[land].open = stage;
  for (let runs = 1; ; runs++) {
    const next = S.nextTarget(me.s, REAL);
    if (me.play({ mode: 'stage', land, stage: next.stage, assist: next.assist }).cleared) return runs;
  }
}
function runsPerStage(land, solve, seed) {
  const me = child(solve, seed), runs = Array(9).fill(0);
  me.s.last.land = land;
  for (let i = 0; i < 400 && !me.s.lands[land].stages[8].clears; i++) {
    const { stage, assist } = S.nextTarget(me.s, REAL);
    runs[me.s.lands[land].open]++;
    me.play({ mode: 'stage', land, stage, assist });
  }
  assert.ok(me.s.lands[land].stages[8].clears, `${land} を最後までクリアできない`);
  return runs.slice(1);
}

test('21節 線A: 出来事の列をでたらめに流しても、クリア・勝ち・リベンジの成功・たからばこ・ひとりの取った数 のほかでは、経験値もクエストも進まない', t => {
  const seen = { 進まない出来事: 0, うまくいった出来事: 0, 増えた: 0 };
  for (let seed = 1; seed <= 40; seed++) {
    const rng = CORE.makeRng(2000 + seed), int = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1)), one = list => pickKey(list, rng), yes = () => rng() < 0.5;
    const s0 = fresh({ xp: one([0, 280, 5000]) });   // 遊びが開く前と後
    for (const land of CORE.LANDS) for (let i = 1; i <= 8; i++) if (yes()) s0.lands[land].stages[i] = { stars: 3, clears: 1, chest: 'ready' };
    let s = s0, day = T0;
    for (let i = 0; i < 500; i++) {
      if (rng() < 0.02) day = S.addDays(day, 1);
      const land = one(CORE.LANDS), stage = int(1, 8), solvedBy = one(['first', 'retry', 'shown']);
      // うまくいっていない時も、数だけは大きく渡す
      const loud = { xp: { first: 50, retry: 50, bonus: 50, total: int(1, 2000) }, bonusXp: 500, answersXp: 500, firstCount: int(0, 10), comboMax: int(0, 10), combo: int(0, 10), stars: int(0, 3), climb: int(0, 3), ms: 1000 };
      const ev = { eid: eid(), ...one([
        () => ({ ...loud, type: 'answer', mode: one(['stage', 'trial', 'tower', 'review', 'chest']), land, d: int(1, 12), solvedBy, q: CORE.genQuestion(land, int(1, 3), rng, { kotowaza: KOTOWAZA_DATA }), primes: [2, 3], kira: yes(), marks: { horn: yes() } }),
        () => ({ ...loud, type: 'runEnd', mode: one(['stage', 'trial', 'tower', 'review']), land, stage, floor: int(1, 80), cleared: one([true, false, false, undefined, 1]) }),
        () => ({ ...loud, type: 'speedEnd', mode: 'vs', rival: int(0, 7), strength: one(['easy', 'normal', 'hard']), shards: int(0, 10), won: one([true, false, false, undefined]) }),
        () => ({ ...loud, type: 'speedEnd', mode: 'solo', level: int(1, 8), shards: yes() ? 0 : int(1, 30), won: yes() }),
        () => ({ ...loud, type: 'chest', land, stage, solved: one([true, false, false, undefined]) }),
        () => ({ ...loud, type: 'settings', patch: { sound: one(['off', 'low']) } }),
        () => ({ ...loud, type: 'profile', name: 'あ' })
      ])() };
      const r = S.applyEvent(s, ev, at(day), REAL);
      assertEarned(s, ev, r.state, day);
      seen[isSuccess(ev, s) ? 'うまくいった出来事' : '進まない出来事']++;
      if (r.state.xp > s.xp) seen.増えた++;
      s = r.state;
    }
  }
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.増えた > 1000 && seen.進まない出来事 > 10000, '両方の出来事を十分に流している');
});

const BLIND_CELLS = [['a1 森で小さい順', 'pf', BLIND['森で小さい順']], ['a2 森ででたらめ', 'pf', BLIND['森ででたらめ']],
  ['a4 かけ算で数字をでたらめ', 'mul', BLIND['森で小さい順']], ['a4 分配で数字をでたらめ', 'dl', BLIND['森で小さい順']]];
const FIRST7 = [1, 2, 3, 4, 5, 6, 7];
test('21節 線B ステージ × 見ない役: 1回のクリアは 森1%以下（ステージ2から0.2%以下）・「素数だ！」を先に押す役0.5%以下・かけ算と分配0', t => {
  const over = [];
  const see = (name, land, solve, limit, n, seed) => {
    const got = FIRST7.map(stage => clearRate({ mode: 'stage', land, stage }, solve, n, seed + stage));
    t.diagnostic(`${name}（ステージ1〜7・各${n}回）: ${got.map(pct).join(' ')}`);
    got.forEach((v, i) => { if (v > limit(i + 1)) over.push(`${name} ステージ${i + 1} ${pct(v)}`); });
  };
  for (const [name, land, solve] of BLIND_CELLS) see(name, land, solve, stage => (land !== 'pf' ? 0 : stage === 1 ? 0.01 : 0.002), 5000, 2110);
  for (const [name, solve] of Object.entries(PRIME_FIRST)) see(name, 'pf', solve, () => 0.005, 5000, 2120);
  assert.deepEqual(over, []);
});
test('21節 ステージ・里 × 遅い役 b1・b2: どのステージも平均3.5回以内でクリア（2回届かず→やさしい回を含む）', t => {
  const over = [];
  // b2 は森のステージ7がいちばん線に近い（1回のクリアが約30%）ので、人数を増やして揺れを小さくする
  for (const [name, solve, peopleOf] of [['b1', NEEDS_HINT, () => 1], ['b2', SLOW, (land, stage) => (land === 'pf' && stage === 7 ? 2000 : 200)]]) for (const land of CORE.LANDS) {
    const runs = FIRST7.map(stage => average(Array.from({ length: peopleOf(land, stage) }, (_, i) => runsToClear(land, stage, solve, 2500 + i))));
    const boss = average(Array.from({ length: name === 'b1' ? 1 : 20 }, (_, i) => runsPerStage(land, solve, 2500 + i)[7]));
    t.diagnostic(`${name} ${land} ステージごとの回数: ${runs.map(v => v.toFixed(2)).join(' ')}（参考: ボスは、前の練習こみで ${boss.toFixed(1)}回）`);
    runs.forEach((v, i) => { if (v > 3.5) over.push(`${name} ${land} ステージ${i + 1} ${v.toFixed(2)}回`); });
  }
  assert.deepEqual(over, []);
});
test('21節 遅い役 b2: 1回のクリアは、森のステージ1で55%以上・里のステージ7で25%以上', t => {
  for (const land of CORE.LANDS) {
    const got = FIRST7.map(stage => clearRate({ mode: 'stage', land, stage }, SLOW, land === 'kj' ? 1000 : 4000, 2120 + stage));
    t.diagnostic(`${land}（ステージ1〜7）: ${got.map(pct).join(' ')}`);
    if (land !== 'kj') assert.ok(got[0] >= 0.55, `${land} ${pct(got[0])}`);
    else assert.ok(got[6] >= 0.25, pct(got[6]));
  }
});
test('21節 ステージ・里 × 上手な役: ステージ1〜7を平均1.5回以内', t => {
  for (const land of CORE.LANDS) {
    const got = average(Array.from({ length: 20 }, (_, i) => average(runsPerStage(land, SKILLED_CHILD, 2130 + i).slice(0, 7))));
    t.diagnostic(`${land}: ${got.toFixed(2)}回`);
    assert.ok(got <= 1.5, `${land} ${got}`);
  }
});
test('21節 里 × 見ない役 a3: 1回のクリア0.6%以下・300回の経験値は上手な役の1%以下・運で開くのは平均2ステージまで', t => {
  const { '森で小さい順': guess } = BLIND;
  const rates = [1, 2, 3, 4, 5, 6, 7].map(stage => clearRate({ mode: 'stage', land: 'kj', stage }, guess, 2500, 2140 + stage));
  t.diagnostic(`クリア率（ステージ1〜7・各2500回）: ${rates.map(pct).join(' ')} ／ 合わせて ${pct(average(rates))}`);
  const play300 = (solve, seed) => {
    const me = child(solve, seed);
    let xp = 0;
    for (let i = 0; i < 300; i++) xp += me.play({ mode: 'stage', land: 'kj', stage: me.s.lands.kj.open }).xp.total;
    return { xp, open: me.s.lands.kj.open - 1, cleared: Object.values(me.s.lands.kj.stages).filter(st => st.clears).length };
  };
  const blind = Array.from({ length: 10 }, (_, i) => play300(guess, 2150 + i)), good = Array.from({ length: 2 }, (_, i) => play300(SKILLED_CHILD, 2150 + i));
  const share = average(blind.map(b => b.xp)) / average(good.map(g => g.xp));
  t.diagnostic(`300回の経験値: でたらめ ${average(blind.map(b => b.xp)).toFixed(0)}・上手な役 ${average(good.map(g => g.xp)).toFixed(0)}（${pct(share)}）・開いたステージの平均 ${average(blind.map(b => b.open))}`);
  assert.ok(average(rates) <= 0.006, String(rates));   // どのステージも4択で、当たりやすさは同じ
  assert.ok(share <= 0.01, pct(share));
  assert.ok(average(blind.map(b => b.open)) <= 2);
});
test('21節 線B ボス × 見ない役: 1回のクリアは 森・かけ算・分配0.05%以下、里0.5%以下', t => {
  for (const [name, land, solve] of [...BLIND_CELLS, ...Object.entries(PRIME_FIRST).map(([name, solve]) => [name, 'pf', solve])]) {
    const got = clearRate({ mode: 'stage', land, stage: 8 }, solve, 10000, 2160);
    t.diagnostic(`${name}: ${pct(got)}（10000回）`);
    assert.ok(got <= 0.0005, `${name} ${pct(got)}`);
  }
  const kj = clearRate({ mode: 'stage', land: 'kj', stage: 8 }, BLIND['森で小さい順'], 10000, 2161);
  t.diagnostic(`a3 里: ${pct(kj)}（10000回）`);
  assert.ok(kj <= 0.005, pct(kj));
});
test('21節 ボス × いっぱつ率ごとの役: ボスのクリア率はステージ7以下・上手な役は90%以上（まもり3）', t => {
  // 同じ子が、同じ問題の並びの出来ばえで両方に挑む（運の差を無くして比べる）
  for (const land of CORE.LANDS) for (const p of [0.3, 0.5, 0.7, 0.85]) {
    const RUNS = land === 'kj' ? 1500 : 4000;
    const rng = CORE.makeRng(2170), won = { 7: 0, 8: 0 };
    for (let i = 0; i < RUNS; i++) {
      const outs = Array.from({ length: 10 }, () => rate(p)(null, false, rng));
      for (const stage of [7, 8]) {
        let k = 0;
        if (trip({ mode: 'stage', land, stage }, () => outs[k++], CORE.makeRng(i + 1)).cleared) won[stage]++;
      }
    }
    t.diagnostic(`${land} いっぱつ${p}: ステージ7 ${pct(won[7] / RUNS)}・ボス ${pct(won[8] / RUNS)}`);
    assert.ok(won[8] <= won[7], `${land} ${p}`);
    if (p === 0.85) assert.ok(won[8] / RUNS >= 0.9, `${land} ${pct(won[8] / RUNS)}`);
  }
});
test('21節 やさしい回: 見ない役のクリア率はふつうの回と1ポイント以内・b1 はクリアできる', t => {
  for (const [name, land, solve] of [...BLIND_CELLS, ['a3 里で4択をでたらめ', 'kj', BLIND['森で小さい順']]]) {
    const n = land === 'kj' ? 1000 : 3000, diffs = [1, 3, 5, 7, 8].map(stage => clearRate({ mode: 'stage', land, stage, assist: true }, solve, n, 2180 + stage) - clearRate({ mode: 'stage', land, stage }, solve, n, 2190 + stage));
    t.diagnostic(`${name}: 差 ${diffs.map(pct).join(' ')}`);
    assert.ok(diffs.every(d => Math.abs(d) <= 0.01), name);
  }
  for (const land of CORE.LANDS) for (let stage = 1; stage <= 8; stage++) {
    const m = trip({ mode: 'stage', land, stage, assist: true }, NEEDS_HINT, CORE.makeRng(stage));
    assert.deepEqual([m.cleared, m.stars, m.xp.total > 0], [true, 1, true]);
  }
});
test('21節 線B ちからだめし × 見ない役: 1回の合格は 森・かけ算・分配0.1%以下、「素数だ！」を先に押す役0.5%以下、里2%以下', t => {
  const over = [], stages = [2, 3, 4, 5, 6, 7, 8];
  const see = (name, land, solve, n, limit) => {
    const got = stages.map(stage => clearRate({ mode: 'trial', land, stage }, solve, n, 2210 + stage));
    t.diagnostic(`${name}（ステージ2〜8・各${n}回）: ${got.map(pct).join(' ')} ／ 合わせて ${pct(average(got))}`);
    if (average(got) > limit) over.push(`${name} ${pct(average(got))}`);
  };
  for (const [name, land, solve] of BLIND_CELLS) see(name, land, solve, land === 'pf' ? 10000 : 3000, 0.001);
  for (const [name, solve] of Object.entries(PRIME_FIRST)) see(name, 'pf', solve, 10000, 0.005);
  see('a3 里', 'kj', BLIND['森で小さい順'], 4000, 0.02);
  assert.deepEqual(over, []);
});
test('21節 線B 塔 × 見ない役: 300回で通過は1%以下', t => {
  for (const [name, solve] of Object.entries(BLIND)) {
    const shares = Array.from({ length: 20 }, (_, i) => {
      const rng = CORE.makeRng(2230 + i);
      let floor = 1, passed = 0;
      for (let k = 0; k < 300; k++) { const m = trip({ mode: 'tower', floor }, solve, rng); if (m.cleared) { passed++; floor += m.climb; } }
      return passed / 300;
    });
    t.diagnostic(`${name}: 平均 ${pct(average(shares))}・いちばん多い種 ${pct(Math.max(...shares))}`);
    assert.ok(average(shares) <= 0.01, name);
  }
});
test('21節 線B 塔・番人 × 見ない役: 1〜12階のどの階でも、通過は1%以下', t => {   // 1つの階に立ち続けた時。登る道の平均だけでは、通りやすい階を見落とす
  const got = Object.entries(BLIND).map(([name, solve]) => [name, Array.from({ length: 12 }, (_, i) => clearRate({ mode: 'tower', floor: i + 1 }, solve, 4000, 2260 + i))]);
  for (const [name, rates] of got) t.diagnostic(`${name}（1〜12階・各4000回）: ${rates.map(pct).join(' ')}`);
  for (const [name, rates] of got) assert.ok(rates.every(r => r <= 0.01), name);
});
test('21節 塔 × 上手な役: 32ステージの直後の最初の問題の段は、ちからの平均−2 以上', t => {
  for (let seed = 1; seed <= 10; seed++) {
    const me = child(SKILLED_CHILD, 2240 + seed);
    let next;
    while ((next = S.nextTarget(me.s, REAL)).kind === 'stage') me.play({ mode: 'stage', land: next.land, stage: next.stage, assist: next.assist });
    const mean = average(CORE.LANDS.map(land => me.s.rating[land]));
    const run = CORE.runNextQuestion(CORE.startRun({ mode: 'tower', floor: next.floor }), CORE.makeRng(seed), { kotowaza: KOTOWAZA_DATA });
    if (seed <= 3) t.diagnostic(`ちからの平均 ${mean.toFixed(1)} → ${next.floor}階・最初の問題の段 ${run.q.d}・レベル${me.level}`);
    assert.ok(run.q.d >= Math.round(mean) - 2, `種${seed} ${run.q.d} / ${mean}`);
  }
});
test('21節 線B リベンジ: 経験値が入る回は、4択のでたらめで2%以下・いっぱつ85%の子で55%以上・1日3回まで', t => {
  const rng = CORE.makeRng(2250);
  const refs = land => Array.from({ length: 3 }, () => CORE.questionRef(CORE.genQuestion(land, 1 + Math.floor(rng() * 8), rng, { kotowaza: KOTOWAZA_DATA })));
  const share = (solve, land, n) => { let got = 0; for (let i = 0; i < n; i++) if (trip({ mode: 'review', questions: refs(land) }, solve, rng).xp.total > 0) got++; return got / n; };
  const blind = share(BLIND['森で小さい順'], 'kj', 8000), good = CORE.LANDS.map(land => share(SKILLED_CHILD, land, 3000));
  t.diagnostic(`でたらめ ${pct(blind)}・いっぱつ85%の子 ${good.map(pct).join(' ')}`);
  assert.ok(blind <= 0.02, pct(blind));
  for (const [name, solve] of [['森で小さい順', BLIND['森で小さい順']], ['森ででたらめ', BLIND['森ででたらめ']], ...Object.entries(PRIME_FIRST)]) {
    const got = share(solve, 'pf', 8000);
    t.diagnostic(`${name}（森の3問）: ${pct(got)}`);
    assert.ok(got <= 0.02, `${name} ${pct(got)}`);
  }
  assert.ok(good.every(g => g >= 0.55), String(good));
  const me = child(() => 'first', 1);
  const xps = [1, 2, 3, 4, 5].map(() => { me.play({ mode: 'review', questions: refs('mul') }); return me.tally.リベンジ.xp; }).map((v, i, all) => v > (all[i - 1] || 0));
  assert.deepEqual(xps, [true, true, true, false, false]);
});
// 線C: リベンジ（一日の最初に4回まで）・4つの国を rounds 回ずつ・出たたからばこ・ちからだめし・塔・対戦 duels 戦・ひとり1回。30日
const HEAVY = { rounds: 12, duels: 3 };   // 1日48回（約2時間ぶん）
const CHILD_DAY = { rounds: 3, duels: 1 };   // 子どもが遊ぶ量
function month(solve, hand, seed, { rounds, duels } = HEAVY) {   // hand が無ければ、対戦とひとりはしない
  const me = child(solve, seed);
  let day5 = 0;
  const openChests = () => { for (const land of CORE.LANDS) for (let stage = 1; stage <= 8; stage++) if (me.s.lands[land].stages[stage].chest === 'ready') me.play({ mode: 'chest', land, stage }); };
  for (let d = 0; d < 30; d++) {
    me.day = S.addDays(T0, d);
    for (let k = 0; k < 4; k++) { const due = S.reviewDue(me.s, me.now, REAL); if (due.length) me.play({ mode: 'review', questions: due.map(r => r.q) }); }
    for (let k = 0; k < rounds; k++) for (const land of CORE.LANDS) me.play({ mode: 'stage', land, stage: me.s.lands[land].open });
    openChests();
    const { unlocks } = S.summary(me.s, me.now, REAL);
    if (unlocks.trial) for (const land of CORE.LANDS) if (me.s.lands[land].open < 8) me.play({ mode: 'trial', land, stage: me.s.lands[land].open + 1 });
    if (unlocks.tower) me.play({ mode: 'tower', floor: me.s.tower.floor });
    // 相手は1人目のまま（見ない役がいちばん勝ちやすい相手。上手な役も同じ遊び方で比べる）、強さは勧めのとおり
    if (hand && unlocks.speed) for (let k = 0; k < duels; k++) me.duel({ mode: 'vs', rival: 0, strength: SPEED.suggestStrength(me.s.speed.rivals[0]) }, hand);
    if (hand && unlocks.solo) me.duel({ mode: 'solo', level: 1 }, hand);
    if (!day5 && me.level >= 5) day5 = d + 1;
  }
  return { xp: me.s.xp, level: me.level, day5, tally: me.tally };
}
const WAYS = ['ステージ', 'ボス', 'ちからだめし', '塔', 'リベンジ', 'たからばこ', '対戦', 'ひとり', 'クエスト'];
test('21節 線C 全体 × 見ない役: 30日の経験値は上手な役の1%以下・遊び方ごとでも5%以下（1日48回の重い遊び方）', t => {
  const mean = (ends, get) => average(ends.map(get)), of = (e, way, k) => (e.tally[way] ? e.tally[way][k] : 0);
  const good = [1, 2].map(i => month(SKILLED_CHILD, QUICK, 2290 + i));
  const show = ends => WAYS.map(w => `${w} ${mean(ends, e => of(e, w, 'xp')).toFixed(0)}（${mean(ends, e => of(e, w, 'ok')).toFixed(1)}/${mean(ends, e => of(e, w, 'n')).toFixed(0)}回）`).join('・');
  t.diagnostic(`上手な役: ${mean(good, e => e.xp).toFixed(0)}・レベル${good.map(e => e.level)} ／ ${show(good)}`);
  // 上手な役は、ちからだめしが開いた時には先のステージが全部開いていて受けない。1回あたりで比べる
  const rng = CORE.makeRng(2299), trialXp = average(Array.from({ length: 800 }, (_, i) => trip({ mode: 'trial', land: CORE.LANDS[i % 4], stage: 2 + (i % 7) }, SKILLED_CHILD, rng).xp.total));
  const over = [];
  for (const [name, solve] of Object.entries(BLIND)) {
    const ends = Array.from({ length: 20 }, (_, i) => month(solve, MASH_LEFT, 2300 + i)), plain = Array.from({ length: 20 }, (_, i) => month(solve, null, 2300 + i));
    const share = mean(ends, e => e.xp) / mean(good, e => e.xp), reached = plain.filter(e => e.day5).length;
    t.diagnostic(`${name}: ${mean(ends, e => e.xp).toFixed(0)}（上手な役の ${pct(share)}）・レベルの平均 ${mean(ends, e => e.level).toFixed(2)}・レベル5に届いた種 ${ends.filter(e => e.day5).length}/20・参考: 対戦とひとりを除くと ${reached}/20（平均 ${mean(plain, e => e.xp).toFixed(0)}・レベル ${mean(plain, e => e.level).toFixed(2)}） ／ ${show(ends)}`);
    const shares = WAYS.map(w => {
      const base = w === 'ちからだめし' ? trialXp * mean(ends, e => of(e, w, 'n')) : mean(good, e => of(e, w, 'xp')), got = mean(ends, e => of(e, w, 'xp'));
      return [w, got ? got / base : 0];
    });
    t.diagnostic(`${name} 遊び方ごとの比: ${shares.map(([w, v]) => `${w} ${pct(v)}`).join('・')}`);
    if (share > 0.01) over.push(`${name} 全体 ${pct(share)}`);
    for (const [w, v] of shares) if (v > 0.05) over.push(`${name} ${w} ${pct(v)}`);
  }
  assert.deepEqual(over, []);
});

// 許す値: 小さい数の森と4択は、まぐれを0にできない。遊んだ回数だけ積もるので、子どもが30日続ける量で見る
test('21節 線C 全体 × 見ない役: 子どもが遊ぶ量（1日12回と対戦1戦・ひとり1回）の30日で、レベル5に届くのは20通りのうち8つ以下', t => {
  for (const [name, solve] of Object.entries(BLIND)) {
    const ends = Array.from({ length: 20 }, (_, i) => month(solve, MASH_LEFT, 2300 + i, CHILD_DAY)), reached = ends.filter(e => e.day5).length;
    t.diagnostic(`${name}: レベル5に届いた種 ${reached}/20・経験値の平均 ${average(ends.map(e => e.xp)).toFixed(0)}・レベルの平均 ${average(ends.map(e => e.level)).toFixed(2)}`);
    assert.ok(reached <= 8, `${name} ${reached}/20`);
  }
});

// 主ボタンのとおりに進む30日（1日12回）。回り道が、見ない役の近道にならないこと・遅い役の行き止まりを短くすること
function follow(solve, seed, { days = 30, perDay = 12 } = {}) {
  const me = child(solve, seed), seen = { plays: 0, empty: 0, longest: 0, detours: 0, tower: 0 };
  let zero = 0;
  for (let d = 0; d < days; d++) {
    me.day = S.addDays(T0, d);
    for (let k = 0; k < perDay; k++) {
      const { kind, land, stage, floor, assist, detour: away } = S.nextTarget(me.s, REAL), before = me.s.xp;
      me.play({ mode: kind, land, stage, floor, assist });
      seen.plays++;
      if (away) seen.detours++;
      if (kind === 'tower') seen.tower++;
      zero = me.s.xp > before ? 0 : zero + 1;
      if (!zero) continue;
      seen.empty++;
      seen.longest = Math.max(seen.longest, zero);
    }
  }
  return { ...seen, xp: me.s.xp, level: me.level };
}
test('回り道 × 見ない役: 主ボタンのとおりに30日進んでも、経験値は上手な役の1%以下', t => {
  const good = average([1, 2].map(i => follow(SKILLED_CHILD, 2500 + i).xp)), over = [];
  for (const [name, solve] of [...Object.entries(BLIND), ...Object.entries(PRIME_FIRST)]) {
    const ends = Array.from({ length: 20 }, (_, i) => follow(solve, 2510 + i)), share = average(ends.map(e => e.xp)) / good;
    t.diagnostic(`${name}: 平均 ${average(ends.map(e => e.xp)).toFixed(0)}（上手な役 ${good.toFixed(0)} の ${pct(share)}）・レベルの平均 ${average(ends.map(e => e.level)).toFixed(2)}・回り道 ${average(ends.map(e => e.detours)).toFixed(0)}/${ends[0].plays}回`);
    if (share > 0.01) over.push(`${name} ${pct(share)}`);
  }
  assert.deepEqual(over, []);
});
// 段が1つ上がるごとに、いっぱつの対数オッズが 0.5 下がる子（core.test.js の塔の線と同じ坂）。ヒントのある問題は2段やさしく感じる
const SLOPE = half => (q, eased, rng) => { const p = 1 / (1 + Math.exp((q.d - half - (eased ? 2 : 0)) / 2)); return rng() < p ? 'first' : rng() < 0.6 ? 'retry' : 'shown'; };
test('回り道 × 塔で届かない子: 32ステージの後も、経験値の入る回が続けてなくならない（段10で五分の子）', t => {
  const plain = [], away = [];
  for (let seed = 1; seed <= 6; seed++) for (const [on, list] of [[false, plain], [true, away]]) {
    const me = child(SLOPE(10), 2540 + seed);
    for (const land of CORE.LANDS) { me.s.lands[land].open = 8; for (const st of Object.values(me.s.lands[land].stages)) Object.assign(st, { stars: 1, clears: 1 }); me.s.rating[land] = 9; }
    me.s.tower.floor = 45;
    let got = 0;
    for (let i = 0; i < 200; i++) {
      const next = S.nextTarget(me.s, REAL), to = on ? next : { kind: 'tower', floor: me.s.tower.floor }, before = me.s.xp;
      me.play({ mode: to.kind, land: to.land, stage: to.stage, floor: to.floor });
      if (me.s.xp > before) got++;
    }
    list.push(got / 200);
  }
  t.diagnostic(`経験値の入った回: 塔だけ ${pct(average(plain))} → 主ボタンのとおり ${pct(average(away))}`);
  assert.ok(average(away) >= 0.3 && average(away) >= average(plain) * 2, `${pct(average(plain))} → ${pct(average(away))}`);
});
// runsToClear は国を決めて数えるので、回り道（別の国の回）はここで数える
test('回り道 × 遅い役 b2: 行き先のとおりに国も移りながら進んでも、そのステージに挑むのは平均3.5回以内', t => {
  const over = [];
  for (const land of CORE.LANDS) {
    const got = FIRST7.map(stage => {
      const tries = [], all = [];
      for (let i = 0; i < (land === 'pf' && stage === 7 ? 1000 : 200); i++) {
        const me = child(SLOW, 2600 + i);
        me.s.last.land = land;
        me.s.lands[land].open = stage;
        let own = 0, plays = 0;
        while (!me.s.lands[land].stages[stage].clears) {
          const next = S.nextTarget(me.s, REAL);
          me.play({ mode: 'stage', land: next.land, stage: next.stage, assist: next.assist });
          plays++;
          if (next.land === land && next.stage === stage) own++;
        }
        tries.push(own);
        all.push(plays);
      }
      return [average(tries), average(all)];
    });
    t.diagnostic(`${land}（ステージ1〜7・回り道も入れた回数）: ${got.map(([a, b]) => `${a.toFixed(2)}（${b.toFixed(2)}）`).join(' ')}`);
    got.forEach(([a], i) => { if (a > 3.5) over.push(`${land} ステージ${i + 1} ${a.toFixed(2)}回`); });
  }
  assert.deepEqual(over, []);
});

test('21節: 前の版で始めた回の続きを終えても、経験値は二重に入らず、消えもしない（記録とやりかけの両方が前の形）', () => {
  const rng = CORE.makeRng(2400), ctx = { kotowaza: KOTOWAZA_DATA };
  const real = (s, ev) => { const r = S.applyEvent(s, ev, at(T0), REAL); assert.ok(r.applied); return r.state; };
  for (const [left, want] of [[['first', 'first'], 16 + 16 + 40], [['shown', 'shown'], 40], [['first', 'shown'], 16 + 40]]) {
    // 前の版: 答えた時に経験値が記録へ入り、結果に held が無い
    let run = CORE.startRun({ mode: 'stage', land: 'mul', stage: 2 }), s = quiet(fresh());
    const next = solvedBy => { run = CORE.runAnswer(CORE.runNextQuestion(run, rng, ctx), { solvedBy }); return run.results.at(-1); };
    const ev = (got, n) => ({ type: 'answer', eid: `old:${n}`, mode: 'stage', land: 'mul', d: got.d, solvedBy: got.solvedBy, xp: got.xp, q: CORE.questionRef(got.q) });
    for (let n = 1; n <= 4; n++) {
      const got = next(n === 4 ? 'retry' : 'first');
      s = real(s, ev(got, n));
      s = { ...s, xp: s.xp + got.xp };   // 前の版が入れた分
      delete got.held;
    }
    const given = s.xp;
    delete run.perks; delete run.assist; delete run.lowered;
    for (const l of Object.values(s.lands)) delete l.fails;
    for (const d of Object.values(s.days)) delete d.reviewXp;
    // 開き直して、新しい版で続きから
    run = JSON.parse(JSON.stringify(run));
    const read = S.validateState(JSON.parse(JSON.stringify(s)));
    assert.deepEqual([read.ok, read.fixed], [true, []]);
    s = read.state;
    left.forEach((solvedBy, i) => { s = real(s, ev(next(solvedBy), 5 + i)); });
    assert.equal(s.xp, given, '答えでは増えない');
    const sum = CORE.runSummary(run), end = { type: 'runEnd', eid: 'old:end', mode: 'stage', land: 'mul', stage: 2, cleared: sum.cleared, stars: sum.stars, xp: sum.xp, firstCount: sum.firstCount, comboMax: 0, ms: 1000 };
    assert.equal(sum.cleared, true);
    s = real(s, end);
    assert.equal(s.xp - given, sum.xp.total);
    assert.ok(Math.abs(sum.xp.total - want) <= 4, `${sum.xp.total} / ${want}`);   // コンボのおまけの分だけ動く
    assert.equal(S.applyEvent(s, end, at(T0), REAL).applied, false, '同じ番号の終わりは2度入らない');
  }
});

test('つまずきの回数は口（STUCK_AT・BOSS_ASSIST_AT）から読めて、nextTarget の変わり目と同じ', () => {
  const base = S.newState(at(T0), 'stuck', REAL), { land } = base.last;
  const next = patch => S.nextTarget({ ...base, lands: { ...base.lands, [land]: { ...base.lands[land], ...patch } } }, REAL);
  const first = hit => Array.from({ length: 20 }, (_, i) => i + 1).find(hit), boss = { open: CORE.RULES.BOSS_STAGE };
  assert.equal(first(n => next({ fails: n }).assist), S.STUCK_AT);
  assert.equal(first(n => next({ ...boss, bossFails: n }).practice), S.STUCK_AT);
  assert.equal(first(n => next({ ...boss, bossFails: n, practiced: true }).assist), S.BOSS_ASSIST_AT);
});
test('回り道の回数は口（DETOUR_AT・BOSS_DETOUR_AT）から読めて、変わり目と同じ', () => {
  const base = S.newState(at(T0), 'stuck', REAL), { land } = base.last, boss = CORE.RULES.BOSS_STAGE;
  const first = (stage, patch) => Array.from({ length: 20 }, (_, i) => i + 1).find(n => S.nextTarget({
    ...base, last: { ...base.last, run: { mode: 'stage', land, stage, cleared: false } }, lands: { ...base.lands, [land]: { ...base.lands[land], open: stage, ...patch(n) } }
  }, REAL).detour);
  assert.equal(first(3, n => ({ fails: n })), S.DETOUR_AT);
  assert.equal(first(boss, n => ({ bossFails: n, practiced: true })), S.BOSS_DETOUR_AT);
});
