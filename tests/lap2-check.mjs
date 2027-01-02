// 裏（ハード）（mode 'lap2'・2周目）の画面の機械の確かめ。裏（ふつう）（mode 'lapPlain'）と 裏（鬼ハード）（mode 'lapOni'）は、同じ流れのうち要る所だけを、後ろの方で回す。
//   node tests/lap2-check.mjs                 確かめだけ
//   node tests/lap2-check.mjs --shots <場所>   見本の場面の絵も撮る（幅390と1024・昼と夜）
// 決まりと記録の中身は lap2.test.js。ここは、割った後の数・選んだ素数・ヒントが、画面のどこにも出ない事と、地図から結果までの流れを見る。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runChecks, freshTiers, inView, openPicker, switchTier, tierState } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js'), KOTOWAZA = require('../kotowaza-data.js'), OPEN_LANDS = require('./open-lands.js');
const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 86400000, NO_XP = { first: 0, retry: 0, bonus: 0, total: 0 }, MODE = 'lap2', NAME = '裏（ハード）', PLAIN = 'lapPlain', PLAIN_NAME = '裏（ふつう）', LAP_ONI = 'lapOni', LAP_ONI_NAME = '裏（鬼ハード）';
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCENES = ['map-lap2', 'intro-lap2', 'battle-lap2', 'battle-lap2-nolist', 'battle-lap2-mul', 'boss-lap2', 'result-lap2', 'result-lap2-out'];
const PHONE = { width: 390, height: 844 };
const last = list => list[list.length - 1];

/* ---------- 記録の用意 ---------- */
const clears = (mode, land, top) => Array.from({ length: top }, (_, i) => ({ type: 'runEnd', mode, land, stage: i + 1, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }));
// 裏の1面に、1回届かなかった回
const missed = (land, mode = MODE) => ({ ...clears(mode, land, 1)[0], cleared: false, stars: 0 });
// はじめたばかりの記録。lap は国ごとの、裏（mode）でクリアした面の数。boss はハードのボスをクリアした国（裏が開く）。xp は塔の回で足す
function saved({ lap = {}, boss = [], xp = 0, more = [], mode = MODE } = {}) {
  const now = Date.now();
  let s = STATE.newState(now - DAY, 'check');
  const events = [{ type: 'profile', name: 'ハル', onboarded: true }, ...(xp ? [{ type: 'runEnd', mode: 'tower', floor: 1, cleared: true, stars: 0, climb: 1, xp: { first: xp, retry: 0, bonus: 0, total: xp }, firstCount: 0, comboMax: 0, ms: 1000 }] : []),
    ...more, ...boss.flatMap(land => [...clears('stage', land, 2), ...clears('ura', land, 8)]), ...Object.entries(lap).flatMap(([land, top]) => clears(mode, land, top))];
  events.forEach((ev, i) => { s = STATE.applyEvent(s, { eid: 'pre:' + i, ...ev }, now - DAY).state; });
  return { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify([...CORE.LANDS, ...CORE.LANDS.flatMap(land => [`lap2:${land}`, `lapPlain:${land}`, `lapOni:${land}`])]) };
}

/* ---------- 問題の用意 ---------- */
const newRun = (land, stage, level = 9, mode = MODE) => CORE.startRun({ mode, land, stage, level });
const draw = (run, seed) => CORE.runNextQuestion(run, CORE.makeRng(seed), { recent: [], kotowaza: KOTOWAZA });
// 割った後の残りが、画面のほかの数（はじめの数・キー・面の番号・何問目）の一部と重ならない問題。順番は小さい素数から。
// 最後に残る1つは素数なので、いつもキーにある。それは rems に入れず、場所を決めて（体・袋・言葉・読み上げ）見る
function clearForest(stage, mode = MODE) {
  for (let seed = 1; seed < 4000; seed++) {
    const run = draw(newRun('pf', stage, 9, mode), seed), { q } = run, rems = [];
    if (q.isPrimeCreature || q.factors.length < 4) continue;
    let rem = q.n;
    for (const p of q.factors.slice(0, -2)) { rem /= p; rems.push(rem); }
    const others = [q.n, ...q.keys, stage, ...Array.from({ length: 12 }, (_, i) => i)].map(String);
    if (rems.some(r => String(r).length < 2 || others.some(o => o.includes(String(r)) || String(r) === o))) continue;
    return { run, rems };
  }
  throw new Error(`森 ${stage}面に、確かめに使える問題が無い`);
}

