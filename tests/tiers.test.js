'use strict';
// 記録の中の「ある時だけの項目」（神ハードの kami・対戦の speedKami と speedZettai）と、対戦の強さ「神」「絶対神」の記録の側の試験。
// 記録・端末の控え・クラウド保存をまとめて見る。前の版（1f385ad。神ハードまでの版）は before-speedkami.js が git から読む。
// クラウドの受け口は、本物の gas/adventure-sync.js の判定（judge_）を使う偽物で、外へは通信しない。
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
const { before, skip, news, trim } = require('./before-speedkami.js');

const viaJson = v => JSON.parse(JSON.stringify(v));
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const D = { tz: 540 }, T0 = '2026-12-28', at = day => Date.parse(day + 'T03:00:00Z');   // 日本時間の昼
let no = 0;
const eid = () => 't' + (++no);
const fresh = () => STATE.newState(at(T0), 'x', D);
const apply = (s, ev, deps = D) => STATE.applyEvent(s, ev, at(T0), deps);
const run = (s, events) => events.reduce((x, ev) => { const r = apply(x, ev); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
const duel = (strength, over) => ({ type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, strength, shards: 10, won: true, stars: 2, ms: 60000, ...over });
const lose = (strength, over) => duel(strength, { won: false, shards: 4, stars: 0, ...over });
const end = over => ({ type: 'runEnd', eid: eid(), mode: 'kami', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 6, comboMax: 6, ms: 1000, ...over });
const missed = over => end({ cleared: false, stars: 0, xp: { total: 0 }, ...over });
const gain = () => end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 });
const oldDeps = () => ({ tz: 540, state: before('state'), core: before('core'), speed: before('speed') });
const ORDER = ['ura', 'oni', 'speedOni', 'kami', 'speedKami', 'speedZettai'];

