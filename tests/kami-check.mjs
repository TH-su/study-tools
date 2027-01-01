// 神ハード（素数の札を置いて数を「つくる」）の画面の機械の確かめ。
//   node tests/kami-check.mjs                 確かめだけ
//   node tests/kami-check.mjs --shots <場所>   見本の場面の絵も撮る（幅390と1024・昼と夜）
// 問題と判定の中身は kami.test.js。ここは、地図 → 始める前の窓 → つくる → 結果 の画面の流れを見る。
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { runChecks, freshTiers, switchTier, tierState } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), KAMI = require('../adventure-kami.js'), STATE = require('../adventure-state.js'), FAKE = require('./fake-lands.js');
const { COMMIT: LAST, skip: noLast } = require('./before-kami-lands.js');   // 峠・塔に神が無かった、前の版
const DAY = 86400000, NO_XP = { first: 0, retry: 0, bonus: 0, total: 0 };
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCENES = ['map-kami', 'intro-kami', 'battle-kami', 'battle-kami-miss', 'result-kami', 'result-kami-out', 'clear-kami-8'];
const PHONE = { width: 390, height: 844 };
const LANDS = ['pf', 'mul', 'dl'];

/* ---------- 記録の用意 ---------- */
const clears = (mode, top, land = 'pf') => Array.from({ length: top }, (_, i) => ({ type: 'runEnd', mode, land, stage: i + 1, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }));
// 国 land（省くと森）を ふつう3・ハード ura・鬼 oni・神 kami・絶対神 zkami まで クリアした記録
function saved({ ura = 3, oni = 2, kami = 0, zkami = 0, land = 'pf' } = {}) {
  const now = Date.now();
  let s = STATE.newState(now - DAY, 'check');
  [{ type: 'profile', name: 'ハル', onboarded: true }, ...clears('stage', 3, land), ...clears('ura', ura, land), ...clears('oni', oni, land), ...clears('kami', kami, land), ...clears('zkami', zkami, land)]
    .forEach((ev, i) => { s = STATE.applyEvent(s, { eid: 'pre:' + i, ...ev }, now - DAY).state; });
  return { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS) };
}

