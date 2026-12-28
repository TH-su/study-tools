'use strict';
// 素数スピードの「神」（kami）と「絶対神」（zettai）の、対戦の中身の試験。記録の側は tiers.test.js、難しさの表は speed-kami-rates.mjs。
// 前半は、今までの強さと ひとりの動きが、前の版（1f385ad。before-speedkami.js が git から読む）と同じ事を見る。
// 式の値・素数の並びは、部品の求め方を使わず、ここの計算（valueOf・primesOf）で確かめる
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const STATE = require('../adventure-state.js');
const { before, skip } = require('./before-speedkami.js');

const RIVALS = [0, 1, 2, 3, 4, 5, 6, 7], NEW = ['kami', 'zettai'], OLD_STRENGTHS = ['easy', 'normal', 'hard', 'oni'];
const viaJson = v => JSON.parse(JSON.stringify(v));
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
  return o;
}
const product = list => list.reduce((a, b) => a * b, 1);
function primesOf(n) {
  const list = [];
  for (let p = 2; p * p <= n; p++) while (n % p === 0) { list.push(p); n /= p; }
  return n > 1 ? [...list, n] : list;
}
// 式の文字を計算する。'48²−1'・'37×(6＋4)' など。計算できない文は null
function valueOf(text) {
  const js = text.replace(/²/g, '**2').replace(/×/g, '*').replace(/＋/g, '+').replace(/−/g, '-').replace(/\s/g, '');
  return /^[\d+\-*()]+$/.test(js) ? Function(`return ${js}`)() : null;
}
const shapeOf = n => { const seen = []; return [...String(n)].map(d => { if (!seen.includes(d)) seen.push(d); return 'ABCDEF'[seen.indexOf(d)]; }).join(''); };

/* ---------- 今までの強さと ひとりは、前の版と同じ ---------- */
const errorOf = f => { try { return ['ok', JSON.stringify(f())]; } catch (e) { return [e.name, e.message]; } };

test('前の版と同じ: 公開していた値と口が全部そのままある。増えた口は決めた物だけ', { skip }, () => {
  const OLD = before('speed');
  for (const [key, value] of Object.entries(OLD)) {
    assert.equal(typeof SPEED[key], typeof value, key);
    if (typeof value === 'function') assert.equal(SPEED[key].length, value.length, key);
    else assert.deepEqual([SPEED[key], Object.isFrozen(SPEED[key])], [value, Object.isFrozen(value)], key);
  }
  assert.deepEqual(Object.keys(SPEED).filter(key => !(key in OLD)).sort(), ['KAMI_THINK', 'UPPER', 'ZETTAI_NEXT', 'speedBook', 'speedFormulas', 'speedPenalty', 'speedShowText', 'speedThinkMs']);
});

test('前の版と同じ: 投げる条件と文・経験値の全部の組・勧める強さ', { skip }, () => {
  const OLD = before('speed'), both = (what, f) => assert.deepEqual(errorOf(() => f(SPEED)), errorOf(() => f(OLD)), what);
  const good = { mode: 'vs', rival: 0, strength: 'normal', seed: 1 };
  for (const over of [{}, { mode: 'x' }, { mode: undefined }, { rival: 8 }, { rival: -1 }, { rival: 1.5 }, { rival: undefined }, { rival: '1' }, { strength: 'x' }, { strength: null }, { strength: 'toString' }, { strength: undefined }, { seed: 1.5 }, { seed: undefined }, { seed: '1' },
    { mode: 'solo' }, { mode: 'solo', level: 0 }, { mode: 'solo', level: 1 }, { mode: 'solo', level: 8 }, { mode: 'solo', level: 9 }, { mode: 'solo', level: 2, strength: 'oni' }]) both(JSON.stringify(over), S => S.speedInit({ ...good, ...over }));
  const first = OLD.speedInit(good);
  for (const ev of [{ type: 'start' }, { type: 'start', t: NaN }, { type: 'start', t: '1' }, { type: 'jump', t: 1 }, { type: 'tap', t: 1, p: 2, step: 0 }, { type: 'tap', t: 1, who: 'you', p: 2, step: 0 }, { type: 'declare', t: 1, who: 'x', step: 0 }, { type: 'tap', t: 1, who: 'me', p: 2, step: 0 }, { type: 'tick', t: 1 }, { type: 'resume', t: 1 }, { type: 'pause', t: 1 }]) {
    both(JSON.stringify(ev), S => S.speedStep(first, ev));
  }
  for (const record of [undefined, null, {}, { wins: 0 }, ...[undefined, 'easy', 'normal', 'hard', 'oni'].map(beat => ({ wins: 1, beat }))]) both(JSON.stringify(record), S => S.suggestStrength(record));
  for (const mode of ['vs', 'solo']) for (const rival of [...RIVALS, 8, undefined]) for (const strength of [undefined, 'x', 'toString', ...OLD_STRENGTHS]) {
    for (let bits = 0; bits < 8; bits++) for (let shards = 0; shards <= 12; shards++) both([mode, rival, strength, bits, shards].join(), S => S.speedXp({ mode, rival, strength, shards, won: Boolean(bits & 1), firstWin: Boolean(bits & 2), replayHalf: Boolean(bits & 4) }));
  }
});

