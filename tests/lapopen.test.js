'use strict';
// 裏（ハード）（mode 'lap2'）の開く条件（state の OPEN_RULES と tierOpen）と、開いた知らせの試験。
// 条件を足す前の版（a42aa27）は before-lapopen.js が git から読む。画面の鍵の文と流れは overlay-check.mjs と lap2-check.mjs。
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip, isNew, news, trim } = require('./before-lapopen.js');

const { LANDS } = CORE, BOSS = CORE.RULES.BOSS_STAGE, D = { tz: 540 }, T0 = Date.parse('2026-12-30T03:00:00Z');   // 日本時間の昼
const same = (a, b, why) => assert.equal(JSON.stringify(a), JSON.stringify(b), why);   // 並びまで同じ
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'o' + (++ids), mode: 'lap2', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });

/* ---------- 前の版と同じ ---------- */
const oldDeps = () => ({ tz: 540, state: before('state'), core: before('core'), speed: before('speed') });
// 裏を遊んだ事と、ハードのボスのクリア。どちらも、試験の側で記録を直に読む（製品の口で決めると、同じまちがいを見のがす）
const stagesOf = (s, key, land) => (s.tiers && s.tiers[key] ? Object.values(s.tiers[key][land].stages) : []);
const lapPlays = (s, land) => stagesOf(s, 'lap2', land).reduce((n, st) => n + st.plays, 0);
const bossDone = (s, land) => stagesOf(s, 'ura', land).slice(-1).some(st => st.clears > 0);
// 比べる時に外すのは3つだけ: まとめの tiers.lap2 の open と、what が 'lap2'・'lap2Stage'・'lapPlain' の知らせ。開く条件と、その知らせが変わるため。それと、後から遊べるようになった遊び方と国の行と知らせ（trim・news。前の版には無い）
const isLapNews = r => r.type === 'unlock' && ['lap2', 'lap2Stage', 'lapPlain'].includes(r.what);
const withoutOpen = ({ tiers, ...sum }) => ({ ...sum, tiers: { ...tiers, lap2: Object.fromEntries(Object.entries(tiers.lap2).map(([land, { open, ...rest }]) => [land, rest])) } });