/* ---------- 今までの遊び方は、前の版と同じ ---------- */
test('記録: 今までの遊び方の出来事を何百も続けても、前の版と1文字も同じ記録・同じ知らせ・同じ指紋・同じ summary になる', { skip }, () => {
  const OLD = before('state'), deps = oldDeps(), rng = CORE.makeRng(20261228), pick = list => list[Math.floor(rng() * list.length)];
  const modes = ['stage', 'ura', 'trial', 'oni', 'kami', 'tower', 'review'];
  const make = {
    answer() {
      const mode = pick(['stage', 'ura', 'trial', 'oni', 'kami', 'tower', 'review', 'chest']), land = ['oni', 'kami'].includes(mode) ? 'pf' : pick(CORE.LANDS), d = 1 + Math.floor(rng() * 12);
      const q = CORE.genQuestion(land, d, CORE.makeRng(++no), { kotowaza: KOTOWAZA });
      return { type: 'answer', eid: eid(), mode, land, d, solvedBy: pick(['first', 'first', 'retry', 'shown']), q, primes: q.factors, kira: rng() < 0.2, marks: { horn: rng() < 0.5 }, card: q.t };
    },
    runEnd() {
      const mode = pick(modes), cleared = rng() < 0.7;
      return end({ mode, land: ['oni', 'kami'].includes(mode) ? 'pf' : pick(CORE.LANDS), stage: 1 + Math.floor(rng() * 8), floor: 1 + Math.floor(rng() * 9), cleared, stars: cleared ? 1 + Math.floor(rng() * 3) : 0, xp: { total: cleared ? 40 : 0 } });
    },
    speedEnd() {
      const strength = pick(['easy', 'normal', 'hard', 'oni', 'oni', undefined, 'x', 'constructor']), won = rng() < 0.6;
      return rng() < 0.2 ? { type: 'speedEnd', eid: eid(), mode: 'solo', level: 1 + Math.floor(rng() * 8), shards: 7, ms: 60000, strength } : duel(strength, { rival: Math.floor(rng() * 8), won, shards: won ? 10 : 3, stars: won ? pick([1, 2, 3]) : 0 });
    },
    chest: () => ({ type: 'chest', eid: eid(), land: pick(CORE.LANDS), stage: 1 + Math.floor(rng() * 8), solved: rng() < 0.5, xp: { total: 30 } })
  };
  let a = OLD.newState(at(T0), 'x', deps), b = fresh();
  // 新しく増えた知らせは3つだけ: 鬼に初めて勝った時の「神が ひらいた」と、神ハードのクリアで「絶対神ハードが ひらいた」と、ハードのボスの初めてのクリアで「裏（ハード）が ひらいた」（裏の開く条件を足したため）。前の版は どれも知らないので、比べる時にだけ除き、出るべき時に出ている事をここで確かめる
  // 後から遊べるようになった国の知らせ（news）も、比べる時にだけ除く
  const isNew = r => r.type === 'unlock' && ['speedKami', 'zkami', 'lap2'].includes(r.what), told = [];
  const seen = new Set();
  for (let i = 0; i < 700; i++) {
    const kind = pick(['answer', 'runEnd', 'speedEnd', 'chest']), ev = make[kind](), now = at(T0) + Math.floor(i / 40) * 86400000, where = JSON.stringify(ev);
    const x = OLD.applyEvent(a, ev, now, deps), y = STATE.applyEvent(b, ev, now, D);
    const firstOni = y.applied && ev.type === 'speedEnd' && ev.mode === 'vs' && ev.strength === 'oni' && ev.won && !STATE.speedOniOf(b, ev.rival).wins;
    const opened = ev.mode === 'kami' && !STATE.tierOpen(b, 'zkami', 'pf') && STATE.tierOpen(y.state, 'zkami', 'pf') > 0;
    const beaten = ev.type === 'runEnd' && ev.mode === 'ura' && ev.stage === 8 && ev.cleared && !STATE.tierStage(b, 'ura', ev.land, 8).clears;
    assert.deepEqual(y.rewards.filter(isNew), firstOni ? [{ type: 'unlock', what: 'speedKami', rival: ev.rival }] : opened ? [{ type: 'unlock', what: 'zkami', land: 'pf' }] : beaten ? [{ type: 'unlock', what: 'lap2', land: ev.land }] : [], where);
    if (firstOni) told.push(ev.rival);
    const later = news(y.rewards, b, y.state);
    assert.equal(JSON.stringify([y.applied, y.rewards.filter(r => !isNew(r) && !later.includes(r)), y.state]), JSON.stringify([x.applied, x.rewards, x.state]), where);
    a = x.state; b = y.state;
    if (y.applied) seen.add([ev.type, ev.mode, ev.strength].join());
    if (i % 25 === 0) {
      assert.equal(SYNC.fingerprint(b), before('sync').fingerprint(a, deps));
      const sum = trim(STATE.summary(b, now, D)), { speedKami, speedZettai, ...tiers } = sum.tiers, was = OLD.summary(a, now, deps);
      assert.deepEqual({ ...sum, tiers }, was);
      assert.deepEqual([speedKami.length, speedZettai.length], [8, 8]);
      assert.equal(JSON.stringify(STATE.validateState(viaJson(b), D)), JSON.stringify(OLD.validateState(viaJson(a), deps)));
    }
  }
  for (const what of ['runEnd,kami,', 'speedEnd,vs,oni', 'speedEnd,vs,', 'speedEnd,vs,x', 'answer,ura,', 'chest,,']) assert.ok([...seen].some(k => k.startsWith(what)), what);
  assert.ok(told.length > 0 && new Set(told).size === told.length, told.join());
  assert.deepEqual(Object.keys(b.tiers), ORDER.slice(0, 4));
});

/* ---------- 対戦の神・絶対神の記録 ---------- */
test('記録: 開く条件は、鬼＝ふつうで1勝・神＝鬼で1勝・絶対神＝神で1勝。勝ち負けは、その強さの所にだけ残る', () => {
  const opens = (s, i = 0) => ['oni', 'kami', 'zettai'].map(k => STATE.speedTierOf(s, k, i).open);
  let s = fresh();
  assert.deepEqual([opens(s), STATE.speedTierOf(s, 'kami', 0), STATE.speedTierOf(s, 'zettai', 7)], [[false, false, false], { open: false, wins: 0, losses: 0 }, { open: false, wins: 0, losses: 0 }]);
  s = run(s, [lose('hard')]); assert.deepEqual(opens(s), [false, false, false]);
  s = run(s, [duel('easy')]); assert.deepEqual(opens(s), [true, false, false]);
  s = run(s, [lose('oni')]); assert.deepEqual([opens(s), Object.keys(s.tiers)], [[true, false, false], ORDER.slice(0, 3)]);
  s = run(s, [duel('oni')]); assert.deepEqual([opens(s), Object.keys(s.tiers)], [[true, true, false], ORDER.slice(0, 3)]);
  const { rivals } = s.speed, { speedOni } = s.tiers;
  s = run(s, [lose('kami')]); assert.deepEqual([opens(s), STATE.speedTierOf(s, 'kami', 0)], [[true, true, false], { open: true, wins: 0, losses: 1 }]);
  s = run(s, [duel('kami'), duel('kami', { rival: 3 })]);
  assert.deepEqual([opens(s), opens(s, 3), STATE.speedTierOf(s, 'kami', 0), STATE.speedTierOf(s, 'kami', 3)], [[true, true, true], [false, true, true], { open: true, wins: 1, losses: 1 }, { open: true, wins: 1, losses: 0 }]);
  s = run(s, [duel('zettai'), lose('zettai'), lose('zettai')]);
  assert.deepEqual(STATE.speedTierOf(s, 'zettai', 0), { open: true, wins: 1, losses: 2 });
  assert.deepEqual([s.speed.rivals, s.tiers.speedOni, Object.keys(s.tiers)], [rivals, speedOni, ['ura', 'oni', 'speedOni', 'speedKami', 'speedZettai']]);
  const { tiers } = STATE.summary(s, at(T0), D);
  assert.deepEqual([tiers.speedKami[3], tiers.speedZettai[0], tiers.speedZettai[1]], [{ open: true, wins: 1, losses: 0 }, { open: true, wins: 1, losses: 2 }, { open: false, wins: 0, losses: 0 }]);
  for (const bad of [duel('kami', { rival: 8 }), duel('zettai', { shards: -1 }), duel('kami', { rival: '0' })]) assert.equal(apply(s, bad).applied, false);
  const again = STATE.validateState(viaJson(s), D);
  assert.deepEqual([again.fixed, JSON.stringify(again.state)], [[], JSON.stringify(s)]);
});

