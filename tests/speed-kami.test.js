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
  assert.deepEqual(Object.keys(SPEED).filter(key => !(key in OLD)).sort(), ['KAMI_THINK', 'UPPER', 'ZETTAI_NEXT', 'speedBook', 'speedFormulas', 'speedShowText', 'speedThinkMs']);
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
const POOL_SIZE = [1019, 5901, 378, 378, 125, 445, 9324, 9400];
// 種類ごとの式の形
const LOOKS = { product: /^\d+×\d+$/, bundle: /^(\d+)×\d+[＋−]\1×\d+$/, sq1: /^\d+²−1$/, sqdiff: /^\d+²−\d+²$/, repeat: /^\d{3,4}$/, repeat6: /^\d{6}$/ };

test('式: 出る式の全部が、設計の決まりを守る（値・素数の並び・途中の分け方・かけらの数・長さ・書の例を出さない）', () => {
  for (const rival of RIVALS) {
    const list = SPEED.speedFormulas(rival), keys = CORE.pfKeysFor(SPEED.RIVALS[rival].dMax), shown = SPEED.speedBook(rival).flatMap(b => b.examples.map(x => x.n));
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
        assert.ok(product(row) === f.n && row.every(x => Number.isInteger(x) && x > 1) && row.length > coarse && row.length <= primes.length, `${text} ${row}`);
        coarse = row.length;
      }
      assert.ok(f.show.every(x => (x.t === 'num' ? Number.isInteger(x.v) : x.t === 'sq' ? !('v' in x) : x.t === 'op' && ['×', '＋', '−'].includes(x.v))), text);
    }
  }
});

test('式: 決まった素数を押すだけで得をしないよう、1つの素数で割れる式は半分くらいまで。5・6人目は、割れる素数のちがう形が混ざる', () => {
  for (const rival of RIVALS) {
    const list = SPEED.speedFormulas(rival);
    for (const p of CORE.pfKeysFor(SPEED.RIVALS[rival].dMax)) {
      const rate = list.filter(f => f.n % p === 0).reduce((sum, f) => sum + f.chance, 0);
      assert.ok(rate <= (p === 2 || p === 5 ? 0.25 : 0.52), `${rival + 1}人目 ${p} で割れる ${rate}`);
    }
  }
  const shapes = rival => [...new Set(SPEED.speedFormulas(rival).map(f => shapeOf(f.n)))].sort();
  assert.deepEqual(shapes(4), ['AAA', 'AABB', 'ABAB', 'ABBA']);
  assert.deepEqual(shapes(5), ['AAA', 'AABB', 'ABAB', 'ABABAB', 'ABBA', 'ABCABC']);
});

test('書: 相手に出る種類の行だけがあり、例の値も、文の中の計算も合っている', () => {
  let checked = 0;
  for (const rival of RIVALS) {
    const book = SPEED.speedBook(rival);
    assert.deepEqual(book.map(b => b.kind).sort(), KINDS_OF[rival]);
    for (const { kind, title, lines, examples } of book) {
      assert.ok(title && lines.length >= 2 && lines.length <= 3 && examples.length, kind);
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
  clear: ['type', 'who', 'n', 'show', 'kind', 'parts', 'factors'], gift: ['type', 'to', 'taken'], overtime: ['type'], pause: ['type'], resume: ['type'], pauseCost: ['type', 'to', 'n'], done: ['type']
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

test('出題: 神と絶対神は、同じ種なら同じ式の列。直前と同じ式は出ず、種を変えれば別の列になる', () => {
  const texts = d => SPEED.speedResult(d.s).list.map(f => SPEED.speedShowText(f.show));
  const firsts = new Set();
  for (const rival of RIVALS) for (let seed = 1; seed <= 10; seed++) {
    const [a, b] = NEW.map(strength => texts(new Duel(strength, rival, seed).play(someone(1200)))), n = Math.min(a.length, b.length);
    assert.deepEqual(a.slice(0, n), b.slice(0, n));
    for (const list of [a, b]) assert.equal(new Set(list).size, list.length, `同じ対戦で同じ式 ${list}`);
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
  assert.ok(many.every((text, i) => text !== many[i - 1]));
});

/* ---------- 相手の手 ---------- */
test('相手: 考え終わる時刻は式ごとに1つで、その前には打たない（絶対神は人が先に取っても最後まで・神は1こ目が取られるまで）。おてつきはしない', () => {
  const early = { kami: 0, zettai: 0 };
  everyDuel(8, (strength, rival, seed) => {
    const alone = new Duel(strength, rival, seed).begin(), { readyAt } = alone.s.kami, think = SPEED.speedThinkMs(rival, alone.s.kami.kind), spread = SPEED.RIVALS[rival].jitter / 2;
    assert.ok(Math.abs(readyAt - alone.t - think) <= think * spread + 1, `${readyAt - alone.t} ${think}`);
    if (strength === 'zettai') assert.ok(Math.abs(alone.plan.at - readyAt) <= 1);
    assert.ok(alone.plan.at >= readyAt - 1);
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

test('相手: 人が考え終わる前に1こ取ると、神はすぐ鬼とまったく同じ手になり、絶対神は考え終わる時刻まで待つ', () => {
  everyDuel(8, (strength, rival, seed) => {
    const d = new Duel(strength, rival, seed).begin(), { readyAt } = d.s.kami;
    d.mine(100);
    const { kami, ...oni } = { ...viaJson(d.s), strength: 'oni' };
    if (strength === 'kami') assert.deepEqual(SPEED.speedCpuPlan(d.s), SPEED.speedCpuPlan(oni));
    else assert.ok(Math.abs(d.plan.at - readyAt) <= 1, `${d.plan.at} ${readyAt}`);
  });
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
    const think = SPEED.speedThinkMs(3, d.s.kami.kind);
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

test('難しさ: 線のある型は、2つの強さの どの相手でも線の中。押す順をさがす型は時間がかかるので、ここでは1・2人目だけ（全部は speed-kami-rates.mjs）', async () => {
  const { TYPES, measure } = await import('./speed-kami-rates.mjs'), out = [];
  assert.equal(TYPES.filter(([, , line]) => line).length, 17);
  for (const type of TYPES) if (type[2]) for (const strength of NEW) for (const rival of type[1].measure ? [0, 1] : RIVALS) {
    const { rate, ok, rule } = measure(type, rival, strength, 400);
    if (!ok) out.push(`${strength} ${rival + 1}人目 ${type[0]} ${rate} ${rule || ''}`);
  }
  assert.deepEqual(out, []);
});
