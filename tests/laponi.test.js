'use strict';
// 裏（鬼ハード）（mode 'lapOni'。元の遊び方は鬼ハードの 'oni'）の試験。決まり・出る数・開く条件・鍵の文の元・知らせ・記録・公開中の版との同期・難しさの線。
// これを足す前の版（main の 142c1ae）は before-laponi.js が git から読む。画面の流れは overlay-check.mjs と lap2-check.mjs。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const { before, skip } = require('./before-laponi.js');

const MODE = 'lapOni', LANDS = CORE.MODE_TABLE[MODE].lands, STAGES = [1, 2, 3, 4, 5, 6, 7, 8], BOSS = CORE.RULES.BOSS_STAGE;
const D = { tz: 540 }, T0 = Date.parse('2027-01-01T03:00:00Z'), CTX = { recent: [], kotowaza: require('../kotowaza-data.js') };
const viaJson = v => JSON.parse(JSON.stringify(v)), same = (a, b, why) => assert.equal(JSON.stringify(a), JSON.stringify(b), why);
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'n' + (++ids), mode: MODE, land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const upTo = (mode, land, top) => Array.from({ length: top }, (_, i) => end({ mode, land, stage: i + 1 }));
const fresh = () => STATE.newState(T0, 'x', D);
const apply = (s, ev) => { const r = STATE.applyEvent(s, ev, T0, D); assert.ok(r.applied, JSON.stringify(ev)); return r; };
const runAll = (s, events) => events.reduce((x, ev) => apply(x, ev).state, s);
const rule = (stage, mode = MODE, land = 'pf', level = 1) => CORE.stageRule({ mode, land, stage, level });
const isMany = q => q.factors.length >= 3;

/* ---------- 決まり ---------- */
test('決まり: 問題の数・いのち・段・ボスは、表の鬼と同じ。1〜3面は割った後の数、4面からは選んだ素数も見えない。チャンス1回の面は無い', () => {
  for (const land of LANDS) for (const stage of STAGES) for (const level of [1, 10, 45]) {
    const { binds, ...mine } = rule(stage, MODE, land, level);
    assert.deepEqual(mine, rule(stage, 'oni', land, level), `${land} ${stage}面`);
    if (land === 'pf') assert.deepEqual(binds, stage < 4 ? { blind: true } : { blind: true, nolist: true }, `${stage}面`);
    assert.ok(!binds.once, `${land} ${stage}面`);
  }
});
test('決まり: クリアのおまけ・★は表の鬼と同じ。図鑑・リベンジには何も渡さず、キラも出ない', () => {
  for (const land of LANDS) for (const stage of STAGES) for (const [level, replayHalf] of [[1, false], [30, false], [45, true]]) {
    const play = mode => {
      const rng = CORE.makeRng(9);
      let run = CORE.startRun({ mode, land, stage, level, replayHalf });
      for (let i = 0; !CORE.runSummary(run).done; i++) {
        run = CORE.runNextQuestion(run, rng, CTX);
        if (mode === MODE) assert.equal(run.kira, false);
        run = CORE.runAnswer({ ...run, play: { ...run.play, mistakes: i === 1 && rule(stage, MODE, land).lives > 1 ? 1 : 0 } }, { solvedBy: i === 1 && rule(stage, MODE, land).lives > 1 ? 'retry' : 'first' });
      }
      return CORE.runSummary(run);
    };
    const mine = play(MODE), base = play('oni');
    assert.ok(base.xp.bonus > 0 && mine.cleared);
    assert.deepEqual([mine.xp.bonus, mine.stars, mine.livesLeft], [base.xp.bonus, base.stars, base.livesLeft], `${land} ${stage}面 級${level}`);
    assert.deepEqual(mine.items, { primes: {}, kiraPrimes: [], cards: [], missed: [] });
  }
});