test('記録: 自分に勝ち・負けの記録がある神・絶対神は、1つ前の強さに勝った記録が無くても開いている（古い版が書いたクラウドの記録を、聞かずに取り込んだ後）', () => {
  const opens = s => ['kami', 'zettai'].map(k => STATE.speedTierOf(s, k, 0).open), before = run(fresh(), [duel('hard')]);
  // 神・絶対神を知らない版（形の番号 2）が書いた記録を聞かずに取り込むと、この端末の神・絶対神の記録だけが移る。鬼の勝ちは、取り込んだ記録の方に無い（保護者が選んだ時は、選んだ記録のまま）
  for (const [events, want] of [[['oni', 'kami'], [true, true]], [['oni', 'kami', 'zettai'], [true, true]], [['oni'], [false, false]]]) {
    const own = run(before, events.map(k => duel(k))), carried = STATE.carryTiers(viaJson(before), own, 2), s = carried.state || carried;
    assert.equal(STATE.speedTierOf(s, 'oni', 0).wins, 0);
    assert.deepEqual(opens(s), want, events.join());
  }
  assert.deepEqual(opens(run(before, [lose('kami')])), [true, false]);   // 負けだけでも、1戦した強さは閉じない。勝っていないので、次は開かない
  assert.deepEqual(opens(run(before, [lose('zettai')])), [false, true]);
  assert.deepEqual(opens(before), [false, false]);
});

test('表: 対戦の上の強さの記録の場所は、全部 tiers の並びにある。「ある時だけの項目」は、今の形の番号までに知った物だけ', () => {
  const places = ['ura', 'oni', 'speedOni', ...STATE.TIER_EXTRAS.map(x => x.key)], names = Object.keys(STATE.SPEED_TIERS);
  assert.deepEqual(places, [...ORDER, 'lap2', 'zkami', 'oniRest', 'kamiRest', 'lapPlain', 'lapOni', 'lapKami', 'lapZkami', 'akuma', 'uchu', 'ijigen', 'lapAkuma', 'lapUchu', 'lapIjigen']);
  Object.values(STATE.SPEED_TIERS).forEach(({ key, after }, i) => {
    assert.ok(places.includes(key), key);
    assert.ok(after === null || names.indexOf(after) < i && names.includes(after), String(after));
  });
  for (const { key, since } of STATE.TIER_EXTRAS) assert.ok(Number.isInteger(since) && since <= SYNC.SHAPE, key);
});

