'use strict';
// ハード（mode 'ura'）・鬼ハード（mode 'oni'）・素数スピードの「鬼」の試験。core・speed・state・store の4つをまとめて見る。
// 「ふつうの遊び方が1つも変わっていない」は、足す前の版（before-hard.js が git から読む）と、同じ種で比べる。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-hard.js');

const N = 2000;
const STAGES = [1, 2, 3, 4, 5, 6, 7, 8];
const F = 'first', R = 'retry', S = 'shown';
const times = (n, v) => new Array(n).fill(v);
const viaJson = v => JSON.parse(JSON.stringify(v));
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
  return o;
}
const CTX = deepFreeze({ kotowaza: KOTOWAZA });
const isPrime = n => { if (n < 2) return false; for (let p = 2; p * p <= n; p++) if (n % p === 0) return false; return true; };   // core とは別に書いた検算
// 1問ごとに JSON にして戻す（保存して再読み込みした時と同じ道）
function play(params, outcomes, rng, core = CORE) {
  let run = core.startRun(params);
  for (const solvedBy of outcomes) {
    run = deepFreeze(viaJson(core.runNextQuestion(run, rng, CTX)));
    run = deepFreeze(viaJson(core.runAnswer(run, { solvedBy })));
  }
  return run;
}
const sumOf = (params, outcomes, seed = 5) => CORE.runSummary(play(params, outcomes, CORE.makeRng(seed)));

/* ---------- ふつうの遊び方は、足す前の版と1つも変わらない ---------- */
test('core: ふつうの遊び方は、同じ種なら 問題の列・途中の様子・結果の全部が前の版と同じ', { skip }, () => {
  const OLD = before('core'), rngs = seed => [OLD.makeRng(seed), CORE.makeRng(seed)];
  for (const land of CORE.LANDS) for (let d = 1; d <= 12; d++) {
    const [a, b] = rngs(d * 100 + land.length);
    for (let i = 0; i < 100; i++) assert.deepEqual(CORE.genQuestion(land, d, b, CTX), OLD.genQuestion(land, d, a, CTX));
  }
  const refs = CORE.LANDS.map((land, i) => OLD.questionRef(OLD.genQuestion(land, 4 + i, OLD.makeRng(i), CTX)));
  const list = [
    ...CORE.LANDS.flatMap(land => STAGES.flatMap(stage => [1, 12, 45].map(level => ({ mode: 'stage', land, stage, level })))),
    ...CORE.LANDS.flatMap(land => STAGES.flatMap(stage => [{ mode: 'stage', land, stage, assist: true }, { mode: 'stage', land, stage, replayHalf: true }, { mode: 'trial', land, stage }, { mode: 'chest', land, stage }])),
    ...Array.from({ length: 70 }, (_, i) => ({ mode: 'tower', floor: i + 1, level: 20 })), { mode: 'review', questions: refs }, { mode: 'review', questions: refs.slice(0, 2) }
  ];
  list.forEach((params, no) => {
    const [a, b] = rngs(no + 1), dice = CORE.makeRng(no + 7000), cut = no % 3 === 0 ? 0.9 : no % 3 === 1 ? 0.6 : 0.3;
    let x = OLD.startRun(params), y = CORE.startRun(params);
    for (let guard = 0; guard < 20; guard++) {
      assert.deepEqual(y, x, JSON.stringify(params));
      const { lives, livesLeft, toGo, ...rest } = CORE.runSummary(y);
      assert.deepEqual(rest, OLD.runSummary(x), JSON.stringify(params));
      assert.deepEqual([lives, livesLeft, toGo], [null, null, null]);
      if (rest.done) break;
      x = OLD.runNextQuestion(x, a, CTX); y = CORE.runNextQuestion(y, b, CTX);
      assert.deepEqual(y, x, JSON.stringify(params));
      assert.equal(CORE.missLimit(y), OLD.MISS_LIMIT[y.q.land]);
      const solvedBy = dice() < cut ? F : dice() < 0.6 ? R : S;
      x = OLD.runAnswer(x, { solvedBy }); y = CORE.runAnswer(y, { solvedBy });
    }
    assert.ok(CORE.runSummary(y).done);
  });
  assert.deepEqual(CORE.RULES, OLD.RULES);
  assert.deepEqual(CORE.PRIMES.map(CORE.firstMeet), OLD.PRIMES.map(OLD.firstMeet));
});

test('core: ふつうの森の判定（pfAct）は、時刻を渡しても前の版と同じ（連打よけ・教えない決まりは鬼だけ）', { skip }, () => {
  const OLD = before('core'), rng = CORE.makeRng(3);
  for (let i = 0; i < 600; i++) {
    const q = CORE.genQuestion('pf', 1 + i % 12, rng, CTX);
    let a = OLD.pfStart(q), b = CORE.pfStart(q);
    for (let k = 0; k < 12; k++) {
      const action = rng() < 0.3 ? { type: 'declare' } : { type: 'tap', p: q.keys[Math.floor(rng() * q.keys.length)] };
      const want = OLD.pfAct(q, a, action), got = CORE.pfAct(q, b, { ...action, t: 1000 + k * 10 });
      assert.deepEqual(got, want);
      a = want.st; b = got.st;
    }
  }
});

test('speed: 今の3つの強さとひとりは、同じ種なら 1手ごとの状態・コンピュータの手・経験値が前の版と同じ', { skip }, () => {
  const OLD = before('speed'), deps = undefined;
  const walk = (SP, opts) => {
    let s = SP.speedInit(opts, deps), t = 0, cpu = null;
    const log = [], rng = CORE.makeRng(opts.seed);
    const send = ev => { const r = SP.speedStep(s, { t, ...ev }, deps); s = r.state; if (r.cpu) cpu = SP.speedCpuPlan(s, deps); log.push([s, r.fx, cpu]); };
    send({ type: 'start' });
    for (let i = 0; i < 160 && s.phase !== 'done'; i++) {
      t += 100 + Math.floor(rng() * 900);
      if (s.phase !== 'play') { send({ type: 'tick' }); continue; }
      const who = cpu && rng() < 0.5 ? 'cpu' : 'me';
      send(who === 'cpu' ? { ...cpu.action, who, step: cpu.step } : rng() < 0.4 ? { type: 'declare', who, step: s.step } : { type: 'tap', who, p: s.keys[Math.floor(rng() * s.keys.length)], step: s.step });
    }
    return JSON.stringify([log, SP.speedResult(s)]);
  };
  for (let rival = 0; rival < 8; rival++) for (let seed = 1; seed <= 12; seed++) {
    for (const strength of ['easy', 'normal', 'hard']) assert.equal(walk(SPEED, { mode: 'vs', rival, strength, seed }), walk(OLD, { mode: 'vs', rival, strength, seed }));
    assert.equal(walk(SPEED, { mode: 'solo', level: rival + 1, seed }), walk(OLD, { mode: 'solo', level: rival + 1, seed }));
  }
  for (let rival = 0; rival < 8; rival++) for (const won of [true, false]) for (const firstWin of [true, false]) for (const replayHalf of [true, false]) for (const strength of [undefined, 'easy', 'normal', 'hard']) {
    const o = { mode: 'vs', rival, shards: 10, won, firstWin, replayHalf };
    assert.equal(SPEED.speedXp({ ...o, strength }), OLD.speedXp(o));
  }
  assert.deepEqual(SPEED.RIVALS, OLD.RIVALS);
  for (const rec of [undefined, { wins: 0 }, { wins: 1 }, { wins: 1, beat: 'easy' }, { wins: 1, beat: 'normal' }, { wins: 1, beat: 'hard' }]) assert.equal(SPEED.suggestStrength(rec), OLD.suggestStrength(rec));
});