/* ---------- 出る数 ---------- */
const draw = (core, mode, stage, count, seed = stage) => { const rng = core.makeRng(seed), run = core.startRun({ mode, land: 'pf', stage }); return Array.from({ length: count }, () => core.runNextQuestion(run, rng, CTX).q); };
test('森: たくさん掛けた数は、同じ素数を2回以上・違う素数を2つ以上 使う数だけ。ほかの種類・上限・種類ごとの割合は表の鬼と同じ', () => {
  for (const stage of STAGES) {
    const mine = draw(CORE, MODE, stage, 6000), base = draw(CORE, 'oni', stage, 6000), kinds = q => new Set(q.factors).size;
    const most = list => Math.max(...list.filter(isMany).map(q => q.n)), share = (list, is) => list.filter(is).length / list.length;
    for (const q of mine.filter(isMany)) assert.ok(kinds(q) > 1 && kinds(q) < q.factors.length, `${stage}面 ${q.n}`);
    assert.ok(base.some(q => isMany(q) && kinds(q) === q.factors.length), '表の鬼には、1回ずつの数も出る');
    assert.ok(most(mine) <= most(draw(CORE, 'oni', stage, 40000)), `${stage}面 上限`);
    for (const is of [isMany, q => q.factors.length === 1, q => q.factors.length === 2 && q.factors[0] === 3]) assert.ok(Math.abs(share(mine, is) - share(base, is)) < 0.03, `${stage}面 ${share(mine, is)} ${share(base, is)}`);
    assert.ok(new Set(mine.filter(isMany).map(q => q.n)).size >= rule(stage).total * 5, `${stage}面 種類`);
    for (const q of mine) assert.deepEqual([q.hints, q.quiet, q.blind, Boolean(q.nolist), q.hint, 'once' in q], [false, true, true, stage >= 4, base[0].hint, false]);
  }
});
test('森: 裏（鬼）を先に出してから表の鬼を出しても、表の鬼の数の列は前の版と同じ。逆の順でも、裏（鬼）の列は変わらない（問題の控えが混ざらない）', { skip }, () => {
  const file = path.join(__dirname, '..', 'adventure-core.js'), source = fs.readFileSync(file, 'utf8');
  const load = () => { const m = new Module(file); m.filename = file; m.require = id => require(id.startsWith('.') ? path.join(__dirname, '..', id) : id); m._compile(source, file); return m.exports; };   // 控えが空の、新しい部品
  const lapFirst = load(), oniFirst = load(), list = (core, mode) => STAGES.map(stage => draw(core, mode, stage, 400));
  const lapA = list(lapFirst, MODE), oniA = list(lapFirst, 'oni'), oniB = list(oniFirst, 'oni'), lapB = list(oniFirst, MODE), old = list(before('core'), 'oni');
  same(oniA, old);
  same(oniB, old);
  same(lapA, lapB);
  assert.notEqual(JSON.stringify(lapA), JSON.stringify(oniA));
});
test('森: 最後の素数を押すと、割れずに いのちが減り、そうと言う。「素数だ！」で終わる。いのちが尽きたら、その場で終わる', () => {
  for (const stage of STAGES) {
    const { lives } = rule(stage), start = CORE.runNextQuestion(CORE.startRun({ mode: MODE, land: 'pf', stage }), CORE.makeRng(stage), CTX);
    let run = start, q = run.q;
    for (let seed = 1; !isMany(q); seed++) { run = CORE.runNextQuestion(CORE.startRun({ mode: MODE, land: 'pf', stage }), CORE.makeRng(seed), CTX); q = run.q; }
    let { play } = run;
    for (const p of q.factors.slice(0, -1)) { const r = CORE.pfAct(q, play, { type: 'tap', p }); assert.equal(r.result, 'divided'); play = r.st; }
    const last = CORE.pfAct(q, play, { type: 'tap', p: q.factors.at(-1) });
    assert.deepEqual([last.result, last.hint, last.st.rem], ['miss', CORE.LAST_PRIME_HINT, play.rem]);
    assert.equal(CORE.runSummary({ ...run, play: last.st }).livesLeft, lives - 1);
    assert.equal(CORE.pfAct(q, play, { type: 'declare' }).result, 'finished');
    const out = CORE.runAnswer({ ...run, play: { ...play, mistakes: lives } }, { solvedBy: 'first' }), sum = CORE.runSummary(out);
    assert.deepEqual([sum.done, sum.cleared, sum.livesLeft, sum.xp.total, sum.toGo.questions], [true, false, 0, 0, rule(stage).total]);
    assert.equal(CORE.runNextQuestion(out, CORE.makeRng(1), CTX), out);
  }
});

