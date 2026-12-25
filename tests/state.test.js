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
  CHEST_BONUS: 70,   // 実物と違う数。state が自分の数を持っていないことを見る
  questionKey: q => q.land + ':' + (q.land === 'pf' ? q.n : q.land === 'kj' ? q.t : q.prompt),
  questionRef: q => (q.land === 'pf' ? { land: 'pf', d: q.d, n: q.n } : q.land === 'kj' ? { land: 'kj', d: q.d, t: q.t, form: q.form } : q),
  calls: []
};
const fakeSpeed = { speedXp: a => { fakeSpeed.last = a; return a.replayHalf ? 10 : 20 + (a.firstWin ? 50 : 0); } };
const D = { core: fakeCore, speed: fakeSpeed, tz: 540 };
const at = (day, h = 12) => Date.parse(day + 'T00:00:00Z') + (h - 9) * 3600000;   // 日本時間の h 時
const T0 = '2026-12-25';
const fresh = (over = {}) => ({ ...S.newState(at(T0), 'save-1'), ...over });
let seq = 0;
const eid = () => 'e' + (++seq);
const answer = o => ({ type: 'answer', eid: eid(), mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', xp: 10, combo: 1, q: { land: 'pf', d: 1, n: 12 }, primes: [], ...o });
const runEnd = o => ({ type: 'runEnd', eid: eid(), mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, bonusXp: 0, comboMax: 0, ms: 1000, ...o });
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

test('外から来た経験値は、整数・0以上・2000まで', () => {
  for (const [xp, want] of [[12.9, 12], [-5, 0], [NaN, 0], ['10', 0], [undefined, 0], [1e9, 2000], [Infinity, 2000]]) {
    const r = apply(quiet(fresh()), answer({ xp }));
    assert.equal(r.state.xp, want, String(xp));
    assert.equal(find(r, 'xp').length, want ? 1 : 0);
  }
  assert.equal(apply(quiet(fresh()), runEnd({ bonusXp: 99999 })).state.xp, 2000);
});

/* ---------- answer ---------- */
test('answer: その日の数・stats・ちから', () => {
  fakeCore.calls.length = 0;
  let s = quiet(fresh());
  s = run(s, [answer({ land: 'mul', d: 3 }), answer({ land: 'mul', d: 3, solvedBy: 'shown', q: mulQ('7×8＝□') }), answer({ land: 'mul', d: 5, mode: 'chest' })]);
  assert.deepEqual(s.stats.mul, { 3: { n: 2, first: 1 }, 5: { n: 1, first: 1 } });
  assert.deepEqual([s.days[T0].solved, s.days[T0].first, s.days[T0].xp, s.days[T0].plays], [3, 2, 30, 0]);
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
  s = run(s, [answer({})], T0);
  assert.equal(s.review[0].due, '2027-01-01');
});

/* ---------- runEnd ---------- */
test('runEnd: ★は最大値・開く・初めての★3だけ たからばこ', () => {
  let r = apply(quiet(fresh()), runEnd({ stars: 2, bonusXp: 30 }));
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

test('chest: ready の時だけ1度・正解なら core のおまけ', () => {
  const s = run(quiet(fresh()), [runEnd({ stars: 3 }), runEnd({ stars: 3, stage: 2 })]);
  const open = o => ({ type: 'chest', eid: eid(), land: 'pf', stage: 1, solved: true, ...o });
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
test('レベルアップ・称号・進化・開く物は境目で1度だけ', () => {
  let r = apply(quiet(fresh({ xp: 98 })), answer({ xp: 1 }));
  assert.deepEqual(types(r), ['xp']);
  r = apply(r.state, answer({ xp: 1 }));
  assert.deepEqual(r.rewards, [{ type: 'xp', n: 1 }, { type: 'levelup', from: 1, to: 2 }, { type: 'unlock', what: 'speed' }]);
  r = apply(r.state, answer({ xp: 1 }));
  assert.deepEqual(types(r), ['xp']);
  // 何段も飛んだ時も levelup は1つ、開く物は全部
  r = apply(r.state, answer({ xp: 400 }));
  assert.deepEqual(r.rewards.slice(1), [{ type: 'levelup', from: 2, to: 6 }, { type: 'title', no: 2 }, { type: 'evolve', from: 1, to: 2 },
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
  let s = withQuests(['first10', 'combo5', 'review3']);
  s = run(s, [answer({ combo: 3 }), answer({ solvedBy: 'retry', combo: 0 }), answer({ mode: 'review', combo: 1 })]);
  assert.deepEqual(p(s), { first10: 2, combo5: 3, review3: 1 });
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
  assert.deepEqual(S.nextTarget(s), { kind: 'stage', land: 'pf', stage: 1 });
  s.last.land = 'dl'; s.lands.dl.open = 5;   // とばした先
  assert.deepEqual(S.nextTarget(s), { kind: 'stage', land: 'dl', stage: 5 });
  clearAll('dl'); s.lands.pf.open = 3; s.lands.mul.open = 2; s.lands.kj.open = 2;
  assert.deepEqual(S.nextTarget(s), { kind: 'stage', land: 'mul', stage: 2 });
  ['pf', 'mul', 'kj'].forEach(clearAll); s.tower.floor = 12;
  assert.deepEqual(S.nextTarget(s), { kind: 'tower', floor: 12 });
});

test('20節: 課題「リベンジを3問」は、自分で解いた問題だけを数える', () => {
  let s = withQuests(['review3', 'stage2', 'star3']);
  const back = solvedBy => answer({ mode: 'review', solvedBy, xp: 0, combo: 0 });
  s = run(s, [back('shown'), back('shown'), back('shown')]);
  assert.deepEqual([s.days[T0].quests.prog, s.xp], [{}, 0]);
  s = run(s, [back('first'), back('retry')]);
  assert.deepEqual([s.days[T0].quests.prog.review3, s.xp], [2, 0]);
  s = run(s, [back('retry')]);
  assert.deepEqual([s.days[T0].quests.done, s.xp], [['review3'], 30]);
});

test('20節: つまずいた時の案内（fails と練習先）', () => {
  const lose = o => runEnd({ cleared: false, stars: 0, ...o });
  let s = quiet(fresh());
  s = run(s, [runEnd({}), runEnd({ stage: 2 })]);   // open は 3
  assert.equal(s.lands.pf.open, 3);
  s = run(s, [lose({ stage: 3 }), lose({ stage: 2 }), lose({ mode: 'trial', stage: 5 }), lose({ land: 'mul' })]);
  assert.deepEqual([s.lands.pf.fails, s.lands.mul.fails], [1, 1], 'いちばん先のステージの分だけを数える');
  s.last.land = 'pf';
  assert.deepEqual(S.nextTarget(s), { kind: 'stage', land: 'pf', stage: 3 });
  s = run(s, [lose({ stage: 3 })]);
  assert.deepEqual(S.nextTarget(s), { kind: 'stage', land: 'pf', stage: 2, practice: true, reason: 'stage' });
  assert.deepEqual(S.summary(s, at(T0), D).next, S.nextTarget(s));
  s = run(s, [runEnd({ stage: 2 })]);   // その国で何かをクリアしたら、もとの行き先へ
  assert.deepEqual([s.lands.pf.fails, S.nextTarget(s)], [0, { kind: 'stage', land: 'pf', stage: 3 }]);
  // ステージ1には手前が無い
  s = run(s, [lose({ land: 'dl' }), lose({ land: 'dl' }), lose({ land: 'dl' })]);
  assert.deepEqual([s.lands.dl.fails, S.nextTarget(s)], [3, { kind: 'stage', land: 'dl', stage: 1 }]);
  // ボス: 5〜7 で★のいちばん少ない所。同じなら番号の大きい方
  for (const [stars, want] of [[[1, 2, 3], 5], [[2, 1, 1], 7], [[3, 3, 3], 7], [[2, 1, 2], 6]]) {
    const b = fresh();
    b.lands.pf.open = 8;
    stars.forEach((n, i) => { b.lands.pf.stages[5 + i] = { stars: n, clears: 1, chest: 'none' }; });
    assert.deepEqual(S.nextTarget(run(b, [lose({ stage: 8 }), lose({ stage: 8 })])), { kind: 'stage', land: 'pf', stage: want, practice: true, reason: 'boss' });
  }
  // ちからだめしに受かっても 0 に戻る
  assert.equal(run(s, [runEnd({ land: 'dl', mode: 'trial', stage: 3 })]).lands.dl.fails, 0);
});

test('20節: 塔は climb の数だけのぼる。塔が開いた時に、ちからの平均からはじめの階を決める', () => {
  const tower = o => runEnd({ mode: 'tower', land: undefined, stage: undefined, ...o });
  let r = apply(quiet(fresh()), tower({ floor: 1, climb: 2 }));
  assert.deepEqual([r.state.tower, find(r, 'towerUp')], [{ floor: 3, best: 2 }, [{ type: 'towerUp', floor: 3, best: 2 }]]);
  for (const climb of [1, undefined, 0, 9, '2']) assert.deepEqual(apply(r.state, tower({ floor: 3, climb })).state.tower, { floor: 4, best: 3 }, String(climb));
  assert.deepEqual(apply(r.state, tower({ floor: 3, climb: 2, cleared: false })).state.tower, r.state.tower);
  // 偽物の core はレベル5（経験値400）で塔が開き、はじめの階は平均×10
  const strong = { ...quiet(fresh({ xp: 399 })), rating: { pf: 2, mul: 3, dl: 4, kj: 5 } };
  r = apply(strong, runEnd({ bonusXp: 1 }));
  assert.ok(find(r, 'unlock').some(x => x.what === 'tower'));
  assert.deepEqual(r.state.tower, { floor: 35, best: 0 });
  assert.deepEqual(S.validateState(r.state, D).state.tower, r.state.tower);
  assert.deepEqual(apply({ ...r.state, rating: strong.rating }, answer({})).state.tower, r.state.tower, '開いた時の1度だけ');
  assert.deepEqual(apply({ ...strong, tower: { floor: 3, best: 2 } }, runEnd({ bonusXp: 1 })).state.tower, { floor: 3, best: 2 });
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
  assert.deepEqual(m.unlocks, { speed: false, trial: false, tower: false });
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
  for (const l of Object.values(old.lands)) delete l.fails;
  const r = S.validateState(old, D);
  assert.deepEqual([r.ok, r.fixed, r.state], [true, [], want]);
  assert.ok(apply(r.state, answer({})).applied);
  old.settings.furigana = 'yes'; old.lands.kj.fails = -1;
  assert.deepEqual(S.validateState(old, D).fixed, ['lands.kj.fails', 'settings.furigana']);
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
  let r = R(fresh({ xp: 39 }), answer({ xp: 1 }));
  assert.deepEqual(r.rewards.filter(x => x.type !== 'quest'), [{ type: 'xp', n: 1 }, { type: 'levelup', from: 1, to: 2 }, { type: 'unlock', what: 'speed' }]);
  // 1つの出来事で上がれるだけ上がり、称号・姿（20節: 3番目の姿はレベル10）・開く物が core の表と合う
  r = R(fresh({ xp: core.totalForLevel(10) - 1 }), answer({ xp: 1 }));
  assert.deepEqual(find(r, 'evolve'), [{ type: 'evolve', from: 2, to: 3 }]);
  r = R(fresh({ xp: core.totalForLevel(5) - 1 }), answer({ xp: 1 }));
  assert.equal(find(r, 'title')[0].no, core.titleFor(5).no);
  assert.deepEqual(find(r, 'unlock'), [{ type: 'unlock', what: 'tower' }]);
  assert.equal(R(fresh({ xp: 1e6 }), answer({ xp: 10 })).state.xp, 1e6 + 10);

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
        send({ type: 'answer', mode: 'stage', land, d: got.d, solvedBy: 'shown', xp: got.xp, combo: got.combo, q: got.q, primes: got.q.factors || [], kira: got.kira, card: got.q.t });
      }
      const end = core.runSummary(trip);
      send({ type: 'runEnd', mode: 'stage', land, stage, cleared: end.cleared, stars: end.stars, bonusXp: end.bonusXp, comboMax: end.comboMax, ms: 60000 });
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
