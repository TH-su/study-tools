'use strict';
// 素数スピードの中身の試験。回し方: node --test tests/speed.test.js
// 前半は小さな偽物の core で決まりを確かめ、後半は実物の adventure-core.js で通す。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../adventure-speed.js');

const STRENGTHS = ['easy', 'normal', 'hard'];
const ALL_RIVALS = S.RIVALS.map((_, i) => i);

/* ---------- 偽物の core ---------- */
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29];
const KEY_COUNT = [0, 3, 4, 5, 6, 6, 8, 8, 9, 10];
const smallestFactor = n => { for (let p = 2; p * p <= n; p++) if (n % p === 0) return p; return n; };
const isPrime = n => n > 1 && smallestFactor(n) === n;
const pfKeysFor = d => PRIMES.slice(0, KEY_COUNT[d]);
const FAKE = {
  makeRng, isPrime, smallestFactor, pfKeysFor, ownNumbers: true,
  genQuestion(land, d, rng) {
    assert.equal(land, 'pf');
    if (d >= 3 && rng() < 0.15) return { n: 97 };   // どのキーでも割れない素数の生き物
    const keys = pfKeysFor(d);
    let n = 1;
    for (let i = 0; i < 3; i++) n *= keys[Math.floor(rng() * keys.length)];
    return { n };
  },
};
// 出る数を決め打ちにした core
const fixed = (...list) => { let i = 0; return { ...FAKE, genQuestion: () => ({ n: list[Math.min(i++, list.length - 1)] }) }; };

function deepFreeze(o) {
  if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
  return o;
}

/* ---------- 画面の代わり ---------- */
// 渡す状態は毎回 JSON を通して凍らせる＝往復できること・入力を書き換えないことを全部の対戦で確かめる
class Table {
  constructor(opts, deps) {
    this.deps = deps;
    this.t = 1000;
    this.log = [];
    this.state = deepFreeze(S.speedInit(opts, deps));
    this.plan = null;
    this.replans = 0;
  }
  send(ev) {
    const before = this.state;
    const r = S.speedStep(before, { t: this.t, ...ev }, this.deps);
    const copy = JSON.parse(JSON.stringify(r.state));
    assert.deepEqual(copy, r.state, '状態が JSON で往復できない');
    this.state = deepFreeze(copy);
    this.log.push(...r.fx);
    if (r.cpu === 'replan') {
      this.replans++;
      const plan = S.speedCpuPlan(this.state, this.deps);
      this.plan = plan && { ...plan, at: this.t + plan.delay };
      if (plan) assert.ok(plan.delay >= S.MIN_REACTION_MS, `反応が早すぎる ${plan.delay}`);
    } else assert.equal(r.cpu, null);
    return r;
  }
  at(t, ev) { this.t = t; return this.send(ev); }
  wait(ms, ev = { type: 'tick' }) { this.t += ms; return this.send(ev); }
  begin() { this.send({ type: 'start' }); this.wait(S.COUNT_MS); return this; }
  tap(p, who = 'me', step = this.state.step) { return this.send({ type: 'tap', who, p, step }); }
  // 二度押しよけ（20節）に掛からない間をあけて、同じ素数を続けて取る
  takeMany(count, p, who = 'me') {
    let r;
    for (let i = 0; i < count; i++) r = this.wait(200, { type: 'tap', who, p, step: this.state.step });
    return r;
  }
  declare(who = 'me', step = this.state.step) { return this.send({ type: 'declare', who, step }); }
  view() { return S.speedView(this.state, this.t); }
  result() { return S.speedResult(this.state); }
}

const isRight = (ev, rem) => (ev.type === 'declare' ? isPrime(rem) : rem % ev.p === 0);

function reactionOf({ ms, spread = 0.3 }, rem, rng) {
  return (typeof ms === 'function' ? ms(rem) : ms) * (1 - spread + 2 * spread * rng());
}

// 出来事から出来事へ飛びながら1戦を最後まで回す。human は {ms, miss, spread}（ms は数か、残りの数から決める関数。null は何もしない人）
function playOut(opts, human, deps) {
  const tb = new Table(opts, deps);
  const rng = makeRng(opts.seed * 7919 + 13);
  let hand = null, handKey = '', last = tb.state.points;
  tb.send({ type: 'start' });
  const from = tb.t;
  while (tb.state.phase !== 'done') {
    const s = tb.state;
    if (human && s.phase === 'play') {
      const key = `${s.step}/${s.freeAt.me}`;
      if (key !== handKey) {
        handKey = key;
        const wrong = s.keys.filter(p => s.rem % p !== 0);
        const slip = wrong.length > 0 && rng() < human.miss;
        const p = slip ? wrong[Math.floor(rng() * wrong.length)] : smallestFactor(s.rem);
        const move = !slip && isPrime(s.rem) ? { type: 'declare' } : { type: 'tap', p };
        hand = { ...move, who: 'me', step: s.step, at: Math.max(tb.t, s.freeAt.me) + reactionOf(human, s.rem, rng) };
      }
    }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ type: 'tick', at }));
    if (tb.plan) due.push({ ...tb.plan.action, who: 'cpu', step: tb.plan.step, at: tb.plan.at, cpu: true });
    if (hand) due.push(hand);
    const next = due.reduce((a, b) => (b.at < a.at ? b : a));
    if (next.cpu) tb.plan = null;
    if (next === hand) hand = null;
    const { at, cpu, ...ev } = next;
    const { fx } = tb.at(at, ev);
    const now = tb.state.points;
    // 20節: 点が減るのは、おてつきで1こ渡した側だけ（21節: ひとりの時は、渡さずに1こ減る）
    const gift = fx.find(f => f.type === 'gift' && f.taken);
    assert.ok(now.me >= last.me - (gift && gift.to !== 'you' ? 1 : 0) && now.cpu >= last.cpu - (gift && gift.to === 'you' ? 1 : 0) && now.me >= 0 && now.cpu >= 0, '点が減った');
    assert.ok(now.me + now.cpu - last.me - last.cpu <= 1, '1回の手で2こ取れた');
    last = now;
    assert.ok(tb.t - from < 180000, `終わらない: ${JSON.stringify(tb.state)}`);
  }
  tb.took = tb.t - from;
  return tb;
}

function checkFinished(tb) {
  const { me, cpu } = tb.state.points;
  const takes = tb.log.filter(f => f.type === 'take');
  // 20節: 点＝取った数＋相手のおてつきでもらった数−自分のおてつきで渡した数
  const gifts = to => tb.log.filter(f => f.type === 'gift' && f.to === to).length;
  const lost = to => tb.log.filter(f => f.type === 'gift' && f.to === to && f.taken).length;
  const taken = who => takes.filter(f => f.who === who).length;
  assert.deepEqual([taken('me') + gifts('you') - lost('cpu') - lost('none'), taken('cpu') + gifts('cpu') - lost('you')], [me, cpu], '点の合計と配ったかけらの数が違う');
  // 数ごとに、出た数＝取った素数の積×残り。最後まで取り切れない数は無い
  let rem = null;
  for (const f of tb.log) {
    if (f.type === 'number') { assert.ok(rem === null || rem === 1, '取り切る前に次の数'); rem = f.n; }
    if (f.type === 'take') {
      assert.ok(isPrime(f.p) && rem % f.p === 0);
      assert.ok(f.by === 'declare' || tb.state.keys.includes(f.p));
      rem /= f.p;
      assert.equal(f.rem, rem);
    }
  }
  const r = tb.result();
  assert.equal(r.done, true);
  if (tb.state.mode === 'vs') {
    assert.notEqual(me, cpu, '引き分けのまま終わった');
    assert.ok(r.timeUp || Math.max(me, cpu) === S.GOAL);
    assert.ok(Math.max(me, cpu) <= S.GOAL);
  }
  for (const ev of [{ type: 'tick' }, { type: 'tap', who: 'me', p: 2, step: tb.state.step }, { type: 'declare', who: 'cpu', step: tb.state.step }, { type: 'pause' }, { type: 'resume' }, { type: 'start' }]) {
    const out = S.speedStep(tb.state, { t: tb.t + 5000, ...ev }, tb.deps);
    assert.deepEqual(out, { state: tb.state, fx: [], cpu: null }, `終わった後に ${ev.type} で変わった`);
  }
}

const HUMANS = [null, { ms: 700, miss: 0.02 }, { ms: 1500, miss: 0.05 }, { ms: 3500, miss: 0.25 }];
function checkAllMatchesEnd(deps) {
  let games = 0, idle = 0, idleWins = 0;
  for (const rival of ALL_RIVALS) for (const strength of STRENGTHS) for (let i = 0; i < 200; i++) {
    const human = HUMANS[i % HUMANS.length];
    const tb = playOut({ mode: 'vs', rival, strength, seed: 1000 * rival + i }, human, deps);
    checkFinished(tb);
    if (!human) {
      // 20節: コンピュータのおてつきでも1こ渡るので、何もしない人もごくまれに勝つ。CPU が毎回かけらを取り続けた事と、まれである事を見る
      const takes = tb.log.filter(f => f.type === 'take');
      assert.ok(takes.length > 0 && takes.every(f => f.who === 'cpu'), 'CPU がかけらを取っていない');
      idle++;
      if (tb.result().won) idleWins++;
    }
    games++;
  }
  assert.ok(idleWins / idle <= 0.01, `何もしない人が勝ちすぎる ${idleWins}/${idle}`);
  return games;
}
// 素数ごとに速さが違う人。残りが 2・3・5・7 だけの時は、見てすぐ分かるのでその素数の速さで押す
const solveMs = rem => {
  const p = smallestFactor(rem);
  if (rem === p && p > 7) return 4200;
  return { 2: 800, 3: 1300, 5: 800, 7: 2800, 11: 3300 }[p] || 4200;
};
const SKILLED = { ms: solveMs, miss: 0.05, spread: 0.25 };
const BEGINNER = { ms: rem => 2 * solveMs(rem), miss: 0.10, spread: 0.25 };

