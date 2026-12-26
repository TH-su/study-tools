'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const STORE = require('../adventure-store.js');
const S = require('../adventure-state.js');
const core = require('../adventure-core.js');
const speed = require('../adventure-speed.js');

const MAIN = 'adv_state_v1', BAK = 'adv_state_v1_bak', DAY = 'adv_state_v1_day', SESSION = 'adv_session_v1';
const T0 = '2026-12-25';
const at = (day, h = 12) => Date.parse(day + 'T00:00:00Z') + (h - 9) * 3600000;   // 日本時間の h 時
const NOW = at(T0);
let ids = 0, seq = 0;
const tab = () => STORE.create({ tz: 540, newId: () => 'save-' + (++ids) });
const opened = (storage, now = NOW) => { const s = tab(); return Object.assign(s, { first: s.open({ storage, now }) }); };
const eid = () => 'e' + (++seq);
const answer = o => ({ type: 'answer', eid: eid(), mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', combo: 1, q: { land: 'pf', d: 1, n: 12 }, primes: [], ...o });
const runEnd = o => ({ type: 'runEnd', eid: eid(), mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, comboMax: 0, ms: 1000, ...o });
// 21節: 答えでは経験値が入らないので、経験値で版を見分ける試験は、クリアした回（塔の1階）で増やす
const gain = ({ xp = 10, ...o } = {}) => runEnd({ mode: 'tower', land: undefined, stage: undefined, floor: 1, xp: { first: xp, retry: 0, bonus: 0, total: xp }, ...o });
const saved = (st, key = MAIN) => JSON.parse(st.getItem(key));
const keysOf = st => Array.from({ length: st.length }, (_, i) => st.key(i)).sort();
const dump = st => Object.fromEntries(keysOf(st).map(k => [k, st.getItem(k)]));
const corrupts = st => keysOf(st).filter(k => k.startsWith(MAIN + '_corrupt_'));
const prevs = st => keysOf(st).filter(k => k.startsWith(MAIN + '_prev_'));
const ok = r => { assert.deepEqual([r.ok, r.problem], [true, null]); return r; };
// 書けなくしたり、読めなくしたりできる storage。書いた鍵を控える
function flaky(inner = STORE.memoryStorage()) {
  const f = {
    noWrite: false, noRead: false, silent: false, touched: new Set(), refuse: () => false,
    get length() { if (f.noRead) throw new Error('SecurityError'); return inner.length; },
    key: i => inner.key(i),
    getItem(k) { if (f.noRead) throw new Error('SecurityError'); f.touched.add(k); return inner.getItem(k); },
    setItem(k, v) { f.touched.add(k); if (f.noWrite || f.refuse(k)) throw new Error('QuotaExceededError'); if (!f.silent) inner.setItem(k, v); },
    removeItem(k) { f.touched.add(k); inner.removeItem(k); }
  };
  return f;
}

test('新規で開くと書かれ、開き直すと同じ記録', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  assert.equal(a.first.status, 'new');
  ok(a.commit(gain({}), NOW));
  const b = opened(st);
  assert.equal(b.first.status, 'ok');
  assert.deepEqual(b.first.fixed, []);
  assert.deepEqual(b.get(), a.get());
  assert.equal(b.get().xp, 10);
});

test('2つのタブで交互に commit しても両方の分が残り、一度きりの報酬は1度だけ', () => {
  const st = STORE.memoryStorage(), a = opened(st), b = opened(st);
  ok(a.commit(answer({}), NOW)); ok(b.commit(answer({ land: 'mul' }), NOW)); ok(a.commit(answer({ land: 'dl' }), NOW));
  assert.equal(saved(st).days[T0].solved, 3);
  // 初めての★3・初勝利・同じ番号の出来事
  const r1 = ok(a.commit(runEnd({ stars: 3 }), NOW)), r2 = ok(b.commit(runEnd({ stars: 3 }), NOW));
  const has = (r, type) => r.rewards.some(x => x.type === type);
  assert.deepEqual([has(r1, 'chestReady'), has(r2, 'chestReady')], [true, false]);
  const win = () => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, shards: 10, won: true, stars: 1 });
  const xp = r => r.rewards.find(x => x.type === 'xp').n;
  assert.equal(xp(ok(b.commit(win(), NOW))) - xp(ok(a.commit(win(), NOW))), 50);
  const same = answer({});
  assert.equal(ok(a.commit(same, NOW)).applied, true);
  assert.equal(ok(b.commit(same, NOW)).applied, false);
  assert.deepEqual(b.get(), saved(st));
  assert.equal(saved(st).days[T0].quests.done.length, new Set(saved(st).days[T0].quests.done).size);
});