/* ---------- 出題 ---------- */
// 上限の控え（試験の側）: ステージごとの 数の上限
const ONI_CAP = [null, 20000, 50000, 100000, 100000, 200000, 500000, 1000000, 5000000];
for (const stage of STAGES) {
  test(`鬼${stage}: ${N}問 キーと「素数だ！」で必ず解ける・上限・印`, () => {
    const rng = CORE.makeRng(stage), kinds = { three: 0, pair: 0, many: 0, prime: 0 };
    const hints = new Set();
    for (let i = 0; i < N; i++) {
      const q = deepFreeze(CORE.genOniQuestion(stage, rng, {}));
      assert.deepEqual(viaJson(q), q);
      assert.deepEqual([q.land, q.d, q.keys.length, q.keys[14], q.shadow, q.hints, q.quiet], ['pf', 12, 15, 47, true, false, true]);
      assert.ok(q.n <= ONI_CAP[stage] && q.n > 1, String(q.n));
      assert.equal(q.factors.reduce((a, b) => a * b, 1), q.n);
      assert.ok(q.factors.every(isPrime));
      assert.ok(q.factors.filter(p => p <= 5).length <= 1, '2・3・5 は1つまで');
      hints.add(q.hint);
      if (q.isPrimeCreature) { assert.ok(isPrime(q.n) && q.n > 47 && q.n <= 997); kinds.prime++; }
      else kinds[q.factors[0] === 3 ? 'three' : q.factors.length === 2 ? 'pair' : 'many']++;
      let st = CORE.pfStart(q), r;
      for (const p of q.factors.slice(0, -1)) { r = CORE.pfAct(q, st, { type: 'tap', p }); assert.equal(r.result, 'divided'); st = r.st; }
      assert.equal(CORE.pfAct(q, st, { type: 'declare' }).result, 'finished');
      const last = q.factors[q.factors.length - 1];
      if (!q.isPrimeCreature) assert.equal(CORE.pfAct(q, st, { type: 'tap', p: last }).result, 'finished');
      const { rows, formula } = CORE.pfSolution(q);
      assert.ok(rows.length >= 2 && formula.startsWith(String(q.n)));
    }
    assert.equal(hints.size, 1, 'ヒントの文から、数の種類が分からない');
    assert.ok(Object.values(kinds).every(n => n > 0), JSON.stringify(kinds));
  });
}

test('ハード: 出す段・目の数の印（森だけ）・問題の数・同じ問題を2回出さない', () => {
  const ds = [null, [5], [6], [7], [8], [9], [10], [11], [10, 11, 12]], rng = CORE.makeRng(21);
  for (const land of CORE.LANDS) for (const stage of STAGES) {
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      const { total } = CORE.stageRule({ mode: 'ura', land, stage });
      const run = play({ mode: 'ura', land, stage }, times(total, F), rng);
      assert.equal(total, stage === 8 ? 10 : { pf: 10, mul: 6, dl: 6, kj: 10 }[land]);
      assert.equal(new Set(run.results.map(r => CORE.questionKey(r.q))).size, total);
      for (const { q, d, eased, lowered } of run.results) {
        seen.add(d);
        assert.equal(q.hints, land === 'pf' ? false : undefined);
        assert.deepEqual([eased, lowered, q.quiet], [false, false, undefined]);
      }
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), ds[stage]);
  }
});

test('ハード・鬼: 続けてまちがえても やさしくしない・やさしい回（assist）も付かない', () => {
  const rng = CORE.makeRng(22);
  for (const params of [{ mode: 'ura', land: 'kj', stage: 3 }, { mode: 'ura', land: 'pf', stage: 1, assist: true }, { mode: 'oni', land: 'pf', stage: 1, assist: true }]) {
    const { d } = play(params, [F], rng).results[0];
    for (const r of play(params, [R, R, R, R], rng).results) assert.deepEqual([r.d, r.eased, r.lowered], [d, false, false]);
  }
});

/* ---------- クリアの線・★・まもり ---------- */
test('ハード: クリアは 森8/10・峠5/6・分配5/6・里9/10・ボス9/10。解き方を見たら届かない', () => {
  const need = { pf: [8, 10], mul: [5, 6], dl: [5, 6], kj: [9, 10] };
  for (const land of CORE.LANDS) for (const stage of [1, 7]) {
    const [first, total] = need[land], at = (n, rest = R) => sumOf({ mode: 'ura', land, stage }, [...times(n, F), ...times(total - n, rest)]);
    assert.deepEqual([at(total).cleared, at(total).stars, at(first).cleared, at(first).stars, at(first - 1).cleared, at(first - 1).stars], [true, 3, true, 2, false, 0]);
    assert.deepEqual([at(first).needFirst, at(first).maxShown, at(first).toGo], [first, 0, { first: 0, shown: 0, questions: null }]);
    assert.deepEqual(at(first - 1).toGo, { first: 1, shown: 0, questions: null });
    const seen = at(total - 1, S);
    assert.deepEqual([seen.cleared, seen.xp.total, seen.toGo], [false, 0, { first: 0, shown: 1, questions: null }]);
  }
});

test('ハードのボス: まもりは 相棒のちから−2（1か2）。割れ切ったら その場でにげる', () => {
  const boss = (level, outs) => sumOf({ mode: 'ura', land: 'mul', stage: 8, level }, outs);
  assert.deepEqual([boss(1, []).shields, boss(10, []).shields], [1, 2]);
  assert.deepEqual([boss(1, [...times(9, F), R]).cleared, boss(1, [...times(8, F), R, R]).cleared], [true, false]);
  const out = boss(1, [F, S]);
  assert.deepEqual([out.done, out.escaped, out.cleared, out.shieldsLeft], [true, true, false, 0]);
  const kept = boss(10, [S, ...times(9, F)]);
  assert.deepEqual([kept.done, kept.escaped, kept.cleared, kept.stars, kept.shieldsLeft], [true, false, true, 2, 1]);
  assert.equal(boss(10, [S, F, S]).escaped, true);
});

test('経験値: 1問は その段の式・おまけは 出す段の いちばん上の式。鬼は d＝12 の2倍（ボスは さらに2倍）。★3の後は半分', () => {
  const ura = sumOf({ mode: 'ura', land: 'mul', stage: 3 }, times(6, F));
  assert.deepEqual(ura.xp, { first: 36 + 36 + 38 + 38 + 40 + 40, retry: 0, bonus: 90, total: 318 });
  assert.equal(sumOf({ mode: 'ura', land: 'mul', stage: 3, replayHalf: true }, times(6, F)).xp.bonus, 45);
  assert.equal(sumOf({ mode: 'ura', land: 'mul', stage: 8 }, times(10, F)).xp.bonus, (20 + 10 * 12) * 2);
  const { total } = CORE.stageRule({ mode: 'oni', land: 'pf', stage: 1 }), oni = play({ mode: 'oni', land: 'pf', stage: 1 }, times(total, F), CORE.makeRng(8));
  assert.ok(oni.results.every((r, i) => r.xp === (56 + (i >= 4 ? 4 : i >= 2 ? 2 : 0)) * (r.kira ? 2 : 1)));
  assert.equal(CORE.runSummary(oni).xp.bonus, 280);
  assert.equal(sumOf({ mode: 'oni', land: 'pf', stage: 1, replayHalf: true }, times(total, F)).xp.bonus, 140);
  assert.equal(sumOf({ mode: 'oni', land: 'pf', stage: 8 }, times(7, F)).xp.bonus, 560);
  assert.equal(sumOf({ mode: 'oni', land: 'pf', stage: 1 }, times(total - 1, F)).xp.total, 0, 'とちゅうは 0');
});

test('経験値は、いちばん上の相棒で 全部いっぱつ・キラ2問でも、記録が受けとる上限（2000）をこえない', () => {
  for (const params of [{ mode: 'oni', land: 'pf', stage: 8 }, { mode: 'ura', land: 'pf', stage: 8 }]) {
    const run = CORE.startRun({ ...params, level: 99 }), { total } = CORE.runSummary(run);
    let r = run;
    for (let i = 0; i < total; i++) r = CORE.runAnswer({ ...CORE.runNextQuestion(r, CORE.makeRng(i), CTX), kira: i < 2 }, { solvedBy: F });
    const { xp } = CORE.runSummary(r);
    assert.ok(xp.total > 1000 && xp.total <= 2000, `${params.mode} ${xp.total}`);
  }
});

const shutLands = mode => CORE.LANDS.filter(land => !CORE.MODE_TABLE[mode].lands.includes(land));   // その遊び方を、まだ遊べない国
test('始められない遊び方は断る・stageRule は null', () => {
  for (const bad of [...[...shutLands('oni'), 'x'].map(land => ({ mode: 'oni', land, stage: 1 })), { mode: 'oni', land: 'pf', stage: 9 }, { mode: 'oni', land: 'pf' }, { mode: 'ura', land: 'x', stage: 1 }, { mode: 'ura', land: 'pf', stage: 0 }, { mode: 'ura', land: 'pf', stage: '1' }, { mode: 'toString', land: 'pf', stage: 1 }]) {
    assert.throws(() => CORE.startRun(bad), JSON.stringify(bad));
    assert.equal(CORE.stageRule(bad), null);
  }
  assert.throws(() => CORE.genOniQuestion(9, CORE.makeRng(1), {}));
  // 決まりの表に無い国で、だまって森の問題を出さない
  for (const land of CORE.LANDS) {
    const make = () => CORE.genOniQuestion(1, CORE.makeRng(1), { kotowaza: KOTOWAZA }, land);
    if (CORE.MODE_TABLE.oni.lands.includes(land)) assert.equal(make().land, land); else assert.throws(make, land);
  }
  assert.deepEqual(CORE.stageRule({ mode: 'oni', land: 'pf', stage: 8 }), { total: 7, needFirst: null, maxShown: 0, ds: [12], boss: true, shields: null, lives: 1 });
  assert.deepEqual(CORE.stageRule({ mode: 'ura', land: 'pf', stage: 8, level: 10 }), { total: 10, needFirst: 9, maxShown: 1, ds: [10, 11, 12], boss: true, shields: 2, lives: null });
  assert.deepEqual(CORE.stageRule({ mode: 'stage', land: 'pf', stage: 2 }), { total: 10, needFirst: 5, maxShown: 3, ds: [2], boss: false, shields: null, lives: null });
});