function humanWinRates(human, strength, deps, games = 1000) {
  return ALL_RIVALS.map(rival => {
    let won = 0;
    for (let i = 0; i < games; i++) {
      if (playOut({ mode: 'vs', rival, strength, seed: 50000 + i }, human, deps).result().won) won++;
    }
    return won / games;
  });
}
function checkStrengthOrder(t, deps) {
  const table = {};
  for (const [name, human] of [['上手な人', SKILLED], ['はじめての子', BEGINNER]]) {
    table[name] = Object.fromEntries(STRENGTHS.map(k => [k, humanWinRates(human, k, deps)]));
    for (const k of STRENGTHS) {
      const rates = table[name][k];
      t.diagnostic(`${name}の勝率 ${k}: ${rates.map(r => `${(r * 100).toFixed(1)}%`).join(' ')}`);
      for (let i = 1; i < 8; i++) assert.ok(rates[i] <= rates[i - 1] + 0.05, `${name} ${k}: ${i + 1}人目が前の人より弱い`);
    }
    const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
    assert.ok(mean(table[name].easy) > mean(table[name].normal) + 0.05, `${name}: easy で勝ちやすくならない`);
    assert.ok(mean(table[name].hard) < mean(table[name].normal) - 0.05, `${name}: hard で勝ちにくくならない`);
  }
  const { easy, normal, hard } = table['上手な人'];
  assert.ok(easy[7] > normal[7] && normal[7] > hard[7], '8人目の強さが設定で動かない');
  return table;
}
// 20節の合格の線3（勝率の幅は、本当に出る数＝実物の core で決めた物）
function checkWinRateBands(table) {
  const skilled = table['上手な人'], beginner = table['はじめての子'];
  const within = (rate, lo, hi, what) => assert.ok(rate >= lo && rate <= hi, `${what} ${rate}`);
  for (let i = 0; i < 5; i++) within(skilled.normal[i], 0.95, 1, `上手な人 対 ${i + 1}人目`);
  within(skilled.normal[5], 0.85, 0.99, '上手な人 対 6人目');
  within(skilled.normal[6], 0.60, 0.90, '上手な人 対 7人目');
  within(skilled.normal[7], 0.15, 0.40, '上手な人 対 8人目');
  within(beginner.easy[0], 0.90, 1, 'はじめての子 対 1人目 やさしめ');
  within(beginner.normal[0], 0.60, 1, 'はじめての子 対 1人目 ふつう');
  within(beginner.normal[2], 0.25, 0.75, 'はじめての子 対 3人目 ふつう');   // 前からある線
  within(beginner.easy[3], 0.50, 1, 'はじめての子 対 4人目 やさしめ');
}

/* ---------- 20節の合格の線1・2: 数を見ない連打役 ---------- */
// key(i, n, rng) は次に押すキーの番号（n−1 は「素数だ！」）。i は、その数が出てから当たらなかった手の数
const MASHERS = {
  '左から120ms': { gap: 120, key: (i, n) => i % n },
  '左から150ms': { gap: 150, key: (i, n) => i % n },
  '左から200ms': { gap: 200, key: (i, n) => i % n },
  '左から300ms': { gap: 300, key: (i, n) => i % n },
  'でたらめ200ms': { gap: 200, key: (i, n, rng) => Math.floor(rng() * n) },
  '素数だ！だけ200ms': { gap: 200, key: (i, n) => n - 1 },
};
function mash(opts, { gap, key }, deps) {
  let s = S.speedInit(opts, deps), t = 0, cpu = null, handAt = 0, no = 0, i = 0;
  const rng = makeRng(opts.seed * 7919 + 13);
  const send = ev => {
    const r = S.speedStep(s, { t, ...ev }, deps);
    s = r.state;
    if (r.cpu === 'replan') { const plan = S.speedCpuPlan(s, deps); cpu = plan && { ...plan, at: t + plan.delay }; }
    return r.fx;
  };
  send({ type: 'start' });
  while (s.phase !== 'done') {
    if (s.questionNo !== no) { no = s.questionNo; i = 0; handAt = t + gap; }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ at, run: () => send({ type: 'tick' }) }));
    if (cpu) due.push({ at: cpu.at, run: () => { const { action, step } = cpu; cpu = null; send({ ...action, who: 'cpu', step }); } });
    if (s.phase === 'play') due.push({ at: Math.max(t, handAt), run: () => {
      const k = key(i, s.keys.length + 1, rng), frozen = t < s.freeAt.me;
      const fx = send({ ...(k < s.keys.length ? { type: 'tap', p: s.keys[k] } : { type: 'declare' }), who: 'me', step: s.step });
      handAt = t + gap;
      if (!frozen && !fx.some(f => f.type === 'take')) i++;   // 当たったら同じキーを続ける
    } });
    const next = due.reduce((a, b) => (b.at < a.at ? b : a));
    t = Math.max(t, next.at);
    next.run();
  }
  return S.speedResult(s);
}
const MASH_GAMES = 300;
let mashTable = null;
function mashRates(t, deps) {
  if (mashTable) return mashTable;
  mashTable = {};
  for (const [name, masher] of Object.entries(MASHERS)) for (const strength of STRENGTHS) {
    const rates = ALL_RIVALS.map(rival => {
      let won = 0;
      for (let i = 0; i < MASH_GAMES; i++) if (mash({ mode: 'vs', rival, strength, seed: 50000 + i }, masher, deps).won) won++;
      return won / MASH_GAMES;
    });
    (mashTable[name] = mashTable[name] || {})[strength] = rates;
    t.diagnostic(`${name} ${strength}: ${rates.map(r => `${(r * 100).toFixed(1)}%`).join(' ')}`);
  }
  return mashTable;
}
const percent = r => `${(r * 100).toFixed(1)}%`;

/* ---------- 決まり ---------- */
const VS = { mode: 'vs', rival: 0, strength: 'normal', seed: 1 };

test('ライバルの表は1人目から8人目へ順に強くなる', () => {
  assert.equal(S.RIVALS.length, 8);
  assert.equal(S.RIVALS[0].base, 4200);
  assert.equal(S.RIVALS[7].base, 1290);
  assert.deepEqual([S.RIVALS[0].miss, S.RIVALS[7].miss], [0.12, 0.02]);
  assert.deepEqual([S.RIVALS[0].dMin, S.RIVALS[0].dMax, S.RIVALS[7].dMin, S.RIVALS[7].dMax], [1, 2, 7, 9]);
  for (let i = 1; i < 8; i++) {
    const a = S.RIVALS[i - 1], b = S.RIVALS[i];
    assert.ok(b.base < a.base && b.miss < a.miss && b.jitter <= a.jitter && b.dMin >= a.dMin && b.dMax > a.dMax);
  }
});

test('秒読みは 3・2・1 を1回ずつ出し、3秒で最初の数が出る。start の前と2回目の start は何も変えない', () => {
  const tb = new Table(VS, fixed(12));
  assert.equal(tb.view().countdown, 3);
  assert.equal(tb.view().timeLeft, 90000);
  assert.deepEqual(S.speedStep(tb.state, { type: 'tick', t: 99999 }, tb.deps), { state: tb.state, fx: [], cpu: null });
  tb.send({ type: 'start' });
  for (let i = 0; i < 29; i++) {
    tb.wait(100);
    assert.equal(tb.view().hidden, true);
    assert.equal(tb.view().n, null);
  }
  assert.equal(tb.view().countdown, 1);
  assert.deepEqual(tb.log.map(f => f.n), [3, 2, 1]);
  tb.send({ type: 'start' });
  const r = tb.wait(100);
  assert.deepEqual(r.fx, [{ type: 'number', n: 12, step: 1 }]);
  assert.equal(r.cpu, 'replan');
  assert.deepEqual({ ...tb.view(), keys: 0 }, {   // 21節: 使われていない misses を外し、pauseCosts を足した
    mode: 'vs', rival: 0, phase: 'play', hidden: false, n: 12, rem: 12, step: 1, keys: 0,
    me: 0, cpu: 0, freeze: { me: 0, cpu: 0 }, timeLeft: 90000, overtime: false, countdown: 0, pauseCosts: false,
  });
});

test('割れる素数を押すと1こ。残りが素数なら、そのキーでも「素数だ！」でも取れて、0.8秒後に次の数', () => {
  for (const last of ['tap', 'declare']) {
    const tb = new Table(VS, fixed(12, 35)).begin();
    assert.equal(tb.tap(2).cpu, 'replan');
    assert.deepEqual([tb.state.rem, tb.state.step, tb.state.points.me], [6, 2, 1]);
    tb.tap(2, 'cpu');
    assert.deepEqual([tb.state.rem, tb.state.points.cpu], [3, 1]);
    const r = last === 'tap' ? tb.tap(3) : tb.declare();
    assert.deepEqual(r.fx, [
      { type: 'take', who: 'me', by: last, p: 3, rem: 1, point: 2, step: 4 },
      { type: 'clear', who: 'me', n: 12 },
    ]);
    assert.equal(tb.state.phase, 'gap');
    assert.equal(tb.plan, null, '次の数までの間は CPU の予約が無い');
    tb.wait(799);
    assert.equal(tb.state.phase, 'gap');
    assert.deepEqual(tb.wait(1).fx, [{ type: 'number', n: 35, step: 5 }]);
    assert.ok(tb.plan);
  }
});

test('同じ時刻の両者の手は先に届いた方だけが取り、後の手は罰なしで捨てる', () => {
  const tb = new Table(VS, fixed(30)).begin();
  tb.wait(1000);
  const step = tb.state.step;
  tb.tap(2, 'cpu', step);
  const r = tb.tap(2, 'me', step);
  assert.deepEqual(r.fx, []);
  assert.deepEqual(tb.state.points, { me: 0, cpu: 1 });
  assert.equal(tb.view().freeze.me, 0);
});