test('externalChange: ほかのタブの分を読み直す', () => {
  const st = STORE.memoryStorage(), a = opened(st), b = opened(st);
  a.commit(answer({}), NOW);
  assert.equal(b.externalChange('adv_session_v1').changed, false);
  assert.deepEqual(b.externalChange(MAIN), { changed: true, state: a.get(), problem: null });
  a.replace(S.newState(NOW, 'x'), NOW, 'reset');
  assert.equal(b.externalChange(MAIN).problem, 'conflict');
  assert.equal(b.get().saveId, a.get().saveId);
  st.removeItem(MAIN);
  assert.equal(b.externalChange(null).problem, 'gone');
  assert.ok(b.get());
});

test('ほかのタブがやり直した後の commit は当てない（conflict）', () => {
  const st = STORE.memoryStorage(), a = opened(st), b = opened(st);
  ok(a.commit(gain({}), NOW));
  b.session.set({ runId: 'old' });
  ok(a.replace(S.newState(NOW, 'x'), NOW, 'reset'));
  const before = dump(st), r = b.commit(gain({}), NOW);
  assert.deepEqual([r.ok, r.applied, r.problem, r.dropped], [false, false, 'conflict', 0]);
  assert.deepEqual(dump(st), before);
  assert.equal(b.get().xp, 0);
  assert.equal(b.session.get(), null);
  ok(b.commit(gain({}), NOW));   // 読み直した後は、新しい記録の続き
  assert.equal(saved(st).xp, 10);
});

test('conflict で捨てた出来事の数を返す', () => {
  const inner = STORE.memoryStorage(), f = flaky(inner), a = opened(inner), b = opened(f);
  f.noWrite = true;
  b.commit(answer({}), NOW); b.commit(answer({}), NOW);
  a.replace(S.newState(NOW, 'x'), NOW, 'reset');
  const r = b.commit(answer({}), NOW);
  assert.deepEqual([r.problem, r.dropped, b.pending()], ['conflict', 2, 0]);
});

test('起動した後に空・壊れた形へ変わったら書かない（gone）。メモリの分は書き直せる', () => {
  for (const spoil of [st => st.removeItem(MAIN), st => st.setItem(MAIN, '{"v":1'), st => st.setItem(MAIN, '[]'), st => st.setItem(MAIN, '')]) {
    const st = STORE.memoryStorage(), a = opened(st);
    ok(a.commit(gain({}), NOW));
    spoil(st);
    const before = dump(st), r = a.commit(gain({}), NOW);
    assert.deepEqual([r.ok, r.applied, r.problem, r.state.xp], [false, true, 'gone', 20]);
    assert.deepEqual(dump(st), before);
    ok(a.replace(a.get(), NOW, 'restore'));
    assert.equal(saved(st).xp, 20);
    ok(a.commit(gain({}), NOW));
    assert.equal(saved(st).xp, 30);
  }
});

test('書けない間の出来事は、書けるようになった次の commit で先に入る', () => {
  for (const how of ['noWrite', 'silent', 'noRead']) {
    const f = flaky(), a = opened(f);
    ok(a.commit(gain({}), NOW));
    f[how] = true;
    const day1 = at(T0, 23.9), day2 = at('2026-12-26', 0.1);
    const r = a.commit(runEnd({}), day1), dup = gain({});
    assert.deepEqual([r.ok, r.applied, r.problem, a.pending()], [false, true, 'full', 1]);
    a.commit(dup, day1);
    assert.equal(a.commit(dup, day1).applied, false);   // 貯めている分とも二重にならない
    a.commit(gain({}), day2);
    assert.equal(a.pending(), 3);
    const inMemory = a.get();
    f[how] = false;
    assert.equal(saved(f).xp, 10);
    const last = ok(a.commit(gain({}), day2));
    assert.equal(a.pending(), 0);
    assert.deepEqual(last.rewards.filter(x => x.type === 'xp'), [{ type: 'xp', n: 10 }]);   // 報酬は今回の分だけ
    // 起きた日に数える
    assert.deepEqual([saved(f).days[T0].plays, saved(f).days['2026-12-26'].plays], [3, 2]);
    assert.equal(saved(f).xp, inMemory.xp + 10);
    assert.deepEqual(a.get(), saved(f));
  }
});

