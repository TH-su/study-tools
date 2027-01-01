'use strict';
// 裏（ふつう）（mode 'lapPlain'。元の遊び方は ふつうの 'stage'）の試験。決まり・開く条件・知らせ・記録・公開中の版との同期・難しさの線。
// これを足す前の版（main の 5616265）は before-lapplain.js が git から読む。画面の流れは overlay-check.mjs と lap2-check.mjs。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-lapplain.js');

const MODE = 'lapPlain', { LANDS } = CORE, STAGES = [1, 2, 3, 4, 5, 6, 7, 8], REST = ['mul', 'dl', 'kj'], CTX = { kotowaza: KOTOWAZA };
const D = { tz: 540 }, T0 = Date.parse('2026-12-31T03:00:00Z');
const viaJson = v => JSON.parse(JSON.stringify(v));
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'p' + (++ids), mode: MODE, land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const upTo = (mode, land, top) => Array.from({ length: top }, (_, i) => end({ mode, land, stage: i + 1 }));
const fresh = () => STATE.newState(T0, 'x', D);
const apply = (s, ev) => { const r = STATE.applyEvent(s, ev, T0, D); assert.ok(r.applied, JSON.stringify(ev)); return r; };
const runAll = (s, events) => events.reduce((x, ev) => apply(x, ev).state, s);
const rule = (land, stage, level, mode = MODE) => CORE.stageRule({ mode, land, stage, level });