test('古い番号の手は、割れない素数でも罰にならない', () => {
  const tb = new Table(VS, fixed(12, 35)).begin();
  const old = tb.state.step;
  tb.tap(2);
  tb.wait(1000);
  for (const send of [() => tb.tap(7, 'me', old), () => tb.declare('me', old), () => tb.tap(2, 'me', old)]) {
    assert.deepEqual(send().fx, []);
    assert.equal(tb.view().freeze.me, 0);
    assert.equal(tb.state.rem, 6);
  }
});

test('数が変わってから 250ms の間（20節）: 前の数なら正しかった手だけを見のがし、どちらの数にも合わない手は おてつき', () => {
  const late = () => { const tb = new Table(VS, fixed(12)).begin(); tb.wait(1000); tb.tap(2); tb.tap(2, 'cpu'); return tb; };   // 12 → 6 → 3
  let tb = late();
  tb.wait(249);
  assert.deepEqual(tb.tap(2).fx, [], '6 なら正しかった 2');
  assert.deepEqual([tb.view().freeze.me, tb.state.points], [0, { me: 1, cpu: 1 }]);
  tb.tap(3);
  assert.equal(tb.state.points.me, 2, '今の数に正しい手は点');
  tb = late();
  assert.equal(tb.tap(7).fx[0].type, 'miss');
  tb = late();
  tb.wait(250);
  assert.equal(tb.tap(2).fx[0].type, 'miss', '250ms をすぎたら おてつき');
  // 「素数だ！」も同じ。相手が先に割り切った後の、新しい数は前の数と入れちがいにならない
  tb = new Table(VS, fixed(12)).begin();
  assert.equal(tb.declare().fx[0].type, 'miss', '初めの数には前の数が無い');
  // 相手の番でも同じ決まり
  tb = new Table(VS, fixed(12)).begin();
  tb.tap(2); tb.tap(2); tb.wait(200); tb.tap(2);
  assert.equal(tb.state.rem, 3);
  assert.deepEqual(tb.tap(2, 'cpu').fx, []);
  tb = new Table(VS, fixed(6, 35)).begin();
  tb.tap(2, 'cpu'); tb.declare('cpu'); tb.wait(800);
  assert.equal(tb.state.n, 35);
  assert.equal(tb.tap(3).fx[0].type, 'miss');
});

test('自分で取った直後（20節）: 見のがさない。ただし 80ms 以内の同じキーだけは、点にも罰にもしない', () => {
  assert.equal(S.DOUBLE_TAP_MS, 80);
  for (const who of ['me', 'cpu']) for (const [n, wait, p, want] of [
    [6, 80, 2, []], [6, 81, 2, ['miss', 'gift']], [6, 200, 2, ['miss', 'gift']],   // 6 → 3。2 はもう割れない
    [12, 80, 2, []], [12, 81, 2, ['take']],                                        // 12 → 6。まだ 2 で割れる
    [6, 0, 3, ['take', 'clear']], [6, 0, 5, ['miss', 'gift']],                       // ちがうキーはすぐ効く
  ]) {
    const tb = new Table(VS, fixed(n)).begin();
    tb.tap(2, who);
    const before = tb.state.points;
    assert.deepEqual(tb.wait(wait, { type: 'tap', who, p, step: tb.state.step }).fx.map(f => f.type), want, `${who} ${n} ${wait}ms ${p}`);
    if (!want.length) assert.deepEqual([tb.state.points, tb.view().freeze[who]], [before, 0]);
  }
  // 21節: 止めて戻ると新しい数なので、前に取ったキーもふつうに効く
  const tb = new Table(VS, fixed(6, 10)).begin();
  tb.tap(2); tb.wait(60, { type: 'pause' }); tb.wait(9000, { type: 'resume' }); tb.wait(S.RESUME_COUNT_MS);
  assert.deepEqual(tb.tap(2).fx.map(f => f.type), ['take']);
});

test('おてつきは 1.0秒だけ手が効かず、自分の1こが相手にわたる（20節）。早すぎる「素数だ！」も同じ', () => {
  for (const wrong of [tb => tb.tap(7), tb => tb.declare()]) {
    const tb = new Table(VS, fixed(60)).begin();
    tb.tap(2);
    tb.wait(300);
    const r = wrong(tb);
    assert.equal(r.fx[0].type, 'miss');
    assert.equal(r.cpu, null, '人のおてつきで CPU の予約は変えない');
    assert.equal(tb.view().freeze.me, 1000);
    assert.deepEqual(r.fx[1], { type: 'gift', to: 'cpu', taken: true });
    tb.wait(999, { type: 'tap', who: 'me', p: 2, step: tb.state.step });
    assert.deepEqual(tb.state.points, { me: 0, cpu: 1 });
    tb.tap(3, 'cpu');
    assert.equal(tb.state.points.cpu, 2, '相手は動ける');
    tb.wait(1, { type: 'tap', who: 'me', p: 2, step: tb.state.step });
    assert.equal(tb.state.points.me, 1);
  }
});

test('おてつきの罰（20節）: 1回ごとに相手へ1こ渡る。コンピュータも同じ・渡して10こなら決着', () => {
  assert.equal(S.MISS_GIFT_EVERY, 1);
  for (const [who, other, to] of [['me', 'cpu', 'cpu'], ['cpu', 'me', 'you']]) {
    const tb = new Table(VS, fixed(12)).begin();
    for (let i = 1; i <= 10; i++) {
      tb.wait(1000);
      const fx = tb.tap(7, who).fx;
      assert.deepEqual(fx.map(f => f.type), ['miss', 'gift', ...(i === 10 ? ['done'] : [])]);
      assert.deepEqual(fx[1], { type: 'gift', to, taken: false }, '0この時は、0のまま相手だけ増える');
      assert.deepEqual([tb.state.points[other], tb.state.points[who]], [i, 0]);
    }
    assert.deepEqual([tb.result().done, tb.result().won, tb.result().timeUp], [true, who === 'cpu', false]);
    assert.equal(tb.plan, null, '決着の後に CPU の予約が残らない');
  }
  // 持っている時は自分の1こが動く（合計は変わらない）。延長の間は動かない
  for (const [who, to, want] of [['me', 'cpu', { me: 2, cpu: 2 }], ['cpu', 'you', { me: 4, cpu: 0 }]]) {
    const tb = new Table(VS, fixed(1024)).begin();
    tb.takeMany(3, 2); tb.takeMany(1, 2, 'cpu'); tb.wait(1000);
    assert.deepEqual(tb.tap(7, who).fx[1], { type: 'gift', to, taken: true });
    assert.deepEqual(tb.state.points, want);
  }
  const late = new Table(VS, fixed(1024)).begin();
  late.tap(2); late.tap(2, 'cpu'); late.wait(90000);
  assert.deepEqual([late.tap(7).fx.map(f => f.type), late.state.points], [['miss'], { me: 1, cpu: 1 }]);
  // 休みの間の手は数えない
  const tb = new Table(VS, fixed(12)).begin();
  for (let i = 0; i < 5; i++) tb.tap(7);
  assert.equal(tb.log.filter(f => f.type === 'miss').length, 1);
});

test('21節: ひとりの おてつきは、取った数が1こ減り（0より下がらない）、1秒休む', () => {
  const tb = new Table({ mode: 'solo', level: 1, seed: 1 }, fixed(1024)).begin();
  tb.takeMany(2, 2);
  for (const [taken, left] of [[true, 1], [true, 0], [false, 0]]) {
    tb.wait(1000);
    assert.deepEqual(tb.tap(7).fx, [{ type: 'miss', who: 'me', by: 'tap', p: 7, rem: 256 }, { type: 'gift', to: 'none', taken }]);
    assert.deepEqual([tb.state.points, tb.view().freeze.me, tb.state.phase], [{ me: left, cpu: 0 }, 1000, 'play']);
  }
  assert.deepEqual(tb.tap(2).fx, [], '休みの間は取れない');
  tb.wait(1000);
  tb.tap(2);
  assert.equal(tb.view().me, 1);
});

test('手かげん（20節）: コンピュータが3こリードで1.15倍・5こで1.3倍おそい。つよめでは手かげんしない', () => {
  for (const strength of STRENGTHS) {
    const delays = [];
    for (let lead = 0; lead <= 6; lead++) {
      const tb = new Table({ ...VS, strength }, fixed(12)).begin();
      const s = { ...tb.state, points: { me: 2, cpu: 2 + lead } };
      delays.push(S.speedCpuPlan(s, tb.deps).delay / S.speedCpuPlan(tb.state, tb.deps).delay);
    }
    const want = strength === 'hard' ? [1, 1, 1, 1, 1, 1, 1] : [1, 1, 1, 1.15, 1.15, 1.3, 1.3];
    delays.forEach((d, i) => assert.ok(Math.abs(d - want[i]) < 0.001, `${strength} ${i}こリード ${d}`));
  }
});

test('強さの勧め・結果の助言・体の印（20節）', () => {
  assert.deepEqual([undefined, null, { wins: 0, losses: 3 }, { wins: 1 }, { wins: 1, beat: 'easy' }, { wins: 1, beat: 'normal' }, { wins: 1, beat: 'hard' }].map(S.suggestStrength),
    ['easy', 'easy', 'easy', 'normal', 'normal', 'hard', 'hard']);
  assert.deepEqual(S.RIVALS.map(r => r.hints), [true, true, false, false, false, false, false, false]);
  for (const [me, cpu, advice] of [[10, 4, 'harder'], [10, 5, null], [7, 10, null], [6, 10, 'easier']]) {
    const tb = new Table(VS, fixed(2 ** 20)).begin();
    assert.equal(tb.result().advice, null);
    const last = me === 10 ? 'me' : 'cpu';
    tb.takeMany(Math.min(me, cpu), 2, last === 'me' ? 'cpu' : 'me');
    tb.takeMany(10, 2, last);
    assert.deepEqual([tb.result().margin, tb.result().advice], [me - cpu, advice]);
  }
});