// 強さを1つ足した時に、どこかの表へ足し忘れると、名前が undefined になる・相手が待たずに打つ・知らせの回の演出が全部消える
test('表: 強さの id は、対戦・記録・画面・おうちの方の名前・ひらいた知らせ・相手の考える時間で、全部そろう', () => {
  // 画面の表は外へ出していないので、ファイルの文字から その表の所（行の頭の const から、とじる かっこ まで）だけを取り出して作る。値は使わず、鍵だけを見る
  const keysOf = (file, name) => {
    const found = read(file).match(new RegExp(`^( *)const ${name} = ({[^]*?});\n`, 'm'));
    assert.ok(found, `${file} の ${name}`);
    return Object.keys(Function(`return ${found[2]}`)());
  };
  const ids = Object.keys(SPEED.UPPER), tiers = STATE.SPEED_TIERS;
  assert.deepEqual(Object.keys(tiers), ids);
  assert.deepEqual(keysOf('adventure-extra.js', 'SPEED_NAMES'), ids);
  assert.deepEqual(keysOf('adventure-speed-ui.js', 'UPPER'), ids);
  const told = keysOf('adventure-app.js', 'UNLOCKS');
  for (const id of ids) assert.ok(told.includes(tiers[id].key), `${id} の ひらいた知らせ`);
  for (const id of ids.filter(k => SPEED.UPPER[k].formula)) for (let rival = 0; rival < 8; rival++) {
    for (const kind of new Set(SPEED.speedFormulas(rival).map(f => f.kind))) assert.ok(SPEED.speedThinkMs(rival, kind, id) > 0, [id, rival, kind].join());
  }
});

test('記録: 表に無い強さを聞かれたら、開いていない・0勝0敗を返す（落ちない）', () => {
  const s = run(fresh(), [duel('normal'), duel('oni'), duel('kami')]);
  for (const strength of ['x', 'easy', 'constructor', '__proto__', null, undefined]) assert.deepEqual(STATE.speedTierOf(s, strength, 0), { open: false, wins: 0, losses: 0 }, String(strength));
  assert.deepEqual([STATE.speedOniOf(s, 0), STATE.speedTierOf(s, 'kami', 0)], [{ open: true, wins: 1, losses: 0 }, { open: true, wins: 1, losses: 0 }]);
});

test('記録: 神・絶対神の経験値は、初勝利と「3回勝った後は半分」を、その強さの勝ち数で決めて speedXp に聞く。日の数・連続日数・クエストは鬼と同じに進む', () => {
  for (const strength of ['oni', 'kami', 'zettai']) {
    const asked = [], deps = { ...D, speed: { speedXp: o => { asked.push(o); return o.won ? 100 : 0; } } };
    let s = run(fresh(), [duel('normal')]);
    const start = s, step = ev => { const r = apply(s, ev, deps); assert.ok(r.applied); s = r.state; return r; };
    step(lose(strength)); const first = step(duel(strength)); step(duel(strength)); step(duel(strength)); step(duel(strength)); step(lose(strength));
    assert.deepEqual(asked.map(o => [o.strength, o.won, o.firstWin, o.replayHalf]), [[strength, false, false, false], [strength, true, true, false], [strength, true, false, false], [strength, true, false, false], [strength, true, false, true], [strength, false, false, true]]);
    assert.equal(first.rewards.find(r => r.type === 'xp').n, CORE.withPerk(100, CORE.perks(CORE.levelFromXp(start.xp).level).xpMul));
    assert.deepEqual([s.days[T0].plays, s.streak.count, s.tower], [start.days[T0].plays + 6, 1, start.tower]);
    const quests = { ...start.days[T0].quests, ids: ['speed1', 'stage2', 'star3'], prog: {}, done: [], all: false }, day = { ...start.days[T0], quests };
    assert.deepEqual(apply({ ...start, days: { [T0]: day } }, duel(strength), deps).state.days[T0].quests.done, ['speed1']);
  }
});

test('記録: もう開いている神・絶対神は、1つ前の強さに初めて勝っても「ひらいた」と知らせない。閉じていた時は、今までどおり1回だけ知らせる', () => {
  const told = r => r.rewards.filter(x => x.type === 'unlock' && /^speed(Oni|Kami|Zettai)$/.test(x.what)).map(x => `${x.what} ${x.rival}`);
  const winning = (s, strength, times = 1) => { const all = []; for (let i = 0; i < times; i++) { const r = apply(s, duel(strength)); all.push(...told(r)); s = r.state; } return all; };
  const before = run(fresh(), [duel('hard')]);
  // 古い版が書いたクラウドの記録を、聞かずに取り込んだ後: 鬼の勝ちが無く、神・絶対神の記録はある
  const carried = STATE.carryTiers(viaJson(before), run(before, [duel('oni'), duel('kami'), duel('zettai')]), 2);
  assert.deepEqual([STATE.speedTierOf(carried, 'oni', 0).wins, STATE.speedTierOf(carried, 'kami', 0).open], [0, true]);
  assert.deepEqual(winning(carried, 'oni', 2), []);
  assert.deepEqual(winning(run(before, [lose('kami')]), 'oni'), []);   // 負けの記録だけでも、もう開いている
  assert.deepEqual(winning(run(before, [lose('zettai')]), 'kami'), []);
  assert.deepEqual(winning(run(before, [lose('zettai')]), 'oni'), ['speedKami 0']);   // 開いているのは絶対神だけ。神は、ここで開く
  // ふつうの順
  assert.deepEqual(winning(fresh(), 'normal', 2), ['speedOni 0']);
  assert.deepEqual(winning(before, 'oni', 2), ['speedKami 0']);
  assert.deepEqual(winning(run(before, [lose('oni')]), 'oni', 2), ['speedKami 0']);
  assert.deepEqual(winning(run(before, [duel('oni'), lose('kami')]), 'kami', 2), ['speedZettai 0']);
  assert.deepEqual(told(apply(run(before, [lose('kami')]), duel('oni', { rival: 1 }))), ['speedKami 1']);   // 別の相手の記録は見ない
});

