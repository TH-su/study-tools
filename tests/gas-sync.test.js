'use strict';
// クラウドの受け口（gas/adventure-sync.js）の試験。本物のファイルを vm で読み、判定（judge_）と、にせのシートへの出し入れを確かめる。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../adventure-state.js');
const SYNC = require('../adventure-sync.js');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'gas', 'adventure-sync.js'), 'utf8');
const TOKEN = 'kakuu-no-aikotoba-0123456789';
const load = more => { const c = vm.createContext({ ...more }); vm.runInContext(SOURCE, c); return c; };
const G = load();
const plain = v => JSON.parse(JSON.stringify(v));   // vm の中の物は型の親が違うので、比べる前に作り直す
const judge = (cur, body, token = TOKEN) => plain(G.judge_(cur, body, token));
const st = (xp = 0, more) => ({ ...SYNC.payload(S.newState(1000, 'x')), xp, ...more });
const write = (state, more) => ({ t: TOKEN, action: 'write', base: 0, fp: 'fp-new', by: 'dev-a', shape: 1, state, ...more });
const READ = { t: TOKEN, action: 'read' };
const stored = (state, more) => ({ rev: 5, fp: 'fp-old', by: 'dev-b', shape: 1, hist: ['fp-0', 'fp-old'], text: G.textOf_(state), broken: false, ...more });
const error = (cur, body, token) => { const r = judge(cur, body, token); assert.equal(r.next, null); return r.out.error; };

test('空の時の読み取りと、最初の書き込み', () => {
  assert.deepEqual(judge(G.blank_(), READ), { out: { ok: true, rev: 0, fp: '', by: '', shape: 0, hist: [], state: null }, next: null });
  const r = judge(G.blank_(), write(st(10)));
  assert.deepEqual(r.out, { ok: true, rev: 1 });
  assert.deepEqual([r.next.rev, r.next.fp, r.next.by, r.next.hist, JSON.parse(r.next.text)], [1, 'fp-new', 'dev-a', ['fp-new'], st(10)]);
});

test('合言葉: 24字以上で一致した時だけ', () => {
  const cur = stored(st(10));
  for (const t of ['', undefined, 'chigau', TOKEN + 'x', null]) assert.equal(error(cur, { ...READ, t }), 'token');
  assert.equal(error(cur, { ...READ, t: 'mijikai' }, 'mijikai'), 'token');
  assert.equal(error(cur, { ...READ, t: '' }, ''), 'token');
  assert.equal(error(cur, null), 'token');
  const t24 = 'a'.repeat(24);
  assert.equal(judge(cur, { ...READ, t: t24 }, t24).out.ok, true);
  assert.equal(error(cur, { ...READ, t: 'a'.repeat(23) }, 'a'.repeat(23)), 'token');
});

test('判定の順: 前の段で断る物は、後の段の理由では断らない', () => {
  const broken = { ...stored(st(10)), broken: true, text: '' }, cur = stored(st(10));
  assert.equal(error(broken, { t: 'x', action: 'nazo' }), 'token');
  assert.equal(error(broken, { t: TOKEN, action: 'nazo' }), 'action');
  assert.equal(error(broken, READ), 'broken');
  assert.equal(error(broken, write(null)), 'broken');
  assert.equal(error(broken, write(st(10), { force: true })), 'broken');   // force では外れない
  assert.equal(judge(broken, READ).out.rev, 5);
  assert.equal(error(cur, write(st(5, { name: 'なまえ' }), { shape: 0 })), 'state');
  assert.equal(error(stored(st(10), { shape: 3 }), write(st(5), { shape: 2 })), 'older');   // stale・lower より先
  assert.equal(error(cur, write(st(5))), 'stale');   // lower より先
  assert.equal(error(cur, write(st(5), { base: 5 })), 'lower');
});

test('同じ物は、base が古くても same（書かない）。指紋か中身のどちらかが違えば same にしない', () => {
  const cur = stored(st(10));
  assert.deepEqual(judge(cur, write(st(10), { fp: 'fp-old' })), { out: { ok: true, same: true, rev: 5 }, next: null });
  assert.equal(error(cur, write(st(10))), 'stale');
  assert.equal(error(cur, write(st(11), { fp: 'fp-old' })), 'stale');
});

