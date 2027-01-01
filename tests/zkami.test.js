'use strict';
// 絶対神ハード（mode 'zkami'）の試験。神の表・見せない印・記録・控え・クラウド保存と、今までの遊び方が前の版と同じ事を見る。
// 答えの検算と解き手は kami-rates.mjs の物を借りる。
// 前の版（ed8857f）は before-zkami.js が git から読む。前の版の core は、神の部品も同じ版の物を読む（before.js の頭）。問題と手は before('kami') ともじかに比べる。
// クラウドの受け口は、本物の gas/adventure-sync.js の判定（judge_）を使う偽物で、外へは通信しない。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip, news } = require('./before-zkami.js'), FAKE = require('./fake-lands.js'), OPEN_LANDS = require('./open-lands.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8];
const viaJson = v => JSON.parse(JSON.stringify(v));
const CTX = { kotowaza: KOTOWAZA };
const put = p => ({ type: 'put', p }), SEND = { type: 'send' }, BACK = { type: 'back' };

/* ---------- 今までの遊び方は、前の版と1つも変わらない ---------- */
// 1回分を、問題と過去を積みながら出す。answer は、前に出た問題の印と q
function roomOf(part, stage, rng, extra) {
  const past = [], recent = [];
  for (let i = 0; i < 8; i++) { const q = part.kamiQuestion(stage, rng, { recent: recent.slice(), past: past.slice(), ...extra }); past.push(q); recent.push(part.kamiKey(q)); }
  return past;
}
test('神: 問題の列・手の答え・見える値・一言・書は、前の版と同じ', { skip }, () => {
  const OLD = before('kami');
  for (const stage of STAGES) {
    assert.deepEqual(KAMI.kamiStage(stage), OLD.kamiStage(stage));
    for (let seed = 1; seed <= 40; seed++) {
      const list = roomOf(KAMI, stage, CORE.makeRng(seed)), was = roomOf(OLD, stage, CORE.makeRng(seed)), dice = CORE.makeRng(seed + 500);
      assert.deepEqual(list, was);
      for (const q of list) {
        const cards = Array.from({ length: q.need || 1 + Math.floor(dice() * 5) }, () => q.keys[Math.floor(dice() * q.keys.length)]);
        const hands = [...cards.map(put), SEND, SEND, BACK, ...cards.slice(-1).map(put), { type: 'clear' }, ...(q.answer || []).map(put), SEND, BACK];
        let a = KAMI.kamiStart(q), b = OLD.kamiStart(q);
        for (const hand of hands) {
          const x = KAMI.kamiAct(q, a, hand), y = OLD.kamiAct(q, b, hand);
          assert.deepEqual(x, y);
          a = x.play; b = y.play;
          assert.deepEqual([KAMI.kamiShown(q, a), KAMI.kamiShownLine(q, a), KAMI.kamiCan(q, a)], [OLD.kamiShown(q, b), OLD.kamiShownLine(q, b), OLD.kamiCan(q, b)]);
        }
      }
    }
  }
  assert.deepEqual(KAMI.KAMI_RULES, OLD.KAMI_RULES);
  for (const kind of OLD.KAMI_KINDS) assert.deepEqual([KAMI.kamiBook(kind), KAMI.kamiBook(kind, true)], [OLD.kamiBook(kind), OLD.kamiBook(kind, true)]);
});
test('core: どの遊び方も、同じ種なら問題の列・途中・結果・決まりの全部が前の版と同じ', { skip }, () => {
  const OLD = before('core'), refs = CORE.LANDS.map((land, i) => OLD.questionRef(OLD.genQuestion(land, 4 + i, OLD.makeRng(i), CTX)));
  const list = [
    ...['stage', 'ura', 'lap2', 'trial', 'chest'].flatMap(mode => CORE.LANDS.flatMap(land => STAGES.flatMap(stage => [1, 45].map(level => ({ mode, land, stage, level }))))),
    ...['oni', 'kami'].flatMap(mode => STAGES.flatMap(stage => [1, 45].flatMap(level => [false, true].map(replayHalf => ({ mode, land: 'pf', stage, level, replayHalf }))))),
    ...Array.from({ length: 40 }, (_, i) => ({ mode: 'tower', floor: i + 1, level: 20 })), { mode: 'review', questions: refs }
  ];
  list.forEach((params, no) => {
    const a = OLD.makeRng(no + 1), b = CORE.makeRng(no + 1), dice = CORE.makeRng(no + 9000), cut = [0.95, 0.7, 0.4][no % 3], at = JSON.stringify(params);
    let x = OLD.startRun(params), y = CORE.startRun(params);
    for (let guard = 0; guard < 20; guard++) {
      assert.deepEqual([y, CORE.runSummary(y)], [x, OLD.runSummary(x)], at);
      if (CORE.runSummary(y).done) break;
      x = OLD.runNextQuestion(x, a, CTX); y = CORE.runNextQuestion(y, b, CTX);
      assert.deepEqual([y, CORE.missLimit(y)], [x, OLD.missLimit(x)], at);
      const mistakes = dice() < cut ? 0 : 1, solvedBy = mistakes ? (dice() < 0.6 ? 'retry' : 'shown') : 'first';
      x = OLD.runAnswer({ ...x, play: { ...x.play, mistakes } }, { solvedBy }); y = CORE.runAnswer({ ...y, play: { ...y.play, mistakes } }, { solvedBy });
    }
    assert.ok(CORE.runSummary(y).done, at);
    if (params.stage && !['chest', 'trial'].includes(params.mode)) assert.deepEqual(CORE.stageRule(params), OLD.stageRule(params));
  });
});
const D = { tz: 540 }, T0 = '2026-12-29', at = day => Date.parse(day + 'T03:00:00Z');
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'z' + (++ids), mode: 'zkami', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const fresh = () => STATE.newState(at(T0), 'x', D);
const apply = (s, ev, day = T0) => STATE.applyEvent(s, ev, at(day), D);
const runAll = (s, events) => events.reduce((x, ev) => { const r = apply(x, ev); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
const upTo = (mode, top) => Array.from({ length: top }, (_, i) => end({ mode, stage: i + 1 }));
test('記録: 絶対神を遊んでいない間は、前の版と同じ記録・同じ知らせ（どの遊び方の、どの順の終わりでも）', { skip }, () => {
  const OLD = before('state'), deps = { tz: 540, core: before('core'), speed: before('speed') }, rng = CORE.makeRng(20261229), pick = list => list[Math.floor(rng() * list.length)];
  for (let round = 0; round < 30; round++) {
    let a = OLD.newState(at(T0), 'x', deps), b = STATE.newState(at(T0), 'x', D);
    for (let i = 0; i < 120; i++) {
      const mode = pick(['stage', 'stage', 'ura', 'ura', 'oni', 'kami', 'lap2']), land = ['oni', 'kami'].includes(mode) ? 'pf' : pick(['pf', 'pf', 'mul', 'dl', 'kj']);
      const ev = end({ mode, land, stage: 1 + Math.floor(rng() * 4), cleared: rng() < 0.8, stars: 1 + Math.floor(rng() * 3) });
      const x = OLD.applyEvent(a, ev, at(T0) + i * 1000, deps), y = STATE.applyEvent(b, ev, at(T0) + i * 1000, D);
      const later = news(y.rewards, b, y.state);   // 後から遊べるようになった国の知らせも除く
      const opened = ev.mode === 'kami' && !STATE.tierOpen(b, 'zkami', 'pf') && STATE.tierOpen(y.state, 'zkami', 'pf') > 0;   // 増える知らせは、神のステージ2（から先）の初めてのクリアで絶対神が開いた時の1つだけ
      assert.deepEqual([y.applied, y.rewards.filter(r => r.what === 'zkami'), y.rewards.filter(r => r.what !== 'zkami' && !later.includes(r)), y.state], [x.applied, opened ? [{ type: 'unlock', what: 'zkami', land: 'pf' }] : [], x.rewards, x.state], JSON.stringify(ev));
      a = x.state; b = y.state;
    }
  }
});

/* ---------- 記録 ---------- */
const MAIN = 'adv_state_v1', V1 = 'adv_tiers_v1', V5 = 'adv_tiers_v5';
const toOni = () => [...upTo('stage', 2), ...upTo('ura', 2)], toKami = () => [...toOni(), ...upTo('oni', 2)], toZkami = () => [...toKami(), ...upTo('kami', 2)];
const newDays = () => end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 });
const unlocks = r => r.rewards.filter(x => x.type === 'unlock' && /kami/.test(x.what)).map(({ what, land, stage }) => [what, land, stage].filter(x => x !== undefined).join(' '));
test('記録: 神のステージ2のクリアで開き、知らせが1回だけ出る。項目は最初の絶対神の終わりまで無い。クリアすると次の面が開き、神の記録は動かない', () => {
  let s = runAll(fresh(), toKami());
  const step = ev => { const r = apply(s, ev); assert.ok(r.applied); s = r.state; return r; }, open = () => STATE.tierOpen(s, 'zkami', 'pf');
  assert.deepEqual([STATE.ZKAMI_OPEN_AT, open(), STATE.tierOpen(fresh(), 'zkami', 'pf')], [2, 0, 0]);
  assert.deepEqual([unlocks(step(end({ mode: 'kami', stage: 1 }))), open()], [['kamiStage pf 2'], 0]);
  assert.deepEqual([unlocks(step(end({ mode: 'kami', stage: 2, cleared: false, stars: 0 }))), open()], [[], 0]);
  assert.deepEqual([unlocks(step(end({ mode: 'kami', stage: 2 }))), open()], [['kamiStage pf 3', 'zkami pf'], 1]);
  assert.deepEqual([unlocks(step(end({ mode: 'kami', stage: 2 }))), 'zkami' in s.tiers, STATE.tierOpen(s, 'zkami', 'mul')], [[], false, 0]);
  const kami = JSON.stringify(s.tiers.kami);
  assert.deepEqual([unlocks(step(end({ cleared: false, stars: 0 }))), open(), STATE.tierStage(s, 'zkami', 'pf', 1)], [[], 1, { stars: 0, clears: 0, plays: 1 }]);
  assert.deepEqual([unlocks(step(end({ stars: 3 }))), open(), STATE.tierStage(s, 'zkami', 'pf', 1)], [['zkamiStage pf 2'], 2, { stars: 3, clears: 1, plays: 2 }]);
  assert.equal(JSON.stringify(s.tiers.kami), kami);
  assert.deepEqual(Object.keys(s.tiers.zkami), CORE.LANDS, '記録の置き場は4つの国（公開した後は広げられないため）');
  const { zkami } = STATE.summary(s, at(T0), D).tiers;
  assert.deepEqual([zkami.pf.open, zkami.pf.plays, zkami.pf.cleared, zkami.pf.stars, zkami.pf.starsMax], [2, 2, 1, 3, 24]);
  assert.deepEqual(STATE.validateState(viaJson(s), D).state || STATE.validateState(viaJson(s), D), STATE.validateState(s, D).state || STATE.validateState(s, D));
});
// 製品の部品と、里を「まだ遊べない国」に閉じた部品（fake-lands.js。製品で全部の国が開いても、断る場面が残る）の両方で見る
for (const [name, parts, open] of [['製品', { CORE, STATE }, OPEN_LANDS], ['里を閉じた部品', FAKE.shutParts(), { oni: FAKE.SHUT_LANDS, kami: FAKE.SHUT_LANDS, zkami: FAKE.SHUT_LANDS }]]) test(`国（${name}）: 記録の置き場は4つ。遊べない国では閉じていて、終わりも答えも断る。まとめの国は、遊べる国と同じ`, () => {
  const { CORE, STATE } = parts, closed = mode => CORE.LANDS.filter(l => !CORE.MODE_TABLE[mode].lands.includes(l)), apply = (s, ev) => STATE.applyEvent(s, ev, at(T0), D);
  assert.deepEqual([STATE.TIER_EXTRAS.find(x => x.key === 'zkami').lands, ...['oni', 'kami', 'zkami'].map(mode => CORE.MODE_TABLE[mode].lands)], [CORE.LANDS, open.oni, open.kami, open.zkami]);
  if (name !== '製品') assert.deepEqual(['oni', 'kami', 'zkami'].map(closed), [[FAKE.SHUT], [FAKE.SHUT], [FAKE.SHUT]]);
  for (const s of [fresh(), runAll(fresh(), toZkami()), runAll(fresh(), [...toZkami(), ...upTo('zkami', 8)])]) {
    for (const mode of ['zkami', 'kami', 'oni']) for (const land of closed(mode)) {
      assert.deepEqual([STATE.tierOpen(s, mode, land), STATE.tierStage(s, mode, land, 1)], [0, { stars: 0, clears: 0, plays: 0 }], `${mode} ${land}`);
      const q = { land, d: 1 };
      for (const ev of [end({ mode, land }), end({ mode, land, cleared: false, stars: 0 }), { type: 'answer', eid: 'c' + (++ids), mode, land, d: 1, solvedBy: 'first', q }]) {
        const r = apply(s, ev);
        assert.deepEqual([r.applied, r.rewards, r.state === s], [false, [], true], `${mode} ${land} ${ev.type}`);
      }
      assert.equal(CORE.stageRule({ mode, land, stage: 1 }), null);
    }
    const { zkami, oni } = STATE.summary(s, at(T0), D).tiers;
    assert.deepEqual([Object.keys(zkami), Object.keys(oni)], [open.zkami, open.oni]);
  }
});
test('国: 後の版がほかの国に書いた絶対神の記録を、消さずに持ち続ける（保存・控え・クラウドの読み直し）。森だけの記録も読める', () => {
  const { STATE } = FAKE.shutParts(), runAll = (s, events) => events.reduce((x, ev) => { const r = STATE.applyEvent(x, ev, at(T0), D); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);   // 里を まだ遊べない版の代わり
  const s = viaJson(runAll(fresh(), [...toZkami(), end()]));
  s.tiers.zkami.kj.stages[2] = { stars: 3, clears: 1, plays: 4 };
  const read = STATE.validateState(viaJson(s), D);
  assert.deepEqual([read.ok, read.fixed, read.state.tiers.zkami], [true, [], s.tiers.zkami]);
  const next = runAll(read.state, [end({ stage: 2 })]);
  assert.deepEqual([next.tiers.zkami.kj, STATE.tierOpen(next, 'zkami', 'kj'), STATE.tierOpen(next, 'zkami', 'pf')], [s.tiers.zkami.kj, 0, 3]);
  const { zkami, ...rest } = next.tiers;
  assert.deepEqual(STATE.restoreTiers({ ...next, tiers: rest }, [next]).tiers.zkami, zkami);
  assert.deepEqual(STATE.carryTiers({ ...next, tiers: rest }, next, 4, D).tiers.zkami, zkami);
  const only = viaJson(s); only.tiers.zkami = { pf: only.tiers.zkami.pf };
  const filled = STATE.validateState(only, D);
  assert.deepEqual([filled.ok, filled.fixed, Object.keys(filled.state.tiers.zkami), filled.state.tiers.zkami.pf], [true, [], CORE.LANDS, s.tiers.zkami.pf]);
});
test('国: 前の版が書いた記録（遊んだ事のない子・神を全部クリアした子）を、直さずそのまま読む', { skip }, () => {
  const OLD = before('state'), deps = { tz: 540, core: before('core'), speed: before('speed') };
  for (const events of [[], toOni(), toZkami(), [...toZkami(), ...upTo('kami', 8), end({ mode: 'lap2', land: 'kj' })]]) {
    const was = viaJson(events.reduce((x, ev) => OLD.applyEvent(x, ev, at(T0), deps).state, OLD.newState(at(T0), 'x', deps))), r = STATE.validateState(was, D);
    assert.deepEqual([r.ok, r.fixed, viaJson(r.state)], [true, [], was]);
    assert.deepEqual(STATE.summary(r.state, at(T0), D).tiers.zkami.pf.plays, 0);
  }
});
test('記録: 絶対神の答えは日の問題数だけに入る。段の成績・ちから・リベンジ・図鑑・印には入らない', () => {
  const s = runAll(fresh(), toZkami()), q = { land: 'pf', d: 12, n: 60, factors: [2, 2, 3, 5] };
  for (const solvedBy of ['first', 'retry', 'shown']) {
    const { applied, state } = apply(s, { type: 'answer', eid: 'a' + solvedBy, mode: 'zkami', land: 'pf', d: 12, solvedBy, q, primes: [2, 2, 3, 5], kira: true, marks: { horn: true } });
    assert.ok(applied);
    for (const k of ['stats', 'rating', 'review', 'primes', 'cards', 'marks', 'tiers', 'lands', 'xp']) assert.deepEqual(state[k], s[k], `${solvedBy} ${k}`);
    assert.equal(state.days[T0].solved - (s.days[T0].solved || 0), 1);
  }
  assert.deepEqual([STATE.keeps('zkami', 'record'), STATE.keeps('zkami', 'zukan')], [false, false]);
});
// 遊び方の表（core の MODE_TABLE）に無い遊び方は、記録にも図鑑にも入る。「つくる」問題は 段の成績や素数の図鑑で数えられないので、鍵を足した時に書き忘れると、記録がまざる
test('記録: 「つくる」形の遊び方（core の表 MAKE_TIERS の鍵）は、どれも成績・図鑑に入れない遊び方として、遊び方の表にある', () => {
  const table = fs.readFileSync(path.join(__dirname, '..', 'adventure-core.js'), 'utf8').match(/\n  const MAKE_TIERS = (\{[\s\S]*?\n  \});/)[1], modes = Object.keys(new Function(`return ${table};`)());
  assert.ok(['kami', 'zkami'].every(mode => modes.includes(mode)), modes.join());
  assert.deepEqual(modes.filter(mode => STATE.keeps(mode, 'record') || STATE.keeps(mode, 'zukan')), []);
  assert.deepEqual([STATE.keeps('stage', 'record'), STATE.keeps('stage', 'zukan')], [true, true], '表に無い遊び方は、どちらにも入る');
});

/* ---------- 端末の控え・クラウド保存 ---------- */
const oldDeps = () => ({ tz: 540, state: before('state'), core: before('core'), speed: before('speed') });
const good = r => { assert.deepEqual([r.ok, r.problem, r.applied], [true, null, true]); return r; };
const saved = (st, key = MAIN) => JSON.parse(st.getItem(key));
const tab = (st, deps, store = STORE) => { const s = store.create(deps || { ...D, newId: () => 'save-' + (++ids) }); s.first = s.open({ storage: st, now: at(T0) }); return s; };
test('控え: 絶対神を遊ぶまでは新しい控えを作らない。前の版の窓が保存して消しても、全部戻る', { skip }, () => {
  for (const times of [1, 3]) for (const reopened of [true, false]) {
    const st = STORE.memoryStorage(), a = tab(st);
    for (const ev of toZkami()) good(a.commit(ev, at(T0)));
    assert.equal(st.getItem(V5), null);
    for (const ev of [end({ stars: 3 }), end({ stage: 2, cleared: false, stars: 0 })]) good(a.commit(ev, at(T0)));
    const want = viaJson(a.get().tiers.zkami);
    assert.deepEqual(saved(st, V5), { saveId: a.get().saveId, xp: a.get().xp, tiers: a.get().tiers });
    const old = tab(st, oldDeps(), before('store'));
    assert.equal(old.first.status, 'ok');
    for (let i = 0; i < times; i++) good(old.commit(end({ mode: 'kami', stage: 1 + i }), at(T0)));
    assert.deepEqual([MAIN, V1].map(k => 'zkami' in saved(st, k).tiers), [false, false], '前の版は、本体からも前の控えからも消す');
    const now = reopened ? tab(st) : a;
    good(now.commit(newDays(), at(T0)));
    assert.deepEqual([saved(st).tiers.zkami, saved(st).tiers.kami.pf.stages[times].clears], [want, times === 3 ? 1 : 2], '前の版で遊んだ神の分も残る');
  }
});
const G = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'gas', 'adventure-sync.js'), 'utf8'), G);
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
  const d = { storage, adopts: [] }, deps = old ? oldDeps() : D;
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
test('クラウド: 絶対神の記録がもう1台へ届く。前の版（shape 4）の端末は書けず、記録を消せない', { skip }, async () => {
  const c = makeCloud(), a = await device(c);
  await a.put(...toZkami(), end({ stars: 3 }));
  assert.deepEqual([SYNC.SHAPE, a.kind(), c.cur.shape, c.state().tiers], [6, 'ok', 6, a.tiers()]);
  const b = await device(c);
  assert.deepEqual([b.kind(), b.tiers()], ['ok', viaJson(a.tiers())]);
  const old = await a.again({ old: true }), text = c.cur.text;
  assert.equal(old.kind(), 'newer');
  await old.put(end({ mode: 'kami' })); old.sync.flush(); await c.pass(5000);
  assert.equal(c.cur.text, text);
});
test('クラウド: 前の版が進めた記録（shape 4）を聞かずに取り込んでも、絶対神の記録が残り、1回だけ送る。shape 5 の記録には載せない', { skip }, async () => {
  for (const shape of [4, 5]) {
    const c = makeCloud(), old = await device(c, { old: true });
    await old.put(...toZkami());
    assert.deepEqual([old.kind(), c.cur.shape], ['ok', 4]);
    const mine = runAll(old.store.get(), [end({ xp: { total: 0 }, stars: 3 })]);
    old.storage.setItem(V5, JSON.stringify({ saveId: mine.saveId, xp: old.store.get().xp, tiers: mine.tiers }));
    const other = await device(c, { old: true }); await other.put(newDays());
    c.cur = { ...c.cur, shape };
    const n = c.shapes.length, a = await old.again();
    assert.deepEqual([a.adopts, a.tiers().zkami], [['boot'], shape === 4 ? mine.tiers.zkami : undefined]);
    await c.pass(65000);
    assert.deepEqual([a.kind(), c.shapes.length - n, c.state().tiers.zkami], ['ok', shape === 4 ? 1 : 0, shape === 4 ? viaJson(mine.tiers.zkami) : undefined]);
  }
});

