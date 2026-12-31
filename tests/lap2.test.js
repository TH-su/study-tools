'use strict';
// 裏モード（mode 'lap2'。内部の 'ura' はハードの事で、別の物）の試験。記録・端末の控え・クラウド保存・core の決まりをまとめて見る。
// 前の版（9d39497）は before-lap2.js が git から読む。クラウドの受け口は、本物の gas/adventure-sync.js の判定（judge_）を使う偽物で、外へは通信しない。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-lap2.js');

const { LANDS } = CORE, STAGES = [1, 2, 3, 4, 5, 6, 7, 8];
const viaJson = v => JSON.parse(JSON.stringify(v));
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const D = { tz: 540 }, T0 = '2026-12-28', at = day => Date.parse(day + 'T03:00:00Z');   // 日本時間の昼
let no = 0;
const eid = () => 'l' + (++no);
const fresh = () => STATE.newState(at(T0), 'x', D);
const apply = (s, ev) => STATE.applyEvent(s, ev, at(T0), D);
const runAll = (s, events) => events.reduce((x, ev) => { const r = apply(x, ev); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
const end = over => ({ type: 'runEnd', eid: eid(), mode: 'lap2', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 6, comboMax: 6, ms: 1000, ...over });
const missed = over => end({ cleared: false, stars: 0, xp: { total: 0 }, ...over });
const gain = () => end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 });
const duel = strength => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, strength, shards: 10, won: true, stars: 2, ms: 60000 });
const everyLand = () => LANDS.map((land, i) => end({ land, stars: 3 - i % 2 })).concat(LANDS.map(land => missed({ land, stage: 2 })));
const oldDeps = () => ({ tz: 540, state: before('state'), core: before('core'), speed: before('speed') });

/* ---------- 記録 ---------- */
// 前は「どの国も最初から1面が開いている」だった。裏（ハード）は、その国のハードのボスをクリアすると開く形に変わったので、最初は 0（開く条件の中身は lapopen.test.js）
test('記録: 裏は、どの国も最初は閉じていて、項目は最初の裏の終わりまで無い。クリアすると次の面が開き、ほかの記録は動かない', () => {
  let s = fresh();
  for (const land of LANDS) assert.equal(STATE.tierOpen(s, 'lap2', land), 0, land);
  assert.equal(STATE.tierOpen(s, 'lap2', 'x'), 0);
  assert.deepEqual(STATE.summary(s, at(T0), D).tiers.lap2, Object.fromEntries(LANDS.map(land => [land, { open: 0, stars: 0, starsMax: 24, cleared: 0, clears: 0, plays: 0 }])));
  assert.equal('tiers' in s, false);
  for (const land of LANDS) {
    const was = s, r = apply(s, end({ land, stars: 3 }));
    s = r.state;
    assert.deepEqual(r.rewards.filter(x => x.type === 'unlock' && !['speed', 'trial', 'tower', 'solo'].includes(x.what)), [{ type: 'unlock', what: 'lap2Stage', land, stage: 2 }], land);
    assert.deepEqual(r.rewards.find(x => x.type === 'stars'), { type: 'stars', tier: 'lap2', land, stage: 1, stars: 3, best: 3 });
    assert.deepEqual([STATE.tierStage(s, 'lap2', land, 1), STATE.tierOpen(s, 'lap2', land)], [{ stars: 3, clears: 1, plays: 1 }, 2]);
    assert.deepEqual([s.lands, s.rating, s.stats, s.review, s.last], [was.lands, was.rating, was.stats, was.review, was.last], land);
  }
  assert.deepEqual([Object.keys(s.tiers), Object.keys(s.tiers.lap2)], [['ura', 'oni', 'speedOni', 'lap2'], LANDS]);
  s = runAll(s, STAGES.map(stage => end({ land: 'kj', stage })));
  assert.equal(STATE.tierOpen(s, 'lap2', 'kj'), 8);
  for (const bad of [end({ land: 'x' }), end({ stage: 9 }), end({ stage: undefined })]) assert.equal(apply(s, bad).applied, false);
  const again = STATE.validateState(viaJson(s), D);
  assert.deepEqual([again.fixed, JSON.stringify(again.state)], [[], JSON.stringify(s)]);
});

// 裏の問題にキラは立たない（下の「キラ:」の試験）。ここで kira: true を渡すのは、前の版の やりかけなどから届いた時も、記録の側で残さない事を見るため
test('記録: 裏の答えは日の問題数だけに入る。段の成績・ちから・リベンジ・図鑑・ことわざの札・印には入らない', () => {
  for (const land of LANDS) for (const solvedBy of ['first', 'retry', 'shown']) {
    const s = fresh(), q = CORE.genQuestion(land, 6, CORE.makeRng(3), { kotowaza: KOTOWAZA });
    const r = apply(s, { type: 'answer', eid: eid(), mode: 'lap2', land, d: 6, solvedBy, q, primes: q.factors || [], kira: true, card: q.t || null, marks: { horn: true } });
    assert.deepEqual([r.applied, r.rewards], [true, []], land + solvedBy);
    for (const k of ['stats', 'rating', 'review', 'primes', 'marks', 'cards', 'xp']) assert.deepEqual(r.state[k], s[k], land + solvedBy + k);
    assert.equal(r.state.days[T0].solved, 1);
  }
});

