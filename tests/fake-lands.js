'use strict';
// 試験ではない。森のほかの国の神・絶対神の、仮の面の表（RULES）と仮の種類（kari）を、試験の中だけで製品の部品に差した本文を作る。
// 国の表が本物になる前でも、間・問題・書が その国の物を返す事と、国を渡し忘れて森の物が出ない事を見るため。製品の表には入れない。
//   kamiSource()・coreSource() → 差した後の adventure-kami.js・adventure-core.js の文字（core は、神・絶対神の遊べる国を4つに広げた物）
// 仮の数は、森の同じ面と わざと変えてある（種類・名前・数の範囲・立方数と「つぎの平方数」の行の有無）
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const SMALL = { two: { from: 12, to: 30, prime: 7, cap: 500 } }, NEAR = { plain: { to: 199, gap: 40, ways: 2, near: true } };
const RULES = {
  mul: {
    kami: [null,
      { name: '仮・峠の間', line: '仮の 峠の 一言', questions: 2, lives: 3, forms: { lcm: SMALL } },
      { name: '仮・峠の まぜまぜの間', line: '仮の 峠の まぜた 一言', questions: 3, lives: 1, forms: { kari: SMALL, square: { cube: { from: 24, to: 300, prime: 11, min: 2 } }, fermat: NEAR } }],
    zkami: [null, { name: '仮・真・峠の間', line: '仮の 真の 一言', questions: 4, lives: 1, forms: { kari: SMALL, fermat: NEAR } }]
  },
  dl: { kami: [null, { name: '仮・塔の間', line: '仮の 塔の 一言', questions: 3, lives: 2, forms: { gcd: { two: { from: 20, to: 130, prime: 7, least: 6 } } } }] }
};
// 足した種類の頁と、森にもある種類（gcd）の 塔の言い方の頁。塔の例は、森の例（72 と 120）とちがい、2つとも 塔と森の両方の範囲に入る
const BOOK = { title: '仮の ひでん', examples: [{ nums: [12, 18] }], lines: ['仮の 1行目', '仮の 2行目', '仮の 3行目'] };
const TOWER_BOOK = { title: '仮の 塔の ひでん', examples: [{ nums: [60, 84] }], lines: ['仮の 塔の 1行目', '仮の 塔の 2行目', '仮の 塔の 3行目'] };

function put(source, at, text) {
  const out = source.replace(at, text);
  if (out === source) throw new Error(`差し込む所が見つからない: ${at}`);
  return out;
}
const kamiSource = () => put(read('adventure-kami.js'), '\n  const api = {',
  () => `\n  Object.assign(KINDS, { kari: { ...KINDS.lcm } });\n  Object.assign(LAND_BOOKS, ${JSON.stringify({ mul: { kari: BOOK }, dl: { gcd: TOWER_BOOK } })});\n  Object.assign(LAND_RULES, ${JSON.stringify(RULES)});\n  const api = {`);
const coreSource = () => ['kami', 'zkami'].reduce((text, mode) => put(text, new RegExp(`(\\n    ${mode}: modeRow\\(null, )(?:openLands\\(\\{[^}]*\\}\\)|\\['pf'\\])`), '$1LANDS'), read('adventure-core.js'));
module.exports = { kamiSource, coreSource, BOOK };