test('記録: 画面が名前を知らない間は、神・絶対神の開いた知らせを出さない（出すと、その回の演出が全部消える）', () => {
  const told = r => r.rewards.filter(x => x.type === 'unlock' && x.what.startsWith('speed') && x.what !== 'speed').map(x => x.what);
  const screen = read('adventure-app.js'), knows = what => screen.includes(`\n    ${what}: `);
  assert.ok(knows('speedOni'), 'adventure-app.js の UNLOCKS の書き方が変わった');
  let s = fresh();
  for (const [strength, next] of [['normal', 'speedOni'], ['oni', 'speedKami'], ['kami', 'speedZettai'], ['zettai', null]]) for (const want of [knows(next) ? [next] : [], []]) {
    const r = apply(s, duel(strength));
    assert.deepEqual(told(r), want, strength);
    s = r.state;
  }
});

test('記録: 遊んだ順がちがっても、tiers の並びは同じで、指紋も同じ', () => {
  const plays = { kami: () => missed(), speedKami: () => lose('kami'), speedZettai: () => lose('zettai') };
  const orders = [['kami', 'speedKami', 'speedZettai'], ['kami', 'speedZettai', 'speedKami'], ['speedKami', 'kami', 'speedZettai'], ['speedKami', 'speedZettai', 'kami'], ['speedZettai', 'kami', 'speedKami'], ['speedZettai', 'speedKami', 'kami']];
  const made = orders.map(order => run(fresh(), order.map(k => plays[k]())));
  for (const s of made) assert.deepEqual(Object.keys(s.tiers), ORDER);
  assert.equal(new Set(made.map(s => SYNC.fingerprint(s))).size, 1);
  // 並びの違う記録を読んだ時も、そろえる
  const { speedZettai, kami, ...rest } = made[0].tiers;
  assert.deepEqual(Object.keys(STATE.validateState({ ...viaJson(made[0]), tiers: { speedZettai, kami, ...rest } }, D).state.tiers), ORDER);
});

test('記録: speedKami・speedZettai の形。合わない所だけ直し、まるごと合わない時は項目を作らない（空で埋めると、控えから戻せない）', () => {
  const s = run(fresh(), [duel('oni')]);
  for (const key of ['speedKami', 'speedZettai']) {
    const load = v => STATE.validateState({ ...viaJson(s), tiers: { ...viaJson(s.tiers), [key]: v } }, D), got = r => [r.ok, r.fixed, r.state.tiers[key]];
    assert.deepEqual(got(load({ 2: { wins: 1 }, 7: { wins: 0, losses: 4 } })), [true, [], { 2: { wins: 1, losses: 0 }, 7: { wins: 0, losses: 4 } }]);
    assert.deepEqual(got(load({ 2: { wins: 'x', losses: 3 }, 8: { wins: 1 } })), [true, [`tiers.${key}.2.wins`, `tiers.${key}.8`], { 2: { wins: 0, losses: 3 } }]);
    for (const broken of [null, 5, 'x', []]) assert.deepEqual(got(load(broken)), [true, ['tiers.' + key], undefined]);
    assert.deepEqual(got(load({ 9: { wins: 1 } })), [true, [`tiers.${key}.9`], undefined]);
  }
});

test('記録: 対戦の部品（adventure-speed.js）を読めなかった回でも、神・絶対神の記録は読める', () => {
  const page = vm.createContext({ window: {} });
  for (const f of ['adventure-core.js', 'adventure-kami.js', 'adventure-state.js']) vm.runInContext(read(f), page);
  const text = JSON.stringify(run(fresh(), [duel('normal'), duel('oni'), duel('kami'), lose('zettai')])), alone = page.window.ADV_STATE;
  const r = alone.validateState(JSON.parse(text), D);
  assert.deepEqual([JSON.stringify(r.state), alone.summary(r.state, at(T0), D).tiers.speedZettai[0].losses], [text, 1]);
});