// 国の行は2つの表（ONI_RULES 面の決まり ／ ONI_HANDS 作り方・段・ヒント）に分かれている。そろっている事と、片方を書き忘れた時に落ちずに断る事
test('鬼の国の表: 遊べる国の全部で、8つの面の決まりと問題が出る。片方の表の行が欠けた国は、始められず、文つきで断る', () => {
  const { lands } = CORE.MODE_TABLE.oni;
  assert.ok(lands.length > 0);
  for (const land of lands) for (const stage of STAGES) {
    const rule = CORE.stageRule({ mode: 'oni', land, stage }), q = CORE.genOniQuestion(stage, CORE.makeRng(stage), { kotowaza: KOTOWAZA }, land);
    assert.ok(rule && rule.total > 0 && rule.lives > 0 && rule.ds.length > 0, `${land} ${stage}`);
    assert.deepEqual([q.land, rule.ds.includes(q.d)], [land, true], `${land} ${stage}`);
  }
  const file = path.join(__dirname, '..', 'adventure-core.js'), source = fs.readFileSync(file, 'utf8');
  for (const table of ['ONI_RULES', 'ONI_HANDS']) {
    const cut = source.replace(new RegExp(`(\\n  const ${table} = \\{\\n    )pf:`), '$1gone:'), m = new Module(file);
    assert.notEqual(cut, source, `${table} の書き方が変わった`);
    m.filename = file;
    m.require = id => require(id.startsWith('.') ? path.join(__dirname, '..', id) : id);
    m._compile(cut, file);
    assert.equal(m.exports.stageRule({ mode: 'oni', land: 'pf', stage: 1 }), null, table);
    assert.throws(() => m.exports.genOniQuestion(1, CORE.makeRng(1), {}), /鬼ハードに無いステージです: pf 1/, table);
  }
});

/* ---------- いのち ---------- */
// 今の問題で おてつきを n 回（画面と同じ道: pfAct → run.play を入れ替え）
function slip(run, n) {
  for (let i = 0; i < n; i++) {
    const { q, play: st } = run, wrong = q.keys.find(p => st.rem % p !== 0), r = CORE.pfAct(q, st, { type: 'tap', p: wrong });
    assert.equal(r.result, 'miss');
    run = viaJson({ ...run, play: r.st });
  }
  return run;
}
test('いのち: 1〜3は3・4〜6は2・7とボスは1。その数だけ おてつきしたら その場で終わり', () => {
  assert.deepEqual(STAGES.map(stage => CORE.stageRule({ mode: 'oni', land: 'pf', stage }).lives), [3, 3, 3, 2, 2, 2, 1, 1]);
  for (const stage of STAGES) {
    const rng = CORE.makeRng(stage), { lives, total } = CORE.stageRule({ mode: 'oni', land: 'pf', stage });
    let run = CORE.runNextQuestion(CORE.startRun({ mode: 'oni', land: 'pf', stage }), rng, {});
    assert.deepEqual([CORE.missLimit(run), CORE.missesLeft(run), CORE.solvedByOf(run)], [lives, lives, F]);
    run = slip(run, lives - 1);
    assert.deepEqual([CORE.runSummary(run).livesLeft, CORE.missesLeft(run), CORE.runSummary(run).done], [1, 1, false]);
    assert.equal(CORE.solvedByOf(run), lives > 1 ? R : F);
    run = slip(run, 1);
    // まだ答えを足していない所で読んでも（再読み込み）、もう終わっている
    assert.deepEqual([CORE.runSummary(run).livesLeft, CORE.runSummary(run).done, CORE.runSummary(run).cleared, CORE.solvedByOf(run)], [0, true, false, S]);
    assert.equal(CORE.runNextQuestion(run, rng, {}), run);
    const end = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) }), sum = CORE.runSummary(viaJson(end));
    assert.deepEqual([sum.livesLeft, sum.done, sum.cleared, sum.stars, sum.xp.total, sum.toGo], [0, true, false, 0, 0, { first: null, shown: null, questions: total }]);
    assert.equal(CORE.runAnswer(end, { solvedBy: F }), end, '二度押しで増えない');
    assert.equal(CORE.runNextQuestion(end, rng, {}), end, '次の問題は出ない');
    assert.equal(CORE.runAnswer(run, { solvedBy: F }).results[0].solvedBy, S, 'いのちが無い問題は、解けた事にならない');
  }
});

test('いのち: 残りは 前の問題の おてつきも引いて数える・再読み込みでも二度押しでもずれない', () => {
  const rng = CORE.makeRng(77), stage = 1;
  let run = CORE.runNextQuestion(CORE.startRun({ mode: 'oni', land: 'pf', stage }), rng, {});
  run = CORE.runAnswer(slip(run, 1), { solvedBy: R });
  assert.deepEqual([run.results[0].mistakes, CORE.runSummary(run).livesLeft, CORE.missLimit(run), CORE.missesLeft(run)], [1, 2, null, null]);
  run = CORE.runAnswer(run, { solvedBy: R });
  assert.equal(CORE.runSummary(run).livesLeft, 2);
  run = viaJson(CORE.runNextQuestion(viaJson(run), rng, {}));
  assert.equal(CORE.missLimit(run), 2);
  run = slip(run, 1);
  assert.deepEqual([CORE.missLimit(run), CORE.missesLeft(run), CORE.runSummary(run).livesLeft], [2, 1, 1]);
  run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
  const { total } = CORE.runSummary(run);
  while (!CORE.runSummary(run).done) run = CORE.runAnswer(CORE.runNextQuestion(run, rng, {}), { solvedBy: F });
  const sum = CORE.runSummary(run);
  assert.deepEqual([sum.cleared, sum.stars, sum.livesLeft, sum.answered, sum.toGo.questions], [true, 2, 1, total, 0]);
  assert.equal(sumOf({ mode: 'oni', land: 'pf', stage }, times(total, F)).stars, 3);
});

test('鬼: まちがえた数はリベンジに残さない・まもりは無い・「いっぱつ n こ」の線も無い。ハードのまちがいは残す', () => {
  const oni = sumOf({ mode: 'oni', land: 'pf', stage: 2 }, [R, R, S]), ura = sumOf({ mode: 'ura', land: 'pf', stage: 2 }, [R, S]);
  assert.deepEqual([oni.items.missed, oni.shields, oni.shieldsLeft, oni.needFirst], [[], null, null, null]);
  assert.equal(ura.items.missed.length, 2);
  for (const ref of ura.items.missed) {
    assert.deepEqual(Object.keys(ref), ['land', 'd', 'n']);
    assert.ok(CORE.questionFromRef(ref, CORE.makeRng(1), CTX));
  }
});

test('鬼: まちがった「素数だ！」で、割れる素数を教えない。まちがったキーの わり算は出す', () => {
  const rng = CORE.makeRng(31);
  for (let i = 0; i < 300; i++) {
    const q = CORE.genOniQuestion(1 + i % 8, rng, {});
    if (!q.isPrimeCreature) assert.deepEqual([CORE.pfAct(q, CORE.pfStart(q), { type: 'declare' }).hint, CORE.pfAct(q, CORE.pfStart(q), { type: 'declare' }).result], ['まだ われるよ', 'miss']);
    const p = q.keys.find(k => k >= 7 && q.n % k !== 0);
    assert.equal(CORE.pfAct(q, CORE.pfStart(q), { type: 'tap', p }).hint, `${q.n}÷${p}＝${Math.floor(q.n / p)} あまり ${q.n % p}`);
  }
});