/* ---------- 開く面と、鍵の文の元 ---------- */
const open = (s, land = 'pf', mode = MODE) => STATE.tierOpen(s, mode, land);
// 組の記録: ハードのボス boss（済・未） × 表の鬼を oni 面まで × 裏（ハード）を前から遊んだか old
const shaped = (land, { boss, oni, old }) => runAll(fresh(), [...upTo('stage', land, 2), ...upTo('ura', land, boss ? BOSS : BOSS - 1), ...upTo('oni', land, oni), ...(old ? upTo('lap2', land, 2) : [])]);
test('開く面: ハードのボスをクリアするまでは0。クリアしていれば、表の鬼でクリアした面まで。鍵の文の元（次にクリアする所）も、全部の組で そのとおり', () => {
  for (const land of LANDS) for (const boss of [false, true]) for (let oni = 0; oni <= BOSS; oni++) for (const old of [false, true]) {
    const s = shaped(land, { boss, oni, old }), why = JSON.stringify({ land, boss, oni, old }), opens = boss ? oni : 0;
    assert.equal(open(s, land), opens, why);
    assert.equal(STATE.summary(s, T0, D).tiers[MODE][land].open, opens, why);
    for (const stage of STAGES) assert.deepEqual(STATE.openNeed(s, MODE, land, stage), stage <= opens ? null : boss ? { mode: 'oni', stage } : { mode: 'ura', stage: BOSS }, `${why} ${stage}面`);
    // 裏（鬼）を自分でクリアしても、先の面は開かない。門が閉じていれば、記録があっても閉じたまま
    const played = runAll(s, [end({ land, stage: Math.max(1, opens) }), end({ land, stage: BOSS })]);
    assert.equal(open(played, land), opens, `${why} 自分のクリアの後`);
  }
});
test('鍵の文の元: ほかの遊び方では、今までの開く条件（openRule）と、すぐ前の面のまま', () => {
  const s = fresh(), rows = Object.keys(CORE.MODE_TABLE).filter(mode => mode !== 'stage' && CORE.MODE_TABLE[mode].lands.length && mode !== MODE);
  assert.ok(rows.length >= 6);
  for (const mode of rows) { const { after, at } = STATE.openRule(mode); assert.deepEqual(STATE.openNeed(s, mode, 'pf'), { mode: after, stage: at }, mode); }
  const far = runAll(s, [...upTo('stage', 'pf', 2), ...upTo('ura', 'pf', 2), ...upTo('oni', 'pf', 1)]);
  assert.deepEqual([STATE.openNeed(far, 'ura', 'pf', 3), STATE.openNeed(far, 'ura', 'pf', 4), STATE.openNeed(far, 'oni', 'pf', 3), STATE.openNeed(far, 'kami', 'pf', 5)], [null, { mode: 'ura', stage: 3 }, { mode: 'oni', stage: 2 }, { mode: 'oni', stage: 2 }]);
  const old = runAll(s, upTo('lap2', 'pf', 2));   // ハードのボスの前から、裏（ハード）を遊んでいた国
  assert.deepEqual([STATE.openNeed(old, 'lap2', 'pf', 3), STATE.openNeed(old, 'lap2', 'pf', 5), STATE.openNeed(old, 'lapPlain', 'pf', 1)], [null, { mode: 'lap2', stage: 3 }, { mode: 'ura', stage: BOSS }]);
  for (const mode of ['stage', 'tower', 'lapKami', 'constructor', undefined]) assert.equal(STATE.openNeed(s, mode, 'pf'), null, String(mode));
});
test('知らせ: ハードのボスの回に出る「裏が開いた」は1件だけで、裏（鬼）の名前では出ない。表の鬼のクリアで面が増えた時も、裏（鬼）をクリアした時も、裏（鬼）の知らせは出ない', () => {
  const told = r => r.rewards.filter(x => x.type === 'unlock').map(x => x.what);
  for (const land of LANDS) for (let oni = 0; oni <= BOSS; oni++) {
    const near = shaped(land, { boss: false, oni, old: false }), won = apply(near, end({ mode: 'ura', land, stage: BOSS }));
    assert.deepEqual(told(won), ['lap2'], `鬼 ${oni}面`);
    if (oni === BOSS) continue;
    const next = apply(won.state, end({ mode: 'oni', land, stage: oni + 1 }));
    assert.deepEqual([open(won.state, land), open(next.state, land)], [oni, oni + 1]);
    assert.ok(told(next).every(what => !what.startsWith('lap')), told(next).join());
    assert.deepEqual(told(apply(next.state, end({ land, stage: oni + 1 }))), []);
  }
});