test('storage が使えない（unavailable）: メモリで遊べ、使えるようになったら入る', () => {
  for (const how of ['noWrite', 'noRead', 'silent']) {
    const f = flaky(); f[how] = true;
    const a = opened(f);
    assert.equal(a.first.status, 'unavailable');
    assert.equal(a.commit(gain({}), NOW).problem, 'full');
    assert.equal(a.commit(gain({}), NOW).state.xp, 20);
    f[how] = false;
    ok(a.commit(gain({}), NOW));
    assert.equal(saved(f).xp, 30);
  }
  // 読めなかっただけで本当の記録があった時は、消さずに続きとして足す
  const inner = STORE.memoryStorage(); opened(inner).commit(gain({ xp: 500 }), NOW);
  const real = saved(inner), f = flaky(inner); f.noRead = true;
  const a = opened(f);
  a.commit(gain({}), NOW);
  f.noRead = false;
  ok(a.commit(gain({}), NOW));
  assert.deepEqual([saved(inner).xp, saved(inner).saveId], [real.xp + 20, real.saveId]);
  // メモリだけで読み込んだ記録は、後の commit で消えない
  for (const back of [false, true]) {
    const h = flaky(); h.noWrite = true;
    const c = opened(h);
    c.commit(gain({}), NOW);
    assert.equal(c.replace({ ...S.newState(NOW, 'x'), xp: 700 }, NOW, 'import').problem, 'full');
    assert.equal(c.commit(gain({}), NOW).state.xp, 710);
    h.noWrite = !back;
    assert.equal(c.commit(gain({}), NOW).state.xp, 720);
    if (back) assert.deepEqual([saved(h).xp, c.pending()], [720, 0]);
  }
  // その後に別の本当の記録が見つかったら、黙って入れ替えずに知らせる
  const hidden = flaky(inner); hidden.noRead = true;
  const d = opened(hidden);
  d.replace({ ...S.newState(NOW, 'x'), xp: 700 }, NOW, 'import');
  hidden.noRead = false;
  const kept = inner.getItem(MAIN);
  assert.equal(d.commit(gain({}), NOW).problem, 'conflict');
  assert.equal(inner.getItem(MAIN), kept);
  // メモリだけの時の やり直し
  const g = flaky(); g.noWrite = true;
  const b = opened(g); b.commit(gain({}), NOW);
  assert.deepEqual([b.replace(S.newState(NOW, 'x'), NOW, 'reset').problem, b.get().xp], ['full', 0]);
});

test('本体が壊れていたら控えから戻り、続けて commit できる（restored）', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  ok(a.commit(gain({}), NOW)); ok(a.commit(gain({}), NOW));
  st.setItem(MAIN, 'こわれた');
  const b = opened(st, NOW + 1000);
  assert.deepEqual([b.first.status, b.get().xp], ['restored', 10]);
  assert.equal(st.getItem(corrupts(st)[0]), 'こわれた');
  ok(b.commit(gain({}), NOW));
  assert.equal(opened(st).get().xp, 20);
  st.removeItem(MAIN);
  assert.equal(opened(st).first.status, 'restored');
});

test('両方壊れ（corrupt）: 書き換えない・退避は3つまで・同じ中身は増やさない', () => {
  const st = STORE.memoryStorage();
  st.setItem(BAK, '{}');
  for (let i = 0; i < 5; i++) {
    st.setItem(MAIN, 'こわれ' + i);
    for (let again = 0; again < 2; again++) {
      const a = opened(st, NOW);   // 時刻が同じでも名前は重ならない
      assert.deepEqual([a.first.status, a.get()], ['corrupt', null]);
      const r = a.commit(answer({}), NOW);
      assert.deepEqual([r.ok, r.applied, r.problem, r.state], [false, false, 'gone', null]);
      assert.equal(a.exportText(), '');
    }
    assert.deepEqual([st.getItem(MAIN), st.getItem(BAK)], ['こわれ' + i, '{}']);
  }
  assert.deepEqual(corrupts(st).map(k => st.getItem(k)), ['こわれ2', 'こわれ3', 'こわれ4']);
  // 新しく始める
  const a = opened(st);
  ok(a.replace(S.newState(NOW, 'x'), NOW, 'reset'));
  ok(a.commit(answer({}), NOW));
  assert.equal(opened(st).first.status, 'ok');
});

test('v>1（newer）は書かない', () => {
  const st = STORE.memoryStorage(), text = JSON.stringify({ v: 2, xp: 5, nazo: 1 });
  st.setItem(MAIN, text);
  const a = opened(st);
  assert.deepEqual([a.first.status, a.get()], ['newer', null]);
  assert.equal(a.commit(answer({}), NOW).problem, 'newer');
  assert.equal(a.replace(S.newState(NOW, 'x'), NOW, 'reset').problem, 'newer');
  assert.deepEqual(dump(st), { [MAIN]: text });
  // 遊んでいる間に新しくなった
  st.removeItem(MAIN);
  const b = opened(st); b.commit(answer({}), NOW);
  st.setItem(MAIN, text);
  const before = dump(st);
  assert.deepEqual([b.commit(answer({}), NOW).problem, b.externalChange(MAIN).problem], ['newer', 'newer']);
  assert.deepEqual(dump(st), before);
});

test('控え: 1つ前の版・壊れた項目のある版は写さない', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  for (let i = 0; i < 3; i++) {
    const before = st.getItem(MAIN);
    ok(a.commit(gain({}), NOW));
    assert.equal(st.getItem(BAK), before);
  }
  const good = st.getItem(BAK), broken = saved(st);
  broken.lands = 'x';
  st.setItem(MAIN, JSON.stringify(broken));
  const r = ok(a.commit(gain({}), NOW));
  assert.equal(st.getItem(BAK), good);
  assert.equal(st.getItem(corrupts(st)[0]), JSON.stringify(broken));
  assert.equal(r.state.xp, 40);
});