test('連打よけ: 同じキーを 300ms 以内に押して おてつきになる時だけ捨てる。正しい2度押しは通す', () => {
  const q = { ...CORE.genOniQuestion(8, CORE.makeRng(1), {}), n: 7 * 7 * 13, factors: [7, 7, 13], isPrimeCreature: false };
  const tap = (p, t) => ({ type: 'tap', p, t }), run = list => list.reduce(({ st, out }, a) => { const r = CORE.pfAct(q, viaJson(st), a); return { st: r.st, out: [...out, r.result] }; }, { st: CORE.pfStart(q), out: [] });
  assert.deepEqual(run([tap(7, 100), tap(7, 200), tap(7, 300)]).out, ['divided', 'divided', 'ignored']);
  assert.equal(run([tap(7, 100), tap(7, 200), tap(7, 300)]).st.mistakes, 0);
  assert.deepEqual(run([tap(7, 100), tap(7, 200), tap(7, 501)]).out, ['divided', 'divided', 'miss']);
  assert.deepEqual(run([tap(11, 100), tap(11, 400), tap(11, 700), tap(11, 1001)]).out, ['miss', 'ignored', 'ignored', 'miss'], '直前に押した時刻から数える（押しっぱなしで増えない）');
  assert.deepEqual(run([tap(11, 100), tap(17, 150)]).out, ['miss', 'miss'], 'ちがうキーは数える');
  assert.deepEqual(run([{ type: 'declare', t: 100 }, { type: 'declare', t: 250 }]).out, ['miss', 'ignored']);
  assert.deepEqual(run([tap(11, 5000), tap(11, 100)]).out, ['miss', 'miss'], '時計が戻った時（再読み込みの後）は、連打と見ない');
  assert.deepEqual(run([{ type: 'tap', p: 11 }, { type: 'tap', p: 11 }]).out, ['miss', 'miss'], '時刻を渡さなければ、いつもどおり数える');
});

/* ---------- 難しさの線（数え方は hard-rates.mjs） ---------- */
test('鬼の難しさ: 完ぺきなら必ずクリア・じょうずは決めた線の中・ふつうの子のボスは1%未満', async () => {
  const { forestRate, ONI_LINES } = await import('./hard-rates.mjs');
  let last = 1;
  for (const stage of STAGES) {
    assert.equal(forestRate('oni', stage, '完ぺき', 300), 1);
    const rate = forestRate('oni', stage, 'じょうず'), [low, high] = ONI_LINES(stage);
    assert.ok(rate >= low && rate <= high, `鬼${stage} ${rate}`);
    assert.ok(rate <= last, `鬼${stage} は1つ前よりやさしくない`);
    last = rate;
  }
  assert.ok(forestRate('oni', 8, 'ふつう') < 0.01);
});

/* ---------- 素数スピードの鬼 ---------- */
test('speed 鬼: おてつき0・手かげんなし・ばらつき半分・350ms を下回らない・出る数は つよめ と同じ', () => {
  for (let rival = 0; rival < 8; rival++) {
    const { jitter } = SPEED.RIVALS[rival];
    for (let seed = 1; seed <= 150; seed++) {
      const begin = strength => {
        let s = SPEED.speedInit({ mode: 'vs', rival, strength, seed });
        s = SPEED.speedStep(s, { type: 'start', t: 0 }).state;
        return SPEED.speedStep(s, { type: 'tick', t: 3000 }).state;
      };
      const s = begin('oni');
      assert.equal(s.n, begin('hard').n);
      const plan = SPEED.speedCpuPlan(s), p = CORE.smallestFactor(s.rem), prime = p === s.rem;
      assert.deepEqual(plan.action, prime ? { type: 'declare' } : { type: 'tap', p });
      const weight = prime && p > 7 ? 2.6 : { 2: 0.7, 3: 1, 5: 0.7, 7: 1.8, 11: 2.2 }[p] || 2.6, base = SPEED.ONI_BASE[rival] * weight;
      assert.ok(plan.delay >= 350 && plan.delay >= Math.floor(base * (1 - jitter / 2)) && plan.delay <= Math.ceil(base * (1 + jitter / 2)));
      assert.deepEqual(SPEED.speedCpuPlan({ ...s, points: { me: 0, cpu: 9 } }), plan, '手かげんしない');
      assert.deepEqual(SPEED.speedCpuPlan(viaJson(s)), plan, '同じ種なら同じ手');
    }
  }
  assert.ok(SPEED.ONI_BASE.every((ms, i) => ms * 5 <= SPEED.RIVALS[i].base * 3 && (i === 0 || ms < SPEED.ONI_BASE[i - 1])), 'つよめ（base×0.8）の0.75倍より速く、1人目から8人目へ速くなる');
});

test('speed 鬼: 勝率の線（どの相手も、相手の基準との比で見る）と、つよめより低い事・わり算をしない手と 見ない連打では勝てない事', async () => {
  const { winRate, SPEED_LINES, LAZY_HANDS } = await import('./hard-rates.mjs');
  SPEED.ONI_BASE.forEach((base, rival) => {
    for (const [k, low, high] of SPEED_LINES) { const v = winRate(rival, 'oni', base * k); assert.ok(v >= low && v <= high, `${rival} H×${k} ${v}`); }
    assert.ok(winRate(rival, 'oni', base) < winRate(rival, 'hard', base), String(rival));
    for (const [name, hand, high] of LAZY_HANDS) if (high !== null) assert.ok(winRate(rival, 'oni', hand) <= high, `${rival} ${name}`);
  });
  const mash = (s, missed) => { const i = missed % (s.keys.length + 1); return [200, i < s.keys.length ? { type: 'tap', p: s.keys[i] } : { type: 'declare' }]; };
  for (let rival = 0; rival < 8; rival++) assert.ok(winRate(rival, 'oni', mash, 200) <= 0.10, `連打 ${rival}`);
});

test('speed 鬼の経験値: 勝った時は 今の式の1.5倍・3回勝った後の半分は さらに 0.5倍（切り捨て）・負けは0', () => {
  for (let rival = 0; rival < 8; rival++) for (const firstWin of [true, false]) {
    const o = { mode: 'vs', rival, shards: 11, won: true, firstWin }, plain = SPEED.speedXp({ ...o, replayHalf: false });
    for (const replayHalf of [true, false]) assert.equal(SPEED.speedXp({ ...o, replayHalf, strength: 'oni' }), Math.floor(plain * 1.5 * (replayHalf ? 0.5 : 1)));
    assert.equal(SPEED.speedXp({ ...o, won: false, strength: 'oni' }), 0);
  }
});