/* ---------- 中身 ---------- */
const product = list => list.reduce((a, b) => a * b, 1), sorted = list => [...list].sort((a, b) => a - b);
const start = (stage, seed = 7, mode = 'zkami') => CORE.runNextQuestion(CORE.startRun({ mode, land: 'pf', stage }), CORE.makeRng(seed), {});
const place = (q, cards, play = KAMI.kamiStart(q)) => cards.reduce((r, p) => KAMI.kamiAct(q, r.play, put(p)), { play });
// どの種類・形の問題も1つずつ（全部の間から）
function oneOfEach(mode = 'zkami') {
  const out = new Map();
  for (const stage of STAGES) for (let seed = 1; seed <= 30; seed++) {
    let run = start(stage, seed, mode);
    for (const rng = CORE.makeRng(seed); run.q; run = CORE.runNextQuestion(CORE.runAnswer(run, { solvedBy: 'first' }), rng, {})) { const at = `${run.q.kind} ${run.q.form}`; if (!out.has(at)) out.set(at, run.q); }
  }
  return out;
}
test('表: 8つの間の問題数・いのち・種類。どの間も、神より問題が多いか いのちが少ない。二乗の差はヒント無し・和の問題に「どの組でも」は無い', () => {
  const rows = STAGES.map(stage => KAMI.kamiStage(stage, 'zkami'));
  assert.deepEqual(rows.map(r => [r.questions, r.lives]), [[7, 2], [7, 2], [7, 2], [7, 1], [8, 1], [8, 1], [8, 1], [9, 1]]);
  rows.forEach((r, i) => { const was = KAMI.kamiStage(i + 1); assert.ok(r.questions >= was.questions && r.lives <= was.lives && (r.questions > was.questions || r.lives < was.lives) && r.name !== was.name, r.name); });
  const FOREST = ['lcm', 'gcd', 'square', 'divisors', 'pair', 'fermat'];   // 森に出る6つ（峠・塔だけの種類は、森には出ない）
  assert.deepEqual([rows[6].kinds, rows[7].kinds], [FOREST, FOREST]);
  assert.deepEqual([...oneOfEach().keys()].sort(), ['divisors set', 'fermat plain', 'gcd three', 'lcm three', 'pair max', 'pair min', 'pair triple', 'square cube', 'square square']);
  assert.deepEqual([KAMI.kamiStage(9, 'zkami'), KAMI.kamiStage(1, 'zettai'), FAKE.shutParts().CORE.stageRule({ mode: 'zkami', land: FAKE.SHUT, stage: 1 })], [null, null, null]);
  assert.deepEqual([CORE.longestRun(), CORE.longestRun(mode => STATE.keeps(mode, 'record'))], [12, 10], '同期が聞かずに取り込む線（1回の いちばん多い問題数）は、絶対神を足しても変わらない');
});
test('問題: 作れる全部の問題で、答えは総当たりと同じ・札は12枚まで・キーは15個・印が付く・JSON を往復して同じ。作れる数は、1回に出うる回数の10倍以上', async () => {
  const { think } = await import('./kami-rates.mjs'), { supply } = await import('./zkami-rates.mjs');
  for (const stage of STAGES) for (const { kind, form, all, most } of supply('zkami', stage)) {
    const at = `${stage} ${kind} ${form}`;
    assert.ok(all.length >= most * 10, `${at} ${all.length}／${most}`);
    for (const q of all) {
      assert.deepEqual([q.kami, q.blind, q.nobook, q.help, q.hints, q.keys.length, new Set(q.keys).size], [true, true, true, null, false, 15, 15], at);
      const answer = think(q);
      assert.ok(answer.length <= KAMI.KAMI_MAX_CARDS && answer.every(p => q.keys.includes(p)) && (q.op === 'add' || product(answer) <= KAMI.KAMI_MAX_VALUE), at);
      if (q.answer) assert.deepEqual(sorted(answer), q.answer, `${at} ${KAMI.kamiKey(q)}`);
      assert.ok(KAMI.kamiCheck(q, answer).ok, `${at} ${KAMI.kamiKey(q)}`);
    }
    assert.deepEqual(viaJson(all[0]), all[0]);
  }
});
test('問題: 3つの素数の たし算は、どれも「3つとも同じ」ではない組で作れる（問いの文「同じ素数を 2回 つかっても いい」と食い違わない）', async () => {
  const { supply } = await import('./zkami-rates.mjs'), sums = STAGES.flatMap(stage => supply('zkami', stage)).filter(x => x.form === 'triple').flatMap(x => x.all);
  assert.ok(sums.length > 0);
  const onlySame = sums.filter(({ n, keys }) => !keys.some(a => keys.some(b => a !== b && keys.includes(n - a - b))));
  assert.deepEqual(onlySame.map(q => q.n), []);
});
test('書: 二乗の差は、いちばん近い平方数で当たらない問題が出る段だけ、「つぎの 数で もういちど」の行が足される。ほかの書は変わらない', () => {
  const more = 'ひいた 答えが 平方数に ならない時は、つぎの 数の 平方数で もういちど ためす', isSquare = n => Number.isInteger(Math.sqrt(n));
  assert.deepEqual([isSquare(74 * 74 - 5429), isSquare(75 * 75 - 5429)], [false, true], 'この行が要る問題の例');
  assert.deepEqual(KAMI.kamiBook('fermat', false, true).lines, [...KAMI.kamiBook('fermat').lines, more]);
  for (const kind of ['lcm', 'gcd', 'square', 'divisors', 'pair', 'fermat']) {
    assert.ok(!KAMI.kamiBook(kind, true).lines.includes(more), kind);
    if (kind !== 'fermat') assert.deepEqual(KAMI.kamiBook(kind, true, true), KAMI.kamiBook(kind, true));
  }
});
test('問題: 絶対神を先に出しても、神の問題の列は変わらない（問題の控えが混ざらない）', () => {
  const file = require.resolve('../adventure-kami.js'), was = require.cache[file];
  const load = () => { delete require.cache[file]; return require(file); };   // まだ何も出していない部品
  try {
    for (const stage of STAGES) {
      const alone = roomOf(load(), stage, CORE.makeRng(stage)), part = load(), mine = { tier: 'zkami', binds: { blind: true } };
      roomOf(part, stage, CORE.makeRng(1), mine);
      assert.deepEqual(roomOf(part, stage, CORE.makeRng(stage)), alone);
      assert.notDeepEqual(roomOf(part, stage, CORE.makeRng(stage), mine), alone);
      assert.ok(alone.every(q => !('blind' in q) && !('nobook' in q)));
    }
  } finally { require.cache[file] = was; }
});