test('控えだけ書けない時は、本体を書いて backup:false', () => {
  const f = flaky(), a = opened(f);
  ok(a.commit(gain({}), NOW));
  f.refuse = k => k === BAK;
  const r = ok(a.commit(gain({}), NOW));
  assert.equal(r.backup, false);
  assert.equal(saved(f).xp, 20);
});

test('その日の最初の commit の前の版を残し、1日前へ戻せる', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  ok(a.commit(gain({}), NOW)); ok(a.commit(gain({}), NOW));
  const night = st.getItem(MAIN), day2 = at('2026-12-26');
  for (let i = 0; i < 3; i++) ok(a.commit(gain({}), day2));
  assert.equal(st.getItem(DAY), night);
  const id = a.get().saveId;
  ok(a.restoreFrom('day', day2));
  assert.equal(a.get().xp, 20);
  assert.notEqual(a.get().saveId, id);
  ok(a.restoreFrom('prev', day2));
  assert.equal(a.get().xp, 50);
  assert.equal(a.restoreFrom('nazo', day2).problem, 'none');
  assert.equal(a.restoreFrom('prev').problem, 'invalid');   // now の渡し忘れ
  assert.equal(opened(STORE.memoryStorage()).restoreFrom('prev', NOW).problem, 'none');
});

test('置き換え: 前の版は8つまで（21節）・やりかけは消える・残せない時は置き換えない', () => {
  const f = flaky(), a = opened(f);
  a.session.set({ runId: 'r' });
  for (let i = 1; i <= 10; i++) {
    ok(a.commit(gain({ xp: i }), NOW));
    ok(a.replace(S.newState(NOW, 'x'), NOW, 'reset'));
    assert.equal(a.session.get(), null);
  }
  assert.deepEqual(prevs(f).map(k => saved(f, k).xp).filter(xp => xp > 0), [4, 5, 6, 7, 8, 9, 10], '古い順に押し出す（ほかの1つは、入れかえの前に移した bak）');
  assert.equal(prevs(f).length, 8);
  assert.equal(f.getItem(SESSION), null);
  ok(a.commit(gain({}), NOW));
  f.refuse = k => k.includes('_prev_');
  const before = dump(f), r = a.replace(S.newState(NOW, 'x'), NOW, 'reset');
  assert.deepEqual([r.ok, r.problem, a.get().xp], [false, 'full', 10]);
  assert.deepEqual(dump(f), before);
  assert.equal(a.replace({ v: 1 }, NOW, 'import').problem, 'invalid');
  assert.equal(a.replace(a.get(), NOW, 'nazo').problem, 'invalid');
});

test('21節: 置き換えると、消えるはずだった bak・day も prev に残る（どの status からでも・同じ記録は増やさない）', () => {
  const mark = xp => JSON.stringify({ ...S.newState(NOW, 'k' + xp), xp });
  const xps = st => prevs(st).map(k => saved(st, k).xp);
  for (const [how, main, want] of [['ok', mark(30), [10, 20, 30]], ['restored', 'こわれた', [10, 20]], ['restored', null, [10, 20]]]) {
    const st = STORE.memoryStorage();
    if (main !== null) st.setItem(MAIN, main);
    st.setItem(BAK, mark(20)); st.setItem(DAY, mark(10));
    const a = opened(st);
    assert.equal(a.first.status, how);
    ok(a.replace(S.newState(NOW, 'x'), NOW, 'import'));
    assert.deepEqual(xps(st), want, `${how}: いちばん新しい名前は、直前の版`);
    ok(a.restoreFrom('prev', NOW + 1));
    assert.equal(a.get().xp, want.at(-1), '「ひとつ前」は直前の版');
    for (const day of ['2026-12-26', '2026-12-27']) { ok(a.commit(gain(), at(day))); ok(a.commit(gain(), at(day))); }
    assert.ok([10, 20].every(xp => a.backups().some(b => b.xp === xp)), '遊び続けても残る');
  }
  // 本体が読めず bak も壊れ（corrupt）、day だけが良い時
  const st = STORE.memoryStorage(); st.setItem(MAIN, 'x'); st.setItem(BAK, 'y'); st.setItem(DAY, mark(10));
  const a = opened(st);
  assert.equal(a.first.status, 'corrupt');
  ok(a.replace(S.newState(NOW, 'x'), NOW, 'reset'));
  assert.deepEqual(xps(st), [10]);
  // 移せない時は置き換えない
  const f = flaky(); f.setItem(MAIN, mark(30)); f.setItem(BAK, mark(20));
  const b = opened(f);
  f.refuse = k => k.includes('_prev_');
  const before = dump(f);
  assert.equal(b.replace(S.newState(NOW, 'x'), NOW, 'reset').problem, 'full');
  assert.deepEqual(dump(f), before);
});