test('キーに無い数を送られても点にも罰にもならない', () => {
  const tb = new Table(VS, fixed(12)).begin();
  tb.wait(1000);
  for (const p of [1, 0, 4, 12, NaN, undefined]) {
    assert.deepEqual(tb.tap(p).fx, []);
    assert.equal(tb.state.rem, 12);
  }
  assert.equal(tb.tap(1, 'cpu').cpu, 'replan', 'CPU の手が効かなくても止まらない');
});

test('秒読み・次の数までの間・止めている間の手は、状態を何も変えない', () => {
  const tb = new Table(VS, fixed(6, 35));
  const same = () => {
    for (const who of ['me', 'cpu']) for (const type of ['tap', 'declare']) {
      const r = S.speedStep(tb.state, { type, who, p: 2, step: tb.state.step, t: tb.t + 60000 }, tb.deps);
      assert.deepEqual(r, { state: tb.state, fx: [], cpu: null }, tb.state.phase);
    }
  };
  same();
  tb.send({ type: 'start' });
  same();
  tb.wait(3000);
  tb.tap(2);
  tb.tap(3);
  assert.equal(tb.state.phase, 'gap');
  same();
  tb.send({ type: 'pause' });
  same();
});

test('CPU のおてつきの後は replan が返り、止まる時間を足した次の手が来る', () => {
  const tb = new Table(VS, fixed(12)).begin();
  tb.wait(1000);
  const before = tb.state.cpuTurn;
  const r = tb.tap(7, 'cpu');
  assert.equal(r.fx[0].type, 'miss');
  assert.equal(r.cpu, 'replan');
  assert.notEqual(tb.state.cpuTurn, before, '同じ乱数で同じまちがいを繰り返さない');
  assert.ok(tb.plan.delay >= S.FREEZE_MS + S.MIN_REACTION_MS);
  assert.equal(tb.view().freeze.cpu, 1000);
  // その間に人が割っても、おてつきの残りは消えない
  tb.wait(400);
  tb.tap(2);
  assert.ok(tb.plan.delay >= 600 + S.MIN_REACTION_MS);
  // どの種でも、おてつきのあと必ず CPU がかけらを取る
  let recovered = 0;
  for (let seed = 0; seed < 60; seed++) {
    const log = playOut({ ...VS, seed }, null, FAKE).log;
    const i = log.findIndex(f => f.type === 'miss');
    if (i < 0) continue;
    assert.ok(log.slice(i).some(f => f.type === 'take' && f.who === 'cpu'));
    recovered++;
  }
  assert.ok(recovered > 20);
});

test('CPU の手は、おてつきの率のぶんだけまちがい、残りは正しい', () => {
  for (const n of [12, 30, 97]) {
    let wrong = 0;
    const N = 4000;
    for (let seed = 0; seed < N; seed++) {
      const tb = new Table({ ...VS, seed }, fixed(n));
      tb.begin();
      if (!isRight(tb.plan.action, n)) wrong++;
      assert.equal(tb.plan.step, tb.state.step);
    }
    assert.ok(Math.abs(wrong / N - S.RIVALS[0].miss) < 0.02, `n=${n} まちがい ${wrong / N}`);
  }
});

test('CPU の反応は 基準×素数の倍率×強さ×ばらつき で、350ms を下回らない', () => {
  const weights = { 4: 0.7, 9: 1, 25: 0.7, 49: 1.8, 121: 2.2, 169: 2.6, 2: 0.7, 3: 1, 5: 0.7, 7: 1.8, 11: 2.6, 13: 2.6, 97: 2.6 };
  const force = { easy: 1.3, normal: 1, hard: 0.8 };
  for (const rival of ALL_RIVALS) for (const strength of STRENGTHS) for (const [n, w] of Object.entries(weights)) {
    const { base, jitter } = S.RIVALS[rival];
    for (let seed = 0; seed < 30; seed++) {
      const tb = new Table({ mode: 'vs', rival, strength, seed }, fixed(Number(n)));
      tb.begin();
      const mid = base * w * force[strength];
      assert.ok(tb.plan.delay >= Math.max(350, Math.floor(mid * (1 - jitter))) && tb.plan.delay <= Math.ceil(mid * (1 + jitter)), `${rival} ${strength} ${n} ${tb.plan.delay}`);
    }
  }
});

test('play のほかと solo では、CPU の手は null', () => {
  const tb = new Table(VS, fixed(12));
  assert.equal(S.speedCpuPlan(tb.state, tb.deps), null);
  tb.begin();
  assert.ok(S.speedCpuPlan(tb.state, tb.deps));
  tb.send({ type: 'pause' });
  assert.equal(S.speedCpuPlan(tb.state, tb.deps), null);
  const solo = new Table({ mode: 'solo', level: 1, seed: 1 }, fixed(12)).begin();
  assert.equal(solo.plan, null);
  assert.equal(solo.replans, 0);
});

test('21節: 「とめる」から戻ると、止めた時の数は捨て、1.5秒の秒読みの後に新しい数から始まる', () => {
  assert.equal(S.RESUME_COUNT_MS, 1500);
  const tb = new Table(VS, fixed(12, 35)).begin();
  tb.wait(1000);
  tb.tap(2);
  tb.tap(7);           // おてつき
  tb.wait(300);
  const before = tb.view(), old = tb.state.step, turn = tb.state.cpuTurn;
  tb.send({ type: 'pause' });
  tb.wait(500000);
  tb.wait(100000);
  const held = tb.view();
  assert.deepEqual([held.phase, held.hidden, held.n, held.rem], ['paused', true, null, null]);
  assert.deepEqual([held.timeLeft, held.freeze], [before.timeLeft, before.freeze]);
  const back = tb.send({ type: 'resume' });
  assert.deepEqual([back.fx, back.cpu, tb.plan], [[{ type: 'resume' }, { type: 'count', n: 2 }], 'replan', null], '前の数の CPU の予約は捨てる');
  assert.deepEqual([tb.view().phase, tb.view().hidden, tb.view().n, tb.view().countdown], ['count', true, null, 2]);
  assert.deepEqual(tb.tap(3, 'me', old).fx, [], '秒読みの間は、考えておいた手も効かない');
  assert.deepEqual(tb.wait(500).fx, [{ type: 'count', n: 1 }]);
  tb.wait(999);
  assert.deepEqual([tb.view().timeLeft, tb.view().freeze], [before.timeLeft, before.freeze], '秒読みの間は、残り時間も休みも減らない');
  const start = tb.wait(1);
  assert.deepEqual(start.fx, [{ type: 'number', n: 35, step: old + 1 }]);
  assert.deepEqual([tb.view().phase, tb.view().n, tb.view().rem, tb.view().timeLeft, tb.view().freeze.me], ['play', 35, 35, before.timeLeft, before.freeze.me]);
  assert.deepEqual([start.cpu, tb.state.cpuTurn, tb.plan.step], ['replan', turn + 1, old + 1], 'コンピュータも新しい数から考え直す');
  assert.deepEqual(tb.tap(3, 'me', old).fx, [], '前の数の番号の手は捨てる');
  assert.deepEqual(tb.state.points, { me: 0, cpu: 1 });
  // 秒読みの終わりの tick が遅れても、残り時間は減らない
  tb.send({ type: 'pause' }); tb.wait(10, { type: 'resume' });
  const left = tb.view().timeLeft;
  tb.wait(S.RESUME_COUNT_MS + 700);
  assert.deepEqual([tb.state.phase, tb.view().timeLeft], ['play', left]);
});

test('21節: 残りわずかで止めて戻り、秒読みの終わりの tick が遅れても、打ち切りにならず残り時間のまま始まる', () => {
  for (const opts of [VS, { mode: 'solo', level: 1, seed: 3 }]) {
    const tb = new Table(opts, fixed(35, 77)).begin();
    tb.wait(S.LIMIT_MS[opts.mode] - 300, { type: 'pause' });
    tb.wait(5000, { type: 'resume' });
    assert.equal(tb.view().timeLeft, 300);
    tb.wait(S.RESUME_COUNT_MS + 700);
    assert.deepEqual([tb.state.phase, tb.view().timeLeft], ['play', 300], opts.mode);
    tb.wait(299);
    assert.equal(tb.state.phase, 'play');
  }
});

// 6波目a: 1〜6人目（段1〜6）は1つずつの数でなく出る割合で見る（9 のような数も出すが、ほかの数で取り返せない）。7・8人目は今までどおり1つずつ
test('左のキーから順に押すだけで得をしない: 1〜6人目は平均で減り、7・8人目は得をする数が1つも出ない。数の種類は10より多い', t => {
  const C = realCore(), kinds = [];
  for (let rival = 0; rival < 8; rival++) {
    const numbers = numbersOf({ mode: 'vs', rival }, C, 1500), { keys } = S.speedInit({ mode: 'vs', rival, seed: 1 }, C);
    const gains = numbers.map(n => {   // 当たったら同じキーを続け、外れたら1こ減って次のキーへ
      let rem = n, got = 0;
      for (const p of keys) {
        for (; rem % p === 0; rem /= p) got++;
        if (rem === 1) break;
        got--;
      }
      return got;
    });
    const mean = gains.reduce((a, b) => a + b, 0) / gains.length;
    assert.ok(rival < 6 ? mean < 0 : Math.max(...gains) <= 0, `${rival + 1}人目 平均${mean.toFixed(2)} 最大${Math.max(...gains)}`);
    kinds.push(new Set(numbers).size);
    for (const n of numbers) if (isPrime(n) && rival < 6) assert.ok(n > keys[keys.length - 1], `素数の生き物 ${n} はキーより大きい`);
    assert.deepEqual(numbersOf({ mode: 'solo', level: rival + 1 }, C, 60), numbers.slice(0, 60), 'ひとりの段も同じ出し方');
  }
  t.diagnostic(`出る数の種類（1500こ中）: ${kinds.join(' ')}`);
  assert.ok(kinds.every(n => n > 10), kinds.join());
});