test('前と同じ: でたらめな出来事を何百も続けても、違うのは裏の開く面と、裏が開いた知らせだけ。裏を遊んだ国で、開いていた面は1つも閉じない', { skip }, () => {
  const deps = oldDeps(), OLD = deps.state, rng = CORE.makeRng(20261230), pick = list => list[Math.floor(rng() * list.length)], seen = {}, count = what => { seen[what] = (seen[what] || 0) + 1; };
  const make = [
    () => { const mode = pick(['stage', 'stage', 'ura', 'ura', 'ura', 'oni', 'kami', 'zkami', 'lap2', 'lap2', 'lap2', 'trial', 'tower', 'review', 'lapKami', 'x']), cleared = rng() < 0.7; return end({ mode, land: ['oni', 'kami', 'zkami'].includes(mode) ? 'pf' : pick(LANDS), stage: 1 + Math.floor(rng() * BOSS), floor: 2, cleared, stars: cleared ? 1 + Math.floor(rng() * 3) : 0, xp: { total: cleared ? 40 : 0 } }); },
    () => { const mode = pick(['stage', 'ura', 'oni', 'lap2']), land = mode === 'oni' ? 'pf' : pick(LANDS), d = 1 + Math.floor(rng() * 12), q = CORE.genQuestion(land, d, CORE.makeRng(++ids), { kotowaza: KOTOWAZA }); return { type: 'answer', eid: 'o' + (++ids), mode, land, d, solvedBy: pick(['first', 'retry', 'shown']), q, primes: q.factors, marks: { horn: true }, card: q.t }; },
    () => ({ type: 'speedEnd', eid: 'o' + (++ids), mode: 'vs', rival: Math.floor(rng() * 8), strength: pick(['easy', 'normal', 'oni', 'kami', 'zettai']), shards: 10, won: rng() < 0.6, stars: 2, ms: 60000 })
  ];
  for (let round = 0; round < 60; round++) {
    let a = OLD.newState(T0, 'x', deps), b = STATE.newState(T0, 'x', D);
    for (let i = 0; i < 90; i++) {
      const ev = pick([make[0], make[0], make[0], make[1], make[2]])(), now = T0 + i * 3600000, x = OLD.applyEvent(a, ev, now, deps), y = STATE.applyEvent(b, ev, now, D), why = JSON.stringify(ev);
      const later = news(y.rewards, b, y.state);
      same([y.applied, y.rewards.filter(r => !isLapNews(r) && !later.includes(r)), y.state], [x.applied, x.rewards.filter(r => !isLapNews(r)), x.state], why);
      for (const r of y.rewards.filter(isLapNews)) count(`知らせ ${r.what}`);
      if (y.applied && ev.type === 'runEnd') count(`${ev.mode} ${ev.land} ${ev.stage} ${ev.cleared}`);
      a = x.state; b = y.state;
      for (const mode of Object.keys(CORE.MODE_TABLE).filter(m => m !== 'lap2')) for (const land of LANDS) if (!isNew(mode, land)) assert.equal(STATE.tierOpen(b, mode, land), OLD.tierOpen(a, mode, land), `${mode} ${land} ${why}`);
      for (const land of LANDS) {
        const now2 = STATE.tierOpen(b, 'lap2', land), was = OLD.tierOpen(a, 'lap2', land), played = lapPlays(b, land) > 0, boss = bossDone(b, land);
        if (played) assert.ok(now2 >= was, `${land}: 開いていた面が閉じた ${was}→${now2}`);
        if (played && !boss) assert.equal(now2, was, land);
        count(`裏${played ? 'あり' : 'なし'} ボス${boss ? 'あり' : 'なし'}`);
      }
      if (i % 10) continue;
      same(withoutOpen(trim(STATE.summary(b, now, D))), withoutOpen(OLD.summary(a, now, deps)), why);
      assert.equal(SYNC.fingerprint(b), before('sync').fingerprint(a, deps));
      same(STATE.validateState(JSON.parse(JSON.stringify(b)), D), OLD.validateState(JSON.parse(JSON.stringify(a)), deps));
    }
  }
  // 比べたい形を、実際に通っている事
  assert.ok(seen['知らせ lap2'] > 10 && seen['知らせ lap2Stage'] > 10, JSON.stringify([seen['知らせ lap2'], seen['知らせ lap2Stage']]));
  for (const land of LANDS) for (const what of [`ura ${land} ${BOSS} true`, `lap2 ${land} ${BOSS} true`, `lap2 ${land} 1 false`]) assert.ok(seen[what] > 0, what);
  for (const what of ['裏あり ボスあり', '裏あり ボスなし', '裏なし ボスあり', '裏なし ボスなし']) assert.ok(seen[what] > 100, `${what} ${seen[what]}`);
});

/* ---------- 開く面と、開いた知らせ ---------- */
const fresh = () => STATE.newState(T0, 'x', D);
const apply = (s, ev) => { const r = STATE.applyEvent(s, ev, T0, D); assert.ok(r.applied, JSON.stringify(ev)); return r; };
const runAll = (s, events) => events.reduce((x, ev) => apply(x, ev).state, s);
const upTo = (mode, land, top) => Array.from({ length: top }, (_, i) => end({ mode, land, stage: i + 1 }));
const missed = over => end({ cleared: false, stars: 0, xp: { total: 0 }, ...over });
const open = (s, land) => STATE.tierOpen(s, 'lap2', land);
// その回で出た、裏の知らせ
const lapNews = r => r.rewards.filter(isLapNews).map(({ type, ...x }) => x);
// ハードのボスの1つ手前までの記録に、裏の記録 lap を足した物
const upToBoss = (land, lap = []) => runAll(fresh(), [...upTo('stage', land, 2), ...lap, ...upTo('ura', land, BOSS - 1)]);
const boss = land => end({ mode: 'ura', land, stage: BOSS });