test('記録: 形。足りない所は黙って埋め、合わない値は既定へ戻す。まるごと合わない時は項目を作らない（空で埋めると、控えから戻せない）', () => {
  const s = runAll(fresh(), [end({ mode: 'ura' })]), readLap = lap2 => STATE.validateState({ ...viaJson(s), tiers: { ...viaJson(s.tiers), lap2 } }, D);
  for (const ok of [{}, { mul: {} }, { kj: { stages: { 2: { clears: 1 } } } }]) {
    const r = readLap(ok);
    assert.deepEqual([r.fixed, LANDS.map(land => Object.keys(r.state.tiers.lap2[land].stages).length)], [[], [8, 8, 8, 8]]);
  }
  assert.deepEqual(readLap({ dl: { stages: { 1: { stars: 4, plays: 1 } } } }).fixed, ['tiers.lap2.dl.1.stars']);
  for (const broken of [null, 5, 'x', []]) { const r = readLap(broken); assert.deepEqual([r.ok, r.fixed, 'lap2' in r.state.tiers], [true, ['tiers.lap2'], false]); }
  assert.equal('lap2' in s.tiers, false, 'ハードを遊んだだけでは、裏の項目はできない');
});

test('記録: 裏を遊んでいない間は、前の版と1文字も同じ記録・知らせ・指紋。神の記録の形も同じ。summary で増えるのは tiers.lap2（と、その後の版の tiers.zkami・lapPlain・lapOni）だけ', { skip }, () => {
  const OLD = before('state'), deps = oldDeps(), rng = CORE.makeRng(20261229), pick = list => list[Math.floor(rng() * list.length)];
  const landOf = mode => (['oni', 'kami'].includes(mode) ? 'pf' : pick(LANDS));
  const make = [
    () => { const mode = pick(['stage', 'ura', 'oni', 'kami', 'trial', 'tower', 'review', 'chest']), land = landOf(mode), d = 1 + Math.floor(rng() * 12), q = CORE.genQuestion(land, d, CORE.makeRng(++no), { kotowaza: KOTOWAZA }); return { type: 'answer', eid: eid(), mode, land, d, solvedBy: pick(['first', 'retry', 'shown']), q, primes: q.factors, kira: rng() < 0.2, marks: { horn: true }, card: q.t }; },
    () => { const mode = pick(['stage', 'ura', 'oni', 'kami', 'trial', 'tower', 'review']), cleared = rng() < 0.7; return end({ mode, land: landOf(mode), stage: 1 + Math.floor(rng() * 8), floor: 3, cleared, stars: cleared ? 1 + Math.floor(rng() * 3) : 0, xp: { total: cleared ? 40 : 0 } }); },
    () => ({ ...duel(pick(['easy', 'hard', 'oni', 'kami', 'zettai'])), rival: Math.floor(rng() * 8), won: rng() < 0.6 }),
    () => ({ type: 'chest', eid: eid(), land: pick(LANDS), stage: 1 + Math.floor(rng() * 8), solved: rng() < 0.5, xp: { total: 30 } })
  ];
  let a = OLD.newState(at(T0), 'x', deps), b = fresh();
  for (let i = 0; i < 500; i++) {
    const ev = pick(make)(), now = at(T0) + Math.floor(i / 40) * 86400000, x = OLD.applyEvent(a, ev, now, deps), y = STATE.applyEvent(b, ev, now, D);
    // 後の版で増えた知らせは2つだけ: 神のクリアで「絶対神が ひらいた」と、ハードのボスの初めてのクリアで「裏（ハード）が ひらいた」（裏の開く条件を足したため）。比べる時にだけ除き、出るべき時に出ている事をここで確かめる
    const isNew = r => r.type === 'unlock' && ['zkami', 'lap2'].includes(r.what), beaten = ev.type === 'runEnd' && ev.mode === 'ura' && ev.stage === 8 && ev.cleared && !STATE.tierStage(b, 'ura', ev.land, 8).clears, opened = ev.mode === 'kami' && !STATE.tierOpen(b, 'zkami', 'pf') && STATE.tierOpen(y.state, 'zkami', 'pf') > 0;
    assert.deepEqual(y.rewards.filter(isNew), opened ? [{ type: 'unlock', what: 'zkami', land: 'pf' }] : beaten ? [{ type: 'unlock', what: 'lap2', land: ev.land }] : []);
    assert.equal(JSON.stringify({ ...y, rewards: y.rewards.filter(r => !isNew(r)) }), JSON.stringify(x), JSON.stringify(ev));
    a = x.state; b = y.state;
    if (i % 25) continue;
    assert.equal(SYNC.fingerprint(b), before('sync').fingerprint(a, deps));
    const now2 = STATE.summary(b, now, D), { lap2, zkami, lapPlain, lapOni, ...tiers } = now2.tiers;
    assert.deepEqual({ ...now2, tiers }, OLD.summary(a, now, deps));
    assert.equal(JSON.stringify(STATE.validateState(viaJson(b), D)), JSON.stringify(OLD.validateState(viaJson(a), deps)));
  }
  assert.deepEqual([Object.keys(b.tiers), Object.keys(b.tiers.kami)], [['ura', 'oni', 'speedOni', 'kami', 'speedKami', 'speedZettai'], ['pf']]);
});