test('21節: はじめの秒読みの途中・戻った後の秒読みの途中・次の数までの間で止めた時', () => {
  const tb = new Table(VS, fixed(6, 35, 77));
  tb.send({ type: 'start' });
  tb.wait(1500, { type: 'pause' });
  assert.equal(tb.view().countdown, 2);
  tb.wait(60000, { type: 'resume' });
  assert.equal(tb.view().countdown, 2);
  tb.wait(1499);
  assert.equal(tb.state.phase, 'count');
  tb.wait(1);
  assert.deepEqual([tb.view().n, tb.view().timeLeft], [6, 90000], 'まだ見ていない数は、そのまま出る');
  tb.tap(2);
  tb.tap(3);
  assert.equal(tb.state.phase, 'gap');
  tb.wait(300, { type: 'pause' });
  tb.wait(60000, { type: 'resume' });
  tb.wait(1000, { type: 'pause' });      // 戻った後の秒読みの途中で、もう一度
  assert.deepEqual([tb.view().countdown, tb.view().timeLeft, tb.result().ms], [1, 89700, 300]);
  tb.wait(60000, { type: 'resume' });
  tb.wait(499);
  assert.equal(tb.state.phase, 'count');
  tb.wait(1);
  assert.deepEqual([tb.state.phase, tb.state.n, tb.view().timeLeft], ['play', 35, 89700]);
  assert.ok(tb.plan);
});

test('21節: 「とめる」は1回目だけただ。2回目からは、止めるたびに相手に2こ入る（はじめの秒読みの分は数えない）', () => {
  assert.deepEqual([S.PAUSE_FREE, S.PAUSE_COST], [1, 2]);
  const tb = new Table(VS, fixed(12, 35, 77, 20));
  assert.equal(tb.view().pauseCosts, false);
  tb.send({ type: 'start' });
  assert.deepEqual(tb.wait(500, { type: 'pause' }).fx, [{ type: 'pause' }]);
  assert.equal(tb.view().pauseCosts, false, 'まだ数を見ていない');
  tb.wait(100, { type: 'resume' });
  tb.wait(2500);
  tb.wait(300);
  tb.tap(2);
  assert.deepEqual(tb.send({ type: 'pause' }).fx, [{ type: 'pause' }]);
  assert.deepEqual([tb.view().pauseCosts, tb.view().me, tb.view().cpu], [true, 1, 0]);
  assert.deepEqual(tb.send({ type: 'pause' }).fx, [], '止めている間の「とめる」（タブが隠れた時など）は、数えない');
  tb.wait(100, { type: 'resume' });
  tb.wait(S.RESUME_COUNT_MS);
  assert.deepEqual(tb.send({ type: 'pause' }).fx, [{ type: 'pauseCost', to: 'cpu', n: 2 }, { type: 'pause' }]);
  assert.deepEqual([tb.view().phase, tb.view().me, tb.view().cpu], ['paused', 1, 2]);
  tb.wait(100, { type: 'resume' });
  assert.deepEqual(tb.wait(100, { type: 'pause' }).fx[0], { type: 'pauseCost', to: 'cpu', n: 2 }, '戻った後の秒読みの間も同じに数える');
  tb.wait(100, { type: 'resume' });
  tb.wait(S.RESUME_COUNT_MS);
  assert.deepEqual([tb.state.points, tb.state.phase], [{ me: 1, cpu: 4 }, 'play']);
});

test('21節: 「とめる」の2こで相手が10こになった時（10こはこえない）と、延長の間は、その場で決着', () => {
  // 戻った後の秒読みの途中で決着しても、対戦していた時間は正しい
  for (const wait of [0, 1000]) {
    const tb = new Table(VS, fixed(1024)).begin();
    tb.takeMany(9, 2, 'cpu');
    tb.send({ type: 'pause' });
    tb.wait(5000, { type: 'resume' });
    tb.wait(wait || S.RESUME_COUNT_MS);
    const r = tb.send({ type: 'pause' });
    assert.deepEqual([r.fx, r.cpu, tb.plan, tb.state.phase], [[{ type: 'pauseCost', to: 'cpu', n: 1 }, { type: 'done' }], 'replan', null, 'done']);
    assert.deepEqual(tb.result(), { done: true, won: false, me: 0, cpu: 10, margin: -10, stars: 0, timeUp: false, advice: 'easier', ms: 1800 });
    assert.equal(tb.send({ type: 'resume' }).fx.length, 0);
  }
  const even = new Table(VS, fixed(1024)).begin();
  even.wait(90000);
  assert.equal(even.view().overtime, true);
  even.send({ type: 'pause' });
  even.wait(10, { type: 'resume' });
  even.wait(S.RESUME_COUNT_MS);
  assert.deepEqual(even.send({ type: 'pause' }).fx.map(f => f.type), ['pauseCost', 'done']);
  assert.deepEqual([even.result().won, even.result().cpu, even.result().timeUp], [false, 2, true]);
});

test('21節: ひとりの「とめる」は、2回目から自分の取った数が2こ減る（0より下がらない）', () => {
  const tb = new Table({ mode: 'solo', level: 1, seed: 3 }, fixed(1024)).begin();
  const stop = () => { const { fx } = tb.send({ type: 'pause' }); tb.wait(10, { type: 'resume' }); tb.wait(S.RESUME_COUNT_MS); return fx; };
  tb.takeMany(3, 2);
  assert.deepEqual([stop(), tb.view().me], [[{ type: 'pause' }], 3]);
  assert.deepEqual([stop(), tb.view().me], [[{ type: 'pauseCost', to: 'none', n: 2 }, { type: 'pause' }], 1]);
  assert.deepEqual([stop(), tb.view().me], [[{ type: 'pauseCost', to: 'none', n: 1 }, { type: 'pause' }], 0]);
  assert.deepEqual([stop(), tb.view().me], [[{ type: 'pauseCost', to: 'none', n: 0 }, { type: 'pause' }], 0]);
});

test('先に10こで、その場で終わる（20節: 結果に advice・二度押しよけの間）', () => {
  const tb = new Table(VS, fixed(1024)).begin();
  tb.takeMany(9, 2);
  assert.equal(tb.state.phase, 'play');
  const r = tb.takeMany(1, 2);
  assert.equal(r.fx.at(-1).type, 'done');
  assert.deepEqual(tb.result(), { done: true, won: true, me: 10, cpu: 0, margin: 10, stars: 3, timeUp: false, advice: 'harder', ms: 2000 });
  const lose = new Table(VS, fixed(1024)).begin();
  lose.takeMany(10, 2, 'cpu');
  assert.deepEqual(lose.result(), { done: true, won: false, me: 0, cpu: 10, margin: -10, stars: 0, timeUp: false, advice: 'easier', ms: 2000 });
});

test('90秒で打ち切り。多い方の勝ちで、ちょうど90秒の手は間に合わない（20節: 結果に advice を足した）', () => {
  const tb = new Table(VS, fixed(1024)).begin();
  tb.tap(2);
  tb.wait(89999);
  assert.equal(tb.state.phase, 'play');
  tb.wait(1, { type: 'tap', who: 'cpu', p: 2, step: tb.state.step });
  assert.deepEqual(tb.result(), { done: true, won: true, me: 1, cpu: 0, margin: 1, stars: 1, timeUp: true, advice: null, ms: 90000 });
});

test('同点で90秒になったら延長し、次の1こを取った方の勝ち', () => {
  for (const who of ['me', 'cpu']) {
    const tb = new Table(VS, fixed(1024)).begin();
    tb.tap(2);
    tb.tap(2, 'cpu');
    const r = tb.wait(90000);
    assert.deepEqual(r.fx, [{ type: 'overtime' }]);
    assert.deepEqual([tb.state.phase, tb.view().overtime, tb.view().timeLeft], ['play', true, 0]);
    assert.ok(tb.plan, '延長でも CPU の予約が残る');
    assert.deepEqual(tb.wait(1000).fx, [], '延長の知らせは1回だけ');
    tb.send({ type: 'pause' });
    tb.wait(5000, { type: 'resume' });
    tb.wait(S.RESUME_COUNT_MS);   // 21節: 戻った後は秒読みから。延長はそのまま続く
    assert.deepEqual([tb.view().overtime, tb.view().timeLeft], [true, 0]);
    tb.tap(7);
    assert.equal(tb.state.phase, 'play', 'おてつきでは決まらない');
    tb.wait(1000);
    tb.tap(2, who);
    const res = tb.result();
    assert.deepEqual([res.done, res.won, res.timeUp, res.stars], [true, who === 'me', true, who === 'me' ? 1 : 0]);
  }
});

test('次の数までの間に90秒になった時も、差があれば終わり・同点なら次の数で延長', () => {
  const lead = new Table(VS, fixed(6, 35)).begin();
  lead.wait(89500);
  lead.tap(2);
  lead.tap(3);
  lead.wait(500);
  assert.equal(lead.state.phase, 'done');
  const tie = new Table(VS, fixed(6, 35)).begin();
  tie.wait(89500);
  tie.tap(2);
  tie.tap(3, 'cpu');
  tie.wait(500);
  assert.deepEqual([tie.state.phase, tie.state.overtime], ['gap', true]);
  tie.wait(300);
  assert.equal(tie.state.phase, 'play');
  tie.tap(5);
  assert.equal(tie.result().won, true);
});

test('対戦していた時間 ms は、秒読みと止めていた時間を除き、次の数までの間と延長を含む', () => {
  const tb = new Table(VS, fixed(6, 1024));
  assert.equal(tb.result().ms, 0);
  tb.send({ type: 'start' });
  tb.wait(1000, { type: 'pause' });
  tb.wait(7000, { type: 'resume' });
  assert.equal(tb.result().ms, 0, '秒読みは数えない');
  tb.wait(2000);
  tb.wait(1000.4);
  tb.tap(2);
  tb.tap(3, 'cpu');
  tb.wait(500, { type: 'pause' });
  assert.equal(tb.result().ms, 1500);
  tb.wait(60000, { type: 'resume' });
  assert.equal(tb.result().ms, 1500, '止めていた時間は数えない');
  tb.wait(1000);
  assert.equal(tb.result().ms, 1500, '21節: 戻った後の秒読みも数えない');
  tb.wait(500);
  tb.wait(300);
  tb.wait(90000);
  assert.equal(tb.view().overtime, true);
  tb.wait(2000, { type: 'tap', who: 'me', p: 2, step: tb.state.step });
  const r = tb.result();
  assert.deepEqual([r.done, r.ms], [true, 93800]);
});