/* ---------- 記録 ---------- */
const D = { tz: 540 }, T0 = '2026-12-25';
const at = (day, h = 12) => Date.parse(day + 'T00:00:00Z') + (h - 9) * 3600000;
let seq = 0;
const eid = () => 'h' + (++seq);
const answer = o => ({ type: 'answer', eid: eid(), mode: 'ura', land: 'pf', d: 5, solvedBy: F, q: { land: 'pf', d: 5, n: 77 }, primes: [7, 11], marks: {}, ...o });
const end = o => ({ type: 'runEnd', eid: eid(), mode: 'ura', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 10, total: 10 }, firstCount: 8, comboMax: 8, ms: 1000, ...o });
const vs = o => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, strength: 'oni', shards: 10, won: true, stars: 3, ms: 1000, ...o });
const fresh = over => ({ ...STATE.newState(at(T0), 'save-1', D), ...over });
const apply = (s, ev, day = T0) => STATE.applyEvent(deepFreeze(s), ev, at(day), D);
const run = (s, evs) => evs.reduce((x, ev) => { const r = apply(x, ev); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
const find = (r, type) => r.rewards.filter(x => x.type === type);
const opened = () => { const s = viaJson(fresh()); for (const land of CORE.LANDS) s.lands[land].open = 5; s.speed.rivals = { 0: { wins: 1, losses: 0, stars: 1 } }; return s; };

// 前の版と今の版に、同じ出来事を流す（ふつうの遊び方だけ）
function normalEvents(seed) {
  const rng = CORE.makeRng(seed), pick = list => list[Math.floor(rng() * list.length)], out = [];
  for (let i = 0; i < 140; i++) {
    const land = pick(CORE.LANDS), stage = 1 + Math.floor(rng() * 8), cleared = rng() < 0.6, day = STATE.addDays(T0, Math.floor(i / 12));
    const o = { eid: `n${seed}:${i}`, xp: { total: Math.floor(rng() * 200) }, firstCount: 5, comboMax: 3, ms: 1000, cleared, stars: 1 + Math.floor(rng() * 3) };
    out.push([pick([
      () => { const q = CORE.genQuestion(land, 1 + Math.floor(rng() * 12), rng, CTX); return { ...o, type: 'answer', mode: pick(['stage', 'trial', 'tower']), land, d: q.d, solvedBy: pick([F, R, S]), q, primes: q.factors || [], card: q.t, marks: { horn: rng() < 0.5 } }; },
      () => ({ ...o, type: 'runEnd', mode: 'stage', land, stage }), () => ({ ...o, type: 'runEnd', mode: 'stage', land, stage: 2, cleared: true }), () => ({ ...o, type: 'runEnd', mode: 'trial', land, stage }),
      () => ({ ...o, type: 'runEnd', mode: 'tower', floor: 3, climb: 1 }), () => ({ ...o, type: 'chest', land, stage, solved: cleared }),
      () => ({ ...o, type: 'speedEnd', mode: 'vs', rival: Math.floor(rng() * 8), strength: pick(['easy', 'normal', 'hard']), shards: 10, won: cleared }), () => ({ ...o, type: 'speedEnd', mode: 'solo', level: stage, shards: 9 }),
      () => ({ ...o, type: 'settings', patch: { sound: pick(['off', 'low']) } })
    ])(), at(day)]);
  }
  return out;
}
const oldDeps = () => ({ tz: 540, core: before('core'), speed: before('speed') });

test('state: ふつうの出来事だけなら、記録もごほうびも前の版と同じ（足したのは、開いた知らせだけ）・tiers は出来ない', { skip }, () => {
  const OLD = before('state'), added = r => r.type === 'unlock' && ['ura', 'speedOni'].includes(r.what), news = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    let a = OLD.newState(at(T0), 'x', oldDeps()), b = STATE.newState(at(T0), 'x', D);
    assert.equal(JSON.stringify(b), JSON.stringify(a));
    for (const [ev, now] of normalEvents(seed)) {
      const x = OLD.applyEvent(a, ev, now, oldDeps()), y = STATE.applyEvent(b, ev, now, D);
      assert.equal(JSON.stringify(y.state), JSON.stringify(x.state), JSON.stringify(ev));
      assert.deepEqual(y.rewards.filter(r => !added(r)), x.rewards);
      y.rewards.filter(added).forEach(r => news.add(r.what));
      a = x.state; b = y.state;
      const { tiers, ...rest } = STATE.summary(b, now, D);
      assert.deepEqual(rest, OLD.summary(a, now, oldDeps()));
      assert.deepEqual([tiers.ura.pf.stars, tiers.oni.pf.plays], [0, 0]);
    }
    // 受入条件: 前の版で作った記録を今の版で読むと、直した所が無い
    const r = STATE.validateState(viaJson(a), D);
    assert.deepEqual([r.ok, r.fixed, 'tiers' in r.state], [true, [], false]);
    assert.equal(JSON.stringify(r.state), JSON.stringify(a));
  }
  assert.deepEqual([...news].sort(), ['speedOni', 'ura']);
});

test('state: tiers を持つ記録を前の版が読んでも、落ちず「直した」扱いにもならない', { skip }, () => {
  const s = run(opened(), [end({}), end({ mode: 'oni', stage: 1 }), vs({})]), r = before('state').validateState(viaJson(s), oldDeps());
  assert.deepEqual([r.ok, r.newer, r.fixed, 'tiers' in r.state], [true, false, [], false]);
});

test('state: ハード・鬼・鬼の対戦では、ふつうの進み・次の行き先・塔・ちから・相手の札・自己ベストが変わらない', () => {
  // 塔が開いていて、ちからの平均が今の階より上（ふつうの回の終わりなら、階が引き上がる記録）
  const base = viaJson(opened());
  base.xp = CORE.totalForLevel(6);
  Object.assign(base.rating, { pf: 7, mul: 7, dl: 7, kj: 7 });
  const kept = s => viaJson([s.lands, s.last, s.tower, s.rating, s.speed]);
  const evs = [
    answer({}), answer({ solvedBy: R }), answer({ solvedBy: S }), answer({ land: 'mul', d: 7, q: CORE.genQuestion('mul', 7, CORE.makeRng(1), CTX) }), answer({ mode: 'oni', d: 12, solvedBy: S, q: { land: 'pf', d: 12, n: 1001 } }),
    ...CORE.LANDS.flatMap(land => [end({ land, stage: 8, stars: 3 }), end({ land, stage: 3, cleared: false, stars: 0 })]), end({ mode: 'oni', stars: 3 }), end({ mode: 'oni', cleared: false }),
    vs({}), vs({ won: false }), vs({ rival: 5 })
  ];
  let s = base;
  for (const ev of evs) { s = run(s, [ev]); assert.deepEqual(kept(s), kept(base), JSON.stringify(ev)); }
  assert.deepEqual(STATE.nextTarget(s, D), STATE.nextTarget(base, D));
  assert.equal(s.speed.rivals[5], undefined, '相手の札を作りもしない');
  assert.ok(run(base, [end({ mode: 'stage' })]).tower.floor > base.tower.floor, 'ふつうの回の終わりなら引き上がる記録だった');
});

test('state: ハードの経験値でレベル5になり 塔が開いた時だけは、塔のはじめの階を ちからに合わせる（ふつうの出来事で開いた時と同じ）', () => {
  const s = viaJson(opened());
  s.xp = CORE.totalForLevel(5) - 1;
  Object.assign(s.rating, { pf: 7, mul: 7, dl: 7, kj: 7 });
  const r = apply(s, end({}));
  assert.ok(find(r, 'unlock').some(u => u.what === 'tower'));
  assert.equal(r.state.tower.floor, CORE.towerStartFloor(7));
});

test('state: 答え。ハードは その段の成績とリベンジに入る・鬼はどちらにも入らない。図鑑と日の数は両方とも入る', () => {
  const ura = run(fresh(), [answer({ solvedBy: R })]), oni = run(fresh(), [answer({ mode: 'oni', d: 12, solvedBy: R, q: { land: 'pf', d: 12, n: 1001 }, primes: [7, 11, 13] })]);
  assert.deepEqual([ura.stats.pf, ura.review.length], [{ 5: { n: 1, first: 0 } }, 1]);
  assert.deepEqual([oni.stats.pf, oni.review], [{}, []]);
  assert.deepEqual([ura.days[T0].solved, oni.days[T0].solved, Object.keys(oni.primes)], [1, 1, ['7', '11', '13']]);
  assert.deepEqual([ura.xp, oni.xp], [0, 0]);
});

test('state: 終わり。★は最大・回数・日の数・連続日数・クエスト（ステージクリア・★3・いっぱつ・ちがう国）・同じ eid は1度だけ', () => {
  let s = opened();
  s = viaJson(run(s, [{ type: 'settings', eid: eid(), patch: { sound: 'low' } }]));
  s.days[T0].quests = { ids: ['stage2', 'star3', 'first10'], prog: {}, done: [], all: false };
  const ev = end({ stars: 3 }), r = apply(s, ev);
  assert.deepEqual(find(r, 'stars'), [{ type: 'stars', tier: 'ura', land: 'pf', stage: 1, stars: 3, best: 3 }]);
  assert.deepEqual([r.rewards[0], find(r, 'chestReady')], [{ type: 'xp', n: 10 }, []]);
  assert.deepEqual(r.state.days[T0].quests.prog, { stage2: 1, star3: 1, first10: 8 });
  assert.deepEqual([r.state.days[T0].plays, r.state.days[T0].lands, r.state.streak.count], [1, ['pf'], 1]);
  assert.equal(apply(r.state, ev).applied, false);
  const more = run(r.state, [end({ stars: 2 }), end({ cleared: false, stars: 0, xp: { total: 99 } }), end({ mode: 'oni', stars: 3 })]);
  assert.deepEqual(STATE.tierStage(more, 'ura', 'pf', 1), { stars: 3, clears: 2, plays: 3 });
  assert.deepEqual(STATE.tierStage(more, 'oni', 'pf', 1), { stars: 3, clears: 1, plays: 1 });
  assert.deepEqual(more.days[T0].quests.done, ['star3', 'stage2', 'first10']);
  assert.equal(run(viaJson(opened()), [end({ cleared: false, xp: { total: 99 } })]).xp, 0, '届かない回は、数を渡しても入らない');
});

test('state: 開く条件と、開いた知らせ', () => {
  let s = fresh();
  assert.deepEqual([STATE.tierOpen(s, 'ura', 'pf'), STATE.tierOpen(s, 'oni', 'pf'), STATE.tierOpen(s, 'oni', 'mul'), STATE.tierOpen(s, 'x', 'pf'), STATE.speedOniOf(s, 0)], [0, 0, 0, 0, { open: false, wins: 0, losses: 0 }]);
  const unlocks = r => find(r, 'unlock').filter(u => ['ura', 'uraStage', 'oni', 'oniStage', 'speedOni'].includes(u.what));
  const step = ev => { const r = apply(s, ev); s = r.state; return unlocks(r); };
  assert.deepEqual(step(end({ mode: 'stage', stage: 1 })), []);
  assert.deepEqual(step(end({ mode: 'stage', stage: 2 })), [{ type: 'unlock', what: 'ura', land: 'pf' }]);
  assert.deepEqual([STATE.tierOpen(s, 'ura', 'pf'), STATE.tierOpen(s, 'ura', 'mul')], [1, 0]);
  assert.deepEqual(step(end({ mode: 'stage', stage: 2 })), []);
  assert.deepEqual(step(end({ mode: 'trial', land: 'mul', stage: 5 })), [], 'ちからだめしでは、知らせは出さない');
  assert.equal(STATE.tierOpen(s, 'ura', 'mul'), 1, '開いてはいる');
  assert.deepEqual(step(end({ stage: 1 })), [{ type: 'unlock', what: 'uraStage', land: 'pf', stage: 2 }]);
  assert.deepEqual([step(end({ stage: 1 })), step(end({ stage: 2, cleared: false }))], [[], []]);
  assert.deepEqual(step(end({ stage: 2 })), [{ type: 'unlock', what: 'uraStage', land: 'pf', stage: 3 }, { type: 'unlock', what: 'oni', land: 'pf' }]);
  assert.deepEqual(step(end({ mode: 'oni', stage: 1 })), [{ type: 'unlock', what: 'oniStage', land: 'pf', stage: 2 }]);
  assert.deepEqual(step(end({ stage: 8 })), [{ type: 'unlock', what: 'uraStage', land: 'pf', stage: 8 }], 'クリアした最大の番号＋1（8まで）');
  assert.deepEqual(step(vs({ strength: 'easy' })), [{ type: 'unlock', what: 'speedOni', rival: 0 }]);
  assert.deepEqual([step(vs({ strength: 'hard' })), STATE.speedOniOf(s, 0).open, STATE.speedOniOf(s, 1).open], [[], true, false]);
  // 森のハードの記録だけが失われても、鬼のクリアがあれば鬼は閉じない
  const lost = viaJson(s);
  for (const st of Object.values(lost.tiers.ura.pf.stages)) st.clears = 0;
  assert.equal(STATE.tierOpen(lost, 'oni', 'pf'), 2);
});

test('state: 鬼の対戦は tiers.speedOni だけに残る・初勝利の50は鬼の初勝利・クエスト「1回 かとう」に入る', () => {
  let s = viaJson(run(opened(), [{ type: 'settings', eid: eid(), patch: { sound: 'low' } }]));
  s.days[T0].quests = { ids: ['speed1', 'tower1', 'lands2'], prog: {}, done: [], all: false };
  const xp = r => (find(r, 'xp')[0] || { n: 0 }).n;
  const lose = apply(s, vs({ won: false })), win = apply(lose.state, vs({})), again = apply(win.state, vs({}));
  assert.deepEqual([xp(lose), xp(win), xp(again)], [0, Math.floor((10 * 6 + 30 + 50) * 1.5), Math.floor((10 * 6 + 30) * 1.5)]);
  assert.deepEqual([STATE.speedOniOf(again.state, 0), again.state.speed.rivals], [{ open: true, wins: 2, losses: 1 }, s.speed.rivals]);
  assert.deepEqual([win.state.days[T0].quests.done, win.state.days[T0].plays, find(win, 'unlock').filter(u => u.what === 'rival')], [['speed1'], 2, []]);
});

test('state: 鬼の対戦は、同じ相手に3回勝った後（4回目の勝ちから）経験値が半分。負け・ほかの相手・ふつうの3つの強さは変わらない', () => {
  assert.equal(STATE.ONI_HALF_WINS, 3);
  const xp = r => (find(r, 'xp')[0] || { n: 0 }).n, full = Math.floor((10 * 6 + 30) * 1.5), got = [];
  let s = opened();
  for (const won of [true, false, true, false, true, false, true, true]) {
    const wins = STATE.speedOniOf(s, 0).wins, r = apply(s, vs({ won }));
    got.push([wins, xp(r)]);
    s = r.state;
  }
  assert.deepEqual(got, [[0, full + 75], [1, 0], [1, full], [2, 0], [2, full], [3, 0], [3, Math.floor(full / 2)], [4, Math.floor(full / 2)]]);
  assert.equal(STATE.summary(s, at(T0), D).tiers.speedOni[0].wins, 5);
  assert.equal(xp(apply(s, vs({ rival: 1 }))), Math.floor((10 * 8 + 30 + 50) * 1.5), 'ほかの相手は満額');
  for (const strength of ['easy', 'normal', 'hard']) assert.equal(xp(apply(s, vs({ strength }))), 10 * 6 + 30, strength);
});

test('state: ハードでまちがえた問題は、リベンジで3回成功しても・まちがえても「ちから」が動かない。ふつうの回からの物は動く', () => {
  for (const mode of ['ura', 'stage']) for (const land of CORE.LANDS) {
    const q = CORE.genQuestion(land, 11, CORE.makeRng(4), CTX);
    let s = run(opened(), [answer({ mode, land, d: 11, solvedBy: R, q })]), day = T0;
    const before = s.rating[land], hard = mode === 'ura', solve = solvedBy => {
      day = STATE.addDays(day, 7);
      const [item] = STATE.reviewDue(s, at(day), D);
      const shown = CORE.questionFromRef(item.q, CORE.makeRng(1), CTX);
      assert.equal(shown.hints, hard && land === 'pf' ? false : undefined, `${mode} ${land}`);
      const r = apply(s, answer({ mode: 'review', land, d: item.d, solvedBy, q: item.q }), day);
      assert.ok(r.applied);
      s = r.state;
      return r;
    };
    if (hard) assert.equal(before, 1, 'ハードの答えそのものでも動かない');
    solve(R);
    assert.deepEqual([s.review.length, s.review[0].step, s.review[0].tier, 'tier' in s.review[0].q], [1, 0, hard ? 'ura' : undefined, false], 'またまちがえても、印は残る');
    solve(F); solve(F);
    const last = solve(F);
    assert.deepEqual([find(last, 'graduate').length, s.review], [1, []], '3回で卒業は、今までどおり');
    if (hard) assert.equal(s.rating[land], before); else assert.ok(s.rating[land] > before);
  }
});

test('state: リベンジの印は、保存して読み直しても残る・知らない値は印なし・ふつうの回でまちがえ直したら外れる・前の版が落としても壊れない', () => {
  const q = CORE.genQuestion('pf', 9, CORE.makeRng(4), CTX), s = run(opened(), [answer({ d: 9, solvedBy: R, q })]), read = x => STATE.validateState(viaJson(x), D);
  assert.deepEqual([read(s).fixed, read(s).state], [[], s]);
  for (const tier of ['oni', '', 1, null, {}]) {
    const odd = viaJson(s);
    odd.review[0].tier = tier;
    assert.deepEqual([read(odd).fixed, read(odd).state.review.length, 'tier' in read(odd).state.review[0]], [[], 1, false]);
  }
  assert.equal('tier' in run(s, [answer({ mode: 'stage', d: 9, solvedBy: R, q })]).review[0], false);
  if (skip) return;
  const old = before('state').validateState(viaJson(s), oldDeps());
  assert.deepEqual([old.ok, old.fixed, old.state.review.length, 'tier' in old.state.review[0]], [true, [], 1, false]);
  assert.deepEqual(read(old.state).fixed, []);
});

test('state: 形の合わないハード・鬼の出来事は、何も変えない', () => {
  const s = deepFreeze(opened());
  for (const ev of [...[...shutLands('oni'), 'x'].flatMap(land => [end({ mode: 'oni', land }), answer({ mode: 'oni', land, q: undefined })]), end({ stage: 9 }), end({ stage: undefined }), end({ land: undefined }), end({ mode: 'oni', stage: 0 }), end({ mode: 'constructor' }),
    answer({ d: 13 }), answer({ solvedBy: R, q: null }), vs({ rival: 8 }), vs({ shards: -1 }), vs({ mode: 'x' })]) {
    const r = apply(s, ev);
    assert.deepEqual([r.applied, r.rewards], [false, []], JSON.stringify(ev));
    assert.equal(r.state, s);
  }
});

test('state: tiers の形。無ければ無いまま・足りない所は黙って埋める・合わない値は既定へ戻して知らせる・2回通しても同じ', () => {
  const read = tiers => STATE.validateState({ ...viaJson(fresh()), tiers }, D);
  assert.equal('tiers' in STATE.validateState(viaJson(fresh()), D).state, false);
  const made = run(opened(), [end({}), vs({})]);
  const same = STATE.validateState(viaJson(made), D);
  assert.deepEqual([same.fixed, JSON.stringify(same.state)], [[], JSON.stringify(made)]);
  for (const part of [{}, { ura: {} }, { ura: { pf: {} } }, { ura: { pf: { stages: { 3: { stars: 2 } } } } }, { speedOni: { 2: {} } }, { oni: { pf: { stages: { 1: { clears: 1 } } } } }]) {
    const r = read(part);
    assert.deepEqual(r.fixed, [], JSON.stringify(part));
    assert.deepEqual(Object.keys(r.state.tiers), ['ura', 'oni', 'speedOni']);
    assert.equal(JSON.stringify(STATE.validateState(viaJson(r.state), D).state), JSON.stringify(r.state));
  }
  assert.deepEqual(read({ speedOni: { 2: { wins: 1, losses: 0 } }, oni: {}, ura: { kj: {}, pf: {} } }).state.tiers, read({ ura: { pf: {}, kj: {} }, oni: {}, speedOni: { 2: { losses: 0, wins: 1 } } }).state.tiers);
  const bad = read({ ura: { pf: { stages: { 1: { stars: 4, clears: -1, plays: 1 }, 2: 'x' } }, mul: 7 }, oni: null, speedOni: { 8: { wins: 1 }, 1: { wins: 'a', losses: 2 } } });
  assert.deepEqual(bad.fixed.sort(), ['tiers.oni', 'tiers.speedOni.1.wins', 'tiers.speedOni.8', 'tiers.ura.mul', 'tiers.ura.pf.1.clears', 'tiers.ura.pf.1.stars', 'tiers.ura.pf.2'].sort());
  assert.deepEqual([bad.state.tiers.ura.pf.stages[1], bad.state.tiers.speedOni], [{ stars: 0, clears: 0, plays: 1 }, { 1: { wins: 0, losses: 2 } }]);
  for (const broken of [null, 7, [], 'x']) { const r = read(broken); assert.deepEqual([r.ok, r.fixed, 'tiers' in r.state], [true, ['tiers'], false]); }
});

test('state: summary に、ハード・鬼の★の合計・開いている所・回数', () => {
  const s = run(opened(), [end({ stars: 3 }), end({ stage: 2 }), end({ mode: 'oni', stars: 3 }), end({ mode: 'oni', cleared: false }), vs({})]), { tiers } = STATE.summary(s, at(T0), D);
  assert.deepEqual(tiers.ura.pf, { open: 3, stars: 5, starsMax: 24, cleared: 2, clears: 2, plays: 2 });
  assert.deepEqual([Object.keys(tiers.oni), tiers.oni.pf], [CORE.MODE_TABLE.oni.lands, { open: 2, stars: 3, starsMax: 24, cleared: 1, clears: 1, plays: 2 }]);
  assert.deepEqual([tiers.ura.kj.open, tiers.speedOni.length, tiers.speedOni[0]], [1, 8, { open: true, wins: 1, losses: 0 }]);
});

test('state: 実物の通し。core の回の結果をそのまま渡す（ハード・鬼のクリアと、届かない回）', () => {
  const rng = CORE.makeRng(99);
  let s = opened();
  for (const [params, outs] of [[{ mode: 'ura', land: 'kj', stage: 1 }, times(10, F)], [{ mode: 'ura', land: 'pf', stage: 2 }, times(10, F)], [{ mode: 'ura', land: 'mul', stage: 1 }, times(6, R)], [{ mode: 'oni', land: 'pf', stage: 1 }, times(7, F)], [{ mode: 'oni', land: 'pf', stage: 1 }, [S, ...times(6, F)]]]) {
    const id = eid(), xp = s.xp, r = play(params, outs, rng), sum = CORE.runSummary(r);
    r.results.forEach((x, i) => { s = run(s, [{ type: 'answer', eid: `${id}:${i + 1}`, mode: params.mode, land: x.q.land, d: x.d, solvedBy: x.solvedBy, q: CORE.questionRef(x.q), primes: x.q.factors || [], kira: x.kira, card: x.q.t || null, marks: {} }]); });
    const out = apply(s, { type: 'runEnd', eid: `${id}:end`, ...params, cleared: sum.cleared, stars: sum.stars, climb: sum.climb, xp: sum.xp, firstCount: sum.firstCount, comboMax: sum.comboMax, ms: 5 });
    assert.equal(out.applied, true);
    assert.equal(find(out, 'xp').reduce((n, x) => n + x.n, 0), sum.xp.total);
    assert.equal(sum.cleared, sum.xp.total > 0);
    assert.ok(out.state.xp >= xp + sum.xp.total);
    s = out.state;
    assert.deepEqual(STATE.validateState(viaJson(s), D).fixed, []);
  }
  assert.ok(s.review.every(x => x.land === 'mul'), '鬼のまちがいは、リベンジに入らない');
});

/* ---------- 保存 ---------- */
test('state: keepTiers は、tiers が無く・同じ記録で・経験値が同じか多い時だけ戻す。混ぜない', () => {
  const mine = run(opened(), [end({})]), { tiers, ...bare } = mine;
  assert.deepEqual(STATE.keepTiers(bare, mine), mine);
  assert.notEqual(STATE.keepTiers(bare, mine).tiers, mine.tiers, '写して返す');
  for (const [incoming, from] of [[{ ...bare, saveId: 'y' }, mine], [{ ...bare, xp: mine.xp - 1 }, mine], [bare, bare], [bare, null], [run(opened(), [vs({})]), mine]]) assert.equal(STATE.keepTiers(incoming, from), incoming);
});

const MAIN = 'adv_state_v1';
let ids = 0;
const tab = storage => { const s = STORE.create({ tz: 540, newId: () => 'save-' + (++ids) }); s.first = s.open({ storage, now: at(T0) }); return s; };
const oldTab = storage => { const s = before('store').create({ ...oldDeps(), state: before('state') }); s.first = s.open({ storage, now: at(T0) }); return s; };
const saved = st => JSON.parse(st.getItem(MAIN));
const gain = () => end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 });
const good = r => { assert.deepEqual([r.ok, r.problem], [true, null]); return r; };

