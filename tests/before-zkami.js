'use strict';
// 絶対神ハード（mode 'zkami'）を足す前の版（裏モードまでの版）の部品。使い方は before.js の頭
// 今は裏モードの枝の先頭に仮に固定している。裏モードを main に取り込んだら、その取り込みのコミットに付け替える（このコミットが git から消えると、比べる試験は skip になる）
module.exports = require('./before.js')('ed8857fbfd1a5014444fd616fcfa3341a48c561e');