/* ---------- 画面の操作 ---------- */
const session = p => p.page.evaluate(() => window.ADV_APP.session.get());
const kept = async p => { const { run } = await session(p); return { ...run.play, key: KAMI.kamiKey(run.q), answered: run.results.length, left: CORE.runSummary(run).livesLeft }; };
const toMap = (p, land = 'pf') => p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
const waitPhase = (p, name) => p.page.waitForFunction(n => { const v = document.querySelector('.adv-view'); return v && v.dataset.phase === n; }, name, { timeout: 8000 });
const canSend = p => p.page.locator('.adv-view[data-hold]').waitFor({ state: 'detached' });
const press = (p, name) => p.page.getByRole('button', { name, exact: true }).click();
const put = (p, n) => p.page.locator(`.adv-play-key[aria-label="${n}を おく"]`).click();
const send = async p => { await canSend(p); await p.page.locator('.adv-play-send').click(); };
const line = p => p.page.locator('.adv-kami-cards').getAttribute('aria-label');
const cards = p => p.page.locator('.adv-kami-card').count();
const off = (p, css) => p.page.locator(css).getAttribute('aria-disabled').then(v => v === 'true');
const says = p => p.page.locator('.adv-play-words').innerText();
const sum = p => p.page.locator('.adv-kami-sum').innerText().then(t => t.replace(/\s/g, ''));
// 答えの札。答えが1つでない問題は、キーから探す
function answerOf(q) {
  if (q.answer) return q.answer;
  const find = (list, from) => {
    if (list.length === q.need) return KAMI.kamiCheck(q, list).ok ? list : null;
    for (let i = from; i < q.keys.length; i++) { const got = find(list.concat(q.keys[i]), i); if (got) return got; }
    return null;
  };
  return find([], 0);
}
async function clearCards(p) {
  if (await cards(p)) await press(p, 'ぜんぶ けす');
}
async function build(p, list) {
  await clearCards(p);
  for (const n of list) await put(p, n);
}
async function solve(p) {
  await build(p, answerOf((await session(p)).run.q));
  await send(p);
  await waitPhase(p, 'after');
}
// 正解でない札を置いて「できた！」。answered 回目ごとに ちがう札にする
async function slip(p, no) {
  const { q } = (await session(p)).run;
  const list = Array.from({ length: q.need || 1 }, () => q.keys[q.keys.length - 1 - no]);
  await build(p, KAMI.kamiCheck(q, list).ok ? list.map(() => q.keys[5 + no]) : list);
  await send(p);
}
async function onward(p) {
  await p.page.waitForTimeout(380);   // 出たばかりの「つぎへ」は、二度押しよけで効かない
  await p.page.locator('.adv-play-acts .adv-btn--main').click();
}
async function closeBook(p) {
  await p.page.locator('dialog .adv-book').waitFor({ timeout: 8000 });
  await press(p, 'わかった');
}
async function skipIntro(p) {
  if (await p.page.locator('.adv-play-intro').count()) await p.page.locator('.adv-play-intro').click({ force: true });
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

// 神の間の終わり方で、画面の外に出た玉・一言の札に かくれた玉や★
const ringTrouble = p => p.page.evaluate(() => {
  const box = e => e.getBoundingClientRect(), rib = box(document.querySelector('.adv-kami-ribbon'));
  const on = r => Math.min(r.right, rib.right) > Math.max(r.left, rib.left) && Math.min(r.bottom, rib.bottom) > Math.max(r.top, rib.top);
  const orbs = [...document.querySelectorAll('.adv-kami-orb')].map((e, i) => ({ name: `玉${i + 1}`, r: box(e) })), stars = [...document.querySelectorAll('.adv-play-stars > *')].map((e, i) => ({ name: `★${i + 1}`, r: box(e) }));
  return [...orbs.filter(({ r }) => r.left < 0 || r.right > innerWidth || r.top < 0), ...[...orbs, ...stars].filter(({ r }) => on(r))].map(x => x.name);
});

await runChecks(async ({ open, check, checkPage, shot, measure, inView }) => {
  const noError = (p, name) => check(`${name}: ページのエラー0・外への通信0`, p.log.errors.length === 0 && p.log.outside.length === 0, p.log);
  // やりかけを置いて開く。やりかけの形は、画面が書く物と同じ
  const place = async (stage, opts, make, land = 'pf') => {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ kami: Math.max(0, stage - 1), land }), ...opts });
    const run = make(CORE.runNextQuestion(CORE.startRun({ mode: 'kami', land, stage, level: 9 }), CORE.makeRng(5), { recent: [] }));
    await p.page.evaluate(({ stage: n, run: r, land: l }) => {
      const params = { mode: 'kami', land: l, stage: n };
      window.ADV_APP.session.set({ runId: 'x' + Math.random(), mode: 'kami', params, run: r, seq: 0, tally: { held: [], xp: 0, gain: 0, quest: 0, quests: [], ms: 0, ended: false } });
      window.ADV_APP.go('play', { ...params, resume: true });
    }, { stage, run, land });
    await waitPhase(p, 'ask');
    return p;
  };

  /* 見本の場面 */
  for (const scene of SCENES) for (const size of [PHONE, { width: 1024, height: 768 }, { width: 320, height: 568 }]) for (const theme of ['day', 'night']) {
    const name = `${scene} ${size.width} ${theme}`;
    const p = await open(`#demo=${scene}&still=1${theme === 'night' ? '&theme=night' : ''}`, { ...size, dark: theme === 'night', storage: { pf_x: '1' } });
    await checkPage(p, name);
    check(`${name}: 何も保存しない`, await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
    if (scene === 'battle-kami-miss') check(`${name}: いのちが1つ減って一言が出る`, /いのち あと 2こ/.test(await says(p)), await says(p));
    if (scene === 'result-kami-out') check(`${name}: 解き方が開いて見える`, await p.page.locator('.adv-play-look .adv-play-solution li').first().isVisible());
    if (scene === 'result-kami-out') {
      const { q } = (await p.page.evaluate(() => document.querySelector('.adv-play-look .adv-kami-ask') && { q: document.querySelector('.adv-play-look').innerText })) || { q: '' };
      check(`${name}: 問題の文と、神ハードの見出しが出る`, /さいごの 問題の つくり方/.test(q) && /約数/.test(q) && !/とき方を 見た/.test(q), q);
    }
    if (scene === 'clear-kami-8') {
      check(`${name}: 神の間だけの終わり方`, await p.page.locator('.adv-kami-finale .adv-kami-orb').count() === 10);
      const bad = await ringTrouble(p);
      check(`${name}: 10この玉が全部見え、札とも★とも重ならない`, bad.length === 0, bad);
    }
    if (shotDir && size.width !== 320) await shot(p, path.join(shotDir, `${scene}-${size.width}-${theme}.png`));
    await p.close();
  }

  // 文字200%。鬼ハードの地図も見る
  for (const scene of [...SCENES, 'map-oni']) for (const width of [320, 390]) {
    const p = await open(`#demo=${scene}&still=1`, { width, height: 640, fontScale: 2 });
    if (scene.startsWith('result-') || scene.startsWith('clear-')) await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
    await checkPage(p, `${scene} 幅${width} 文字200%`);
    if (scene === 'clear-kami-8') {
      await p.page.evaluate(() => scrollTo(0, 0));
      const bad = await ringTrouble(p);
      check(`${scene} 幅${width} 文字200%: 10この玉が全部見える`, bad.length === 0, bad);
    }
    await p.close();
  }

  /* (a) 地図: 閉じている時・開いた時・「あたらしい」 */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ oni: 1 }) });
    await toMap(p);
    const lock = `神ハードは 鬼ハードの ステージ${STATE.KAMI_OPEN_AT}を クリアすると ひらくよ`;
    check('閉じている: 鍵の文', await p.page.locator('.adv-tiers-lock').innerText() === lock, await p.page.locator('.adv-tiers').innerText());
    check('閉じている: 「あたらしい」は出ない', freshTiers(await tierState(p.page)).length === 0);
    const said = await switchTier(p.page, 'kami');
    check('閉じている: 押しても移らず、文が出る', await p.page.locator('.adv-view[data-tier="kami"]').count() === 0 && said === lock, said);
    noError(p, '閉じている');
    await p.close();
    const none = await open('', { ...PHONE, reduced: true, storage: saved({ ura: 1, oni: 0 }) });
    await toMap(none);
    const hidden = await tierState(none.page);
    check('鬼ハードも閉じている時も、神ハードは窓に鍵つきである・地図の1行は 前の鬼ハードの事', hidden.list.map(x => `${x.mode}${x.locked ? '鍵' : ''}`).join() === 'stage,ura,oni鍵,kami鍵,zkami鍵' && hidden.line === 'ハードの ステージ2を クリアすると 鬼ハードが ひらくよ', hidden);
    await none.close();
  }
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved() });
    const mark = () => p.page.evaluate(() => localStorage.getItem('advcfg_kami_new'));
    await toMap(p);
    check('開いた: 「あたらしい」の印', freshTiers(await tierState(p.page)).join() === 'mark,kami' && await mark() === null);
    check('開いた: 記録（state）には入れない', !/kami_new/.test(await p.page.evaluate(() => localStorage.getItem('adv_state_v1'))));
    await checkPage(p, '開いた地図');
    await switchTier(p.page, 'kami');
    check('開くと 神ハードの地図になる', await p.page.locator('.adv-view[data-tier="kami"]').count() === 1 && await p.page.locator('.adv-vista[data-sky="kami"]').count() === 1);
    check('開くと 印が消え、端末に置くのは決まった1語', freshTiers(await tierState(p.page)).length === 0 && await mark() === 'seen');
    await p.page.reload();
    await toMap(p);
    check('読み直しても 神ハードの地図のまま・印は出ない', await p.page.locator('.adv-view[data-tier="kami"]').count() === 1 && freshTiers(await tierState(p.page)).length === 0);
    await p.page.evaluate(() => window.ADV_APP.startOver());
    check('最初からにすると、印と覚えた遊び方が消える', await mark() === null && await p.page.evaluate(() => localStorage.getItem('advcfg_tier')) === null);
    noError(p, '開いた地図');
    await p.close();
    const odd = await open('', { ...PHONE, reduced: true, storage: { ...saved(), advcfg_kami_new: '{"こわれた"' } });
    await toMap(odd);
    check('知らない値は「まだ」と同じ', freshTiers(await tierState(odd.page)).join() === 'mark,kami');
    await odd.close();
    const played = await open('', { ...PHONE, reduced: true, storage: saved({ kami: 1 }) });
    await toMap(played);
    check('もう遊んだ子（ほかの端末から来た記録）には、印を出さない', freshTiers(await tierState(played.page)).length === 0);
    await played.close();
  }

  /* 問題の部品だけ読めない時は、神ハードだけが無い */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ kami: 1 }), block: ['adventure-kami.js'] });
    await toMap(p);
    const rest = await tierState(p.page);
    check('部品が無い: 窓に神・絶対神の行が無く、ほかの遊び方は残る', rest.list.map(x => x.mode).join() === 'stage,ura,oni' && rest.other.name === 'うら', rest);
    await p.page.evaluate(() => window.ADV_APP.go('play', { mode: 'stage', land: 'pf', stage: 1 }));
    await waitPhase(p, 'ask');
    check('部品が無い: ふつうの戦いは始まる', await p.page.locator('.adv-play-key').count() > 0);
    noError(p, '部品が無い');
    await p.close();
    for (const land of ['mul', 'dl']) {
      const q = await open('', { ...PHONE, reduced: true, storage: saved({ kami: 2, zkami: 1, land }), block: ['adventure-kami.js'] });
      await toMap(q, land);
      const list = (await tierState(q.page)).list.map(x => x.mode).join();
      check(`部品が無い ${land}: 窓に神・絶対神の行が無い`, list === 'stage,ura,oni', list);
      noError(q, `部品が無い ${land}`);
      await q.close();
    }
  }
  // 部品が無い回に、神のやりかけがある端末を開く。ことわざのデータも読めない時も同じ
  for (const more of [[], ['kotowaza-data.js']]) {
    const name = `部品が無い・やりかけあり${more.length ? '・ことわざも無い' : ''}`, all = p => p.page.evaluate(() => ({ ...localStorage }));
    const a = await place(3, {}, r => ({ ...r, play: { ...r.play, built: [2, 3] } }));
    if (await a.page.locator('dialog').count()) await closeBook(a);
    await put(a, 5);
    const was = await session(a), store = await all(a);
    await a.close();
    const b = await open('', { ...PHONE, reduced: true, storage: store, block: ['adventure-kami.js', ...more] });
    await b.page.locator('.adv-trouble').waitFor({ timeout: 8000 });
    const text = await b.page.locator('.adv-trouble').innerText();
    check(`${name}: 知らせが出る`, /神ハードは いまは あそべません/.test(text) && /ページを ひらき直すと/.test(text), text);
    await b.page.waitForTimeout(400);
    check(`${name}: やりかけは そのまま`, JSON.stringify(await session(b)) === JSON.stringify(was), await session(b));
    await checkPage(b, name);
    noError(b, name);
    const left = await all(b);
    await b.close();
    const c = await open('', { ...PHONE, reduced: true, storage: left });
    await waitPhase(c, 'ask');
    check(`${name}: 次に読めた回は、同じ問題・同じ札から`, (await kept(c)).built.join() === '2,3,5' && (await kept(c)).key === KAMI.kamiKey(was.run.q));
    await solve(c);
    check(`${name}: 続きが遊べる`, (await session(c)).run.results.length === was.run.results.length + 1);
    noError(c, `${name}の後`);
    await c.close();
  }
  // 部品が無い回は、鬼ステージ2の初クリアでも「神ハードが ひらいたよ」を出さない（地図にボタンが無いため）
  {
    const p = await open('', { ...PHONE, storage: saved({ oni: 1 }), block: ['adventure-kami.js'] });
    const kinds = await p.page.evaluate(clear => { const A = window.ADV_APP, r = A.commit({ ...clear, eid: 'now' }); A.celebrate(r); return r.map(x => x.what); }, clears('oni', 2)[1]);
    const seen = (await p.page.locator('body').innerText()) + await party(p);
    check('部品が無い: 神ハードの「ひらいたよ」は出さず、ほかの札は出る', kinds.includes('kami') && !/神ハード/.test(seen) && /鬼ハード ステージ3/.test(seen), [kinds, seen]);
    noError(p, '部品が無い時の札');
    await p.close();
  }
  for (const land of ['mul', 'dl']) {
    const p = await open('', { ...PHONE, storage: saved({ oni: 1, land }), block: ['adventure-kami.js'] });
    await p.page.evaluate(clear => { const A = window.ADV_APP; A.celebrate(A.commit({ ...clear, eid: 'now' })); }, clears('oni', 2, land)[1]);
    const seen = (await p.page.locator('body').innerText()) + await party(p);
    check(`部品が無い ${land}: 神ハードの「ひらいたよ」は出さない`, !/神ハード/.test(seen), seen);
    noError(p, `部品が無い時の札 ${land}`);
    await p.close();
  }

  /* (b)〜(e)(h)(k)(l) 地図から最後まで。動く時と、動きを減らす時 */
  for (const reduced of [false, true]) {
    const name = reduced ? '動きを減らす' : '動く';
    const p = await open('', { ...PHONE, reduced, storage: { ...saved(), advcfg_tier: 'kami' } });
    await toMap(p);
    await p.page.locator('.adv-square[data-stage="1"] button').click();
    const box = p.page.locator('dialog'), rule = KAMI.kamiStage(1), words = await box.innerText();
    check(`${name} 窓: 間の名前・一言・問題数・いのち`, [rule.name, rule.line, `${rule.questions}問`, `いのちは ${rule.lives}こ`].every(t => words.includes(t)), words);
    await press(p, 'ひでんの書を よむ');
    const book = KAMI.kamiBook('lcm');
    const same = t => t.replace(/\s/g, ' ');
    check(`${name} 書: 題と行`, same(await box.locator('h2').innerText()) === book.title && same((await box.locator('.adv-book-lines li').allTextContents()).join('|')) === book.lines.join('|'));
    check(`${name} 書: 「はじめる」は書の裏`, await box.getByRole('button', { name: 'はじめる' }).count() === 0);
    await checkPage(p, `${name} 書`);
    if (reduced) await p.page.keyboard.press('Escape'); else await press(p, 'もどる');
    check(`${name} 書を閉じると「はじめる」が残る`, await box.getByRole('button', { name: 'はじめる' }).isVisible() && /ひでんの書/.test(await p.page.evaluate(() => document.activeElement.textContent)));
    await press(p, 'はじめる');
    await waitPhase(p, 'ask');
    await skipIntro(p);

    /* はじめての間は、書が1回だけ自動で出る。出ている間はキーが効かない */
    await p.page.locator('dialog .adv-book').waitFor({ timeout: 8000 });
    check(`${name} 自動の書: 手の説明`, (await box.innerText()).replace(/\s/g, '').includes(KAMI.KAMI_HOW.replace(/\s/g, '')));
    for (const key of ['1', '2', 'Backspace']) await p.page.keyboard.press(key);
    check(`${name} 書の間: キーが効かない`, await cards(p) === 0 && (await kept(p)).built.length === 0);
    await closeBook(p);

    /* (c) 札を置く・もどす・けす */
    const fresh = await kept(p);
    check(`${name} 空: 「できた！」「もどす」「けす」は押せない見た目`, await off(p, '.adv-play-send') && await off(p, '.adv-kami-undo >> nth=0') && await off(p, '.adv-kami-undo >> nth=1'));
    await canSend(p);
    await p.page.locator('.adv-play-send').click({ force: true });
    check(`${name} 空の「できた！」: 何も起きない`, JSON.stringify(await kept(p)) === JSON.stringify(fresh));
    await put(p, 2); await put(p, 3); await put(p, 2);
    check(`${name} 札: 押した順に並び、今の値が出る`, await cards(p) === 3 && await sum(p) === '＝12' && (await line(p)).includes('2 × 3 × 2 ＝ 12'), await line(p));
    await press(p, 'ひとつ もどす');
    check(`${name} ひとつ もどす`, await sum(p) === '＝6' && (await kept(p)).built.join() === '2,3');
    await p.page.keyboard.press('3');
    check(`${name} キーボードの3で3つ目の素数`, (await kept(p)).built.join() === '2,3,5');
    await p.page.keyboard.press('Backspace');
    check(`${name} Backspace は ひとつ もどす`, (await kept(p)).built.join() === '2,3');
    await press(p, 'ぜんぶ けす');
    check(`${name} ぜんぶ けす`, await cards(p) === 0 && await sum(p) === '＝？' && await off(p, '.adv-play-send'));

    /* (d) まちがい */
    await slip(p, 0);
    const missed = await kept(p);
    check(`${name} まちがい: いのちが1つ減り、一言が出る`, missed.left === rule.lives - 1 && missed.mistakes === 1 && (await says(p)).includes(`いのち あと ${rule.lives - 1}こ`), await says(p));
    check(`${name} まちがい: 札は残り、同じ札のままでは押せない`, await cards(p) > 0 && await off(p, '.adv-play-send'));
    await p.page.locator('.adv-play-send').click({ force: true });
    await p.page.keyboard.press('Enter');
    check(`${name} まちがい: 二度押しで2つ減らない・わけが出る`, (await kept(p)).left === rule.lives - 1 && /ふだを かえて/.test(await says(p)), await says(p));
    await put(p, 2);
    check(`${name} 札を変えると押せる`, !(await off(p, '.adv-play-send')));

    /* 「？」を閉じると、同じ問題・同じ札 */
    const before = await kept(p);
    await press(p, 'あそびかた');
    await closeBook(p);
    check(`${name} 「？」を閉じると同じ問題・同じ札`, JSON.stringify(await kept(p)) === JSON.stringify(before) && await cards(p) === before.built.length);

    /* (e) 正解 → 最後まで → 結果 → 記録 */
    await solve(p);
    const { run } = await session(p), first = run.results[0];
    check(`${name} 正解: できた数の式`, (await p.page.locator('.adv-kami-foot').textContent()).replace(/\s/g, '').includes(KAMI.kamiAnswer(first.q, first.built).replace(/\s/g, '')));
    check(`${name} 正解: 答えの後はキーが効かない`, await p.page.locator('.adv-play-key').count() === 0);
    await onward(p);
    await waitPhase(p, 'ask');
    check(`${name} つぎの問題: 札は空から・いのちは続き`, await cards(p) === 0 && (await kept(p)).answered === 1 && (await kept(p)).left === rule.lives - 1);
    for (let i = 1; i < rule.questions; i++) {
      await solve(p);
      await onward(p);
      if (i + 1 < rule.questions) await waitPhase(p, 'ask');
    }
    await waitPhase(p, 'result');
    check(`${name} クリアの画面`, /神ハード ステージ1 クリア！/.test(await p.page.locator('h1').innerText()), await p.page.locator('h1').innerText());
    await checkPage(p, `${name} クリアの画面`);
    if (!reduced) await press(p, 'ちずへ');   // 動く時は、札が出る前に押しても、札を見せてから移る
    const seen = await party(p);
    if (reduced) await press(p, 'ちずへ');
    check(`${name} ごほうびの札に おかしな字が無い`, !/undefined|null|NaN/.test(seen), seen);
    const box2 = await p.page.evaluate(() => ({ state: JSON.parse(localStorage.getItem('adv_state_v1')), tiers: localStorage.getItem('adv_tiers_v2') }));
    const mine = STATE.tierStage(box2.state, 'kami', 'pf', 1);
    check(`${name} 記録: tiers.kami と端末の控え`, mine.clears === 1 && mine.stars > 0 && Boolean(box2.tiers) && /kami/.test(box2.tiers), [mine, box2.tiers && box2.tiers.slice(0, 80)]);
    await p.page.locator('.adv-view[data-tier="kami"] .adv-square').first().waitFor();
    check(`${name} 地図: ★とつぎのマス`, (await p.page.locator('.adv-square[data-stage="1"] button').getAttribute('aria-label')).includes(`クリア ほし${mine.stars}こ`) && await p.page.locator('.adv-square[data-stage="2"] button[data-state="open"]').count() === 1);
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    check(`${name} ホーム: 国の行に神ハードの★`, (await p.page.locator('.adv-land-tiers [data-tier="kami"]').textContent()).includes(`神ハード${mine.stars}`), await p.page.locator('.adv-land-tiers').first().textContent());
    noError(p, name);
    await p.close();
  }

  /* 種類が複数の間は、書を選べる */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved({ kami: 7 }), advcfg_tier: 'kami' } });
    await toMap(p);
    for (const stage of [7, 8]) {
      await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
      await press(p, 'ひでんの書を よむ');
      const list = await p.page.locator('.adv-book-list button').allTextContents();
      check(`書の一覧 ${stage}`, list.join() === KAMI.kamiStage(stage).kinds.map(k => KAMI.kamiBook(k).title).join(), list);
      await checkPage(p, `書の一覧 ${stage}`);
      await press(p, '平方の ひでん');
      const cube = Boolean(KAMI.KAMI_RULES[stage].forms.square.cube);
      check(`書の一覧 ${stage}: 立方数の行は、出る間だけ`, await p.page.locator('.adv-book-lines li').count() === KAMI.kamiBook('square', cube).lines.length);
      await press(p, 'もどる');
      check(`書の一覧 ${stage}: 1枚から戻ると一覧`, await p.page.locator('.adv-book-list').count() === 1);
      await press(p, 'もどる');
      check(`書の一覧 ${stage}: 閉じると「はじめる」`, await p.page.getByRole('button', { name: 'はじめる' }).isVisible());
      await press(p, 'とじる');
    }
    noError(p, '書の一覧');
    await p.close();
  }

  /* 森のほかの国: 仮の国の表（fake-lands.js）を差した部品で、窓・書・登場・問題が その国の物になる。期待する文は手で書く */
  {
    const now = Date.now() - DAY, near = 'つぎの 数の 平方数で もういちど ためす', cube = '3回 かけた数は';
    let s = STATE.applyEvent(STATE.newState(now, 'check'), { type: 'profile', eid: 'pre', name: 'ハル', onboarded: true }, now).state;
    for (const [mode, top] of [['stage', 3], ['ura', 3], ['oni', 2]]) for (let stage = 1; stage <= top; stage++) s = STATE.applyEvent(s, { type: 'runEnd', eid: `pre:${mode}${stage}`, mode, land: 'mul', stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
    const p = await open('', { ...PHONE, reduced: true, storage: { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS), advcfg_tier: 'kami' }, swap: { 'adventure-kami.js': FAKE.kamiSource(), 'adventure-core.js': FAKE.coreSource() } });
    const box = p.page.locator('dialog'), flat = t => t.replace(/\s/g, '');
    const sheet = async stage => { await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click(); return flat(await box.innerText()); };
    const toMul = async mode => { await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'mul' })); await switchTier(p.page, mode); };
    const clear = (mode, stage) => p.page.evaluate(ev => { window.ADV_APP.commit(ev); }, { type: 'runEnd', eid: `now:${mode}${stage}`, mode, land: 'mul', stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 });
    await toMul('kami');
    const first = await sheet(1);
    check('仮の峠 窓: その国の間の名前・一言・問題数・いのち', ['仮・峠の間', '仮の峠の一言', '2問', 'いのちは3こ'].every(t => first.includes(t)), first);
    await press(p, 'とじる');
    await clear('kami', 1);
    await toMul('kami');
    await sheet(2);
    await press(p, 'ひでんの書を よむ');
    const titles = await p.page.locator('.adv-book-list button').allTextContents();
    check('仮の峠 書の一覧: その国の種類', titles.map(flat).join() === '仮のひでん,平方のひでん,二乗の差のひでん', titles);
    const pages = {};
    for (const title of ['仮の ひでん', '平方の ひでん', '二乗の差の ひでん']) { await press(p, title); pages[title] = (await p.page.locator('.adv-book-lines li').allTextContents()).join('|').replace(/\s/g, ' '); await press(p, 'もどる'); }
    check('仮の峠 書: 足した種類の頁・立方数の行・つぎの平方数の行', pages['仮の ひでん'] === '仮の 1行目|仮の 2行目|仮の 3行目' && pages['平方の ひでん'].includes(cube) && pages['二乗の差の ひでん'].includes(near), pages);
    await press(p, 'もどる');
    await press(p, 'はじめる');
    await waitPhase(p, 'ask');
    await closeBook(p);
    const { run } = await session(p);
    check('仮の峠 問題: その国の問題で、その国の種類', run.q.land === 'mul' && ['kari', 'square', 'fermat'].includes(run.q.kind), run.q);
    await solve(p);
    check('仮の峠 正解: 1問 進む', (await session(p)).run.results.length === 1);
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    await clear('kami', 2);
    await toMul('zkami');
    const deep = await sheet(1);
    check('仮の峠 絶対神の窓: その国の間・二乗の差が まざる事も その国の種類から', ['仮・真・峠の間', '仮の真の一言', 'おしいかどうかはひみつ。ヒントも出ないよ'].every(t => deep.includes(t)), deep);
    noError(p, '仮の峠');
    await p.close();
  }

  /* かけ算の峠・分配の塔: 見本の場面・「あたらしい」・地図から最後まで・いのちが なくなる。期待する文は手で書く */
  const flat = t => t.replace(/\s/g, ''), noRuby = loc => loc.evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent.replace(/\s/g, ''); });
  const WORDS = {
    mul: { land: 'かけ算の峠', about: '素数をおいて、かけ算を組みなおそう', boss: 'きみはかけ算の神だ！', top: 'きみはかけ算の絶対神だ！', kami: ['かけ算合体の間', '2つの数のかけ算を、素数で組みなおす', '6問', 'いのちは3こ'], zkami: ['真・かけ算合体の間', '3つの数のかけ算を、素数で組みなおす', '7問', 'いのちは2こ'], book: ['組みかえのひでん'], books: '組みかえのひでん,つりあいのひでん,平方のひでん,二乗の差のひでん' },
    dl: { land: '分配の塔', about: '素数をおいて、くくった数をつくろう', boss: 'きみは分配の神だ！', top: 'きみは分配の絶対神だ！', kami: ['くくり出しの間', '2つの項から、いちばん大きい数をくくり出す', '6問', 'いのちは3こ'], zkami: ['真・くくり出しの間', '3つの項から、いちばん大きい数をくくり出す', '7問', 'いのちは2こ'], book: ['くくり出しのひでん'], books: 'くくり出しのひでん,まとめのひでん,合体のひでん' }
  };
  for (const [land, want] of Object.entries(WORDS)) {
    for (const scene of [...SCENES, 'map-zkami', 'intro-zkami', 'battle-zkami', 'battle-zkami-how', 'result-zkami', 'result-zkami-out', 'clear-zkami-8']) for (const [size, fontScale] of [[PHONE, 1], [{ width: 820, height: 1180 }, 1], [{ width: 320, height: 640 }, 2]]) {
      const name = `${scene}-${land} 幅${size.width}${fontScale > 1 ? ' 文字200%' : ''}`, p = await open(`#demo=${scene}-${land}&still=1`, { ...size, ...(fontScale > 1 ? { fontScale } : {}), storage: { pf_x: '1' } });
      if (fontScale > 1 && /^(result|clear)-/.test(scene)) await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
      await checkPage(p, name);
      check(`${name}: 何も保存しない`, await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
      if (/^clear-/.test(scene) && fontScale === 1) { const text = await noRuby(p.page.locator('#adv-main')); check(`${name}: その国の終わりの文`, text.includes(scene === 'clear-kami-8' ? want.boss : want.top) || text.includes('いのちをまもりきった！' + (scene === 'clear-kami-8' ? want.boss : want.top)), text.slice(0, 200)); }
      if (shotDir && fontScale === 1) await shot(p, path.join(shotDir, `${scene}-${land}-${size.width}.png`));
      await p.close();
    }
    /* 「あたらしい」: 森だけの頃の鍵（'seen'）だけを持つ端末・もう神の項目がある端末。どちらも「ふつう」を見ている */
    for (const [why, keys] of [['森だけの頃の鍵', { advcfg_kami_new: 'seen', advcfg_zkami_new: 'seen' }], ['もう神の項目がある', { advcfg_new_lands: '{"kami":["pf"],"zkami":["pf"]}' }]]) {
      const now = Date.now() - DAY;
      let s = JSON.parse(saved({ kami: 2 }).adv_state_v1);
      for (const ev of [...clears('stage', 3, land), ...clears('ura', 3, land), ...clears('oni', 2, land)]) s = STATE.applyEvent(s, { eid: `new:${ev.mode}${ev.stage}`, ...ev }, now).state;
      const p = await open('', { ...PHONE, reduced: true, storage: { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS), ...keys } });
      await toMap(p);
      const pf = freshTiers(await tierState(p.page)).filter(x => /kami/.test(x)).join();
      await toMap(p, land);
      const mine = freshTiers(await tierState(p.page)).join();
      check(`${land} あたらしい（${why}）: 森には出ず、この国の神に出る`, pf === '' && mine.split(',').includes('kami') && mine.split(',').includes('mark'), [pf, mine]);
      await switchTier(p.page, 'kami');
      check(`${land} あたらしい（${why}）: 開くと消える`, !freshTiers(await tierState(p.page)).includes('kami'));
      await p.page.reload();
      await toMap(p, land);
      check(`${land} あたらしい（${why}）: 読み直しても出ない`, !freshTiers(await tierState(p.page)).includes('kami'));
      noError(p, `${land} あたらしい`);
      await p.close();
    }
    /* 鬼の2面で、国の名前の付いた大きい知らせ */
    {
      const p = await open('', { ...PHONE, storage: saved({ oni: 1, land }) });
      await p.page.evaluate(clear => { const A = window.ADV_APP; A.celebrate(A.commit({ ...clear, eid: 'now' })); }, clears('oni', 2, land)[1]);
      const seen = flat(await party(p));
      check(`${land} 知らせ: 国の名前の付いた神ハード`, seen.includes('神ハード') && /undefined|null/.test(seen) === false && seen.replace(/とうげ|とう|ざん|ぶんぱい/g, '').includes(`${want.land}の神ハード`), seen);
      noError(p, `${land} 知らせ`);
      await p.close();
    }
    /* 地図 → あそびかたの窓 → 始める前の窓（書） → 札 → まちがい → 正解 → クリア → 地図 */
    for (const mode of ['kami', 'zkami']) {
      const name = `${land} ${mode}`, rule = KAMI.kamiStage(1, mode, land), p = await open('', { ...PHONE, reduced: false, storage: saved({ kami: mode === 'zkami' ? 2 : 0, land }) });
      await toMap(p, land);
      await switchTier(p.page, mode);
      check(`${name} 地図: 神の空・この国の一行`, await p.page.locator(`.adv-view[data-tier="${mode}"]`).count() === 1 && (mode === 'zkami' || (await noRuby(p.page.locator('.adv-view'))).includes(want.about)));
      await p.page.locator('.adv-square[data-stage="1"] button').click();
      const box = p.page.locator('dialog'), sheet = await noRuby(box);
      check(`${name} 窓: 間の名前・一言・問題数・いのち`, want[mode].every(t => sheet.includes(t)), sheet);
      await press(p, 'ひでんの書を よむ');
      check(`${name} 書: この国の頁`, want.book.includes(await noRuby(box.locator('h2'))) && await box.locator('.adv-book-lines li').count() === KAMI.kamiPages(1, mode, land)[0].lines.length, await noRuby(box));
      await checkPage(p, `${name} 書`);
      await press(p, 'もどる');
      await press(p, 'はじめる');
      await waitPhase(p, 'ask');
      await skipIntro(p);
      await closeBook(p);
      await put(p, 2);
      check(`${name}: 置いた札の数は、神では見え、絶対神では「できた！」まで見えない`, await sum(p) === (mode === 'zkami' ? '＝？' : '＝2'), await sum(p));
      await slip(p, 0);
      check(`${name} まちがい: いのちが1つ減る`, (await kept(p)).left === rule.lives - 1 && (await says(p)).includes(`いのち あと ${rule.lives - 1}こ`), await says(p));
      for (let i = 0; i < rule.questions; i++) {
        const { q } = (await session(p)).run;
        check(`${name} ${i + 1}問目: この国の問題`, q.land === land && rule.kinds.includes(q.kind), q);
        await solve(p);
        await onward(p);
        if (i + 1 < rule.questions) await waitPhase(p, 'ask');
      }
      await waitPhase(p, 'result');
      check(`${name} クリアの画面`, (await noRuby(p.page.locator('h1'))).includes('ステージ1クリア！'), await noRuby(p.page.locator('h1')));
      await press(p, 'ちずへ');   // 札が出る前に押しても、札を見せてから移る
      await party(p);
      await p.page.locator(`.adv-view[data-tier="${mode}"] .adv-square`).first().waitFor();
      const s = await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1'))), mine = STATE.tierStage(s, mode, land, 1), slot = mode === 'kami' ? s.tiers.kamiRest : s.tiers.zkami;
      check(`${name} 記録: この国の所に1回・森には入らない`, mine.clears === 1 && slot[land].stages[1].clears === 1 && STATE.tierStage(s, mode, 'pf', 1).plays === 0, mine);
      check(`${name} 地図: つぎのマスが開く`, await p.page.locator('.adv-square[data-stage="2"] button[data-state="open"]').count() === 1);
      noError(p, name);
      await p.close();
    }
    /* 森の神を遊んだ子でも、この国の神の初回では、この国の頁が自動で出る。2回目は出ない */
    {
      const now = Date.now() - DAY;
      let s = JSON.parse(saved({ kami: 8, zkami: 8 }).adv_state_v1);
      for (const ev of [...clears('stage', 3, land), ...clears('ura', 3, land), ...clears('oni', 2, land)]) s = STATE.applyEvent(s, { eid: `after:${ev.mode}${ev.stage}`, ...ev }, now).state;
      const p = await open('', { ...PHONE, reduced: true, storage: { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS) } });
      await p.page.evaluate(l => window.ADV_APP.go('play', { mode: 'kami', land: l, stage: 1 }), land);
      await p.page.locator('dialog .adv-book').waitFor({ timeout: 8000 });
      const title = await noRuby(p.page.locator('dialog h2'));
      check(`${land} 初回の書: 森の神を遊んだ後でも、この国の頁が出る`, title === want.book[0], title);
      await closeBook(p);
      noError(p, `${land} 初回の書`);
      await p.close();
    }
    /* いのちが なくなる（神の4面）・書の一覧（7面） */
    {
      const p = await place(4, {}, r => r, land);
      if (await p.page.locator('dialog').count()) await closeBook(p);
      const { q } = (await session(p)).run;
      for (let i = 0; await p.page.evaluate(() => document.querySelector('.adv-view').dataset.phase) === 'ask' && i < 4; i++) await slip(p, i);
      await waitPhase(p, 'after');
      check(`${land} いのち0: 解き方が開く`, (await p.page.locator('.adv-play-panel .adv-play-solution li').allTextContents()).join('|').replace(/\s/g, ' ') === KAMI.kamiSolution(q).join('|'));
      await onward(p);
      await waitPhase(p, 'result');
      await checkPage(p, `${land} いのち0の結果`);
      check(`${land} いのち0: クリアにならず、1回と数える`, await p.page.evaluate(() => localStorage.getItem('adv_state_v1')).then(t => { const x = STATE.tierStage(JSON.parse(t), 'kami', land, 4); return x.clears === 0 && x.plays === 1; }));
      noError(p, `${land} いのち0`);
      await p.close();
      const b = await open('', { ...PHONE, reduced: true, storage: { ...saved({ kami: 7, land }), advcfg_tier: 'kami' } });
      await toMap(b, land);
      await b.page.locator('.adv-square[data-stage="7"] button').click();
      await press(b, 'ひでんの書を よむ');
      const list = (await b.page.locator('.adv-book-list button').evaluateAll(l => l.map(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent.replace(/\s/g, ''); }))).join();
      check(`${land} 書の一覧`, list === want.books, list);
      await checkPage(b, `${land} 書の一覧`);
      noError(b, `${land} 書の一覧`);
      await b.close();
    }
    /* 登場: 峠・塔の神の8つの間の名前が（この繰り返しは峠・塔だけ。森は別で、ここでは見ていない）、幅390で1行のまま画面に入る（絶対神と、もっと狭い画面は zkami-check.mjs） */
    {
      const p = await open('', { ...PHONE, storage: { ...saved({ kami: 8, zkami: 8, land }), advcfg_tier: 'kami' } });
      for (const [mode, stages] of [['kami', [1, 2, 3, 4, 5, 6, 7, 8]], ['zkami', [4, 6, 8]]]) for (const stage of stages) {
        await p.page.evaluate(x => { window.ADV_APP.session.clear(); window.ADV_APP.go('home'); window.ADV_APP.go('play', x); }, { mode, land, stage });
        await p.page.locator('.adv-play-intro').waitFor({ timeout: 8000 });
        await p.page.waitForTimeout(1700);   // 帯が横から入り、1行が上がり終わるまで
        const text = await noRuby(p.page.locator('.adv-play-intro')), r = await p.page.locator('.adv-play-intro-band > *, .adv-play-intro > p').evaluateAll(l => l.map(e => {   // 包みの箱でなく、字そのものの位置
          const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), all = [], base = [];
          for (let n = walk.nextNode(); n; n = walk.nextNode()) { const g = document.createRange(); g.selectNodeContents(n); const list = [...g.getClientRects()]; all.push(...list); if (!n.parentElement.closest('rt')) base.push(...list); }
          return { left: Math.round(Math.min(...all.map(b => b.left))), right: Math.round(Math.max(...all.map(b => b.right))), spread: Math.round(Math.max(...base.map(b => b.top)) - Math.min(...base.map(b => b.top))) };
        }));
        check(`${land} 登場 ${mode} ${stage}面: この国の間の名前が、切れずに1行`, text.includes(flat(KAMI.kamiStage(stage, mode, land).name)) && r.every(x => x.left >= 0 && x.right <= 390) && r[1].spread < 12, [text, r]);
        if (shotDir && (stage === 4 || stage === 8)) await shot(p, path.join(shotDir, `entrance-${mode}-${stage}-${land}-390.png`));
      }
      noError(p, `${land} 登場`);
      await p.close();
    }
    /* 前の版（峠・塔に神が無い版）の画面が、この国の神のやりかけを開く: やりかけだけが消え、記録は そのまま。git の履歴が無い所では飛ばす */
    if (!noLast) {
      const a = await place(3, {}, r => ({ ...r, play: { ...r.play, built: [2, 3] } }), land), store = await a.page.evaluate(() => ({ ...localStorage }));
      await a.close();
      const swap = {};
      for (const file of ['core', 'kami', 'state', 'store', 'sync', 'app', 'play', 'extra'].map(x => `adventure-${x}.js`)) swap[file] = execFileSync('git', ['show', `${LAST}:${file}`], { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 24 });
      const p = await open('', { ...PHONE, reduced: true, storage: store, swap }), name = `${land} 前の版で開く`;
      await p.page.locator('.adv-view').waitFor({ timeout: 8000 });
      await p.page.waitForTimeout(400);
      const words = flat(await p.page.locator('#adv-main').innerText()), left = await p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
      check(`${name}: 落ちずに知らせが出る`, words.includes('このぼうけんは見つからなかったよ'), words.slice(0, 120));
      check(`${name}: やりかけだけが消え、記録は変わらない`, await session(p) === null && left === store.adv_state_v1);
      noError(p, name);
      await p.close();
    }
  }

  /* 種類と形ごとに、置いて解ける・解き方が出る */
  for (const land of LANDS) for (const stage of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const forms = new Map(), head = `${land === 'pf' ? '' : land + ' '}間${stage}`;
    for (let seed = 0; seed < 60; seed++) {
      let run = CORE.startRun({ mode: 'kami', land, stage, level: 9 });
      while (!CORE.runSummary(run).done) { run = CORE.runNextQuestion(run, CORE.makeRng(seed * 31 + run.results.length), { recent: [] }); if (!forms.has(run.q.kind + run.q.form)) forms.set(run.q.kind + run.q.form, run.q); run = CORE.runAnswer(run, { solvedBy: 'first' }); }
    }
    for (const [form, q] of forms) {
      const p = await place(stage, {}, r => ({ ...r, q, play: KAMI.kamiStart(q) }), land);
      if (stage === 1 || !(await p.page.locator('dialog').count())) await p.page.waitForTimeout(60);
      if (await p.page.locator('dialog').count()) await closeBook(p);
      const ask = (await p.page.locator('.adv-kami-ask').textContent()).replace(/\s/g, '');
      check(`${head} ${form}: 問いと助けの行`, [...q.prompt, q.help || ''].every(t => ask.includes(t.replace(/\s/g, ''))), ask);
      if (q.kind === 'fermat') {
        await press(p, 'あそびかた');
        const lines = (await p.page.locator('dialog .adv-book-lines li').allTextContents()).join('|').replace(/\s/g, '');
        check(`${head} ${form}: 「？」の書の「つぎの 平方数」の行は、近い平方数で当たらない事もある 峠の8面だけ`, lines.includes('(a＋b)×(a−b)') && lines.includes('もういちどためす') === (land === 'mul' && stage === 8), lines);
        await closeBook(p);
      }
      await solve(p);
      await press(p, 'かいせつ');
      const rows = await p.page.locator('.adv-play-solution li').allTextContents();
      check(`${head} ${form}: 解けて、解き方の行がそろう`, rows.join('|').replace(/\s/g, ' ') === KAMI.kamiSolution(q).join('|'), rows);
      noError(p, `${head} ${form}`);
      await p.close();
    }
  }

  /* 二乗の差: かけた数は、まちがえた直後の同じ札の間だけ見える（画面の文字・読み上げの札・読み上げ） */
  for (const stage of [6, 8]) {
    const p = await place(stage, {}, r => {
      if (r.q.kind === 'fermat') return r;
      for (let seed = 1; ; seed++) { const q = KAMI.kamiQuestion(stage, CORE.makeRng(seed)); if (q.kind === 'fermat') return { ...r, q, play: KAMI.kamiStart(q) }; }
    });
    if (await p.page.locator('dialog').count()) await closeBook(p);
    const { q } = (await session(p)).run, [x, y] = q.keys.filter(k => !q.answer.includes(k)), made = String(x * y), name = `二乗の差 間${stage}`;
    // 文書の中のどこかに、その数があるか（読み上げは 60ms 後に入る）
    const spoken = async () => { await p.page.waitForTimeout(120); return p.page.locator('#adv-say').textContent(); };
    const found = async n => { await spoken(); return p.page.evaluate(t => document.documentElement.outerHTML.includes(t), n); };
    await put(p, x);
    check(`${name}: 1枚の時も値は出ない`, await sum(p) === '＝？' && await line(p) === `つくる所。${x} ＝ ？` && await spoken() === `${x} ＝ ？`, [await sum(p), await line(p)]);
    await put(p, y);
    check(`${name}: 置いただけでは、画面・札の名前・読み上げに かけた数が出ない`, await sum(p) === '＝？' && await line(p) === `つくる所。${x} × ${y} ＝ ？` && await spoken() === `${x} × ${y} ＝ ？` && !await found(made), [await line(p), await spoken()]);
    if (stage === 8) { noError(p, name); await p.close(); continue; }   // 神の間は いのち1つなので、まちがえると終わる
    await send(p);
    check(`${name}: まちがえた直後は見える`, await sum(p) === `＝${made}` && await line(p) === `つくる所。${x} × ${y} ＝ ${made}`, [await sum(p), await line(p)]);
    await p.page.reload();
    await waitPhase(p, 'ask');
    check(`${name}: 読み直しても、まちがえた札の間は見える`, await sum(p) === `＝${made}`, await sum(p));
    await press(p, 'ひとつ もどす');
    check(`${name}: 札を替えると消える`, await sum(p) === '＝？' && await spoken() === `${x} ＝ ？` && !await found(made), await line(p));
    await build(p, q.answer);
    check(`${name}: 答えの札でも、「できた！」の前は「？」`, await sum(p) === '＝？' && await line(p) === `つくる所。${q.answer.join(' × ')} ＝ ？`, await line(p));
    await build(p, [y, x]);
    check(`${name}: まちがえた札に戻すと また見える（いのちは減らない）`, await sum(p) === `＝${made}` && await off(p, '.adv-play-send') && (await kept(p)).mistakes === 1, await sum(p));
    await solve(p);
    check(`${name}: 正解の後は、式に数が出る`, (await p.page.locator('.adv-kami-foot').textContent()).replace(/\s/g, '').includes(`${q.answer.join('×')}＝${q.n}`));
    noError(p, name);
    await p.close();
  }

  /* 札を置いても、まちがえても、キーの位置が動かない（札の2段目と一言の場所を先にとる大きさの画面） */
  for (const size of [PHONE, { width: 1024, height: 694 }, { width: 1180, height: 746 }]) for (const stage of [3, 6, 8]) {
    const name = `キーの位置 ${size.width}×${size.height} 間${stage}`, p = await place(stage, size, r => (stage < 8 ? r : (() => { for (let seed = 1; ; seed++) { const q = KAMI.kamiQuestion(8, CORE.makeRng(seed)); if (q.kind === 'divisors') return { ...r, q, play: KAMI.kamiStart(q) }; } })()));
    if (await p.page.locator('dialog').count()) await closeBook(p);
    const top = () => p.page.locator('.adv-play-key').first().evaluate(e => e.getBoundingClientRect().top), tops = [await top()], { q } = (await session(p)).run;
    for (let i = 0; i < (q.need || 9); i++) { await p.page.locator('.adv-play-key').nth(q.need ? i : 0).click(); tops.push(await top()); }
    if (stage < 8) { await send(p); tops.push(await top()); }
    check(`${name}: 2px も動かない`, Math.max(...tops) - Math.min(...tops) < 2, tops.map(Math.round));
    noError(p, name);
    await p.close();
  }

  /* 札の上限・決まった枚数 */
  {
    const p = await place(3, {}, r => ({ ...r, play: { ...r.play, built: Array(12).fill(2) } }));
    if (await p.page.locator('dialog').count()) await closeBook(p);
    const now = await kept(p);
    await p.page.locator('.adv-play-key').first().click({ force: true });
    check('札が いっぱい: 受けずに、一言が出る（おてつきにならない）', (await kept(p)).built.length === 12 && (await kept(p)).left === now.left && /ふだ|つめない/.test(await says(p)), await says(p));
    await send(p);
    check('札が いっぱいで まちがい: 次に押す物を言う', /ひとつ もどすで かえてね/.test(await says(p)), await says(p));
    await press(p, 'ひとつ もどす');
    check('札を もどすと、「できた！」までの手の説明に戻る', (await says(p)).replace(/\s/g, '') === KAMI.KAMI_HOW.replace(/\s/g, ''), await says(p));
    noError(p, '札が いっぱい');
    await p.close();
  }

  {
    const p = await place(5, {}, r => ({ ...r, play: { ...r.play, built: [r.q.keys[0]] } }));
    if (await p.page.locator('dialog').count()) await closeBook(p);
    await canSend(p);
    const { q } = (await session(p)).run, now = await kept(p);
    await p.page.keyboard.press('Enter');
    check('札が足りない: 何まい要るかを言い、おてつきにならない', (await says(p)).includes(`ふだを ${q.need}まい`) && (await kept(p)).left === now.left && await p.page.locator('.adv-kami-slot').count() === q.need - 1, await says(p));
    noError(p, '札が足りない');
    await p.close();
  }

  /* (f) 途中で読み直しても同じ所から */
  {
    const p = await place(3, {}, r => r);
    if (await p.page.locator('dialog').count()) await closeBook(p);
    await slip(p, 1);
    await put(p, 3);
    const before = await kept(p), shown = await line(p);
    await p.page.reload();
    await waitPhase(p, 'ask');
    await p.page.waitForTimeout(700);
    check('読み直し: 同じ問題・同じ札・同じ いのち', JSON.stringify(await kept(p)) === JSON.stringify(before) && await line(p) === shown, [before, await kept(p)]);
    check('読み直し: いのちの絵も同じ・書は出ない', (await p.page.locator('.adv-play-lives').getAttribute('aria-label')).includes(`${before.left}こ`) && await p.page.locator('dialog').count() === 0);
    noError(p, '読み直し');
    await p.close();
  }

  /* 問題が出た直後: キーは受け、「できた！」だけ受けない */
  {
    const p = await place(3, {}, r => ({ ...r, play: { ...r.play, built: [47] } }));
    await p.page.evaluate(() => {
      window.ADV_APP.go('home');
      window.ADV_APP.go('play', { ...window.ADV_APP.session.get().params, resume: true });
    });
    const r = await p.page.evaluate(() => {
      const key = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })), left = () => window.ADV_CORE.runSummary(window.ADV_APP.session.get().run).livesLeft;
      const at = left(), hold = document.querySelector('.adv-view').dataset.hold;
      key('Enter');
      const after = left();
      key('1');
      return { hold, at, after, built: window.ADV_APP.session.get().run.play.built.length };
    });
    check('出た直後: 「できた！」は受けず、キーは受ける', r.hold === 'send' && r.at === r.after && r.built === 2, r);
    noError(p, '出た直後');
    await p.close();
  }

  /* 正解の後すぐ「つぎへ」: 前の問題の玉が、次の問題の上に残らない */
  {
    const p = await place(3, { reduced: false }, r => r);
    await closeBook(p);
    await solve(p);
    const flying = () => p.page.locator('.adv-play-fly').count(), before = await flying();
    await p.page.waitForTimeout(360);
    const after = await p.page.evaluate(() => { document.querySelector('.adv-play-acts .adv-btn--main').click(); return { phase: document.querySelector('.adv-view').dataset.phase, left: document.querySelectorAll('.adv-play-fly').length }; });
    check('すぐ つぎへ: 飛んでいた玉を片づける', before > 0 && after.phase === 'ask' && after.left === 0, { before, after });
    noError(p, 'すぐ つぎへ');
    await p.close();
  }

  /* (g) いのちが なくなる */
  {
    const p = await place(3, {}, r => r);
    if (await p.page.locator('dialog').count()) await closeBook(p);
    const { q } = (await session(p)).run;
    for (let i = 0; await p.page.evaluate(() => document.querySelector('.adv-view').dataset.phase) === 'ask' && i < 4; i++) await slip(p, i);
    await waitPhase(p, 'after');
    const steps = KAMI.kamiSolution(q).join('|'), rows = css => p.page.locator(css).allTextContents().then(l => l.join('|').replace(/\s/g, ' '));
    check('いのち0: その場で解き方が開く', await rows('.adv-play-panel .adv-play-solution li') === steps);
    const asked = css => p.page.locator(css).textContent().then(t => t.replace(/\s/g, '')), prompt = [...q.prompt, q.help ? `ヒント${q.help}` : ''].join('').replace(/\s/g, '');
    check('いのち0: 解き方の上に、その問題の文', await asked('.adv-play-panel .adv-kami-ask') === prompt, await asked('.adv-play-panel .adv-kami-ask'));
    check('いのち0: リベンジの文は出さない', !/リベンジ/.test(await p.page.locator('.adv-play-panel').innerText()));
    await p.page.keyboard.press('1');
    check('いのち0: もう手を受けない', await p.page.evaluate(() => document.querySelector('.adv-view').dataset.phase) === 'after' && (await session(p)).run.results.length === 1);
    await checkPage(p, 'いのち0');
    await onward(p);
    await waitPhase(p, 'result');
    check('いのち0の結果: 解き方の行が見えている', await rows('.adv-play-look .adv-play-solution li') === steps && await p.page.locator('.adv-play-look .adv-play-solution li').first().isVisible());
    check('いのち0の結果: 問題の文', await asked('.adv-play-look .adv-kami-ask') === prompt);
    check('いのち0の結果: 答えの行', (await p.page.locator('.adv-play-look summary').textContent()).replace(/\s/g, '') === KAMI.kamiAnswer(q).replace(/\s/g, ''));
    const s = await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
    check('いのち0の結果: クリアにはならず、1回と数える', STATE.tierStage(s, 'kami', 'pf', 3).clears === 0 && STATE.tierStage(s, 'kami', 'pf', 3).plays === 1);
    await checkPage(p, 'いのち0の結果');
    noError(p, 'いのち0');
    await p.close();
  }

  /* (i) 鬼ステージ2を初めてクリアすると、神ハードの知らせ */
  {
    const p = await open('', { ...PHONE, storage: saved({ oni: 1 }) });
    await p.page.evaluate(clear => {
      const A = window.ADV_APP;
      A.celebrate(A.commit({ ...clear, eid: 'now' }));
    }, clears('oni', 2)[1]);
    const seen = await party(p);
    check('鬼2の初クリア: 神ハードの大きい知らせ', /神ハード/.test(seen) && !/undefined|null/.test(seen), seen);
    await p.page.evaluate(clear => { const A = window.ADV_APP; A.celebrate(A.commit({ ...clear, eid: 'next' })); }, clears('kami', 1)[0]);
    await p.page.waitForTimeout(500);
    check('神1の初クリア: つぎのマスの知らせ', /神ハード ステージ2が ひらいたよ/.test((await p.page.locator('body').innerText()) + await party(p)));
    noError(p, '知らせ');
    await p.close();
  }

  /* (j) いちばん長い問いと札12枚が、文字200%でも1画面に入る */
  const NEED = ['.adv-play-key', '.adv-kami-acts .adv-btn', '.adv-kami-card', '.adv-kami-sum', '.adv-kami-ask p'];
  for (const [size, fontScale] of [[PHONE, 2], [{ width: 390, height: 664 }, 2], [PHONE, 1], [{ width: 390, height: 664 }, 1], [{ width: 320, height: 568 }, 1], [{ width: 1024, height: 768 }, 1]]) for (const land of LANDS) for (const stage of land === 'pf' ? [4, 6, 7, 8] : [1, 2, 3, 4, 5, 6, 7, 8]) {
    const name = `幅${size.width}×${size.height} 文字${fontScale * 100}% ${land === 'pf' ? '' : land + ' '}間${stage}`;
    let worst = null;
    for (let i = 0; i < 300; i++) {
      const r = CORE.runNextQuestion(CORE.startRun({ mode: 'kami', land, stage, level: 9 }), CORE.makeRng(i), { recent: [] }), long = r.q.prompt.join('').length + (r.q.help || '').length;
      if (!worst || long > worst.long) worst = { r, long };
    }
    const { q } = worst.r;
    const p = await place(stage, { ...size, ...(fontScale > 1 ? { fontScale } : {}) }, () => ({ ...worst.r, play: { ...worst.r.play, built: q.need ? q.keys.slice(-q.need) : Array(12).fill(2) } }), land);
    if (await p.page.locator('dialog').count()) await closeBook(p);
    await p.page.waitForTimeout(80);
    const m = await measure(p.page), out = await inView(p.page, NEED);
    check(`${name}: 横のはみ出し0・44px・間8px`, m.over === 0 && !m.small.length && !m.close.length, m);
    check(`${name}: 問い・札・キー15個・3つのボタンが1画面に入る`, out.length === 0 && await p.page.locator('.adv-play-key').count() === 15, out.slice(0, 3));
    const card = await p.page.locator('.adv-kami-card').evaluateAll(l => Math.min(...l.map(e => e.getBoundingClientRect().width)));
    check(`${name}: 札は読める大きさ`, card >= 28, card);
    if (stage !== 8) {   // 神の間は いのち1つなので、まちがえると終わる
      await send(p);
      if (await p.page.evaluate(() => document.querySelector('.adv-view').dataset.phase) === 'ask') {
        const late = await inView(p.page, NEED.concat('.adv-play-words'));
        check(`${name}: まちがいの一言が出ても入る`, late.length === 0, late.slice(0, 3));
      }
    }
    noError(p, name);
    await p.close();
  }
});