test('stale・lower には保存済みの記録が付く。force が外すのは lower だけ', () => {
  const cur = stored(st(10)), attached = { rev: 5, fp: 'fp-old', by: 'dev-b', shape: 1, hist: ['fp-0', 'fp-old'], state: st(10) };
  assert.deepEqual(judge(cur, write(st(20))).out, { ok: false, error: 'stale', ...attached });
  assert.deepEqual(judge(cur, write(st(9), { base: 5 })).out, { ok: false, error: 'lower', ...attached });
  assert.equal(judge(cur, write(st(10), { base: 5 })).out.rev, 6);   // 同じ経験値は通す
  assert.equal(judge(cur, write(st(9), { base: 5, force: true })).out.rev, 6);
  assert.equal(error(cur, write(st(9), { base: 5, force: 'true' })), 'lower');
  assert.equal(error(cur, write(st(9), { base: 5, repair: true })), 'lower');
  assert.equal(error(cur, write(st(9), { base: 4, force: true })), 'stale');
  assert.equal(error(stored(st(10), { shape: 2 }), write(st(9), { base: 5, force: true })), 'older');
});

test('repair が外すのは broken だけ。rev は読めた分の次、読めなければ 1 から。並びは空から始める', () => {
  const broken = { ...G.blank_(), rev: 5, hist: ['fp-0'], broken: true };
  assert.equal(error(broken, write(st(1), { base: 4, repair: true })), 'stale');
  const r = judge(broken, write(st(1), { base: 5, repair: true }));
  assert.deepEqual([r.out.rev, r.next.hist], [6, ['fp-new']]);
  assert.equal(judge({ ...G.blank_(), broken: true }, write(st(1), { repair: true })).out.rev, 1);
  assert.equal(error(broken, { ...READ, repair: true }), 'broken');
  assert.equal(error(broken, write(null, { base: 5, repair: true })), 'state');
  assert.equal(error(stored(st(10)), write(st(20), { base: 1, repair: true })), 'stale');   // 壊れていない時は、ふつうの書き込み
});

test('記録の形: 合わない物は state、大きすぎる物は size', () => {
  const cur = G.blank_(), bad = (state, more) => assert.equal(error(cur, write(state, more)), 'state');
  for (const s of [null, undefined, [], 'x', 1]) bad(s);
  for (const v of [0, 1.5, '1', null]) bad(st(0, { v }));
  for (const xp of [-1, '1', null, undefined]) bad(st(0, { xp }));
  for (const name of ['あ', undefined, null]) bad(st(0, { name }));
  for (const key of ['fp', 'by']) for (const v of ['', 'a'.repeat(81), '=1+1', 5, undefined, 'あ']) bad(st(0), { [key]: v });
  for (const base of [-1, 0.5, '0', undefined]) bad(st(0), { base });
  for (const shape of [0, 1.5, '1', undefined]) bad(st(0), { shape });
  const room = 900000 - JSON.stringify(st(0, { pad: '' })).length;
  assert.equal(judge(cur, write(st(0, { pad: 'a'.repeat(room) }))).out.ok, true);
  assert.equal(error(cur, write(st(0, { pad: 'a'.repeat(room + 1) }))), 'size');
});

test('指紋の並びは新しい方から200件', () => {
  const hist = Array.from({ length: 200 }, (_, i) => 'h' + i);
  const r = judge(stored(st(10), { hist }), write(st(11), { base: 5 }));
  assert.deepEqual([r.next.hist.length, r.next.hist[0], r.next.hist[199]], [200, 'h1', 'fp-new']);
});