/* ---------- 見せない ---------- */
test('見せない: どの種類でも、「できた！」の前は 値も 読み上げの行も「？」。まちがえた後は同じ札の間だけ見え、札を替えると消える。保存して読み直しても同じ', () => {
  for (const [at, q] of oneOfEach()) {
    const hidden = play => { assert.equal(KAMI.kamiShown(q, play), null, at); assert.match(KAMI.kamiShownLine(q, play), /^\d+( [×＋] \d+)* ＝ ？$/, at); };
    const answer = q.answer || KAMI.kamiSolution(q)[0].match(/\d+/g).slice(0, q.need).map(Number);
    let play = KAMI.kamiStart(q);
    for (const p of answer) { play = viaJson(KAMI.kamiAct(q, play, put(p)).play); hidden(play); }   // 答えの札でも見せない
    const wrong = answer.slice(1).concat(q.keys.find(k => k !== answer[0] && !answer.includes(k)));
    play = place(q, wrong).play; hidden(play);
    const r = KAMI.kamiAct(q, play, SEND), value = KAMI.kamiValue(q, wrong);
    assert.deepEqual([r.result, KAMI.kamiShown(q, r.play), KAMI.kamiShown(q, viaJson(r.play))], ['miss', value, value], at);
    const back = KAMI.kamiAct(q, r.play, BACK).play;
    if (back.built.length) hidden(back);
    const solved = KAMI.kamiAct(q, place(q, answer).play, SEND);
    assert.deepEqual([solved.result, KAMI.kamiShown(q, solved.play)], ['solved', KAMI.kamiValue(q, answer)], at);
  }
});
test('見せない: まちがいの一言は、おしい時も ちがう時も 同じ1文。神は、今までどおり言い分ける', () => {
  for (const mode of ['zkami', 'kami']) {
    const said = new Map();
    for (const [at, q] of oneOfEach(mode)) {
      if (q.op === 'add' || q.kind === 'fermat') continue;
      // 条件には合うが いちばん ではない札（おしい）と、合わない札
      const near = { lcm: () => q.answer.concat(2), gcd: () => q.answer.slice(1), square: () => q.answer.concat(new Array(q.power).fill(2)), divisors: () => { const list = q.answer.slice(), a = Math.min(...list), b = Math.max(...list); return list.map(p => (p === a ? b : p === b ? a : p)); } }[q.kind]();
      const far = [q.keys.find(k => !q.answer.includes(k) && !(q.nums || [q.n || 1]).some(n => n % k === 0))];
      for (const cards of [near, far]) {
        const { ok, fits } = KAMI.kamiCheck(q, cards), r = KAMI.kamiAct(q, place(q, cards).play, SEND);
        if (ok || r.result !== 'miss') continue;
        const key = String(fits); said.set(key, (said.get(key) || new Set()).add(r.text));
      }
      assert.ok(said.size, at);
    }
    assert.deepEqual([...said.keys()].sort(), ['false', 'true'], `${mode}: おしい札と ちがう札の両方を試した`);
    const all = new Set([...said.values()].flatMap(s => [...s]));
    if (mode === 'zkami') assert.deepEqual([...all], ['ちがうよ。もういちど かんがえよう']);
    else assert.ok(![...said.get('true')].some(t => said.get('false').has(t)), 'おしい時の文は別');
  }
});
test('見せない: 印を足す前の版が保存した神の やりかけを読み直しても、今までと同じ（二乗の差は見えず、ほかは見える）', { skip }, () => {
  const OLD = before('kami'), seen = new Set();
  for (const stage of STAGES) for (const q of roomOf(OLD, stage, CORE.makeRng(stage + 20)).map(viaJson)) {
    const cards = q.keys.slice(-(q.need || 2)), { play } = place(q, cards), shown = KAMI.kamiShown(q, viaJson(play));
    assert.equal(shown, q.kind === 'fermat' ? null : KAMI.kamiValue(q, cards));
    assert.equal(KAMI.kamiShownLine(q, play).endsWith('？'), q.kind === 'fermat');
    seen.add(q.kind);
  }
  assert.equal(seen.size, 6);
});