/* ---------- 記録 ---------- */
test('記録: 終わりは tiers.lapOni だけに残り、ほかの遊び方・成績・リベンジ・図鑑は動かない。答えは日の問題数だけに入る', () => {
  for (const land of LANDS) {
    const s = shaped(land, { boss: true, oni: 4, old: true }), { q } = CORE.runNextQuestion(CORE.startRun({ mode: MODE, land, stage: 4 }), CORE.makeRng(1), CTX);
    const next = runAll(s, [{ type: 'answer', eid: 'a' + (++ids), mode: MODE, land, d: q.d, solvedBy: 'shown', q: CORE.questionRef(q), primes: q.factors, kira: true, card: null, marks: { horn: true } }, end({ land, stage: 4, stars: 3 })]);
    assert.deepEqual([STATE.tierStage(next, MODE, land, 4), Object.keys(next.tiers).filter(k => JSON.stringify(next.tiers[k]) !== JSON.stringify(s.tiers[k]))], [{ stars: 3, clears: 1, plays: 1 }, [MODE]]);
    for (const k of ['stats', 'rating', 'review', 'primes', 'marks', 'cards', 'lands']) assert.deepEqual(next[k], s[k], `${land} ${k}`);
    const read = STATE.validateState(viaJson(next), D);
    assert.deepEqual([read.fixed, JSON.stringify(read.state)], [[], JSON.stringify(next)]);
  }
});