/* ---------- 端末の控え ---------- */
const MAIN = 'adv_state_v1', V1 = 'adv_tiers_v1', V4 = 'adv_tiers_v4';
let ids = 0;
const tab = st => { const s = STORE.create({ tz: 540, newId: () => 'save-' + (++ids) }); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const oldTab = st => { const s = before('store').create(oldDeps()); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const good = r => { assert.deepEqual([r.ok, r.problem, r.applied], [true, null, true]); return r; };
const saved = (st, key = MAIN) => JSON.parse(st.getItem(key));

test('控え: 裏を遊ぶまでは新しい控えを作らない。前の版の窓が保存して裏を消しても、4つの国の分が全部戻る', { skip }, () => {
  for (const times of [1, 3]) for (const reopened of [true, false]) {
    const st = STORE.memoryStorage(), a = tab(st);
    good(a.commit(end({ mode: 'ura' }), at(T0)));
    assert.equal(st.getItem(V4), null);
    for (const ev of everyLand()) good(a.commit(ev, at(T0)));
    const want = viaJson(a.get().tiers.lap2);
    assert.deepEqual(saved(st, V4), { saveId: a.get().saveId, xp: a.get().xp, tiers: a.get().tiers });
    const old = oldTab(st);
    assert.equal(old.first.status, 'ok');
    for (let i = 0; i < times; i++) good(old.commit(end({ mode: 'ura', land: 'mul', stage: 1 + i }), at(T0)));
    assert.deepEqual([MAIN, V1].map(k => 'lap2' in saved(st, k).tiers), [false, false], '前の版は、本体からも前の控えからも消す');
    const now = reopened ? tab(st) : a;
    good(now.commit(gain(), at(T0)));
    assert.deepEqual([saved(st).tiers.lap2, saved(st).tiers.ura.mul.stages[times].clears], [want, 1], '前の版で遊んだハードの分も残る');
  }
});

/* ---------- クラウド保存 ---------- */
const G = vm.createContext({});
vm.runInContext(read('gas/adventure-sync.js'), G);
const TOKEN = 'kakuu-no-aikotoba-0123456789', PLACE = 'https://script.google.com/macros/s/KAKUU_noBasho-1/exec';
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };
// 偽の受け口と、手で進める時計。答えは本物の judge_ が決める
function makeCloud() {
  const c = { cur: G.blank_(), now: at(T0), timers: [], shapes: [] };
  c.state = () => JSON.parse(c.cur.text);
  c.fetch = async (url, init) => {
    const body = JSON.parse(init.body), r = G.judge_(c.cur, body, TOKEN);
    if (r.next) { c.cur = r.next; c.shapes.push(body.shape); }
    const text = JSON.stringify(r.out);
    return { json: async () => JSON.parse(text) };
  };
  c.pass = async ms => {
    const until = c.now + ms;
    for (await settle(); ; await settle()) {
      const due = c.timers.filter(t => t.at <= until).sort((x, y) => x.at - y.at)[0];
      if (!due) break;
      c.now = Math.max(c.now, due.at);
      c.timers = c.timers.filter(t => t !== due);
      due.f();
    }
    c.now = until;
  };
  return c;
}
async function device(c, { old = false, storage = STORE.memoryStorage() } = {}) {
  const d = { storage, adopts: [] }, deps = old ? oldDeps() : { tz: 540 };
  storage.setItem('advcfg_sync', JSON.stringify({ u: PLACE, t: TOKEN }));
  d.store = (old ? before('store') : STORE).create({ ...deps, newId: () => 'save-' + (++ids) });
  d.store.open({ storage, now: c.now });
  d.sync = (old ? before('sync') : SYNC).create({
    store: d.store, state: old ? before('state') : STATE, core: old ? before('core') : CORE, storage, now: () => c.now, fetch: c.fetch, random: () => ((++ids * 7919) % 1000) / 1000,
    setTimeout: (f, ms) => { const t = { f, at: c.now + ms }; c.timers.push(t); return t; }, clearTimeout: t => { c.timers = c.timers.filter(x => x !== t); }, onAdopt: kind => d.adopts.push(kind)
  });
  d.put = async (...events) => { for (const ev of events) good(d.store.commit(ev, c.now)); d.sync.touch(); await c.pass(5000); return d; };
  d.kind = () => d.sync.status().kind;
  d.tiers = () => d.store.get().tiers;
  d.again = o => device(c, { ...o, storage });
  d.sync.boot(); await settle();
  return d;
}

test('クラウド: 裏の記録がもう1台へ届く。前の版（shape 3）の端末は書けず、記録を消せない', { skip }, async () => {
  const c = makeCloud(), a = await device(c);
  await a.put(...everyLand());
  assert.deepEqual([SYNC.SHAPE, a.kind(), c.cur.shape, c.state().tiers], [6, 'ok', 6, a.tiers()]);
  const b = await device(c);
  assert.deepEqual([b.kind(), b.tiers()], ['ok', viaJson(a.tiers())]);
  const old = await a.again({ old: true }), text = c.cur.text;
  assert.equal(old.kind(), 'newer');
  await old.put(end({ mode: 'ura' })); old.sync.flush(); await c.pass(5000);
  assert.equal(c.cur.text, text);
});

test('クラウド: 前の版が進めた記録（shape 3）を聞かずに取り込んでも、4つの国の裏の記録が残り、1回だけ送る。shape 4 の記録には載せない', { skip }, async () => {
  for (const shape of [3, 4]) {
    const c = makeCloud(), old = await device(c, { old: true });
    await old.put(end({ mode: 'ura' }));
    assert.deepEqual([old.kind(), c.cur.shape], ['ok', 3]);
    const mine = runAll(old.store.get(), everyLand());
    old.storage.setItem(V4, JSON.stringify({ saveId: mine.saveId, xp: old.store.get().xp, tiers: mine.tiers }));
    const other = await device(c, { old: true }); await other.put(gain());
    c.cur = { ...c.cur, shape };
    const n = c.shapes.length, a = await old.again();
    assert.deepEqual([a.adopts, a.tiers().lap2], [['boot'], shape === 3 ? mine.tiers.lap2 : undefined]);
    await c.pass(65000);
    assert.deepEqual([a.kind(), c.shapes.length - n, c.state().tiers.lap2], ['ok', shape === 3 ? 1 : 0, shape === 3 ? viaJson(mine.tiers.lap2) : undefined]);
  }
});

/* ---------- core の決まり ---------- */
const CTX = { kotowaza: KOTOWAZA };
const rule = (mode, land, stage, level) => CORE.stageRule({ mode, land, stage, level });
const bindsOf = (land, stage) => Object.keys((rule('lap2', land, stage) || {}).binds || {}).sort().join('+');
const start = (land, stage, level, seed = 7) => CORE.runNextQuestion(CORE.startRun({ mode: 'lap2', land, stage, level }), CORE.makeRng(seed), CTX);
// 結果 outcomes の順に答えて進めた回。途中で終わったら、そこで止める。1問ごとに JSON にして戻す（保存して読み直した時と同じ道）
function play(params, outcomes, seed = 7) {
  const rng = CORE.makeRng(seed);
  let run = CORE.startRun(params);
  for (const solvedBy of outcomes) {
    if (CORE.runSummary(run).done) break;
    run = viaJson(CORE.runNextQuestion(run, rng, CTX));
    run = viaJson(CORE.runAnswer(run, { solvedBy }));
  }
  return run;
}

const SPARE = { pf: { 7: 2, 8: 1 }, mul: { 7: 0, 8: 0 }, dl: { 7: 0, 8: 0 }, kj: { 7: 0, 8: 0 } };   // 7面とボスで、落としてよい数
const URA_STEPS = stage => rule('ura', 'pf', stage).ds, lapSteps = (land, stage) => (land === 'pf' ? URA_STEPS(stage) : [null, [7], [8], [9], [10], [11], [11, 12], [12], [12]][stage]);
const isEarly = (land, stage) => land !== 'pf' && stage <= 3;   // 問題がふえる面
test('決まり: 問題数はハードと同じ（森のほかの1〜3面は2問多く、落としてよいのは1問）。森のほかは、2つ上の面の段の問題（6面は、ハード6面と同じ段を入れない）で、4面からは全部いっぱつが要る。しばりと、7面・ボスで落としてよい数は表どおり', () => {
  const want = land => STAGES.map(stage => (land !== 'pf' ? (stage < 7 ? 'nohint' : 'nohint+once') : stage < 4 ? 'blind' : stage < 7 ? 'blind+nolist' : 'blind+nolist+once'));
  for (const land of LANDS) {
    assert.deepEqual(STAGES.map(stage => bindsOf(land, stage)), want(land), land);
    for (const stage of STAGES) for (const level of [1, 10, 45]) {
      const { binds, needFirst, maxShown, shields, ds, ...lap } = rule('lap2', land, stage, level), { needFirst: hardNeed, maxShown: hardShown, shields: hardShields, ds: hardDs, ...hard } = rule('ura', land, stage, level);
      assert.deepEqual(lap, isEarly(land, stage) ? { ...hard, total: { mul: 8, dl: 8, kj: 12 }[land] } : hard, land + stage);
      assert.deepEqual(ds, lapSteps(land, stage), land + stage);
      // 7面と8面は、画面に出す「要る いっぱつ」と落としてよい数を足すと、問題数になる。ボスのまもりは、相棒のちから（レベル）で変わらない
      const spare = stage < 7 ? null : SPARE[land][stage];
      assert.deepEqual([needFirst, maxShown, shields], stage < 7 ? [land === 'pf' ? hardNeed : isEarly(land, stage) ? { mul: 7, dl: 7, kj: 11 }[land] : hard.total, hardShown, hardShields] : [hard.total - spare, spare, stage === 8 ? spare + 1 : null], land + stage);
    }
  }
  assert.equal('binds' in rule('ura', 'pf', 8), false, 'しばりの無い遊び方には、項目が無い');
  for (const bad of [['x', 1], ['pf', 9], ['pf', 0]]) assert.equal(rule('lap2', ...bad), null);
});

test('問題: 森は、ハードと同じ段の問題（数の決まりは下の「同じ素数を2回以上」の試験）。ほかの国は、2つ上の面のハードの問題（6面からは いちばん上の段まで）。先出しのヒントは無い', () => {
  for (const land of LANDS) for (const stage of STAGES) for (let seed = 1; seed <= 20; seed++) {
    const make = (mode, at) => CORE.runNextQuestion(CORE.startRun({ mode, land, stage: at }), CORE.makeRng(seed), CTX), lap = make('lap2', stage);
    const { blind, nolist, nohint, once, ...q } = lap.q;
    if (land === 'pf') assert.deepEqual([Object.keys(q), q.hints, q.keys, rule('ura', land, stage).ds.includes(q.d)], [Object.keys(make('ura', stage).q), false, CORE.pfKeysFor(q.d), true], land + stage);
    else if (stage <= 5) assert.deepEqual(q, make('ura', stage + 2).q, land + stage);
    else assert.ok(lapSteps(land, stage).includes(q.d), land + stage);
    assert.deepEqual(Object.entries({ blind, nolist, nohint, once }).filter(([, v]) => v !== undefined).map(([k, v]) => (v === true ? k : `${k}=${v}`)).sort().join('+'), bindsOf(land, stage));
    assert.equal(lap.eased, false);
  }
  const twice = CORE.runNextQuestion(play({ mode: 'lap2', land: 'mul', stage: 3 }, ['shown', 'shown']), CORE.makeRng(1), CTX);
  assert.deepEqual([twice.eased, twice.lowered], [false, false], '続けて落としても、やさしくしない');
});

test('段: 森のほかは、面が進んでも易しくならない。どの面も、ハードの同じ面で出る いちばん上の段より上の問題だけが出る（ボスは、ハードにも いちばん上の段がまざる）', () => {
  for (const land of LANDS.filter(l => l !== 'pf')) {
    const low = STAGES.map(stage => Math.min(...rule('lap2', land, stage).ds)), hardTop = STAGES.map(stage => Math.max(...rule('ura', land, stage).ds));
    low.forEach((d, i) => {
      assert.ok(d > hardTop[i] || i === 7, `${land} ${i + 1}面 裏${d}・ハード${hardTop[i]}`);
      assert.ok(!i || d >= low[i - 1], `${land} ${i + 1}面 ${low}`);
    });
  }
});

test('クリアの線: チャンス1回を どの面に付けても、落としてよい数を いくつにしても、数が合う', () => {
  for (const land of LANDS) for (const stage of STAGES) for (const once of [undefined, 0, 1, 2]) {
    const { total, needFirst, maxShown, shields } = CORE.lap2Line(land, stage, { ...rule('ura', land, stage), once }), name = `${land} ${stage}面 ${once}`;
    assert.ok([total, needFirst, maxShown].every(Number.isInteger) && needFirst <= total && needFirst > 0, name);
    if (once !== undefined) assert.deepEqual([needFirst, maxShown, shields], [total - once, once, stage === 8 ? once + 1 : null], name);
  }
});

test('連打よけは、チャンス1回だけの問題にも効く', () => {
  const q = { ...start('pf', 1).q, n: 12, factors: [2, 2, 3], keys: [2, 3, 5], blind: undefined, once: true };
  const first = CORE.pfAct(q, CORE.pfStart(q), { type: 'tap', p: 3, t: 0 });
  assert.deepEqual([first.result, CORE.pfAct(q, first.st, { type: 'tap', p: 3, t: 200 }).result, CORE.pfAct(q, first.st, { type: 'tap', p: 3, t: 400 }).result], ['divided', 'ignored', 'miss']);
});

test('クラウド: 途中でやめた1回分（いちばん長い 里の12問まで）は聞かずに取り込む。1問でもこえたら聞く', () => {
  const longest = Math.max(...['stage', 'ura', 'oni', 'kami', 'lap2'].flatMap(mode => LANDS.flatMap(land => STAGES.map(stage => (rule(mode, land, stage) || { total: 0 }).total))));
  assert.deepEqual([CORE.longestRun(), longest, rule('lap2', 'kj', 1).total], [12, 12, 12]);
  // 裏の答えは、段の成績に入らず（solved は増えない）、日ごとの数（asked）だけが増える
  const base = { rev: 3, fp: 'S', saveId: 's', xp: 100, runs: 'r', chests: 0, solved: 70, asked: 90 }, cloud = { rev: 9, fp: 'C', by: 'other', shape: 1, hist: [], state: { xp: 110, days: { d: { solved: 1, plays: 1 } } } };
  const act = asked => SYNC.decide({ cloud, local: { ...base, fp: 'L', asked: 90 + asked, empty: false }, seen: base, sent: [], dev: 'me', shape: 1, hold: null, run: CORE.longestRun(), runKept: 10 });
  assert.deepEqual([act(12), act(13)].map(r => r.act), ['adopt', 'conflict']);
});

test('森: 割れない数と、早すぎる「素数だ！」の時の文は、決まった2つだけで、残り・商・あまりの数を言わない', () => {
  const hints = new Set();
  for (const stage of [1, 2, 3, 4, 5, 6]) for (let seed = 1; seed <= 60; seed++) {
    const { q, play: st } = start('pf', stage, 1, seed);
    let now = st;
    for (;;) {
      const wrong = q.keys.find(p => now.rem % p !== 0), actions = [...(wrong ? [{ type: 'tap', p: wrong }] : []), ...(CORE.isPrime(now.rem) ? [] : [{ type: 'declare' }])];
      for (const action of actions) { const r = CORE.pfAct(q, now, action); assert.equal(r.result, 'miss'); hints.add(`${action.type} ${r.hint}`); }
      const p = CORE.smallestFactor(now.rem);
      if (p === now.rem) break;
      now = CORE.pfAct(q, now, { type: 'tap', p }).st;
    }
  }
  assert.deepEqual([...hints].sort(), ['declare まだ われるよ', 'tap その 数では われないよ']);
});

test('森: 最後の素数は、たたいても終わらず おてつき。終わるのは「素数だ！」だけ（どの面でも）。連打よけは先に効く。ほかの遊び方は、たたいて終わる', () => {
  for (const stage of STAGES) {
    const run = start('pf', stage), q = { ...run.q, n: 12, factors: [2, 2, 3] };
    const go = (st, p, t) => CORE.pfAct(q, st, p ? { type: 'tap', p, t } : { type: 'declare', t });
    const one = go(CORE.pfStart(q), 3, 1000), two = go(one.st, 2, 2000);
    assert.deepEqual([one.result, two.result, two.st.rem], ['divided', 'divided', 2]);
    assert.deepEqual(go(two.st, 2, 2200), { st: two.st, result: 'ignored', hint: '' }, '割れる時と同じに、何も起きない');
    const last = go(two.st, 2, 3000);
    assert.deepEqual([last.result, last.st.rem, last.st.taken, last.st.mistakes, last.hint], ['miss', 2, [3, 2], 1, 'さいごの 素数は おさずに「素数だ！」で こたえよう']);
    assert.equal(go(two.st, 3, 3000).hint, 'その 数では われないよ');
    assert.deepEqual([go(two.st, 0, 3000).result, go(last.st, 0, 4000).result, go(last.st, 0, 4000).st.rem], ['finished', 'finished', 1]);
  }
  for (const mode of ['stage', 'ura', 'oni']) {
    const q = { ...CORE.runNextQuestion(CORE.startRun({ mode, land: 'pf', stage: 1 }), CORE.makeRng(1), CTX).q, n: 6, factors: [2, 3] };
    assert.equal(CORE.pfAct(q, CORE.pfAct(q, CORE.pfStart(q), { type: 'tap', p: 2, t: 1000 }).st, { type: 'tap', p: 3, t: 2000 }).result, 'finished', mode);
  }
});

test('森: 同じキーを 300ms 以内にもう一度押した手は、割れても割れなくても同じに 何も起きない（どの面でも。素数だ！も）', () => {
  for (const stage of STAGES) for (const [n, action] of [[4 * 53, { type: 'tap', p: 2 }], [2 * 53, { type: 'tap', p: 2 }]]) {
    const run = start('pf', stage), q = { ...run.q, n, factors: undefined }, act = (st, t, a = action) => CORE.pfAct(q, st, { ...a, t });
    const first = act(CORE.pfStart(q), 1000);
    assert.equal(first.result, 'divided');
    for (const t of [1000, 1100, 1300]) assert.deepEqual(act(first.st, t), { st: first.st, result: 'ignored', hint: '' }, `${stage}面 ${n} ${t}`);
    // 300ms は最初の押しから数える。無かった事にした手では延びない
    assert.equal(act(act(first.st, 1290).st, 1301).result, n % 4 ? 'miss' : 'divided', `${stage}面 ${n}`);
  }
  const { q, play: st } = start('pf', 1), said = CORE.pfAct({ ...q, n: 4 }, { ...st, rem: 4 }, { type: 'declare', t: 1000 });
  assert.equal(said.result, 'miss');
  assert.deepEqual(CORE.pfAct({ ...q, n: 4 }, said.st, { type: 'declare', t: 1200 }), { st: said.st, result: 'ignored', hint: '' });
});

test('森: 残りを覚えない解き手は、どの面もクリアできない（はずれるまで連打・反応を手がかりにする連打・どの素数も1回ずつ）。連打の得も無い', async t => {
  const { mashRate, MASH_HANDS, mashLine } = await import('./hard-rates.mjs');
  for (const stage of STAGES) {
    const rate = MASH_HANDS.map(([way, gap]) => mashRate(stage, way, gap, 1000)), [, , silent, once] = rate;
    t.diagnostic(`${stage}面: ${rate.map((v, i) => `${MASH_HANDS[i][2]} ${(v * 100).toFixed(1)}%`).join('・')}`);
    assert.ok(silent <= once, `${stage}面 連打の得`);
    rate.forEach((v, i) => assert.ok(v < mashLine(stage), `${stage}面 ${MASH_HANDS[i][2]} ${v}`));
  }
});

test('森: 決まった押し方（残りを計算しない手）では、どの面もクリアできない。出る形の割合を知っていて いちばん得な順に押す手・小さい素数だけ2回押す手でも', async t => {
  const { guessRate, GUESS_HANDS, mashLine } = await import('./hard-rates.mjs');
  const over = [];
  for (const stage of STAGES) {
    const rate = GUESS_HANDS.map(([way]) => guessRate(stage, way, 1000));
    t.diagnostic(`${stage}面: ${rate.map((v, i) => `${GUESS_HANDS[i][1]} ${(v * 100).toFixed(1)}%`).join('・')}`);
    rate.forEach((v, i) => { if (v >= mashLine(stage)) over.push(`${stage}面 ${GUESS_HANDS[i][1]} ${v}`); });
  }
  assert.deepEqual(over, []);
});

test('森: 裏は、同じ素数を2回以上使い、違う素数が2つ以上ある数だけを出す。1回の中で同じ数は出ず、同じ数ばかりにもならない（いちばん多い数でも、出る回は25%まで・種類は問題数の20倍以上）', t => {
  const few = [];
  for (const stage of STAGES) {
    const rng = CORE.makeRng(stage), seen = new Map(), { total, ds } = rule('lap2', 'pf', stage), runs = 3000;
    for (let i = 0; i < runs; i++) {
      let run = CORE.startRun({ mode: 'lap2', land: 'pf', stage });
      while (!CORE.runSummary(run).done) {
        run = CORE.runNextQuestion(run, rng, CTX);
        const { n, factors, d } = run.q;
        assert.ok(new Set(factors).size < factors.length && new Set(factors).size > 1 && ds.includes(d), `${stage}面 ${n}`);
        seen.set(n, (seen.get(n) || 0) + 1);
        run = CORE.runAnswer(run, { solvedBy: 'first' });
      }
      assert.equal(new Set(run.results.map(r => r.q.n)).size, total);
    }
    const most = Math.max(...seen.values()) / runs;
    t.diagnostic(`${stage}面: ${seen.size}種類・いちばん多い数が出る回 ${(most * 100).toFixed(1)}%`);
    if (seen.size < total * 20) few.push(`${stage}面 ${seen.size}種類`);
    assert.ok(most <= 0.25, `${stage}面 ${most}`);
  }
  assert.deepEqual(few, []);
});

test('チャンス1回: 1回まちがえたら、その問は落とす。割れた直後の同じキーの二度押しは まちがいにしない', () => {
  const make = (n, stage = 7) => { const run = start('pf', stage), q = { ...run.q, n, factors: undefined }; return { ...run, q, play: CORE.pfStart(q) }; };
  const press = (run, p, t) => { const r = CORE.pfAct(run.q, run.play, { type: 'tap', p, t }); return [r.result, { ...run, play: r.st }]; };
  let run = make(12 * 53), out;
  assert.equal(CORE.missLimit(run), 1);
  [out, run] = press(run, 2, 1000); assert.equal(out, 'divided');
  [out, run] = press(run, 2, 1400); assert.equal(out, 'divided', '間をあければ、2回目の2も割れる');
  [out, run] = press(run, 2, 1500); assert.deepEqual([out, run.play.mistakes], ['ignored', 0]);
  [out, run] = press(run, 2, 2000); assert.deepEqual([out, run.play.mistakes, CORE.missesLeft(run), CORE.solvedByOf(run)], ['miss', 1, 0, 'shown'], '間をあけた同じキーは、まちがい');
  // 1〜6面は、今までどおり3回まで
  [out, run] = press(make(6 * 53, 1), 2, 1000);
  [out, run] = press(run, 2, 1400); assert.deepEqual([out, CORE.missesLeft(run)], ['miss', 2]);
  for (const land of ['mul', 'dl', 'kj']) assert.deepEqual([CORE.missLimit(start(land, 6)), CORE.missLimit(start(land, 7)), CORE.missLimit(start(land, 8))], [2, 1, 1], land);
});

test('7面と8面: 落としてよい数までならクリア（★2）・こえたら、そこで終わる（森のほかは1問目で）。レベル1と10で同じ。全部いっぱつなら★3', () => {
  for (const land of LANDS) for (const stage of [7, 8]) for (const level of [1, 10]) {
    const params = { mode: 'lap2', land, stage, level }, { total, maxShown } = rule('lap2', land, stage, level), spare = SPARE[land][stage], where = land + stage + level;
    const result = drops => { const s = CORE.runSummary(play(params, [...Array(drops).fill('shown'), ...Array(total - drops).fill('first')])); return [s.done, s.cleared, s.stars, s.answered]; };
    assert.equal(maxShown, spare, where);
    assert.deepEqual(result(0), [true, true, 3, total], where);
    for (let n = 1; n <= spare; n++) assert.deepEqual(result(n), [true, true, 2, total], `${where} ${n}問`);
    assert.deepEqual(result(spare + 1), [true, false, 0, spare + 1], where);
    assert.equal(CORE.runSummary(play(params, Array(spare + 1).fill('shown'))).escaped, stage === 8, where);
  }
  // ハードは、届かなくなっても最後まで続く（今までどおり）
  assert.equal(CORE.runSummary(play({ mode: 'ura', land: 'pf', stage: 7 }, Array(5).fill('shown'))).done, false);
});

test('1〜6面（森のほか）: 1〜3面は1問までまちがえてもクリアで★2、2問でとどかない。4〜6面は1問でとどかない。どちらも最後の問題まで続く', () => {
  for (const land of ['mul', 'dl', 'kj']) for (const stage of [1, 2, 3, 4, 5, 6]) {
    const params = { mode: 'lap2', land, stage }, { total } = rule('lap2', land, stage);
    const result = (drops, by = 'retry') => { const s = CORE.runSummary(play(params, [...Array(drops).fill(by), ...Array(total - drops).fill('first')])); return [s.done, s.cleared, s.stars, s.answered]; };
    assert.deepEqual([result(0), result(1), result(2)], [[true, true, 3, total], stage <= 3 ? [true, true, 2, total] : [true, false, 0, total], [true, false, 0, total]], land + stage);
    assert.equal(result(1, 'shown')[1], false, 'とき方を見たら、とどかない');
  }
});

test('経験値: 全部いっぱつ・レベル99でも、どの面も1回の上限（2000）の内。とどかなかった回は0', () => {
  for (const land of LANDS) for (const stage of STAGES) {
    const { total } = rule('lap2', land, stage), params = { mode: 'lap2', land, stage, level: 99 };
    for (let seed = 1; seed <= 20; seed++) { const xp = CORE.runSummary(play(params, Array(total).fill('first'), seed)).xp.total; assert.ok(xp > 0 && xp <= 2000, `${land}${stage} ${xp}`); }
    assert.equal(CORE.runSummary(play(params, Array(total).fill('retry'))).xp.total, 0, land + stage);
  }
});

test('キラ: 図鑑に入れない遊び方では立たない', () => {
  const kiras = (mode, land = 'pf') => {
    const rng = CORE.makeRng(77), seen = [];
    for (let i = 0; i < 60; i++) { let run = CORE.startRun({ mode, land, stage: 1 }); for (let n = 0; n < 5; n++) { run = CORE.runNextQuestion(run, rng, CTX); seen.push([run.kira, CORE.questionKey(run.q)]); run = CORE.runAnswer(run, { solvedBy: 'first' }); } }
    return seen;
  };
  assert.ok(kiras('ura').some(([kira]) => kira), 'ハードには出る');
  assert.ok(kiras('lap2').every(([kira]) => kira === false));
  for (const mode of ['stage', 'ura', 'oni', 'kami', 'lap2']) if (!STATE.keeps(mode, 'zukan')) assert.ok(kiras(mode).every(([kira]) => !kira), mode);
});

test('経験値の数え方はハードと同じ（キラを除く。1問ごとの分は、出した問題の段で決まる）。図鑑・札・リベンジへ残す物は無い', () => {
  for (const land of LANDS) for (const stage of STAGES) {
    const sum = (mode, at) => {
      const rng = CORE.makeRng(9);
      let run = CORE.startRun({ mode, land, stage: at, level: 20 });
      while (!CORE.runSummary(run).done) run = CORE.runAnswer({ ...CORE.runNextQuestion(run, rng, CTX), kira: false }, { solvedBy: 'first' });
      // 1問ごとの分は、どちらの遊び方も同じ式（段は出した問題の物）
      for (const r of run.results) assert.equal(r.xp, CORE.xpForAnswer({ d: r.q.d, attempt: 'first', combo: r.combo, comboMul: run.perks.comboMul }), mode + land + at);
      return CORE.runSummary(run).xp;
    };
    if (land === 'pf' && stage === 8) assert.equal(sum('lap2', 8).bonus, sum('ura', 8).bonus);   // 森のボスは段（10〜12）をくじで引くので、合計は同じ種でも変わる
    else if (land === 'pf' || stage === 4 || stage === 5) assert.deepEqual(sum('lap2', stage), sum('ura', land === 'pf' ? stage : stage + 2), land + stage);
    else if (stage <= 3) assert.equal(sum('lap2', stage).bonus, sum('ura', stage + 2).bonus, land + stage);   // 問題が2問多い分、合計は多い
    else assert.ok(sum('lap2', stage).total >= sum('ura', stage).total, land + stage);
    assert.deepEqual(CORE.runSummary(play({ mode: 'lap2', land, stage }, ['retry', 'first', 'shown', 'first'])).items, { primes: {}, kiraPrimes: [], cards: [], missed: [] });
  }
});

test('2か所の決まり: 図鑑・札・リベンジに入れるかは、core のまとめと state の記録で同じ（どの遊び方・どの国でも）', () => {
  for (const mode of ['stage', 'ura', 'oni', 'lap2']) for (const land of mode === 'oni' ? ['pf'] : LANDS) for (const solvedBy of ['first', 'retry', 'shown']) {
    const run = CORE.runNextQuestion(CORE.startRun({ mode, land, stage: 2 }), CORE.makeRng(5), CTX), { q } = run, { items } = CORE.runSummary(CORE.runAnswer(run, { solvedBy }));
    const s = fresh(), r = apply(s, { type: 'answer', eid: eid(), mode, land, d: q.d, solvedBy, q: CORE.questionRef(q), primes: q.factors || [], kira: false, card: q.t || null, marks: {} });
    const grew = k => JSON.stringify(r.state[k]) !== JSON.stringify(s[k]);
    assert.deepEqual([grew('primes'), grew('cards'), grew('review')], [Object.keys(items.primes).length > 0, items.cards.length > 0, items.missed.length > 0], mode + land + solvedBy);
  }
});

test('森の数の幅: 面が進むと、数の上限も素数の個数も下がらない（どの段を引いても）。出る数は、その幅の中', () => {
  let before = { cap: 0, low: 0, high: 0 };
  for (const stage of STAGES) {
    const widths = rule('lap2', 'pf', stage).ds.map(d => CORE.lap2Width(stage, d)), pickMin = f => Math.min(...widths.map(f)), pickMax = f => Math.max(...widths.map(f));
    for (const [name, f] of [['cap', w => w.cap], ['low', w => w.count[0]], ['high', w => w.count[1]]]) {
      assert.ok(pickMin(f) >= before[name], `${stage}面 ${name}: 前の面 ${before[name]}・この面 ${pickMin(f)}`);
      before[name] = pickMax(f);
    }
    const rng = CORE.makeRng(stage), run = CORE.startRun({ mode: 'lap2', land: 'pf', stage });
    for (let i = 0; i < 1500; i++) {
      const { q } = CORE.runNextQuestion(run, rng, CTX), { cap, count: [low, high] } = CORE.lap2Width(stage, q.d);
      assert.ok(q.n <= cap && q.factors.length >= low && q.factors.length <= high, `${stage}面 ${q.n}`);
    }
  }
});

test('森の難しさ: じょうずの遊び手のクリア率は、鬼より低い。7面とボスは、鬼の8割以下', async t => {
  const { forestRate, oniShare } = await import('./hard-rates.mjs');
  for (const stage of STAGES) {
    const runs = stage < 7 ? 1000 : 10000, lap = forestRate('lap2', stage, 'じょうず', runs, 'ura'), oni = forestRate('oni', stage, 'じょうず', runs);
    t.diagnostic(`${stage}面: 裏 ${(lap * 100).toFixed(1)}%・鬼 ${(oni * 100).toFixed(1)}%（${runs}回ずつ）`);
    assert.ok(lap < oni * (stage < 7 ? 1 : 0.8), `${stage}面 裏 ${lap}・鬼 ${oni}`);
    assert.equal(oniShare(stage), stage < 7 ? 1 : 0.8, '難しさの表の線も同じ');
  }
});

test('難しさ: 4つの国の全部の面で、ハードより難しい（クリア率が低い）。全部いっぱつの遊び手は必ずクリアできる', async t => {
  const { forestRate, landRate, FORGET } = await import('./hard-rates.mjs');
  assert.ok(FORGET > 0);
  for (let stage = 1; stage <= 8; stage++) {
    const lap = forestRate('lap2', stage, 'じょうず', 400, 'ura'), hard = forestRate('ura', stage, 'じょうず', 400);
    t.diagnostic(`森 ${stage}面: ハード ${(hard * 100).toFixed(1)}%・裏 ${(lap * 100).toFixed(1)}%`);
    assert.ok(lap < hard, `森 ${stage}面`);
    assert.equal(forestRate('lap2', stage, '完ぺき', 60, 'ura'), 1);
  }
  for (const land of ['mul', 'dl', 'kj']) {
    const middle = stage => landRate('lap2', land, stage, 0.85, 'ura', 1000), rates = [1, 2, 3, 4, 5, 6].map(middle);
    assert.ok(Math.min(...rates.slice(0, 3)) > Math.max(...rates.slice(3)), `${land} 1〜3面は、4〜6面よりやさしい ${rates}`);
    for (const stage of STAGES) {
      for (const p of [0.70, 0.85, 0.95]) {
        const lap = landRate('lap2', land, stage, p, 'ura', 500), hard = landRate('ura', land, stage, p, 'ura', 500);
        t.diagnostic(`${land} ${stage}面 いっぱつ率${p}: ハード ${(hard * 100).toFixed(1)}%・裏 ${(lap * 100).toFixed(1)}%`);
        assert.ok(lap < hard, `${land} ${stage}面 いっぱつ率${p}: ハード ${hard}・裏 ${lap}`);
      }
      assert.equal(landRate('lap2', land, stage, 1, 'ura', 60), 1);
    }
  }
});