/* ---------- 決まり ---------- */
// 決まりから手で書いた表。[問題数, 要る いっぱつ, 見てよい解き方, まもり, 段]
const PLAIN_RULES = {
  pf: [[10, 7, 1, null, [1]], [10, 7, 1, null, [2]], [10, 7, 1, null, [3]], [10, 7, 1, null, [4]], [10, 7, 1, null, [5]], [10, 7, 1, null, [6]], [10, 7, 3, null, [7]], [10, 8, 2, 3, [6, 7, 8]]],
  mul: [[8, 6, 1, null, [3]], [8, 6, 1, null, [4]], [8, 6, 1, null, [5]], [6, 5, 1, null, [6]], [6, 5, 1, null, [7]], [6, 5, 1, null, [7, 8]], [6, 5, 1, null, [8]], [10, 9, 1, 2, [8]]],
  kj: [[12, 10, 1, null, [3]], [12, 10, 1, null, [4]], [12, 10, 1, null, [5]], [10, 9, 1, null, [6]], [10, 9, 1, null, [7]], [10, 9, 1, null, [7, 8]], [10, 9, 1, null, [8]], [10, 9, 1, 2, [8]]]
};
PLAIN_RULES.dl = PLAIN_RULES.mul;
test('決まり: 問題数・要る いっぱつ・見てよい解き方・まもり・段が、国と面の全部で表どおり。相棒のちから（レベル）では変わらない', () => {
  for (const land of LANDS) for (const stage of STAGES) for (const level of [1, 10, 45]) {
    const { total, needFirst, maxShown, shields, ds, lives, boss } = rule(land, stage, level);
    assert.deepEqual([[total, needFirst, maxShown, shields, ds], lives, boss], [PLAIN_RULES[land][stage - 1], null, stage === 8], `${land} ${stage}面 級${level}`);
  }
});
test('決まり: かくす段・いっぱつの しばりは、裏（ハード）と同じ。落としてよい数は、どの面も裏（ハード）より1問多く、問題数は同じ', () => {
  for (const land of LANDS) for (const stage of STAGES) {
    const mine = rule(land, stage, 1), hard = rule(land, stage, 1, 'lap2'), why = `${land} ${stage}面`;
    assert.deepEqual([mine.binds, mine.total, mine.total - mine.needFirst], [hard.binds, hard.total, hard.total - hard.needFirst + 1], why);
    if (mine.shields !== null) assert.equal(mine.shields, mine.maxShown + 1, `${why}: まもりは、落としてよい数＋1`);
  }
});
test('問題の数: 1回の いちばん多い数は 12・成績に入る遊び方では 10 のまま（同期の「途中でやめた1回分」が延びない）', () => {
  assert.deepEqual([CORE.longestRun(), CORE.longestRun(mode => STATE.keeps(mode, 'record'))], [12, 10]);
  assert.ok(LANDS.every(land => STAGES.every(stage => rule(land, stage).total <= 12)));
});
test('決まり: 2問続けて落としても やさしくならない。ヒントは先に出ない。図鑑・札・リベンジには何も渡さない', () => {
  for (const land of LANDS) for (const stage of STAGES) {
    const rng = CORE.makeRng(5);
    let run = CORE.startRun({ mode: MODE, land, stage, level: 9 });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, CTX);
      assert.deepEqual([run.eased, run.lowered, run.kira, land === 'pf' ? run.q.hints : false, rule(land, stage).ds.includes(run.q.d)], [false, false, false, false, true], `${land} ${stage}面`);
      run = CORE.runAnswer(run, { solvedBy: 'shown' });
    }
    assert.deepEqual(CORE.runSummary(run).items, { primes: {}, kiraPrimes: [], cards: [], missed: [] });
  }
});
test('森: 使えるキーは ふつうの同じ面と同じ。同じ素数を2回以上使う数だけが、面ごとの幅の中で出る。種類は問題数の10倍以上（1面だけ5倍以上。使う素数が 2・3・5 だけで、10倍にすると2面より手数が多くなるため）で、1回の中で同じ数は出ない', () => {
  const caps = [1500, 1000, 1000, 2000, 3500, 5000, 10000, 10000];
  for (const stage of STAGES) {
    const rng = CORE.makeRng(stage), seen = new Set(), { total } = rule('pf', stage);
    for (let i = 0; i < 600; i++) {
      let run = CORE.startRun({ mode: MODE, land: 'pf', stage });
      while (!CORE.runSummary(run).done) {
        run = CORE.runNextQuestion(run, rng, CTX);
        const { n, factors, keys, d } = run.q, kinds = new Set(factors).size;
        assert.ok(kinds > 1 && kinds < factors.length && n <= caps[stage - 1], `${stage}面 ${n}`);
        assert.deepEqual(keys, CORE.pfKeysFor(d));
        seen.add(n);
        run = CORE.runAnswer(run, { solvedBy: 'first' });
      }
      assert.equal(new Set(run.results.map(r => r.q.n)).size, total);
    }
    assert.ok(seen.size >= total * (stage === 1 ? 5 : 10), `${stage}面 ${seen.size}種類`);
  }
});
test('森: 1面は、2面より手数が多くも、数が大きくもない（素数の個数の平均と、数の中央値）。素数の個数は、裏（ハード）の1面のいちばん多い個数を超えない', () => {
  const draw = (mode, stage) => { const rng = CORE.makeRng(11), run = CORE.startRun({ mode, land: 'pf', stage }); return Array.from({ length: 800 }, () => CORE.runNextQuestion(run, rng, CTX).q); };
  const sizes = list => list.map(q => q.factors.length), mean = list => sizes(list).reduce((a, b) => a + b, 0) / list.length, middle = list => list.map(q => q.n).sort((a, b) => a - b)[list.length / 2];
  const first = draw(MODE, 1), second = draw(MODE, 2);
  assert.ok(mean(first) <= mean(second), `個数の平均 ${mean(first)}・${mean(second)}`);
  assert.ok(middle(first) <= middle(second), `数の中央値 ${middle(first)}・${middle(second)}`);
  assert.ok(Math.max(...sizes(first)) <= CORE.lap2Width(1, 1).count[1]);
  assert.ok(CORE.lapWidth('stage', 1, 1).count[1] <= CORE.lap2Width(1, 1).count[1]);
});
test('森: 裏（ハード）の数の幅（lap2Width）は、元の遊び方を渡せる口（lapWidth）を出しても、全部の面と段で前の版と同じ', { skip }, () => {
  for (const stage of STAGES) for (let d = 1; d <= CORE.RULES.D_MAX; d++) {
    const was = before('core').lap2Width(stage, d);
    assert.deepEqual([CORE.lap2Width(stage, d), CORE.lapWidth('ura', stage, d)], [was, was], `${stage}面 段${d}`);
  }
});