/* ---------- 端末の控え ---------- */
const MAIN = 'adv_state_v1', V1 = 'adv_tiers_v1', V2 = 'adv_tiers_v2', V3 = 'adv_tiers_v3';
let ids = 0;
const tab = st => { const s = STORE.create({ tz: 540, newId: () => 'save-' + (++ids) }); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const oldTab = st => { const s = before('store').create({ ...oldDeps(), newId: () => 'save-' + (++ids) }); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const good = r => { assert.deepEqual([r.ok, r.problem, r.applied], [true, null, true]); return r; };
const saved = (st, key = MAIN) => JSON.parse(st.getItem(key));
const opened = (...events) => { const st = STORE.memoryStorage(), a = tab(st); for (const ev of [duel('normal'), duel('oni'), ...events]) good(a.commit(ev, at(T0))); return { st, a }; };
const put = s => ({ saveId: s.saveId, xp: s.xp, tiers: s.tiers });
const corrupt = (st, key) => Array.from({ length: st.length }, (_, i) => st.key(i)).filter(k => k.startsWith(key + '_corrupt_')).length;

test('控え: adv_tiers_v3 は神か絶対神のどちらかがある時だけ、adv_tiers_v2 は今までどおり神ハードがある時だけ書く', () => {
  for (const [events, v2, v3] of [[[], false, false], [[end()], true, false], [[lose('kami')], false, true], [[lose('zettai')], false, true], [[end(), duel('kami'), duel('zettai')], true, true]]) {
    const { st, a } = opened(...events), have = [V1, V2, V3].map(key => (st.getItem(key) === null ? null : saved(st, key))), box = put(a.get());
    assert.deepEqual(have, [box, v2 ? box : null, v3 ? box : null]);
  }
});

test('控え: 前の版の窓が2回保存して、本体・前の控えの全部から消えても、adv_tiers_v3 から戻る（開いている窓・開き直した窓・知らせより先の保存）', { skip }, () => {
  for (const kami of [true, false]) for (const how of ['知らせを受けた', '知らせより先に保存した', '開き直した']) {
    const { st, a } = opened(...(kami ? [end({ stars: 3 })] : []), duel('kami'), lose('zettai'), lose('zettai')), want = viaJson(a.get().tiers), old = oldTab(st);
    assert.deepEqual([old.first.status, old.first.fixed, corrupt(st, V2)], ['ok', [], 0], '前の版は、控えを壊れた物と見なさない');
    for (let i = 0; i < 2; i++) good(old.commit(duel('oni', { rival: 1 }), at(T0)));
    for (const key of [MAIN, MAIN + '_bak', V1, ...(kami ? [V2] : [])]) assert.deepEqual(['speedKami', 'speedZettai', 'kami'].map(k => k in saved(st, key).tiers), [false, false, kami], key);
    const now = how === '開き直した' ? tab(st) : a;
    if (how === '知らせを受けた') assert.equal(a.externalChange(MAIN).problem, null);
    if (how === '開き直した') assert.deepEqual([now.first.status, now.first.fixed], ['ok', []]);
    good(now.commit(gain(), at(T0)));
    assert.deepEqual(saved(st).tiers, { ...want, speedOni: { ...want.speedOni, 1: { wins: 2, losses: 0 } } }, `${how}: 前の版で遊んだ分も残る`);
    assert.deepEqual([Object.keys(saved(st).tiers), saved(st, V3)], [ORDER.filter(k => kami || k !== 'kami'), put(now.get())]);
  }
});

test('控え: 無い項目だけを、項目ごとに、いちばん進んだ物から戻す。ある項目には混ぜない', () => {
  const s = run(fresh(), [duel('normal'), duel('oni')]), kami = run(s, [missed()]), one = run(kami, [lose('kami')]), two = run(one, [lose('kami'), lose('zettai')]), only = run(s, [lose('zettai'), lose('zettai'), lose('zettai')]);
  assert.equal(new Set([s, kami, one, two, only].map(x => x.xp)).size, 1, '勝てない回は、経験値が増えない');
  const { tiers, ...bare } = two;
  assert.deepEqual(STATE.restoreTiers(kami, [one, two]).tiers, two.tiers, 'kami は残り、対戦の2つだけが消えた記録');
  assert.deepEqual(STATE.restoreTiers(bare, [s, kami, one, two]).tiers, two.tiers);
  assert.deepEqual(STATE.restoreTiers(kami, [one, only]).tiers, { ...kami.tiers, speedKami: one.tiers.speedKami, speedZettai: only.tiers.speedZettai }, '項目ごとに別の控えから');
  const both = run(kami, [lose('kami'), lose('kami'), lose('zettai')]);   // speedKami は いちばん進んでいて、speedZettai は少しだけ
  for (const list of [[both, only], [only, both]]) assert.deepEqual(STATE.restoreTiers(kami, list).tiers, { ...kami.tiers, speedKami: both.tiers.speedKami, speedZettai: only.tiers.speedZettai }, '2つとも入った控えがあっても、項目ごとに進んだ方から');
  assert.deepEqual(STATE.restoreTiers(one, [two]).tiers, { ...one.tiers, speedZettai: two.tiers.speedZettai }, 'もうある speedKami には混ぜない');
  for (const list of [[], [null], [kami], [{ ...two, saveId: 'y' }], [{ ...two, xp: s.xp + 1 }]]) assert.equal(STATE.restoreTiers(kami, list), kami);
  assert.equal(STATE.restoreTiers(two, [only]), two);
  assert.deepEqual(Object.keys(STATE.restoreTiers(only, [kami]).tiers), ['ura', 'oni', 'speedOni', 'kami', 'speedZettai']);
});

test('控え: adv_tiers_v3 が壊れていれば1回だけ知らせて片づける。本体に残っていれば知らせず、次の保存で書き直す。書けない時は backup:false', { skip }, () => {
  for (const text of ['{x', 'null', '', JSON.stringify({ saveId: 'a', xp: 0, tiers: {} })]) {
    const { st } = opened(lose('kami')), old = oldTab(st);
    good(old.commit(gain(), at(T0))); good(old.commit(gain(), at(T0)));
    st.setItem(V3, text);
    assert.deepEqual([tab(st).first.fixed, st.getItem(V3), corrupt(st, V3), tab(st).first.fixed], [['tiers'], null, 1, []], text);
  }
  const { st } = opened(lose('zettai'));
  st.setItem(V3, '{x');
  const again = tab(st);
  assert.deepEqual([again.first.fixed, st.getItem(V3)], [[], '{x']);
  const { setItem } = st;
  st.setItem = (k, v) => { if (k === V3) throw new Error('いっぱい'); setItem.call(st, k, v); };
  assert.equal(good(again.commit(gain(), at(T0))).backup, false);
  st.setItem = setItem;
  assert.equal(good(again.commit(gain(), at(T0))).backup, true);
  assert.deepEqual(saved(st, V3), put(again.get()));
});

test('控え: 3つのうち1つだけ書けなくても、残りは書く', () => {
  for (const bad of [V1, V2, V3]) {
    const { st, a } = opened(missed(), lose('kami')), { setItem } = st, was = st.getItem(bad);
    st.setItem = (k, v) => { if (k === bad) throw new Error('いっぱい'); setItem.call(st, k, v); };
    assert.equal(good(a.commit(lose('zettai'), at(T0))).backup, false);
    for (const key of [V1, V2, V3]) if (key === bad) assert.equal(st.getItem(key), was); else assert.deepEqual(saved(st, key), put(a.get()), `${bad} が書けない時の ${key}`);
  }
});

test('控え: 最初から・別の記録に替えた後は、adv_tiers_v3 も消え、前の記録の分は混ざらない。書き出しと読み込みでは同じ物になる', () => {
  const { st, a } = opened(end(), duel('kami'), lose('zettai')), box = st.getItem(V3), was = a.get();
  assert.deepEqual(a.importCheck(a.exportText()).state, was);
  assert.equal(a.replace(run(fresh(), [duel('oni')]), at(T0), 'import').ok, true);
  assert.deepEqual([st.getItem(V2), st.getItem(V3)], [null, null]);
  st.setItem(V3, box);
  good(a.commit(gain(), at(T0)));
  assert.deepEqual(Object.keys(tab(st).get().tiers), ORDER.slice(0, 3));
  assert.equal(a.restoreFrom('prev', at(T0)).ok, true);
  assert.deepEqual([a.get().tiers, saved(st, V3).tiers], [was.tiers, was.tiers]);
  assert.equal(a.replace(fresh(), at(T0), 'reset').ok, true);
  assert.deepEqual([V1, V2, V3].map(k => st.getItem(k)), [null, null, null]);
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
    const body = JSON.parse(init.body), r = G.judge_(c.cur, body, TOKEN), text = JSON.stringify(r.out);
    if (r.next) { c.cur = r.next; c.shapes.push(body.shape); }
    return { json: async () => JSON.parse(text) };
  };
  c.pass = async ms => {
    const until = c.now + ms;
    for (await settle(); ; await settle()) {
      const due = c.timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0];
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
  d.again = o => device(c, { ...o, storage });   // 同じ端末で、窓を開き直す
  d.sync.boot(); await settle();
  return d;
}

test('クラウド: 神・絶対神の記録がもう1台へ届く。前の版の端末は shape 7 のクラウドへ書けず、記録を消せない', { skip }, async () => {
  assert.equal(SYNC.SHAPE, 7);
  const c = makeCloud(), a = await device(c);
  await a.put(duel('normal'), duel('oni'), duel('kami'), lose('zettai'));
  assert.deepEqual([a.kind(), c.cur.shape, c.state().tiers], ['ok', 7, a.tiers()]);
  const b = await device(c), want = viaJson(a.tiers());
  assert.deepEqual([b.kind(), b.tiers(), saved(b.storage, V3).tiers], ['ok', want, want]);
  const old = await a.again({ old: true }), text = c.cur.text;
  assert.equal(old.kind(), 'newer');
  await old.put(duel('oni', { rival: 1 })); old.sync.flush(); await c.pass(5000);
  assert.equal(c.cur.text, text);
  const r = G.judge_(c.cur, { t: TOKEN, action: 'write', base: c.cur.rev, fp: 'fp-old', by: 'mae', shape: before('sync').SHAPE, state: c.state() }, TOKEN);
  assert.deepEqual([r.out.error, r.next], ['older', null]);
  // もう一度、今の版で開くと、前の版で遊んだ分と、両方がそろう
  const back = await a.again(); await c.pass(5000);
  assert.deepEqual([back.kind(), c.state().tiers], ['ok', { ...want, speedOni: { ...want.speedOni, 1: { wins: 1, losses: 0 } } }]);
});

// 前の版でそろえた端末に、項目 extras の控えだけが残り、もう1台（前の版）がクラウドを進めた所
async function behind(...extras) {
  const c = makeCloud(), old = await device(c, { old: true });
  await old.put(duel('normal'), duel('oni'));
  assert.deepEqual([old.kind(), c.cur.shape], ['ok', 2]);
  const mine = run(old.store.get(), extras), box = JSON.stringify(put({ ...mine, xp: old.store.get().xp }));
  old.storage.setItem(V2, box); old.storage.setItem(V3, box);
  const other = await device(c, { old: true }); await other.put(gain());
  assert.equal(other.kind(), 'ok');
  return { c, old, mine };
}

test('クラウド: shape 2 の記録を聞かずに取り込む時、その版が知らない2つは載せたまま1回だけ送り、その版が知っている kami は載せない（保護者が無くした物をよみがえらせない）', { skip }, async () => {
  const { c, old, mine } = await behind(missed(), lose('kami'), lose('zettai')), n = c.shapes.length, a = await old.again();
  const want = { ...c.state().tiers, speedKami: mine.tiers.speedKami, speedZettai: mine.tiers.speedZettai };
  assert.deepEqual([a.adopts, a.tiers(), a.store.get().xp], [['boot'], want, c.state().xp]);
  assert.equal('kami' in a.tiers(), false);
  await c.pass(5000);
  assert.deepEqual([a.kind(), c.cur.shape, c.state().tiers, c.shapes.length - n], ['ok', 7, want, 1]);
  await c.pass(60000); await a.sync.syncNow();
  assert.deepEqual([a.kind(), c.shapes.length - n], ['ok', 1]);
});

test('クラウド: shape 3 の記録を取り込む道と、保護者がクラウドを選ぶ道では、何も載せない。版を上げただけの端末は、何も送らない', { skip }, async () => {
  const one = await behind(lose('kami'));
  one.c.cur = { ...one.c.cur, shape: 3 };
  const a = await one.old.again();
  assert.deepEqual([a.adopts, Object.keys(a.tiers()), a.kind(), a.storage.getItem(V3)], [['boot'], ORDER.slice(0, 3), 'ok', null]);
  const two = await behind(lose('kami'));
  good(two.old.store.commit(duel('oni', { rival: 2 }), two.c.now));   // この端末だけの進み
  const b = await two.old.again();
  assert.equal(b.kind(), 'conflict');
  assert.equal((await b.sync.choose('cloud')).ok, true);
  assert.deepEqual([Object.keys(b.tiers()), b.storage.getItem(V3), b.kind()], [ORDER.slice(0, 3), null, 'ok']);
  const c = makeCloud(), old = await device(c, { old: true });
  await old.put(duel('normal'), duel('oni'), end());
  const n = c.shapes.length, now = await old.again(); await c.pass(60000);
  assert.deepEqual([now.kind(), c.shapes.length, now.adopts], ['ok', n, []]);
});