// 出来事を1つずつ選んで、2つの版へ同じ物を送る。選ぶのは前の版の様子だけを見て決める
function compareDuel(OLD, opts, deps, seen) {
  const rng = CORE.makeRng(opts.seed * 7919 + 3), pick = list => list[Math.floor(rng() * list.length)];
  const slow = rng() < 0.3;                                 // 点が動かないまま時間切れ・延長になる対戦も作る
  let a = OLD.speedInit(opts, deps), b = SPEED.speedInit(opts, deps), t = 1000, cpu = null, stale = 0;
  const same = what => assert.equal(JSON.stringify(b), JSON.stringify(a), what);
  const send = (name, ev) => {
    const text = JSON.stringify(b), was = a;
    deepFreeze(b);
    const x = OLD.speedStep(a, { t, ...ev }, deps), y = SPEED.speedStep(b, { t, ...ev }, deps), where = `${JSON.stringify(opts)} ${name} ${JSON.stringify(ev)}`;
    assert.equal(JSON.stringify(b), text, `渡した state を書き換えない ${where}`);
    assert.equal(JSON.stringify([y.state, y.fx, y.cpu]), JSON.stringify([x.state, x.fx, x.cpu]), where);
    a = x.state; b = y.state;
    if (x.cpu === 'replan') {
      const plan = OLD.speedCpuPlan(a, deps);
      assert.equal(JSON.stringify(SPEED.speedCpuPlan(b, deps)), JSON.stringify(plan), where);
      cpu = plan && { at: t + plan.delay, ev: { ...plan.action, who: 'cpu', step: plan.step } };
    }
    for (const at of [t, t + 137]) assert.equal(JSON.stringify(SPEED.speedView(b, at)), JSON.stringify(OLD.speedView(a, at)), where);
    assert.equal(JSON.stringify(SPEED.speedResult(b)), JSON.stringify(OLD.speedResult(a)), where);
    seen[name] = (seen[name] || 0) + 1;
    for (const f of x.fx) seen['fx ' + f.type] = (seen['fx ' + f.type] || 0) + 1;
    if (ev.type === 'pause' && was.pauses === 2 && a.pauses === 3) seen['3回目のとめる'] = (seen['3回目のとめる'] || 0) + 1;
    if (was.overtime && a.phase === 'done') seen['延長で決着'] = (seen['延長で決着'] || 0) + 1;
    return x;
  };
  same('はじめ');
  send('始める', { type: 'start' });
  for (let i = 0; i < 600 && a.phase !== 'done'; i++) {
    const hand = (type, over) => ({ type, who: 'me', step: a.step, ...over }), last = a.lastTake;
    if (i === 30 && opts.mode === 'vs' && opts.seed % 2 && a.phase === 'play') [a, b] = [a, b].map(s => ({ ...s, points: { me: 4, cpu: 4 }, deadline: t }));   // 同点のまま時間切れになる所
    if (a.phase === 'paused') { t += 500 + rng() * 4000; send('再開', { type: 'resume' }); continue; }
    if (a.phase !== 'play') {
      if (rng() < 0.04) { send('秒読み・間でとめる', { type: 'pause' }); continue; }
      const late = rng() < 0.1 ? 3000 : 0;
      t = Math.max(t, a.phaseEndsAt) + late;
      send(late ? '遅れた tick' : 'tick', { type: 'tick' });
      continue;
    }
    if (cpu && cpu.at <= t + 1500 && !(slow && rng() < 0.9)) { t = Math.max(t, cpu.at); const { ev } = cpu; cpu = null; send('相手の手', ev); continue; }
    const x = rng(), p = CORE.smallestFactor(a.rem);
    if (last && last.who === 'me' && x < 0.25) { t += rng() * 80; send('二度押し', hand('tap', { p: last.p })); }
    else if (last && last.who === 'cpu' && x < 0.25) { t += rng() * 240; send('見のがし', hand('tap', { p: last.p })); }
    else if (x < 0.30) send('古い番号の手', hand(pick(['tap', 'declare']), { p: 2, step: stale }));
    else if (x < 0.33) send('キーに無い素数', hand('tap', { p: 97 }));
    else if (x < 0.36) { t += rng() * 400; send('とめる', { type: 'pause' }); }
    else if (x < 0.38) { t += 20000 * rng(); send('遅れた tick', { type: 'tick' }); }
    else if (x < 0.40) send('2度目の始める', { type: 'start' });
    else if (x < 0.55) { t += 300 + rng() * 1000; send('当てずっぽう', rng() < 0.3 ? hand('declare') : hand('tap', { p: pick(a.keys) })); }
    else if (slow) { t += 4000; send('待つ', { type: 'tick' }); }
    else { t += 300 + rng() * 1500; stale = a.step; send('正しい手', p === a.rem ? hand('declare') : hand('tap', { p })); }
  }
  for (const type of ['tick', 'pause', 'resume']) send('終わった後', { type });
}
test('前の版と同じ: 4つの強さと ひとりは、1手ごとの state・fx・相手の手・見せる値・結果が、JSON の文字まで同じ', { skip }, () => {
  const OLD = before('speed'), seen = {}, ownNumbers = { ...CORE, ownNumbers: true };
  for (let seed = 1; seed <= 12; seed++) for (const n of RIVALS) {
    for (const strength of OLD_STRENGTHS) compareDuel(OLD, { mode: 'vs', rival: n, strength, seed: seed * 31 + n }, undefined, seen);
    compareDuel(OLD, { mode: 'solo', level: n + 1, seed: seed * 17 + n }, undefined, seen);
    if (seed <= 3) compareDuel(OLD, { mode: 'vs', rival: n, strength: 'oni', seed }, ownNumbers, seen);
    if (seed <= 3) compareDuel(OLD, { mode: 'solo', level: n + 1, seed }, ownNumbers, seen);
  }
  for (const name of ['tick', '遅れた tick', '相手の手', '二度押し', '見のがし', '古い番号の手', 'キーに無い素数', 'とめる', '秒読み・間でとめる', '再開', '2度目の始める', '当てずっぽう', '正しい手', '終わった後', '延長で決着', '3回目のとめる',
    'fx overtime', 'fx pauseCost', 'fx gift', 'fx miss', 'fx clear', 'fx take', 'fx done']) assert.ok(seen[name] >= 20, `${name} の回数が少ない: ${seen[name]}`);
});

test('前の版と同じ: ひとりは、強さに神・絶対神を渡しても、今までの数が出る（式の項目も付かない）', () => {
  const play = strength => {
    let s = SPEED.speedInit({ mode: 'solo', level: 4, strength, seed: 5 }), t = 0;
    const log = [], send = ev => { const r = SPEED.speedStep(s, { t, ...ev }); s = r.state; log.push([{ ...s, strength: null }, r.fx, r.cpu, SPEED.speedView(s, t), SPEED.speedResult(s)]); };
    send({ type: 'start' });
    for (t = 3000; t < 20000; t += 900) { send({ type: 'tick' }); if (s.phase === 'play') send(CORE.isPrime(s.rem) ? { type: 'declare', who: 'me', step: s.step } : { type: 'tap', who: 'me', p: CORE.smallestFactor(s.rem), step: s.step }); }
    return JSON.stringify(log);
  };
  for (const strength of NEW) { assert.equal(play(strength), play('normal')); assert.ok(!play(strength).includes('"show"')); }
});

/* ---------- 出る式 ---------- */
const KINDS_OF = [['product'], ['bundle'], ['sq1', 'sqdiff'], ['sq1', 'sqdiff'], ['repeat'], ['repeat', 'repeat6'], ...Array(2).fill(['bundle', 'product', 'repeat', 'repeat6', 'sq1', 'sqdiff'])];
const KEY_COUNT = [6, 6, 6, 6, 8, 8, 9, 10];   // 神・絶対神の対戦に並ぶキーの数（設計の値）。1・2人目も 6つ
const keysOf = rival => CORE.pfKeysFor(12).slice(0, KEY_COUNT[rival]);
const POOL_SIZE = [1181, 3563, 378, 378, 125, 445, 9324, 9400];
// 種類ごとの式の形
const LOOKS = { product: /^\d+×\d+$/, bundle: /^(\d+)×\d+[＋−]\1×\d+$/, sq1: /^\d+²−1$/, sqdiff: /^\d+²−\d+²$/, repeat: /^\d{3,4}$/, repeat6: /^\d{6}$/ };

