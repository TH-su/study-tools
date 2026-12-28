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
test('記録: 裏は、どの国も最初から1面が開いていて、項目は最初の裏の終わりまで無い。クリアすると次の面が開き、ほかの記録は動かない', () => {
  let s = fresh();
  for (const land of LANDS) assert.equal(STATE.tierOpen(s, 'lap2', land), 1, land);
  assert.equal(STATE.tierOpen(s, 'lap2', 'x'), 0);
  assert.deepEqual(STATE.summary(s, at(T0), D).tiers.lap2, Object.fromEntries(LANDS.map(land => [land, { open: 1, stars: 0, starsMax: 24, cleared: 0, clears: 0, plays: 0 }])));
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

test('記録: 裏を遊んでいない間は、前の版と1文字も同じ記録・知らせ・指紋。神の記録の形も同じ。summary で増えるのは tiers.lap2 だけ', { skip }, () => {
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
    assert.equal(JSON.stringify(y), JSON.stringify(x), JSON.stringify(ev));
    a = x.state; b = y.state;
    if (i % 25) continue;
    assert.equal(SYNC.fingerprint(b), before('sync').fingerprint(a, deps));
    const now2 = STATE.summary(b, now, D), { lap2, ...tiers } = now2.tiers;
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
  assert.deepEqual([SYNC.SHAPE, a.kind(), c.cur.shape, c.state().tiers], [4, 'ok', 4, a.tiers()]);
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
