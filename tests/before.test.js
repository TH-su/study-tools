'use strict';
// 前の版を読む道具（before.js）の試験。前の版の部品が、中で今の版の部品を掴むと、混ざった版と比べてしまい「前と同じ」の証拠にならない。
const test = require('node:test');
const assert = require('node:assert/strict');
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
