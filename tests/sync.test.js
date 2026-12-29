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
const { before, skip } = require('./before-hard.js');
const RUN = core.longestRun(), KEPT = 10;   // 1回分の、いちばん多い問題の数（裏）と、段の成績に入る遊び方だけの分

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

test('途中でやめた1回分の線: 裏まで入れると12問。段の成績に入る遊び方（ふつう・ハードなど）は10問', () => {
  assert.deepEqual([core.longestRun(), core.longestRun(mode => S.keeps(mode, 'record'))], [12, 10]);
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
  for (const state of [null, none]) assert.equal(put({ cloud: { state }, local: empty }), 'idle');
  assert.equal(put({ cloud: { state: null } }), 'push');
  assert.equal(put({ cloud: { state: null }, seen: swapped }), 'push');
  // 空の記録がある時は「無い」と分け、下の行へ流す
  assert.equal(put({ cloud: { state: none } }), 'push');   // 最後にそろった時のまま
  assert.equal(put({ cloud: { state: none }, seen: swapped }), 'conflict:swapped');
  assert.equal(put({ cloud: { state: none }, seen: old }), 'conflict:fork');
  assert.equal(put({ cloud: { state: none }, seen: old, local: { fp: 'A' } }), 'adopt');
  // 5 → 6 → 7
  assert.equal(put({ local: { fp: 'C' }, seen: swapped }), 'same');
  assert.equal(put({ seen: swapped }), 'conflict:swapped');
  assert.equal(put({ local: empty, seen: swapped }), 'conflict:swapped');
  // 直された記録の印（6と同じ場所）
  assert.equal(put({ local: { fp: 'C' }, hold: 'L' }), 'same');
  assert.equal(put({ hold: 'L' }), 'adopt');
  assert.equal(put({ hold: 'L', seen: swapped }), 'adopt');   // 取り込む前の控えに戻ると、記録の番号も前の物になる
  assert.equal(put({ hold: 'L', seen: old }), 'conflict:swapped');
  assert.equal(put({ hold: 'naosareta' }), 'conflict:swapped');   // 直された後に進んだ
  assert.equal(put({ hold: 'L', seen: null, local: { ...empty, fp: 'L' } }), 'conflict:swapped');
  assert.equal(put({ hold: 'L', cloud: { by: 'me' }, seen: old }), 'conflict:swapped');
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

test('decide: seen・端末の経験値・クラウドの経験値・指紋・最後に書いた端末の組み合わせ', () => {
  // 端末の指紋: S 最後にそろった時のまま ・ L 変わった（この端末にしか無い進み） ・ H クラウドの並びにある
  const ask = ({ base, up, diff, fp, by, cloudFp = 'C', saveId = 's', hold = null, sent = [], runs = 0, chests = 0, solved = 0 }) => {
    const xp = (base || 0) + (up ? 50 : 0);
    const cloud = { rev: 9, fp: cloudFp, by, shape: 1, hist: ['H', 'C'], state: { xp: xp + diff, days: { d: { solved: 1, plays: 1 } } } };
    const r = SYNC.decide({ cloud, local: { fp, xp, runs: runs ? 'fueta' : 'mae'.slice(0, base === null ? 0 : 3), chests: 2 * (base !== null) + chests, solved: (base === null ? 0 : 70) + solved, empty: false, saveId: 's' },
      seen: base === null ? null : { rev: 3, fp: 'S', saveId, xp: base, runs: 'mae', chests: 2, solved: 70 }, sent, dev: 'me', shape: 1, hold, run: RUN, runKept: KEPT });
    return r.act + (r.kind ? ':' + r.kind : '');
  };
  // 答えの並びは、クラウドの経験値が端末より 多い・同じ・少ない
  const F = 'conflict:fork', L = 'conflict:lower', mine = [L, 'push', 'push'];
  const table = [
    // seen, 経験値が増えた, 指紋, 自分が最後に書いた, ほかの端末が最後に書いた
    [100, false, 'S', ['adopt', 'adopt', 'push'], ['adopt', 'adopt', F]],        // 7b
    [100, false, 'L', mine, ['adopt', 'adopt', F]],                             // 8 ／ 8b
    [100, false, 'H', mine, ['adopt', 'adopt', 'adopt']],                       // 8 ／ 8b・9
    [100, true, 'L', mine, [F, F, F]],                                          // 8 ／ 10
    [100, true, 'H', mine, ['adopt', 'adopt', 'adopt']],                        // 8 ／ 9
    [null, false, 'L', [L, 'push'], ['adopt', 'adopt']],                        // seen が無い端末の基準は 0（クラウドが 0 より少ない事は無い）
    [null, false, 'H', [L, 'push'], ['adopt', 'adopt']],
    [null, true, 'L', mine, [F, F, F]],
    [null, true, 'H', mine, ['adopt', 'adopt', 'adopt']]
  ];
  for (const [base, up, fp, byMe, byOther] of table) for (const [by, want] of [['me', byMe], ['other', byOther]]) {
    assert.deepEqual([10, 0, -10].slice(0, want.length).map(diff => ask({ base, up, diff, fp, by })), want, [base, up, fp, by].join(' '));
  }
  // 守り: 入れかえた・印・送る・黙って取り込む の決まりを、全部の組み合わせで見る
  let n = 0;
  for (const base of [100, null]) for (const up of [false, true]) for (const diff of [10, 0, -10]) for (const fp of ['S', 'L', 'H']) for (const by of ['me', 'other'])
    for (const cloudFp of ['C', 'S']) for (const saveId of ['s', 'mae']) for (const hold of [null, 'L', 'betsu']) {
      const x = { base, up, diff, fp, by, cloudFp, saveId, hold }, act = ask(x), why = JSON.stringify(x);
      n++;
      if (fp === cloudFp) { assert.equal(act, 'same', why); continue; }
      const still = base !== null && cloudFp === 'S';   // クラウドは最後にそろった時のまま
      if (hold) { assert.equal(act, (still && hold === fp) || fp === 'H' ? 'adopt' : 'conflict:swapped', why); continue; }
      if (base !== null && saveId === 'mae') { assert.equal(act, 'conflict:swapped', why); continue; }
      if (act === 'push') assert.ok((still || by === 'me') && diff <= 0, why);
      if (act === 'adopt') assert.ok(!still && (fp === 'H' || (diff >= 0 && (!up || fp === 'S'))), why);
      if (base !== null) {   // seen に経験値が無い時（8b が効かない時）と比べ、変わるのは fork が取り込みになる所だけ
        const cloud = { rev: 9, fp: cloudFp, by, shape: 1, hist: ['H', 'C'], state: { xp: base + (up ? 50 : 0) + diff, days: { d: { solved: 1, plays: 1 } } } };
        const before = SYNC.decide({ cloud, local: { fp, xp: base + (up ? 50 : 0), empty: false, saveId: 's' }, seen: { rev: 3, fp: 'S', saveId, xp: null }, dev: 'me', shape: 1, hold });
        const was = before.act + (before.kind ? ':' + before.kind : '');
        if (was !== act) assert.deepEqual([was, act, up, fp, by], [F, 'adopt', false, 'L', 'other'], why);
      }
    }
  assert.equal(n, 864);
  // 経験値が基準のままでも、回を終えた・宝箱を開けた・1回分より多く答えた時は、fork（黙って取り込まない）。ほかの行の答えは変わらない
  for (const base of [100, null]) for (const diff of [10, 0, -10]) for (const fp of ['L', 'H']) for (const by of ['me', 'other']) for (const cloudFp of ['C', 'S']) for (const hold of [null, 'L'])
    for (const runs of [0, 1]) for (const chests of [0, 1]) for (const solved of [0, 1, KEPT, KEPT + 1, RUN, 40]) {
      const x = { base, up: false, diff, fp, by, cloudFp, hold }, act = ask({ ...x, runs, chests, solved }), plain = ask(x), why = JSON.stringify({ ...x, runs, chests, solved });
      const only8b = plain === 'adopt' && !hold && fp === 'L';
      assert.equal(act, only8b && (runs || chests || solved > KEPT) ? F : plain, why);
    }
  // 送って返事の無い物: 並びにあれば（または今のクラウドなら）、その指紋と経験値が基準。無い時・記録の番号が違う時は、無いのと同じ
  let m = 0;
  for (const base of [100, null]) for (const up of [false, true]) for (const diff of [10, 0, -10]) for (const fp of ['S', 'L', 'H']) for (const by of ['me', 'other'])
    for (const cloudFp of ['C', 'S']) for (const saveId of ['s', 'mae']) for (const hold of [null, 'L']) for (const same of [true, false]) {
      const x = { base, up, diff, fp, by, cloudFp, saveId, hold }, xp = (base || 0) + (up ? 50 : 0) + (same ? 0 : -5), plain = ask(x);
      const mark = { xp, saveId: 's', runs: base === null ? '' : 'mae', chests: base === null ? 0 : 2, solved: base === null ? 0 : 70 };
      assert.equal(ask({ ...x, sent: [{ ...mark, fp: 'todokazu' }] }), plain, JSON.stringify(x));
      // 別の番号の記録が届いていた: seen があれば無いのと同じ。seen が無ければ「入れかえた」（印が先・その後に今の記録も届いていれば、入れかえは済んでいる）
      for (const at of ['H', cloudFp]) {
        const other = { ...mark, fp: at, saveId: 'betsu' }, act = ask({ ...x, sent: [other] }), why = JSON.stringify({ ...x, at });
        assert.equal(act, base !== null || fp === cloudFp || hold ? plain : 'conflict:swapped', why);
        const mine = { ...mark, fp: cloudFp };
        assert.equal(ask({ ...x, sent: [other, mine] }), ask({ ...x, sent: [mine] }), why);
      }
      for (const at of ['H', 'C']) {
        if (at === 'C' && cloudFp !== 'C') continue;
        const act = ask({ ...x, sent: [{ ...mark, fp: at }, { ...mark, fp: 'todokazu', xp: 1 }] }), why = JSON.stringify({ ...x, at, same });
        m++;
        if (fp === cloudFp) assert.equal(act, 'same', why);
        else if (hold) assert.equal(act, (at === cloudFp && fp === hold) || fp === 'H' ? 'adopt' : 'conflict:swapped', why);
        else if (base !== null && saveId === 'mae') assert.equal(act, 'conflict:swapped', why);
        else if (at === cloudFp || by === 'me') assert.ok(act === (diff > 0 ? L : 'push') || (fp === at && diff >= 0 && act === 'adopt'), why + act);
        else assert.equal(act, fp === 'H' || (same && diff >= 0) ? 'adopt' : F, why);
      }
    }
  assert.equal(m, 1728);
});

test('記録の形の番号: newState の項目が変わったら、adventure-sync.js の SHAPE を1つ上げてから、この一覧を直す', () => {
  const names = (o, at) => Object.entries(o).flatMap(([k, v]) => [at + k, ...(v && typeof v === 'object' && !Array.isArray(v) ? names(v, at + k + '.') : [])]);
  const s = S.newState(0, 'x');
  assert.deepEqual([SYNC.SHAPE, Object.keys(s).join(' ')], [6,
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

test('通し8: 遊びの途中でも、返事が届いたその場で取り込む。待つ間に経験値が増えていたら fork（黙って捨てない）', async () => {
  for (const moved of [false, true]) {
    const { w, a, b } = await pair(), n = b.prevs().length;
    a.play(50); await w.pass(5000);
    b.quiet = false;
    let release;
    w.mode = () => new Promise(done => { release = done; });
    const reading = b.sync.syncNow(); await settle();
    if (moved) b.play(7);
    w.mode = () => 'ok'; release('ok'); await reading;
    assert.deepEqual([b.kind(), b.xp(), b.adopts.slice(1), b.prevs().length - n], moved ? ['conflict', 107, [], 0] : ['ok', 150, ['auto'], 0]);
    if (moved) assert.equal(b.sync.status().conflict.kind, 'fork');
  }
});

// 端末 A を隠し、その間に B が続きを進めた所から、A に戻って1問答える（回は終わっていないので経験値は増えない）
async function returned() {
  const p = await pair(), { w, a, b } = p;
  a.sync.flush(); a.quiet = false;
  await b.boot(); b.play(20); await w.pass(5000);
  p.answer = () => { assert.equal(a.store.commit(answerEv(), w.now).ok, true); a.sync.touch(); };
  p.solved = s => Object.values(s.days).reduce((n, d) => n + d.solved, 0);
  return p;
}
test('隠す → もう1台で遊ぶ → 戻って1問答える: 食い違いにならず続きになり、答えた分は prev に残る', async () => {
  const { w, a, b, answer, solved } = await returned();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  const reading = a.sync.syncNow(); await settle();
  answer();
  w.mode = () => 'ok'; release('ok'); await reading;
  assert.deepEqual([a.kind(), a.xp(), a.adopts.at(-1)], ['ok', b.xp(), 'auto']);
  assert.ok(a.prevs().some(p => p.xp === 100 && solved(p) === 1));
  assert.equal(a.seen().saveId, a.store.get().saveId);
  a.quiet = true; a.play(5); await w.pass(5000);   // 次の判定が「入れかえた」にならない
  assert.deepEqual([a.kind(), w.state().xp], ['ok', a.xp()]);
});

test('戻った時の読み取りに失敗したら「保存済み」と見せず、次の touch で（遊びの途中でも）先に読んで取り込む', async () => {
  const { w, a, b, answer, solved } = await returned();
  w.mode = () => 'offline';
  await a.sync.syncNow();
  a.quiet = true; a.sync.touch(); await w.pass(5000);   // 何も進んでいない touch でも 'ok' に戻らない
  assert.equal(a.kind(), 'err');
  await w.pass(30000);   // 2度続けて読めなかったので、間があく
  a.quiet = false; w.mode = () => 'ok';
  const n = w.calls.length;
  answer(); await w.pass(5000);
  assert.equal(w.calls[n].body.action, 'read');
  assert.equal(w.writes().filter(c => w.calls.indexOf(c) >= n).length, 0);
  assert.deepEqual([a.kind(), a.xp()], ['ok', b.xp()]);
  assert.ok(a.prevs().some(p => solved(p) === 1));
});

test('隠す → もう1台 → 戻って1問 をくり返しても、保護者の控えは押し出されない。自動の控えは1つだけ', async () => {
  const { w, a, b } = await pair();
  // やり直しなどの前の版で、控えがいっぱいになっている
  for (let i = 0; i < 8; i++) a.store.keepCopy({ ...S.newState(T0, 'x'), xp: 4000 + i }, w.now);
  const parents = () => a.prevs().map(p => p.xp).filter(xp => xp >= 4000).sort();
  for (let i = 0; i < 10; i++) {
    a.sync.flush(); await b.boot(); b.play(10); await w.pass(5000);
    a.store.commit(answerEv(), w.now);
    const mine = JSON.stringify(a.store.get().days);
    await a.sync.syncNow();
    assert.deepEqual([a.kind(), a.xp(), parents().length, a.prevs().length], ['ok', b.xp(), 8, 9]);
    assert.ok(a.prevs().some(p => JSON.stringify(p.days) === mine));   // 今の途中までの分
    a.play(10); await w.pass(3600000);
  }
});

test('閉じる時の送信が届いて返事だけ失う → もう1台が進める → 戻って1問: 続きになる。届いていなければ fork', async () => {
  for (const [mode, second, want] of [['lost', null, 'ok'], ['offline', null, 'fork'], ['lost', 'offline', 'ok']]) {
    const { w, a, b } = await pair();
    a.store.commit(gain(10), w.now);
    w.mode = () => mode; a.sync.flush(); await settle();
    if (second) { a.store.commit(answerEv(), w.now); w.mode = () => second; a.sync.flush(); await settle(); }   // 2回目は届かない
    w.mode = () => 'ok';
    assert.equal(a.seen().xp, 100);
    await b.boot(); b.play(20); await w.pass(5000);
    a.quiet = false; a.store.commit(answerEv(), w.now);
    const mine = a.xp();
    await a.sync.syncNow();
    if (want === 'ok') {
      assert.deepEqual([a.kind(), a.xp(), a.storage.getItem('advcfg_sync_sent')], ['ok', b.xp(), null]);
      assert.ok(a.prevs().some(p => p.xp === mine));
    } else assert.deepEqual([a.sync.status().conflict.kind, a.xp()], ['fork', mine]);
  }
});

test('返事を失った後、もう1台が動いていなければ、ふつうに続きを書ける。やり直した後は、送った控えを使わない', async () => {
  for (const reset of [false, true]) {
    const { w, a } = await pair();
    a.store.commit(gain(10), w.now);
    w.mode = () => 'lost'; a.sync.flush(); await settle();
    w.mode = () => 'ok';
    if (reset) a.store.replace(S.newState(w.now, 'x'), w.now, 'reset');
    else a.store.commit(answerEv(), w.now);
    await a.sync.syncNow();
    if (reset) assert.deepEqual([a.sync.status().conflict.kind, w.state().xp], ['swapped', 110]);
    else assert.deepEqual([a.kind(), SYNC.fingerprint(w.state())], ['ok', SYNC.fingerprint(a.store.get())]);
  }
});

test('設定した直後の書き込みの返事だけ失った後: やり直した・読み込んだ時は黙って戻さず、保護者が選ぶ。そのまま遊べば続きを書ける', async () => {
  for (const swap of [null, 'reset', 'import']) {
    const w = world(), a = device(w, { linked: false });
    a.store.commit(gain(630), w.now);
    const xp = a.xp();
    w.mode = c => (c.body.action === 'write' ? 'lost' : 'ok');
    a.sync.takeLink(link()); await a.sync.syncNow();
    assert.deepEqual([w.state().xp, a.seen()], [xp, null]);
    w.mode = () => 'ok';
    if (!swap) {
      a.play(10); await a.sync.syncNow();
      assert.deepEqual([a.kind(), w.state().xp], ['ok', a.xp()]);
      continue;
    }
    a.store.replace({ ...S.newState(w.now, 'x'), xp: swap === 'reset' ? 0 : 9000 }, w.now, swap);
    const mine = a.xp();
    a.sync.touch(); a.sync.flush(); await w.pass(5000);
    await a.sync.syncNow(); await a.boot();
    assert.deepEqual([a.kind(), a.sync.status().conflict.kind, a.xp(), w.state().xp], ['conflict', 'swapped', mine, xp], swap);
    // 選んだ物の返事も失って、続きを遊んでも、もう一度は聞かない
    w.mode = c => (c.body.action === 'write' ? 'lost' : 'ok');
    assert.equal((await a.sync.choose('device')).ok, false);
    w.mode = () => 'ok';
    a.play(10); await a.sync.syncNow();
    assert.deepEqual([a.kind(), w.state().xp], ['ok', a.xp()], swap);
  }
});

test('圏外のままクリアできない回を4回 → もう1台で1回クリア → つながる: 黙って消さず、保護者が選ぶ', async () => {
  const { w, a, b } = await pair();
  w.mode = () => 'offline';
  for (let i = 0; i < 4; i++) {
    for (let q = 0; q < 6; q++) a.store.commit(answerEv(), w.now);
    a.store.commit({ type: 'runEnd', eid: eid(), mode: 'stage', land: 'pf', stage: 1, cleared: false, stars: 0, xp: { total: 0 }, firstCount: 2, comboMax: 1, ms: 60000 }, w.now);
    a.sync.touch(); await w.pass(5000);
  }
  a.sync.flush(); await settle();
  const mine = JSON.stringify(a.store.get());
  w.mode = () => 'ok';
  await b.boot(); b.play(50); await w.pass(5000);
  await a.sync.syncNow();
  assert.deepEqual([a.kind(), a.sync.status().conflict.kind, JSON.stringify(a.store.get()) === mine, w.state().xp], ['conflict', 'fork', true, b.xp()]);
});

test('store の自動の控え: 数に入れず1つだけ。bak が自動の控えと同じでも、やり直しの時は別に残す', () => {
  const w = world(), a = device(w, { linked: false }), rec = xp => ({ ...S.newState(T0, 'c'), xp });
  for (let i = 0; i < 9; i++) assert.equal(a.store.keepCopy(rec(100 + i), w.now).ok, true);
  for (const xp of [1, 2]) assert.equal(a.store.keepCopy(rec(xp), w.now, true).ok, true);
  assert.deepEqual(a.prevs().map(p => p.xp).sort((x, y) => x - y), [2, 101, 102, 103, 104, 105, 106, 107, 108]);
  a.store.keepCopy(rec(200), w.now);
  assert.deepEqual([a.prevs().length, a.prevs().some(p => p.xp === 2)], [9, true]);
  assert.equal(a.store.backups().some(b => b.xp === 2), true);
  a.store.commit(gain(30), w.now); a.store.keepCopy(a.store.get(), w.now, true); a.store.commit(gain(5), w.now);   // bak ＝ 自動の控え
  a.store.replace(rec(0), w.now, 'reset');
  a.store.keepCopy(rec(3), w.now, true);
  assert.deepEqual([30, 3].map(xp => a.prevs().some(p => p.xp === xp)), [true, true]);
});

test('経験値が増えない進み（宝箱・負けた対戦・クリアできなかった回・途中でやめた何十問）は、黙って取り込まず、保護者が選ぶ', async () => {
  const lost = () => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, strength: 'normal', shards: 0, won: false, stars: 0, ms: 60000 });
  const failed = () => ({ type: 'runEnd', eid: eid(), mode: 'stage', land: 'pf', stage: 1, cleared: false, stars: 0, xp: { total: 0 }, firstCount: 2, comboMax: 1, ms: 60000 });
  const cases = {
    宝箱: [{ type: 'chest', eid: eid(), land: 'pf', stage: 1, solved: false, xp: { total: 0 } }],
    負けた対戦: [lost()],
    クリアできなかった回: [failed(), failed(), failed()],
    '途中でやめた40問': Array.from({ length: 40 }, answerEv),
    '1回分より1問多い': Array.from({ length: KEPT + 1 }, answerEv),
    '1回分まで': Array.from({ length: KEPT }, answerEv)
  };
  for (const [name, events] of Object.entries(cases)) {
    const { w, a, b } = await pair();
    // ★3 を取って、開けられる宝箱がある所でそろえる
    a.store.commit({ type: 'runEnd', eid: eid(), mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 3, xp: { total: 40 }, firstCount: 10, comboMax: 10, ms: 60000 }, w.now);
    a.sync.touch(); await w.pass(5000);
    await b.boot(); b.play(500); await w.pass(5000);
    const before = a.xp();
    for (const ev of events) assert.equal(a.store.commit(ev, w.now).applied, true, name);
    assert.equal(a.xp(), before, name);
    await a.sync.syncNow();
    if (name === '1回分まで') assert.deepEqual([a.kind(), a.xp()], ['ok', b.xp()]);
    else assert.deepEqual([a.kind(), a.sync.status().conflict && a.sync.status().conflict.kind, a.xp()], ['conflict', 'fork', before], name);
  }
});

test('遅い返事: 取り込んだ後・続きを書いた後に届いても、控えを昔へ戻さない', async () => {
  for (const pulled of [true, false]) {
    const { w, a, b } = await pair();
    a.store.commit(gain(10), w.now);
    let late;
    // 送信は受け口に届き、返事だけが遅れる
    w.mode = c => {
      const r = G.judge_(w.cur(), c.body, w.token);
      w.row = G.pack_(r.next, 'x');
      return new Promise(done => { late = () => done(JSON.parse(JSON.stringify(r.out))); });
    };
    a.sync.flush(); await settle();
    w.mode = () => 'ok';
    if (pulled) { await b.boot(); b.play(20); await w.pass(5000); await a.sync.syncNow(); assert.equal(a.xp(), b.xp()); }
    else { a.play(15); await w.pass(5000); assert.equal(w.state().xp, a.xp()); }
    const seen = JSON.stringify(a.seen());
    late(); await settle();
    assert.equal(JSON.stringify(a.seen()), seen);
    if (pulled) a.play(10);
    else {
      await b.boot(); b.play(20); await w.pass(5000);
      a.store.commit(answerEv(), w.now);
      await a.sync.syncNow();
    }
    await w.pass(5000);
    assert.deepEqual([a.kind(), a.sync.status().conflict, w.state().xp], ['ok', null, a.xp()]);
  }
});

test('読み取りの失敗が続く間は、touch から読むのを 30秒・60秒と間をあける。syncNow はすぐ読み、読めたら元に戻る', async () => {
  const { w, a } = await pair();
  const reads = async ms => { const n = w.calls.length; for (let t = 0; t < ms; t += 3000) { a.sync.touch(); await w.pass(3000); } return w.calls.length - n; };
  a.quiet = false; w.mode = () => 'offline';
  await a.sync.syncNow();
  assert.equal(await reads(3000), 1);     // 1度目の失敗の後は、次の touch で読む
  assert.equal(await reads(27000), 0);
  assert.equal(await reads(6000), 1);     // 30秒
  assert.equal(await reads(54000), 0);
  assert.equal(await reads(9000), 1);     // 60秒
  const n = w.calls.length;
  await a.sync.syncNow();
  assert.equal(w.calls.length, n + 1);
  w.mode = () => 'ok'; await a.sync.syncNow();
  assert.equal(a.kind(), 'ok');
  w.mode = () => 'offline'; await a.sync.syncNow();
  assert.equal(await reads(3000), 1);
});

test('待つ間にやり直し・読み込みをした記録は、経験値が基準と同じでも取り込まない', async () => {
  const { w, a } = await returned();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  const reading = a.sync.syncNow(); await settle();
  a.store.replace({ ...a.store.get(), onboarded: !a.store.get().onboarded }, w.now, 'import');
  assert.equal(a.xp(), a.seen().xp);
  w.mode = () => 'ok'; release('ok'); await reading;
  assert.deepEqual([a.kind(), a.sync.status().conflict.kind, a.xp()], ['conflict', 'swapped', 100]);
});

test('控えの無い端末: 受け口が遅い間に1問答えただけなら取り込む。前から遊んでいた端末は fork', async () => {
  for (const before of [false, true]) {
    const { w, a } = await pair(), c = device(w, { name: 'きい' });
    if (before) c.store.commit(gain(30), w.now);
    let release, booted = null;
    w.mode = () => new Promise(done => { release = done; });
    c.open(); c.quiet = false;
    c.sync.boot().then(r => { booted = r; });
    await w.pass(4000);
    assert.deepEqual(booted, { adopted: false });
    c.store.commit(answerEv(), w.now); c.sync.touch(); await w.pass(2500);
    w.mode = () => 'ok'; release('ok'); await settle();
    if (before) assert.deepEqual([c.kind(), c.sync.status().conflict.kind, c.xp()], ['conflict', 'fork', 30]);
    else {
      assert.deepEqual([c.kind(), c.xp(), c.store.get().name, c.adopts], ['ok', a.xp(), 'きい', ['auto']]);
      assert.equal(c.prevs().some(p => p.xp === 0 && p.name === 'きい'), true);
    }
  }
});

test('やめる → 1回遊ぶ → 同じリンク: 食い違いにならず続きを書く。やめている間にやり直した・直された記録は聞く', async () => {
  const relink = async ({ w, a }) => { a.sync.takeLink(link()); await a.sync.syncNow(); await w.pass(5000); };
  const p = await pair();
  p.a.sync.stop(); p.a.play(10); await p.w.pass(5000);
  assert.equal(p.w.state().xp, 100);
  await relink(p);
  assert.deepEqual([p.a.kind(), p.w.state().xp], ['ok', p.a.xp()]);
  const q = await pair();
  q.a.sync.stop(); q.a.store.replace(S.newState(q.w.now, 'x'), q.w.now, 'reset');
  await relink(q);
  assert.deepEqual([q.a.kind(), q.a.sync.status().conflict.kind, q.w.state().xp], ['conflict', 'swapped', 100]);
  const u = await pair();
  u.a.sync.stop(); spoilers['fixed あり'](u.a); u.a.open(); u.a.sync.localRepaired(); u.a.play(1);
  await relink(u);
  assert.deepEqual([u.a.kind(), u.a.sync.status().conflict.kind, u.w.state().xp], ['conflict', 'swapped', 100]);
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

test('通し10: 違う保存先になった時だけ seen と dev が消える。やめる・同じリンクの開き直し・合言葉だけの替えでは消えない', async () => {
  const { w, a } = await pair(), keys = () => ['', '_seen', '_dev'].map(k => a.storage.getItem('advcfg_sync' + k) !== null);
  const dev = a.storage.getItem('advcfg_sync_dev');
  assert.deepEqual(keys(), [true, true, true]);
  a.sync.takeLink(link());
  assert.deepEqual([...keys(), a.storage.getItem('advcfg_sync_dev')], [true, true, true, dev]);
  a.sync.takeLink(link(PLACE, TOKEN + '-atarashii'));
  assert.equal(a.storage.getItem('advcfg_sync_dev'), dev);
  assert.ok(!a.storage.getItem('advcfg_sync_seen').includes('script.google.com') && a.seen().dest);
  a.sync.stop();
  assert.deepEqual([...keys(), a.kind()], [false, true, true, 'off']);
  a.sync.takeLink(link(PLACE2));   // やめた後でも、違う保存先だと分かる
  assert.deepEqual(keys(), [true, false, false]);
  await a.sync.syncNow();
  assert.equal(w.calls.at(-1).url, PLACE2);
  a.sync.stop();
  assert.equal(a.kind(), 'off');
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
    ['token', w => { w.token = 'betsu-no-aikotoba-0123456789'; }], ['size', refuse('size')], ['rejected', refuse('state')], ['rejected', refuse('action')], ['newer', refuse('older')],
    ['newer', cloudIs({ shape: SYNC.SHAPE + 1 })], ['bad', cloudIs({}, s => JSON.stringify({ ...s, xp: 'x' }))], ['broken', w => { w.row = [...w.row.slice(0, 7), '_{']; }]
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

test('1つ前の控えに戻った端末は、クラウドの昔の版に戻っただけなら、聞かずにクラウドの続きになる（前の版は prev に残る）', async () => {
  for (const ahead of [false, true]) {   // もう1台が先へ進めていても同じ
    const { w, a, b } = await pair();
    a.play(10); await w.pass(5000);
    if (ahead) { await b.boot(); b.play(5); await w.pass(5000); }
    a.storage.setItem(MAIN, 'こわれた');
    const n = w.writes().length;
    assert.deepEqual(await repairedBoot(a), { adopted: true });
    assert.deepEqual([a.opened.status, a.kind(), a.xp(), w.writes().length, a.storage.getItem('advcfg_sync_hold')], ['restored', 'ok', w.state().xp, n, null]);
    assert.ok(a.prevs().some(p => p.xp === 100));
  }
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

/* ---------- 選んで入れた空の記録・直された記録・返事の順の入れかわり ---------- */
test('やり直した記録（経験値0）を選んで入れた後: ほかの端末は、聞かずに前の記録を書き戻さない', async () => {
  for (const moved of [false, true]) {
    const { w, a, b } = await pair();
    if (moved) b.store.commit(gain(1), w.now);
    a.store.replace(S.newState(w.now, 'x'), w.now, 'reset');
    await a.sync.syncNow();
    assert.equal((await a.sync.choose('device')).ok, true);
    assert.equal(w.state().xp, 0);
    const n = w.writes().length;
    assert.equal((await b.boot()).adopted, !moved);
    b.sync.touch(); b.sync.flush(); await w.pass(5000);
    assert.deepEqual([w.writes().length, w.state().xp], [n, 0]);
    if (moved) assert.deepEqual([b.sync.status().conflict.kind, b.xp() > 100], ['fork', true]);
    else {
      assert.deepEqual([b.kind(), b.xp(), b.store.get().name], ['idle', 0, 'あお']);   // どちらも空
      assert.ok(b.prevs().some(p => p.xp === 100 && p.name === 'あお'));   // 経験値が下がる取り込みは、前の版を残す
    }
    a.play(5); await w.pass(5000);
    assert.deepEqual([a.kind(), w.state().xp], ['ok', a.xp()]);
  }
});

test('クラウドに空の記録がある時につないだ新しい端末は、そこから進んでも食い違いにならない', async () => {
  const { w, a } = await pair();
  a.store.replace(S.newState(w.now, 'x'), w.now, 'reset');
  await a.sync.syncNow(); await a.sync.choose('device');
  const c = device(w, { name: 'きい' });
  await c.boot();
  assert.equal(c.kind(), 'idle');
  c.play(10); await w.pass(5000);
  assert.deepEqual([c.kind(), w.state().xp], ['ok', c.xp()]);
});

const spoilers = {
  'fixed あり': d => { const s = JSON.parse(d.storage.getItem(MAIN)); s.primes = 'こわれた'; s.xp += 500; d.storage.setItem(MAIN, JSON.stringify(s)); },
  restored: d => d.storage.setItem(MAIN, 'こわれた')
};
// 画面と同じ順で始める（open → localRepaired → boot）
async function repairedBoot(d) {
  d.open();
  assert.ok(d.opened.status === 'restored' || d.opened.fixed.length > 0);
  d.sync.localRepaired();
  let r = null;
  d.sync.boot().then(x => { r = x; }); await settle();
  return r;
}
test('直された記録で起動した時は、黙って送らない。クラウドがそろった時のままなら取り込み、直された版は prev に残る', async () => {
  for (const [name, spoil] of Object.entries(spoilers)) {
    const { w, a } = await pair();
    a.play(10); await w.pass(5000);
    const good = w.state().xp, n = w.writes().length;
    spoil(a);
    assert.deepEqual(await repairedBoot(a), { adopted: true }, name);
    assert.deepEqual([a.kind(), a.xp(), w.writes().length, a.storage.getItem('advcfg_sync_hold')], ['ok', good, n, null], name);
    assert.ok(a.prevs().some(p => p.xp === (name === 'restored' ? 100 : good + 500)), name);
    a.play(1); await w.pass(5000);
    assert.deepEqual([a.kind(), w.state().xp], ['ok', a.xp()], name);
  }
});

test('直された記録で起動した時、クラウドが進んでいれば保護者が選ぶ。印は開き直しても残り、選ぶと消える', async () => {
  for (const [name, spoil] of Object.entries(spoilers)) {
    const { w, a, b } = await pair();
    a.play(10); await w.pass(5000);
    await b.boot(); b.play(5); await w.pass(5000);
    const n = w.writes().length;
    spoil(a);
    w.mode = () => 'offline';
    await repairedBoot(a); a.play(1); a.sync.flush(); await w.pass(5000);
    w.mode = () => 'ok';
    assert.notEqual(a.storage.getItem('advcfg_sync_hold'), null, name);
    a.open(); a.sync.flush(); await settle();   // 読む前に閉じても送らない
    await a.boot(); a.sync.touch(); await w.pass(5000);
    assert.deepEqual([a.kind(), a.sync.status().conflict.kind, w.cur().by === b.storage.getItem('advcfg_sync_dev')], ['conflict', 'swapped', true], name);
    assert.ok(w.writes().length <= n + 1, name);   // 通信の無い時の flush だけ
    assert.equal((await a.sync.choose('cloud')).ok, true, name);
    assert.deepEqual([a.kind(), a.storage.getItem('advcfg_sync_hold')], ['ok', null], name);
  }
});

test('直された記録で遊んだ後は、クラウドがそろった時のままでも黙って取り込まず、保護者が選ぶ。選ばなかった方は prev に残る', async () => {
  for (const [name, spoil] of Object.entries(spoilers)) for (const which of ['device', 'cloud']) {
    const { w, a } = await pair();
    a.play(10); await w.pass(5000);
    const good = w.state().xp, n = w.writes().length;
    spoil(a);
    w.mode = () => 'offline'; await repairedBoot(a);
    a.play(7);
    const mine = a.xp();
    a.sync.localRepaired();   // もう一度直されても、進んだ事を忘れない
    w.mode = () => 'ok'; await a.sync.syncNow();
    assert.deepEqual([a.kind(), a.sync.status().conflict.kind, a.xp(), w.writes().length], ['conflict', 'swapped', mine, n], name);
    assert.equal((await a.sync.choose(which)).ok, true, name);
    const [kept, left] = which === 'device' ? [mine, good] : [good, mine];
    assert.deepEqual([a.kind(), a.xp(), w.state().xp, a.storage.getItem('advcfg_sync_hold')], ['ok', kept, kept, null], name);
    assert.ok(a.prevs().some(p => p.xp === left), name);
  }
});

test('印の後に保護者が入れかえた記録には、印は効かない（やり直しが、聞かずに元へ戻らない）', async () => {
  const { w, a } = await pair();
  spoilers['fixed あり'](a);
  w.mode = () => 'offline'; await repairedBoot(a);
  a.store.replace(S.newState(w.now, 'x'), w.now, 'reset');
  w.mode = () => 'ok'; await a.sync.syncNow();
  assert.deepEqual([a.kind(), a.sync.status().conflict.kind, a.xp()], ['conflict', 'swapped', 0]);
});

test('読み取りの返事を待つ間に flush が先に済んだら、古い返事を捨てて読み直す', async () => {
  const { w, a } = await pair();
  let answered;
  // 読み取りは今の中身で答え、その返事だけを遅らせる
  w.mode = c => {
    if (c.body.action !== 'read' || answered) return 'ok';
    const old = JSON.parse(JSON.stringify(G.judge_(w.cur(), c.body, w.token).out));
    return new Promise(done => { answered = () => done(old); });
  };
  const reading = a.sync.syncNow(); await settle();
  a.store.commit(gain(10), w.now); a.sync.flush(); await settle();
  a.store.commit(gain(10), w.now);
  const xp = a.xp(), reads = w.calls.filter(c => c.body.action === 'read').length;
  answered(); await reading;
  assert.equal(w.calls.filter(c => c.body.action === 'read').length, reads + 1);
  assert.deepEqual([a.kind(), a.xp(), w.state().xp, a.sync.status().conflict], ['ok', xp, xp, null]);
});

test('hidden と pagehide の2回の flush で、書くのは1件。届かなかった時は、次に閉じる時にまた送る', async () => {
  const { w, a } = await pair(), n = w.writes().length;
  a.store.commit(gain(10), w.now);
  a.sync.flush(); a.sync.flush(); await settle(); a.sync.flush(); await settle();
  assert.equal(w.writes().length, n + 1);
  a.store.commit(gain(10), w.now);
  w.mode = () => 'offline'; a.sync.flush(); await settle();
  w.mode = () => 'ok'; a.sync.flush(); await settle();
  assert.deepEqual([w.writes().length, w.state().xp], [n + 3, a.xp()]);
});

test('restoreFromCloud を待つ間に記録ができたら、取り込まない。読めている端末では何もしない', async () => {
  const { w, a } = await pair();
  assert.equal((await a.sync.restoreFromCloud()).problem, 'none');
  a.storage.setItem(MAIN, 'x'); a.storage.setItem(MAIN + '_bak', 'x');
  a.open();
  assert.equal(a.store.get(), null);
  let release;
  w.mode = () => new Promise(done => { release = done; });
  const waiting = a.sync.restoreFromCloud(); await settle();
  a.store.replace(S.newState(w.now, 'x'), w.now, 'reset');
  const id = a.store.get().saveId;
  w.mode = () => 'ok'; release('ok');
  assert.deepEqual(await waiting, { ok: false, problem: 'none' });
  assert.deepEqual([a.store.get().saveId, a.xp()], [id, 0]);
});

test('bad・broken の作り直し: 失敗しても作り直す所が残り、つながれば直る', async () => {
  const spoil = {
    bad: w => { w.row = G.pack_({ ...w.cur(), text: JSON.stringify({ ...w.state(), xp: 'x' }) }, 'x'); },
    broken: w => { w.row = [...w.row.slice(0, 7), '_{']; }
  };
  for (const kind of ['bad', 'broken']) {
    const { w, a } = await pair();
    spoil[kind](w);
    await a.sync.syncNow();
    assert.equal(a.kind(), kind);
    for (const [mode, problem] of [['offline', 'err'], ['busy', 'err'], [{ ok: false, error: 'size' }, 'size']]) {
      w.mode = () => mode;
      assert.deepEqual([await a.sync.repair(), a.kind()], [{ ok: false, problem }, kind]);
    }
    w.mode = () => 'offline';
    await a.sync.syncNow();
    assert.equal(a.kind(), kind);
    w.mode = () => 'ok';
    assert.deepEqual([await a.sync.repair(), a.kind(), w.state().xp], [{ ok: true, problem: null }, 'ok', 100]);
  }
});

/* ---------- 起動・送る形・未設定 ---------- */
test('起動は4秒までに終わる。遅れて届いた続きは、遊びの途中でもその場で取り込む', async () => {
  const { w, a, b } = await pair();
  a.play(50); await w.pass(5000);
  let release, result = null;
  w.mode = () => new Promise(done => { release = done; });
  b.open(); b.quiet = false;
  b.sync.boot().then(r => { result = r; });
  await w.pass(3999); assert.equal(result, null);
  await w.pass(1); assert.deepEqual(result, { adopted: false });
  release('ok'); await settle();
  assert.deepEqual([b.kind(), b.xp(), b.adopts.at(-1)], ['ok', 150, 'auto']);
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
  const { w, a } = await pair(), before = a.seen();
  let release;
  w.mode = () => new Promise(done => { release = done; });
  a.play(10); await w.pass(3000);
  a.sync.stop();
  release('ok'); await settle();
  assert.deepEqual([a.kind(), a.seen()], ['off', before]);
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
  a.play(10); a.sync.localRepaired(); a.sync.flush(); assert.deepEqual(await a.sync.syncNow(), { kind: 'off', at: null, conflict: null });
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

/* ---------- ハード・鬼ハードの記録（tiers）とクラウド保存 ---------- */
const TIERS = 'adv_tiers_v1';
const viaJson = v => JSON.parse(JSON.stringify(v));
const tierEnd = (mode, stage = 1, over) => ({ type: 'runEnd', eid: eid(), mode, land: 'pf', stage, cleared: true, stars: 2, xp: { total: 40 }, firstCount: 5, comboMax: 5, ms: 60000, ...over });
const oniMatch = won => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, strength: 'oni', shards: won ? 10 : 0, won, stars: 0, ms: 60000 });
const tierAnswer = (mode, solvedBy = 'first') => ({ type: 'answer', eid: eid(), mode, land: 'pf', d: mode === 'oni' ? 12 : 3, solvedBy, combo: 1, q: { land: 'pf', d: 3, n: 45 }, primes: [] });
const put = (d, ...events) => { for (const ev of events) { const r = d.store.commit(ev, d.w.now); assert.deepEqual([r.ok, r.applied], [true, true], JSON.stringify(ev)); } d.sync.touch(); };
const boxOf = d => JSON.parse(d.storage.getItem(TIERS));
const setTiers = d => put(d, tierEnd('ura', 1), tierEnd('ura', 2), tierEnd('oni', 1), oniMatch(true), tierAnswer('ura', 'retry'));
// A がハード・鬼で遊び、B もその続きになった所
async function tierPair() {
  const p = await pair();
  setTiers(p.a); await p.w.pass(5000);
  await p.b.boot();
  assert.deepEqual([p.a.kind(), p.b.kind()], ['ok', 'ok']);
  return p;
}
// tiers を知らない前の版の窓が、同じ端末で保存する（経験値は増えない）
function oldSaves(d, times) {
  const old = before('store').create({ tz: 540, state: before('state'), core: before('core') });
  assert.equal(old.open({ storage: d.storage, now: d.w.now }).status, 'ok');
  for (let i = 0; i < times; i++) assert.equal(old.commit({ type: 'settings', eid: eid(), patch: { sky: i % 2 ? 'day' : 'night' } }, d.w.now).ok, true);
  assert.equal('tiers' in JSON.parse(d.storage.getItem(MAIN)), false);
}

test('ハード・鬼の記録: 送る形・受け口・読み直しのどこでも落ちず、指紋も変わらない。1つ進むと指紋が変わる', () => {
  const w = world(), a = device(w, { linked: false });
  setTiers(a);
  const s = a.store.get(), sent = SYNC.payload(s), fp = SYNC.fingerprint(s);
  assert.deepEqual([sent.tiers, sent.review.map(r => r.tier)], [s.tiers, ['ura']]);
  const r = G.judge_(G.blank_(), { t: TOKEN, action: 'write', base: 0, fp, by: 'd1', shape: SYNC.SHAPE, state: viaJson(sent) }, TOKEN);
  assert.equal(r.out.ok, true);
  const back = a.store.importCheck(G.unpack_(G.pack_(r.next, 'x')).text), v = S.validateState(viaJson(sent));
  assert.deepEqual([back.ok, back.state.tiers, back.state.review, v.fixed], [true, s.tiers, s.review, []]);
  assert.equal(SYNC.fingerprint(back.state), fp);
  assert.equal(SYNC.fingerprint(JSON.parse(a.storage.getItem(MAIN))), fp);
  for (const ev of [tierEnd('ura'), tierEnd('oni', 1, { cleared: false, xp: { total: 0 } }), oniMatch(false), tierAnswer('oni')]) assert.notEqual(SYNC.fingerprint(S.applyEvent(s, ev, w.now, { tz: 540 }).state), fp, ev.type + ev.mode);
});

test('ハード・鬼の記録: もう1台の続きになった時も、クラウドを選んだ時も、控え（adv_tiers_v1）が新しい番号で書き直され、前の版の窓が保存しても残る', { skip }, async () => {
  const { w, a, b } = await tierPair();
  const same = (d, want) => {
    assert.deepEqual([d.store.get().tiers, boxOf(d)], [want, { saveId: d.store.get().saveId, xp: d.xp(), tiers: want }]);
    oldSaves(d, 3);
    d.open();
    assert.deepEqual([d.opened.fixed, d.store.get().tiers], [[], want]);
  };
  same(b, viaJson(a.store.get().tiers));   // 'sync'
  await b.boot(); await a.boot();   // 前の版の窓は、リベンジの印（tier:'ura'）も落とす。その分も両方でそろえておく
  w.mode = () => 'offline';
  put(b, tierEnd('oni', 2)); await w.pass(5000);
  w.mode = () => 'ok';
  put(a, tierEnd('ura', 3)); await w.pass(5000);
  await b.sync.syncNow();
  assert.equal(b.kind(), 'conflict');
  const mine = viaJson(b.store.get().tiers);
  assert.equal((await b.sync.choose('cloud')).ok, true);
  assert.ok(b.prevs().some(p => JSON.stringify(p.tiers) === JSON.stringify(mine)), '選ばなかった方の tiers も prev に残る');
  same(b, viaJson(a.store.get().tiers));   // 'import'
});

test('ハード・鬼の記録: tiers の無い記録を取り込んだ後は、この端末の前の tiers が混ざらない（開き直しても・前の日の控えからも）', async () => {
  const none = d => { d.open(); assert.deepEqual(['tiers' in d.store.get(), d.storage.getItem(TIERS), d.opened.fixed], [false, null, []]); };
  // 黙って取り込む道（'sync'）。bak・day には、前の番号の tiers つきの記録が残っている
  {
    const { w, a } = await tierPair();
    const bare = { ...SYNC.payload(S.applyEvent(w.state(), gain(500), w.now, { tz: 540 }).state) };
    delete bare.tiers;
    w.row = G.pack_(G.judge_(w.cur(), { t: TOKEN, action: 'write', base: w.cur().rev, fp: SYNC.fingerprint(bare), by: 'hoka', shape: SYNC.SHAPE, state: viaJson(bare) }, TOKEN).next, 'x');
    await a.sync.syncNow();
    assert.deepEqual([a.kind(), a.xp(), a.adopts.at(-1)], ['ok', bare.xp, 'auto']);
    assert.ok(JSON.parse(a.storage.getItem(MAIN + '_bak')).tiers);
    none(a);
    put(a, gain(5)); none(a);
  }
  // 「最初から」を選んで入れ、もう1台もそれを選ぶ道（'import'）
  {
    const { w, a, b } = await tierPair();
    a.store.replace(S.newState(w.now, 'x', { tz: 540 }), w.now, 'reset');
    await a.sync.syncNow();
    assert.equal(a.kind(), 'conflict');
    assert.equal((await a.sync.choose('device')).ok, true);
    assert.equal('tiers' in w.state(), false);
    put(b, gain(5)); await w.pass(5000);
    assert.equal(b.kind(), 'conflict');
    assert.equal((await b.sync.choose('cloud')).ok, true);
    for (const d of [a, b]) { none(d); put(d, gain(5)); none(d); }
  }
});

test('ハード・鬼の記録: 前の版の窓が tiers を消しても、クラウドの tiers は消えない。控えが壊れて戻せない時は、クラウドから戻る', { skip }, async () => {
  for (const reopened of [false, true]) {
    const { w, a } = await tierPair(), want = viaJson(w.state().tiers);
    oldSaves(a, 3);
    if (reopened) await a.boot();
    put(a, gain(5)); await w.pass(5000);
    assert.deepEqual([a.kind(), w.state().xp, w.state().tiers, a.store.get().tiers], ['ok', a.xp(), want, want]);
  }
  const { w, a } = await tierPair(), want = viaJson(w.state().tiers), n = w.writes().length;
  oldSaves(a, 3);
  a.storage.setItem(TIERS, '{こわれた');
  assert.deepEqual(await repairedBoot(a), { adopted: true });
  assert.deepEqual([a.opened.fixed, a.kind(), a.store.get().tiers, boxOf(a).tiers, w.writes().length], [['tiers'], 'ok', want, want, n]);
});

test('ハード・鬼の回: 終えた回・鬼の対戦・途中でやめた何十問は、経験値が増えなくても黙って取り込まない。取り込むのは1回分の答えまで', async () => {
  const missed = mode => tierEnd(mode, 1, { cleared: false, stars: 0, xp: { total: 0 } }), many = (n, mode) => Array.from({ length: n }, () => tierAnswer(mode));
  const cases = {
    ハードの届かない回: [missed('ura')], 鬼の届かない回: [missed('oni')], 鬼に負けた対戦: [oniMatch(false)],
    [`途中でやめたハード${KEPT + 1}問`]: many(KEPT + 1, 'ura'), [`途中でやめた鬼${RUN + 1}問`]: many(RUN + 1, 'oni'), [`途中でやめた裏${RUN + 1}問`]: many(RUN + 1, 'lap2'), '途中でやめた鬼40問': many(40, 'oni'), [`ふつうと鬼で${KEPT + 1}問`]: [...many(5, 'oni'), ...Array.from({ length: KEPT - 4 }, answerEv)],
    [`鬼${RUN}問まで`]: many(RUN, 'oni'), [`ハード${KEPT}問まで`]: many(KEPT, 'ura'), [`裏${RUN}問まで`]: many(RUN, 'lap2')
  };
  for (const [name, events] of Object.entries(cases)) for (const lost of [false, true]) {   // lost は、最後にそろった時の返事を受け取れず、送った控えが基準になる時
    const { w, a, b } = await tierPair();
    if (lost) { w.mode = () => 'lost'; put(a, tierEnd('oni', 1)); await w.pass(5000); w.mode = () => 'ok'; }
    await b.boot(); put(b, gain(500)); await w.pass(5000);
    const had = a.xp();
    a.quiet = false;
    put(a, ...events);
    assert.equal(a.xp(), had, name);
    await a.sync.syncNow();
    if (name.endsWith('まで')) assert.deepEqual([a.kind(), a.xp()], ['ok', b.xp()], name);
    else assert.deepEqual([a.kind(), a.sync.status().conflict && a.sync.status().conflict.kind, a.xp()], ['conflict', 'fork', had], name);
  }
});
