// 戦いの画面（4つの国・ボス・解説・結果・たからばこ・ちからだめし・塔・リベンジ）の機械の確かめ。
//   node tests/play-check.mjs                 確かめだけ
//   node tests/play-check.mjs --shots <場所>   割った直後と結果の★の途中の絵も撮る
import path from 'node:path';
import { createRequire } from 'node:module';
import { runChecks, SIZES } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js');
const SCENES = ['battle-pf', 'battle-mul', 'battle-dl', 'battle-kj', 'boss', 'explain', 'result', 'chest'];
const DAY = 86400000;
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCOLD = /ざんねん|しっぱい|ダメ/;

/* ---------- 記録の用意 ---------- */
// 案内を終えた記録に、出来事を当てて作る
function saved(...events) {
  const now = Date.now();
  let s = STATE.newState(now - DAY, 'check');
  [{ type: 'profile', name: 'ハル', onboarded: true }, ...events].forEach((ev, i) => { s = STATE.applyEvent(s, { eid: 'pre:' + i, ...ev }, now - DAY).state; });
  return { adv_state_v1: JSON.stringify(s) };
}
const opened = (land, stage) => ({ type: 'runEnd', mode: 'trial', land, stage, cleared: true, stars: 0, bonusXp: 0, comboMax: 0, ms: 1000 });
const xp = n => ({ type: 'runEnd', mode: 'stage', land: 'mul', stage: 1, cleared: false, stars: 0, bonusXp: n, comboMax: 0, ms: 1000 });

/* ---------- 画面の操作 ---------- */
const session = p => p.page.evaluate(() => window.ADV_APP.session.get());
const record = p => p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
const phase = p => p.page.evaluate(() => document.querySelector('.adv-view')?.dataset.phase || '');
const viewOf = p => p.page.evaluate(() => document.documentElement.dataset.view);
const go = (p, params) => p.page.evaluate(x => window.ADV_APP.go('play', x), params);
const waitPhase = (p, name) => p.page.waitForFunction(n => document.querySelector('.adv-view')?.dataset.phase === n, name, { timeout: 6000 });
const waitView = (p, name) => p.page.waitForFunction(n => document.documentElement.dataset.view === n, name, { timeout: 6000 });
const text = p => p.page.locator('.adv-view').innerText();
const press = (p, name) => p.page.getByRole('button', { name, exact: true }).click();
async function skipIntro(p) {
  if (await p.page.locator('.adv-play-intro').count()) await p.page.locator('.adv-play-intro').click({ force: true });
}
// 今の問題に正しく答える
async function solve(p) {
  const { run } = await session(p), { q } = run;
  if (q.land === 'pf') {
    let { rem } = run.play;
    while (rem > 1) {
      const f = CORE.smallestFactor(rem);
      if (q.keys.includes(f)) await p.page.locator(`[aria-label="${f}で わる"]`).click(); else await press(p, '素数だ！');
      rem /= f;
    }
  } else if (q.land === 'kj') {
    await p.page.locator('.adv-play-choice').nth(q.answerIndex).click();
  } else {
    for (const d of String(q.answer)) await press(p, d);
    await press(p, 'こたえる');
  }
  await waitPhase(p, 'after');
}
// 今の問題を1回まちがえる
async function slip(p) {
  const { run } = await session(p), { q } = run;
  if (q.land === 'pf') {
    const bad = q.keys.find(k => run.play.rem % k !== 0);
    if (bad) await p.page.locator(`[aria-label="${bad}で わる"]`).click(); else await press(p, '素数だ！');
  } else if (q.land === 'kj') {
    const wrong = (run.play.wrong || []).concat(q.answerIndex);
    await p.page.locator('.adv-play-choice').nth([0, 1, 2, 3].find(i => !wrong.includes(i))).click();
  } else {
    await press(p, q.answer === 1 ? '2' : '1');
    await press(p, 'こたえる');
  }
}
async function fail(p) {
  while (await phase(p) === 'ask') await slip(p);
}
async function onward(p) {
  await p.page.waitForTimeout(380);   // 出たばかりの「つぎへ」は、二度押しよけで効かない
  await p.page.locator('.adv-play-acts .adv-btn--main').click();
}
// 最後まで。how(何問目) が 'fail' を返した問題は解き方を見る、'slip' は1回まちがえてから解く
async function finish(p, how = () => 'solve') {
  await skipIntro(p);
  for (let i = 0; i < 12; i++) {
    if (await phase(p) === 'result') return i;
    const way = how(i);
    if (way === 'slip') await slip(p);
    if (way === 'fail') await fail(p); else await solve(p);
    await onward(p);
  }
  return -1;
}
async function party(p) {   // ごほうびの札を最後まで送る
  for (let i = 0, quiet = 0; i < 80 && quiet < 12; i++) {
    if (await p.page.locator('.adv-cel').count()) { quiet = 0; await p.page.keyboard.press('Enter'); } else quiet += 1;
    await p.page.waitForTimeout(150);
  }
}

