'use strict';
// 前の版を読む道具（before.js）の試験。前の版の部品が、中で今の版の部品を掴むと、混ざった版と比べてしまい「前と同じ」の証拠にならない。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const CORE = require('../adventure-core.js');
const beforeAt = require('./before.js');

// 部品を deps なしで core から読む state がある版（遊び方の表を core に置いた版）と、神の部品がまだ無い版
const { before, skip } = beforeAt('bacab0b851ba7bce69fe3c168f38407070d64aad'), OLDER = beforeAt('7df812e646cba9cc8f0b65aa33a4229d92ce8c78');
// 表を差し替えている間に、前の版の state が「裏は図鑑に入れるか」を何と答えるか
function answerWith(core) {
  const kept = core.MODE_TABLE;
  core.MODE_TABLE = { ...kept, lap2: { ...kept.lap2, zukan: true } };
  try { return before('state').keeps('lap2', 'zukan'); } finally { core.MODE_TABLE = kept; }
}
test('前の版の state が中で読む core は、同じコミットの before(core) と同じ物。今の版の core ではない', { skip }, () => {
  assert.notEqual(before('core'), CORE);
  assert.equal(before('state').keeps('lap2', 'zukan'), false);
  assert.equal(answerWith(before('core')), true);
  assert.equal(answerWith(CORE), false);
});
test('前の版の core が使う神の部品も、同じコミットの before(kami)', { skip }, () => {
  const kami = before('kami'), kept = kami.kamiStage, rule = () => before('core').stageRule({ mode: 'kami', land: 'pf', stage: 1 }).total;
  assert.notEqual(kami, require('../adventure-kami.js'));
  assert.notEqual(rule(), 99);
  kami.kamiStage = (...args) => ({ ...kept(...args), questions: 99 });
  try { assert.equal(rule(), 99); } finally { kami.kamiStage = kept; }
});
test('そのコミットに無い部品は、今の版で埋めない。じかに読めば null、部品の中から求めたら投げる', { skip: OLDER.skip }, () => {
  assert.equal(OLDER.before('kami'), null);
  assert.throws(() => beforeAt('a89979e0bbce7513aa54680790c79464237791c4').partOf('./adventure-kami.js'), /a89979e に無い部品です/);
});
test('どの物にも元からある名前（constructor など）を、部品と取り違えない', { skip }, () => {
  for (const name of ['constructor', 'toString', '__proto__']) assert.equal(before(name), null, name);
  assert.throws(() => beforeAt('bacab0b851ba7bce69fe3c168f38407070d64aad').partOf('./adventure-constructor.js'), /bacab0b に無い部品です/);
});
test('git が動かない時は、「履歴が無い」と同じ skip にせず、投げる。コミットが無いだけなら skip の文', () => {
  const NONE = '0'.repeat(40), load = options => spawnSync(process.execPath, ['-e', `process.stdout.write(String(require('./before.js')('${NONE}').skip))`], { cwd: __dirname, encoding: 'utf8', ...options });
  const noCommit = load({}), noGit = load({ env: { PATH: path.join(__dirname, 'no-such-folder') } });   // git の見つからない道だけを渡す
  assert.deepEqual([noCommit.status, noCommit.stdout], [0, '未実施: git に 0000000 が無い']);
  assert.notEqual(noGit.status, 0, noGit.stdout);
  assert.match(noGit.stderr, /git が動きません.*ENOENT/);
});