test('★は点差5以上で3・2以上で2・勝ちで1（20節: 二度押しよけの間をあけて取る）', () => {
  for (const [cpu, stars] of [[5, 3], [6, 2], [8, 2], [9, 1]]) {
    const tb = new Table(VS, fixed(2 ** 20)).begin();
    tb.takeMany(cpu, 2, 'cpu');
    tb.takeMany(10, 2);
    assert.equal(tb.result().stars, stars, `10対${cpu}`);
  }
});

test('時刻が少し戻って届いても、時計は戻らない', () => {
  const tb = new Table(VS, fixed(12)).begin();
  const t = tb.state.t;
  tb.at(t - 20, { type: 'tap', who: 'me', p: 2, step: 1 });
  assert.equal(tb.state.t, t);
  assert.equal(tb.state.points.me, 1);
});

test('同じ種と同じ出来事の列なら結果も同じ。種が違えば出る数が変わる', () => {
  const run = seed => playOut({ ...VS, rival: 4, seed }, { ms: 1500, miss: 0.1 }, FAKE);
  assert.deepEqual(run(7).state, run(7).state);
  assert.deepEqual(run(7).log, run(7).log);
  assert.notDeepEqual(run(7).log, run(8).log);
});

test('出る数は CPU の手番の数に左右されない', () => {
  const numbers = human => playOut({ ...VS, rival: 3, seed: 5 }, human, FAKE).log.filter(f => f.type === 'number').map(f => f.n);
  const a = numbers(null), b = numbers({ ms: 800, miss: 0.3 });
  const len = Math.min(a.length, b.length);
  assert.ok(len >= 2);
  assert.deepEqual(a.slice(0, len), b.slice(0, len));
});

test('正しくない始め方・知らない出来事は、黙って進めず知らせる', () => {
  for (const bad of [{ mode: 'x' }, { rival: 8 }, { rival: -1 }, { rival: '3' }, { strength: 'max' }, { strength: 'toString' }, { seed: 1.5 }, { mode: 'solo', level: 0 }, { mode: 'solo', level: 9 }]) {
    assert.throws(() => S.speedInit({ ...VS, ...bad }, FAKE), RangeError);
  }
  const s = S.speedInit(VS, FAKE);
  assert.throws(() => S.speedStep(s, { type: 'start' }, FAKE), RangeError);
  assert.throws(() => S.speedStep(s, { type: 'jump', t: 0 }, FAKE), RangeError);
  assert.throws(() => S.speedStep(s, { type: 'tap', p: 2, step: 0, t: 0 }, FAKE), RangeError);
});

test('経験値の式', () => {
  const vs = o => S.speedXp({ mode: 'vs', rival: 0, shards: 10, won: true, firstWin: false, replayHalf: false, ...o });
  assert.equal(vs({}), 90);
  assert.equal(vs({ firstWin: true }), 140);
  assert.equal(vs({ rival: 7 }), 230);
  assert.deepEqual([vs({ won: false, shards: 4 }), vs({ won: false, firstWin: true, shards: 9 }), vs({ won: false, rival: 7, shards: 9 })], [0, 0, 0], '21節: 負けた対戦は0');
  assert.equal(vs({ replayHalf: true }), 45);
  assert.equal(vs({ rival: 2, shards: 7, replayHalf: true }), 50);
  assert.throws(() => vs({ rival: '3' }), RangeError);
  assert.equal(S.speedXp({ mode: 'solo', shards: 12 }), 24);
  assert.equal(S.speedXp({ mode: 'solo', shards: 31 }), 60);
  assert.equal(S.speedXp({ mode: 'solo', shards: 0 }), 0);
});

/* ---------- 模擬の対戦 ---------- */
function checkSolo(deps) {
  for (let level = 1; level <= 8; level++) for (let seed = 0; seed < 20; seed++) {
    const tb = playOut({ mode: 'solo', level, seed }, seed ? { ms: 900, miss: 0.05 } : null, deps);
    checkFinished(tb);
    assert.equal(tb.took, S.COUNT_MS + 60000, 'solo が60秒で終わらない');
    assert.deepEqual(tb.result(), { done: true, shards: tb.log.filter(f => f.type === 'take').length - tb.log.filter(f => f.type === 'gift' && f.taken).length, ms: 60000 });   // 21節: おてつきで減る
    assert.equal(tb.result().shards > 10, seed > 0, '10こで止まった か 何もせずに取れた');
    assert.deepEqual(tb.state.keys, deps.pfKeysFor(S.RIVALS[level - 1].dMax));
  }
}

test('どの相手・どの強さ・どんな人でも、必ず終わる（8人×3×200戦）', () => {
  assert.equal(checkAllMatchesEnd(FAKE), 4800);
});
test('人の勝率は1人目から8人目へ下がり、強さの設定で動く', t => checkStrengthOrder(t, FAKE));
test('ひとりタイムアタックは60秒で終わり、取った数が数えられる', () => checkSolo(FAKE));

/* ---------- 実物の core ---------- */
// 飛ばすのはファイルがまだ無い時だけ。あるのに関数が足りない・形が違う時は落とす
const hasCore = fs.existsSync(path.join(__dirname, '..', 'adventure-core.js'));
const real = { skip: hasCore ? false : 'adventure-core.js がまだ無い' };
const realCore = () => require('../adventure-core.js');

test('実物の core: deps を省いて使え、出る数は固定のキーと「素数だ！」だけで取り切れる', real, () => {
  const C = realCore();
  for (const rival of ALL_RIVALS) {
    const { dMin, dMax } = S.RIVALS[rival];
    const keys = S.speedInit({ ...VS, rival }).keys;
    assert.deepEqual(keys, C.pfKeysFor(dMax));
    for (let d = dMin; d <= dMax; d++) {
      const rng = C.makeRng(d * 100 + rival);
      for (let i = 0; i < 2000; i++) {
        let rem = C.genQuestion('pf', d, rng, {}).n;
        const n = rem;
        assert.ok(Number.isInteger(n) && n > 1);
        while (rem > 1) {
          const p = keys.find(k => rem % k === 0);
          if (p) rem /= p;
          else { assert.ok(isPrime(rem), `${n} はキーで割れないのに素数でない`); rem = 1; }
        }
      }
    }
  }
  let s = S.speedInit(VS);
  s = S.speedStep(s, { type: 'start', t: 0 }).state;
  s = S.speedStep(s, { type: 'tick', t: 3000 }).state;
  assert.equal(s.phase, 'play');
  assert.ok(S.speedCpuPlan(s).delay >= 350);
});
test('実物の core: どの相手・どの強さ・どんな人でも、必ず終わる（8人×3×200戦）', real, () => {
  assert.equal(checkAllMatchesEnd(realCore()), 4800);
});
test('実物の core（20節）: 同じ素数で3回以上続けて割れる数は出ない', real, () => {
  const C = realCore();
  for (const rival of ALL_RIVALS) for (let seed = 0; seed < 150; seed++) {
    const tb = playOut({ ...VS, rival, seed }, null, C);
    for (const { n } of tb.log.filter(f => f.type === 'number')) for (const p of PRIMES) assert.ok(n % p ** 3 !== 0, `${n}`);
  }
});
let peopleTable = null;
test('実物の core: 人の勝率は1人目から8人目へ下がり、強さの設定で動く（20節の線3）', real, t => {
  peopleTable = checkStrengthOrder(t, realCore());
  checkWinRateBands(peopleTable);
});
test('実物の core: 20節の線1 連打役の勝率は、3〜8人目の ふつう・つよめ で10%以下、1〜2人目で35%以下', real, t => {
  const table = mashRates(t, realCore()), over = [];
  for (const [name, byStrength] of Object.entries(table)) for (const strength of STRENGTHS) byStrength[strength].forEach((rate, i) => {
    const limit = i < 2 ? 0.35 : strength === 'easy' ? 1 : 0.10;
    if (rate > limit) over.push(`${name} ${i + 1}人目 ${strength} ${percent(rate)}`);
  });
  assert.deepEqual(over, []);
});
test('実物の core: 20節の線2 連打役の勝率は「はじめての子」より低い（はじめての子が30%をこえる組では20ポイント以上）', real, t => {
  const table = mashRates(t, realCore()), child = peopleTable['はじめての子'], over = [];
  for (const [name, byStrength] of Object.entries(table)) for (const strength of STRENGTHS) byStrength[strength].forEach((rate, i) => {
    const c = child[strength][i];
    // どちらも 0% の組は、差が付けられないので数えない
    const ok = c > 0.30 ? rate <= c - 0.20 : rate < c || rate === 0;
    if (!ok) over.push(`${name} ${i + 1}人目 ${strength} ${percent(rate)}（はじめての子 ${percent(c)}）`);
  });
  assert.deepEqual(over, []);
});
test('実物の core: ひとりタイムアタック', real, () => checkSolo(realCore()));