test('式: 出る式の全部が、設計の決まりを守る（値・素数の並び・途中の分け方・かけらの数・長さ・書の例を出さない）', () => {
  for (const rival of RIVALS) {
    const list = SPEED.speedFormulas(rival), keys = keysOf(rival), shown = SPEED.speedBook(rival).flatMap(b => b.examples.map(x => x.n));
    assert.equal(list.length, POOL_SIZE[rival], `${rival + 1}人目の式の数`);
    assert.deepEqual([...new Set(list.map(f => f.kind))].sort(), KINDS_OF[rival]);
    assert.equal(new Set(list.map(f => SPEED.speedShowText(f.show))).size, list.length, '同じ式が2つ無い');
    assert.ok(Math.abs(list.reduce((sum, f) => sum + f.chance, 0) - 1) < 1e-9 && list.every(f => f.chance > 0));
    for (const f of list) {
      const text = SPEED.speedShowText(f.show), primes = primesOf(f.n), others = primes.filter(p => !keys.includes(p));
      assert.equal(valueOf(text), f.n, text);
      assert.deepEqual(f.factors, primes, text);
      assert.match(text, LOOKS[f.kind]);
      assert.ok(text.length <= 11, `長さ ${text}`);
      assert.ok(primes.length >= 3 && primes.length <= 6, `かけらの数 ${text}`);
      assert.ok(primes.every(p => primes.filter(x => x === p).length <= 2), `同じ素数が3こ ${text}`);
      assert.ok(others.length <= 1 && others.every(p => p <= 200), `キーに無い素数 ${text}`);
      assert.ok(!shown.includes(f.n), `書の例 ${text}`);
      // 途中の分け方は、どの段も積が n で、後の段ほど細かい。素数の並びそのものは入れない
      let coarse = 1;
      for (const row of f.parts) {
        assert.ok(product(row) === f.n && row.every(x => Number.isInteger(x) && x > 1) && row.length > coarse && row.length < primes.length, `${text} ${row}`);
        coarse = row.length;
      }
      assert.ok(f.show.every(x => (x.t === 'num' ? Number.isInteger(x.v) : x.t === 'sq' ? !('v' in x) : x.t === 'op' && ['×', '＋', '−'].includes(x.v))), text);
    }
  }
});

// 設計で決めた割合（%）。部品の表から読まず、ここに直に書く。変える時は、難しさの表（speed-kami-rates.mjs）を回し直して決める
//   kinds 種類 ／ sizes かけらが 3・4・5・6こ。3この割合が、2こ取られた後の「素数だ！」が当たる率になる
//   hit その素数で割れる式の上限 ／ again その素数で割れる式のうち、もう1回割れる物の上限。[2, 3, 5, 7以上] の順
// 1・2人目は、どのキーも同じ 38。前の版はキーが 4つ・5つで、1人目は 7 が 71% の式で割れた。7 を1こ当てれば、残りを見た目だけで取り切れて（神 1人目に 36%）、
// わり算の速さが相手と同じ人も 43% 勝てた。割合だけでは閉じないので、設計を「キーを6つにして、どの素数も同じくらい外れる」に変えた
// 2人目は、キーに無い素数（17以上）を必ず入れると、6この式が1つも作れない（いちばん小さい物が 2×2×3×3×5×17 ＝ 3060 で、くくる式の上限 99×23 をこえる）。その 3% は 3〜5こに回る
// 3・4人目の 2 の again は、二乗の差が 2 で割れれば必ず2回割れるので 100
const MIX = { kinds: { product: 100 / 6, bundle: 100 / 6, sq1: 100 / 6, sqdiff: 100 / 6, repeat: 100 / 6, repeat6: 100 / 6 }, sizes: [50, 35, 12, 3], hit: [20, 36, 20, 36], again: [30, 30, 30, 30] };
const DESIGN = [
  { kinds: { product: 100 }, sizes: [50, 35, 12, 3], hit: [38, 38, 38, 38], again: [30, 30, 30, 30] },
  { kinds: { bundle: 100 }, sizes: [52.7, 35.4, 11.9, 0], hit: [38, 38, 38, 38], again: [30, 30, 30, 30] },
  { kinds: { sq1: 40, sqdiff: 60 }, sizes: [50, 35, 12, 3], hit: [25, 42, 25, 42], again: [100, 30, 30, 30] },
  { kinds: { sq1: 20, sqdiff: 80 }, sizes: [50, 35, 12, 3], hit: [25, 40, 25, 40], again: [100, 30, 30, 30] },
  { kinds: { repeat: 100 }, sizes: [70, 25, 4, 1], hit: [20, 42, 20, 42], again: [30, 30, 30, 30] },
  { kinds: { repeat: 70, repeat6: 30 }, sizes: [50, 30, 14, 6], hit: [22, 40, 22, 40], again: [25, 25, 25, 25] },
  MIX, MIX
];
test('式: 種類・かけらの数の割合は設計の値どおり。割れる率・同じ素数でもう1回割れる率・1つの数が出る率は、上限をこえない', () => {
  for (const rival of RIVALS) {
    const list = SPEED.speedFormulas(rival), { kinds, sizes, hit, again } = DESIGN[rival], share = test => 100 * list.filter(test).reduce((sum, f) => sum + f.chance, 0);
    const near = (value, goal, what) => assert.ok(Math.abs(value - goal) <= 1, `${rival + 1}人目 ${what} ${value} 設計は ${goal}`), under = (value, max, what) => assert.ok(value <= max + 0.5, `${rival + 1}人目 ${what} ${value} 上限は ${max}`);
    for (const [kind, goal] of Object.entries(kinds)) near(share(f => f.kind === kind), goal, kind);
    sizes.forEach((goal, i) => near(share(f => primesOf(f.n).length === i + 3), goal, `${i + 3}こ`));
    for (const p of keysOf(rival)) {
      const at = p === 2 ? 0 : p === 3 ? 1 : p === 5 ? 2 : 3, once = share(f => f.n % p === 0);
      under(once, hit[at], `${p}で割れる`);
      under(100 * share(f => f.n % (p * p) === 0) / once, again[at], `${p}でもう1回割れる`);
    }
    for (const n of new Set(list.map(f => f.n))) under(share(f => f.n === n), 3, `数 ${n}`);
  }
});

test('式: 1・2人目は、どの式にもキーに無い素数が1つある。5・6人目は、割れる素数のちがう形が混ざる', () => {
  for (const rival of [0, 1]) assert.ok(SPEED.speedFormulas(rival).every(f => primesOf(f.n).filter(p => p > 13).length === 1));
  for (const [rival, shapes] of [[4, ['AAA', 'AABB', 'ABAB', 'ABBA']], [5, ['AAA', 'AABB', 'ABAB', 'ABABAB', 'ABBA', 'ABCABC']]]) {
    const share = {};
    for (const f of SPEED.speedFormulas(rival)) share[shapeOf(f.n)] = (share[shapeOf(f.n)] || 0) + f.chance;
    assert.deepEqual(Object.keys(share).sort(), shapes);
    for (const [shape, rate] of Object.entries(share)) assert.ok(rate >= 0.05 && rate <= 0.55, `${rival + 1}人目 ${shape} ${rate}`);
  }
});