test('21節: prev が8つある時の入れかえ。戻す控えそのものが押し出されても、選んだ記録で始まる', () => {
  const st = STORE.memoryStorage(), mark = xp => JSON.stringify({ ...S.newState(NOW, 'k' + xp), xp });
  for (let i = 1; i <= 8; i++) st.setItem(`${MAIN}_prev_${i}`, mark(i));
  st.setItem(MAIN, mark(100)); st.setItem(BAK, mark(90)); st.setItem(DAY, mark(80));
  const a = opened(st);
  ok(a.restoreFrom('prev:1', NOW));
  assert.deepEqual([a.get().xp, saved(st).xp], [1, 1]);
  assert.equal(prevs(st).length, 8);
  assert.ok([80, 90, 100].every(xp => prevs(st).some(k => saved(st, k).xp === xp)));
});

test('21節: 形を直して読んだ記録は、直す前の良い bak を prev へ移してから書く', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  ok(a.commit(gain(), NOW)); ok(a.commit(gain(), NOW));
  const good = st.getItem(BAK), broken = saved(st);
  broken.lands = 'x';
  st.setItem(MAIN, JSON.stringify(broken));
  const b = opened(st);
  assert.deepEqual([b.first.status, b.first.fixed[0]], ['ok', 'lands']);
  ok(b.commit(gain(), NOW)); ok(b.commit(gain(), NOW));   // 2回めで bak は直した版に変わる
  assert.notEqual(st.getItem(BAK), good);
  assert.deepEqual([prevs(st).length, st.getItem(prevs(st)[0])], [1, good]);
  assert.equal(st.getItem(corrupts(st)[0]), JSON.stringify(broken));
  // 移せない時は、直した版で上書きしない
  const f = flaky(); f.setItem(MAIN, JSON.stringify(broken)); f.setItem(BAK, good);
  const c = opened(f);
  f.refuse = k => k.includes('_prev_');
  const r = c.commit(gain(), NOW);
  assert.deepEqual([r.ok, r.applied, r.problem], [false, true, 'full']);
  assert.deepEqual([f.getItem(MAIN), f.getItem(BAK)], [JSON.stringify(broken), good]);
});

const put = o => ({ type: 'settings', eid: eid(), patch: { sound: 'low' }, ...o });
test('検品: 読み込みを2回まちがえても、元の記録へ戻せる。戻しても、元の記録は選べるまま（21節: 控えは8つまで）', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  ok(a.commit(gain({ xp: 1500 }), NOW));
  ok(a.commit({ type: 'profile', eid: eid(), name: 'ハル' }, NOW));
  const wrong = xp => ({ ...S.newState(NOW, 'x'), xp });
  let t = NOW;
  for (const xp of [11, 22]) { ok(a.replace(wrong(xp), t += 1000, 'import')); ok(a.commit(put(), t)); }
  const list = () => a.backups();
  const prevXp = () => list().filter(b => b.source.startsWith('prev:')).map(b => b.xp);
  assert.ok(prevXp().includes(1500));   // 21節: bak・day の分も prev へ移るので、並びは見ない
  // 「ひとつ前」を3回くり返しても、元の記録は選べるまま
  for (let i = 0; i < 3; i++) { ok(a.restoreFrom('prev', t += 1000)); ok(a.commit(gain({ xp: 1 }), t)); assert.ok(prevXp().includes(1500)); }
  const original = list().find(b => b.xp === 1500);
  assert.deepEqual({ ...original, source: '', at: 0 }, { source: '', at: 0, level: core.levelFromXp(1500).level, xp: 1500, name: 'ハル' });
  ok(a.restoreFrom(original.source, t += 1000));
  assert.deepEqual([a.get().xp, a.get().name, saved(st).xp], [1500, 'ハル', 1500]);
  assert.equal(a.restoreFrom('prev:5', t).problem, 'none');
});

test('backups: 残っている控えを新しい順に全部。読めない物は出さない・同じ記録は増やさない', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  assert.deepEqual(a.backups(), []);
  assert.deepEqual(tab().backups(), []);   // open の前
  ok(a.commit(gain({}), NOW)); ok(a.commit(gain({}), NOW + 1000));
  assert.deepEqual(a.backups().map(b => [b.source, b.at, b.xp]), [['bak', NOW + 1000, 10], ['day', NOW, 0]]);
  ok(a.replace(S.newState(NOW, 'x'), NOW + 2000, 'reset'));
  assert.deepEqual(a.backups().map(b => [b.source, b.xp]), [[`prev:${NOW + 2002}`, 20], ['bak', 10], ['day', 0]]);   // 21節: bak・day は prev へも移してあるが、同じ記録は1つだけ出す（名前の数字は移した分だけ進む）
  // 行ったり来たりしても、遊んでいなければ控えは増えない
  for (let i = 1; i <= 6; i++) ok(a.restoreFrom('prev', NOW + 3000 * i));
  assert.equal(prevs(st).length, 3);   // 21節: 20・移した bak の 10・0（day の分と、始めたばかりの記録は同じ）
  // 時刻の控えが無い・壊れた記録（前の形）でも、控えは出る
  st.setItem(MAIN + '_times', '{'); st.setItem(BAK, 'x');
  assert.deepEqual(a.backups().slice(-1), [{ source: 'day', at: null, level: 1, xp: 0, name: '' }]);
  assert.ok(!a.backups().some(b => b.source === 'bak'));
});