/* ---------- 21節の合格の線: 「とめる」・ひとりタイムアタック ---------- */
// 新しい数が出るたびに、数を見て（0.2秒）止め、think ミリ秒考えてから戻る。
//   'before' 戻って出た数に、考えておいた手をすぐ押す（その後は上手な人と同じ）  'after' 戻って出た数を、上手な人として解く
function pauser(opts, think, plan, deps) {
  let s = S.speedInit(opts, deps), t = 0, cpu = null, hand = null, seen = 0, pausedAt = null, ready = null;
  const rng = makeRng(opts.seed * 7919 + 13);
  const send = ev => {
    const r = S.speedStep(s, { t, ...ev }, deps);
    s = r.state;
    if (r.cpu === 'replan') { const p = S.speedCpuPlan(s, deps); cpu = p && { ...p, at: t + p.delay }; }
    return r;
  };
  const answerOf = rem => { const p = smallestFactor(rem); return s.keys.includes(p) ? { type: 'tap', p } : { type: 'declare' }; };
  const think1 = () => {   // playOut の「上手な人」と同じ決め方
    const wrong = s.keys.filter(p => s.rem % p !== 0), slip = wrong.length > 0 && rng() < SKILLED.miss;
    const move = slip ? { type: 'tap', p: wrong[Math.floor(rng() * wrong.length)] } : isPrime(s.rem) ? { type: 'declare' } : { type: 'tap', p: smallestFactor(s.rem) };
    return { ...move, step: s.step, at: Math.max(t, s.freeAt.me) + reactionOf(SKILLED, s.rem, rng) };
  };
  let pauses = 0, key = '';
  send({ type: 'start' });
  while (s.phase !== 'done') {
    if (s.phase === 'play' && s.questionNo !== seen) {
      seen = s.questionNo;
      if (ready) {   // 戻って出た数
        hand = plan === 'before' ? { ...ready, step: s.step, at: Math.max(t, s.freeAt.me) + 200 } : think1();
        ready = null;
        key = `${s.step}/${s.freeAt.me}`;
      } else { hand = null; pausedAt = t + 200; key = 'wait'; }
    } else if (s.phase === 'play' && pausedAt === null && key !== `${s.step}/${s.freeAt.me}`) {
      key = `${s.step}/${s.freeAt.me}`;
      hand = think1();
    }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ at, run: () => send({ type: 'tick' }) }));
    if (cpu) due.push({ at: cpu.at, run: () => { const { action, step } = cpu; cpu = null; send({ ...action, who: 'cpu', step }); } });
    if (hand) due.push({ at: hand.at, run: () => { const { at, ...ev } = hand; hand = null; send({ ...ev, who: 'me' }); } });
    if (pausedAt !== null) due.push({ at: pausedAt, run: () => {
      pausedAt = null;
      if (s.phase !== 'play') { key = ''; return; }
      ready = answerOf(s.rem);
      send({ type: 'pause' }); t += think; send({ type: 'resume' });
      pauses++;
    } });
    const next = due.reduce((a, b) => (b.at < a.at ? b : a));
    t = Math.max(t, next.at);
    next.run();
  }
  return { won: S.speedResult(s).won, pauses };
}
test('実物の core（21節）: 「とめる」を挟んで考える役の勝率は、同じ相手・強さの上手な人＋5ポイント以下', real, t => {
  const C = realCore(), skilled = peopleTable['上手な人'], over = [], GAMES = 300;
  for (const plan of ['before', 'after']) for (const think of [700, 1000]) for (const strength of STRENGTHS) {
    let pauses = 0;
    const rates = ALL_RIVALS.map(rival => {
      let won = 0;
      for (let i = 0; i < GAMES; i++) { const r = pauser({ mode: 'vs', rival, strength, seed: 50000 + i }, think, plan, C); if (r.won) won++; pauses += r.pauses; }
      return won / GAMES;
    });
    assert.ok(pauses > GAMES * 8, 'どの対戦でも止めている');
    t.diagnostic(`${plan === 'before' ? '考えた手をすぐ押す' : '戻ってから解く'} ${think}ms ${strength}: ${rates.map(percent).join(' ')}`);
    rates.forEach((r, i) => { if (r > skilled[strength][i] + 0.05) over.push(`${plan} ${think} ${i + 1}人目 ${strength} ${percent(r)}（上手な人 ${percent(skilled[strength][i])}）`); });
  }
  assert.deepEqual(over, []);
});
// 2・3・5で割れない数が出たら（途中の残りでも）、0.25秒で止めてすぐ戻り、引き直す。max は止める回数の上限
function rerolls(opts, max, deps) {
  let s = S.speedInit(opts, deps), t = 0, cpu = null, mine = null, key = '', pauses = 0;
  const rng = makeRng(opts.seed * 7919 + 13);
  const send = ev => {
    const r = S.speedStep(s, { t, ...ev }, deps);
    s = r.state;
    if (r.cpu === 'replan') { const p = S.speedCpuPlan(s, deps); cpu = p && { ...p, at: t + p.delay }; }
  };
  send({ type: 'start' });
  while (s.phase !== 'done') {
    const now = `${s.step}/${s.freeAt.me}`;
    if (s.phase === 'play' && now !== key) {
      key = now;
      const p = smallestFactor(s.rem);
      if (pauses < max && ![2, 3, 5].includes(p)) mine = { at: t + 250, run: () => { pauses++; send({ type: 'pause' }); send({ type: 'resume' }); } };
      else {   // playOut の「上手な人」と同じ決め方
        const wrong = s.keys.filter(k => s.rem % k !== 0), slip = wrong.length > 0 && rng() < SKILLED.miss;
        const move = slip ? { type: 'tap', p: wrong[Math.floor(rng() * wrong.length)] } : isPrime(s.rem) ? { type: 'declare' } : { type: 'tap', p }, { step } = s;
        mine = { at: Math.max(t, s.freeAt.me) + reactionOf(SKILLED, s.rem, rng), run: () => send({ ...move, step, who: 'me' }) };
      }
    }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ at, run: () => send({ type: 'tick' }) }));
    if (cpu) due.push({ at: cpu.at, run: () => { const { action, step } = cpu; cpu = null; send({ ...action, who: 'cpu', step }); } });
    if (mine) due.push(mine);
    const next = due.reduce((a, b) => (b.at < a.at ? b : a));
    if (next === mine) mine = null;
    t = Math.max(t, next.at);
    next.run();
  }
  return S.speedResult(s);
}
test('実物の core（21節）: 数を選び直すために止める役（1回だけ・2回まで・何回も）の勝率は、どれも止めない上手な人＋5ポイント以下・ひとりでは1.05倍以下', real, t => {
  const C = realCore(), over = [], GAMES = 10000, SOLO_GAMES = 300;   // 差は4ポイント台。1000戦では揺れが1.5ポイントあり、線をまたぐ
  for (const [rival, strength] of [[7, 'normal'], [7, 'hard'], [3, 'normal']]) {
    const won = max => { let n = 0; for (let i = 0; i < GAMES; i++) if (rerolls({ mode: 'vs', rival, strength, seed: 50000 + i }, max, C).won) n++; return n / GAMES; };
    const [plain, ...stops] = [0, 1, 2, Infinity].map(won);
    t.diagnostic(`${rival + 1}人目 ${strength}: 止めない ${percent(plain)} ／ 1回だけ・2回まで・何回も ${stops.map(percent).join(' ')}`);
    if (Math.max(...stops) > plain + 0.05) over.push(`${rival + 1}人目 ${strength}`);
  }
  for (let level = 1; level <= 8; level++) {
    const took = max => { let n = 0; for (let i = 0; i < SOLO_GAMES; i++) n += rerolls({ mode: 'solo', level, seed: 60000 + i }, max, C).shards; return n / SOLO_GAMES; };
    const [plain, ...stops] = [0, 1, 2, Infinity].map(took);
    t.diagnostic(`ひとり 段${level}: 止めない ${plain.toFixed(1)} ／ 1回だけ・2回まで・何回も ${stops.map(v => `${(v / plain).toFixed(2)}倍`).join(' ')}`);
    if (Math.max(...stops) > plain * 1.05) over.push(`ひとり 段${level}`);
  }
  assert.deepEqual(over, []);
});
test('実物の core（21節）: ひとりタイムアタックで、数を見ない連打役が取る数は「はじめての子」の半分以下', real, t => {
  const C = realCore(), over = [], GAMES = 100;
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
  const each = play => Array.from({ length: 8 }, (_, i) => mean(Array.from({ length: GAMES }, (_, k) => play({ mode: 'solo', level: i + 1, seed: 60000 + k }))));
  const child = each(opts => playOut(opts, BEGINNER, C).result().shards);
  t.diagnostic(`はじめての子: ${child.map(v => v.toFixed(1)).join(' ')}`);
  for (const [name, masher] of Object.entries(MASHERS)) {
    const got = each(opts => mash(opts, masher, C).shards);
    t.diagnostic(`${name}: ${got.map(v => v.toFixed(1)).join(' ')}`);
    got.forEach((v, i) => { if (v > child[i] * 0.5) over.push(`${name} 段${i + 1} ${v.toFixed(1)}（はじめての子 ${child[i].toFixed(1)}）`); });
  }
  assert.deepEqual(over, []);
});