test('式: 6けたのくりかえしは、2段で分ける。1段目は 1001（3けた×2）か 10101（2けた×3）、2段目はそれを素数に分けた物', () => {
  const seen = { 1001: 0, 10101: 0 };
  for (const f of SPEED.speedFormulas(5).filter(x => x.kind === 'repeat6')) {
    const unit = shapeOf(f.n) === 'ABCABC' ? 1001 : 10101, a = f.n / unit, second = [a, ...(unit === 1001 ? [7, 11, 13] : [3, 7, 13, 37])];
    assert.deepEqual(f.parts, primesOf(a).length === 1 ? [[a, unit]] : [[a, unit], second], String(f.n));   // a が素数なら、2段目は答えと同じなので出さない
    if (f.parts.length === 2) seen[unit]++;
  }
  assert.ok(seen[1001] > 0 && seen[10101] > 0, JSON.stringify(seen));
});

test('写し: 外へ渡した式・札・例を書き換えても、出題も state も変わらない。式の表は凍っている', () => {
  const spoil = show => { show[0].v = 1; show.push({ t: 'num', v: 9 }); };
  const run = harm => {
    let s = SPEED.speedInit({ mode: 'vs', rival: 2, strength: 'kami', seed: 8 }), t = 0;
    const log = [];
    const send = ev => {
      const r = SPEED.speedStep(s, { t, ...ev }), view = SPEED.speedView(r.state, t), { list } = SPEED.speedResult(r.state);
      s = r.state;
      log.push(JSON.stringify([s, r.fx, view, list]));
      if (!harm) return;
      for (const f of r.fx) { if (f.show) spoil(f.show); if (f.parts) { f.parts.push([1]); f.factors.push(1); } }
      if (view.kami) { spoil(view.kami.show); view.kami.taken.forEach(x => { x.p = 0; }); view.kami.taken.push({ p: 1, who: 'me' }); }
      for (const f of list || []) { spoil(f.show); f.factors.push(1); f.parts.forEach(row => row.push(1)); f.parts.push([1]); }
      for (const b of SPEED.speedBook(2)) for (const x of b.examples) { x.n = 0; spoil(x.show); }
    };
    send({ type: 'start' });
    for (t = SPEED.COUNT_MS; s.phase !== 'done'; t += 1300) { send({ type: 'tick' }); if (s.phase === 'play') send({ who: 'me', step: s.step, ...(CORE.isPrime(s.rem) ? { type: 'declare' } : { type: 'tap', p: CORE.smallestFactor(s.rem) }) }); }
    return [...log, JSON.stringify(SPEED.speedBook(2)), JSON.stringify(SPEED.speedFormulas(2))];
  };
  assert.deepEqual(run(true), run(false));
  for (const rival of [0, 5]) for (const f of SPEED.speedFormulas(rival)) assert.ok([f.show, ...f.show, f.parts, ...f.parts, f.factors].every(Object.isFrozen));
});

test('書: 相手に出る種類の行だけがあり、例の値も、文の中の計算も合っている', () => {
  let checked = 0;
  for (const rival of RIVALS) {
    const book = SPEED.speedBook(rival);
    assert.deepEqual(book.map(b => b.kind).sort(), KINDS_OF[rival]);
    for (const { kind, title, lines, examples } of book) {
      assert.ok(title && lines.length >= 2 && lines.length <= 3 && examples.length, kind);
      for (const line of lines) assert.match(line, /^[0-9ab ×＋−²()＝、。\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]+$/u, `画面（BOOK_SUM と OP_WORDS）が知らない記号: ${line}`);
      for (const x of examples) {
        const text = SPEED.speedShowText(x.show);
        assert.deepEqual([valueOf(text), LOOKS[kind].test(text), lines.join().includes(text)], [x.n, true, true], text);
      }
      for (const part of lines.flatMap(line => line.split(/[、。]/))) {
        const values = part.split('＝').map(valueOf);
        if (values.length < 2 || values.includes(null)) continue;
        assert.equal(new Set(values).size, 1, part);
        checked++;
      }
    }
  }
  assert.ok(checked >= 30, String(checked));
  assert.throws(() => SPEED.speedBook(8), RangeError);
  assert.throws(() => SPEED.speedFormulas(-1), RangeError);
  SPEED.speedBook(0)[0].lines.push('x');
  assert.equal(SPEED.speedBook(0)[0].lines.length, 3, '返した物を書き換えても、元は変わらない');
});

/* ---------- 対戦を進める道具 ---------- */
// human(state, 乱数) → [押すまでのms, 出来事の中身] か null（何もしない）。state は毎回 JSON を通して凍らせるので、書き換えればその場で落ちる
class Duel {
  constructor(strength, rival, seed) {
    this.t = 1000; this.log = []; this.plan = null; this.rng = CORE.makeRng(seed * 13 + 1);
    this.s = deepFreeze(viaJson(SPEED.speedInit({ mode: 'vs', rival, strength, seed })));
  }
  send(ev) {
    const from = this.s, r = SPEED.speedStep(from, { t: this.t, ...ev });
    assert.deepEqual(viaJson(r.state), r.state, 'state が JSON で往復できる');
    this.s = deepFreeze(viaJson(r.state));
    if (r.cpu === 'replan') { const p = SPEED.speedCpuPlan(this.s); this.plan = p && { ...p, at: this.t + p.delay }; }
    this.log.push({ ev, from, to: this.s, fx: r.fx, t: this.t, plan: this.plan });
    return r.fx;
  }
  wait(ms, ev = { type: 'tick' }) { this.t += ms; return this.send(ev); }
  begin() { this.send({ type: 'start' }); this.wait(SPEED.COUNT_MS); return this; }
  right() { const p = CORE.smallestFactor(this.s.rem); return p === this.s.rem ? { type: 'declare' } : { type: 'tap', p }; }
  mine(ms, move = this.right()) { return this.wait(ms, { ...move, who: 'me', step: this.s.step }); }
  cpu() { const { at, action, step } = this.plan; this.plan = null; this.t = Math.max(this.t, at); return this.send({ ...action, who: 'cpu', step }); }
  view() { return SPEED.speedView(this.s, this.t); }
  play(human) {
    if (this.s.t === null) this.begin();
    let mine = null, key = '';
    while (this.s.phase !== 'done') {
      const { s } = this, now = `${s.step}/${s.freeAt.me}`;
      if (s.phase === 'play' && key !== now) { key = now; const h = human && human(s, this.rng); mine = h && { at: Math.max(this.t, s.freeAt.me) + h[0], ev: { ...h[1], who: 'me', step: s.step } }; }
      const list = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ at, ev: { type: 'tick' } }));
      const next = [...list, mine, this.plan && { at: this.plan.at, cpu: true }].filter(Boolean).reduce((a, b) => (b.at < a.at ? b : a));
      if (next.cpu) this.cpu();
      else { if (next === mine) mine = null; this.t = Math.max(this.t, next.at); this.send(next.ev); }
    }
    return this;
  }
  get fx() { return this.log.flatMap(x => x.fx); }
}
// ときどき まちがえる人
const someone = ms => (s, rng) => {
  const p = CORE.smallestFactor(s.rem), x = rng();
  return [ms * (0.5 + rng()), x < 0.15 ? { type: 'tap', p: s.keys[Math.floor(rng() * s.keys.length)] } : x < 0.2 || p === s.rem ? { type: 'declare' } : { type: 'tap', p }];
};
const everyDuel = (seeds, f) => { for (const strength of NEW) for (const rival of RIVALS) for (let seed = 1; seed <= seeds; seed++) f(strength, rival, seed); };