test('行にして戻すと同じ（45,000字の境目・式に見える文字・2つ組の文字）', () => {
  const base = JSON.stringify({ v: 1, pad: '' }).length;
  for (const size of [100, 44999, 45000, 45001, 90000, 90001, 200000]) {
    for (const fill of ['a', '=', '𠮷']) {
      const text = G.textOf_({ v: 1, pad: fill.repeat(fill === '𠮷' ? Math.floor((size - base) / 12) : size - base) });
      const cur = { rev: 7, fp: '12e3', by: '0012', shape: 1, hist: ['12e3'], text, broken: false };
      const row = G.pack_(cur, '2026-12-25T00:00:00.000Z');
      assert.equal(row.length, 7 + Math.ceil(text.length / 45000));
      assert.ok(row.every(x => x[0] === '_' && x.length <= 45001 && !/[\ud800-\udfff]/.test(x)));
      assert.deepEqual(plain(G.unpack_(row)), cur);
      assert.deepEqual(plain(G.unpack_([...row, '', ''])), cur);
      assert.deepEqual(plain(G.unpack_([...row, '_nokori'])), cur);   // 数は文字数で決まるので、余りは読まない
    }
  }
});

test('保存済みが読めない形は broken。空の行は、何も無いのと同じ', () => {
  for (const row of [[], [''], ['', '', '']]) assert.deepEqual(plain(G.unpack_(row)), plain(G.blank_()));
  const row = plain(G.pack_(stored(st(10)), 'x')), swap = (i, v) => row.map((x, j) => (j === i ? v : x));
  assert.equal(G.unpack_(row).broken, false);
  for (const [i, v] of [[1, '_9'], [1, '_999999999999999'], [1, ''], [1, 5], [0, '_x'], [0, ''], [7, ''], [7, row[7] + 'x'], [7, row[7].slice(0, -1)], [7, 'x' + row[7].slice(1)], [7, row[7].slice(0, -1) + '!']]) {
    assert.equal(G.unpack_(swap(i, v)).broken, true, i + ' ' + String(v).slice(0, 20));
  }
  assert.equal(G.unpack_(['', '', 'memo']).broken, true);
  assert.equal(G.unpack_(swap(7, '')).rev, 5);
  const noHist = G.unpack_(swap(6, '_['));   // 並びだけが読めない時は、記録は使える
  assert.deepEqual([noHist.broken, plain(noHist.hist)], [false, []]);
});

/* ---------- にせのシート ---------- */
function gas({ locked = false, now = 1e12 } = {}) {
  const log = [], sheets = {}, props = {}, clock = { now };
  const makeSheet = name => {
    const rows = [];
    let columns = 26;
    const width = () => rows.reduce((n, r) => Math.max(n, r.reduce((m, v, i) => (v === '' ? m : i + 1), 0)), 0);
    return {
      rows, getLastColumn: width, getMaxColumns: () => columns,
      getLastRow: () => rows.reduce((n, r, i) => (r.some(v => v !== '') ? i + 1 : n), 0),
      insertColumnsAfter: (at, n) => { columns += n; },
      insertRowBefore: i => { rows.splice(i - 1, 0, []); },
      deleteRows: (i, n) => { rows.splice(i - 1, n); },
      getRange: (r, c, h, w) => {
        if (c + w - 1 > columns) throw new Error('範囲が外');
        return {
          getValues: () => [Array.from({ length: w }, (_, i) => (rows[r - 1] || [])[c - 1 + i] || '')],
          setNumberFormat(f) { assert.equal(f, '@'); return this; },
          setValues([v]) { assert.equal(v.length, w); log.push('write ' + name); rows[r - 1] = [...v]; return this; }
        };
      }
    };
  };
  const book = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet(n)) };
  const c = load({
    SYNC_TOKEN: TOKEN,
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } },
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush: () => log.push('flush') },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: ms => { log.push('lock ' + ms); return !locked; }, releaseLock: () => log.push('unlock') }) },
    ScriptApp: { AuthMode: { FULL: 1 }, getAuthorizationInfo: () => ({ getAuthorizationStatus: () => 'NOT_REQUIRED' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) }
  });
  const call = body => JSON.parse(c.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
  return { log, sheets, clock, call, get: p => JSON.parse(c.doGet({ parameter: p }).text) };
}