test('開く面: 裏を遊んでいない国は、ハードのボスをクリアするまで閉じている。クリアした回に、全部の面が開いて、知らせが1回だけ出る', () => {
  for (const land of LANDS) {
    assert.deepEqual([open(fresh(), land), STATE.summary(fresh(), T0, D).tiers.lap2[land].open], [0, 0], land);
    const near = upToBoss(land);
    assert.equal(open(near, land), 0, `${land} ボスの前`);
    assert.deepEqual([open(apply(near, missed({ mode: 'ura', land, stage: BOSS })).state, land), lapNews(apply(near, missed({ mode: 'ura', land, stage: BOSS })))], [0, []], `${land} ボスに届かなかった回`);
    const won = apply(near, boss(land));
    assert.deepEqual([open(won.state, land), lapNews(won)], [BOSS, [{ what: 'lap2', land }]], land);
    assert.equal('lap2' in won.state.tiers, false, '開きは記録に持たない');
    assert.deepEqual(STATE.summary(won.state, T0, D).tiers.lap2[land], { open: BOSS, stars: 0, starsMax: 24, cleared: 0, clears: 0, plays: 0 });
    const again = apply(won.state, boss(land));
    assert.deepEqual([open(again.state, land), lapNews(again)], [BOSS, []], `${land} 2回目のボス`);
    // 開いた後は、どの面をクリアしても、面ごとの知らせは無い（もう全部開いている）
    const jump = apply(won.state, end({ land, stage: 5 }));
    assert.deepEqual([open(jump.state, land), lapNews(jump)], [BOSS, []], `${land} 開いた後の裏`);
  }
});
test('開く面: 裏を1回でも終えた国は、クリアが無くても1面が開いたまま。クリアがあれば、その次の面まで（ハードのボスが無くても）', () => {
  for (const land of LANDS) {
    assert.equal(open(runAll(fresh(), [missed({ land, stage: 1 })]), land), 1, land);
    assert.equal(open(runAll(fresh(), [missed({ land, stage: 6 })]), land), 1, `${land} 前の版の窓が書いた、とじた面の回`);
    let s = fresh();
    for (let n = 1; n <= BOSS; n++) {
      const r = apply(s, end({ land, stage: n }));
      s = r.state;
      assert.deepEqual([open(s, land), lapNews(r)], [Math.min(n + 1, BOSS), n < BOSS ? [{ what: 'lap2Stage', land, stage: n + 1 }] : []], `${land} クリア ${n}`);
    }
  }
});
test('開く面: 裏を遊んでいた国でハードのボスをクリアすると、全部の面が開く。知らせは いつも1つ（裏（ハード）の面が増えない国では、裏（ふつう）の分。面ごとの知らせとは並ばない）', () => {
  for (const land of LANDS) for (let n = 0; n <= BOSS; n++) {
    const near = upToBoss(land, n ? upTo('lap2', land, n) : [missed({ land })]), was = Math.min(n + 1, BOSS), won = apply(near, boss(land));
    assert.equal(open(near, land), was, `${land} クリア ${n}`);
    assert.deepEqual([open(won.state, land), lapNews(won)], [BOSS, [{ what: was < BOSS ? 'lap2' : 'lapPlain', land }]], `${land} クリア ${n}`);
  }
});
test('開く面: 国ごと。ある国のハードのボスで、ほかの国の裏は開かない', () => {
  for (const land of LANDS) {
    const s = apply(upToBoss(land), boss(land)).state;
    for (const other of LANDS) assert.equal(open(s, other), other === land ? BOSS : 0, `${land} のボス → ${other}`);
  }
});
test('開く面: 裏のやりかけ（答えだけで、終えた回が無い）では開かない。閉じている面の回も、記録は受け取る', () => {
  const q = CORE.genQuestion('mul', 3, CORE.makeRng(1), {}), s = apply(fresh(), { type: 'answer', eid: 'half', mode: 'lap2', land: 'mul', d: 3, solvedBy: 'first', q, primes: [], marks: {} }).state;
  assert.equal(open(s, 'mul'), 0);
  const r = apply(s, end({ land: 'mul', stage: 1 }));
  assert.deepEqual([STATE.tierStage(r.state, 'lap2', 'mul', 1), open(r.state, 'mul'), lapNews(r)], [{ stars: 2, clears: 1, plays: 1 }, 2, [{ what: 'lap2Stage', land: 'mul', stage: 2 }]]);
});
test('つなぎ: 裏が開く面は、ハードのボスの面（core の RULES.BOSS_STAGE）', () => {
  assert.deepEqual(STATE.openRule('lap2'), { after: 'ura', at: BOSS, all: true });
});
