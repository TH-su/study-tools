'use strict';
// クラウド保存（adventure-sync.js）の試験。受け口は、本物の gas/adventure-sync.js の判定（judge_）と行の形をそのまま使う。
// 時計とタイマーは手で進める。合言葉と URL は架空の物。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const SYNC = require('../adventure-sync.js');
const core = require('../adventure-core.js');

const G = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'gas', 'adventure-sync.js'), 'utf8'), G);

const MAIN = 'adv_state_v1', DAY_MS = 86400000, T0 = Date.parse('2026-12-25T03:00:00Z');   // 日本時間の昼
const TOKEN = 'kakuu-no-aikotoba-0123456789', PLACE = 'https://script.google.com/macros/s/KAKUU_noBasho-1/exec', PLACE2 = PLACE.replace('-1/', '-2/');
const link = (u = PLACE, t = TOKEN) => '#sync=' + Buffer.from(JSON.stringify({ u, t })).toString('base64url');
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };
let seq = 0;
const eid = () => 'e' + (++seq);
const gain = (xp = 10) => ({ type: 'runEnd', eid: eid(), mode: 'tower', floor: 1, cleared: true, stars: 1, xp: { first: xp, retry: 0, bonus: 0, total: xp }, comboMax: 0, ms: 1000 });
const answerEv = () => ({ type: 'answer', eid: eid(), mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', combo: 1, q: { land: 'pf', d: 1, n: 12 }, primes: [] });

/* ---------- にせの受け口と時計 ---------- */
function world() {
  const w = { now: T0, timers: [], row: [], calls: [], mode: () => 'ok', token: TOKEN };
  w.cur = () => G.unpack_(w.row);
  w.state = () => { const { text } = w.cur(); return text ? JSON.parse(text) : null; };
  w.setTimeout = (f, ms) => { const t = { f, at: w.now + ms }; w.timers.push(t); return t; };
  w.clearTimeout = t => { w.timers = w.timers.filter(x => x !== t); };
  // 時計を進めて、来た物を順に動かす
  w.pass = async ms => {
    const end = w.now + ms;
    await settle();
    for (;;) {
      const due = w.timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      w.now = Math.max(w.now, due.at);
      w.clearTimeout(due);
      due.f();
      await settle();
    }
    w.now = end;
  };
  // mode: 'ok' ・ 'offline' 届かない ・ 'lost' 届くが返事が無い ・ 'html' ・ 'hang' 返らない ・ 'busy' ・ Promise（終わるまで返事を待たせる）
  w.fetch = async (url, init) => {
    const body = JSON.parse(init.body), call = { url, init, body };
    w.calls.push(call);
    const mode = await w.mode(call);
    if (mode === 'offline') throw new TypeError('Failed to fetch ' + url);
    if (mode === 'hang') return new Promise(() => {});
    if (mode === 'html') return { json: async () => JSON.parse('<!DOCTYPE html>') };
    if (mode === 'busy') return { json: async () => ({ ok: false, error: 'busy' }) };
    if (mode && typeof mode === 'object') return { json: async () => mode };
    const r = G.judge_(w.cur(), body, w.token);
    if (r.next) w.row = G.pack_(r.next, 'x');
    if (mode === 'lost') throw new TypeError('Failed to fetch ' + url);
    const text = JSON.stringify(r.out);
    return { json: async () => JSON.parse(text) };
  };
  w.writes = () => w.calls.filter(c => c.body.action === 'write');
  return w;
}

let ids = 0;
function device(w, { name = '', sound, storage = STORE.memoryStorage(), linked = true, state } = {}) {
  const d = { w, storage, quiet: true, adopts: [], told: 0 };
  if (state) storage.setItem(MAIN, JSON.stringify(state));
  if (linked) storage.setItem('advcfg_sync', JSON.stringify({ u: PLACE, t: TOKEN }));
  // 開き直す（画面を閉じて、また開いた時）
  d.open = () => {
    if (d.dead) d.dead.off = true;
    const life = d.dead = { off: false };
    d.store = STORE.create({ tz: 540, newId: () => 'save-' + (++ids) });
    d.opened = d.store.open({ storage, now: w.now });
    const sync = d.sync = SYNC.create({
      store: d.store, state: S, core, storage, now: () => w.now, clearTimeout: w.clearTimeout,
      setTimeout: (f, ms) => w.setTimeout(() => { if (!life.off) f(); }, ms),
      fetch: async (u, i) => { const r = await w.fetch(u, i); return life.off ? new Promise(() => {}) : r; },   // 閉じた画面には返事が届かない
      random: () => ((++ids * 7919) % 1000) / 1000, quiet: () => d.quiet, onAdopt: kind => d.adopts.push(kind), onStatus: () => { d.told++; d.last = sync.status(); }
    });
    return d;
  };
  d.boot = async () => { d.open(); let r = null; d.sync.boot().then(x => { r = x; }); await settle(); return r; };
  d.play = (xp = 10) => { const r = d.store.commit(gain(xp), w.now); assert.equal(r.ok, true); d.sync.touch(); return d; };
  d.set = patch => d.store.commit({ type: 'settings', eid: eid(), patch }, w.now);
  d.named = n => d.store.commit({ type: 'profile', eid: eid(), name: n, onboarded: true }, w.now);
  d.kind = () => d.sync.status().kind;
  d.xp = () => d.store.get().xp;
  d.prevs = () => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(k => k.startsWith(MAIN + '_prev_')).map(k => JSON.parse(storage.getItem(k)));
  d.seen = () => JSON.parse(storage.getItem('advcfg_sync_seen'));
  d.open();
  if (name) d.named(name);
  if (sound) d.set({ sound });
  return d;
}
// A と B が同じ記録でそろった所から始める
async function pair() {
  const w = world(), a = device(w, { name: 'あか', sound: 'low' }), b = device(w, { name: 'あお', sound: 'off' });
  await a.boot(); a.play(100); await w.pass(5000);
  await b.boot();
  assert.deepEqual([a.kind(), b.kind(), b.xp()], ['ok', 'ok', 100]);
  return { w, a, b };
}
async function forked() {
  const p = await pair();
  p.w.mode = () => 'offline';
  p.b.play(30); await p.w.pass(5000);
  assert.equal(p.b.kind(), 'err');
  p.w.mode = () => 'ok';
  p.a.play(50); await p.w.pass(5000);
  await p.b.sync.syncNow();
  assert.deepEqual([p.b.kind(), p.b.sync.status().conflict.kind], ['conflict', 'fork']);
  return p;
}

/* ---------- 純関数 ---------- */
// 色々な出来事を当てた、中身のある記録
function rich(days = 3) {
  let s = S.newState(T0, 'rich', { tz: 540 });
  const put = (ev, now) => { s = S.applyEvent(s, { eid: eid(), ...ev }, now, { tz: 540 }).state; };
  for (let i = 0; i < days; i++) {
    const now = T0 + i * DAY_MS;
    put({ type: 'answer', mode: 'stage', land: 'pf', d: 1, solvedBy: i % 2 ? 'retry' : 'first', q: { land: 'pf', d: 1, n: 12 }, primes: [2, 2, 3], kira: true, marks: { horn: true } }, now);
    put({ type: 'runEnd', mode: 'stage', land: 'pf', stage: i % 5 + 1, cleared: true, stars: 3, xp: { total: 40 }, firstCount: 8, comboMax: 8, ms: 90000 }, now);
    put({ type: 'speedEnd', mode: 'vs', rival: 0, strength: 'normal', shards: 10, won: true, stars: 2, ms: 60000 }, now);
    put({ type: 'speedEnd', mode: 'solo', level: 1, shards: 9, ms: 50000 }, now);
  }
  return s;
}

test('送る形: 名前・設定・記録の番号が入らず、validateState で直す所が無い', () => {
  const s = { ...rich(), name: 'なまえ', settings: { ...S.newState(0, 'x').settings, sound: 'off' } }, p = SYNC.payload(s);
  assert.deepEqual([p.name, p.settings, p.saveId], ['', S.newState(0, 'x').settings, 'cloud']);
  assert.equal(s.name, 'なまえ');
  const v = S.validateState(p);
  assert.deepEqual([v.ok, v.fixed], [true, []]);
});

test('指紋: 名前・設定・記録の番号・applied・遊んでいない日では変わらず、1問進むと変わる。往復でも変わらない', () => {
  const s = rich(), fp = SYNC.fingerprint(s), deps = { tz: 540 };
  assert.match(fp, /^[0-9a-f]{8}-[0-9a-f]{8}-\d+$/);
  for (const now of [T0 + 2 * DAY_MS, T0 + 9 * DAY_MS]) {   // 遊んだ日・まだ遊んでいない日
    let t = S.applyEvent(s, { type: 'profile', eid: eid(), name: 'べつ' }, now, deps).state;
    for (const patch of [{ sound: 'off' }, { dailyLimit: 3 }, { sky: 'night' }]) t = S.applyEvent(t, { type: 'settings', eid: eid(), patch }, now, deps).state;
    assert.notDeepEqual(t, s);
    assert.equal(SYNC.fingerprint(t), fp);
  }
  assert.equal(SYNC.fingerprint({ ...s, saveId: 'betsu' }), fp);
  assert.equal(SYNC.fingerprint(S.validateState(s).state), fp);
  assert.equal(SYNC.fingerprint(JSON.parse(JSON.stringify(s))), fp);
  assert.equal(SYNC.fingerprint(S.validateState(JSON.parse(JSON.stringify(SYNC.payload(s)))).state), fp);
  assert.notEqual(SYNC.fingerprint(S.applyEvent(s, answerEv(), T0 + 2 * DAY_MS, deps).state), fp);
  assert.notEqual(SYNC.fingerprint(S.applyEvent(s, gain(), T0 + 2 * DAY_MS, deps).state), fp);
});

test('空の記録: 経験値が 0 で、どの日も遊んでいない', () => {
  const s = S.newState(T0, 'x', { tz: 540 }), at = ev => S.applyEvent(s, ev, T0, { tz: 540 }).state;
  assert.equal(SYNC.isEmpty(s), true);
  assert.equal(SYNC.isEmpty(at({ type: 'profile', eid: eid(), name: 'あか', onboarded: true })), true);
  assert.equal(SYNC.isEmpty(at(answerEv())), false);
  assert.equal(SYNC.isEmpty(at(gain())), false);
  assert.equal(SYNC.isEmpty({ ...s, xp: 1 }), false);
});

test('decide: 表の11行と境目（上の行が勝つ）', () => {
  const full = xp => ({ xp, days: { d: { solved: 1, plays: 1 } } }), none = { xp: 0, days: {} };
  const put = ({ cloud, local, ...o } = {}) => {
    const r = SYNC.decide({
      cloud: { rev: 5, fp: 'C', by: 'other', shape: 1, hist: ['A', 'C'], state: full(100), ...cloud },
      local: { fp: 'L', xp: 120, empty: false, saveId: 's', ...local }, seen: { rev: 5, fp: 'C', saveId: 's' }, dev: 'me', shape: 1, ...o
    });
    return r.act + (r.kind ? ':' + r.kind : '');
  };
  const empty = { fp: 'E', xp: 0, empty: true }, swapped = { rev: 5, fp: 'C', saveId: 'mae' }, old = { rev: 3, fp: 'A', saveId: 's' };
  // 1〜3
  assert.equal(put({ cloud: { broken: true, shape: 2 } }), 'broken');
  assert.equal(put({ cloud: { shape: 2, bad: true, state: null } }), 'newer');
  assert.equal(put({ cloud: { shape: 0 } }), 'push');
  assert.equal(put({ cloud: { bad: true, state: null } }), 'bad');
  // 4
  for (const state of [null, none]) {
    assert.equal(put({ cloud: { state }, local: empty }), 'idle');
    assert.equal(put({ cloud: { state } }), 'push');
    assert.equal(put({ cloud: { state }, seen: swapped }), 'push');
  }
  // 5 → 6 → 7
  assert.equal(put({ local: { fp: 'C' }, seen: swapped }), 'same');
  assert.equal(put({ seen: swapped }), 'conflict:swapped');
  assert.equal(put({ local: empty, seen: swapped }), 'conflict:swapped');
  assert.equal(put({ local: empty }), 'adopt');
  assert.equal(put({ local: empty, seen: null }), 'adopt');
  // 足した行（この端末は進んでいない）: 入れかえた時は swapped が先。並び（hist）に無くても続きになる
  assert.equal(put({ local: { fp: 'Z', xp: 50 }, seen: { rev: 3, fp: 'Z', saveId: 's' } }), 'adopt');
  assert.equal(put({ local: { fp: 'Z', xp: 50 }, seen: { rev: 3, fp: 'Z', saveId: 's' }, cloud: { by: 'me' } }), 'adopt');
  assert.equal(put({ local: { fp: 'Z' }, seen: { rev: 3, fp: 'Z', saveId: 'mae' } }), 'conflict:swapped');
  assert.equal(put({ local: { fp: 'Z', xp: 100 }, seen: { rev: 3, fp: 'Z', saveId: 's' } }), 'adopt');
  assert.equal(put({ local: { fp: 'Z', xp: 101 }, seen: { rev: 3, fp: 'Z', saveId: 's' } }), 'conflict:fork');   // クラウドの方が少ない
  assert.equal(put({ local: { fp: 'A', xp: 101 }, seen: { rev: 3, fp: 'A', saveId: 's' } }), 'adopt');   // 並びにあれば、保護者がほかの端末で選んだ物
  // 8
  assert.equal(put(), 'push');
  assert.equal(put({ local: { xp: 100 } }), 'push');
  assert.equal(put({ local: { xp: 99 } }), 'conflict:lower');
  assert.equal(put({ cloud: { by: 'me' }, seen: null }), 'push');
  assert.equal(put({ cloud: { by: 'me' }, seen: old, local: { xp: 99 } }), 'conflict:lower');
  // 9・10
  assert.equal(put({ local: { fp: 'A' }, seen: old }), 'adopt');
  assert.equal(put({ local: { fp: 'A' }, seen: null }), 'adopt');
  assert.equal(put({ seen: old }), 'conflict:fork');
  assert.equal(put({ seen: null }), 'conflict:fork');
});

test('記録の形の番号: newState の項目が変わったら、adventure-sync.js の SHAPE を1つ上げてから、この一覧を直す', () => {
  const names = (o, at) => Object.entries(o).flatMap(([k, v]) => [at + k, ...(v && typeof v === 'object' && !Array.isArray(v) ? names(v, at + k + '.') : [])]);
  const s = S.newState(0, 'x');
  assert.deepEqual([SYNC.SHAPE, Object.keys(s).join(' ')], [1,
    'v saveId createdAt name onboarded xp lands last tower rating primes cards marks review days streak speed stats settings applied']);
  assert.equal(names({ pf: s.lands.pf }, '').slice(0, 9).join(' '), 'pf pf.open pf.fails pf.bossFails pf.practiced pf.stages pf.stages.1 pf.stages.1.stars pf.stages.1.clears');
  assert.deepEqual(Object.keys(s.lands.pf.stages[1]), ['stars', 'clears', 'chest']);
  const inner = ['last', 'tower', 'rating', 'marks', 'streak', 'speed', 'stats', 'settings'].map(k => k + ':' + Object.keys(s[k]).join(','));
  assert.deepEqual(inner, ['last:land,run,back,towerFails', 'tower:floor,best', 'rating:pf,mul,dl,kj', 'marks:horn,tail,spot', 'streak:count,last,tickets,best',
    'speed:rivals,soloBest', 'stats:pf,mul,dl,kj', 'settings:sound,motion,sky,cpu,dailyLimit,breakMin,furigana']);
  const day = Object.values(S.applyEvent(s, answerEv(), T0).state.days)[0];
  assert.equal(names(day, '').filter(k => !k.startsWith('quests.prog.')).join(' '), 'xp solved first plays ms reviewXp lands quests quests.ids quests.prog quests.done quests.all');
});

/* ---------- store に足した2つ ---------- */
test("store の 'sync' は prev・day・bak を動かさない。書けない時はメモリの中も替えない", () => {
  const w = world(), a = device(w, { linked: false });
  a.store.commit(gain(), w.now); a.store.commit(gain(), w.now);
  a.store.session.set({ runId: 'x' });
  const before = [MAIN + '_bak', MAIN + '_day', MAIN + '_times'].map(k => a.storage.getItem(k)), id = a.store.get().saveId;
  const r = a.store.replace({ ...S.newState(T0, 'c'), xp: 500 }, w.now, 'sync');
  assert.deepEqual([r.ok, a.xp(), a.prevs().length, a.store.session.get()], [true, 500, 0, null]);
  assert.notEqual(r.state.saveId, id);
  assert.deepEqual([MAIN + '_bak', MAIN + '_day', MAIN + '_times'].map(k => a.storage.getItem(k)), before);
  // 最初から書けない端末
  const inner = STORE.memoryStorage(), full = { ...inner, get length() { return inner.length; }, setItem() { throw new Error('いっぱい'); } };
  const b = STORE.create({ tz: 540 });
  assert.equal(b.open({ storage: full, now: T0 }).status, 'unavailable');
  assert.equal(b.replace({ ...S.newState(T0, 'c'), xp: 500 }, T0, 'sync').problem, 'full');
  assert.equal(b.get().xp, 0);
});

test('store の keepCopy: 今の記録を変えずに prev へ残す。同じ記録は増やさない', () => {
  const w = world(), a = device(w, { linked: false }), s = { ...S.newState(T0, 'c'), xp: 77 };
  a.store.commit(gain(), w.now);
  const main = a.storage.getItem(MAIN);
  assert.deepEqual(a.store.keepCopy(s, w.now), { ok: true, problem: null });
  assert.deepEqual(a.store.keepCopy({ ...s, saveId: 'betsu' }, w.now + 1), { ok: true, problem: null });
  assert.deepEqual([a.prevs().map(p => p.xp), a.storage.getItem(MAIN), a.xp()], [[77], main, 10]);
  assert.equal(a.store.backups().some(b => b.xp === 77), true);
  assert.equal(a.store.keepCopy({ v: 1 }, w.now).problem, 'invalid');
  assert.equal(a.store.keepCopy(s).problem, 'invalid');
  a.storage.setItem = () => { throw new Error('いっぱい'); };
  assert.equal(a.store.keepCopy({ ...s, xp: 78 }, w.now).problem, 'full');
});

/* ---------- 2台の通し ---------- */
test('通し1: A で進む → B が起動すると A の続きになる（名前と設定は B の物・prev は増えない）', async () => {
  const w = world(), a = device(w, { name: 'あか', sound: 'low' }), b = device(w, { name: 'あお', sound: 'off' });
  assert.deepEqual(await a.boot(), { adopted: false });
  a.play(100); await w.pass(5000);
  assert.deepEqual([w.state().xp, w.state().name, w.state().settings.sound], [100, '', 'mid']);
  assert.deepEqual(await b.boot(), { adopted: true });
  assert.deepEqual([b.xp(), b.store.get().name, b.store.get().settings.sound, b.prevs().length, b.adopts], [100, 'あお', 'off', 0, ['boot']]);
  assert.equal(b.seen().saveId, b.store.get().saveId);
  b.play(20); await w.pass(5000);
  assert.equal(w.state().xp, 120);
  await a.boot();
  assert.deepEqual([a.xp(), a.store.get().name, a.kind()], [120, 'あか', 'ok']);
});

test('通し2: A が閉じる時に送る（返事なし）→ B が続きを進める → A を開くと B の続きになる', async () => {
  const { w, a, b } = await pair();
  a.store.commit(gain(50), w.now);
  w.mode = () => 'lost';
  a.sync.flush(); await settle();
  w.mode = () => 'ok';
  assert.equal(w.state().xp, 150);
  assert.equal((await b.boot()).adopted, true);
  b.play(5); await w.pass(5000);
  assert.equal((await a.boot()).adopted, true);
  assert.deepEqual([a.xp(), a.kind(), a.sync.status().conflict], [155, 'ok', null]);
});

test('通し3: 書き込みが届いて返事だけ失う → さらに進む → 食い違いにならず書ける', async () => {
  const { w, a } = await pair();
  w.mode = c => (c.body.action === 'write' ? 'lost' : 'ok');
  a.play(10); await w.pass(5000);
  assert.deepEqual([a.kind(), w.state().xp], ['err', 110]);
  w.mode = () => 'ok';
  a.play(10); await w.pass(5000);
  assert.deepEqual([a.kind(), w.state().xp], ['ok', 120]);
  // いちばん最初の書き込みの返事を失った時も同じ（控えがまだ無い）
  const w2 = world(), c = device(w2);
  await c.boot();
  w2.mode = () => 'lost'; c.play(10); await w2.pass(5000);
  w2.mode = () => 'ok'; assert.equal(c.seen(), null);
  c.play(10); await c.boot(); await w2.pass(5000);
  assert.deepEqual([c.kind(), w2.state().xp], ['ok', 20]);
});

test('通し4: 閉じる時の送信が2回あり、1回目だけ届く → 食い違いにならない', async () => {
  const { w, a } = await pair();
  a.store.commit(gain(10), w.now);
  w.mode = () => 'lost'; a.sync.flush(); await settle();
  a.store.commit(gain(10), w.now);
  w.mode = () => 'offline'; a.sync.flush(); await settle();
  w.mode = () => 'ok';
  assert.equal(w.state().xp, 110);
  await a.boot(); await w.pass(5000);
  assert.deepEqual([a.kind(), a.xp(), w.state().xp], ['ok', 120, 120]);
});

test('通し5: 両方で進む → 後の方が fork。「この端末の記録」を選ぶと、クラウドの方が名前つきで prev に残る', async () => {
  const { w, a, b } = await forked();
  const { cloud } = b.sync.status().conflict;
  assert.deepEqual([cloud.xp, cloud.name, cloud.settings.sound], [150, 'あお', 'off']);
  b.play(1); await w.pass(5000);   // 食い違っている間も遊べる。クラウドは変わらない
  assert.deepEqual([b.kind(), b.xp(), w.state().xp], ['conflict', 131, 150]);
  assert.deepEqual(await b.sync.choose('device'), { ok: true, problem: null });
  assert.deepEqual([b.kind(), b.xp(), w.state().xp, b.sync.status().conflict], ['ok', 131, 131, null]);
  assert.deepEqual(b.prevs().map(p => [p.xp, p.name, p.settings.sound]), [[150, 'あお', 'off']]);
  await a.boot();
  assert.deepEqual([a.xp(), a.kind()], [131, 'ok']);
});

test('通し5の逆: 「クラウドの記録」を選ぶと、端末の方が prev に残る', async () => {
  const { w, b } = await forked();
  assert.deepEqual(await b.sync.choose('cloud'), { ok: true, problem: null });
  assert.deepEqual([b.kind(), b.xp(), b.store.get().name, w.state().xp, b.adopts.at(-1)], ['ok', 150, 'あお', 150, 'choose']);
  assert.ok(b.prevs().some(p => p.xp === 130 && p.name === 'あお' && p.settings.sound === 'off'));
  b.play(1); await w.pass(5000);
  assert.deepEqual([b.kind(), w.state().xp], ['ok', 151]);
  assert.equal((await b.sync.choose('device')).problem, 'none');
});

test('通し6: やり直し・控えから戻す・読み込みの後は、自動ではクラウドを変えず、黙って取り込みもしない', async () => {
  const swaps = {
    reset: a => a.store.replace(S.newState(a.w.now, 'x'), a.w.now, 'reset'),
    import: a => a.store.replace({ ...S.newState(a.w.now, 'x'), xp: 9999 }, a.w.now, 'import'),
    restore: a => a.store.restoreFrom('bak', a.w.now)
  };
  for (const [name, swap] of Object.entries(swaps)) {
    const { w, a, b } = await pair();
    a.play(10); await w.pass(5000);
    assert.equal(swap(a).ok, true);
    const mine = a.xp();
    a.sync.flush(); a.sync.touch(); await w.pass(5000);
    assert.deepEqual([a.kind(), a.sync.status().conflict.kind, w.state().xp], ['conflict', 'swapped', 110], name);
    await b.boot(); b.play(5); await w.pass(5000);
    await a.sync.syncNow(); await a.boot();
    assert.deepEqual([a.kind(), a.xp(), w.state().xp], ['conflict', mine, 115], name);
    assert.equal((await a.sync.choose('device')).ok, true, name);
    assert.deepEqual([a.kind(), w.state().xp], ['ok', mine], name);
  }
});

test('通し7: 新しい端末は聞かずにクラウドの続きになる。空の端末を先につないでも、空の記録は入れない', async () => {
  const w = world(), c = device(w, { name: 'きい', linked: false });
  assert.deepEqual(c.sync.takeLink('https://example.com/adventure.html' + link()), { ok: true, problem: null });
  await c.sync.syncNow();
  assert.deepEqual([c.kind(), w.writes().length, w.state()], ['idle', 0, null]);
  c.sync.flush(); c.sync.touch(); await w.pass(5000);
  assert.equal(w.writes().length, 0);
  const a = device(w); await a.boot(); a.play(100); await w.pass(5000);
  await c.sync.syncNow();
  assert.deepEqual([c.xp(), c.store.get().name, c.kind(), c.adopts], [100, 'きい', 'ok', ['auto']]);
});

test('通し8: 遊びの途中は取り込まない。静かになったら判定からやり直す（進んでいたら fork）', async () => {
  for (const moved of [false, true]) {
    const { w, a, b } = await pair();
    a.play(50); await w.pass(5000);
    b.quiet = false;
    await b.sync.syncNow(); await w.pass(20000);
    assert.deepEqual([b.kind(), b.xp()], ['wait', 100]);
    if (moved) b.play(7);
    const calls = w.calls.length;
    b.quiet = true; b.sync.touch(); await settle();
    assert.deepEqual([b.kind(), b.xp(), w.calls.length], moved ? ['conflict', 107, calls] : ['ok', 150, calls]);
    assert.deepEqual(b.adopts.slice(1), moved ? [] : ['auto']);
  }
  // 窓を閉じただけで touch が来ない時も、少し後に取り込む
  const { w, a, b } = await pair();
  a.play(50); await w.pass(5000);
  b.quiet = false; await b.sync.syncNow(); b.quiet = true; await w.pass(3000);
  assert.equal(b.xp(), 150);
});

test('通し9: 毎日交互に遊んでも、前からある prev の控えは押し出されない', async () => {
  const { w, a, b } = await pair();
  b.store.keepCopy({ ...S.newState(T0, 'x'), xp: 4321 }, w.now);
  const before = JSON.stringify(b.prevs());
  let xp = 100;
  for (let i = 0; i < 12; i++) {
    await w.pass(DAY_MS);
    await a.boot(); a.play(10); await w.pass(5000);
    await b.boot(); b.play(10); await w.pass(5000);
    assert.deepEqual([b.kind(), w.state().xp, b.xp() - a.xp(), a.xp() > xp], ['ok', b.xp(), 10, true]);   // クエストのごほうびも入る
    xp = b.xp();
  }
  assert.equal(JSON.stringify(b.prevs()), before);
});

test('長く開かなかった端末: 並び（hist）から押し出された後でも、進んでいなければ続きになる。進んでいれば fork', async () => {
  for (const moved of [false, true]) {
    const { w, a, b } = await pair(), { fp } = b.seen();
    if (moved) b.store.commit(gain(1), w.now);
    for (let i = 0; i < 205; i++) { a.play(1); await w.pass(3000); }
    assert.equal(w.cur().hist.includes(fp), false);
    assert.equal((await b.boot()).adopted, !moved);
    assert.deepEqual([b.kind(), b.xp() === a.xp(), b.prevs().length], moved ? ['conflict', false, 0] : ['ok', true, 0]);
  }
});

test('遊びの途中の touch() では書かない。静かになった touch() で1件にまとめて書く。flush と syncNow は途中でも書く', async () => {
  const { w, a } = await pair(), n = w.writes().length, count = () => w.writes().length - n;
  a.quiet = false;
  for (let i = 0; i < 10; i++) { a.play(1); await w.pass(5000); }
  assert.deepEqual([count(), a.kind()], [0, 'wait']);
  a.quiet = true; a.sync.touch(); await w.pass(3000);
  assert.deepEqual([count(), a.kind(), w.state().xp], [1, 'ok', a.xp()]);
  a.quiet = false;
  a.play(1); a.sync.flush(); await settle();
  assert.deepEqual([count(), w.state().xp], [2, a.xp()]);
  a.play(1); await a.sync.syncNow();
  assert.deepEqual([count(), w.state().xp], [3, a.xp()]);
});

test('touch() の後の読み直しの間に遊び始めたら、書かずに待つ', async () => {
  const w = world(), a = device(w);
  let release;
  w.mode = () => new Promise(done => { release = done; });
  a.play(10); await w.pass(3000);
  a.quiet = false; w.mode = () => 'ok'; release('ok'); await settle();
  assert.deepEqual([w.calls.length, w.writes().length, a.kind()], [1, 0, 'wait']);
  a.quiet = true; a.sync.touch(); await w.pass(3000);
  assert.deepEqual([w.writes().length, a.kind()], [1, 'ok']);
});

test('通し10: 保存先を替える・やめると seen と dev が消える。同じリンクの開き直しと、合言葉だけの替えでは消えない', async () => {
  const { w, a } = await pair(), keys = () => ['', '_seen', '_dev'].map(k => a.storage.getItem('advcfg_sync' + k) !== null);
  const dev = a.storage.getItem('advcfg_sync_dev');
  assert.deepEqual(keys(), [true, true, true]);
  a.sync.takeLink(link());
  assert.deepEqual([...keys(), a.storage.getItem('advcfg_sync_dev')], [true, true, true, dev]);
  a.sync.takeLink(link(PLACE, TOKEN + '-atarashii'));
  assert.equal(a.storage.getItem('advcfg_sync_dev'), dev);
  a.sync.takeLink(link(PLACE2));
  assert.deepEqual(keys(), [true, false, false]);
  await a.sync.syncNow();
  assert.equal(w.calls.at(-1).url, PLACE2);
  a.sync.stop();
  assert.deepEqual([...keys(), a.kind()], [false, false, false, 'off']);
  const calls = w.calls.length;
  a.play(); a.sync.flush(); await a.sync.syncNow(); await w.pass(60000);
  assert.deepEqual([w.calls.length, a.xp() > 0], [calls, true]);
});

/* ---------- 失敗 ---------- */
test('つながらない・HTML・busy は err。次のきっかけで送り直し、同じきっかけでは繰り返さない', async () => {
  for (const mode of ['offline', 'html', 'busy']) {
    const { w, a } = await pair();
    w.mode = () => mode;
    const calls = w.calls.length;
    a.play(10); await w.pass(60000);
    assert.deepEqual([a.kind(), w.calls.length], ['err', calls + 1], mode);
    w.mode = () => 'ok';
    a.sync.touch(); await w.pass(3000);
    assert.deepEqual([a.kind(), w.state().xp, a.sync.status().at], ['ok', 110, w.now], mode);
  }
});

test('30秒返らない時は err。後から届いた返事は使わない', async () => {
  const { w, a } = await pair();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  a.play(10); await w.pass(3000);
  assert.equal(a.kind(), 'busy');
  await w.pass(29000); assert.equal(a.kind(), 'busy');
  await w.pass(1000); assert.equal(a.kind(), 'err');
  release('ok'); await settle();
  assert.deepEqual([a.kind(), w.state().xp], ['err', 110]);
  w.mode = () => 'ok';
  await a.sync.syncNow();
  assert.equal(a.kind(), 'ok');
});

test('token・size・state・older・newer・bad は、止めて自動では送り直さない', async () => {
  const refuse = error => w => { w.mode = c => (c.body.action === 'write' ? { ok: false, error } : 'ok'); };
  const cloudIs = (more, text) => w => { w.row = G.pack_({ ...w.cur(), ...more, ...(text && { text: text(w.state()) }) }, 'x'); };
  const cases = [
    ['token', w => { w.token = 'betsu-no-aikotoba-0123456789'; }], ['size', refuse('size')], ['bad', refuse('state')], ['newer', refuse('older')],
    ['newer', cloudIs({ shape: 2 })], ['bad', cloudIs({}, s => JSON.stringify({ ...s, xp: 'x' }))], ['broken', w => { w.row = [...w.row.slice(0, 7), '_{']; }]
  ];
  for (const [kind, spoil] of cases) {
    const { w, a } = await pair();
    spoil(w);
    a.play(10); await a.sync.syncNow();
    assert.equal(a.kind(), kind);
    const calls = w.calls.length;
    a.play(10); a.sync.flush(); await w.pass(60000);
    assert.deepEqual([a.kind(), w.calls.length, a.xp()], [kind, calls, 120], kind);
  }
});

test('token の後、正しい合言葉のリンクを開き直すと続きから送る', async () => {
  const { w, a } = await pair();
  w.token = TOKEN + '-atarashii';
  a.play(10); await w.pass(5000);
  assert.equal(a.kind(), 'token');
  a.sync.takeLink(link(PLACE, w.token));
  assert.equal(a.kind(), 'wait');
  await w.pass(3000);
  assert.deepEqual([a.kind(), w.state().xp], ['ok', 110]);
});

test('broken と repair: 作り直すまで何もしない。ほかの端末は黙って替わらず、保護者が選ぶ', async () => {
  const { w, a, b } = await pair();
  b.play(40); await w.pass(5000);
  assert.equal((await a.sync.repair()).problem, 'none');
  w.row = [...w.row.slice(0, 7), '_{'];
  await a.sync.syncNow();
  assert.equal(a.kind(), 'broken');
  assert.deepEqual(await a.sync.repair(), { ok: true, problem: null });
  assert.deepEqual([a.kind(), w.state().xp, w.cur().rev], ['ok', 100, 3]);
  await b.boot();
  assert.deepEqual([b.kind(), b.xp(), b.sync.status().conflict.kind], ['conflict', 140, 'fork']);
});

test('repair の前に、ほかの端末が先に作り直していたら、上書きせず判定し直す', async () => {
  for (const moved of [true, false]) {
    const { w, a } = await pair(), good = w.row;
    w.row = [...good.slice(0, 7), '_{'];
    await a.sync.syncNow();
    if (moved) a.store.commit(gain(10), w.now);
    const other = { ...JSON.parse(G.unpack_(good).text), xp: 700 }, fp = SYNC.fingerprint(other);
    w.row = G.pack_({ rev: 9, fp, by: 'yoso', shape: 1, hist: [fp], text: G.textOf_(other) }, 'x');
    // 進んでいれば保護者が選ぶ。進んでいなければ、作り直された記録の続きになる
    assert.deepEqual(await a.sync.repair(), moved ? { ok: false, problem: 'conflict' } : { ok: true, problem: null });
    assert.deepEqual([a.kind(), w.state().xp, a.xp() === 700], [moved ? 'conflict' : 'ok', 700, !moved]);
  }
});

test("取り込みが 'full': 端末の記録はそのまま。空きができたら取り込む", async () => {
  const { w, a, b } = await pair();
  a.play(50); await w.pass(5000);
  const setItem = b.storage.setItem;
  b.storage.setItem = (k, v) => { if (k === MAIN) throw new Error('いっぱい'); setItem(k, v); };
  await b.sync.syncNow();
  assert.deepEqual([b.kind(), b.xp(), b.adopts], ['full', 100, ['boot']]);
  b.storage.setItem = setItem;
  await b.sync.syncNow();
  assert.deepEqual([b.kind(), b.xp()], ['ok', 150]);
});

test("控えを残せない（keepCopy が 'full'）・取り込めない時は、選んだ後も何も変えない", async () => {
  const { w, b } = await forked(), setItem = b.storage.setItem;
  b.storage.setItem = (k, v) => { if (k.startsWith(MAIN)) throw new Error('いっぱい'); setItem(k, v); };
  const calls = w.calls.length;
  for (const which of ['device', 'cloud']) assert.deepEqual(await b.sync.choose(which), { ok: false, problem: 'full' });
  assert.deepEqual([b.kind(), b.xp(), w.state().xp, w.calls.length], ['conflict', 130, 150, calls]);
});

test('食い違いの間に、つながらない・クラウドが進んだ時も、選ぶ所は消えない', async () => {
  const { w, a, b } = await forked();
  w.mode = () => 'offline';
  await b.sync.syncNow();
  assert.deepEqual([b.kind(), b.sync.status().conflict.cloud.xp], ['conflict', 150]);
  assert.deepEqual(await b.sync.choose('device'), { ok: false, problem: 'err' });
  assert.equal(b.kind(), 'conflict');
  w.mode = () => 'ok';
  a.play(3); await w.pass(5000);
  assert.deepEqual(await b.sync.choose('device'), { ok: false, problem: 'conflict' });   // 見せていた記録より進んでいた
  assert.deepEqual([b.sync.status().conflict.cloud.xp, w.state().xp], [153, 153]);
  // 選んだのが、読み直しの途中だった時
  a.play(3); await w.pass(5000);
  const reading = b.sync.syncNow(), chosen = b.sync.choose('device');
  await reading;
  assert.deepEqual(await chosen, { ok: false, problem: 'conflict' });
  assert.equal(w.state().xp, 156);
  assert.equal((await b.sync.choose('device')).ok, true);
  assert.equal(w.state().xp, 130);
});

test('1つ前の控えに戻った端末は lower。遊んで追いつくと自動で解ける', async () => {
  const { w, a } = await pair();
  a.play(10); await w.pass(5000);
  a.storage.setItem(MAIN, 'こわれた');
  await a.boot();
  assert.deepEqual([a.opened.status, a.xp(), a.kind(), a.sync.status().conflict.kind], ['restored', 100, 'conflict', 'lower']);
  a.play(10); await w.pass(5000);
  assert.deepEqual([a.kind(), w.state().xp], ['ok', 110]);
});

test('端末の記録が読めない（null）時は、自動では何もしない。restoreFromCloud で始められる', async () => {
  const { w, a } = await pair();
  a.play(10); await w.pass(5000);
  a.storage.setItem(MAIN, 'x'); a.storage.setItem(MAIN + '_bak', 'x');
  const calls = w.calls.length;
  assert.deepEqual(await a.boot(), { adopted: false });
  a.sync.touch(); a.sync.flush(); await a.sync.syncNow(); await w.pass(60000);
  assert.deepEqual([a.opened.status, a.store.get(), w.calls.length], ['corrupt', null, calls]);
  w.mode = () => 'offline';
  assert.deepEqual(await a.sync.restoreFromCloud(), { ok: false, problem: 'err' });
  w.mode = () => 'ok';
  assert.deepEqual(await a.sync.restoreFromCloud(), { ok: true, problem: null });
  assert.deepEqual([a.xp(), a.kind(), a.adopts.at(-1)], [110, 'ok', 'restore']);
  a.play(10); await w.pass(5000);
  assert.deepEqual([a.kind(), w.state().xp], ['ok', 120]);
  const w2 = world(), c = device(w2);
  assert.deepEqual(await c.sync.restoreFromCloud(), { ok: false, problem: 'none' });
});

/* ---------- 起動・送る形・未設定 ---------- */
test('起動は4秒までに終わる。遅れて届いた続きは、静かな時に取り込む', async () => {
  const { w, a, b } = await pair();
  a.play(50); await w.pass(5000);
  let release, result = null;
  w.mode = () => new Promise(done => { release = done; });
  b.open(); b.quiet = false;
  b.sync.boot().then(r => { result = r; });
  await w.pass(3999); assert.equal(result, null);
  await w.pass(1); assert.deepEqual(result, { adopted: false });
  release('ok'); await settle();
  assert.deepEqual([b.kind(), b.xp()], ['wait', 100]);
  w.mode = () => 'ok'; b.quiet = true; b.sync.touch(); await settle();
  assert.deepEqual([b.xp(), b.adopts.at(-1)], [150, 'auto']);
});

test('起動は、書き込みの返事を待たない。つながらない時もすぐ始まる', async () => {
  const { w, a } = await pair();
  a.store.commit(gain(10), w.now);
  w.mode = c => (c.body.action === 'write' ? 'hang' : 'ok');
  assert.deepEqual(await a.boot(), { adopted: false });
  w.mode = () => 'offline';
  assert.deepEqual(await a.boot(), { adopted: false });
});

test('送る間に進んだ分は「送信待ち」になり、次に送る。続けて進んでも3秒ごとにまとめる', async () => {
  const { w, a } = await pair();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  a.play(10); await w.pass(3000);
  a.play(10); w.mode = () => 'ok'; release('ok'); await settle();
  assert.deepEqual([a.kind(), w.state().xp], ['wait', 110]);
  await w.pass(3000);
  assert.deepEqual([a.kind(), w.state().xp], ['ok', 120]);
  const n = w.writes().length;
  for (let i = 0; i < 9; i++) { a.play(1); await w.pass(1000); }
  await w.pass(3000);
  assert.ok(w.writes().length - n <= 4 && w.writes().length - n >= 3);
  assert.equal(w.state().xp, 129);
});

test('送る間にやり直した時は、送れた後も「入れかえた」と分かる', async () => {
  const { w, a } = await pair();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  a.play(10); await w.pass(3000);
  a.store.replace(S.newState(w.now, 'x'), w.now, 'reset');
  w.mode = () => 'ok'; release('ok'); a.sync.touch(); await w.pass(3000);
  assert.deepEqual([a.kind(), a.sync.status().conflict.kind, w.state().xp], ['conflict', 'swapped', 110]);
});

test('やめた後・保存先を替えた後に届いた前の返事は使わない', async () => {
  const { w, a } = await pair();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  a.play(10); await w.pass(3000);
  a.sync.stop();
  release('ok'); await settle();
  assert.deepEqual([a.kind(), a.seen()], ['off', null]);
});

test('通信の形: POST・text/plain・合言葉は本文だけ。閉じる時は keepalive（大きい時は付けない）', async () => {
  const { w, a } = await pair();
  for (const { url, init } of w.calls) {
    assert.equal(url, PLACE);
    assert.deepEqual([init.method, init.headers, init.redirect, init.cache, init.keepalive], ['POST', { 'Content-Type': 'text/plain;charset=UTF-8' }, 'follow', 'no-store', undefined]);
  }
  a.store.commit(gain(1), w.now); a.sync.flush(); await settle();
  assert.deepEqual([w.calls.at(-1).init.keepalive, a.kind()], [true, 'ok']);   // 画面が残っていて返事が届いたら、保存済みになる
  const n = w.calls.length;
  a.sync.flush(); await settle();
  assert.equal(w.calls.length, n);   // 送る物が無い
  const w2 = world(), b = device(w2, { state: { ...rich(400), saveId: 'big' } });
  b.sync.flush(); await settle();
  assert.deepEqual([w2.calls.length, w2.calls[0].init.keepalive, w2.calls[0].body.base], [1, false, 0]);
});

test('閉じる時の送信: ほかの端末が進めていた・まだ読めていない時も、クラウドを上書きしない', async () => {
  const { w, a, b } = await pair();
  b.play(5); await w.pass(5000);
  a.store.commit(gain(50), w.now); a.sync.flush(); await settle();
  assert.equal(w.state().xp, 105);
  const c = device(w, { linked: false });
  c.store.commit(gain(500), w.now); c.sync.takeLink(link()); c.sync.flush(); await settle();
  assert.equal(w.state().xp, 105);
});

test('同じ端末の2つの窓: ほかの窓が取り込んだ・入れかえた事を、画面へ知らせる', async () => {
  const { w, a, b } = await pair(), other = device(w, { storage: b.storage });
  a.play(50); await w.pass(5000);
  await other.sync.syncNow();
  assert.deepEqual([other.xp(), b.xp()], [150, 100]);
  b.sync.touch(); await w.pass(3000);
  assert.deepEqual([b.xp(), b.kind(), b.adopts], [150, 'ok', ['boot', 'tab']]);
  // ほかの窓が先に送っていた時も、古い控えで食い違いにしない
  other.play(5); await w.pass(5000);
  b.play(5); b.sync.flush(); await settle();
  assert.deepEqual([b.kind(), w.state().xp], ['ok', 160]);
});

test('リンク: 全体・#から・中身だけ・折り返しのある貼り付けを受ける。使えない物は、前の設定を変えない', () => {
  const w = world(), code = link().slice(6);
  const padded = Buffer.from(JSON.stringify({ u: PLACE, t: TOKEN })).toString('base64');
  for (const text of ['https://example.com/adventure.html?x=1' + link(), link(), code, ` ${code.slice(0, 20)}\n${code.slice(20)} `, '#sync=' + encodeURIComponent(padded)]) {
    const d = device(w, { linked: false });
    assert.deepEqual(d.sync.takeLink(text), { ok: true, problem: null });
    assert.deepEqual(JSON.parse(d.storage.getItem('advcfg_sync')), { u: PLACE, t: TOKEN });
  }
  const d = device(w), before = d.storage.getItem('advcfg_sync');
  const enc = o => '#sync=' + Buffer.from(JSON.stringify(o)).toString('base64url');
  for (const text of ['', '#sync=', '#sync=%', 'https://example.com/', null, undefined, enc({}), enc(null), enc({ u: 'https://example.com/exec', t: TOKEN }), enc({ u: PLACE + '?x', t: TOKEN }), enc({ u: PLACE, t: 'mijikai' }), enc({ u: PLACE, t: 5 })]) {
    assert.deepEqual(d.sync.takeLink(text), { ok: false, problem: 'bad' });
  }
  d.storage.setItem = () => { throw new Error('いっぱい'); };
  assert.deepEqual(d.sync.takeLink(link(PLACE2)), { ok: false, problem: 'full' });
  assert.equal(d.storage.getItem('advcfg_sync'), before);
});

test('未設定の端末: 通信0件・控えを書かない・起動はすぐ終わる', async () => {
  const w = world(), a = device(w, { linked: false });
  const { timers } = w;
  assert.deepEqual(await a.boot(), { adopted: false });
  a.play(10); a.sync.flush(); assert.deepEqual(await a.sync.syncNow(), { kind: 'off', at: null, conflict: null });
  assert.deepEqual([await a.sync.choose('device'), await a.sync.repair(), await a.sync.restoreFromCloud()].map(r => r.problem), ['none', 'none', 'none']);
  assert.equal(w.timers.length, timers.length);
  await w.pass(DAY_MS);
  assert.equal(w.calls.length, 0);
  for (let i = 0; i < a.storage.length; i++) assert.ok(!a.storage.key(i).startsWith('advcfg_sync'));
  // init の前・storage の無い時・storage が投げる時
  for (const s of [SYNC, SYNC.create({}), SYNC.create({ storage: { getItem() { throw new Error('SecurityError'); } }, fetch: w.fetch })]) {
    assert.deepEqual([s.configured(), s.status().kind, await s.boot()], [false, 'off', { adopted: false }]);
    s.touch(); s.flush();
  }
});

test('init した後は、ADV_SYNC の口がその1つに向く', () => {
  const w = world(), a = device(w), keep = { ...SYNC };
  try {
    assert.equal(SYNC.init({ store: a.store, state: S, core, storage: a.storage, now: () => w.now, setTimeout: w.setTimeout, clearTimeout: w.clearTimeout, fetch: w.fetch }), SYNC);
    assert.equal(SYNC.configured(), true);
    assert.equal(typeof SYNC.decide, 'function');
  } finally {
    Object.assign(SYNC, keep);
  }
});

test('状態・返り値・画面への知らせのどこにも、合言葉と URL が入らない', async () => {
  const { w, a } = await forked();
  const seen = [];
  for (const mode of ['offline', 'html', { ok: false, error: TOKEN + PLACE }, { ok: true, rev: 'x', state: PLACE }]) {
    w.mode = () => mode;
    seen.push(await a.sync.syncNow(), a.sync.status(), await a.sync.choose('device'), await a.sync.repair(), await a.sync.restoreFromCloud());
  }
  assert.ok(!JSON.stringify(seen).includes(TOKEN) && !JSON.stringify(seen).includes('script.google.com'));
  const source = fs.readFileSync(path.join(__dirname, '..', 'adventure-sync.js'), 'utf8');
  assert.doesNotMatch(source, /console\.|catch\s*(\([^)]*\))?\s*\{\s*\}/);
});