/* ---------- 見せてよい値 ---------- */
const VIEW = ['mode', 'rival', 'phase', 'hidden', 'n', 'rem', 'step', 'keys', 'me', 'cpu', 'freeze', 'timeLeft', 'overtime', 'countdown', 'pauseCosts', 'kami'];
const FX = {
  count: ['type', 'n'], number: ['type', 'n', 'step', 'show', 'kind'], take: ['type', 'who', 'by', 'p', 'rem', 'point', 'step'], miss: ['type', 'who', 'by', 'p', 'rem'],
  clear: ['type', 'who', 'n', 'show', 'kind', 'parts', 'factors'], gift: ['type', 'to', 'taken', 'got', 'lost'], overtime: ['type'], pause: ['type'], resume: ['type'], pauseCost: ['type', 'to', 'n'], done: ['type']
};
const sortedKeys = o => Object.keys(o).sort();

test('漏れ: view と fx に出る項目は決めた物だけ。数と残りは、神は1こ取られるまで、絶対神は最後まで null', () => {
  const seen = new Set();
  everyDuel(6, (strength, rival, seed) => {
    const d = new Duel(strength, rival, seed).play(someone(1500 + 400 * seed));
    for (const { to, fx, t } of d.log) {
      const view = SPEED.speedView(to, t), open = strength === 'kami' && to.lastTake !== null && !view.hidden;
      assert.deepEqual(sortedKeys(view), [...VIEW].sort());
      assert.deepEqual([view.n, view.rem], open ? [to.n, to.rem] : [null, null]);
      if (view.kami) assert.deepEqual([sortedKeys(view.kami), view.kami.taken.map(sortedKeys).every(k => k.join() === 'p,who')], [['kind', 'show', 'taken'], true]);
      assert.equal(view.kami === null, view.hidden, '数を隠す間は、式も隠す');
      for (const f of fx) {
        assert.ok(FX[f.type], f.type);
        assert.deepEqual(sortedKeys(f), [...FX[f.type]].sort(), f.type);
        seen.add(f.type);
        if (f.type === 'number') assert.equal(f.n, null);
        if (f.type === 'take') assert.equal(typeof f.rem, strength === 'kami' ? 'number' : 'object');
        if (f.type === 'miss') assert.equal(f.rem, open ? to.rem : null);
      }
    }
  });
  for (const type of ['number', 'take', 'miss', 'clear', 'gift', 'done']) assert.ok(seen.has(type), type);
});

test('漏れ: state の n と rem だけを別の値に替えても、見せる値は一字も変わらない（神は1こ取られるまで・絶対神は最後まで）', () => {
  let hiddenCount = 0, openCount = 0;
  everyDuel(4, (strength, rival, seed) => {
    for (const { to, t } of new Duel(strength, rival, seed).play(someone(2500)).log) {
      const text = JSON.stringify(SPEED.speedView(to, t)), other = JSON.stringify(SPEED.speedView({ ...to, n: 987654321, rem: 123456789 }, t));
      const open = strength === 'kami' && to.lastTake !== null && to.phase !== 'count';
      assert.equal(other === text, !open);
      if (open) openCount++; else hiddenCount++;
    }
  });
  assert.ok(hiddenCount > 500 && openCount > 100);
});

test('漏れ: おてつきの fx は、神は1こ目が取られるまで残りを言わず、絶対神は取られた後も言わない', () => {
  for (const strength of NEW) {
    const d = new Duel(strength, 4, 3).begin(), wrong = () => ({ type: 'tap', p: d.s.keys.find(p => d.s.rem % p !== 0) });
    const missIn = fx => fx.find(f => f.type === 'miss');
    assert.equal(missIn(d.mine(300, wrong())).rem, null);
    d.mine(1200);
    assert.equal(missIn(d.mine(300, wrong())).rem, strength === 'kami' ? d.s.rem : null);
  }
});

test('式の正体: 割り切った時の fx clear と、終わった後の結果の一覧にだけ出る。一覧は、とめて捨てた式と割り切っていない最後の式も、出た順に入る', () => {
  everyDuel(3, (strength, rival, seed) => {
    const d = new Duel(strength, rival, seed).begin();
    d.mine(400);
    d.wait(100, { type: 'pause' });
    assert.deepEqual([d.view().kami, d.view().n, SPEED.speedResult(d.s).list], [null, null, null]);
    d.wait(5000, { type: 'resume' });
    d.wait(SPEED.RESUME_COUNT_MS);
    d.play(someone(2000));
    const { list } = SPEED.speedResult(d.s), numbers = d.fx.filter(f => f.type === 'number'), clears = d.fx.filter(f => f.type === 'clear');
    assert.deepEqual(list.map(({ show, kind }) => ({ show, kind })), numbers.map(({ show, kind }) => ({ show, kind })));
    assert.ok(clears.length < list.length);
    for (const f of list) {
      assert.deepEqual(sortedKeys(f), ['factors', 'kind', 'n', 'parts', 'show']);
      assert.deepEqual([valueOf(SPEED.speedShowText(f.show)), primesOf(f.n)], [f.n, f.factors]);
    }
    for (const c of clears) assert.ok(list.some(f => JSON.stringify([f.n, f.show, f.parts, f.factors]) === JSON.stringify([c.n, c.show, c.parts, c.factors])));
    for (const { from } of d.log) assert.equal(SPEED.speedResult(from).list, null);
  });
  assert.ok(!('list' in SPEED.speedResult(SPEED.speedInit({ mode: 'vs', rival: 0, strength: 'oni', seed: 1 }))));
});

