'use strict';
// 古い iPad（下限は Safari 15.4＝iPadOS 15.8）で読めない書き方が無いかの見張り（設計書 20節 20-5）。
// 回し方: node --test tests/compat.test.js。落ちた時は「ファイル:行 理由」が全部出る。説明の文（コメント）は見ない。
// CSS の @supports の中は、読めない端末が飛ばすので数えない（@supports not は、読めない端末こそ読むので数える）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOME = path.join(__dirname, '..');
const JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc';
const files = fs.readdirSync(HOME).filter(f => /^adventure.*\.(js|css)$/.test(f) || f === 'adventure.html').sort();

const JS_RULES = [
  [/\(\?<[=!]/g, '正規表現の後読み'],
  [/\.(toSorted|toReversed|toSpliced|with)\s*\(/g, '元を変えない配列の口（toSorted 類）'],
  [/\broundRect\b/g, 'roundRect'],
  [/\b(Object|Map)\.groupBy\b/g, 'groupBy'],
  [/\bstatic\s*\{/g, 'class の static ブロック']
];
const CSS_RULES = [[/@container\b/g, '@container'], [/@property\b/g, '@property']];

// コメントを、行の数を変えずに空白へ置きかえる。// は「http://」や正規表現の中と取り違えないよう、行の頭か空白の後だけ
const blank = s => s.replace(/[^\n]/g, ' ');
const noBlockComments = text => text.replace(/\/\*[\s\S]*?\*\//g, blank);
const noJsComments = text => noBlockComments(text).replace(/(^|\s)\/\/[^\n]*/g, blank);
const lineAt = (text, i) => text.slice(0, i).split('\n').length;
const search = (text, rules) => rules.flatMap(([re, why]) => [...text.matchAll(re)].map(m => ({ line: lineAt(text, m.index), why, at: m.index })));
const places = found => found.map(({ line, why }) => ({ line, why }));

const checkJs = text => places(search(noJsComments(text), JS_RULES));

function checkCss(source) {
  const text = noBlockComments(source).replace(/"[^"\n]*"|'[^'\n]*'/g, blank);
  const found = search(text, CSS_RULES);
  const guarded = [];   // @supports の中の範囲 [はじめ, おわり]
  const open = [];   // 開いている { の種類。'style' の中にまた { が来たら入れ子
  let from = 0, before = '';
  const declaration = end => {
    const [, name, value] = text.slice(from, end).match(/^\s*([-\w]+)\s*:([\s\S]*)$/) || [];
    if (value && /color-mix\s*\(/.test(value)) {
      const at = from + text.slice(from, end).search(/color-mix/), line = lineAt(text, at);
      // 変数（--x）は、読めない色でも前の値へ戻らないので、控えを前に書いても効かない
      if (name.startsWith('--')) found.push({ line, at, why: `color-mix を変数 ${name} に入れている（前に控えを書いても効かない）` });
      else if (before !== name) found.push({ line, at, why: `color-mix の前に控えの色が無い（${name}）` });
      before = '';
    } else before = name || '';
    from = end + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ';') declaration(i);
    else if (c === '{') {
      const head = text.slice(from, i).trim();
      if (open.some(o => o.kind === 'style')) found.push({ line: lineAt(text, i), at: i, why: 'CSS の入れ子' });
      open.push({ kind: /^@/.test(head) && !/^@(font-face|page)/.test(head) ? 'at' : 'style', supports: /^@supports\b(?!\s+not\b)/.test(head), start: i });
      from = i + 1;
      before = '';
    } else if (c === '}') {
      declaration(i);
      const block = open.pop();
      if (block && block.supports) guarded.push([block.start, i]);
      before = '';
    }
  }
  assert.equal(open.length, 0, '{ と } の数が合わない');
  return places(found.filter(f => !guarded.some(([a, b]) => f.at > a && f.at < b)));
}

function checkHtml(source) {
  const text = source.replace(/<!--[\s\S]*?-->/g, blank), out = [];
  for (const [re, fn] of [[/(<script[^>]*>)([\s\S]*?)<\/script>/g, checkJs], [/(<style[^>]*>)([\s\S]*?)<\/style>/g, checkCss]]) {
    for (const m of text.matchAll(re)) for (const f of fn(m[2])) out.push({ ...f, line: f.line + lineAt(text, m.index + m[1].length) - 1 });
  }
  return out;
}

// 見張りそのものが、だめな書き方を見つけ、よい書き方を通すこと
test('見張りの確かめ', () => {
  for (const bad of ['/(?<=a)b/', 'a.toSorted()', 'c.roundRect(1)', 'Object.groupBy(a, f)', 'class A { static { x(); } }']) assert.equal(checkJs(bad).length, 1, bad);
  for (const good of ['/(?<name>a)/', '[...a].sort()', '// roundRect は使わない', 'class A { static x = 1; }']) assert.equal(checkJs(good).length, 0, good);
  for (const bad of ['a { b { c: d; } }', '@container (width > 1px) { a { c: d; } }', '@property --x { syntax: "*"; }', 'a { color: color-mix(in srgb, red, blue); }',
    'a { background: red; color: color-mix(in srgb, red, blue); }', 'a { --x: red; --x: color-mix(in srgb, red, blue); }',
    '@supports not (color: color-mix(in srgb, red, blue)) { a { color: color-mix(in srgb, red, blue); } }', '@supports (gap: 1px) { a { c: d; } } a { --x: color-mix(in srgb, red, blue); }']) assert.equal(checkCss(bad).length, 1, bad);
  for (const good of ['@media print { a { c: d; } }', 'a { color: red; color: color-mix(in srgb, red, blue); }', '/* @container */ a { c: d; }', '@supports (color: color-mix(in srgb, red, blue)) { a { --x: color-mix(in srgb, red, blue); color: color-mix(in srgb, red, blue); } }',
    '@supports (container-type: size) { @container (width > 1px) { a { c: d; } } }', '@keyframes k { from { c: d } to { c: e } }']) assert.equal(checkCss(good).length, 0, good);
  assert.deepEqual(checkHtml('<p>\n<script>\nx.toSorted()\n</script>'), [{ line: 3, why: JS_RULES[1][1] }]);
});

for (const f of files) {
  test(`${f}: 古い iPad で読めない書き方が無い`, () => {
    const text = fs.readFileSync(path.join(HOME, f), 'utf8');
    const found = (f.endsWith('.js') ? checkJs : f.endsWith('.css') ? checkCss : checkHtml)(text);
    assert.deepEqual(found.map(x => `${f}:${x.line} ${x.why}`), []);
  });
}

// この Mac の JavaScriptCore は新しいので、分かるのは「Safari の読み方で構文が通るか」まで
test('JavaScriptCore で構文が通る', { skip: fs.existsSync(JSC) ? false : '未実施: この端末に jsc が無い' }, () => {
  const ng = files.filter(f => f.endsWith('.js')).map(f => {
    const r = spawnSync(JSC, ['-e', `try { checkSyntax(${JSON.stringify(path.join(HOME, f))}); print('ok'); } catch (e) { print('NG ' + e); }`], { encoding: 'utf8' });
    return r.stdout.trim() === 'ok' ? '' : `${f}: ${r.stdout.trim() || r.stderr.trim() || r.error}`;
  }).filter(Boolean);
  assert.deepEqual(ng, []);
});