await runChecks(async ({ open, check, checkPage, shot }) => {
  const calm = (storage, more) => open('', { reduced: true, storage, ...more });
  const noError = (p, name) => check(name + ': エラー0', p.log.errors.length === 0 && p.log.outside.length === 0, p.log);

  /* 見本の8場面 */
  for (const scene of SCENES) for (const width of SIZES) for (const theme of ['day', 'night']) for (const still of [true, false]) {
    if (!still && width !== 375) continue;
    const name = `${scene} ${width} ${theme}${still ? '' : ' 動く'}`;
    const p = await open(`#demo=${scene}${still ? '&still=1' : ''}${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: { pf_x: '1' } });
    if (!still) await p.page.waitForTimeout(2600);
    await checkPage(p, name);
    if (scene.startsWith('battle') && !still) {
      await solve(p);
      await p.page.waitForTimeout(500);
      check(name + ': 取れた経験値が浮く', /＋[1-9]/.test(await p.page.locator('.adv-play-gain').innerText()));
      await checkPage(p, name + ' 答えた後');
    }
    check(name + ': 場面が出ている', (await text(p)).length > 20 && await viewOf(p) === 'play');
    check(name + ': 何も保存しない', await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
    // ことわざの問いは、4つの答えのどれも目立たせない
    check(name + ': 塗りのボタンは多くて1つ', await p.page.locator('.adv-btn--main').count() === (scene === 'battle-kj' && still ? 0 : 1));
    await p.close();
  }
  for (const scene of SCENES) {
    const p = await open(`#demo=${scene}&still=1`, { width: 320, height: 640, fontScale: 2 });
    await checkPage(p, `${scene} 幅320 文字200%`);
    await p.close();
  }
  // キーが15個の段・因数が8個・いちばん長い式
  for (const width of [375, 320]) for (const [land, ref] of [['pf', { land: 'pf', d: 12, n: 87480 }], ['pf', { land: 'pf', d: 12, n: 2 ** 7 * 3 * 5 }], ...[8, 10, 12].map(d => ['dl', CORE.genQuestion('dl', d, CORE.makeRng(3), { recent: [] })])]) {
    const p = await calm(saved(), { width, height: 640 });
    await p.page.evaluate(([l, r]) => {
      const q = ADV_CORE.questionFromRef(r, Math.random, {}), A = window.ADV_APP;
      const run = { ...ADV_CORE.startRun({ mode: 'review', questions: [r] }), q, play: l === 'pf' ? ADV_CORE.pfStart(q) : { mistakes: 0 } };
      A.session.set({ runId: 'x', mode: 'review', params: { mode: 'review' }, run, seq: 0, tally: { held: [], xp: 0, ms: 0, ended: false } });
      A.go('play', { mode: 'review', resume: true });
    }, [land, ref]);
    const name = `${land} ${ref.n || ref.prompt} 幅${width}`;
    await checkPage(p, name);
    await fail(p);
    await checkPage(p, name + ' 解き方');
    check(name + ': 解き方の行がある', await p.page.locator('.adv-play-solution li').count() >= 3);
    await p.close();
  }

  // いちばん長いことわざを解いた後（図鑑に入った札・メダル・ことわざの札）
  for (const width of [375, 320]) for (const fontScale of [1, 2]) {
    const p = await calm(saved(), { width, height: 640, fontScale });
    const t = await p.page.evaluate(() => {
      const A = window.ADV_APP, C = window.ADV_CORE, rng = C.makeRng(5), ctx = { kotowaza: KOTOWAZA };
      const long = KOTOWAZA.reduce((a, b) => (b.t.length > a.t.length ? b : a)).t;
      let q = null;
      for (let i = 0; i < 20000 && !(q && q.t === long); i++) q = C.genQuestion('kj', 1 + i % 12, rng, { recent: [], ...ctx });
      const run = { ...C.startRun({ mode: 'stage', land: 'kj', stage: 1 }), q, play: { mistakes: 0 } };
      A.session.set({ runId: 'x', mode: 'stage', params: { mode: 'stage', land: 'kj', stage: 1 }, run, seq: 0, tally: { held: [], xp: 0, ms: 0, ended: false } });
      A.go('play', { mode: 'stage', land: 'kj', stage: 1, resume: true });
      return q.t === long ? long : '';
    });
    const name = `長いことわざ（${t.length}字） 幅${width} 文字${fontScale * 100}%`;
    check(name + ': 用意できた', t.length > 12);
    await checkPage(p, name);
    await solve(p);
    check(name + ': 図鑑の札が出る', (await p.page.locator('.adv-play-lights').innerText()).includes(t));
    await checkPage(p, name + ' 答えた後');
    if (shotDir) await shot(p, path.join(shotDir, `long-${width}-${fontScale}.png`));
    await p.close();
  }

  /* 4つの国のステージ1を最後まで */
  for (const land of ['pf', 'mul', 'dl', 'kj']) {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land, stage: 1 });
    const asked = await finish(p), total = land === 'kj' ? 8 : 6;
    const s = await record(p), st = s.lands[land].stages[1];
    check(`${land}: 最後まで解ける`, asked === total, asked);
    check(`${land}: ★3・次が開く・たからばこ`, st.stars === 3 && st.clears === 1 && st.chest === 'ready' && s.lands[land].open === 2, st);
    // いっぱつ12点にコンボのおまけ（3問目から2・5問目から4）を足した数と、クリアの30。クエストの分は、その日の中身で変わる
    const least = total * 12 + 2 * 2 + (total - 4) * 4 + 30;
    // キラの生き物（20回に1回）は その1問の経験値が2倍になるので、出た時は下回らない事だけを見る
    const kira = Object.values(s.primes).some(x => x.kira);
    check(`${land}: 経験値`, s.xp >= least && (kira || (s.xp - least) % 10 === 0), { xp: s.xp, least });
    check(`${land}: 図鑑`, land === 'kj' ? Object.keys(s.cards).length === 8 : land !== 'pf' || Object.keys(s.primes).length >= 1);
    check(`${land}: 結果の画面の経験値が記録と同じ`, (await text(p)).includes(`＋${s.xp}`), await text(p));
    check(`${land}: やりかけが消える`, await session(p) === null);
    await party(p);
    await checkPage(p, `${land} 結果`);
    await p.page.locator('.adv-play-chest').click();
    await waitPhase(p, 'ask');
    check(`${land}: たからばこの問題`, (await session(p)).mode === 'chest' && (await session(p)).run.q.d === 3);
    await finish(p);
    const after = await record(p);
    check(`${land}: たからばこが開く`, after.lands[land].stages[1].chest === 'done' && after.xp >= s.xp + 70 && /ひらいた/.test(await text(p)), after.xp - s.xp);
    noError(p, `${land} 通し`);
    await p.close();
  }

  /* まちがえる道 */
  for (const land of ['pf', 'mul', 'dl', 'kj']) {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land, stage: 1 });
    await slip(p);
    const { run } = await session(p);
    check(`${land}: 1回まちがえるとヒント`, /おしい！/.test(await p.page.locator('.adv-play-talk').innerText()) && run.play.mistakes === 1 && await phase(p) === 'ask');
    await p.page.reload();
    await waitPhase(p, 'ask');
    const back = await session(p);
    check(`${land}: 再読み込みで同じ問題・同じミスの数`, JSON.stringify(back.run) === JSON.stringify(run), back.run);
    await fail(p);
    check(`${land}: 解き方が出る`, land === 'kj' ? await p.page.locator('.adv-play-card').count() === 1 : await p.page.locator('.adv-play-solution li').count() >= 2);
    const s = await record(p);
    check(`${land}: リベンジに入る`, s.review.length === 1 && s.review[0].land === land && s.xp === 2, s.review);
    check(`${land}: 責めない文`, !SCOLD.test(await text(p)));
    await onward(p);
    await slip(p); await solve(p); await onward(p);
    const eased = await session(p);
    check(`${land}: 2問まよった後は ヒントつき`, eased.run.eased === true && (await text(p)).includes('ヒントつき') && (await p.page.locator('.adv-play-talk').innerText()).includes('ヒント'));
    noError(p, `${land} まちがい`);
    await p.close();
  }

  /* 連打・空のこたえる・二重の記録・答えた直後の再読み込み */
  {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    await press(p, 'こたえる');
    check('空の「こたえる」はまちがいにしない', (await session(p)).run.play.mistakes === 0 && await phase(p) === 'ask');
    const { run, runId } = await session(p);
    for (const d of String(run.q.answer)) await press(p, d);
    await p.page.evaluate(() => { const b = document.querySelector('.adv-play-send'); b.click(); b.click(); b.click(); });
    check('「こたえる」の連打でも1回だけ', (await record(p)).xp === 12 && (await session(p)).run.results.length === 1);
    await p.page.evaluate(id => window.ADV_APP.commit({ type: 'answer', eid: id + ':1', mode: 'stage', land: 'mul', d: 1, solvedBy: 'first', xp: 12, combo: 1 }), runId);
    check('同じ答えを2回送っても増えない', (await record(p)).xp === 12);
    await p.page.evaluate(() => { const b = document.querySelector('.adv-play-acts .adv-btn--main'); b.click(); b.click(); });
    check('出たばかりの「つぎへ」は効かない', await phase(p) === 'after');
    await p.page.reload();
    await waitPhase(p, 'ask');
    check('答えた後の再読み込みは次の問題へ', (await session(p)).run.results.length === 1 && (await record(p)).xp === 12);
    // 最後の答えの後、結果を見る前に閉じる
    for (let i = 0; i < 4; i++) { await solve(p); await onward(p); }
    await solve(p);
    const xpBefore = (await record(p)).xp;
    check('最後の答えでクリアが記録に入る', (await record(p)).lands.mul.stages[1].clears === 1);
    await p.page.reload();
    await waitPhase(p, 'result');
    check('結果の前に再読み込みしても、結果が出て二重に入らない', (await record(p)).xp === xpBefore && (await record(p)).lands.mul.stages[1].clears === 1 && (await text(p)).includes(`＋${xpBefore}`), await text(p));
    noError(p, '連打');
    await p.close();
  }

  /* ボス */
  for (const land of ['pf', 'mul', 'kj']) {
    const p = await open('', { storage: saved(opened(land, 8)) });   // 登場の演出も見るので、動きは止めない
    await go(p, { mode: 'stage', land, stage: 8 });
    check(`${land} ボス: 登場の札`, await p.page.locator('.adv-play-intro').count() === 1);
    await p.page.keyboard.press('Enter');
    check(`${land} ボス: Enter でとばせる`, await p.page.locator('.adv-play-intro').count() === 0 && (await session(p)).run.play.mistakes === 0);
    const asked = await finish(p, i => (i === 1 ? 'fail' : i === 3 ? 'slip' : 'solve'));
    const st = (await record(p)).lands[land].stages[8];
    check(`${land} ボス: 10問でクリア`, asked === 10 && st.clears === 1 && st.stars === 2, { asked, st });
    noError(p, `${land} ボス`);
    await p.close();
  }
  {
    const p = await calm(saved(opened('dl', 8)));
    await go(p, { mode: 'stage', land: 'dl', stage: 8 });
    await fail(p);
    check('ボス: まもりが1枚われる', await p.page.locator('.adv-play-shields i[data-broken]').count() === 1);
    await onward(p);
    const more = await finish(p, () => 'fail');
    const s = await record(p), words = await text(p);
    check('ボス: 3枚で逃げられる・責めない文', more === 2 && s.lands.dl.stages[8].clears === 0 && s.xp === 6 && /にげていった/.test(words) && !SCOLD.test(words), words);
    await party(p);
    await press(p, 'もういちど ちょうせん');
    await waitPhase(p, 'ask');
    check('ボス: もういちど ちょうせん できる', (await session(p)).run.results.length === 0 && (await session(p)).run.stage === 8);
    noError(p, 'ボスに逃げられる');
    await p.close();
  }

  /* 塔・ちからだめし・リベンジ */
  {
    const p = await calm(saved(xp(300)));
    await go(p, { mode: 'tower' });
    check('塔: 5問で終わる', await finish(p, i => (i < 2 ? 'fail' : 'solve')) === 5);
    check('塔: 3問いっぱつで次の階へ', (await record(p)).tower.floor === 2 && (await record(p)).tower.best === 1);
    await party(p);
    await press(p, 'つぎの かいへ');
    await waitPhase(p, 'ask');
    check('塔: 2階が始まる', (await session(p)).run.floor === 2);
    await finish(p, () => 'fail');
    check('塔: 足りない時は同じ階', (await record(p)).tower.floor === 2 && /もういちど/.test(await text(p)) && !SCOLD.test(await text(p)));
    noError(p, '塔');
    await p.close();
    const n = await calm(saved(xp(300)), { block: ['kotowaza-data.js'] });
    await go(n, { mode: 'tower' });
    check('ことわざが無い塔も5問', await finish(n) === 5 && !(await record(n)).stats.kj[1]);
    await n.page.evaluate(() => window.ADV_APP.go('home'));
    await go(n, { mode: 'stage', land: 'kj', stage: 1 });
    check('ことわざが無い里は始まらない', /いまは あそべません/.test(await text(n)) && await session(n) === null);
    noError(n, 'ことわざが無い');
    await n.close();
  }
  {
    const p = await calm(saved(xp(120)));
    await go(p, { mode: 'trial', land: 'pf', stage: 4 });
    await finish(p, i => (i === 1 ? 'slip' : 'solve'));
    check('ちからだめし: 届かない時は開かない', (await record(p)).lands.pf.open === 1 && !SCOLD.test(await text(p)));
    await party(p);
    await press(p, 'もういちど ちょうせん');
    await waitPhase(p, 'ask');
    await finish(p);
    await p.page.locator('.adv-cel--big').waitFor({ timeout: 4000 });
    let door = '';
    for (let i = 0; i < 20 && await p.page.locator('.adv-cel').count(); i++) { door += await p.page.locator('.adv-cel').first().getAttribute('aria-label'); await p.page.keyboard.press('Enter'); await p.page.waitForTimeout(60); }
    check('ちからだめし: 受かって先が開く演出', (await record(p)).lands.pf.open === 4 && /ステージ4」が ひらいた/.test(door), door);
    noError(p, 'ちからだめし');
    await p.close();
  }
  {
    // 1日目: 1問まちがえる → 翌日（時計を1日進める）: リベンジに出る
    const p = await calm(saved(), { init: () => { const real = Date.now; Date.now = () => real() + Number(sessionStorage.getItem('ahead') || 0); } });
    await go(p, { mode: 'stage', land: 'pf', stage: 1 });
    await fail(p);
    const missed = (await record(p)).review[0].q.n;
    await go(p, { mode: 'review' });
    check('リベンジ: その日のうちは出ない', /リベンジは ないよ/.test(await text(p)));
    await p.page.evaluate(ms => { sessionStorage.setItem('ahead', ms); window.ADV_APP.go('home'); }, DAY);
    await p.page.reload();
    await p.page.getByRole('button', { name: /^リベンジ/ }).click();
    await waitPhase(p, 'ask');
    check('リベンジ: 翌日に同じ問題が出る', (await session(p)).run.q.n === missed);
    await finish(p);
    check('リベンジ: 段が進む', (await record(p)).review[0].step === 1);
    noError(p, 'リベンジ');
    await p.close();
  }

  /* 途中でやめる・ブラウザの戻る・1日の上限・離れた後 */
  {
    const p = await open('', { storage: saved() });
    await p.page.getByRole('button', { name: 'ぼうけんに出る' }).click();
    await waitPhase(p, 'ask');
    await p.page.waitForTimeout(700);
    check('円の切り替えが片づく', await p.page.locator('.adv-iris').count() === 0);
    await p.page.goBack();
    await p.page.locator('dialog').waitFor();
    await press(p, 'つづける');
    check('ブラウザの戻る→つづける', await viewOf(p) === 'play' && await phase(p) === 'ask');
    await solve(p);
    const kept = (await record(p)).xp;
    await press(p, 'やめる');
    await p.page.locator('dialog').getByRole('button', { name: 'やめる' }).click();
    await waitView(p, 'map');
    check('やめる→地図へ・経験値は残る・クリアにしない', (await record(p)).xp === kept && kept > 0 && (await record(p)).lands.pf.stages[1].clears === 0 && await session(p) === null);
    await p.page.evaluate(() => { window.ADV_APP.go('home'); window.ADV_APP.go('play', { mode: 'review' }); window.ADV_APP.go('play', { mode: 'stage', land: 'pf', stage: 1 }); });
    await solve(p);   // 粒・飛ぶかけら・遅れて出る札が残っている間に離れる
    await p.page.evaluate(() => {
      window.ADV_APP.go('map', { land: 'mul' });
      window.changes = 0;
      setTimeout(() => new MutationObserver(list => { window.changes += list.length; }).observe(document.getElementById('adv-main'), { childList: true, subtree: true, attributes: true, characterData: true }), 200);
    });
    await p.page.waitForTimeout(2200);
    check('離れた後に画面が書き換わらない', await p.page.evaluate(() => window.changes) === 0, await p.page.evaluate(() => window.changes));
    check('離れた後に残り物が無い', await p.page.locator('.adv-play-fly, .adv-iris, .adv-play-intro').count() === 0 && await p.page.evaluate(() => window.ADV_FX.status().particles) === 0);
    await p.page.evaluate(() => {
      window.ADV_APP.commit({ type: 'settings', patch: { dailyLimit: 3 } });
      for (let i = 0; i < 3; i++) window.ADV_APP.commit({ type: 'runEnd', eid: 'y' + i, mode: 'stage', land: 'pf', stage: 1, cleared: false, stars: 0, bonusXp: 0, comboMax: 0, ms: 1 });
    });
    check('1日の上限では始めない', await go(p, { mode: 'stage', land: 'pf', stage: 1 }) === false && await viewOf(p) === 'map');
    noError(p, 'やめる');
    await p.close();
  }

  /* 戦いの途中で、ほかのまどが記録をやり直した・保存がいっぱい */
  {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    const other = await p.page.context().newPage();
    await other.goto(p.page.url());
    await other.evaluate(() => window.ADV_STORE.replace(window.ADV_STATE.newState(Date.now(), 'x'), Date.now(), 'reset'));
    await waitView(p, 'home');
    check('ほかのまどのやり直し: ホームへ・前の答えは入らない', (await record(p)).xp === 0 && await session(p) === null);
    noError(p, 'ほかのまど');
    await other.close();
    await p.close();
    const f = await calm(saved());
    await f.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('いっぱい', 'QuotaExceededError'); }; });
    await go(f, { mode: 'stage', land: 'mul', stage: 1 });
    const answers = [];
    for (let i = 0; i < 6; i++) {   // やりかけも書けないので、答えは画面の式から計算する
      const [x, y] = (await f.page.locator('.adv-play-eq').innerText()).match(/\d+/g).map(Number);
      for (const d of String(x * y)) await press(f, d);
      await press(f, 'こたえる');
      answers.push(await phase(f));
      await onward(f);
    }
    check('保存がいっぱい: 帯を出して最後まで遊べる', answers.every(x => x === 'after') && await phase(f) === 'result' && await f.page.locator('.adv-band').count() === 1);
    noError(f, '保存がいっぱい');
    await f.close();
  }

  /* キーボードだけで1つ解く（動きのある方） */
  for (const land of ['pf', 'mul', 'kj']) {
    const p = await open('', { storage: saved(), width: 1280, height: 800 });
    await go(p, { mode: 'stage', land, stage: 1 });
    const KEYS = '1234567890qwert';
    for (let i = 0; i < 10 && await phase(p) !== 'result'; i++) {
      const { run } = await session(p), { q } = run;
      if (land === 'pf') {
        for (let { rem } = run.play; rem > 1;) {
          const f = CORE.smallestFactor(rem);
          if (rem === f) { await p.page.keyboard.press('Enter'); break; }
          await p.page.keyboard.press(KEYS[q.keys.indexOf(f)]);
          rem /= f;
        }
      } else if (land === 'mul') {
        await p.page.keyboard.type('9');
        await p.page.keyboard.press('Backspace');
        await p.page.keyboard.type(String(q.answer));
        await p.page.keyboard.press('Enter');
      } else {
        await p.page.keyboard.press(String(q.answerIndex + 1));
      }
      await waitPhase(p, 'after');
      await p.page.waitForTimeout(400);
      await p.page.keyboard.press('Enter');
    }
    check(`キーボードだけ ${land}: ★3`, (await record(p)).lands[land].stages[1].stars === 3 && await phase(p) === 'result');
    await p.page.waitForTimeout(500);
    await p.page.keyboard.press('Enter');   // ★の途中で「つぎへ」→ ごほうびを見せてから次へ
    await p.page.locator('.adv-cel').first().waitFor({ timeout: 4000 });
    check(`キーボードだけ ${land}: 先に押しても ごほうびを見せる`, await phase(p) === 'result');
    await party(p);
    await waitPhase(p, 'ask');
    check(`キーボードだけ ${land}: つぎのステージへ`, (await session(p)).run.stage === 2 && (await session(p)).run.land === land);
    noError(p, `キーボード ${land}`);
    await p.close();
  }

  /* 動きの途中の絵 */
  if (shotDir) {
    const film = async (p, name, times) => {
      const from = Date.now();
      for (const ms of times) { await p.page.waitForTimeout(Math.max(0, ms - (Date.now() - from))); await shot(p, path.join(shotDir, `${name}-${ms}.png`)); }
    };
    const pf = await open('#demo=battle-pf');
    await pf.page.locator('[aria-label="3で わる"]').click();
    await film(pf, 'split', [100, 400, 1000]);
    for (const f of [2, 2, 5]) await pf.page.locator(`[aria-label="${f}で わる"]`).click();
    await film(pf, 'win', [100, 450, 800, 1400]);
    await pf.close();
    const res = await open('#demo=result');
    await film(res, 'stars', [500, 1100, 1500, 2300]);
    await res.close();
    const boss = await open('', { storage: saved(opened('mul', 8)) });
    await go(boss, { mode: 'stage', land: 'mul', stage: 8 });
    await film(boss, 'boss', [700, 1100, 1700]);
    await boss.close();
    for (const land of ['mul', 'kj']) {
      const p = await open(`#demo=battle-${land}`);
      const q = await p.page.evaluate(() => window.ADV_APP.session.get().run.q);
      if (land === 'mul') { for (const d of String(q.answer)) await press(p, d); await press(p, 'こたえる'); } else await p.page.locator('.adv-play-choice').nth(q.answerIndex).click();
      await film(p, `after-${land}`, [900]);
      await p.close();
    }
  }
});