test('出題: 神と絶対神は、同じ種なら同じ式の列。同じ対戦で同じ数は出ず、種を変えれば別の列になる', () => {
  const texts = d => SPEED.speedResult(d.s).list.map(f => SPEED.speedShowText(f.show));
  const firsts = new Set();
  for (const rival of RIVALS) for (let seed = 1; seed <= 10; seed++) {
    const [a, b] = NEW.map(strength => texts(new Duel(strength, rival, seed).play(someone(1200)))), n = Math.min(a.length, b.length);
    assert.deepEqual(a.slice(0, n), b.slice(0, n));
    for (const list of [a, b]) assert.equal(new Set(list.map(valueOf)).size, list.length, `同じ対戦で同じ数 ${list}`);
    firsts.add(`${rival} ${a[0]}`);
  }
  assert.ok(firsts.size > 60, String(firsts.size));
  // とめ続けて、出る式を何十こも引かせる
  const d = new Duel('kami', 4, 2).begin(), many = [];
  for (let i = 0; i < 160; i++) {
    d.s = deepFreeze({ ...viaJson(d.s), pauses: 0 });
    many.push(SPEED.speedShowText(d.view().kami.show));
    d.wait(10, { type: 'pause' }); d.wait(10, { type: 'resume' }); d.wait(SPEED.RESUME_COUNT_MS);
  }
  assert.ok(many.every((text, i) => i === 0 || valueOf(text) !== valueOf(many[i - 1])), '式の数より多く引いても、直前と同じ数は出ない');
});

/* ---------- 相手の手 ---------- */
test('相手: 考え終わる時刻は式ごとに1つで、その前には打たない（絶対神は人が先に取っても最後まで・神は1こ目が取られるまで）。おてつきはしない', () => {
  const early = { kami: 0, zettai: 0 };
  everyDuel(8, (strength, rival, seed) => {
    const alone = new Duel(strength, rival, seed).begin(), { readyAt } = alone.s.kami, think = SPEED.speedThinkMs(rival, alone.s.kami.kind, strength), spread = SPEED.RIVALS[rival].jitter / 2;
    assert.ok(Math.abs(readyAt - alone.t - think) <= think * spread + 1, `${readyAt - alone.t} ${think}`);
    assert.ok(Math.abs(alone.plan.at - readyAt) <= 1, `1こ目は、考え終わる時刻ちょうどに打つ ${alone.plan.at} ${readyAt}`);
    const d = new Duel(strength, rival, seed).play(someone(900));
    for (const { from, ev, to, t } of d.log) {
      if (ev.who === 'cpu' && from.phase === 'play' && t < from.kami.readyAt - 1) {
        assert.ok(strength === 'kami' && from.lastTake !== null, `${strength} ${t} ${from.kami.readyAt}`);
        early[strength]++;
      }
      if (to.questionNo === from.questionNo && from.kami.readyAt !== null && ev.type !== 'resume') assert.equal(to.kami.readyAt, from.kami.readyAt, '途中で決め直さない');
    }
    assert.ok(!d.fx.some(f => f.type === 'miss' && f.who === 'cpu'), 'おてつきをしない');
  });
  assert.ok(early.kami >= 20 && early.zettai === 0, JSON.stringify(early));
});

test('相手: 人が考え終わる前に1こ取ると、神はすぐ鬼とまったく同じ手になり、絶対神は考え終わる時刻まで待つ（くりかえしは考える時間が短いので、次の手の速さの方が遅ければ、そちら）', () => {
  let waits = 0;
  everyDuel(8, (strength, rival, seed) => {
    const d = new Duel(strength, rival, seed).begin(), { readyAt } = d.s.kami;
    d.mine(100);
    const { kami, ...oni } = { ...viaJson(d.s), strength: 'oni' };
    if (strength === 'kami') assert.deepEqual(SPEED.speedCpuPlan(d.s), SPEED.speedCpuPlan(oni));
    else {
      const next = d.t + SPEED.speedCpuPlan({ ...viaJson(d.s), kami: { ...viaJson(d.s.kami), readyAt: 0 } }).delay;
      assert.ok(Math.abs(d.plan.at - Math.max(readyAt, next)) <= 1, `${d.plan.at} ${readyAt} ${next}`);
      if (readyAt > next) waits++; else assert.match(d.s.kami.kind, /^repeat/);
    }
  });
  assert.ok(waits >= 32, String(waits));   // くりかえしが出ない 1〜4人目 × 8つの種は、必ず考え終わる時刻まで待つ
});

test('相手: 2こ目からは、神は鬼とまったく同じ手、絶対神は ZETTAI_NEXT のはばの中で、残りの数によらない', () => {
  everyDuel(8, (strength, rival, seed) => {
    const d = new Duel(strength, rival, seed).play(null);
    let next = 0;
    for (const { to, t } of d.log) {
      if (to.phase !== 'play' || to.lastTake === null) continue;
      next++;
      const past = deepFreeze({ ...viaJson(to), kami: { ...viaJson(to.kami), readyAt: 0 } }), plan = SPEED.speedCpuPlan(past);
      assert.deepEqual(SPEED.speedCpuPlan({ ...past, points: { me: 0, cpu: 9 } }), plan, '手かげんしない');
      if (strength === 'kami') { const { kami, ...oni } = { ...past, strength: 'oni' }; assert.deepEqual(plan, SPEED.speedCpuPlan(oni)); continue; }
      const base = SPEED.ZETTAI_NEXT[rival], spread = SPEED.RIVALS[rival].jitter / 2;
      assert.ok(plan.delay >= SPEED.MIN_REACTION_MS && Math.abs(plan.delay - base) <= base * spread + 1, `${t} ${plan.delay}`);
      assert.equal(SPEED.speedCpuPlan({ ...past, rem: 2 * 3 * 5 * 7 }).delay, plan.delay);
    }
    assert.ok(next > 0);
  });
});

test('相手: とめて再開すると、新しい式で考え直す。遅れて届いた tick・とめていた長さは、考える時間に入らない', () => {
  for (const strength of NEW) for (const late of [0, 7000]) {
    const d = new Duel(strength, 3, 9).begin(), first = d.s.kami;
    d.wait(1000, { type: 'pause' });
    assert.equal(SPEED.speedCpuPlan(d.s), null);
    const gap = 60000;
    d.wait(gap, { type: 'resume' });
    assert.equal(d.s.kami.readyAt, first.readyAt + gap + SPEED.RESUME_COUNT_MS, '期限などと同じだけ後ろへずれる');
    d.wait(SPEED.RESUME_COUNT_MS + late);
    assert.notEqual(SPEED.speedShowText(d.s.kami.show), SPEED.speedShowText(first.show));
    const think = SPEED.speedThinkMs(3, d.s.kami.kind, strength);
    assert.ok(Math.abs(d.s.kami.readyAt - d.t - think) <= think * 0.13, String(d.s.kami.readyAt - d.t));
    assert.deepEqual([d.s.kami.past.length, d.s.kami.taken], [2, []]);
  }
});