/* ---------- 結果のまとめ ---------- */
test('まとめ: 遊べる組の全部 × クリア・失敗・にげた で、結果の画面が読む「あと何問」がある（ふつうだけ null）', () => {
  const seen = { cleared: 0, out: 0, escaped: 0 };
  for (const [mode, { lands }] of Object.entries(CORE.MODE_TABLE)) for (const land of lands) for (const stage of STAGES) for (const solvedBy of ['first', 'shown']) {
    const rng = CORE.makeRng(3);
    let run = CORE.startRun({ mode, land, stage });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, CTX);
      run = CORE.runAnswer({ ...run, play: { ...run.play, mistakes: solvedBy === 'first' ? 0 : CORE.missLimit(run) } }, { solvedBy });
    }
    const { cleared, escaped, toGo } = CORE.runSummary(run), why = `${mode} ${land} ${stage}面 ${solvedBy}`;
    assert.equal(cleared, solvedBy === 'first', why);
    if (mode === 'stage') assert.equal(toGo, null, why);
    else if (CORE.MODE_TABLE[mode].lives) assert.ok(Number.isInteger(toGo.questions), why);
    else assert.ok(cleared ? toGo.first === 0 && toGo.shown === 0 : toGo.first > 0, why);
    seen[escaped ? 'escaped' : cleared ? 'cleared' : 'out'] += 1;
  }
  assert.ok(Object.values(seen).every(n => n > 10), JSON.stringify(seen));
});

/* ---------- 開く条件と知らせ ---------- */
const open = (s, land, mode = MODE) => STATE.tierOpen(s, mode, land);
const news = r => r.rewards.filter(x => x.type === 'unlock' && ['lap2', 'lapPlain', 'lap2Stage', 'lapPlainStage'].includes(x.what)).map(x => x.what);
const boss = land => end({ mode: 'ura', land, stage: 8 });
test('開く条件: その国のハードのボスをクリアすると8面とも開く。届かなかった回・ほかの国のボスでは開かない', () => {
  for (const land of LANDS) {
    const near = runAll(fresh(), [...upTo('stage', land, 2), ...upTo('ura', land, 7)]), won = apply(near, boss(land));
    assert.deepEqual([open(near, land), open(apply(near, { ...boss(land), cleared: false, stars: 0 }).state, land), open(won.state, land)], [0, 0, 8]);
    for (const other of LANDS.filter(l => l !== land)) assert.equal(open(won.state, other), 0, `${land} のボス → ${other}`);
  }
});
test('開く条件: 昔の決まりで裏（ハード）が開いている国（ハードのボスはまだ）では、裏（ハード）は開いたまま、裏（ふつう）は鍵', () => {
  for (const land of LANDS) for (const n of [1, 5, 8]) {
    const s = runAll(fresh(), upTo('lap2', land, n));
    assert.deepEqual([open(s, land, 'lap2'), open(s, land)], [Math.min(n + 1, 8), 0], `${land} ${n}面`);
  }
});
test('知らせ: ハードのボスで出る「裏が開いた」は、どの記録でも国ごとに1件だけ。もう裏（ハード）が全部開いていた国では、裏（ふつう）の分が出る', () => {
  for (const land of LANDS) for (let n = 0; n <= 8; n++) {
    const won = apply(runAll(fresh(), [...upTo('stage', land, 2), ...upTo('lap2', land, n), ...upTo('ura', land, 7)]), boss(land));
    assert.deepEqual(news(won), [n < 7 ? 'lap2' : 'lapPlain'], `${land} 裏（ハード） ${n}面まで`);
    assert.deepEqual([news(apply(won.state, boss(land))), news(apply(won.state, end({ land, stage: 3 })))], [[], []], '2回目のボスと、開いた後の裏（ふつう）では出ない');
  }
});
test('記録: 終わりは tiers.lapPlain だけに残り、ほかの遊び方・成績・リベンジは動かない。答えは日の問題数だけに入る', () => {
  for (const land of LANDS) {
    const s = runAll(fresh(), [...upTo('stage', land, 2), ...upTo('ura', land, 8), ...upTo('lap2', land, 2)]), q = CORE.genQuestion(land, 3, CORE.makeRng(1), CTX);
    const next = runAll(s, [{ type: 'answer', eid: 'a' + (++ids), mode: MODE, land, d: 3, solvedBy: 'shown', q, primes: q.factors || [], kira: true, card: q.t || null, marks: { horn: true } }, end({ land, stage: 4, stars: 3 })]);
    assert.deepEqual([STATE.tierStage(next, MODE, land, 4), Object.keys(next.tiers).filter(k => JSON.stringify(next.tiers[k]) !== JSON.stringify(s.tiers[k]))], [{ stars: 3, clears: 1, plays: 1 }, [MODE]], land);
    for (const k of ['stats', 'rating', 'review', 'primes', 'marks', 'cards', 'lands']) assert.deepEqual(next[k], s[k], `${land} ${k}`);
  }
});

