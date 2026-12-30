'use strict';
// 裏（ハード）（mode 'lap2'）の開く条件（state の OPEN_RULES と tierOpen）と、開いた知らせの試験。
// 条件を足す前の版（a42aa27）は before-lapopen.js が git から読む。画面の鍵の文と流れは overlay-check.mjs と lap2-check.mjs。
const test = require('node:test');
const assert = require('node:assert/strict');
const CORE = require('../adventure-core.js');
const STATE = require('../adventure-state.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-lapopen.js');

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
// 比べる時に外すのは2つだけ: まとめの tiers.lap2 の open と、what が 'lap2'・'lap2Stage' の知らせ。開く条件と、その知らせが変わるため
const isLapNews = r => r.type === 'unlock' && ['lap2', 'lap2Stage'].includes(r.what);
const withoutOpen = sum => ({ ...sum, tiers: { ...sum.tiers, lap2: Object.fromEntries(Object.entries(sum.tiers.lap2).map(([land, { open, ...rest }]) => [land, rest])) } });

test('前と同じ: でたらめな出来事を何百も続けても、違うのは裏の開く面と、裏が開いた知らせだけ。裏を遊んだ国で、開いていた面は1つも閉じない', { skip }, () => {
  const deps = oldDeps(), OLD = deps.state, rng = CORE.makeRng(20261230), pick = list => list[Math.floor(rng() * list.length)], seen = {}, count = what => { seen[what] = (seen[what] || 0) + 1; };
  const make = [
    () => { const mode = pick(['stage', 'stage', 'ura', 'ura', 'ura', 'oni', 'kami', 'zkami', 'lap2', 'lap2', 'lap2', 'trial', 'tower', 'review', 'lapPlain', 'x']), cleared = rng() < 0.7; return end({ mode, land: ['oni', 'kami', 'zkami'].includes(mode) ? 'pf' : pick(LANDS), stage: 1 + Math.floor(rng() * BOSS), floor: 2, cleared, stars: cleared ? 1 + Math.floor(rng() * 3) : 0, xp: { total: cleared ? 40 : 0 } }); },
    () => { const mode = pick(['stage', 'ura', 'oni', 'lap2']), land = mode === 'oni' ? 'pf' : pick(LANDS), d = 1 + Math.floor(rng() * 12), q = CORE.genQuestion(land, d, CORE.makeRng(++ids), { kotowaza: KOTOWAZA }); return { type: 'answer', eid: 'o' + (++ids), mode, land, d, solvedBy: pick(['first', 'retry', 'shown']), q, primes: q.factors, marks: { horn: true }, card: q.t }; },
    () => ({ type: 'speedEnd', eid: 'o' + (++ids), mode: 'vs', rival: Math.floor(rng() * 8), strength: pick(['easy', 'normal', 'oni', 'kami', 'zettai']), shards: 10, won: rng() < 0.6, stars: 2, ms: 60000 })
  ];
  for (let round = 0; round < 60; round++) {
    let a = OLD.newState(T0, 'x', deps), b = STATE.newState(T0, 'x', D);
    for (let i = 0; i < 90; i++) {
      const ev = pick([make[0], make[0], make[0], make[1], make[2]])(), now = T0 + i * 3600000, x = OLD.applyEvent(a, ev, now, deps), y = STATE.applyEvent(b, ev, now, D), why = JSON.stringify(ev);
      same([y.applied, y.rewards.filter(r => !isLapNews(r)), y.state], [x.applied, x.rewards.filter(r => !isLapNews(r)), x.state], why);
      if (y.applied && ev.type === 'runEnd') count(`${ev.mode} ${ev.land} ${ev.stage} ${ev.cleared}`);
      a = x.state; b = y.state;
      for (const mode of Object.keys(CORE.MODE_TABLE).filter(m => m !== 'lap2')) for (const land of LANDS) assert.equal(STATE.tierOpen(b, mode, land), OLD.tierOpen(a, mode, land), `${mode} ${land} ${why}`);
      for (const land of LANDS) {
        const now2 = STATE.tierOpen(b, 'lap2', land), was = OLD.tierOpen(a, 'lap2', land), played = lapPlays(b, land) > 0, boss = bossDone(b, land);
        if (played) assert.ok(now2 >= was, `${land}: 開いていた面が閉じた ${was}→${now2}`);
        if (played && !boss) assert.equal(now2, was, land);
        count(`裏${played ? 'あり' : 'なし'} ボス${boss ? 'あり' : 'なし'}`);
      }
      if (i % 10) continue;
      same(withoutOpen(STATE.summary(b, now, D)), withoutOpen(OLD.summary(a, now, deps)), why);
      assert.equal(SYNC.fingerprint(b), before('sync').fingerprint(a, deps));
      same(STATE.validateState(JSON.parse(JSON.stringify(b)), D), OLD.validateState(JSON.parse(JSON.stringify(a)), deps));
    }
  }
  // 比べたい形を、実際に通っている事
  for (const land of LANDS) for (const what of [`ura ${land} ${BOSS} true`, `lap2 ${land} ${BOSS} true`, `lap2 ${land} 1 false`]) assert.ok(seen[what] > 0, what);
  for (const what of ['裏あり ボスあり', '裏あり ボスなし', '裏なし ボスあり', '裏なし ボスなし']) assert.ok(seen[what] > 100, `${what} ${seen[what]}`);
});