/* ---------- 公開中の版（偽の受け口だけ。外へは通信しない） ---------- */
const G = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas/adventure-sync.js'), 'utf8'), G);
const TOKEN = 'kakuu-no-aikotoba-0123456789', PLACE = 'https://script.google.com/macros/s/KAKUU_noBasho-1/exec';
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };
function makeCloud() {
  const c = { cur: G.blank_(), now: T0, timers: [] };
  c.fetch = async (_, init) => {
    const r = G.judge_(c.cur, JSON.parse(init.body), TOKEN), text = JSON.stringify(r.out);
    if (r.next) c.cur = r.next;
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
  const part = name => (old ? before(name) : require(`../adventure-${name}.js`)), deps = { state: part('state'), core: part('core'), speed: part('speed') };
  storage.setItem('advcfg_sync', JSON.stringify({ u: PLACE, t: TOKEN }));
  const store = part('store').create({ tz: 540, ...deps, newId: () => 'save-' + (++ids) });
  store.open({ storage, now: c.now });
  const sync = part('sync').create({
    store, state: deps.state, core: deps.core, storage, now: () => c.now, fetch: c.fetch, random: () => ((++ids * 7919) % 1000) / 1000, onAdopt() {},
    setTimeout: (f, ms) => { const t = { f, at: c.now + ms }; c.timers.push(t); return t; }, clearTimeout: t => { c.timers = c.timers.filter(x => x !== t); }
  });
  const put = async (...events) => { for (const ev of events) assert.ok(store.commit(ev, c.now).applied, JSON.stringify(ev)); sync.touch(); await c.pass(5000); };
  sync.boot(); await settle();
  return { storage, put, kind: () => sync.status().kind, tiers: () => viaJson(store.get().tiers), refuse: ev => store.commit(ev, c.now).applied };
}
test('番号 6 の前の版: 裏（鬼）の入った番号 7 の記録の前では「新しい版」で止まり、書かず、消さない。遊んだ分はその端末に残り、今の版で読み込み直すと戻る。同じ端末で2回保存しても、裏（鬼）は欠けない。前の版では、裏（鬼）の回は受けない', { skip }, async () => {
  const c = makeCloud(), other = await device(c, { old: true }), saved = st => JSON.parse(st.getItem('adv_state_v1')), uras = tiers => [1, 2, 3].map(i => tiers.ura.pf.stages[i].clears);
  await other.put(...upTo('stage', 'pf', 2), ...upTo('ura', 'pf', 8));
  assert.deepEqual([other.kind(), c.cur.shape], ['ok', 6]);
  const mine = await device(c);   // 今の版は、前の版が送った記録を取り込んでから遊ぶ
  await mine.put(...upTo('oni', 'pf', 2), end({ stage: 1, stars: 3 }), end({ stage: 2, cleared: false, stars: 0 }));
  const want = mine.tiers()[MODE], cloud = JSON.stringify(c.cur);
  assert.deepEqual([mine.kind(), c.cur.shape, uras(mine.tiers()), JSON.parse(c.cur.text).tiers[MODE], want.pf.stages[1], want.pf.stages[2]], ['ok', 7, [1, 1, 1], want, { stars: 3, clears: 1, plays: 1 }, { stars: 0, clears: 0, plays: 1 }]);
  // もう1台の前の版は止まる。遊んだ分は、その端末にだけ残る
  const idle = STORE.memoryStorage();
  for (let i = 0; i < other.storage.length; i++) idle.setItem(other.storage.key(i), other.storage.getItem(other.storage.key(i)));
  const stopped = await device(c, { old: true, storage: other.storage });
  assert.equal(stopped.kind(), 'newer');
  for (let i = 1; i <= 3; i++) await stopped.put(end({ mode: 'ura', stage: i }));
  await c.pass(65000);
  assert.deepEqual([stopped.kind(), JSON.stringify(c.cur), uras(saved(other.storage).tiers)], ['newer', cloud, [2, 2, 2]]);
  // 今の版で読み込み直す。止まっている間に遊んでいなければ、そのままそろう。遊んでいれば、どちらも消さずに、どちらで続けるかを聞く
  const reloaded = await device(c, { storage: idle });
  await c.pass(65000);
  assert.deepEqual([reloaded.kind(), reloaded.tiers(), JSON.stringify(c.cur)], ['ok', mine.tiers(), cloud]);
  const asked = await device(c, { storage: other.storage });
  await c.pass(65000);
  assert.deepEqual([asked.kind(), uras(asked.tiers()), JSON.stringify(c.cur)], ['conflict', [2, 2, 2], cloud]);
  // 同じ端末の、前の版の窓
  const window2 = await device(c, { old: true, storage: mine.storage });
  assert.equal(window2.refuse(end({ stage: 1 })), false);
  for (let i = 1; i <= 2; i++) await window2.put(end({ mode: 'ura', stage: i }));
  assert.deepEqual([window2.kind(), JSON.stringify(c.cur), saved(mine.storage).tiers[MODE], uras(saved(mine.storage).tiers)], ['newer', cloud, want, [2, 2, 1]]);
  const last = await device(c, { storage: mine.storage });
  await c.pass(65000);
  const sent = JSON.parse(c.cur.text).tiers;
  assert.deepEqual([last.kind(), last.tiers()[MODE], sent[MODE], uras(sent)], ['ok', want, want, [2, 2, 1]]);
  // 今の版の別の端末が取り込み、裏をもう1面進めて送る。裏のある端末が開き直して取り込んでも、両方の分がある
  const second = await device(c);
  await second.put(end({ stage: 3 }));
  const both = { ...want, pf: { stages: { ...want.pf.stages, 3: { stars: 2, clears: 1, plays: 1 } } } };
  assert.deepEqual([second.kind(), JSON.parse(c.cur.text).tiers[MODE]], ['ok', both]);
  const joined = await device(c, { storage: mine.storage });
  await c.pass(65000);
  assert.deepEqual([joined.kind(), joined.tiers(), saved(mine.storage).tiers[MODE], JSON.parse(c.cur.text).tiers[MODE]], ['ok', second.tiers(), both, both]);
});

/* ---------- 難しさの線 ---------- */
// 率の表は `hard-rates.mjs lapOni` が6000回・20000回で出す。ここは線の固定だけなので、面・手は全部のまま、回数を少なくする（少ない回数でも、ぶれで逆にならない手だけ）
test('難しさ: どの面も、割れ方を知らない手ではクリアできず、計算しない押し方・いちばん得な手は表の鬼より楽にならない。完ぺきの遊び手は必ずクリアできる', async () => {
  const { forestRate, smallOnlyRate, UNKNOWING, mashRate, MASH_HANDS, livesBest, mashLine } = await import('./hard-rates.mjs');
  for (const stage of STAGES) {
    assert.equal(forestRate(MODE, stage, '完ぺき', 100, 'oni'), 1);
    for (const [top, label] of UNKNOWING) assert.ok(smallOnlyRate(stage, top, 800, MODE) < mashLine(stage), `${stage}面 ${label}`);
    for (const [way, gap, label] of MASH_HANDS) assert.ok(mashRate(stage, way, gap, 400, MODE) <= mashRate(stage, way, gap, 400, 'oni'), `${stage}面 ${label}`);
    for (const name of ['count', 'set']) { const [base, mine] = ['oni', MODE].map(mode => livesBest(mode, stage, name, 8000)); assert.ok(mine <= base, `${stage}面 いちばん得な手 ${name} 鬼 ${base}・裏（鬼） ${mine}`); }
  }
  for (const stage of [1, 2, 3]) assert.ok(forestRate(MODE, stage, 'じょうず', 1500, 'oni') < forestRate('oni', stage, 'じょうず', 1500), `${stage}面 じょうず`);
});
