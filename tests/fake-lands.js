'use strict';
// 試験ではない。森のほかの国の神・絶対神の、仮の面の表（RULES。里には表が無い）と仮の種類（kari）を、試験の中だけで製品の部品に差した本文を作る。
// 国の表が本物になる前でも、間・問題・書が その国の物を返す事と、国を渡し忘れて森の物が出ない事を見るため。製品の表には入れない。
// もう1つは、里（kj）を「まだ遊べない国」に閉じた部品。本物の里が遊べるようになっても、遊べない国の断り方を同じ場面で見続けるため（製品の遊べる国を借りると、全部の国が開いた時に、見る場面が無くなる）。
//   SHUT＝閉じた国 ／ SHUT_LANDS＝残りの3つ（閉じた部品で 鬼・神・絶対神を遊べる国） ／ shutSource(遊び方…) → 閉じた adventure-core.js の文字（省くと 鬼・神・絶対神） ／ shutParts() → 閉じた core と、それを読む state {CORE, STATE}
//   kamiSource()・coreSource() → 差した後の adventure-kami.js・adventure-core.js の文字（core は、神・絶対神の遊べる国を4つに広げた物）
// 仮の数は、森の同じ面と わざと変えてある（種類・名前・数の範囲・立方数と「つぎの平方数」の行の有無）
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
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
  () => `\n  for (const table of [LAND_RULES, LAND_BOOKS]) delete table.kj;\n  Object.assign(KINDS, { kari: { ...KINDS.lcm } });\n  Object.assign(LAND_BOOKS, ${JSON.stringify({ mul: { kari: BOOK }, dl: { gcd: TOWER_BOOK } })});\n  Object.assign(LAND_RULES, ${JSON.stringify(RULES)});\n  const api = {`);
const landsTo = (modes, lands) => modes.reduce((text, mode) => put(text, new RegExp(`(\\n    ${mode}: modeRow\\(null, )(?:openLands\\(\\{[^}]*\\}\\)|\\['pf'\\]|LANDS(?=,))`), `$1${lands}`), read('adventure-core.js'));
const coreSource = () => landsTo(['kami', 'zkami'], 'LANDS');

const SHUT = 'kj', SHUT_LANDS = ['pf', 'mul', 'dl'];
const shutSource = (modes = ['oni', 'kami', 'zkami']) => landsTo(modes, JSON.stringify(SHUT_LANDS).replaceAll('"', "'"));
let parts = null;
function shutParts() {
  if (parts) return parts;
  const load = (file, text, swap) => {
    const m = new Module(path.join(__dirname, '..', file));
    m.filename = m.id;
    m.require = id => (id in swap ? swap[id] : require(id.startsWith('./') ? path.join(__dirname, '..', id) : id));
    m._compile(text, m.filename);
    return m.exports;
  };
  const CORE = load('adventure-core.js', shutSource(), {});
  return (parts = { CORE, STATE: load('adventure-state.js', read('adventure-state.js'), { './adventure-core.js': CORE }) });
}
module.exports = { kamiSource, coreSource, BOOK, SHUT, SHUT_LANDS, shutSource, shutParts };