test('検品: 本体と bak が無く、ほかの控えだけ残っている時は、新しい記録で始めない（backup）', () => {
  const keep = JSON.stringify({ ...S.newState(NOW, 'k'), xp: 5000 });
  for (const key of [DAY, MAIN + '_prev_5']) {
    const st = STORE.memoryStorage(); st.setItem(key, keep);
    const a = opened(st);
    assert.deepEqual([a.first.status, a.get()], ['backup', null]);
    assert.equal(a.commit(answer({}), NOW).problem, 'gone');
    assert.deepEqual(dump(st), { [key]: keep });
    ok(a.restoreFrom(a.backups()[0].source, NOW));
    assert.equal(a.get().xp, 5000);
    ok(a.commit(answer({}), NOW));
    assert.equal(opened(st).first.status, 'ok');
    // 新しく始めることを選んでも、次の保存で控えが消えない
    const st2 = STORE.memoryStorage(); st2.setItem(key, keep);
    const b = opened(st2);
    ok(b.replace(S.newState(NOW, 'x'), NOW, 'reset'));
    ok(b.commit(answer({}), NOW)); ok(b.commit(answer({}), at('2026-12-26')));
    assert.ok(b.backups().some(x => x.xp === 5000), key);
  }
  // 控えも読めない時は新しく始める。新しい版の控えなら書かない
  const st = STORE.memoryStorage(); st.setItem(DAY, 'こわれた');
  assert.equal(opened(st).first.status, 'new');
  const st3 = STORE.memoryStorage(); st3.setItem(DAY, '{"v":2}');
  assert.equal(opened(st3).first.status, 'newer');
  assert.deepEqual(keysOf(st3), [DAY]);
});

test('20節: 前の形の記録（fails・furigana が無い）は、壊れ扱いにせず続きから遊べる', () => {
  const st = STORE.memoryStorage(), a = opened(st);
  ok(a.commit(gain({}), NOW));
  const old = saved(st);
  delete old.settings.furigana;
  for (const l of Object.values(old.lands)) delete l.fails;
  st.setItem(MAIN, JSON.stringify(old));
  const b = opened(st);
  assert.deepEqual([b.first.status, b.first.fixed, b.get().settings.furigana, b.get().lands.kj.fails], ['ok', [], true, 0]);
  ok(b.commit(gain({}), NOW));
  assert.deepEqual([saved(st).xp, corrupts(st).length, saved(st, BAK).xp], [20, 0, 10]);
});

test('書き出して読み込むと同じ・確かめの答え', () => {
  const a = opened(STORE.memoryStorage());
  a.commit(answer({ solvedBy: 'retry', primes: [2, 3] }), NOW); a.commit(runEnd({ stars: 3 }), NOW); a.commit(gain(), NOW);
  const text = a.exportText(), b = opened(STORE.memoryStorage());
  const c = b.importCheck('\uFEFF' + text);
  assert.deepEqual([c.ok, c.lessXp, c.error], [true, false, null]);
  ok(b.replace(c.state, NOW, 'import'));
  assert.deepEqual({ ...b.get(), saveId: '' }, { ...a.get(), saveId: '' });
  assert.notEqual(b.get().saveId, a.get().saveId);
  b.commit(gain(), NOW);
  assert.equal(b.importCheck(text).lessXp, true);
  for (const [t, error] of [['', 'json'], ['{', 'json'], ['null', 'shape'], ['[]', 'shape'], ['{"a":1}', 'shape'], ['{"v":1,"xp":"5"}', 'shape'], ['{"v":3,"xp":5}', 'newer']]) {
    assert.deepEqual(b.importCheck(t), { ok: false, state: null, lessXp: false, error });
  }
});

test('やりかけと最後の画面', () => {
  const f = flaky(), a = opened(f), run = { runId: 'r1', seq: 3, run: { q: { n: 12 } } };
  assert.equal(a.session.get(), null);
  assert.deepEqual(a.session.set(run), { ok: true, problem: null });
  assert.deepEqual(opened(f).session.get(), run);
  // ほかのタブがやり直した後に、古いタブが書いたやりかけは返さない
  const old = opened(f);
  ok(a.replace(S.newState(NOW, 'x'), NOW, 'reset'));
  old.session.set(run);
  assert.deepEqual([a.session.get(), opened(f).session.get()], [null, null]);
  f.setItem(SESSION, '{こわれ'); assert.equal(a.session.get(), null);
  f.setItem(SESSION, '5'); assert.equal(a.session.get(), null);
  a.session.set(run); a.session.clear(); assert.equal(a.session.get(), null);
  assert.equal(a.viewName.get(), 'home');
  a.viewName.set('zukan'); assert.equal(a.viewName.get(), 'zukan');
  assert.equal(a.viewName.set('nazo').problem, 'invalid'); assert.equal(a.viewName.get(), 'zukan');
  f.setItem('advcfg_view', 'nazo'); assert.equal(a.viewName.get(), 'home');
  f.noWrite = true;
  assert.equal(a.session.set(run).problem, 'full'); assert.equal(a.viewName.set('map').problem, 'full');
});