/* ---------- 回の進み・経験値・難しさ ---------- */
// misses は、問題ごとの おてつきの数。いのちが尽きたら終わる
function playRun(stage, misses, params = {}) {
  const rng = CORE.makeRng(stage);
  let run = CORE.startRun({ mode: 'zkami', land: 'pf', stage, ...params });
  for (const n of misses) {
    run = CORE.runNextQuestion(run, rng, {});
    if (!run.q) break;
    run = { ...run, play: { ...run.play, mistakes: Math.min(n, CORE.missLimit(run)) } };
    run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
  }
  return CORE.runSummary(run);
}
const full = stage => CORE.stageRule({ mode: 'zkami', land: 'pf', stage }).total, clean = stage => new Array(full(stage)).fill(0);
test('回: おてつき0でクリアすると★3・いのちが残ればクリアで★2・尽きたら その場で終わってクリアにならない。図鑑・リベンジへ残す物は無い', () => {
  for (const stage of STAGES) {
    const { lives } = KAMI.kamiStage(stage, 'zkami'), perfect = playRun(stage, clean(stage)), out = playRun(stage, [0, lives, ...clean(stage)]);
    assert.deepEqual([perfect.cleared, perfect.stars, perfect.answered, perfect.livesLeft], [true, 3, full(stage), lives]);
    assert.deepEqual([out.done, out.cleared, out.stars, out.answered, out.livesLeft, out.xp.total], [true, false, 0, 2, 0, 0]);
    if (lives > 1) assert.deepEqual((s => [s.cleared, s.stars, s.livesLeft])(playRun(stage, [1, ...clean(stage).slice(1)])), [true, 2, 1]);
    for (const { items } of [perfect, out]) assert.deepEqual(items, { primes: {}, kiraPrimes: [], cards: [], missed: [] });
  }
});
test('経験値: おまけは鬼の1.5倍・★3の後は半分・いちばん多い回（レベル99・全部いっぱつ・ボス）でも1回の上限に届かず、記録に入る数と同じ', () => {
  const oni = stage => CORE.stageRule({ mode: 'oni', land: 'pf', stage }) && (() => { let run = CORE.startRun({ mode: 'oni', land: 'pf', stage }); const rng = CORE.makeRng(1); while (!CORE.runSummary(run).done) run = CORE.runAnswer(CORE.runNextQuestion(run, rng, {}), { solvedBy: 'first' }); return CORE.runSummary(run).xp.bonus; })();
  let s = runAll(fresh(), [...toZkami(), ...upTo('zkami', 7)]);
  for (const stage of STAGES) {
    const { xp } = playRun(stage, clean(stage)), top = playRun(stage, clean(stage), { level: 99 }).xp;
    assert.deepEqual([xp.bonus, playRun(stage, clean(stage), { replayHalf: true }).xp.bonus], [oni(stage) * 1.5, oni(stage) * 0.75]);
    assert.ok(top.total < 2000, `${stage}面 ${top.total}`);
    const r = apply(s, end({ stage, xp: top }));
    assert.equal(r.state.xp - s.xp, top.total, '結果の画面の合計と、記録に入る数が同じ');
    s = r.state;
  }
});
test('難しさ: 考えない解き手は 2% 未満・正しい解き手は 100%・どの解き手でも神より上がらない。置きまちがえる解き手では、どの間も神より低く、8面は神の半分以下', async () => {
  const { SOLVERS, kamiRate, meets } = await import('./kami-rates.mjs'), { slipRate, SLIPS } = await import('./zkami-rates.mjs');
  for (const stage of STAGES) {
    for (const name of Object.keys(SOLVERS)) { const v = kamiRate(stage, name, 300, 'zkami'), was = kamiRate(stage, name, 300); assert.ok(meets(name, v, stage) && v <= was, `${stage} ${name} ${v}／${was}`); }
    for (const e of SLIPS) { const v = slipRate('zkami', stage, e, { runs: 400 }), was = slipRate('kami', stage, e, { runs: 400 }); assert.ok(v < was && (stage < 8 || v <= was / 2), `${stage} ${e} ${v}／${was}`); }
  }
});
