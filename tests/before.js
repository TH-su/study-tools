'use strict';
// 前の版（渡したコミット）の部品を、git から読んで返す。今の版と同じ種・同じ出来事で比べて、今までの遊び方が1つも変わっていない事を見るため。
// 使う側は、どの版かを決めた薄い物（before-hard.js・before-kami.js・before-speedkami.js・before-lap2.js・before-zkami.js・before-slots.js・before-overlay.js・before-lapopen.js・before-lapplain.js・before-laponi.js）を読む。
// slots.test.js（置き場を足す前に公開していた版も見る）と before.test.js（この道具の試験）だけは、これを直に読む。
// beforeAt(コミット) → { before, partOf, COMMIT, skip }
//   before('core') → 部品か null（git の履歴が無い所では null。試験は skip の文を出して飛ばす）。git そのものが動かない時は投げる（比べていないのに、飛ばしただけに見えないように）
//   部品どうしの読み込み（中の require('./adventure-….js')）も、同じコミットの部品を返す。そのコミットに無い部品を求められたら投げる（黙って今の版へ落ちない）。partOf がその口
const { spawnSync } = require('node:child_process');
const Module = require('node:module');
const path = require('node:path');

const HOME = path.join(__dirname, '..');

module.exports = function beforeAt(COMMIT) {
  const parts = Object.create(null);
  function before(name) {
    if (name in parts) return parts[name];
    const file = `adventure-${name}.js`;
    const r = spawnSync('git', ['show', `${COMMIT}:${file}`], { cwd: HOME, encoding: 'utf8', maxBuffer: 1 << 24 });
    if (r.error) throw new Error(`git が動きません: ${r.error.message}`);
    if (r.status !== 0) return (parts[name] = null);
    const m = new Module(path.join(HOME, file));
    m.filename = path.join(HOME, file);
    m.require = id => (id.startsWith('node:') ? require(id) : partOf(id));
    m._compile(r.stdout, m.filename);
    return (parts[name] = m.exports);
  }
  function partOf(id) {
    const [, name] = /^\.\/adventure-([a-z-]+)\.js$/.exec(id) || [], found = name ? before(name) : null;
    if (!found) throw new Error(`${COMMIT.slice(0, 7)} に無い部品です: ${id}`);
    return found;
  }
  return { before, partOf, COMMIT, skip: before('core') ? false : `未実施: git に ${COMMIT.slice(0, 7)} が無い` };
};