test('store: 前の版の窓が tiers を消しても、開いている窓・開き直した窓から戻り、次の保存で本体にも戻る', { skip }, () => {
  for (const how of ['知らせを受けた', '知らせより先に保存した', '開き直した']) for (const oldSaves of how === '開き直した' ? [1] : [1, 3]) {
    const st = STORE.memoryStorage(), a = tab(st);
    good(a.commit(end({ stars: 3 }), at(T0)));
    const want = viaJson(a.get().tiers), old = oldTab(st);
    for (let i = 0; i < oldSaves; i++) good(old.commit(gain(), at(T0)));
    assert.equal('tiers' in saved(st), false, '前の版は、知らない項目を捨てる');
    const now = how === '開き直した' ? tab(st) : a;
    if (how === '知らせを受けた') assert.deepEqual([a.externalChange(MAIN).problem, a.get().tiers], [null, want]);
    if (how === '開き直した') assert.deepEqual([now.first.status, now.first.fixed, now.get().tiers], ['ok', [], want]);
    good(now.commit(gain(), at(T0)));
    assert.deepEqual(saved(st).tiers, want, how);
    assert.equal(saved(st).days[T0].plays, oldSaves + 2, 'ほかの分は、消えも増えもしない');
  }
});

const TIERS = 'adv_tiers_v1';
test('store: 前の版の窓が2回・3回保存して、控え（bak）からも消えた後でも、開き直すと鬼の記録が残る', { skip }, () => {
  for (const oldSaves of [2, 3]) for (const day of [T0, '2026-12-26']) {
    const st = STORE.memoryStorage(), a = tab(st);
    good(a.commit(end({ mode: 'oni', stage: 1 }), at(T0)));
    good(a.commit(end({ mode: 'oni', stage: 2 }), at(T0)));
    const want = viaJson(a.get().tiers), old = oldTab(st);
    for (let i = 0; i < oldSaves; i++) good(old.commit(gain(), at(day)));
    assert.equal(['', '_bak'].some(k => 'tiers' in JSON.parse(st.getItem(MAIN + k))), false);
    const now = tab(st);
    assert.deepEqual([now.first.status, now.first.fixed, now.get().tiers], ['ok', [], want]);
    good(now.commit(gain(), at(day)));
    assert.deepEqual(saved(st).tiers, want);
  }
});