/* ---------- 公開中の版との同期（偽の受け口だけ。外へは通信しない） ---------- */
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
  return { storage, put, kind: () => sync.status().kind, tiers: () => viaJson(store.get().tiers) };
}
test('番号 6 の前の版: 裏（ふつう）の入った番号 7 の記録の前では「新しい版」で止まり、書かず、消さない。遊んだ分はその端末に残り、今の版で読み込み直すと戻る。同じ端末で2回保存しても、裏（ふつう）の4つの国の分は欠けない', { skip }, async () => {
  const c = makeCloud(), other = await device(c, { old: true }), saved = st => JSON.parse(st.getItem('adv_state_v1')), uras = tiers => [1, 2, 3].map(i => tiers.ura.pf.stages[i].clears);
  await other.put(end({ mode: 'stage' }), ...[1, 2, 3].map(stage => end({ mode: 'ura', stage })));
  assert.deepEqual([other.kind(), c.cur.shape], ['ok', 6]);
  const mine = await device(c);   // 今の版は、前の版が送った記録を取り込んでから遊ぶ
  await mine.put(...LANDS.flatMap(land => [end({ land }), end({ land, stage: 2, cleared: false, stars: 0 })]));
  const want = mine.tiers()[MODE], cloud = JSON.stringify(c.cur);
  assert.deepEqual([mine.kind(), c.cur.shape, uras(mine.tiers()), JSON.parse(c.cur.text).tiers[MODE], LANDS.map(land => [want[land].stages[1].clears, want[land].stages[2].plays])], ['ok', 7, [1, 1, 1], want, LANDS.map(() => [1, 1])]);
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
// 率の表は `hard-rates.mjs plain` が2000回で出す。ここは線の固定だけなので、面・国・手は全部のまま、回数を少なくする
test('難しさ: 4つの国の全部の面で、裏（ハード）≦ 裏（ふつう）＜ ふつう（クリア率）。全部いっぱつの遊び手は必ずクリアできる', async t => {
  const { forestRate, landRate } = await import('./hard-rates.mjs'), pct = v => `${(v * 100).toFixed(1)}%`;
  const line = (where, base, mine, hard) => { t.diagnostic(`${where}: ふつう ${pct(base)}・裏（ふつう） ${pct(mine)}・裏（ハード） ${pct(hard)}`); assert.ok(hard <= mine && mine < base, where); };
  for (const stage of STAGES) {
    for (const who of ['じょうず', 'ふつう']) line(`森 ${stage}面 ${who}`, forestRate('stage', stage, who, 150), forestRate(MODE, stage, who, 150, 'stage'), forestRate('lap2', stage, who, 150, 'ura'));
    assert.equal(forestRate(MODE, stage, '完ぺき', 60, 'stage'), 1);
    for (const land of REST) {
      line(`${land} ${stage}面`, landRate('stage', land, stage, 0.85, 'stage', 200), landRate(MODE, land, stage, 0.85, 'stage', 200), landRate('lap2', land, stage, 0.85, 'ura', 200));
      assert.equal(landRate(MODE, land, stage, 1, 'stage', 60), 1);
    }
  }
});
test('森: 残りを計算しない解き手は、どの面もクリアできない（連打・決まった押し方の11手。線は裏（ハード）と同じ）。連打の得も無い', async () => {
  const { mashRate, guessRate, MASH_HANDS, GUESS_HANDS, mashLine } = await import('./hard-rates.mjs'), over = [];
  for (const stage of STAGES) {
    const mash = MASH_HANDS.map(([way, gap]) => mashRate(stage, way, gap, 400, MODE)), rates = [...mash, ...GUESS_HANDS.map(([way]) => guessRate(stage, way, 400, MODE))];
    assert.ok(mash[2] <= mash[3], `${stage}面 連打の得`);
    rates.forEach((v, i) => { if (v >= mashLine(stage)) over.push(`${stage}面 ${i + 1}番目の手 ${v}`); });
  }
  assert.deepEqual(over, []);
});
