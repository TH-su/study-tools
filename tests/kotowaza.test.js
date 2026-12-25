'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'kotowaza-data.js');
const DATA = require(DATA_FILE);

test('写しは、辞典の今のデータ行と一字一句同じ', () => {
  // 道具とは別の切り出し方（文字の位置）で確かめる
  const html = fs.readFileSync(path.join(ROOT, 'kotowaza-jiten.html'), 'utf8');
  const from = html.indexOf('/* ===== データ');
  const to = html.indexOf('\n];\n', from) + '\n];\n'.length;
  assert.ok(from > 0 && to > from);
  const copyLines = fs.readFileSync(DATA_FILE, 'utf8').split('\n');
  assert.match(copyLines[0], /手で直さない/);
  assert.equal(copyLines.slice(1, -2).join('\n') + '\n', html.slice(from, to));
  assert.deepEqual(copyLines.slice(-2), ["if(typeof module!=='undefined')module.exports=KOTOWAZA;", '']);
});

test('道具の --check も「同じ」と答える', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/build-kotowaza-data.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('309件・見出しの重複0・項目の形', () => {
  assert.equal(DATA.length, 309);
  assert.equal(new Set(DATA.map(x => x.t)).size, 309);
  for (const x of DATA) {
    for (const k of ['t', 'y', 'm', 'e']) assert.ok(typeof x[k] === 'string' && x[k].length > 0, `${x.t} の ${k}`);
    assert.ok(['ことわざ', '故事成語', '慣用句'].includes(x.k), x.t);
    for (const k of ['tags', 'kw', 'sim', 'opp']) assert.ok(Array.isArray(x[k]) && x[k].every(s => typeof s === 'string'), `${x.t} の ${k}`);
    assert.ok(x.tags.length > 0 && x.kw.length > 0, x.t);
  }
});

test('sim・opp の相手は全部データの中にある', () => {
  const heads = new Set(DATA.map(x => x.t));
  for (const x of DATA) for (const t of [...x.sim, ...x.opp]) assert.ok(heads.has(t), `${x.t} → ${t}`);
});

test('出題の型ごとの母数（例文が見出しを含む 287・sim 125・opp 26）', () => {
  assert.equal(DATA.filter(x => x.e.includes(x.t)).length, 287);
  assert.equal(DATA.filter(x => x.sim.length > 0).length, 125);
  assert.equal(DATA.filter(x => x.opp.length > 0).length, 26);
});

test('辞典（kotowaza-jiten.html）は変わっていない', () => {
  const out = execFileSync('git', ['diff', '--stat', 'HEAD', '--', 'kotowaza-jiten.html'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(out, '');
});