test('触る鍵は adv_・advcfg_ だけ。ほかのアプリの鍵は前後で同じ', () => {
  const f = flaky(), others = { pf_state: '1', mul_log: '{', dl_x: 'あ', kj_fav: '[]', other: 'z' };
  for (const [k, v] of Object.entries(others)) f.setItem(k, v);
  f.touched.clear();
  const a = opened(f);
  a.commit(answer({}), NOW); a.session.set({ a: 1 }); a.viewName.set('map'); a.externalChange(null);
  a.replace(S.newState(NOW, 'x'), NOW, 'reset'); a.restoreFrom('prev', NOW); a.restoreFrom('bak', NOW); a.restoreFrom('day', NOW);
  f.setItem(MAIN, 'x'); opened(f);
  for (const k of f.touched) assert.match(k, /^(adv|advcfg)_/);
  for (const [k, v] of Object.entries(others)) assert.equal(f.getItem(k), v);
});

test('memoryStorage は外へ何も書かない。ADV_STORE そのものも1つの保存として使える', () => {
  const before = Object.getOwnPropertyNames(globalThis);
  const m = STORE.memoryStorage();
  assert.equal(STORE.open({ storage: m, now: NOW }).status, 'new');
  ok(STORE.commit(answer({}), Date.now()));
  assert.ok(m.length >= 2);
  assert.equal(STORE.memoryStorage().length, 0);
  assert.deepEqual([m.getItem('無い'), m.key(99)], [null, null]);
  m.setItem('n', 5); assert.equal(m.getItem('n'), '5');
  assert.deepEqual(Object.getOwnPropertyNames(globalThis), before);
});

