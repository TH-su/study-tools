'use strict';
// 試験ではない。鬼（と、その裏）・神を、いま遊べる国の一覧。手で書いた物で、試験の中で国の一覧を書くのは ここだけ。
// 国を足す時は、自分の国の行だけを true にする（ほかの行・間の注は動かさない。2つの会話が別の国を足しても、行がぶつからないように）。
// 製品の表（core の MODE_TABLE）と同じ事は slots.test.js の「表: いま遊べる国」が見る。画面に並ぶ事は overlay-check.mjs が、ここから見る
const ALL = ['pf', 'mul', 'dl', 'kj'], open = rows => Object.keys(rows).filter(land => rows[land]);
module.exports = {
  stage: ALL,
  ura: ALL,
  oni: open({
    pf: true,
    // かけ算の峠（鬼）
    mul: true,
    // 分配の塔（鬼）
    dl: true,
    // ことわざの里（鬼）
    kj: true
  }),
  kami: open({
    pf: true,
    // かけ算の峠（神）
    mul: false,
    // 分配の塔（神）
    dl: false,
    // ことわざの里（神）
    kj: false
  }),
  zkami: open({
    pf: true,
    // かけ算の峠（絶対神）
    mul: false,
    // 分配の塔（絶対神）
    dl: false,
    // ことわざの里（絶対神）
    kj: false
  }),
  lap2: ALL,
  lapPlain: ALL,
  lapOni: open({
    pf: true,
    // かけ算の峠（裏の鬼）
    mul: true,
    // 分配の塔（裏の鬼）
    dl: true,
    // ことわざの里（裏の鬼）
    kj: true
  }),
  lapKami: [],
  lapZkami: []
};