test('シートへの出し入れ: 書いて読むと同じ。1回の setValues で書き、ロックを外す前に flush する', () => {
  const g = gas();
  assert.equal(g.call(READ).rev, 0);
  g.log.length = 0;
  assert.deepEqual(g.call(write(st(10))), { ok: true, rev: 1 });
  assert.deepEqual(g.log, ['lock 8000', 'write state', 'flush', 'unlock']);
  const r = g.call(READ);
  assert.deepEqual([r.rev, r.fp, r.by, r.hist, r.state], [1, 'fp-new', 'dev-a', ['fp-new'], st(10)]);
});

test('長い記録（27列を超える）の後に短い記録を書いても、前の残りが混ざらない', () => {
  const g = gas();
  assert.equal(g.call(write(st(10, { pad: 'a'.repeat(890000) }))).ok, true);
  assert.equal(g.call(READ).state.pad.length, 890000);
  assert.equal(g.call(write(st(11), { base: 1, fp: 'fp-2' })).ok, true);
  assert.deepEqual(g.call(READ).state, st(11));
  assert.equal(g.sheets.state.rows[0].filter(x => x !== '').length, 8);
});

test('書く前の版を backup に残す: 1時間に1回・48件まで。写し戻すと読める', () => {
  const g = gas();
  let rev = 0;
  const next = () => { const r = g.call(write(st(10 + rev), { base: rev, fp: 'f' + rev })); assert.equal(r.ok, true); rev = r.rev; };
  next();
  assert.equal(g.sheets.backup, undefined);   // 前の版が無い
  next(); next();
  assert.equal(g.sheets.backup.rows.length, 1);
  g.clock.now += 3600000;
  next();
  assert.equal(g.sheets.backup.rows.length, 2);
  for (let i = 0; i < 60; i++) { g.clock.now += 3600000; next(); }
  assert.equal(g.sheets.backup.rows.length, 48);
  const latest = g.sheets.backup.rows[0];
  g.sheets.state.rows[0] = [...latest];
  assert.deepEqual([g.call(READ).rev, g.call(READ).state.xp], [rev - 1, 10 + rev - 2]);
});

test('壊れた記録は broken。作り直す時は、1時間以内でも壊れた版を backup に残す', () => {
  const g = gas();
  g.call(write(st(10))); g.call(write(st(11), { base: 1 }));
  g.sheets.state.rows[0][7] = '_{"v":1';
  assert.deepEqual(g.call(READ), { ok: false, error: 'broken', rev: 2 });
  assert.equal(g.call(write(st(12), { base: 2 })).error, 'broken');
  assert.deepEqual(g.call(write(st(12), { base: 2, repair: true })), { ok: true, rev: 3 });
  assert.equal(g.sheets.backup.rows[0][7], '_{"v":1');
  assert.equal(g.call(READ).state.xp, 12);
});

test('合言葉が違えばロックも取らない。混んでいれば busy。JSON でない物は json。GET は ping だけ', () => {
  const g = gas();
  assert.equal(g.call({ ...READ, t: 'x' }).error, 'token');
  assert.equal(g.call('null').error, 'token');
  assert.equal(g.call('{').error, 'json');
  assert.deepEqual(g.log, []);
  assert.equal(gas({ locked: true }).call(READ).error, 'busy');
  g.call(write(st(10)));
  assert.deepEqual(g.get({ action: 'ping' }), { ok: true, sheet: 'ok', authStatus: 'NOT_REQUIRED' });
  assert.deepEqual(g.get({ action: 'read', t: TOKEN }), { ok: false, error: 'action' });
});

test('Secret.js の無い受け口は、どの合言葉も通さない', () => {
  const c = load({ ContentService: { MimeType: {}, createTextOutput: text => ({ text, setMimeType() { return this; } }) } });
  for (const t of [undefined, '', 'undefined', TOKEN]) assert.equal(JSON.parse(c.doPost({ postData: { contents: JSON.stringify({ t, action: 'read' }) } }).text).error, 'token');
});