test('相手: 延長も式で続き、次の1こで決まる。同じ種・同じ出来事なら、何度やっても同じ対戦になる', () => {
  let overtimes = 0;
  everyDuel(3, (strength, rival, seed) => {
    const run = () => {
      const d = new Duel(strength, rival, seed).begin();
      d.s = deepFreeze({ ...viaJson(d.s), points: { me: 5, cpu: 5 }, deadline: d.t + 50 });   // 同点のまま時間切れになる所
      return d.play(null);
    };
    const d = run(), at = d.log.findIndex(x => x.fx.some(f => f.type === 'overtime')), after = d.log.slice(at + 1).flatMap(x => x.fx);
    if (at >= 0) overtimes++;
    assert.deepEqual([after.filter(f => f.type === 'take').length, d.s.phase], [1, 'done']);
    assert.equal(JSON.stringify(run().log), JSON.stringify(d.log));
    const again = () => JSON.stringify(new Duel(strength, rival, seed).play(someone(1500)).log);
    assert.equal(again(), again());
  });
  assert.equal(overtimes, 48);
});

test('取られた素数の札は、取った人と順番のまま並び、次の式で空になる。積と残りを掛けると元の数になる', () => {
  everyDuel(4, (strength, rival, seed) => {
    let taken = [];
    for (const { fx, to, t } of new Duel(strength, rival, seed).play(someone(1800)).log) {
      for (const f of fx) { if (f.type === 'number') taken = []; if (f.type === 'take') taken.push({ p: f.p, who: f.who }); }
      const view = SPEED.speedView(to, t);
      if (view.kami) { assert.deepEqual(view.kami.taken, taken); assert.equal(product(taken.map(x => x.p)) * to.rem, to.n); }
    }
  });
});

test('キー: 神・絶対神は、1・2人目も 2〜13 の6つ。鬼より下・ひとりと、3人目からは、今までと同じ', () => {
  const count = opts => SPEED.speedView(SPEED.speedInit({ seed: 1, ...opts }), 0).keys;
  for (const strength of NEW) for (const rival of RIVALS) assert.deepEqual(count({ mode: 'vs', rival, strength }), keysOf(rival));
  assert.deepEqual(keysOf(0), [2, 3, 5, 7, 11, 13]);
  for (const strength of OLD_STRENGTHS) assert.deepEqual([0, 1, 2].map(rival => count({ mode: 'vs', rival, strength }).length), [4, 5, 6], strength);
  for (const strength of NEW) assert.equal(count({ mode: 'solo', level: 1, strength }).length, 4, 'ひとりは、強さを渡しても変わらない');
});

/* ---------- 見のがし ---------- */
test('見のがし: 神・絶対神は、相手が取って 250ms 未満の同じ素数を、まだ割れても割れなくても、点にも罰にもしない。250ms からと、ちがう素数は、ふつうに数える', () => {
  // 相手が 3 を取った直後の様子を作り、ms 後に p を押す
  const press = (strength, left, ms, p) => {
    const d = new Duel(strength, 2, 6).begin();
    d.s = deepFreeze({ ...viaJson(d.s), n: 3 * left, rem: 3 * left, points: { me: 4, cpu: 4 } });
    d.send({ type: 'tap', who: 'cpu', p: 3, step: d.s.step });
    assert.deepEqual([d.s.rem, d.s.points], [left, { me: 4, cpu: 5 }]);
    const fx = d.mine(ms, { type: 'tap', p }).map(f => f.type);
    return { fx, points: d.s.points, rest: Math.max(0, d.s.freeAt.me - d.t) };
  };
  const nothing = { fx: [], points: { me: 4, cpu: 5 }, rest: 0 }, taken = { fx: ['take'], points: { me: 5, cpu: 5 }, rest: 0 };
  for (const strength of NEW) {
    assert.deepEqual(press(strength, 3 * 5 * 7, 249, 3), nothing, 'まだ割れる');
    assert.deepEqual(press(strength, 5 * 7, 249, 3), nothing, 'もう割れない');
    assert.deepEqual(press(strength, 3 * 5 * 7, 250, 3), taken);
    assert.deepEqual(press(strength, 5 * 7, 250, 3), { fx: ['miss', 'gift'], points: { me: 2, cpu: 7 }, rest: 1000 });
    assert.deepEqual(press(strength, 3 * 5 * 7, 100, 5), taken, 'ちがう素数は、すぐに取れる');
  }
  assert.deepEqual(press('oni', 3 * 5 * 7, 249, 3), taken, '鬼は今までどおり');
  assert.deepEqual(press('oni', 5 * 7, 249, 3), nothing);
});

/* ---------- おてつきの罰 ---------- */
test('罰: 神・絶対神のおてつきは、休み1秒で、かけら2こが相手へ。0より減らず 10こで止まり、動いた数を fx で言う。鬼より下・ひとり・知らない強さは今までどおり1こ', () => {
  for (const strength of NEW) assert.deepEqual(SPEED.speedPenalty(strength), { restMs: 1000, give: 2 });
  for (const strength of [...OLD_STRENGTHS, 'x', 'constructor', null, undefined]) assert.deepEqual(SPEED.speedPenalty(strength), { restMs: 1000, give: 1 }, String(strength));
  SPEED.speedPenalty('kami').give = 9;
  assert.equal(SPEED.speedPenalty('kami').give, 2, '写しを返す');
  const miss = (strength, points, declare, over) => {
    const d = new Duel(strength, 1, 4).begin();
    d.s = deepFreeze({ ...viaJson(d.s), points, ...over });
    const fx = d.mine(600, declare ? { type: 'declare' } : { type: 'tap', p: d.s.keys.find(p => d.s.rem % p !== 0) });
    return { fx: fx.filter(f => f.type !== 'number'), points: d.s.points, rest: d.s.freeAt.me - d.t, phase: d.s.phase };
  };
  for (const strength of NEW) for (const declare of [false, true]) {
    for (const [points, after, got, lost, phase] of [[{ me: 5, cpu: 3 }, { me: 3, cpu: 5 }, 2, 2, 'play'], [{ me: 1, cpu: 3 }, { me: 0, cpu: 5 }, 2, 1, 'play'], [{ me: 0, cpu: 3 }, { me: 0, cpu: 5 }, 2, 0, 'play'], [{ me: 5, cpu: 9 }, { me: 3, cpu: 10 }, 1, 2, 'done'], [{ me: 5, cpu: 8 }, { me: 3, cpu: 10 }, 2, 2, 'done']]) {
      const r = miss(strength, points, declare);
      assert.deepEqual([r.points, r.phase], [after, phase], JSON.stringify(points));
      assert.deepEqual(r.fx.find(f => f.type === 'gift'), { type: 'gift', to: 'cpu', taken: lost > 0, got, lost });
      if (phase === 'play') assert.equal(r.rest, 1000);
    }
    const late = miss(strength, { me: 5, cpu: 5 }, declare, { overtime: true });
    assert.deepEqual([late.points, late.phase, late.fx.some(f => f.type === 'gift')], [{ me: 5, cpu: 5 }, 'play', false], '延長は、おてつきで決めない');
  }
  assert.deepEqual(miss('oni', { me: 5, cpu: 3 }, false).fx.find(f => f.type === 'gift'), { type: 'gift', to: 'cpu', taken: true });
});

