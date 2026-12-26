/**
 * 冒険モード（study-tools/adventure.html）専用のクラウド保存先。
 * スプレッドシートにバインドした GAS の Web アプリ。端末の側は adventure-sync.js。
 *
 * - 記録は「state」シートの1行目に、[rev, 文字数, fp, by, shape, 日時, hist の JSON, 分割1, 分割2, …] で保存する。
 *   どのセルも先頭に決まった1文字（MARK）を付ける（式や数と読まれないように）。1行を1回の setValues で書く。
 * - 前の版は「backup」シートに、同じ形の行のまま残す（1時間に1回まで・新しい 48 件まで）。
 *   戻す時は、backup の行をそのまま state の1行目へ写し、続けて次の2つのセルを書きかえる（どちらも先頭の1文字は残す）。
 *     1列目 rev を、今の state にあった数より大きくする ／ 4列目 by を、別の文字（例 _modoshita）にする。
 *     そのままだと、最後に書いた端末が「自分の書いた記録の続き」と見て、聞かずに上書きする。
 * - 合言葉（SYNC_TOKEN）は、公開リポジトリに載せない別ファイル Secret.js で定義する。
 * - 合言葉を URL に載せないよう、読み書きはどちらも POST（body の t）で受ける。GET は ping だけ。
 * - 受けてよいかは純関数 judge_ が決める。シートの出し入れとは分けてある（試験 tests/gas-sync.test.js が judge_ をそのまま読む）。
 * - 名前の入った記録は受けない。返すのは学習の記録だけ。
 *
 * 読む: {t, action:'read'} → {ok:true, rev, fp, by, shape, hist, state}（空は rev:0・state:null・hist:[]）
 * 書く: {t, action:'write', base, fp, by, shape, state, force?, repair?} → {ok:true, rev}（同じ物なら same:true も付く）
 * 断る: {ok:false, error}。error は json・token・busy・action・broken・state・size・older・stale・lower。
 *   stale・lower には、保存済みの記録（読む時と同じ項目）を付ける。broken には、分かる分の rev を付ける（作り直す時の base になる）。
 */
const CHUNK = 45000;
const MARK = '_';
const HEAD = 7;   // 分割の前にある項目の数
const STATE_MAX = 900000;
const HIST_KEEP = 200;
const BACKUP_KEEP = 48;
const BACKUP_MIN_INTERVAL_MS = 60 * 60 * 1000;
const LOCK_WAIT_MS = 8000;

/* ---------- 純関数 ---------- */
function isObj_(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function isInt_(v, min) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= min; }
function isId_(v) { return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v); }

/* 保存する文字。45,000字の境目で2つ組の文字（サロゲート）が割れると化けるので、\uXXXX に直しておく（JSON としては同じ物） */
function textOf_(state) {
  return JSON.stringify(state).replace(/[\ud800-\udfff]/g, function (c) { return '\\u' + c.charCodeAt(0).toString(16); });
}

/* cur（next も同じ形）: {rev, fp, by, shape, hist, text, broken}。text が '' なら、まだ何も無い */
function blank_() { return { rev: 0, fp: '', by: '', shape: 0, hist: [], text: '', broken: false }; }

/* 1行のセルの値 → cur */
function unpack_(cells) {
  const cur = blank_();
  const row = cells.map(String);
  if (!row.some(function (x) { return x !== ''; })) return cur;
  const at = function (i) { return row[i] === undefined ? '' : row[i]; };
  const val = function (i) { return at(i).charAt(0) === MARK ? at(i).slice(1) : ''; };
  const num = function (i) { return /^\d{1,15}$/.test(val(i)) ? Number(val(i)) : 0; };
  cur.rev = num(0);
  cur.fp = val(2);
  cur.by = val(3);
  cur.shape = num(4);
  try {
    const hist = JSON.parse(val(6));
    if (Array.isArray(hist)) cur.hist = hist.filter(isId_);
  } catch (err) {
    cur.hist = [];   // 並びが読めなくても、記録は読める（食い違いを人に聞くことが増えるだけ）
  }
  const size = num(1);
  const count = Math.ceil(size / CHUNK);
  let text = '', marked = HEAD + count <= row.length;   // 文字数のセルが壊れて大きな数の時は、回らずに broken にする
  for (let i = 0; marked && i < count; i++) {
    if (at(HEAD + i).charAt(0) !== MARK) marked = false;
    text += val(HEAD + i);
  }
  let state = null;
  try { state = JSON.parse(text); } catch (err) { state = null; }   // 下で broken になる
  if (cur.rev < 1 || size < 1 || !marked || text.length !== size || !isObj_(state)) cur.broken = true;
  else cur.text = text;
  return cur;
}

/* cur → 1行のセルの値 */
function pack_(cur, when) {
  const row = [String(cur.rev), String(cur.text.length), cur.fp, cur.by, String(cur.shape), when, JSON.stringify(cur.hist)];
  for (let i = 0; i < cur.text.length; i += CHUNK) row.push(cur.text.slice(i, i + CHUNK));
  return row.map(function (x) { return MARK + x; });
}