test('ブラウザと同じ読み方（window に出る・core → state → speed → store の順）', () => {
  const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
  const window = {};
  const ctx = vm.createContext({ window });
  for (const f of ['core', 'state', 'speed', 'store']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', `adventure-${f}.js`), 'utf8'), ctx);
  assert.equal(window.ADV_STORE.open({ storage: STORE.memoryStorage(), now: NOW }).status, 'new');
  const r = window.ADV_STORE.commit({ type: 'speedEnd', eid: 'a', mode: 'solo', level: 1, shards: 5 }, NOW);
  assert.deepEqual([r.ok, r.state.xp, window.ADV_STATE.summary(r.state, NOW).level], [true, 10, 1]);
});

/* ---------- 実物の core・speed で1日ぶん遊ぶ ---------- */
test('実物の通し: 答え → ステージ終わり → たからばこ → 対戦 → 次の日のリベンジ', () => {
  const KOTOWAZA = require('../kotowaza-data.js');
  const ctx = { kotowaza: KOTOWAZA }, rng = core.makeRng(20261225);
  const st = STORE.memoryStorage();
  let store = opened(st), runNo = 0;
  const total = { xp: 0 };
  const send = (ev, now) => {
    const before = store.get().xp, r = ok(store.commit(ev, now));
    const told = r.rewards.reduce((n, x) => n + (x.type === 'xp' ? x.n : x.type === 'quest' || x.type === 'questAll' ? x.xp : 0), 0);
    assert.equal(r.applied, true);
    assert.equal(r.state.xp - before, told);
    assert.equal(r.rewards.filter(x => x.type === 'levelup').length, core.levelFromXp(before).level === core.levelFromXp(r.state.xp).level ? 0 : 1);
    assert.deepEqual(S.validateState(saved(st)).fixed, []);
    total.xp += told;
    return r;
  };
  function play(params, solve, now) {
    const runId = 'run' + (++runNo);
    let run = core.startRun({ ...params, level: core.levelFromXp(store.get().xp).level }), n = 0;
    while (!core.runSummary(run).done) {
      run = core.runNextQuestion(run, rng, ctx);
      const q = run.q;
      const asked = params.mode === 'review' ? params.questions[n] : q;
      run = core.runAnswer(run, { solvedBy: solve(n) });
      const got = run.results.at(-1);
      send({ type: 'answer', eid: `${runId}:${n}`, mode: params.mode, land: q.land, d: got.d, solvedBy: got.solvedBy, combo: got.combo, q: asked,
        primes: q.factors || [], kira: got.kira, marks: { horn: q.n % 2 === 0, tail: q.n % 3 === 0, spot: q.n % 5 === 0 }, card: q.land === 'kj' ? q.t : undefined }, now);
      n++;
    }
    const sum = core.runSummary(run);
    assert.deepEqual(sum.items.missed.every(ref => store.get().review.some(x => x.id === core.questionKey(ref) && x.due > S.dayKey(now, 540))), true);
    assert.ok(Object.keys(sum.items.primes).every(p => store.get().primes[p]) && sum.items.kiraPrimes.every(p => store.get().primes[p].kira));
    assert.ok(sum.items.cards.every(t => store.get().cards[t]));
    if (params.mode === 'chest') return send({ type: 'chest', eid: runId + ':end', land: params.land, stage: params.stage, solved: sum.cleared, xp: sum.xp }, now);
    return send({ type: 'runEnd', eid: runId + ':end', mode: params.mode, land: params.land, stage: params.stage, floor: params.floor, cleared: sum.cleared,
      stars: sum.stars, climb: sum.climb, xp: sum.xp, comboMax: sum.comboMax, ms: 120000 }, now);
  }

  // 相手が何もしない対戦を最後まで進め、speedResult をそのまま渡す
  function duel() {
    let g = speed.speedInit({ mode: 'vs', rival: 0, strength: 'normal', seed: 5 }), t = 0;
    g = speed.speedStep(g, { type: 'start', t }).state;
    while (!speed.speedResult(g).done) {
      t += 300;
      g = speed.speedStep(g, { type: 'tick', t }).state;
      const v = speed.speedView(g, t);
      if (v.phase !== 'play') continue;
      const p = v.keys.find(k => v.rem % k === 0);
      g = speed.speedStep(g, p ? { type: 'tap', t, who: 'me', p, step: v.step } : { type: 'declare', t, who: 'me', step: v.step }).state;
    }
    const end = speed.speedResult(g);
    assert.deepEqual([end.won, end.stars, Number.isInteger(end.ms)], [true, 3, true]);
    const before = store.get().days[T0].ms;
    const r = send({ type: 'speedEnd', eid: 'v1', mode: 'vs', rival: 0, shards: end.me, won: end.won, stars: end.stars, ms: end.ms }, NOW);
    assert.equal(r.rewards.find(x => x.type === 'xp').n, speed.speedXp({ mode: 'vs', rival: 0, shards: end.me, won: true, firstWin: true, replayHalf: false }));
    assert.equal(r.state.days[T0].ms - before, end.ms);
  }

  assert.deepEqual(S.nextTarget(store.get()), { kind: 'stage', land: 'pf', stage: 1 });
  const r = play({ mode: 'stage', land: 'pf', stage: 1 }, () => 'first', NOW);
  assert.ok(r.rewards.some(x => x.type === 'chestReady'));
  play({ mode: 'chest', land: 'pf', stage: 1 }, () => 'first', NOW);
  play({ mode: 'stage', land: 'kj', stage: 1 }, i => (i < 3 ? 'retry' : 'first'), NOW);
  play({ mode: 'stage', land: 'mul', stage: 1 }, i => (i === 1 ? 'shown' : 'first'), NOW);
  play({ mode: 'stage', land: 'dl', stage: 1 }, () => 'first', NOW);
  play({ mode: 'tower', floor: 1 }, () => 'first', NOW);
  assert.ok(S.summary(store.get(), NOW).unlocks.speed);
  duel();
  assert.ok(S.isRivalOpen(store.get(), 1));
  const today = S.summary(store.get(), NOW, { tz: 540 });
  assert.deepEqual([today.today.plays, today.streak.count, today.next], [6, 1, { kind: 'stage', land: 'dl', stage: 2 }]);
  assert.equal(store.get().review.length, 4);

  // 次の日。開き直して、期限の来たリベンジを全部
  const day2 = at('2026-12-26');
  store = opened(st, day2);
  assert.equal(store.first.status, 'ok');
  const due = S.reviewDue(store.get(), day2, { tz: 540 });
  assert.equal(due.length, 4);
  // 21節: リベンジは1回に3問まで。4つなら2回に分かれる
  play({ mode: 'review', questions: due.map(x => x.q).slice(0, 3) }, () => 'first', day2);
  play({ mode: 'review', questions: due.map(x => x.q).slice(3) }, () => 'first', day2);
  assert.ok(store.get().review.every(x => x.step === 1 && x.due === '2026-12-29'));
  play({ mode: 'stage', land: 'pf', stage: 2 }, () => 'first', day2);
  const m = S.summary(store.get(), day2, { tz: 540 });
  assert.deepEqual([m.streak.count, m.today.plays, m.reviewDue, m.rank], [2, 3, 0, '7級']);
  assert.equal(store.get().xp, total.xp);
  assert.equal(store.get().days[T0].xp + store.get().days['2026-12-26'].xp, total.xp);
});

test('置き換える前の版を残す数は、口（PREV_KEEP）から読めて、実際に残る数と同じ', () => {
  const store = STORE.create(), storage = STORE.memoryStorage();
  store.open({ storage, now: NOW });
  for (let i = 1; i <= 20; i++) store.replace({ ...S.newState(NOW + i, 'keep'), xp: i }, NOW + i, 'import');
  assert.equal(store.backups().length, STORE.PREV_KEEP);
});