test('store: 戻すのは、いちばん進んだ分。その日の始めの古い控えや、知らせを受けていない窓の古い分では戻さない', { skip }, () => {
  const st = STORE.memoryStorage(), a = tab(st);
  good(a.commit(end({ mode: 'oni', stage: 1 }), at(T0)));
  const next = '2026-12-26';
  good(a.commit(gain(), at(next)));   // その日の控え（day）に、鬼の1だけの記録が入る
  const b = tab(st);
  good(b.commit(end({ mode: 'oni', stage: 2 }), at(next)));
  const want = viaJson(b.get().tiers), old = oldTab(st);
  for (let i = 0; i < 3; i++) good(old.commit(gain(), at(next)));
  assert.deepEqual(tab(st).get().tiers, want);
  good(a.commit(gain(), at(next)));   // a は、鬼の2を知らない
  assert.deepEqual([saved(st).tiers, JSON.parse(st.getItem(TIERS)).tiers], [want, want]);
});

test('store: ハード・鬼の控えは、最初から で消え、別の記録には使わない。壊れていれば知らせ、書けなくても遊べる', { skip }, () => {
  const st = STORE.memoryStorage(), a = tab(st);
  good(a.commit(gain(), at(T0)));
  assert.equal(st.getItem(TIERS), null, 'ハード・鬼を遊ぶまでは作らない');
  good(a.commit(end({ mode: 'oni' }), at(T0)));
  const box = st.getItem(TIERS), old = oldTab(st);
  assert.deepEqual(JSON.parse(box), { saveId: a.get().saveId, xp: a.get().xp, tiers: a.get().tiers });
  for (let i = 0; i < 2; i++) good(old.commit(gain(), at(T0)));
  for (const broken of ['{こわれた', 'null', '{}', JSON.stringify({ ...JSON.parse(box), tiers: 5 })]) {
    st.setItem(TIERS, broken);
    const { first } = tab(st);
    assert.deepEqual([first.status, first.fixed, 'tiers' in first.state], ['ok', ['tiers'], false], broken);
  }
  st.setItem(TIERS, box);
  assert.ok(tab(st).get().tiers);
  // 書けない時は、本体は保存できていて backup だけ false
  const { setItem } = st, c = tab(st);
  st.setItem = (k, v) => { if (k === TIERS) throw new Error('いっぱい'); setItem.call(st, k, v); };
  assert.deepEqual([good(c.commit(end({ mode: 'oni', stage: 2 }), at(T0))).backup, saved(st).tiers.oni.pf.stages[2].clears], [false, 1]);
  st.setItem = setItem;
  // 最初から
  good(c.replace(STATE.newState(at(T0), 'x', D), at(T0), 'reset'));
  assert.equal(st.getItem(TIERS), null);
  st.setItem(TIERS, box);   // 消せずに残っていても、番号の違う控えは使わない
  good(c.commit(gain(), at(T0)));
  assert.deepEqual(['tiers' in c.get(), 'tiers' in tab(st).get(), tab(st).first.fixed], [false, false, []]);
});

