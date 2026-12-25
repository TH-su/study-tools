// 絵と演出の見本ページ（検品用）。#night を付けて開くと、よるの地で始まる
(function () {
  'use strict';
  const A = window.ADV_ART, F = window.ADV_FX;
  const sheets = document.getElementById('sheets'), controls = document.getElementById('controls');

  function make(tag, text, parent) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }
  function section(id, title) {
    const s = make('section', '', sheets);
    s.id = id;
    make('h2', title, s);
    return s;
  }
  function row(parent, items, size, title) {
    if (title) make('h3', title, parent);
    const r = make('div', '', parent);
    r.className = 'row ' + (size || '');
    for (const [svg, caption] of items) {
      const fig = make('figure', '', r);
      fig.innerHTML = svg;   // 中身は ADV_ART が作った文字列だけ
      make('figcaption', caption, fig);
    }
  }
  function button(parent, text, onClick) {
    const b = make('button', text, parent);
    b.type = 'button';
    b.addEventListener('click', e => { F.unlockAudio(); onClick(b, e); });
    return b;
  }

  const NUMS = [6, 12, 30, 36, 49, 60, 77, 91, 97, 210, 1024, 2310, 99991];
  const pf = section('pf', '素因数の森の 生き物');
  row(pf, NUMS.map(n => [A.creature({ n, land: 'pf', showNumber: true, label: `${n} の生き物` }), String(n)]));
  row(pf, [2, 3, 5, 7, 1].map(n => [A.creature({ n, land: 'pf', showNumber: true }), n === 1 ? '1（割り終わり）' : `素数 ${n}`]), '', '小さい素数と 1');
  row(pf, [12, 97, 210, 99991].map(n => [A.creature({ n, land: 'pf', shadow: true, showNumber: true }), `かげ ${n}`]), '', 'かげの生き物');
  row(pf, [30, 97, 2310].map(n => [A.creature({ n, land: 'pf', kira: true, showNumber: true }), `キラ ${n}`]).concat([[A.creature({ n: 60, land: 'pf', kira: true, shadow: true, showNumber: true }), 'キラのかげ 60']]), '', 'キラ');
  row(pf, ['idle', 'hit', 'happy', 'sad'].flatMap(mood => [97, 30].map(n => [A.creature({ n, land: 'pf', mood, showNumber: true }), `${n} ${mood}`])), '', '気持ち');

  const same = section('same', '割っても 同じ子（seed）');
  for (const chain of [[60, 30, 15, 5], [2310, 210, 42, 14, 7, 1], [72, 36, 12, 4, 2]]) {
    row(same, chain.map(n => [A.creature({ n, seed: chain[0], land: 'pf', showNumber: true }), String(n)]), '', `${chain[0]} から 割っていく`);
  }
  const dark = section('shade', 'かげの 素数と 合成数');
  row(dark, [97, 101, 103, 107, 7].map(n => [A.creature({ n, land: 'pf', shadow: true, showNumber: true }), `素数 ${n}`]), '', '素数（目は1つ）');
  row(dark, [49, 121, 125, 64, 343].map(n => [A.creature({ n, land: 'pf', shadow: true, showNumber: true }), `合成数 ${n}`]), '', '同じ素数だけの合成数（目は1つ）');
  row(dark, [60, 30, 15, 5].map(n => [A.creature({ n, seed: 60, land: 'pf', shadow: true, showNumber: true }), String(n)]), '', '60 から 割っていく');
  const violet = section('prime', '素数の 生き物の色');
  row(violet, [2, 3, 5, 7, 97, 997].map(n => [A.creature({ n, land: 'pf', showNumber: true }), `素数 ${n}`]).concat([[A.creature({ n: 97, land: 'pf', kira: true, showNumber: true }), 'キラ 97'], [A.creature({ n: 49, land: 'pf', showNumber: true }), '合成数 49']]));

  for (const [land, title] of [['mul', 'かけ算の峠の 生き物'], ['dl', '分配の塔の 生き物'], ['kj', 'ことわざの里の 生き物']]) {
    const s = section(land, title);
    row(s, [1, 2, 3, 4, 5, 6].map(n => [A.creature({ n, land }), `${n}`]));
    row(s, [['hit', {}], ['happy', {}], ['sad', {}], ['idle', { shadow: true }], ['idle', { kira: true }]].map(([mood, o], i) => [A.creature(Object.assign({ n: i + 1, land, mood }, o)), o.shadow ? 'かげ' : o.kira ? 'キラ' : mood]), '', '気持ち・かげ・キラ');
  }

  const bosses = section('boss', 'ボス');
  row(bosses, ['pf', 'mul', 'dl', 'kj'].map(land => [A.boss(land, 'idle'), land]), 'big');
  row(bosses, ['pf', 'mul', 'dl', 'kj'].flatMap(land => ['hit', 'happy', 'sad'].map(m => [A.boss(land, m), `${land} ${m}`])), '', '気持ち');

  const rivals = section('rival', '素数スピードの ライバル');
  for (const r of A.RIVALS) row(rivals, ['idle', 'happy', 'sad', 'frozen'].map(m => [A.rival(r.id, m), m]), '', `${r.id} ${r.name} — ${r.tagline}`);

  const pals = section('companion', '相棒');
  row(pals, A.COMPANION_FORMS.map(c => [A.companion(c.form, 'idle'), `Lv${c.level} ${c.name}`]));
  for (const m of ['happy', 'sleepy', 'trick']) row(pals, A.COMPANION_FORMS.map(c => [A.companion(c.form, m), `${c.form}`]), '', m);

  const items = section('items', '小物');
  row(items, [2, 3, 5, 7, 11, 13, 17, 47, 101, 997].map(p => [A.shard(p), `かけら ${p}`]), 'small');
  row(items, [[A.star(true), '★'], [A.star(false), '☆'], [A.chest(false), 'たからばこ'], [A.chest(true), 'あいた'], [A.lockIcon(), 'かぎ'], [A.ticket(), 'お休み券'], [A.medal('bronze'), '銅'], [A.medal('silver'), '銀'], [A.medal('gold'), '金']]
    .concat(['pf', 'mul', 'dl', 'kj'].map(l => [A.landEmblem(l), l])), 'small');
  row(items, Array.from({ length: 11 }, (_, i) => [A.titleBadge(i + 1), `称号 ${i + 1}`]), 'small');

  const fx = section('effects', '演出と音');
  F.init(document.getElementById('fx'));
  const centerX = () => window.innerWidth / 2, centerY = () => window.innerHeight / 2;
  make('h3', 'はじける（burst）', fx);
  const bursts = make('div', '', fx); bursts.className = 'buttons';
  for (const k of F.BURST_KINDS) button(bursts, k, () => F.burst(k, centerX(), centerY()));
  make('h3', '季節と空（ambient）', fx);
  const airs = make('div', '', fx); airs.className = 'buttons';
  for (const k of F.AMBIENT_KINDS) button(airs, k, () => F.ambient(k));
  button(airs, '星＋雪', () => F.ambient(['stars', 'snow']));
  button(airs, '星＋流れ星＋雪', () => F.ambient(['stars', 'shooting', 'snow']));
  button(airs, 'とめる', () => F.ambient(null));
  button(airs, 'きょうの季節', () => F.ambient(F.ambientForDate(new Date())));
  make('h3', '音（sfx）', fx);
  const sounds = make('div', '', fx); sounds.className = 'buttons';
  let combo = 0;
  for (const k of F.SFX_NAMES) button(sounds, k, () => F.sfx(k, k === 'combo' ? combo++ % 15 : undefined));
  make('h3', '設定', fx);
  const conf = make('div', '', fx); conf.className = 'buttons';
  for (const [t, o] of [['うごき ふつう', { motion: 'full' }], ['うごき ひかえめ', { motion: 'reduced' }], ['音 なし', { volume: 0 }], ['音 小', { volume: 0.4 }], ['音 ふつう', { volume: 1 }]]) button(conf, t, () => F.configure(o));
  button(conf, 'とめる（pause）', () => F.pause());
  button(conf, 'つづける（resume）', () => F.resume());

  const ground = button(controls, 'よるの地にする', () => setNight(!document.body.classList.contains('night')));
  function setNight(on) {
    document.body.classList.toggle('night', on);
    ground.setAttribute('aria-pressed', String(on));
    ground.textContent = on ? 'ひるの地にする' : 'よるの地にする';
  }
  setNight(location.hash === '#night');
})();