/* ---------- 6波目a: 数を見ない役の総当たり ---------- */
// 合図は「数が変わった」と「当たり・外れ」だけ。役は {list: 押す順（0 は「素数だ！」）, hit, max: この回数外れたら次の数まで休む, loop: 終わったら頭から, back: 外れたら頭に戻る}
//   hit は当たった後: 'next' 並びの次へ・'same' 同じキーを続ける・'prime' 1度だけ「素数だ！」をはさむ
const DECLARE = 0;
const BLIND_FORMS = [];
for (const hit of ['next', 'same', 'prime']) for (const max of [1, 2, 3, Infinity]) BLIND_FORMS.push({ hit, max });
for (const hit of ['next', 'same']) for (const back of [false, true]) BLIND_FORMS.push({ hit, max: Infinity, loop: true, back });
function numbersOf(opts, C, count) {
  const out = [];
  for (let seed = 1; out.length < count; seed++) {
    let s = { ...S.speedInit({ ...opts, seed }, C), t: 0, deadline: 1e9 };
    for (let i = 0; i < 12 && out.length < count; i++) {
      s = S.speedStep({ ...s, phase: 'gap', phaseEndsAt: 0 }, { type: 'tick', t: 0 }, C).state;
      out.push(s.n);
    }
  }
  return out;
}
// 並びの中を進む部品。hand() は次の手（休む時は null）
function blindHand({ list, hit, max, loop, back }) {
  let i = 0, missed = 0, extra = false;
  return {
    hand() {
      if (missed >= max) return null;
      if (extra) return DECLARE;
      if (loop && i >= list.length) i = 0;
      return i < list.length ? list[i] : null;
    },
    tell(ok) {
      if (!ok) missed++;
      if (extra) { extra = false; return; }
      if (hit === 'prime') { extra = ok; i++; } else if (ok) i += hit === 'same' ? 0 : 1;
      else i = back ? 0 : i + 1;
    },
  };
}
function blindGame(opts, role, C, gap = 120) {
  let s = S.speedInit(opts, C), t = 0, cpu = null, no = 0, at = 0, me = null;
  const send = ev => {
    const r = S.speedStep(s, { t, ...ev }, C);
    s = r.state;
    if (r.cpu === 'replan') { const plan = S.speedCpuPlan(s, C); cpu = plan && { ...plan, at: t + plan.delay }; }
    return r.fx;
  };
  send({ type: 'start' });
  while (s.phase !== 'done') {
    if (s.questionNo !== no) { no = s.questionNo; me = blindHand(role); at = t + gap; }
    const key = s.phase === 'play' ? me.hand() : null, mineAt = key === null ? Infinity : Math.max(t, at, s.freeAt.me);
    const tickAt = Math.min(s.phaseEndsAt === null ? Infinity : s.phaseEndsAt, s.overtime || s.deadline === null ? Infinity : s.deadline), cpuAt = cpu ? cpu.at : Infinity;
    t = Math.max(t, Math.min(tickAt, cpuAt, mineAt));
    if (tickAt <= Math.min(cpuAt, mineAt)) send({ type: 'tick' });
    else if (cpuAt <= mineAt) { const { action, step } = cpu; cpu = null; send({ ...action, who: 'cpu', step }); }
    else {
      const fx = send({ ...(key === DECLARE ? { type: 'declare' } : { type: 'tap', p: key }), who: 'me', step: s.step });
      at = t + gap;
      me.tell(fx.some(f => f.type === 'take'));
    }
  }
  return S.speedResult(s);
}
// 並びを全部作り、1つの数あたりの差し引きで上から top 個にしぼる（本物の対戦を全部の役で回すと長すぎるため。1・2人目はしぼらない総当たりでも測り、いちばん強い役の勝率は同じくらいだった）
function bestBlind(opts, C, { top = 40, longest = 4 } = {}) {
  const counts = new Map(), COUNT = 400, solo = opts.mode === 'solo';
  for (const n of numbersOf(opts, C, COUNT)) counts.set(n, (counts.get(n) || 0) + 1);
  const { keys } = S.speedInit({ ...opts, seed: 1 }, C), symbols = [...keys.slice(0, 5), DECLARE], rows = [[...keys, DECLARE], [DECLARE, ...keys]];
  const grow = list => { if (list.length) rows.push(list); if (list.length < longest) for (const k of symbols) grow([...list, k]); };
  grow([]);
  const best = [], seen = new Set();
  for (const list of rows) for (const form of BLIND_FORMS) {
    const role = { ...form, list };
    let sum = 0, square = 0;
    for (const [n, times] of counts) {
      const me = blindHand(role);
      let rem = n, d = 0;
      for (let i = 0; i < 14 && rem > 1; i++) {
        const key = me.hand();
        if (key === null) break;
        const ok = key === DECLARE ? isPrime(rem) : rem % key === 0;
        if (ok) rem = key === DECLARE ? 1 : rem / key;
        d += ok ? 1 : solo ? -1 : -2;
        me.tell(ok);
      }
      for (; !solo && rem > 1; rem /= smallestFactor(rem)) d--;   // 残りは相手が取る
      sum += times * d;
      square += times * d * d;
    }
    const mean = sum / COUNT, score = solo ? mean : mean / Math.max(0.3, Math.sqrt(square / COUNT - mean * mean)), id = `${sum}/${square}`;
    if (!seen.has(id)) { seen.add(id); best.push({ role, score, mean }); }
  }
  const play = (role, games, seed) => { let n = 0; for (let i = 0; i < games; i++) { const r = blindGame({ ...opts, seed: seed + i }, role, C); n += solo ? r.shards : r.won ? 1 : 0; } return n / games; };
  const again = (list, games, seed) => list.map(role => ({ role, got: play(role, games, seed) })).sort((a, b) => b.got - a.got);
  // 上がった役は別の種で測り直す（同じ種のままだと、たまたま勝った役の数字になる）
  const topOf = key => best.sort((a, b) => b[key] - a[key]).slice(0, top).map(x => x.role);   // 差し引きが大きい役と、広がりのわりに大きい役の両方
  const few = again([...new Set([...topOf('score'), ...topOf('mean')])], solo ? 15 : 300, 100000).slice(0, 8);
  return again(few.map(x => x.role), solo ? 100 : 2000, 200000);
}
const roleName = ({ list, hit, max, loop, back }) => `${list.map(k => k || '素数だ！').join('→')}${{ next: '', same: '（当たれば同じキー）', prime: '（当たれば素数だ！）' }[hit]}${max < Infinity ? `（外れ${max}回で休む）` : ''}${loop ? '（くり返す）' : ''}${back ? '（外れたら頭へ）' : ''}`;

let firstRival = null;
test('6波目a: 短い並びの総当たりで、いちばん強い見ない役でも、1〜2人目に35%・3人目から10%をこえず、「はじめての子」より低い', real, t => {
  const C = realCore(), child = peopleTable['はじめての子'], over = [];
  // 前の数の出し方（core の数のまま）なら、この総当たりが穴を見つけられる
  const [old] = bestBlind({ mode: 'vs', rival: 0, strength: 'normal' }, { ...C, ownNumbers: true });
  t.diagnostic(`前の出し方の1人目: ${percent(old.got)} ${roleName(old.role)}`);
  assert.ok(old.got > 0.45, '総当たりが、前にあった穴を見つけられない');
  // 見ない役の勝率に強さはほとんど効かない（相手8人×強さ3つを測って、同じ相手の差は0.3ポイントまで）ので、ふつうは全員・ほかの2つは1人目と5人目だけ
  for (const strength of STRENGTHS) for (const rival of strength === 'normal' ? ALL_RIVALS : [0, 4]) {
    const list = bestBlind({ mode: 'vs', rival, strength }, C, { longest: rival < 2 ? 5 : 3 }), { got, role } = list[0], c = child[strength][rival];
    if (rival === 0 && strength === 'normal') firstRival = list;
    t.diagnostic(`${rival + 1}人目 ${strength}: ${percent(got)} ${roleName(role)}（はじめての子 ${percent(c)}）`);
    // 7・8人目には、はじめての子もほぼ勝てない（3万戦で 0.01%・0%）。そこは 0.5% までを「どちらも勝てない」とみなす（20節の線2も300戦で測り、目盛は0.33%）
    if (got > (rival < 2 ? 0.35 : 0.10) || !(c > 0.30 ? got <= c - 0.20 : got < c || (c <= 0.001 && got <= 0.005))) over.push(`${rival + 1}人目 ${strength} ${percent(got)}`);
  }
  assert.deepEqual(over, []);
});
test('6波目a: ひとりで、いちばん強い見ない役が取る数は「はじめての子」の半分以下（段ごと）', real, t => {
  const C = realCore(), over = [];
  for (let level = 1; level <= 8; level++) {
    const [{ got, role }] = bestBlind({ mode: 'solo', level }, C, { longest: level < 3 ? 5 : 3 });
    let child = 0;
    for (let i = 0; i < 100; i++) child += playOut({ mode: 'solo', level, seed: 60000 + i }, BEGINNER, C).result().shards / 100;
    t.diagnostic(`段${level}: ${got.toFixed(1)} ${roleName(role)}（はじめての子 ${child.toFixed(1)}）`);
    if (got > child * 0.5) over.push(`段${level} ${got}`);
  }
  assert.deepEqual(over, []);
});
test('6波目a: 1人目とだけ1日3戦を30日。いちばん強い見ない役の経験値は、上手な人の5%以下', real, t => {
  const C = realCore(), STATE = require('../adventure-state.js'), T0 = Date.UTC(2026, 11, 25, 3), deps = { tz: 540, core: C, speed: S };
  const start = STATE.applyEvent(STATE.newState(T0, 'x'), { type: 'runEnd', eid: 'a', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, xp: { total: 150 }, firstCount: 5, comboMax: 3, ms: 1 }, T0, deps).state;
  const month = (play, months) => {
    let gained = 0;
    for (let m = 0; m < months; m++) {
      let s = start;
      for (let i = 0; i < 90; i++) {
        const strength = S.suggestStrength(s.speed.rivals[0]), r = play({ mode: 'vs', rival: 0, strength, seed: 400000 + m * 100 + i });
        s = STATE.applyEvent(s, { type: 'speedEnd', eid: `s${i}`, mode: 'vs', rival: 0, strength, shards: r.me, won: r.won, stars: r.stars, ms: r.ms }, T0 + Math.floor(i / 3) * 86400000, deps).state;
      }
      gained += (s.xp - start.xp) / months;
    }
    return gained;
  };
  const skilled = month(opts => playOut(opts, SKILLED, C).result(), 5);
  const got = firstRival.slice(0, 4).map(({ role }) => ({ role, xp: month(opts => blindGame(opts, role, C), 200) }));
  for (const { role, xp } of got) t.diagnostic(`${roleName(role)}: ${xp.toFixed(0)}（上手な人 ${skilled.toFixed(0)} の ${percent(xp / skilled)}）`);
  assert.ok(Math.max(...got.map(x => x.xp)) <= skilled * 0.05);
});

test('おてつきで動くこ数は、口（MISS_GIFT）から読めて、実際に動く数と同じ', () => {
  const tb = new Table(VS, fixed(12)).begin();
  tb.tap(2, 'me');
  tb.wait(1000);
  const { me, cpu } = tb.state.points;
  tb.tap(7, 'me');
  assert.deepEqual(tb.state.points, { me: me - S.MISS_GIFT, cpu: cpu + S.MISS_GIFT });
});