test('考える時間: 相手ごとの基準 × 種類の重さ が設計の値どおり。くりかえしだけは強さで違い、残りも見える神は、とても短い。強さを渡し忘れると投げる', () => {
  const THINK = [4000, 3900, 3700, 3500, 3300, 3100, 2800, 2500], WEIGHT = { product: 0.8, bundle: 1, sq1: 0.9, sqdiff: 1 }, REPEAT = { kami: { repeat: 0.28, repeat6: 0.25 }, zettai: { repeat: 0.7, repeat6: 0.7 } };
  for (const strength of NEW) for (const rival of RIVALS) for (const kind of KINDS_OF[rival]) assert.ok(Math.abs(SPEED.speedThinkMs(rival, kind, strength) - THINK[rival] * { ...WEIGHT, ...REPEAT[strength] }[kind]) < 0.001, `${strength} ${rival + 1}人目 ${kind}`);
  for (const strength of [undefined, 'oni', 'x']) assert.throws(() => SPEED.speedThinkMs(4, 'repeat', strength), RangeError);
});

test('考える時間: ばらつきの乱数は、出題とも相手の手とも別の列', () => {
  // 1問目の、出る式の番号（出題の列の1つ目）・考える時間のばらつき・相手の1手目の速さ（鬼・同じ種・手番1）を、種ごとに並べて比べる
  const rival = 1, formulas = SPEED.speedFormulas(rival).map(f => SPEED.speedShowText(f.show)), { jitter } = SPEED.RIVALS[rival], rows = [];
  for (let seed = 1; seed <= 200; seed++) {
    const d = new Duel('zettai', rival, seed).begin(), think = SPEED.speedThinkMs(rival, d.s.kami.kind, 'zettai'), wobble = (d.s.kami.readyAt - d.t) / think;
    d.mine(100);   // 2手目の手番。考え終わった事にして、ZETTAI_NEXT のばらつきだけを取り出す
    const { delay } = SPEED.speedCpuPlan({ ...d.s, kami: { ...d.s.kami, readyAt: 0 } });
    rows.push({ think: wobble, show: formulas.indexOf(SPEED.speedShowText(d.s.kami.show)), cpu: delay / SPEED.ZETTAI_NEXT[rival] });
    const first = SPEED.speedCpuPlan({ ...viaJson(d.log[1].to), lastTake: { who: 'me', p: 2, from: 2 }, kami: { ...viaJson(d.log[1].to).kami, readyAt: 0 } });
    rows[rows.length - 1].first = first.delay / SPEED.ZETTAI_NEXT[rival];
  }
  const mean = key => rows.reduce((sum, r) => sum + r[key], 0) / rows.length, spread = (a, b) => rows.reduce((sum, r) => sum + (r[a] - mean(a)) * (r[b] - mean(b)), 0);
  const link = (a, b) => spread(a, b) / Math.sqrt(spread(a, a) * spread(b, b));
  assert.ok(spread('think', 'think') > 0 && jitter > 0);
  for (const key of ['show', 'cpu', 'first']) assert.ok(Math.abs(link('think', key)) < 0.3, `${key} ${link('think', key)}`);
});

/* ---------- 表・経験値・難しさ ---------- */
test('表: 上の強さの名前は、記録の側（SPEED_TIERS）と対戦の側（UPPER）で同じ。試験の口 ownNumbers は、式の強さでは使えない', () => {
  assert.deepEqual(Object.keys(SPEED.UPPER), Object.keys(STATE.SPEED_TIERS));
  for (const strength of NEW) assert.throws(() => SPEED.speedInit({ mode: 'vs', rival: 0, strength, seed: 1 }, { ...CORE, ownNumbers: true }), RangeError);
  for (const list of [SPEED.KAMI_THINK, SPEED.ZETTAI_NEXT]) assert.ok(list.length === 8 && list.every((ms, i) => ms >= SPEED.MIN_REACTION_MS && (i === 0 || ms < list[i - 1])));
});

test('経験値: 勝った時は、ふつうの式の 2倍（神）・2.5倍（絶対神）。半分の時も最後に1回だけ切り捨てる。負けは0', () => {
  for (const [strength, mul] of [['kami', 2], ['zettai', 2.5]]) for (const rival of RIVALS) for (const firstWin of [true, false]) for (let shards = 0; shards <= 12; shards++) {
    const total = shards * (4 + 2 * (rival + 1)) + 30 + (firstWin ? 50 : 0), xp = over => SPEED.speedXp({ mode: 'vs', rival, strength, shards, firstWin, won: true, replayHalf: false, ...over });
    assert.deepEqual([xp(), xp({ replayHalf: true }), xp({ won: false })], [Math.floor(total * mul), Math.floor(total * mul / 2), 0]);
  }
  assert.equal(SPEED.speedXp({ mode: 'solo', strength: 'kami', shards: 7 }), 14);
});

test('難しさ: 絶対神の くりかえしの相手（5・6人目）に、最初の手が 2.5秒より速くならない見ぬく人が、線のとおり勝てる', async () => {
  const { TYPES, measure } = await import('./speed-kami-rates.mjs'), type = TYPES.find(([name]) => name === '見ぬく×0.85・最初の手は2.5秒より速くならない');
  assert.deepEqual(type[2], [0.70, 1]);   // 線は表と同じ物。考える時間の重さが神と同じ短さだと、わざの分かる人も間に合わない
  for (const rival of [4, 5]) { const { rate, ok } = measure(type, rival, 'zettai', 1000); assert.ok(ok, `${rival + 1}人目 ${rate}`); }
});

test('難しさ: 線のある型は、2つの強さの どの相手でも線の中。押す順をさがす型は時間がかかるので、ここでは1・2人目だけ（全部は speed-kami-rates.mjs）', async () => {
  const { TYPES, measure } = await import('./speed-kami-rates.mjs'), out = [];
  assert.equal(TYPES.filter(([, , line]) => line).length, 23);
  for (const type of TYPES) if (type[2]) for (const strength of NEW) for (const rival of type[1].measure ? [0, 1] : RIVALS) {
    const { rate, ok, rule } = measure(type, rival, strength, 400);
    if (!ok) out.push(`${strength} ${rival + 1}人目 ${type[0]} ${rate} ${rule || ''}`);
  }
  assert.deepEqual(out, []);
});