/* ---------- 画面の操作 ---------- */
const session = p => p.page.evaluate(() => window.ADV_APP.session.get());
const waitPhase = (p, name) => p.page.waitForFunction(n => { const v = document.querySelector('.adv-view'); return v && v.dataset.phase === n; }, name, { timeout: 8000 });
const canAct = p => p.page.locator('.adv-view[data-hold]').waitFor({ state: 'detached' });
const press = (p, name) => p.page.getByRole('button', { name, exact: true }).click();
const END_LINE = 'のこりが 素数に なったら「素数だ！」を おそう。さいごの 素数は おしても われないよ', END_BRIEF = 'さいごの 素数は おさずに「素数だ！」';
const PRESS_GAP = 320;   // 同じキーの 300ms 以内の2度目は数えないので、人の速さで押す
const cut = async (p, n) => { await canAct(p); await p.page.waitForTimeout(PRESS_GAP); await p.page.locator(`.adv-play-key[aria-label="${n}で わる"]`).click(); };
const says = p => p.page.locator('.adv-play-words').innerText();
// 読み上げは、少し遅れて入る。続けて押すと、前の文が一瞬だけ入ってから新しい文に替わるので、落ち着いてから読む
const spoken = p => p.page.waitForFunction(() => document.getElementById('adv-say').textContent.trim() !== '', null, { timeout: 3000 }).catch(() => {});
const heard = async p => { await spoken(p); await p.page.waitForTimeout(100); await spoken(p); return p.page.locator('#adv-say').textContent(); };
const toMap = (p, land = 'pf') => p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
// 画面の中の、目に見える文字・読み上げの名前・絵の中の文字・CSS の擬似の文字・data- の値の全部
const everything = p => p.page.evaluate(() => {
  const out = [document.title];
  for (const el of document.querySelectorAll('body *')) {
    if (['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
    for (const node of el.childNodes) if (node.nodeType === 3) out.push(node.nodeValue);
    for (const { name, value } of el.attributes) if (/^(aria-|data-|title|alt|label|style)/.test(name)) out.push(value);
    for (const side of ['::before', '::after']) { const { content } = getComputedStyle(el, side); if (content && !['none', 'normal'].includes(content)) out.push(content); }
  }
  return out.filter(t => t.trim());
});
const whole = n => new RegExp(`(?<![\\d.])${n}(?![\\d.])`);   // 1つの数として出ているか（座標などの長い数の一部は数えない）
const leaks = async (p, numbers) => { const list = await everything(p); return numbers.flatMap(n => list.filter(t => whole(n).test(t)).map(t => `${n}: ${t.slice(0, 80)}`)); };
const body = p => p.page.evaluate(() => {
  const foe = document.querySelector('.adv-play-foe'), svg = foe.querySelector('svg');
  return { size: foe.style.getPropertyValue('--adv-size'), eyes: svg.querySelectorAll('.adv-eye').length, marks: svg.querySelectorAll('.adv-horn, .adv-tail, .adv-spot, .adv-glow').length, number: svg.querySelector('.adv-num').textContent, label: svg.getAttribute('aria-label') };
});
async function onward(p) {
  await p.page.waitForTimeout(380);   // 出たばかりの「つぎへ」は、二度押しよけで効かない
  await p.page.locator('.adv-play-acts .adv-btn--main').click();
}
async function party(p) {   // ごほうびの札を最後まで送り、見えた札の文を返す
  const seen = [];
  for (let i = 0, quiet = 0; i < 80 && quiet < 14; i++) {
    const big = p.page.locator('.adv-cel--big');
    if (await big.count()) { quiet = 0; seen.push(await big.first().innerText().catch(() => '')); await p.page.keyboard.press('Enter'); } else quiet += 1;
    await p.page.waitForTimeout(150);
  }
  return seen.join('\n');
}
// 1問を正しく解く。国ごとの手
async function solve(p) {
  const { q, play } = (await session(p)).run;
  await canAct(p);
  if (q.land === 'pf') {
    let { rem } = play;
    while (rem > 1 && !CORE.isPrime(rem)) { const f = CORE.smallestFactor(rem); await cut(p, f); rem /= f; }
    await p.page.locator('.adv-play-declare').click();
  } else if (q.land === 'kj') await p.page.locator('.adv-play-choice').nth(q.answerIndex).click();
  else { await p.page.keyboard.type(String(q.answer)); await p.page.keyboard.press('Enter'); }
  await waitPhase(p, 'after');
}
// まちがいを1回
async function slip(p) {
  const { q, play } = (await session(p)).run;
  await canAct(p);
  if (q.land === 'pf') await cut(p, q.keys.find(k => play.rem % k !== 0));
  else if (q.land === 'kj') await p.page.locator('.adv-play-choice').nth((q.answerIndex + 1) % 4).click();
  else { await p.page.keyboard.type(String(q.answer + 1)); await p.page.keyboard.press('Enter'); }
}

await runChecks(async ({ open, check, checkPage, shot }) => {
  const noError = (p, name) => check(`${name}: ページのエラー0・外への通信0`, p.log.errors.length === 0 && p.log.outside.length === 0, p.log);
  // やりかけを置いて開く。やりかけの形は、画面が書く物と同じ
  const place = async (run, opts) => {
    const { land, stage, mode } = run;
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ lap: { [land]: stage - 1 }, mode }), ...opts });
    await p.page.evaluate(({ l, n, mode, r }) => {
      const params = { mode, land: l, stage: n };
      window.ADV_APP.session.set({ runId: 'x' + Math.random(), mode, params, run: r, seq: r.results.length, tally: { held: [], xp: 0, gain: 0, quest: 0, quests: [], ms: 0, ended: false } });
      window.ADV_APP.go('play', { ...params, resume: true });
    }, { l: land, n: stage, mode, r: run });
    await waitPhase(p, 'ask');
    return p;
  };

  /* 見本の場面 */
  for (const scene of SCENES) for (const size of [PHONE, { width: 1024, height: 768 }, { width: 320, height: 568 }]) for (const theme of ['day', 'night']) {
    const name = `${scene} ${size.width} ${theme}`;
    const p = await open(`#demo=${scene}&still=1${theme === 'night' ? '&theme=night' : ''}`, { ...size, dark: theme === 'night', storage: { pf_x: '1' } });
    if (scene === 'result-lap2-out' && size.width === 320) await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
    await checkPage(p, name);
    check(`${name}: 何も保存しない`, await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
    if (shotDir && size.width !== 320) await shot(p, path.join(shotDir, `${scene}-${size.width}-${theme}.png`));
    await p.close();
  }
  for (const scene of SCENES) for (const width of [320, 390]) {
    const p = await open(`#demo=${scene}&still=1`, { width, height: 640, fontScale: 2 });
    if (scene.startsWith('result-')) await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
    await checkPage(p, `${scene} 幅${width} 文字200%`);
    if (shotDir && width === 390) { await p.page.evaluate(() => scrollTo(0, 0)); await shot(p, path.join(shotDir, `${scene}-big.png`)); }
    await p.close();
  }

  /* 地図: はじめての記録では、4つの国とも鍵つき（前は、はじめから開いていた。その国のハードのボスで開く形に変わった） */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved() });
    for (const land of CORE.LANDS) {
      await toMap(p, land);
      const shut = await tierState(p.page);
      check(`${land}の地図: 「うら」が鍵つき`, shut.other.name === 'うら' && shut.other.locked && shut.other.icon, shut);
      check(`${land}の地図: 上の1行は、閉じている最初の1つ（ハード）の事`, shut.line === 'ステージ2を クリアすると ハードが ひらくよ', shut.line);
      const said = await switchTier(p.page, MODE);
      check(`${land}の地図: 押すと、開く条件を言うだけ`, said === '裏（ハード）は ハードの ボスを クリアすると ひらくよ' && await p.page.locator('.adv-view[data-tier]').count() === 0, said);
    }
    await checkPage(p, '裏が閉じている地図');
    noError(p, '裏が閉じている地図');
    await p.close();
  }

  /* 地図: ハードのボスをクリアした国では、開いている */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ boss: CORE.LANDS }) });
    for (const land of CORE.LANDS) {
      await toMap(p, land);
      const open = await tierState(p.page);
      check(`${land}の地図: 「うら」が鍵なし`, open.other.name === 'うら' && !open.other.locked && !open.other.icon, open);
    }
    await toMap(p);
    await switchTier(p.page, MODE);
    check('押すと裏の地図になる', await p.page.locator(`.adv-view[data-tier="${MODE}"] .adv-vista[data-sky="${MODE}"]`).count() === 1);
    check('8つの面が全部開いている', await p.page.locator('.adv-square button[data-state="open"]').count() === 8);   // 前は1面だけ。ハードのボスで、全部の面が開く形に変わった
    check('地図の1行: 森は、割った後の数が見えない事', /わった あとの 数は 見えないよ/.test(await p.page.locator('.adv-map-about').innerText()));
    await checkPage(p, '裏の地図');
    await toMap(p, 'mul');
    check('ほかの国の地図も裏のまま開く', await p.page.locator(`.adv-view[data-tier="${MODE}"]`).count() === 1 && /ヒントは 出ないよ/.test(await p.page.locator('.adv-map-about').innerText()));
    await p.page.reload();
    await toMap(p, 'dl');
    check('読み直しても裏のまま', await p.page.locator(`.adv-view[data-tier="${MODE}"]`).count() === 1);
    noError(p, '地図');
    await p.close();
  }

  /* 始める前の窓: 面ごとの決まり。レベル1でも10でも同じ */
  for (const xp of [0, CORE.totalForLevel(10)]) {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved({ xp, lap: { pf: 7, mul: 7, kj: 7 } }), advcfg_tier: MODE } });
    for (const land of ['pf', 'mul', 'kj']) for (const stage of [1, 4, 7, 8]) {
      await toMap(p, land);
      await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
      const text = await p.page.locator('dialog').innerText(), rule = CORE.stageRule({ mode: MODE, land, stage, level: xp ? 10 : 1 }), b = rule.binds, name = `窓 ${land} ${stage}面 ${xp ? 'レベル10' : 'レベル1'}`;
      check(`${name}: 題と、問題数・いっぱつの数`, text.includes(NAME) && text.includes(`${rule.total}問中 ${rule.needFirst}問 いっぱつ`), text);
      check(`${name}: しばりの文`, /わった あとの/.test(text) === Boolean(b.blind) && /えらんだ 素数も 見えないよ/.test(text) === Boolean(b.nolist) && /ヒントは 出ないよ/.test(text) === Boolean(b.nohint) && /チャンスは 1回/.test(text) === Boolean(b.once), text);
      check(`${name}: 続けて押す時の間の事を、森だけで言う`, text.includes('おなじ 素数は まを あけて おそう') === (land === 'pf'), text);
      check(`${name}: 終わり方を、森だけで言う`, text.includes(END_BRIEF) === (land === 'pf'), text);
      check(`${name}: 図鑑に入らない事`, text.includes(`${NAME}は ずかんに 入らないよ`), text);
      const asked = { pf: { 1: '10問中 8問', 4: '10問中 8問', 7: '10問中 8問', 8: '10問中 9問' }, mul: { 1: '8問中 7問', 4: '6問中 6問', 7: '6問中 6問', 8: '10問中 10問' }, kj: { 1: '12問中 11問', 4: '10問中 10問', 7: '10問中 10問', 8: '10問中 10問' } }[land][stage];
      check(`${name}: 面ごとの決まりの数`, text.includes(`${asked} いっぱつ`) && (land === 'pf' || !/いいのは/.test(text)), text);
      check(`${name}: とき方を見たらクリアにならない事`, text.includes('とき方を 見たら、クリアには ならないよ') === stage < 7, text);
      const none = Boolean(b.once) && land !== 'pf';   // 1問も落とせない面
      check(`${name}: 1問でも落としたら終わる面だけ、そう言う`, /1問でも まちがえたら、そこで おしまい/.test(text) === none && (!none || !/つぎの 問題へ すすむよ|まちがえて いいのは/.test(text)), text);
      if (stage === 7 && !none) check(`${name}: まちがえてよい数`, text.includes(`まちがえて いいのは ${rule.total - rule.needFirst}問まで`), text);
      check(`${name}: 全部いっぱつが要る4〜6面だけ、そう言う`, text.includes('ぜんぶ 1回で 正解すると クリア') === (rule.needFirst === rule.total && !b.once), text);
      check(`${name}: まもりが無くなったら終わる事`, text.includes('まもりが なくなったら おしまい') === (stage === 8 && !none), text);
      if (stage === 8) check(`${name}: まもりの数`, text.includes(`まもりは ${rule.total - rule.needFirst + 1}まい。1回 まちがえると`), text);
      await press(p, 'とじる');
    }
    noError(p, `窓 ${xp}`);
    await p.close();
  }

  /* 始める前の窓: 決まりの行がボタンに かくれる時は、続きがある印を出す。下まで送れば全部読める */
  for (const [stage, width, height, fontScale, long] of [[7, 375, 667, 1, false], [8, 320, 568, 1, true], [7, 320, 568, 2, true]]) {
    const p = await open('', { width, height, fontScale, reduced: true, storage: { ...saved({ lap: { pf: 7 } }), advcfg_tier: MODE } }), name = `窓 森${stage}面 ${width}×${height} 文字${fontScale}倍`, box = p.page.locator('dialog');
    await toMap(p);
    await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
    await p.page.waitForTimeout(400);
    const hidden = () => box.evaluate(d => { const top = d.querySelector('.adv-dialog-acts').getBoundingClientRect().top; return [d.hasAttribute('data-more'), [...d.querySelectorAll('.adv-sheet-rule > *, .adv-sheet-line')].filter(x => x.getBoundingClientRect().bottom > top + 1).length]; });
    const at = await hidden();
    check(`${name}: かくれた行がある時だけ、続きがある印`, at[0] === long && at[1] > 0 === long, at);
    if (long) check(`${name}: 印が1行（上下の余白 24px こみ）`, await box.locator('.adv-dialog-acts').evaluate(x => parseFloat(getComputedStyle(x, '::before').height)) <= 48, await box.locator('.adv-dialog-acts').evaluate(x => getComputedStyle(x, '::before').height));
    if (shotDir) await shot(p, path.join(shotDir, `sheet-${stage}-${width}-${fontScale}.png`));
    await box.evaluate(d => { d.scrollTop = d.scrollHeight; });
    await p.page.waitForTimeout(200);
    check(`${name}: 下まで送ると、全部の行が読めて印が消える`, (await hidden()).join() === 'false,0', await hidden());
    if (shotDir && long) await shot(p, path.join(shotDir, `sheet-${stage}-${width}-${fontScale}-end.png`));
    noError(p, name);
    await p.close();
  }

  /* 森: 割るたびに、残りの数がどこにも出ない。動く時と、動きを減らす時 */
  for (const [mode, stages] of [[MODE, [2, 5, 7, 8]], [PLAIN, [4, 7]], [LAP_ONI, [3, 6]]]) for (const stage of stages) for (const reduced of [false, true]) {
    const { run, rems } = clearForest(stage, mode), { q } = run, hidden = stage >= 4, name = `${{ [MODE]: '', [PLAIN]: `${PLAIN_NAME} `, [LAP_ONI]: `${LAP_ONI_NAME} ` }[mode]}森 ${stage}面 ${reduced ? '動きを減らす' : '動く'}`;
    const p = await place(run, { reduced });
    const start = await body(p);
    check(`${name}: はじめの数は見える`, start.number === String(q.n) && start.label === `${q.n} の 生き物`, start);
    check(`${name}: 印の無い絵`, start.marks === 0, start);
    for (const [i, rem] of [...rems, last(q.factors)].entries()) {
      await cut(p, q.factors[i]);
      const now = [...await leaks(p, rems)];
      await p.page.waitForTimeout(reduced ? 160 : 1100);   // 飛ぶかけら・表情が戻るところまで
      const found = [...now, ...await leaks(p, rems)];
      check(`${name}: ${i + 1}回目の後、残り ${rem} が画面・読み上げ・絵の どこにも無い`, found.length === 0, found);
      check(`${name}: ${i + 1}回目の後、体の数・大きさ・目・印が変わらない`, JSON.stringify(await body(p)) === JSON.stringify(start), await body(p));
      check(`${name}: ${i + 1}回目の後、落ちる印が無い`, await p.page.locator('.adv-play-part').count() === 0);
      const said = [(await says(p)).replace(/\s/g, ''), (await heard(p)).replace(/\s/g, '')], tail = '？の数をおぼえてね。まだわれるかな？', head = hidden ? 'われた！' : `${q.factors[i]}でわれた！`;
      check(`${name}: ${i + 1}回目の後の文`, said[0] === `${head}${tail}` && said[1] === head, said);
      const bag = p.page.locator('.adv-play-bag'), pieces = bag.locator('.adv-play-shard');
      check(`${name}: かけらの数`, await pieces.count() === i + 1);
      const texts = (await pieces.allTextContents()).join(''), label = await bag.getAttribute('aria-label');
      if (hidden) {
        const looks = await pieces.evaluateAll(list => new Set(list.map(x => x.innerHTML)).size);
        check(`${name}: かけらの中身が、文字にも色にも読み上げにも無い`, texts.trim() === '' && looks === 1 && label === `かけらの ふくろ。${q.n}＝かけら ${i + 1}こ×？`, [texts, looks, label]);
        check(`${name}: 言葉にも、割った素数が無い`, !/\d/.test(await says(p)) && !/\d/.test(await heard(p)), [await says(p), await heard(p)]);
      } else check(`${name}: 選んだ素数は見える`, texts.replace(/\s/g, '') === q.factors.slice(0, i + 1).join('') && label.endsWith(`${q.factors.slice(0, i + 1).join('×')}×？`), [texts, label]);
    }
    /* 読み直した後 */
    await p.page.reload();
    await waitPhase(p, 'ask');
    const after = await leaks(p, rems);
    check(`${name}: 読み直した後も、残りが無い`, after.length === 0, after);
    check(`${name}: 読み直した後も、体が同じ`, JSON.stringify(await body(p)) === JSON.stringify(start), await body(p));
    check(`${name}: 読み直した後も、かけらの数が同じ`, await p.page.locator('.adv-play-bag .adv-play-shard').count() === rems.length + 1);
    noError(p, name);
    await p.close();
  }

  /* 森: 300ms以内の2度目は、残りが割れる時も割れない時も、押したキーが同じ時間だけ薄くなる。ほかは何も変わらない（合図から、まだ割れるかが分からない） */
  for (const stage of [1, 7]) for (const reduced of [true, false]) {
    const seen = [];
    for (const more of [true, false]) {
      let run = null;
      for (let seed = 1; !run && seed < 6000; seed++) { const r = draw(newRun('pf', stage), seed), [f, g] = r.q.factors; if (r.q.factors.length > 2 && (g === f) === more) run = r; }
      const p = await place(run, { reduced }), [f] = run.q.factors, name = `森 ${stage}面 二度押し（残りが${more ? '割れる' : '割れない'}・${reduced ? '動きを減らす' : '動く'}）`;
      await canAct(p);
      const got = await p.page.evaluate(async label => {
        const key = document.querySelector(`.adv-play-key[aria-label="${label}"]`), view = document.querySelector('.adv-view');
        const look = () => { const c = view.cloneNode(true); c.querySelectorAll('[data-dropped]').forEach(x => x.removeAttribute('data-dropped')); return c.innerHTML; };
        key.click();
        const before = look(), said = document.getElementById('adv-say').textContent;
        key.click();
        const same = before === look() && said === document.getElementById('adv-say').textContent, from = performance.now(), marked = [...view.querySelectorAll('[data-dropped]')], opacity = getComputedStyle(key).opacity;
        while (key.dataset.dropped && performance.now() - from < 2000) await new Promise(requestAnimationFrame);
        return { same, mark: marked.length === 1 && marked[0] === key ? key.dataset.dropped === undefined && 'key' : 'none', opacity, ms: performance.now() - from, attrs: key.getAttributeNames().join() };
      }, `${f}で わる`);
      check(`${name}: 押したキーだけが 0.3秒 薄くなり、ほかは変わらない`, got.same && got.mark === 'key' && got.opacity === '0.4' && got.ms >= 280 && got.ms <= 480, got);
      check(`${name}: 数えない`, (await session(p)).run.play.taken.length === 1 && (await session(p)).run.play.mistakes === 0, (await session(p)).run.play);
      seen.push([got.same, got.mark, got.opacity, got.attrs]);
      noError(p, name);
      await p.close();
    }
    check(`森 ${stage}面 二度押し: 割れる時と割れない時で、合図が同じ`, JSON.stringify(seen[0]) === JSON.stringify(seen[1]), seen);
  }

  /* 森: 押した時刻は、やりかけの再開の後に持ち越さない（正しい1押しが消えない） */
  {
    let run = null;
    for (let seed = 1; !run && seed < 6000; seed++) { const r = draw(newRun('pf', 1), seed), [f, g] = r.q.factors; if (r.q.factors.length > 2 && g === f) run = r; }
    const [f] = run.q.factors, p = await place({ ...run, play: { ...CORE.pfAct(run.q, run.play, { type: 'tap', p: f, t: 0 }).st, last: { key: f, t: 1e5 } } });
    await canAct(p);
    await p.page.evaluate(() => { performance.now = () => 1e5 + 100; });   // 前の回に押した時刻のすぐ後と同じ時計にする
    await p.page.locator(`.adv-play-key[aria-label="${f}で わる"]`).click();
    check('森: 続きから開いた後の1押しは、前に押した時刻に関係なく数える', (await session(p)).run.play.taken.length === 2, (await session(p)).run.play);
    await p.close();
  }

  /* 森: 指で押した後に残る「上に乗せた時」の見え方で、選んだ素数が分からない */
  {
    const p = await place(draw(newRun('pf', 5), 11)), key = p.page.locator('.adv-play-key').first(), look = () => key.evaluate(x => [getComputedStyle(x).borderColor, getComputedStyle(x.querySelector('.adv-art')).transform].join());
    await canAct(p);
    const before = await look();
    await key.hover();
    await p.page.waitForTimeout(200);
    check('森 5面: キーに乗せても、枠と絵が変わらない', await look() === before, [before, await look()]);
    await p.close();
  }

  /* 登場: その面の いちばん新しい しばりを、毎回言う。「つぎの ステージ」で進むと、始める前の窓は通らない */
  for (const [land, stage, want] of [['pf', 3, 'えらんだ 素数も 見えないよ'], ['pf', 6, 'チャンスは 1回。まちがえたら、つぎの 問題へ すすむよ'], ['kj', 6, 'チャンスは 1回。1問でも まちがえたら、そこで おしまい'], ['mul', 7, 'チャンスは 1回。1問でも まちがえたら、そこで おしまい']]) {
    let run = newRun(land, stage);
    while (run.results.length < CORE.stageRule({ mode: MODE, land, stage }).total - 1) run = CORE.runAnswer(draw(run, 5 + run.results.length), { solvedBy: 'first' });
    const p = await place(draw(run, 3), { reduced: false }), name = `登場 ${land} ${stage}→${stage + 1}面`;
    await solve(p);
    await onward(p);
    await waitPhase(p, 'result');
    await p.page.getByRole('button', { name: 'つぎの ステージ', exact: true }).click({ force: true });
    for (let i = 0; i < 40 && !await p.page.locator('.adv-play-intro').count(); i++) { if (await p.page.locator('.adv-cel--big').count()) await p.page.keyboard.press('Enter'); await p.page.waitForTimeout(100); }
    const flat = t => t.replace(/\s/g, ''), bind = p.page.locator('.adv-play-intro-bind');
    check(`${name}: しばりを言う`, await bind.count() === 1 && flat(await bind.evaluate(x => { const c = x.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent; })).includes(flat(want)), await p.page.locator('.adv-play-intro').allTextContents());
    if (await bind.count()) {
      await p.page.waitForTimeout(1900);
      const box = await bind.boundingBox();
      check(`${name}: 画面の中に入る`, box.x >= 0 && box.x + box.width <= PHONE.width && box.y + box.height <= PHONE.height, box);
      if (shotDir) await shot(p, path.join(shotDir, `entrance-${land}-${stage + 1}.png`));
      check(`${name}: 読み上げでも言う`, flat(await heard(p)).includes(flat(want)), await heard(p));
    }
    noError(p, name);
    await p.close();
  }

  /* 登場: しばりの1行は、狭い画面・大きい文字でも画面の中に全部入る。動きを控える時は、登場は出ず読み上げで言う */
  for (const [land, stage, fontScale, reduced] of [['pf', 4, 1, false], ['pf', 4, 2, false], ['mul', 8, 2, false], ['kj', 6, 2, false], ['pf', 4, 1, true]]) {
    const p = await open('', { width: 320, height: 640, fontScale, reduced, storage: saved({ lap: { [land]: stage - 1 } }) }), name = `登場 ${land} ${stage}面 幅320 文字${fontScale}倍`, box = p.page.locator('.adv-play-intro');
    await p.page.evaluate(params => window.ADV_APP.go('play', params), { mode: MODE, land, stage });
    await p.page.waitForTimeout(1900);
    if (reduced) {
      check('動きを控える時の登場: 絵は出ず、読み上げで言う', await box.count() === 0 && /えらんだ\s*素数も/.test(await heard(p)), await heard(p));
    } else {
      const rows = await box.locator(':scope > *').evaluateAll(list => list.map(x => { const r = x.getBoundingClientRect(); return [x.className || x.tagName, r.left, r.top, r.right, r.bottom].map(v => (typeof v === 'number' ? Math.round(v) : v)); }));
      check(`${name}: 文が切れない`, rows.filter(r => r[0] === 'P' || r[0] === 'adv-play-intro-bind').length === 2 && rows.filter(r => r[0] === 'P' || r[0] === 'adv-play-intro-bind').every(([, l, t, r, b]) => l >= 0 && r <= 320 && t >= 0 && b <= 640), rows);
      const band = await box.locator('.adv-play-intro-band').evaluate(x => { const list = [], walk = document.createTreeWalker(x, NodeFilter.SHOW_TEXT); while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); list.push(...r.getClientRects()); } return [Math.min(...list.map(b => b.left)), Math.max(...list.map(b => b.right))].map(Math.round); });
      const big = await box.locator('.adv-play-intro-band b .adv-rt').evaluate(x => [parseFloat(getComputedStyle(x).fontSize), parseFloat(getComputedStyle(x.closest('b')).fontSize)]);
      check(`${name}: 面の名前は、ほかの登場と同じ大きさ`, big[0] === big[1] && big[0] >= 40, big);
      check(`${name}: 帯の字も切れない`, band[0] >= 4 && band[1] <= 316, band);
      if (shotDir) await shot(p, path.join(shotDir, `entrance-320-${land}-${fontScale}.png`));
    }
    noError(p, name);
    await p.close();
  }

  /* 里: 正解しても、札は手に入らない。持っていない札のメダルを見せない（持っている時は見せる） */
  for (const have of [false, true]) {
    const run = draw(newRun('kj', 2), 9), { q } = run, name = `里の正解 札${have ? 'あり' : 'なし'}`;
    const card = { type: 'answer', mode: 'stage', land: 'kj', d: q.d, solvedBy: 'first', q: CORE.questionRef(q), primes: [], kira: false, card: q.t, marks: {} };
    const p = await place(run, { storage: saved({ lap: { kj: 1 }, more: have ? [card] : [] }) });
    await solve(p);
    await waitPhase(p, 'after');
    await p.page.waitForTimeout(500);
    check(`${name}: メダルの絵`, await p.page.locator('.adv-play-medal').count() === (have ? 1 : 0));
    check(`${name}: 札は増えない`, Object.keys(await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')).cards)).length === (have ? 1 : 0));
    if (shotDir) await shot(p, path.join(shotDir, `kj-right-${have ? 'have' : 'none'}.png`));
    await checkPage(p, name);
    noError(p, name);
    await p.close();
  }

  /* 里: メダルの代わりに出す ことわざは、いちばん長い物でも、狭い画面・大きい文字で切れない */
  for (const fontScale of [1, 2]) {
    const run = [1, 2, 3, 4, 5, 6].flatMap(stage => Array.from({ length: 600 }, (_, seed) => draw(newRun('kj', stage), seed + 1))).reduce((a, b) => (b.q.t.length > a.q.t.length ? b : a)), top = run.q.t;
    const p = await place(run, { width: 320, height: 640, fontScale });
    await solve(p);
    await waitPhase(p, 'after');
    await p.page.waitForTimeout(500);
    const box = await p.page.locator('.adv-play-trophy').evaluate(x => { const r = x.getBoundingClientRect(), b = x.firstElementChild.getBoundingClientRect(), s = x.closest('.adv-play-scene').getBoundingClientRect(); return { left: Math.min(r.left, b.left), right: Math.max(r.right, b.right), top: b.top - s.top, text: x.textContent }; });
    check(`いちばん長いことわざ 文字${fontScale}倍: 切れない`, box.left >= 0 && box.right <= 320 && box.top >= 0 && box.text === top, box);
    if (shotDir) await shot(p, path.join(shotDir, `kj-long-${fontScale}.png`));
    noError(p, '長いことわざ');
    await p.close();
  }

  /* 「やめる」の窓: 図鑑に入れない遊び方では「ずかんに のこるよ」と言わない */
  for (const [mode, says2] of [['stage', true], ['ura', true], ['oni', true], [MODE, false], ['kami', false]]) {
    const p = await open('#demo=home-rich'), words = await p.page.evaluate(m => window.ADV_APP.quitFor && window.ADV_APP.quitFor(m), mode);
    check(`やめるの窓 ${mode}`, words && words.body === `この回の けいけんちは 入らないよ。${says2 ? '見つけた 物は ずかんに のこるよ。' : ''}` && words.ok === 'やめる', words);
    await p.close();
  }
  {
    const p = await place(draw(newRun('pf', 2), 4));
    await press(p, 'やめる');
    const text = await p.page.locator('dialog').innerText();
    check('やめるの窓: 裏の戦いの画面でも', /けいけんちは 入らないよ/.test(text) && !/ずかん/.test(text), text);
    noError(p, 'やめるの窓');
    await p.close();
  }

  /* あそびかた: 裏で見た印と、ふつうで見た印は別 */
  {
    const { advcfg_howto, ...none } = saved({ boss: ['pf'] }), p = await open('', { ...PHONE, reduced: true, storage: none }), box = p.page.locator('dialog'), kept = () => p.page.evaluate(() => JSON.parse(localStorage.getItem('advcfg_howto')));
    const begin = async (mode, land) => { await p.page.evaluate(params => { window.ADV_APP.session.clear(); window.ADV_APP.go('play', params); }, { mode, land, stage: 1 }); await waitPhase(p, 'ask'); };
    await begin(MODE, 'pf');
    await box.waitFor({ timeout: 4000 });
    check('あそびかた: はじめての裏の森では、裏の説明', /わった あとの 数は 見えないよ/.test(await box.innerText()), await box.innerText());
    check('あそびかた: 裏の森では、続けて押す時の間の事も言う', (await box.innerText()).replace(/\s/g, '').includes('おなじ素数をつづけておすときは、すこしまをあけてね'), await box.innerText());
    check('あそびかた: 裏の森では、終わり方も言う', (await box.innerText()).replace(/\s/g, '').includes(END_LINE.replace(/\s/g, '')), await box.innerText());
    await press(p, 'わかった');
    await p.page.waitForFunction(() => localStorage.getItem('advcfg_howto') !== null, null, { timeout: 3000 });
    check('あそびかた: 裏は裏の印', JSON.stringify(await kept()) === '["lap2:pf"]', await kept());
    await begin('stage', 'pf');
    await box.waitFor({ timeout: 4000 }).catch(() => {});
    check('あそびかた: 裏で始めた後、ふつうの森でも自動で出る', await box.count() === 1 && /数を 小さくしよう/.test(await box.innerText()));
    if (await box.count()) await press(p, 'わかった');
    await p.page.waitForTimeout(200);
    check('あそびかた: 両方の印', JSON.stringify(await kept()) === '["lap2:pf","pf"]', await kept());
    for (const mode of [MODE, 'stage']) { await begin(mode, 'pf'); await p.page.waitForTimeout(500); check(`あそびかた: 2回目の ${mode} では出ない`, await box.count() === 0); }
    noError(p, 'あそびかたの印');
    await p.close();
  }

  /* 森: ボタンに選択を置いて Enter を押し続けても、1手しか入らない */
  {
    const { run } = clearForest(7), { q } = run, p = await place(run);
    await canAct(p);
    await p.page.locator(`.adv-play-key[aria-label="${q.factors[0]}で わる"]`).focus();
    for (let i = 0; i < 24; i++) { await p.page.keyboard.down('Enter'); await p.page.waitForTimeout(40); }
    await p.page.keyboard.up('Enter');
    const { run: now } = await session(p);
    check('森: Enter を押し続けても1手だけ', now.results.length === 0 && now.play.taken.length === 1 && now.play.mistakes === 0, now.play);
    noError(p, '押し続け');
    await p.close();
  }

  /* 森: まちがいの文 */
  {
    const { run, rems } = clearForest(2), { q } = run, p = await place(run);
    await cut(p, q.factors[0]);
    await slip(p);
    check('森のまちがい（キー）: 決まった文だけ', /その 数では われないよ/.test(await says(p)) && !/\d/.test(await says(p)) && !/\d/.test(await heard(p)) && !/ヒント/.test(await heard(p)), [await says(p), await heard(p)]);
    await p.page.locator('.adv-play-declare').click();
    check('森のまちがい（素数だ！）: 決まった文だけ', /まだ われるよ/.test(await says(p)) && !/\d/.test(await says(p)) && !/\d/.test(await heard(p)), [await says(p), await heard(p)]);
    await p.page.reload();
    await waitPhase(p, 'ask');
    check('森のまちがいの後に読み直しても、残りが無い', (await leaks(p, rems)).length === 0);
    await canAct(p);
    await slip(p);   // 3回目。ここで答えが決まる
    await waitPhase(p, 'after');
    check('答えが決まった後は、段が全部見える', await p.page.locator('.adv-play-solution li').count() === q.factors.length || (await p.page.locator('.adv-play-solution').innerText()).includes(String(rems[0])), await p.page.locator('.adv-play-solution').innerText());
    check('「リベンジに 入れておくね」を出さない', !/リベンジ/.test(await p.page.locator('.adv-play-panel').innerText()));
    noError(p, '森のまちがい');
    await p.close();
  }

  /* 森: 最後の素数をたたくと おてつき。言われたとおり「素数だ！」で正解できる。チャンスが1回の面では、理由を言って終わる */
  for (const [stage, width, fontScale] of [[2, 390, 1], [5, 320, 2], [7, 320, 1], [8, 390, 1]]) {
    const { run, rems } = clearForest(stage), { q } = run, p = await place(run, { width, height: 640, fontScale }), name = `森 ${stage}面 最後の素数をたたく`, tell = 'さいごの素数はおさずに「素数だ！」でこたえよう', flat = t => t.replace(/\s/g, ''), once = CORE.missLimit(run) === 1;
    for (const f of q.factors) await cut(p, f);
    await waitPhase(p, once ? 'after' : 'ask');
    check(`${name}: 理由を、吹き出しと読み上げで言う`, flat(await says(p)).includes(tell) && flat(await heard(p)).includes(tell), [await says(p), await heard(p)]);
    if (shotDir) await shot(p, path.join(shotDir, `last-${stage}-${width}-${fontScale}.png`));
    if (once) check(`${name}: その問題は落とす`, (await session(p)).run.results[0].solvedBy === 'shown', (await session(p)).run.results);
    else {
      check(`${name}: 割れていない・1回のまちがい`, (await session(p)).run.play.taken.length === q.factors.length - 1 && (await session(p)).run.play.mistakes === 1, (await session(p)).run.play);
      check(`${name}: 残りの数は出ない`, (await leaks(p, rems)).length === 0 && !/\d/.test(await says(p)), await says(p));
      await p.page.locator('.adv-play-declare').click();
      await waitPhase(p, 'after');
      check(`${name}: 宣言で正解（いっぱつではない）`, (await session(p)).run.results[0].solvedBy === 'retry', (await session(p)).run.results);
    }
    await checkPage(p, name);
    noError(p, name);
    await p.close();
  }

  /* ボスの いちばん長い数（かけら8個・5けた）と、始める前の窓・「あそびかた」が、狭い画面・大きい文字でも はみ出さず、重ならない */
  for (const width of [320, 375]) for (const fontScale of [1, 2]) {
    let run = null;
    for (let seed = 1; !run && seed < 6000; seed++) { const r = draw(newRun('pf', 8), seed); if (r.q.factors.length === 8 && r.q.n > 10000) run = r; }
    const { q } = run, name = `ボスの長い数 幅${width} 文字${fontScale}倍`, view = { width, height: 640, fontScale }, box = p => p.page.locator('dialog');
    const inside = (p, sel) => p.page.locator(sel).evaluateAll(list => { const at = list.map(x => x.getBoundingClientRect()).filter(r => r.width); return at.length > 0 && at.every((r, i) => r.left >= 0 && r.right <= innerWidth && at.every((o, k) => k <= i || r.right <= o.left + 1 || o.right <= r.left + 1 || r.bottom <= o.top + 1 || o.bottom <= r.top + 1)); });
    const p = await place(run, view);
    for (const f of q.factors.slice(0, -1)) await cut(p, f);
    check(`${name}: かけら7個が、画面の中で重ならない`, await p.page.locator('.adv-play-bag .adv-play-shard').count() === 7 && await inside(p, '.adv-play-bag .adv-play-shard, .adv-play-rem'));
    check(`${name}: キーが、画面の中で重ならない`, await inside(p, '.adv-play-key, .adv-play-declare'));
    await checkPage(p, `${name} 戦い`);
    if (shotDir) await shot(p, path.join(shotDir, `long-${width}-${fontScale}-ask.png`));
    await press(p, 'あそびかた');
    const fits = () => box(p).evaluate(d => { const r = d.getBoundingClientRect(); return [r.left >= 0 && r.right <= innerWidth, d.scrollWidth <= d.clientWidth]; });
    check(`${name}: あそびかたが横に はみ出さない`, (await fits()).every(Boolean), await fits());
    await checkPage(p, `${name} あそびかた`);
    if (shotDir) { await shot(p, path.join(shotDir, `long-${width}-${fontScale}-how.png`)); await box(p).evaluate(d => { d.scrollTop = d.scrollHeight; }); await shot(p, path.join(shotDir, `long-${width}-${fontScale}-how-end.png`)); }
    await press(p, 'わかった');
    await canAct(p);
    await p.page.locator('.adv-play-declare').click();
    await waitPhase(p, 'after');
    await p.page.waitForTimeout(500);
    check(`${name}: 正解の後の式が、画面の中で重ならない`, await inside(p, '.adv-play-trophy .adv-play-shard'));
    await checkPage(p, `${name} 正解`);
    if (shotDir) await shot(p, path.join(shotDir, `long-${width}-${fontScale}-right.png`));
    noError(p, name);
    await p.close();

    const m = await open('', { ...view, reduced: true, storage: { ...saved({ lap: { pf: 7 } }), advcfg_tier: MODE } });
    await toMap(m);
    await m.page.locator('.adv-square[data-stage="8"] button').click();
    await m.page.waitForTimeout(400);
    check(`${name}: 始める前の窓が横に はみ出さない`, await box(m).evaluate(d => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && d.scrollWidth <= d.clientWidth; }));
    await checkPage(m, `${name} 窓`);
    if (shotDir) await shot(m, path.join(shotDir, `long-${width}-${fontScale}-sheet.png`));
    await m.close();
  }

  /* 峠・分配・里: ヒントが出ない */
  for (const land of ['mul', 'dl', 'kj']) {
    const run = draw(newRun(land, 3), 7), { hint } = run.q, p = await place(run), name = `${land} 3面`;
    const none = async where => { const all = (await everything(p)).join('\n'), flat = t => t.replace(/\s/g, '');   // 里の文は、折れる所で分かれている
      check(`${name} ${where}: ヒントが無い`, Boolean(hint) && !flat(all).includes(flat(hint)) && !/ヒント。|^ヒント$/m.test(all), await says(p)); };
    await none('はじめ');
    await slip(p);
    await none('まちがえた後');
    check(`${name}: 1問までまちがえてよい面では、クリアできなくなったと言わない`, !/つぎの ちょうせんで/.test(await says(p)), await says(p));
    check(`${name}: もういちど と言う`, /おしい！/.test(await says(p)) && /おしい！ もういちど/.test(await heard(p)), [await says(p), await heard(p)]);
    await p.page.reload();
    await waitPhase(p, 'ask');
    await none('まちがえた後に読み直しても');
    check(`${name}: 読み直しても、チャンスは減ったまま`, (await session(p)).run.play.mistakes === 1);
    noError(p, name);
    await p.close();
  }

  /* 峠・分配・里の4〜6面: 1問まちがえるとクリアできない。最初の1回だけ それを言い、最後まで続けられる */
  for (const [land, stage] of [['mul', 4], ['dl', 5], ['kj', 6]]) {
    const p = await place(draw(newRun(land, stage), 7), { width: 320, height: 568 }), name = `${land} ${stage}面の はじめてのまちがい`, flat = t => t.replace(/\s/g, ''), line = 'この回のクリアはつぎのちょうせんで。さいごまでやってみよう';
    await slip(p);
    check(`${name}: 文と読み上げ`, flat(await says(p)).includes(line) && flat(await heard(p)).includes(line), [await says(p), await heard(p)]);
    check(`${name}: 続けられる`, await p.page.locator('.adv-view[data-phase="ask"]').count() === 1);
    if (shotDir) await shot(p, path.join(shotDir, `slip-${land}-${stage}.png`));
    await solve(p);
    await onward(p);
    await waitPhase(p, 'ask');
    await slip(p);
    check(`${name}: 2回目からは言わない`, !flat(await says(p)).includes('つぎのちょうせんで'), await says(p));
    noError(p, name);
    await p.close();
  }

  /* あそびかたの窓: 回数とヒントの文が、段の決まりに合う */
  for (const [land, stage] of [['pf', 1], ['pf', 5], ['pf', 7], ['mul', 2], ['mul', 7], ['kj', 2]]) {
    const run = draw(newRun(land, stage), 11), p = await place(run), limit = CORE.missLimit(run), { q } = run, name = `あそびかた ${land} ${stage}面`;
    await press(p, 'あそびかた');
    const text = await p.page.locator('dialog').innerText();
    check(`${name}: 回数`, text.includes(`チャンスは ${limit}回`), text);
    check(`${name}: ヒントの文`, !/ヒントが 出るよ/.test(text) && (q.once || /ヒントは 出ないよ/.test(text)), text);
    if (land === 'pf') check(`${name}: 「数を 小さくしよう」と言わない`, !/小さくしよう/.test(text) && /わった あとの/.test(text) && /えらんだ 素数も/.test(text) === Boolean(q.nolist), text);
    await press(p, 'わかった');
    noError(p, name);
    await p.close();
  }

  /* チャンスが1回の問題は、答えの手を受け取らない間が長い（窓を閉じてから、よけが外れるまでを測る） */
  for (const [stage, least, most] of [[6, 350, 560], [7, 560, 900]]) {
    const p = await place(draw(newRun('pf', stage), 11));
    await press(p, 'あそびかた');
    const ms = await p.page.evaluate(() => new Promise(done => {
      const from = performance.now(), view = document.querySelector('.adv-view'), look = seen => { if (view.dataset.hold) seen = true; else if (seen) { done(performance.now() - from); return; } requestAnimationFrame(() => look(seen)); };
      [...document.querySelectorAll('dialog button')].find(b => b.textContent.includes('わかった')).click();
      look(false);
    }));
    check(`${stage}面: 手を受け取らない長さ`, ms >= least && ms <= most, ms);
    await p.close();
  }

  /* 7面・8面: 二度押しで落ちない。1問落としても、窓の文のとおりにクリアできる */
  {
    let run = null;   // 同じ素数で2回割れる問題
    for (let seed = 1; !run && seed < 4000; seed++) { const r = draw(newRun('pf', 7), seed); if (!r.q.isPrimeCreature && r.q.factors.length > 2 && r.q.factors[0] === r.q.factors[1] && r.q.factors[2] !== r.q.factors[0]) run = r; }
    const p = await place(run), [f] = run.q.factors, key = p.page.locator(`.adv-play-key[aria-label="${f}で わる"]`);
    await key.click({ force: true });
    check('チャンス1回: 問題が出た直後の手は受け取らない', (await session(p)).run.play.taken.length === 0);
    await canAct(p);
    await key.dblclick({ delay: 5 });
    check('森: 素早い二度押しの2回目は、割れる時も数えない', (await session(p)).run.play.taken.join() === `${f}` && (await session(p)).run.play.mistakes === 0, (await session(p)).run.play);
    await p.page.waitForTimeout(320);
    await key.click();
    check('森: 間をあければ、同じ素数で もう1回割れる', (await session(p)).run.play.taken.join() === `${f},${f}`, (await session(p)).run.play);
    await key.click();
    check('チャンス1回: 続けて もう1回押しても落ちない', await p.page.locator('.adv-view[data-phase="ask"]').count() === 1 && (await session(p)).run.play.mistakes === 0, (await session(p)).run.play);
    noError(p, '二度押し');
    await p.close();
  }
  for (const [MODE, land, stage, level] of [...[['pf', 7], ['pf', 8]].flatMap(room => [1, 10].map(level => ['lap2', ...room, level])), [PLAIN, 'pf', 8, 10], [PLAIN, 'kj', 8, 1]]) {
    const name = `${MODE === PLAIN ? `${PLAIN_NAME} ` : ''}${land} ${stage}面 レベル${level} 1問落とす`, p = await place(draw(newRun(land, stage, level, MODE), 21), { storage: saved({ xp: level > 1 ? CORE.totalForLevel(level) : 0, lap: { [land]: stage - 1 }, mode: MODE }) });
    await slip(p);
    await waitPhase(p, 'after');
    check(`${name}: 1回で答えが決まる`, (await session(p)).run.results[0].solvedBy === 'shown');
    const { total } = CORE.stageRule({ mode: MODE, land, stage, level });
    for (let i = 1; i < total; i++) { await onward(p); await waitPhase(p, 'ask'); await solve(p); }
    await onward(p);
    await waitPhase(p, 'result');
    check(`${name}: クリア・★2`, /クリア！|に かった！/.test(await p.page.locator('h1').innerText()) && await p.page.locator('.adv-play-stars').getAttribute('aria-label') === 'ほし 2こ', await p.page.locator('h1').innerText());
    const s = await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
    check(`${name}: 記録に残り、リベンジには入らない`, STATE.tierStage(s, MODE, land, stage).clears === 1 && Object.keys(s.review).length === 0, [STATE.tierStage(s, MODE, land, stage), s.review]);
    noError(p, name);
    await p.close();
  }
  for (const [land, stage, mode = MODE] of [['pf', 7], ['mul', 7], ['mul', 8], ['dl', 7], ['dl', 8], ['kj', 7], ['kj', 8], ['pf', 7, PLAIN], ['pf', 8, PLAIN], ['mul', 8, PLAIN]]) {
    const name = `${mode === MODE ? '' : `${PLAIN_NAME} `}${land} ${stage}面の終わり`, p = await place(draw(newRun(land, stage, 9, mode), 31), { width: 320, height: 568 }), { total, needFirst, maxShown } = CORE.runSummary(newRun(land, stage, 9, mode));
    await press(p, 'あそびかた');
    const how = await p.page.locator('dialog').innerText();
    check(`${name}: あそびかたの文`, how.includes(`${total}問中 ${needFirst}問 いっぱつで`) && /1問でも まちがえたら、そこで おしまい/.test(how) === !maxShown && /つぎの 問題へ すすむよ/.test(how) === maxShown > 0, how);
    await press(p, 'わかった');
    await p.page.evaluate(() => document.activeElement.blur());   // 窓を閉じると「？」に戻るので、Enter で また開かないようにする
    for (let i = 0; i <= maxShown; i++) { if (i) { await onward(p); await waitPhase(p, 'ask'); } await slip(p); await waitPhase(p, 'after'); }
    check(`${name}: 落としてよい数をこえたら、そこで終わる`, await p.page.locator('.adv-play-acts .adv-btn--main').innerText() === 'けっかを 見る');
    check(`${name}: 終わる理由を言う`, (await says(p)).replace(/\s/g, '').includes('まちがえたので、この回はここまで') && (await heard(p)).includes('この回は ここまで'), await says(p));
    if (shotDir) await shot(p, path.join(shotDir, `stop-${land}-${stage}.png`));
    await onward(p);
    await waitPhase(p, 'result');
    const text = await p.page.locator('.adv-play-report').innerText();
    check(`${name}: 終わりの文が、窓の文と合う`, (stage === 8 ? /にげていった/ : maxShown ? new RegExp(`まちがえて いいのは ${maxShown}問まで`) : /1問も まちがえなければ クリア/).test(text) && !/0問|リベンジ/.test(text), text);
    await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
    await checkPage(p, name);
    if (shotDir) await shot(p, path.join(shotDir, `end-${land}-${stage}.png`));
    noError(p, name);
    await p.close();
  }

  /* 地図 → 1面 → 結果。レベルアップと「つぎの面」の知らせが、同じ回に両方出る */
  // 裏に1回届かなかった記録から始める。ハードのボスで開いた国は8面とも開いていて、「つぎの面」の知らせが無いため
  // 裏（ふつう）は、終えた回があるだけでは開かないので、ハードのボスまでクリアした記録から、4つの国で通す（全部開いていて、「つぎの面」の知らせは無い）
  for (const [MODE, NAME, land] of [...['pf', 'dl', 'kj'].map(land => ['lap2', '裏（ハード）', land]), ...CORE.LANDS.map(land => [PLAIN, PLAIN_NAME, land])]) {
    const plain = MODE === PLAIN, more = plain ? [...clears('stage', land, 2), ...clears('ura', land, 8)] : [missed(land)];
    const p = await open('', { ...PHONE, storage: { ...saved({ xp: CORE.totalForLevel(2) - 1, more }), advcfg_tier: MODE } }), name = `${plain ? `${NAME} ` : ''}${land} 1面を通す`;
    await toMap(p, land);
    await p.page.locator('.adv-square[data-stage="1"] button').click();
    await press(p, 'はじめる');
    await waitPhase(p, 'ask');
    const intro = p.page.locator('.adv-play-intro');
    await intro.waitFor();
    check(`${name}: 登場の文`, (await intro.innerText()).replace(/\s/g, '').includes(NAME), await intro.innerText());
    await intro.click({ force: true });
    check(`${name}: 題`, (await p.page.locator('h1').innerText()).replace(/\s/g, '').includes(`${NAME}ステージ1`), await p.page.locator('h1').innerText());
    const { total } = CORE.stageRule({ mode: MODE, land, stage: 1, level: 2 });
    for (let i = 0; i < total; i++) { if (i) { await onward(p); await waitPhase(p, 'ask'); } await solve(p); }
    await onward(p);
    await waitPhase(p, 'result');
    check(`${name}: 結果の題`, (await p.page.locator('h1').innerText()).includes(`${NAME} ステージ1 クリア！`), await p.page.locator('h1').innerText());
    await press(p, 'ちずへ');   // 札が出る前に押しても、札を見せてから移る
    const seen = await party(p);
    check(`${name}: レベルアップと、つぎの面の知らせ`, /レベル/.test(seen) && seen.includes(`${NAME} ステージ2`) === !plain, seen);
    check(`${name}: 札に おかしな字が無い`, !/undefined|null|NaN/.test(seen), seen);
    check(`${name}: 端末の控え`, await p.page.evaluate(key => Boolean(localStorage.getItem(key)), plain ? 'adv_tiers_v6' : 'adv_tiers_v4'));
    await p.page.locator(`.adv-view[data-tier="${MODE}"] .adv-square[data-stage="2"] button[data-state="open"]`).waitFor();
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    check(`${name}: ホームの国の行に★`, (await p.page.locator(`[data-land="${land}"] .adv-land-tiers [data-tier="${MODE}"]`).textContent()).includes(`${NAME}3`));
    await p.page.evaluate(() => window.ADV_APP.go('zukan'));
    await p.page.locator('#adv-tab-walk').click();
    const walk = await p.page.locator('#adv-zukan-panel').innerText();
    check(`${name}: 図鑑の あゆみ`, walk.replace(/\s/g, '').includes(`${NAME}1/32`) && walk.includes('3/96'), walk);
    await checkPage(p, `${name} あゆみ`);
    noError(p, name);
    await p.close();
  }

  /* ハードのボスをクリアした回: 裏が開いた知らせが1回だけ出て、★と経験値も出る。その後の地図で、8面とも開いている */
  //   lap 前から遊んでいた裏（ハード）の面（7面まで済んでいると、もう全部開いているので、裏（ふつう）の知らせになる） ／ xp レベルアップが同じ回に重なる時（小さい知らせは「まとめて」の札に入る）
  for (const [land, lap, xp] of [['pf', 0, 0], ['mul', 3, 0], ['dl', 7, 0], ['pf', 0, CORE.totalForLevel(2) - 1]]) {
    let run = CORE.startRun({ mode: 'ura', land, stage: 8, level: 1 });
    const { total } = CORE.runSummary(run), name = `ハードのボス ${land}${lap ? ` 裏${lap}面まで` : ''}${xp ? ' レベルアップと一緒' : ''}`;
    for (let i = 1; i < total; i++) run = CORE.runAnswer(draw(run, 60 + i), { solvedBy: 'first' });
    const p = await place(draw(run, 90), { storage: saved({ xp, more: [...clears('stage', land, 2), ...clears('ura', land, 7)], lap: { [land]: lap } }) });
    // 出た札と帯の、読み上げの名前を全部ためる
    await p.page.evaluate(() => { window.told = []; new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(x => { if (x.classList && x.classList.contains('adv-cel')) window.told.push(x.getAttribute('aria-label')); }))).observe(document.getElementById('adv-over'), { childList: true }); });
    await solve(p);
    await onward(p);
    await waitPhase(p, 'result');
    check(`${name}: ★が出る`, await p.page.locator('.adv-play-stars').getAttribute('aria-label') === 'ほし 3こ');
    check(`${name}: 経験値が出る`, /けいけんち/.test(await p.page.locator('.adv-play-report').innerText()), await p.page.locator('.adv-play-report').innerText());
    await party(p);
    const told = (await p.page.evaluate(() => window.told)).join('／');
    const [news, quiet] = lap < 7 ? [NAME, PLAIN_NAME] : [PLAIN_NAME, NAME];
    check(`${name}: 裏が開いた知らせが1回だけ・もう1つの裏と 面ごとの知らせは無い`, told.split(`${news}が ひらいたよ`).length === 2 && !told.includes(quiet) && !told.includes(`${news} ステージ`) && !/undefined|null|NaN/.test(told), told);
    if (xp) check(`${name}: レベルアップも消えていない`, /レベルアップ/.test(told), told);
    await toMap(p, land);
    const opened = await tierState(p.page);
    check(`${name}: 地図の鍵が消え、「うら」に「あたらしい」の印`, opened.other.locked === false && opened.other.fresh, opened);
    await p.page.locator('.adv-side', { hasText: 'うら' }).click();
    check(`${name}: ハードの地図の「うら」は 裏（ハード）・ふつうの地図の「うら」は 裏（ふつう）`, (await tierState(p.page)).now === (opened.now === 'stage' ? PLAIN : MODE), opened.now);
    await switchTier(p.page, PLAIN);
    const plain = await tierState(p.page);
    // 裏（鬼ハード）だけは、鬼ハードを1面もクリアしていないので、まだ鍵つき
    check(`${name}: 裏（ふつう）も8面とも開いている・開いたら印は消える`, plain.now === PLAIN && !plain.list.some(x => (x.locked && x.mode !== LAP_ONI) || x.fresh) && await p.page.locator('.adv-square button[data-state="locked"]').count() === 0, plain);
    await switchTier(p.page, MODE);
    check(`${name}: 8面とも開いている`, await p.page.locator('.adv-square button[data-state="locked"]').count() === 0 && await p.page.locator('.adv-square').count() === 8 && await p.page.locator(`.adv-view[data-tier="${MODE}"]`).count() === 1);
    noError(p, name);
    await p.close();
  }

  /* 裏のやりかけだけがある国: 地図では鍵つきのまま、続きからは入れる */
  for (const land of ['pf', 'dl']) {
    const p = await place(draw(newRun(land, 1), 21), { storage: saved() }), name = `${land} やりかけだけ`;
    check(`${name}: 記録の上では閉じている`, await p.page.evaluate(([m, l]) => window.ADV_STATE.tierOpen(window.ADV_APP.state(), m, l), [MODE, land]) === 0);
    await p.page.reload();
    await waitPhase(p, 'ask');
    check(`${name}: 読み直しても、続きが開く`, (await session(p)).run.mode === MODE);
    await solve(p);
    check(`${name}: 続きを答えられる`, (await session(p)).run.results.length === 1, (await session(p)).run.results);
    await toMap(p, land);
    check(`${name}: 地図では鍵つき`, (await tierState(p.page)).other.locked === true);
    noError(p, name);
    await p.close();
  }

  /* 遊び方の表の全部の鍵で、題・登場の文・結果の題・面が開いた知らせが、例外なく出る */
  {
    const p = await open('', { ...PHONE, storage: saved() });
    const keys = await p.page.evaluate(() => Object.keys(window.ADV_APP.tiers));
    await p.close();
    check('遊び方の並び', keys.join() === 'stage,ura,oni,kami,zkami,lap2,lapPlain,lapOni', keys);
    for (const mode of keys) for (const stage of [1, CORE.RULES.BOSS_STAGE]) for (const cleared of [true, false]) {
      const more = [...clears('stage', 'pf', 8), ...clears('ura', 'pf', 8), ...clears('oni', 'pf', 8), ...clears('kami', 'pf', 8), ...clears('zkami', 'pf', 8)], b = await open('', { ...PHONE, storage: { ...saved({ lap: { pf: 7 }, more }), advcfg_kami_new: 'seen' } }), name = `表 ${mode} ${stage}面 ${cleared ? 'クリア' : '届かない'}`;
      await b.page.evaluate(params => window.ADV_APP.go('play', params), { mode, land: 'pf', stage });
      await waitPhase(b, 'ask');
      const label = await b.page.evaluate(m => window.ADV_APP.tiers[m], mode);
      if (mode !== 'stage') check(`${name}: 題と登場`, (await b.page.locator('h1').innerText()).replace(/\s/g, '').startsWith(label) && await b.page.locator('.adv-play-intro').count() === 1);
      const { total } = CORE.runSummary((await session(b)).run);
      await b.page.evaluate(({ params, n, by }) => {
        const A = window.ADV_APP, C = window.ADV_CORE, box = A.session.get();
        let { run } = box;
        for (let i = 0; i < n && !C.runSummary(run).done; i++) run = C.runAnswer(C.runNextQuestion(run, Math.random, { recent: [] }), { solvedBy: by });
        A.go('home');
        A.session.set({ ...box, runId: 'y' + Math.random(), run, seq: run.results.length });
        A.go('play', { ...params, resume: true });
      }, { params: { mode, land: 'pf', stage }, n: total, by: cleared ? 'first' : 'shown' });
      await waitPhase(b, 'result');
      const h1 = await b.page.locator('h1').innerText();
      check(`${name}: 結果の題`, h1.length > 0 && !/undefined|null|NaN/.test(h1), h1);
      const shown = await b.page.evaluate(m => { if (m !== 'stage') window.ADV_APP.celebrate([{ type: 'unlock', what: `${m}Stage`, land: 'pf', stage: 2 }]); return true; }, mode);
      const seen = await party(b);
      check(`${name}: 知らせ`, shown && !/undefined|null|NaN/.test(seen + await b.page.locator('body').innerText()), seen);
      noError(b, name);
      await b.close();
    }
  }

  /* 問題がふえる面（里は12問中11問）: 狭い画面・大きい文字でも、いま何問目かの所と、結果の丸が切れない */
  for (const [land, stage] of [['mul', 1], ['kj', 1], ['pf', 1], ['kj', 4]]) for (const fontScale of [1, 2]) {
    let run = newRun(land, stage);
    const { total, needFirst } = CORE.stageRule({ mode: MODE, land, stage }), name = `丸の数 ${land} ${stage}面 幅320 文字${fontScale}倍`;
    while (run.results.length < total - 1) run = CORE.runAnswer(draw(run, 40 + run.results.length), { solvedBy: run.results.length < 3 ? 'retry' : 'first' });
    const p = await place(draw(run, 3), { width: 320, height: 640, fontScale });
    const inside = sel => p.page.locator(sel).evaluateAll(list => list.map(x => { const r = x.getBoundingClientRect(); return [r.left, r.right, r.width, r.height].map(v => Math.round(v)); }));
    const at = await inside('.adv-play-steps');
    check(`${name}: 何問目かが切れない`, at.length === 1 && at[0][0] >= 0 && at[0][1] <= 320 && (await p.page.locator('.adv-play-steps').innerText()).replace(/\s/g, '').includes(`${total}/${total}問`), at);
    if (shotDir) await shot(p, path.join(shotDir, `more-${land}${stage}-${fontScale}-play.png`));
    await solve(p);
    await onward(p);
    await waitPhase(p, 'result');
    await p.page.waitForTimeout(400);
    const pips = await inside('.adv-play-report .adv-play-need i');
    check(`${name}: 結果の丸が画面の中で、つぶれない`, pips.length === needFirst && pips.every(([l, r, w, h]) => l >= 0 && r <= 320 && Math.abs(w - h) <= 1), pips);
    const rowsOf = list => [...new Set(list)].map(top => list.filter(t => t === top).length);
    const tops = await p.page.locator('.adv-play-report .adv-play-need i').evaluateAll(list => list.map(x => Math.round(x.getBoundingClientRect().top)));
    check(`${name}: 2段になる時、段の丸の数が かたよらない`, needFirst > 10 || Math.max(...rowsOf(tops)) - Math.min(...rowsOf(tops)) <= 1, rowsOf(tops));
    if (shotDir) { await p.page.locator('.adv-play-report .adv-play-need').scrollIntoViewIfNeeded(); await shot(p, path.join(shotDir, `more-${land}${stage}-${fontScale}-result.png`)); }
    noError(p, name);
    await p.close();
  }

  /* 裏（ふつう）の始める前の窓と、クリアに届かない回。見てよい解き方が1問ある面 */
  for (const [land, stage, asked, last] of [['pf', 1, '10問中 7問', 'とき方を 見て いいのは 1問まで'], ['pf', 7, '10問中 7問', 'まちがえて いいのは 3問まで'], ['pf', 8, '10問中 8問', 'まもりは 3まい'], ['kj', 1, '12問中 10問', 'とき方を 見て いいのは 1問まで'], ['mul', 4, '6問中 5問', 'とき方を 見て いいのは 1問まで'], ['dl', 8, '10問中 9問', 'まもりは 2まい']]) {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved({ boss: [land], xp: CORE.totalForLevel(10) }), advcfg_tier: PLAIN } }), name = `${PLAIN_NAME} 窓 ${land} ${stage}面`;
    await toMap(p, land);
    await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
    const text = await p.page.locator('dialog').innerText();
    check(`${name}: 題・要る数・落としてよい数`, text.includes(PLAIN_NAME) && text.includes(`${asked} いっぱつ`) && text.includes(last) && text.includes(`${PLAIN_NAME}は ずかんに 入らないよ`), text);
    check(`${name}: 全問いっぱつ・1問でも終わり とは言わない`, !/ぜんぶ 1回で 正解すると|1問でも まちがえたら|とき方を 見たら、クリアには/.test(text), text);
    await checkPage(p, name);
    noError(p, name);
    await p.close();
  }
  for (const [land, stage, first, want] of [['pf', 2, 6, 'あと いっぱつ 1こで クリア！'], ['mul', 1, 4, 'あと いっぱつ 2こで クリア！']]) {
    let run = newRun(land, stage, 9, PLAIN);
    const { total } = CORE.runSummary(run), name = `${PLAIN_NAME} ${land} ${stage}面 届かない回`;
    while (run.results.length < total - 1) run = CORE.runAnswer(draw(run, 70 + run.results.length), { solvedBy: run.results.length < first - 1 ? 'first' : 'retry' });
    const p = await place(draw(run, 3));
    await solve(p);
    await onward(p);
    await waitPhase(p, 'result');
    check(`${name}: あと何こかを言う`, (await p.page.locator('.adv-play-report').innerText()).includes(want), await p.page.locator('.adv-play-report').innerText());
    await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
    await checkPage(p, name);
    noError(p, name);
    await p.close();
  }

  /* 裏（鬼ハード）: 始める前の窓・しばり・いのち・結果・鬼ハードをクリアすると面が増える所 */
  const lapOniAt = (oni, more = []) => saved({ boss: ['pf'], more: [...clears('oni', 'pf', oni), ...more] });
  const drawLapOni = stage => { for (let seed = 1; ; seed++) { const run = draw(newRun('pf', stage, 9, LAP_ONI), seed); if (run.q.factors.length >= 3) return run; } };
  for (const [stage, hidden, lifeLine] of [[1, 'わった あとの 数は 見えないよ', 'いのちは 3こ。おてつき 1回で 1こ われるよ'], [4, 'わった あとの 数も、えらんだ 素数も 見えないよ', 'いのちは 2こ。おてつき 1回で 1こ われるよ'], [8, 'わった あとの 数も、えらんだ 素数も 見えないよ', 'いのちは 1こ。おてつき 1回で おしまい']]) {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...lapOniAt(8), advcfg_tier: LAP_ONI } }), name = `${LAP_ONI_NAME} 窓 ${stage}面`, { total } = CORE.stageRule({ mode: LAP_ONI, land: 'pf', stage });
    await toMap(p);
    await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
    const text = await p.page.locator('dialog').innerText();
    check(`${name}: 題・問題の数・いのち・しばり・終わり方・図鑑の事`, [LAP_ONI_NAME, `${total}問 ぜんぶ ときぬくと クリア`, lifeLine, hidden, END_BRIEF, 'おなじ 素数は まを あけて おそう', `${LAP_ONI_NAME}は ずかんに 入らないよ`].every(x => text.includes(x)), text);
    check(`${name}: いっぱつの数・ヒント無しの事は言わない`, !/いっぱつで|ヒントは 出ない|とき方を 見/.test(text), text);
    await checkPage(p, name);
    noError(p, name);
    await p.close();
  }
  for (const stage of [1, 4]) {
    const run = drawLapOni(stage), { q } = run, name = `${LAP_ONI_NAME} ${stage}面 解く`, p = await place(run, { storage: lapOniAt(8) });
    for (const f of q.factors.slice(0, -1)) await cut(p, f);
    await cut(p, q.factors[q.factors.length - 1]);
    check(`${name}: 最後の素数を押すと いのちが減り、わけを言う`, (await says(p)).replace(/\s/g, '').includes(CORE.LAST_PRIME_HINT.replace(/\s/g, '')) && CORE.runSummary((await session(p)).run).livesLeft === CORE.stageRule({ mode: LAP_ONI, land: 'pf', stage }).lives - 1, await says(p));
    await p.page.locator('.adv-play-declare').click();
    await waitPhase(p, 'after');
    check(`${name}: 「素数だ！」で終わる。リベンジに入れるとは言わない`, (await session(p)).run.results[0].solvedBy === 'retry' && !/リベンジ/.test(await p.page.locator('.adv-play-panel').innerText()));
    noError(p, name);
    await p.close();
  }
  // いのち1つの面で、最後の素数を押す: わけが画面にも残り、とき方が出て、結果へ
  {
    const run = drawLapOni(7), { q } = run, name = `${LAP_ONI_NAME} 7面 最後の素数で いのちが尽きる`, p = await place(run, { storage: lapOniAt(8) });
    for (const f of q.factors) await cut(p, f);
    await waitPhase(p, 'after');
    const said = await says(p);
    check(`${name}: いのちが無くなった事と、わけ`, said.includes('いのちが なくなった！') && said.replace(/\s/g, '').includes(CORE.LAST_PRIME_HINT.replace(/\s/g, '')), said);
    check(`${name}: とき方が出る`, await p.page.locator('.adv-play-solution li').count() > 0);
    await onward(p);
    await waitPhase(p, 'result');
    const text = await p.page.locator('.adv-play-report').innerText();
    check(`${name}: 結果は あと何問か。鬼の言葉で`, text.includes('あと 5問だった！') && !/undefined|null|NaN|リベンジ/.test(text), text);
    noError(p, name);
    await p.close();
  }
  // わざと外して いのちが尽きる時は、いつもの一言
  {
    const p = await place(drawLapOni(7), { storage: lapOniAt(8) }), name = `${LAP_ONI_NAME} 7面 割れない素数で いのちが尽きる`;
    await slip(p);
    await waitPhase(p, 'after');
    check(`${name}: いつもの一言`, (await says(p)).includes('さいごの 数は こう わけるよ'), await says(p));
    noError(p, name);
    await p.close();
  }
  // 地図 → 1面 → 結果 → 鬼ハードを次の面までクリアすると、裏（鬼ハード）の面が増える（知らせは出ない）
  {
    const p = await open('', { ...PHONE, storage: { ...lapOniAt(1), advcfg_tier: LAP_ONI } }), name = `${LAP_ONI_NAME} 1面を通す`, squares = state => p.page.locator(`.adv-square-btn[data-state="${state}"]`).count();
    await toMap(p);
    check(`${name}: 開いているのは1面だけ`, await squares('open') === 1 && await squares('locked') === 7);
    await p.page.locator('.adv-square[data-stage="1"] button').click();
    await press(p, 'はじめる');
    await waitPhase(p, 'ask');
    const intro = p.page.locator('.adv-play-intro');
    await intro.waitFor();
    const words = (await intro.innerText()).replace(/\s/g, '');
    check(`${name}: 登場に、遊び方・鬼・いのち・しばり`, [LAP_ONI_NAME, '鬼', 'いのちは3こ。7問', 'わったあとの数は見えないよ'].every(x => words.includes(x)), words);
    await intro.click({ force: true });
    const { total } = CORE.stageRule({ mode: LAP_ONI, land: 'pf', stage: 1 });
    for (let i = 0; i < total; i++) { if (i) { await onward(p); await waitPhase(p, 'ask'); } await solve(p); }
    await onward(p);
    await waitPhase(p, 'result');
    const text = await p.page.locator('.adv-play-report').innerText();
    check(`${name}: 結果の題と、鬼の言葉。次の面は閉じているので「つぎの ステージ」は無い`, (await p.page.locator('h1').innerText()).includes(`${LAP_ONI_NAME} ステージ1 クリア！`) && text.includes('おてつき 0！ 鬼も びっくり！') && !text.includes('つぎの ステージ'), text);
    await press(p, 'ちずへ');
    check(`${name}: 面が開いた知らせは出ない`, !(await party(p)).includes(LAP_ONI_NAME));
    await p.page.locator(`.adv-view[data-tier="${LAP_ONI}"] .adv-square[data-stage="1"] button[data-state="done"]`).waitFor();
    await p.page.evaluate(ev => window.ADV_APP.commit(ev), { eid: 'oni2', ...clears('oni', 'pf', 2)[1] });
    await toMap(p);
    check(`${name}: 鬼ハードの2面をクリアすると、2面が開く`, await squares('done') === 1 && await squares('open') === 1 && await p.page.locator('.adv-square[data-stage="2"] [data-next], .adv-square[data-stage="2"][data-next], .adv-square[data-stage="2"] button[data-next]').count() > 0);
    noError(p, name);
    await p.close();
  }
  // 「うら」の「あたらしい」: はじめて1面以上になった時だけ。1度開いたら、面が増えても出ない
  {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...lapOniAt(1), advcfg_lapplain_new: 'seen' } }), name = `${LAP_ONI_NAME} あたらしい`;
    await toMap(p);
    check(`${name}: 「うら」に印`, freshTiers(await tierState(p.page)).join() === 'other', await tierState(p.page));
    await switchTier(p.page, LAP_ONI);
    await p.page.evaluate(ev => window.ADV_APP.commit(ev), { eid: 'oni2', ...clears('oni', 'pf', 2)[1] });
    await switchTier(p.page, 'stage');
    // 鬼ハードの2面で開く 神ハードの印は出る。裏の側には出ない
    const front = await tierState(p.page);
    check(`${name}: 1度開いたら、面が増えても「うら」に出ない`, !front.other.fresh && front.list.filter(x => x.fresh).map(x => x.mode).join() === 'kami', front);
    await switchTier(p.page, LAP_ONI);
    const back = await tierState(p.page);
    check(`${name}: 裏の窓の行にも出ない`, back.list.some(x => x.mode === LAP_ONI) && !back.list.some(x => x.fresh), back);
    noError(p, name);
    await p.close();
    const shut = await open('', { ...PHONE, reduced: true, storage: { ...lapOniAt(0), advcfg_lapplain_new: 'seen' } });
    await toMap(shut);
    check(`${name}: 鬼ハードを1面もクリアしていない間は出ない`, freshTiers(await tierState(shut.page)).length === 0, await tierState(shut.page));
    await shut.close();
  }

  /* ことわざの里の 鬼ハードと、その裏: 地図・えらぶ窓・始める前の窓・4択と6択・おてつき・いのちが尽きた画面・結果。タブレットの縦と、スマホ */
  const TABLET = { width: 820, height: 1180 }, WIDE = { width: 1180, height: 820 }, SATO = [['oni', '鬼ハード', 4], [LAP_ONI, LAP_ONI_NAME, 6]];
  const satoAt = tier => ({ ...saved({ boss: ['kj'], more: [...clears('oni', 'kj', 8), ...clears(LAP_ONI, 'kj', 2)] }), advcfg_tier: tier });
  const satoRun = (mode, stage, seed = 1) => draw(newRun('kj', stage, 9, mode), seed);
  // いちばん場所を取る問題（問いと選ぶ物の字の数の合計が、いちばん多い物）
  const longest = (mode, form = null) => Array.from({ length: 1500 }, (_, i) => satoRun(mode, 1, i + 1)).filter(run => !form || run.q.form === form).reduce((a, b) => (`${b.q.prompt}${b.q.choices.join('')}`.length > `${a.q.prompt}${a.q.choices.join('')}`.length ? b : a));
  const keep = async (p, name) => { if (shotDir) await shot(p, path.join(shotDir, `sato-${name}.png`)); };
  // n 問目の前まで、おてつき無しで解いた回
  const satoLate = (mode, stage, n) => {
    const rng = CORE.makeRng(stage), ctx = { recent: [], kotowaza: KOTOWAZA };
    let run = CORE.runNextQuestion(newRun('kj', stage, 9, mode), rng, ctx);
    while (run.results.length < n - 1) run = CORE.runNextQuestion(CORE.runAnswer(run, { solvedBy: 'first' }), rng, ctx);
    return run;
  };
  for (const [mode, label, count] of SATO) for (const size of [TABLET, PHONE]) {
    const at = `里の${label} 幅${size.width}`, file = what => `${mode}-${what}-${size.width}`;
    {
      const p = await open('', { ...size, reduced: true, storage: satoAt(mode) });
      await toMap(p, 'kj');
      const about = await p.page.locator('.adv-map-about').innerText();
      check(`${at} 地図: その遊び方の里の地図で、上の1行が出る`, await p.page.locator(`.adv-view[data-land="kj"][data-tier="${mode}"]`).count() === 1 && about.includes(mode === 'oni' ? 'いのちが なくなる前に ときぬこう' : '6つの 中から えらぶよ'), about);
      await checkPage(p, `${at} 地図`);
      await keep(p, file('map'));
      await openPicker(p.page);
      check(`${at} えらぶ窓: いまの遊び方に「いま」`, await p.page.locator(`.adv-way-row[data-tier="${mode}"][aria-current="true"]`).count() === 1);
      await checkPage(p, `${at} えらぶ窓`);
      await keep(p, file('pick'));
      await p.page.keyboard.press('Escape');
      for (const stage of [1, 3, 8]) {
        const { total, lives } = CORE.stageRule({ mode, land: 'kj', stage });
        await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
        const text = await p.page.locator('dialog').innerText(), forms = mode === 'oni' ? 'いみ → ことわざ・ことわざ → いみ・れい文の 穴うめ・にた いみ・はんたいの いみ' : 'いみ → ことわざ・れい文の 穴うめ・にた いみ・はんたいの いみ';
        check(`${at} 窓 ${stage}面: 問題の数・いのち・出る型・ヒントが無い事`, [`${total}問 ぜんぶ ときぬくと クリア`, lives === 1 ? 'いのちは 1こ。おてつき 1回で おしまい' : `いのちは ${lives}こ。おてつき 1回で 1こ われるよ`, `${forms}。ヒントは 出ないよ`].every(x => text.includes(x)), text);
        check(`${at} 窓 ${stage}面: 選ぶ数が6つの事は、裏だけが言う`, text.includes('6つの 中から えらぶよ') === (mode !== 'oni') && !/undefined|null|NaN/.test(text), text);
        await checkPage(p, `${at} 窓 ${stage}面`);
        await keep(p, file(`sheet${stage}`));
        await press(p, 'とじる');
      }
      noError(p, `${at} 地図と窓`);
      await p.close();
    }
    // おてつき: いのちが1つ割れ、ヒントは言わない。同じ問題を続けて解ける
    {
      const p = await place(satoRun(mode, 1), { ...size, storage: satoAt(mode) }), { hint } = (await session(p)).run.q;
      await slip(p);
      const said = await says(p);
      check(`${at} おてつき: いのちが1つ減り、ヒントは出ない`, said.includes('いのち あと 1こ！') && !said.includes(hint) && CORE.runSummary((await session(p)).run).livesLeft === 1, said);
      check(`${at} おてつき: 選んだ物だけが押せなくなる`, await p.page.locator('.adv-play-choice[aria-disabled="true"]').count() === 1 && await p.page.locator('.adv-play-choice').count() === count);
      await checkPage(p, `${at} おてつき`);
      await keep(p, file('slip'));
      await solve(p);
      check(`${at} おてつき: 続けて正解できる`, (await session(p)).run.results[0].solvedBy === 'retry');
      noError(p, `${at} おてつき`);
      await p.close();
    }
    // いのちが尽きる: 答えの札と一言 → 届かなかった結果。12問の面は、丸が6こずつの2段で、つぶれない
    {
      const p = await place(satoLate(mode, 8, 5), { ...size, storage: satoAt(mode) });
      await slip(p);
      await waitPhase(p, 'after');
      const said = await says(p);
      check(`${at} いのちが尽きる: 一言と、答えの札`, said.includes('いのちが なくなった！') && said.includes('こたえは これだよ') && await p.page.locator('.adv-play-card').count() === 1 && !/undefined|null/.test(said), said);
      await checkPage(p, `${at} いのちが尽きる`);
      await keep(p, file('out'));
      await onward(p);
      await waitPhase(p, 'result');
      const pips = await p.page.locator('.adv-play-report .adv-play-need').evaluate(box => { const edge = box.parentElement.getBoundingClientRect(), list = [...box.children].map(i => i.getBoundingClientRect()); return { rows: Object.values(Object.groupBy(list, r => Math.round(r.top))).map(row => row.length), round: list.every(r => Math.abs(r.width - r.height) < 1 && r.width >= 30), inside: list.every(r => r.left >= edge.left - 1 && r.right <= edge.right + 1) }; });
      check(`${at} 届かない結果: 丸は12こで、6こずつの2段。丸いままで、はみ出さない`, pips.rows.join() === '6,6' && pips.round && pips.inside, pips);
      check(`${at} 届かない結果: あと何問か`, (await p.page.locator('.adv-play-report').innerText()).includes('あと 8問だった！'));
      await checkPage(p, `${at} 届かない結果`, { noTap: size === PHONE });   // 主ボタンは下に重なって止まる作り
      await keep(p, file('lost'));
      noError(p, `${at} いのちが尽きる`);
      await p.close();
    }
    // 最後の1問を解いてクリア
    {
      const p = await place(satoLate(mode, 3, 7), { ...size, storage: satoAt(mode) });
      await solve(p);
      await onward(p);
      await waitPhase(p, 'result');
      check(`${at} クリアの結果: 題と鬼の言葉`, (await p.page.locator('h1').innerText()).includes(`${label} ステージ3 クリア！`) && (await p.page.locator('.adv-play-report').innerText()).includes('おてつき 0！ 鬼も びっくり！'));
      await party(p);
      await checkPage(p, `${at} クリアの結果`, { noTap: size === PHONE });
      await keep(p, file('won'));
      const s = await p.page.evaluate(() => window.ADV_APP.state());
      check(`${at} クリアの結果: 記録は里の その遊び方だけに入る。札は鬼だけ`, (mode === 'oni' ? s.tiers.oniRest : s.tiers[LAP_ONI]).kj.stages[3].stars === 3 && (Object.keys(s.cards).length > 0) === (mode === 'oni'), Object.keys(s.cards));
      noError(p, `${at} クリアの結果`);
      await p.close();
    }
  }
  // 4択と6択: タブレットは縦でも横でも、いちばん長い問題まで、選ぶ物が全部 画面に入る。スマホは崩れず押せる
  for (const [mode, label, count] of SATO) for (const [what, run] of [['ふつうの長さ', satoRun(mode, 1)], ['いちばん長い問題', longest(mode)], ['いちばん長い 穴うめ', longest(mode, 'blank')]]) for (const size of [TABLET, WIDE, PHONE]) for (const stage of [1, 8]) {
    const name = `里の${label} ${stage}面 ${what} ${size.width}×${size.height}`, p = await place({ ...run, stage }, { ...size, storage: satoAt(mode) });
    check(`${name}: 選ぶ物は${count}つ`, await p.page.locator('.adv-play-choice').count() === count);
    if (size !== PHONE) check(`${name}: 問いと選ぶ物が全部 画面に入る`, (await inView(p.page, ['.adv-play-word', '.adv-play-choice'])).length === 0, await inView(p.page, ['.adv-play-word', '.adv-play-choice']));
    await checkPage(p, name);
    if (stage === 8) await keep(p, `${mode}-ask-${{ ふつうの長さ: 'usual', いちばん長い問題: 'longest' }[what] || 'blank'}-${size.width}`);
    noError(p, name);
    await p.close();
  }

  /* 公開を戻した形: 裏（鬼ハード）の記録が残っていても、どの画面も落ちず、名前は食い違いの窓にだけ出る。戻すのは3か所（国の行・画面の表の行・開く条件の行）。国の行だけを戻した時も落ちない */
  {
    const swapIn = (file, from, to) => { const text = fs.readFileSync(path.join(HOME, file), 'utf8'), out = text.replace(from, to); check(`戻した形: ${file} を差し替えられた`, out !== text); return { [file]: out }; };
    const shutLands = () => swapIn('adventure-core.js', /(lapOni: modeRow\('oni', )openLands\(\{[^}]*\}\)/, '$1[]');
    const shutAll = () => ({ ...shutLands(), ...swapIn('adventure-app.js', /\n  TIER_TABLE\.lapOni = [^\n]+/, ''), ...swapIn('adventure-state.js', /,\n    lapOni: \{ after[^\n]+/, '') });
    const storage = { ...saved({ boss: ['pf'], more: clears('oni', 'pf', 3), lap: { pf: 2 }, mode: LAP_ONI }), advcfg_tier: LAP_ONI };
    for (const [how, swap] of [['3か所を戻した', shutAll()], ['国の行だけ戻した', shutLands()]]) {
      const name = `戻した形 ${how}`, p = await open('', {
        ...PHONE, reduced: true, storage, swap, init: `(${state => document.addEventListener('DOMContentLoaded', () => {
          Object.assign(window.ADV_APP.cloud, { configured: () => true, status: () => ({ kind: 'conflict', at: null, conflict: { cloud: state } }), syncNow: () => Promise.resolve() });
        }, { capture: true, once: true })})(${saved().adv_state_v1});`
      });
      const whole = async (at, css) => { const text = await p.page.locator(css).textContent({ timeout: 4000 }).catch(() => ''); check(`${name}: ${at}が出る・穴が無い`, text.length > 0 && !/undefined|null|NaN/.test(text), text.slice(0, 300)); return text; };
      check(`${name}: ホームの国の行に 裏（鬼ハード）は無い`, !(await whole('ホーム', '#adv-main')).includes(LAP_ONI_NAME));
      await p.page.evaluate(() => window.ADV_APP.go('parent'));
      const parent = await whole('おうちの方へ', '.adv-parent'), swapLines = await p.page.locator('.adv-sync .adv-swap-kami').allTextContents();
      check(`${name}: おうちの方へ の決まりは最後まであり、裏（鬼ハード）の説明は無い`, parent.includes('届かなくても、ふつうのステージの記録やすすめ方は変わりません。') && !parent.includes(`「${LAP_ONI_NAME}」は`) && await p.page.getByRole('heading', { name: `ハード・鬼ハード・${NAME}・${PLAIN_NAME}`, exact: true }).isVisible());
      check(`${name}: 食い違いの窓には、残った記録の行`, swapLines.includes(`${LAP_ONI_NAME} クリア 2`), swapLines);
      await p.page.evaluate(() => window.ADV_APP.go('zukan'));
      await p.page.locator('#adv-tab-walk').click();
      check(`${name}: あゆみに 裏（鬼ハード）は無い`, !(await whole('図鑑の あゆみ', '#adv-zukan-panel')).includes(LAP_ONI_NAME));
      await toMap(p);
      check(`${name}: 覚えていた 裏（鬼ハード）は ふつうの地図になる`, (await tierState(p.page)).now === 'stage' && (await whole('地図', '#adv-main')).length > 0);
      await switchTier(p.page, 'oni');
      await p.page.locator('.adv-side', { hasText: 'うら' }).click();
      const back = await tierState(p.page);
      check(`${name}: 鬼ハードの地図の「うら」は 裏（ハード）で、窓に 裏（鬼ハード）の行は無い`, back.now === MODE && back.list.map(x => x.mode).join() === `${PLAIN},${MODE}`, back);
      check(`${name}: 記録は残る`, await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')).tiers.lapOni.pf.stages[2].clears) === 1);
      noError(p, name);
      await p.close();
    }
  }

  /* 窓が2つある時: 鍵の行を見ている間に、別の窓で開いた。押すと落ちずに、開いた遊び方の地図へ移る（鍵の文の元 openNeed は、もう無い） */
  for (const [name, storage, start, event, locked, tapIt, want] of [
    ['窓の 裏（鬼ハード）の行', saved({ boss: ['pf'] }), MODE, clears('oni', 'pf', 1)[0], `.adv-way-row[data-tier="${LAP_ONI}"]`, p => p.page.locator(`.adv-way-row[data-tier="${LAP_ONI}"]`).click({ force: true }), LAP_ONI],
    ['窓の 鬼ハードの行', saved({ more: [...clears('stage', 'pf', 2), ...clears('ura', 'pf', 1)] }), 'stage', clears('ura', 'pf', 2)[1], '.adv-way-row[data-tier="oni"]', p => p.page.locator('.adv-way-row[data-tier="oni"]').click({ force: true }), 'oni'],
    ['窓を閉じた後の「うら」', saved({ more: [...clears('stage', 'pf', 8), ...clears('ura', 'pf', 7)] }), 'stage', clears('ura', 'pf', 8)[7], '.adv-side[aria-disabled="true"]', async p => { await press(p, 'とじる'); await p.page.locator('dialog[open]').waitFor({ state: 'detached' }); await p.page.locator('.adv-side', { hasText: 'うら' }).click({ force: true }); }, PLAIN]
  ]) {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...storage, ...(start === 'stage' ? {} : { advcfg_tier: start }) } }), at = `2つの窓 ${name}`;
    await toMap(p);
    await openPicker(p.page);
    check(`${at}: はじめは鍵つき`, await p.page.locator(locked).getAttribute('aria-disabled') === 'true');
    const other = await p.page.context().newPage();
    await other.goto(p.page.url());
    await other.waitForFunction(() => window.ADV_APP && document.querySelector('.adv-view'));
    await other.evaluate(ev => window.ADV_APP.commit(ev), { eid: 'other', ...event });
    await p.page.waitForFunction(([mode, land]) => window.ADV_STATE.tierOpen(window.ADV_APP.state(), mode, land) > 0, [want, 'pf']);
    await tapIt(p);
    check(`${at}: 押すと、窓が閉じて、開いた地図へ移る`, await p.page.locator('dialog[open]').count() === 0 && (await tierState(p.page)).now === want, await tierState(p.page));
    await other.close();
    noError(p, at);
    await p.close();
  }

  /* おうちの方へ: 遊べる裏の全部で、遊んだ裏だけが、記録の行・題・図鑑の あゆみに出る。決まりの段落は、いつも全部ある */
  const LAND_NAMES = { pf: '素因数の森', mul: 'かけ算の峠', dl: '分配の塔', kj: 'ことわざの里' }, oniWhere = OPEN_LANDS.lapOni.length === 4 ? '4つの国で遊べ' : `${OPEN_LANDS.lapOni.map(land => LAND_NAMES[land]).join('・')}だけで`;
  // 問題の数と いのちは、遊べる国の全部をまとめて言う（森・峠・塔は 5〜7問・3・2・1こ、里は 7〜12問・2・1こ）
  const lapOniRows = OPEN_LANDS.lapOni.flatMap(land => [1, 2, 3, 4, 5, 6, 7, 8].map(stage => CORE.stageRule({ mode: LAP_ONI, land, stage }))), lapOniTotals = lapOniRows.map(r => r.total);
  const lapOniSize = `問題の数（${Math.min(...lapOniTotals)}〜${Math.max(...lapOniTotals)}問）と「いのち」（${[...new Set(lapOniRows.map(r => r.lives))].join('・')}こ）は、鬼ハードと同じです。`;
  for (const [played, name, land, landName, all] of [[MODE, NAME, 'dl', '分配の塔', 32], [PLAIN, PLAIN_NAME, 'dl', '分配の塔', 32], [LAP_ONI, LAP_ONI_NAME, 'pf', '素因数の森', 8 * OPEN_LANDS.lapOni.length]]) {
    const p = await open('#parent', { ...PHONE, reduced: true, storage: saved({ lap: { [land]: 2 }, mode: played }) }), others = [NAME, PLAIN_NAME, LAP_ONI_NAME].filter(x => x !== name), at = `おうちの方へ ${name}だけ遊んだ`;
    await p.page.evaluate(() => window.ADV_APP.go('parent'));
    const rows = await p.page.locator('.adv-tbl--hard tbody tr').evaluateAll(list => list.map(tr => [...tr.children].map(c => c.textContent).join(' '))), text = (await p.page.locator('.adv-parent').textContent()).replace(/\s/g, '');
    check(`${at}: 記録の行`, rows.filter(x => x.includes('裏')).join() === `${name} ${landName} 2回 2/8 4/24`, rows);
    check(`${at}: 記録の題`, await p.page.getByRole('heading', { name: `ハード・鬼ハード・${name}の記録`, exact: true }).isVisible());
    check(`${at}: 決まりの段落は、どの裏もある`, [NAME, PLAIN_NAME].every(x => text.includes(`「${x}」は、`)) && text.includes(`「${LAP_ONI_NAME}」は${oniWhere}、鬼ハードをもう1周する遊び方です。ハードのボスをクリアすると、鬼ハードでクリアしたステージまで開きます。`) && text.includes(lapOniSize) && lapOniSize.includes('（5〜12問）') && text.includes('（ステージ4からは、選んだ素数も見えません）。最後に残った素数は「素数だ！」で答えます。押すと、いのちが1つ減ります。') && !/undefined|NaN|null/.test(text));
    check(`${at}: 裏（ふつう）の開く条件・ふつうとの違い・まちがえてよい数・成績に入らない事`, ['その国のハードのボスをクリアすると、裏（ハード）と一緒に開きます', 'どのステージもふつうより大きい数が出ます', 'ふつうより2つ上のステージの大きさの問題が出ます（ステージ7とボスは、ふつうのいちばん難しい問題）', 'ステージ3までは、ふつうより問題が2問多く出ます', 'いっぱつで解けなくてもよいのは、素因数の森が3問（ボスは2問）、かけ算の峠・分配の塔・ことわざの里がステージ3まで2問、ステージ4から1問までです。そのうち、解き方を見てよいのは、ステージ6までは1問だけです', '苦手なところ・リベンジ・図鑑・札に入らないのは、裏（ハード）と同じです'].every(x => text.includes(x)), text.slice(text.indexOf(`「${PLAIN_NAME}」は`), text.indexOf(`「${PLAIN_NAME}」は`) + 600));
    await checkPage(p, at);
    await p.page.evaluate(() => window.ADV_APP.go('zukan'));
    await p.page.locator('#adv-tab-walk').click();
    const walk = (await p.page.locator('#adv-zukan-panel').innerText()).replace(/\s/g, '');
    check(`${at}: 図鑑の あゆみ`, walk.includes(`${name}2/${all}`) && !others.some(x => walk.includes(x)), walk);
    noError(p, at);
    await p.close();
  }

  /* おうちの方へ: 遊んだ国だけの行 */
  {
    const p = await open('#parent', { ...PHONE, reduced: true, storage: saved({ lap: { dl: 2 } }) });
    await p.page.evaluate(() => window.ADV_APP.go('parent'));
    const rows = await p.page.locator('.adv-tbl--hard tbody tr').evaluateAll(list => list.map(tr => [...tr.children].map(c => c.textContent).join(' '))), text = await p.page.locator('.adv-parent').textContent();
    check('おうちの方へ: 裏の行は、遊んだ国だけ', rows.filter(r => r.includes(NAME)).join() === `${NAME} 分配の塔 2回 2/8 4/24`, rows);
    check('おうちの方へ: 正解しても図鑑に入らない事', (await p.page.locator('.adv-parent').textContent()).includes('正解した問題も、図鑑・札には入りません。'));
    check('おうちの方へ: 記録の題に裏が入る', await p.page.getByRole('heading', { name: `ハード・鬼ハード・${NAME}の記録` }).isVisible());
    const rules = (await p.page.locator('.adv-parent').textContent()).replace(/\s/g, '');
    check('おうちの方へ: 面ごとに要る いっぱつを言う', rules.includes('かけ算の峠・分配の塔・ことわざの里では、ハードより2つ上のステージの大きさの問題が出ます（ステージ7とボスは、いちばん難しい問題）。ステージ3まではハードより問題が2問多く、まちがえてよいのは1問までです。ステージ4からは、全問いっぱつでクリアです。') && rules.includes('かけ算の峠・分配の塔・ことわざの里のステージ7とボスは、1問でもまちがえると、そこで終わります'), rules.slice(rules.indexOf(`「${NAME}」は`), rules.indexOf(`「${NAME}」は`) + 400));
    check('おうちの方へ: 裏の文は、森・ほかの国・チャンス1回・記録の4つの段落', await p.page.locator('.adv-parent p').evaluateAll((list, head) => { const at = list.findIndex(x => x.textContent.startsWith(head)); return [1, 2, 3].map(i => list[at + i].textContent.slice(0, 5)); }, `「${NAME}」は`).then(heads => heads.join('|') === 'かけ算の峠|ステージ7|まちがえた'));
    check('おうちの方へ: 裏が開く条件・開いたら全部選べる事・前から遊んでいた国の事を言い、「はじめから」とは言わない', rules.includes(`「${NAME}」は、4つの国をもう1周する遊び方で、その国のハードのボスをクリアすると開きます。開いたら、8つのステージを全部選べます。前から裏を遊んでいた国では、今まで開いていたステージは、そのまま遊べます。`) && !/はじめから選べ|裏モード/.test(rules), rules.slice(rules.indexOf(`「${NAME}」は`), rules.indexOf(`「${NAME}」は`) + 200));
    check('おうちの方へ: 遊び方の決まりの見出し', await p.page.getByRole('heading', { name: `ハード・鬼ハード・${NAME}・${PLAIN_NAME}・${LAP_ONI_NAME}`, exact: true }).isVisible());
    check('おうちの方へ: 鬼ハードの いのちを言う。神ハードは、遊べる国が鬼と同じ時だけ「も」と言う', rules.includes('（ステージの番号が進むほど少なく、3・2・1こ）') && rules.includes(OPEN_LANDS.kami.join() === OPEN_LANDS.oni.join() ? '「神ハード」も4つの国で遊べ、' : `「神ハード」は${OPEN_LANDS.kami.map(land => LAND_NAMES[land]).join('・')}だけで、`), rules.slice(rules.indexOf('「鬼ハード」は'), rules.indexOf('「鬼ハード」は') + 200));
    check('おうちの方へ: 裏（鬼ハード）の里の違いを言う', rules.includes('ことわざの里では、問題の数は7〜12問、「いのち」は2・1こです。選ぶ答えが、4つから6つに増えます。鬼ハードと同じく、まちがえてもヒントは出ません。ことわざを見て意味の文を選ぶ問題は、出ません。正解しても、図鑑・札には入りません。'), rules.slice(rules.indexOf(`「${LAP_ONI_NAME}」は`), rules.indexOf(`「${LAP_ONI_NAME}」は`) + 700));
    check('おうちの方へ: 森の終わり方を言う', rules.includes('最後に残った素数は、押しても割れません。「素数だ！」で答えます。'), rules.slice(rules.indexOf(`「${NAME}」は`), rules.indexOf(`「${NAME}」は`) + 200));
    check('おうちの方へ: 森の問題の大きさを、どの面がハードより大きいかで言う', rules.includes('ステージ1・2・7とボスは、ハードより大きい数も出ます。ほかのステージは、ハードと同じ大きさです。'), rules.slice(rules.indexOf(`「${NAME}」は`), rules.indexOf(`「${NAME}」は`) + 260));
    check('おうちの方へ: 裏の決まり', text.includes('ステージ4からは、選んだ素数も見えません') && text.includes('ステージ7とボスは、1問につき答えられるのは1回だけ') && !/undefined|NaN|null/.test(text));
    await checkPage(p, 'おうちの方へ');
    noError(p, 'おうちの方へ');
    await p.close();
  }

  /* クラウドの記録との食い違い: 裏の要点の行と、記録が無い方を残す時の注意（窓口の返事を差し替えて作る。通信しない） */
  {
    const other = JSON.parse(saved({ lap: { pf: 2, dl: 1 } }).adv_state_v1);
    const p = await open('', {
      ...PHONE, reduced: true, storage: saved(), init: `(${state => document.addEventListener('DOMContentLoaded', () => {
        Object.assign(window.ADV_APP.cloud, { configured: () => true, status: () => ({ kind: 'conflict', at: null, conflict: { cloud: state } }), syncNow: () => Promise.resolve() });
      }, { capture: true, once: true })})(${JSON.stringify(other)});`
    });
    await p.page.evaluate(() => window.ADV_APP.go('parent'));
    const lines = await p.page.locator('.adv-sync .adv-swap-kami').allTextContents();
    check('食い違い: 裏の行は4つの国の合計', lines.join() === `${NAME} まだ,${NAME} クリア 3`, lines);
    await press(p, 'この端末の記録で続ける');
    const text = await p.page.locator('dialog').innerText();
    check('食い違い: 裏の記録が無い方を残す時の注意', text.includes(`${NAME}の記録が無い方を残します。`) && !/神ハード|素数スピード/.test(text), text);
    noError(p, '食い違い');
    await p.close();
  }

  /* クラウドの記録との食い違い: 後から足した遊び方（state の TIER_EXTRAS）の全部が、要点の行に出る */
  {
    const other = JSON.parse(saved().adv_state_v1), none = { ...other, xp: 1 }, rows = STATE.TIER_EXTRAS.filter(row => row.shape === 'stages');
    const all = { ...other, tiers: Object.fromEntries(rows.map(row => [row.key, Object.fromEntries(row.lands.map(land => [land, { stages: { 1: { stars: 2, clears: 1, plays: 1 } } }]))])) };
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved(), adv_state_v1: JSON.stringify(none) }, init: `(${x => document.addEventListener('DOMContentLoaded', () => {
      Object.assign(window.ADV_APP.cloud, { configured: () => true, status: () => ({ kind: 'conflict', at: null, conflict: { cloud: x } }), syncNow: () => Promise.resolve() });
    }, { capture: true, once: true })})(${JSON.stringify(STATE.validateState(all).state)});` });
    await p.page.evaluate(() => window.ADV_APP.go('parent'));
    const lines = (await p.page.locator('.adv-sync .adv-swap-kami').allTextContents()).filter(t => !/ まだ$/.test(t));
    check('食い違い 全部の遊び方: 行の名前・クリアの数・並び', lines.join() === '神ハード クリア 4,絶対神ハード クリア 4,裏（ハード） クリア 4,鬼ハード（森のほか） クリア 3,裏（ふつう） クリア 4,裏（鬼ハード） クリア 4,裏（神ハード） クリア 4,裏（絶対神ハード） クリア 4,悪魔ハード クリア 4,宇宙ハード クリア 4,異次元ハード クリア 4,裏（悪魔ハード） クリア 4,裏（宇宙ハード） クリア 4,裏（異次元ハード） クリア 4', lines);
    noError(p, '食い違い 全部の遊び方');
    await p.close();
  }
  for (const row of STATE.TIER_EXTRAS) {
    const other = JSON.parse(saved().adv_state_v1), strength = { speedKami: 'kami', speedZettai: 'zettai' }[row.key];
    // ステージの記録は手で作る（まだ遊べない置き場の分は、出来事では作れない）
    const duel = { type: 'speedEnd', eid: 'y', mode: 'vs', rival: 0, strength, shards: 0, won: true, stars: 1, ms: 1000 };
    const s = strength ? STATE.applyEvent(other, duel, Date.now()).state : STATE.validateState({ ...other, tiers: { [row.key]: { [row.lands[0]]: { stages: { 1: { stars: 2, clears: 1, plays: 1 } } } } } }).state;
    const state = JSON.parse(JSON.stringify(s)), none = { ...other, xp: 1 };
    check(`食い違い ${row.key}: 記録が作れた`, Boolean(state.tiers && state.tiers[row.key]), Object.keys(state.tiers));
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved(), adv_state_v1: JSON.stringify(none) }, init: `(${x => document.addEventListener('DOMContentLoaded', () => {
      Object.assign(window.ADV_APP.cloud, { configured: () => true, status: () => ({ kind: 'conflict', at: null, conflict: { cloud: x } }), syncNow: () => Promise.resolve() });
    }, { capture: true, once: true })})(${JSON.stringify(state)});` });
    await p.page.evaluate(() => window.ADV_APP.go('parent'));
    const lines = await p.page.locator('.adv-sync .adv-swap-kami').allTextContents();
    check(`食い違い ${row.key}: 要点の行が、両方の記録に出る`, lines.length === 2 && /まだ/.test(lines[0]) && !/まだ/.test(lines[1]), lines);
    // 遊べる物の名前は画面の表から引く。まだ表に無い置き場だけ、ここに書く
    const name = await p.page.evaluate(key => window.ADV_APP.tiers[key], row.key) || { kamiRest: '神ハード', oniRest: '鬼ハード（森のほか）', lapOni: '裏（鬼ハード）', lapKami: '裏（神ハード）', lapZkami: '裏（絶対神ハード）', akuma: '悪魔ハード', uchu: '宇宙ハード', ijigen: '異次元ハード', lapAkuma: '裏（悪魔ハード）', lapUchu: '裏（宇宙ハード）', lapIjigen: '裏（異次元ハード）' }[row.key];
    if (!strength) check(`食い違い ${row.key}: 行の名前と、クリアの数`, lines.join() === `${name} まだ,${name} クリア 1`, lines);
    noError(p, `食い違い ${row.key}`);
    await p.close();
  }
});