/* 受けてよいか。out は返事、next は書く物（書かない時は null） */
function judge_(cur, body, token) {
  const say = function (out) { return { out: out, next: null }; };
  const no = function (error) { return say({ ok: false, error: error }); };
  if (!isObj_(body) || !tokenOk_(body.t, token)) return no('token');
  if (body.action !== 'read' && body.action !== 'write') return no('action');
  if (cur.broken && !(body.action === 'write' && body.repair === true)) return say({ ok: false, error: 'broken', rev: cur.rev });

  const saved = function (head) {
    return Object.assign(head, { rev: cur.rev, fp: cur.fp, by: cur.by, shape: cur.shape, hist: cur.hist, state: cur.text ? JSON.parse(cur.text) : null });
  };
  if (body.action === 'read') return say(saved({ ok: true }));

  const s = body.state;
  if (!isObj_(s) || !isInt_(s.v, 1) || typeof s.xp !== 'number' || !isFinite(s.xp) || s.xp < 0 || s.name !== '' ||
    !isId_(body.fp) || !isId_(body.by) || !isInt_(body.base, 0) || !isInt_(body.shape, 1)) return no('state');
  const text = textOf_(s);
  if (text.length > STATE_MAX) return no('size');
  if (body.shape < cur.shape) return no('older');
  if (cur.text && body.fp === cur.fp && text === cur.text) return say({ ok: true, same: true, rev: cur.rev });
  if (body.base !== cur.rev) return say(saved({ ok: false, error: 'stale' }));
  if (cur.text && s.xp < JSON.parse(cur.text).xp && body.force !== true) return say(saved({ ok: false, error: 'lower' }));

  // 作り直した時は並びを空から始める。前の並びを残すと、進んでいた別の端末が、聞かずに作り直した方へ替わってしまう
  const hist = (cur.broken ? [] : cur.hist).concat(body.fp).slice(-HIST_KEEP);
  const next = { rev: cur.rev + 1, fp: body.fp, by: body.by, shape: body.shape, hist: hist, text: text, broken: false };
  return { out: { ok: true, rev: next.rev }, next: next };
}

function tokenOk_(t, token) {
  return typeof token === 'string' && token.length >= 24 && t === token;
}

/* ---------- シートの出し入れ ---------- */
function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function readRow_(sh) {
  const last = sh.getLastColumn();
  return last < 1 ? [] : sh.getRange(1, 1, 1, last).getValues()[0];
}

/* 1行目を1回で書く。前の行の方が長い時は、余りを空で埋めて同じ1回に入れる */
function writeRow_(sh, row) {
  const cells = row.slice();
  while (cells.length < sh.getLastColumn()) cells.push('');
  const columns = sh.getMaxColumns();
  if (columns < cells.length) sh.insertColumnsAfter(columns, cells.length - columns);
  sh.getRange(1, 1, 1, cells.length).setNumberFormat('@').setValues([cells]);
}

/* 書く前の版を、行の形のまま残す。壊れた版は、作り直すと二度と見られないので、1時間以内でも残す */
function backup_(cells, always) {
  if (!cells.some(function (x) { return String(x) !== ''; })) return;
  const props = PropertiesService.getScriptProperties();
  const now = Date.now();
  if (!always && now - Number(props.getProperty('lastBackupAt') || 0) < BACKUP_MIN_INTERVAL_MS) return;
  const sh = sheet_('backup');
  sh.insertRowBefore(1);
  writeRow_(sh, cells.map(String));
  const n = sh.getLastRow();
  if (n > BACKUP_KEEP) sh.deleteRows(BACKUP_KEEP + 1, n - BACKUP_KEEP);
  props.setProperty('lastBackupAt', String(now));
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action !== 'ping') return out_({ ok: false, error: 'action' });
  // 承認の確認だけ。記録は返さない。使う API を最初に全部呼んでおく（承認を1回で済ませるため）
  const o = { ok: true };
  try {
    sheet_('state').getMaxColumns();
    sheet_('backup').getLastRow();
    PropertiesService.getScriptProperties().getProperty('lastBackupAt');
    LockService.getScriptLock();
    SpreadsheetApp.flush();
    o.sheet = 'ok';
  } catch (err) { o.sheet = 'ERR'; }
  try { o.authStatus = String(ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizationStatus()); }
  catch (err) { o.authStatus = 'ERR'; }
  return out_(o);
}

function doPost(e) {
  let body = null;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'json' }); }
  const token = typeof SYNC_TOKEN === 'string' ? SYNC_TOKEN : '';
  if (!body || !tokenOk_(body.t, token)) return out_({ ok: false, error: 'token' });   // 合言葉の違う物に、ロックを取らせない
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) return out_({ ok: false, error: 'busy' });
  try {
    const sh = sheet_('state');
    const cells = readRow_(sh);
    const cur = unpack_(cells);
    const r = judge_(cur, body, token);
    if (r.next) {
      backup_(cells, cur.broken);
      writeRow_(sh, pack_(r.next, new Date().toISOString()));
      SpreadsheetApp.flush();
    }
    return out_(r.out);
  } finally {
    lock.releaseLock();
  }
}
