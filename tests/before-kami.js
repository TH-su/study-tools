'use strict';
// 神ハードを足す前の版（コミット 7df812e。ハード・鬼ハードとクラウド保存がある版）の部品を、git から読んで返す。今の版と同じ種で比べて、今までの遊び方が1つも変わっていない事を見るため。
// before('core') → 部品か null（git の履歴が無い所では null。試験は「未実施」と出して飛ばす）。
// state・store・sync は、ほかの部品を deps で渡して使う（渡さないと、今の版の部品を読んでしまう）
const { spawnSync } = require('node:child_process');
const Module = require('node:module');
const path = require('node:path');

const HOME = path.join(__dirname, '..');
const COMMIT = '7df812e646cba9cc8f0b65aa33a4229d92ce8c78';
const parts = {};

function before(name) {
  if (name in parts) return parts[name];
  const file = `adventure-${name}.js`;
  const r = spawnSync('git', ['show', `${COMMIT}:${file}`], { cwd: HOME, encoding: 'utf8', maxBuffer: 1 << 24 });
  if (r.status !== 0) return (parts[name] = null);
  const m = new Module(path.join(HOME, file));
  m.filename = path.join(HOME, file);
  m.paths = [];
  m._compile(r.stdout, m.filename);
  return (parts[name] = m.exports);
}

module.exports = { before, COMMIT, skip: before('core') ? false : `未実施: git に ${COMMIT.slice(0, 7)} が無い` };