test('store: 読めないハード・鬼の控えは、1回だけ知らせて退避する。退避できない時は残して遊べる。読める控えは消えない', () => {
  const start = () => { const st = STORE.memoryStorage(); good(tab(st).commit(gain(), at(T0))); return st; };
  const put = Array.from({ length: 20 }, (_, i) => i), moved = st => put.map(i => st.key(i)).filter(k => k && k.startsWith(TIERS + '_corrupt_')).map(k => st.getItem(k));
  for (const text of ['{x', 'null', '[]', '', JSON.stringify({ saveId: 'a', xp: 0, tiers: 'x' })]) {
    const st = start(), main = st.getItem(MAIN);
    st.setItem(TIERS, text);
    assert.deepEqual(tab(st).first.fixed, ['tiers'], text);
    assert.deepEqual([st.getItem(TIERS), moved(st), st.getItem(MAIN)], [null, [text], main]);
    const again = tab(st);
    assert.deepEqual([again.first.status, again.first.fixed], ['ok', []], text);
    good(again.commit(end({ mode: 'oni' }), at(T0)));
    assert.deepEqual(JSON.parse(st.getItem(TIERS)).tiers, again.get().tiers, '片づけた後も、控えは普通に作れる');

    const full = start(), { setItem } = full;
    full.setItem(TIERS, text);
    full.setItem = () => { throw new Error('いっぱい'); };
    const stuck = tab(full);
    assert.deepEqual([stuck.first.status, stuck.first.fixed, full.getItem(TIERS)], ['ok', ['tiers'], text]);
    full.setItem = setItem;
    good(stuck.commit(gain(), at(T0)));
  }
  // 読める控えは、別の記録の物・今より経験値の多い物でも そのまま
  const st = start(), { saveId } = tab(st).get(), { tiers } = run(opened(), [end({ mode: 'oni' })]);
  for (const box of [{ saveId: 'other', xp: 0, tiers }, { saveId, xp: 99999, tiers }, { saveId, xp: 0, tiers }]) {
    const text = JSON.stringify(box);
    st.setItem(TIERS, text);
    assert.deepEqual([tab(st).first.fixed, st.getItem(TIERS), 'tiers' in tab(st).get()], [[], text, box.saveId === saveId && box.xp === 0]);
  }
});

test('store: tiers のある記録を取り込んだ直後に、前の版の窓が2回保存しても残る', { skip }, () => {
  const st = STORE.memoryStorage(), a = tab(st);
  good(a.replace(run(opened(), [end({ mode: 'oni' })]), at(T0), 'import'));
  const want = viaJson(a.get().tiers), old = oldTab(st);
  for (let i = 0; i < 2; i++) good(old.commit(gain(), at(T0)));
  assert.deepEqual(tab(st).get().tiers, want);
});

test('store: 最初から・入れかえ・取り込みの後は、前の tiers を戻さない', () => {
  for (const why of ['reset', 'import', 'restore']) {
    const st = STORE.memoryStorage(), a = tab(st), b = tab(st);
    good(a.commit(end({}), at(T0)));
    b.externalChange(MAIN);
    good(a.replace(STATE.newState(at(T0), 'x', D), at(T0), why));
    assert.equal('tiers' in a.get(), false);
    assert.equal(b.externalChange(MAIN).problem, 'conflict');
    good(a.commit(gain(), at(T0)));
    good(b.commit(gain(), at(T0)));
    assert.deepEqual(['tiers' in saved(st), 'tiers' in b.get(), 'tiers' in tab(st).get()], [false, false, false], why);
  }
});

test('store: tiers つきの記録も、書き出し・読み込み・控えから戻す で同じ物になる', () => {
  const st = STORE.memoryStorage(), a = tab(st);
  good(a.commit(end({ stars: 3 }), at(T0)));
  good(a.commit(vs({}), at(T0)));
  const { tiers } = a.get(), text = a.exportText();
  assert.deepEqual([tab(st).first.fixed, a.importCheck(text).state], [[], a.get()]);
  good(a.replace(STATE.newState(at(T0), 'x', D), at(T0), 'reset'));
  good(a.restoreFrom('prev', at(T0)));
  assert.deepEqual(a.get().tiers, tiers);
});

test('前の版が、ハード・鬼の やりかけを読んでも、始められず・落ちない', { skip }, () => {
  const OLD = before('core');
  for (const params of [{ mode: 'ura', land: 'pf', stage: 1 }, { mode: 'oni', land: 'pf', stage: 1 }]) {
    const st = STORE.memoryStorage(), a = tab(st), run = CORE.runNextQuestion(play(params, [F, R], CORE.makeRng(1)), CORE.makeRng(2), CTX);
    a.session.set({ runId: 'r', mode: params.mode, params, run, seq: 2, tally: {} });
    const old = oldTab(st);
    assert.equal(old.session.get().mode, params.mode);
    assert.equal(OLD.runSummary(old.session.get().run).done, true, '問題の数が 0 の、終わった回に見える');
    assert.equal(old.commit(end(params), at(T0)).applied, false, '終わりを送られても、記録は受けない');
    assert.equal(OLD.runNextQuestion(old.session.get().run, OLD.makeRng(1), CTX).results.length, 2);
    assert.throws(() => OLD.startRun(params));
    good(old.commit(gain(), at(T0)));
  }
});
