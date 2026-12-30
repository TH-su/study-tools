// 国の地図の遊び方の全部 × 場面の、画面の機械の確かめ。core の表（MODE_TABLE）から回すので、遊べる国や遊び方を足すと、見る物も自動で増える。
//   node tests/overlay-check.mjs
// 遊べる組: 登場・途中（1問目）・クリア・失敗が、エラーなしで出て、遊び方の名前・相手の名前・決まりの文が空でない事。
// 地図: 遊べる組の全部で、閉じた記録と開いた記録の両方で開き、鍵の印・鍵の文・押した時の文・開いている面の数。
// 立ち位置: 地図の「いまここ」と次に押すマス。1面ずつ開く遊び方は開いているいちばん先、全部の面が開いた裏（ハード）は未クリアのいちばん小さい面。
// 札と★: 全部の面が開いた裏（ハード）で、どの面に立っても、「いまここ」の札と相棒が、ほかの面の★にかからない事。
// 折り返し: 遊び方の名前と、全部いっぱつの時のほめ言葉が、語の途中で折れない事。
// 遊べない組: その遊び方の やりかけ（後の版が作った物など）が端末にあっても、落ちずに抜けられて、記録が変わらない事。
import { createRequire } from 'node:module';
import { runChecks } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js'), KOTOWAZA = require('../kotowaza-data.js');
const DAY = 86400000, NO_XP = { first: 0, retry: 0, bonus: 0, total: 0 }, PHONE = { width: 390, height: 844 }, BOSS = CORE.RULES.BOSS_STAGE, SAVE_ID = 'check';
const MODES = Object.entries(CORE.MODE_TABLE);
const PLAYABLE = MODES.flatMap(([mode, row]) => row.lands.map(land => ({ mode, land, row })));
const CLOSED = MODES.flatMap(([mode, row]) => CORE.LANDS.filter(land => !row.lands.includes(land)).map(land => ({ mode, land, row })));
const flat = text => text.replace(/\s/g, '');

/* ---------- 記録と やりかけの用意 ---------- */
// 遊べる組の全部で、ボスの前までクリアした架空の記録
function openAll() {
  const now = Date.now() - DAY;
  let s = STATE.applyEvent(STATE.newState(now, SAVE_ID), { type: 'profile', eid: 'pre', name: 'ハル', onboarded: true }, now).state;
  for (const { mode, land } of PLAYABLE) for (let stage = 1; stage < BOSS; stage++) {
    s = STATE.applyEvent(s, { type: 'runEnd', eid: `pre:${mode}:${land}:${stage}`, mode, land, stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
  }
  return s;
}
const RECORD = JSON.stringify(openAll());
// 「あそびかた」の窓が自動で出ないように、見た印を全部入れておく
const HOWTO = JSON.stringify(CORE.LANDS.flatMap(land => [land, ...MODES.filter(([, row]) => row.lap).map(([mode]) => `${mode}:${land}`)]));
const BASE = { adv_state_v1: RECORD, advcfg_howto: HOWTO };
const withRun = (params, run, ended) => ({
  ...BASE, advcfg_view: 'play',
  adv_session_v1: JSON.stringify({ saveId: SAVE_ID, data: { runId: 'kept', mode: params.mode, params, run, seq: run.results.length, tally: { held: [], xp: 0, gain: 0, quest: 0, quests: [], ms: 0, ended } } })
});
// 終わりまで進めた回。won なら全部いっぱつ、ちがえば全部 解き方を見る（いのちは使い切る）
function finished(params, won) {
  const rng = CORE.makeRng(20261230), ctx = { recent: [], kotowaza: KOTOWAZA };
  let run = CORE.startRun({ ...params, level: 9 });
  while (!CORE.runSummary(run).done) {
    run = CORE.runNextQuestion(run, rng, ctx);
    run = CORE.runAnswer({ ...run, play: { ...run.play, mistakes: won ? 0 : CORE.missLimit(run) } }, { solvedBy: won ? 'first' : 'shown' });
  }
  return run;
}

/* ---------- 地図の鍵 ---------- */
// 決まりから手で書いた物。製品の表から作ると、表のまちがいに気づけない
//   need 開くのに要る面 [前の遊び方, 何面まで] ／ line 地図の1行 ／ tap 鍵つきのボタンを押した時の文 ／ opens 開いた時に選べる面の数
const LOCKS = {
  ura: { need: ['stage', 2], line: 'ステージ2を クリアすると ハードが ひらくよ', tap: land => `ハードは ${CORE.LAND_NAMES[land]}の ステージ2を クリアすると ひらくよ`, opens: 1 },
  oni: { need: ['ura', 2], line: 'ハードの ステージ2を クリアすると 鬼ハードが ひらくよ', tap: () => '鬼ハードは ハードの ステージ2を クリアすると ひらくよ', opens: 1 },
  kami: { need: ['oni', 2], line: '神ハードは 鬼ハードの ステージ2を クリアすると ひらくよ', tap: () => '神ハードは 鬼ハードの ステージ2を クリアすると ひらくよ', opens: 1 },
  zkami: { need: ['kami', 2], line: '絶対神ハードは 神ハードの ステージ2を クリアすると ひらくよ', tap: () => '絶対神ハードは 神ハードの ステージ2を クリアすると ひらくよ', opens: 1 },
  lap2: { need: ['ura', BOSS], line: 'ハードの ボスを クリアすると 裏（ハード）が ひらくよ', tap: () => '裏（ハード）は ハードの ボスを クリアすると ひらくよ', opens: BOSS }
};
// [遊び方, 何面まで（配列なら、その面だけ）] の順にクリアした記録
function clearedUpTo(land, steps) {
  const now = Date.now() - DAY;
  let s = STATE.applyEvent(STATE.newState(now, SAVE_ID), { type: 'profile', eid: 'pre', name: 'ハル', onboarded: true }, now).state;
  for (const [mode, top] of steps) for (const stage of Array.isArray(top) ? top : Array.from({ length: top }, (_, i) => i + 1)) {
    s = STATE.applyEvent(s, { type: 'runEnd', eid: `pre:${mode}:${stage}`, mode, land, stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
  }
  return JSON.stringify(s);
}
// その遊び方より前にボタンが並ぶ遊び方を開く所まで（地図の1行は、閉じている最初の1つの事を言うため）
const pathTo = (mode, land) => Object.keys(LOCKS).slice(0, Object.keys(LOCKS).indexOf(mode)).filter(m => CORE.MODE_TABLE[m].lands.includes(land)).map(m => LOCKS[m].need);

await runChecks(async ({ open, check }) => {
  const noError = (p, name) => check(`${name}: ページのエラー0・外への通信0`, p.log.errors.length === 0 && p.log.outside.length === 0, p.log);
  const phase = (p, name) => p.page.waitForFunction(n => { const v = document.querySelector('.adv-view'); return v && v.dataset.phase === n; }, name, { timeout: 8000 }).then(() => true, () => false);
  const text = (p, css) => p.page.locator(css).innerText({ timeout: 3000 }).then(flat, () => '');
  // 決まりの数や名前が無いまま、文に入っていないか
  const broken = async p => (await text(p, '#adv-main')).match(/undefined|null|NaN|\[object/);

  /* 遊べる組 × 4つの場面。1面とボスで見る */
  for (const { mode, land, row } of PLAYABLE) for (const stage of [1, BOSS]) {
    const at = `${mode} ${land} ${stage}面`, params = { mode, land, stage }, onMap = mode === 'stage';
    const rule = CORE.stageRule({ ...params, level: STATE.summary(JSON.parse(RECORD), Date.now()).level });
    const p = await open('', { ...PHONE, storage: BASE }), { name, who } = await p.page.evaluate(m => ({ name: window.ADV_APP.tiers[m], who: window.ADV_APP.tierOf(m).who || '' }), mode);
    check(`${at}: 遊び方の名前がある・いのちで戦う遊び方には相手の名前もある`, Boolean(name) && (!row.lives || Boolean(who)), [name, who]);
    await p.page.evaluate(to => window.ADV_APP.go('play', to), params);

    // 登場（ふつうの、ボスでない面には無い）
    if (!onMap || stage === BOSS) {
      const seen = await p.page.locator('.adv-play-intro').waitFor({ timeout: 5000 }).then(() => true, () => false);
      check(`${at} 登場: 出る`, seen);
      const kicker = await text(p, '.adv-play-intro-band span >> nth=0'), foe = await text(p, '.adv-play-intro-band b >> nth=0'), line = await text(p, '.adv-play-intro > p >> nth=0');
      check(`${at} 登場: ${onMap ? '国' : '遊び方'}の名前`, kicker.includes(flat(onMap ? CORE.LAND_NAMES[land] : name)), kicker);
      check(`${at} 登場: 相手の名前`, foe.length > 0 && (!row.lives || row.make || foe === flat(who)), foe);
      check(`${at} 登場: 決まりの文`, line.includes(row.lives ? `いのちは${rule.lives}こ。${rule.total}問` : `${rule.total}問中${rule.needFirst}問いっぱつ`), line);
      if (row.lap && !row.lives) check(`${at} 登場: 裏の しばりの文`, (await text(p, '.adv-play-intro-bind')).length > 0);
      check(`${at} 登場: 文に穴が無い`, !(await broken(p)), await broken(p));
      await p.page.keyboard.press('Enter');
    } else check(`${at} 登場: ボスでない面には無い`, await phase(p, 'ask') && await p.page.locator('.adv-play-intro').count() === 0);

    // 途中（1問目）
    check(`${at} 途中: 1問目が出る`, await phase(p, 'ask') && (await text(p, '.adv-play-steps')).includes(`1/${rule.total}問`), await text(p, '.adv-play-steps'));
    const title = await text(p, '.adv-play-head h1');
    check(`${at} 途中: 見出しに${onMap ? '国' : '遊び方'}の名前`, title.includes(flat(onMap ? CORE.LAND_NAMES[land] : name)), title);
    // はじめての「つくる」面では「？」の窓が自動で出る。出ていなければ開く
    const box = p.page.locator('dialog'), help = p.page.locator('.adv-play-help');
    if (await box.count() === 0) await help.click();
    await box.waitFor({ timeout: 4000 });
    const how = await text(p, 'dialog');
    check(`${at} 途中: 「あそびかた」に、${row.lives ? 'いのち' : 'チャンスと いっぱつの数'}の決まり`, row.lives ? how.includes(`いのちはあと${rule.lives}こ`) && how.includes(`${rule.total}問`) : /チャンスは\d回/.test(how) && how.includes(`${rule.needFirst}問いっぱつ`), how);
    check(`${at} 途中: 文に穴が無い`, !(await broken(p)) && !/undefined|null|NaN|\[object/.test(how), how);
    noError(p, `${at} 登場と途中`);
    await p.close();

    // クリアと失敗。最後の答えの後で閉じた やりかけを開くと、結果が出る
    for (const won of [true, false]) {
      const run = finished(params, won), sum = CORE.runSummary(run), scene = `${at} ${won ? 'クリア' : '失敗'}`, r = await open('', { ...PHONE, reduced: true, storage: withRun(params, run, true) });
      check(`${scene}: 結果が出る`, sum.cleared === won && await phase(r, 'result'), sum);
      const head = await text(r, '.adv-play-report h1'), lead = await text(r, '.adv-play-lead');
      check(`${scene}: 見出しと文がある`, head.length > 0 && lead.length > 0 && !(await broken(r)), [head, lead]);
      if (won && !onMap && !(row.make && stage === BOSS)) check(`${scene}: 遊び方か相手の名前`, [name, who].some(w => w && head.includes(flat(w))), head);
      if (!won && row.lives) check(`${scene}: あと何問か`, head.includes(`あと${rule.total}問`), head);
      check(`${scene}: ★は、クリアの時だけ`, await r.page.locator('.adv-play-stars').count() === (won ? 1 : 0));
      noError(r, scene);
      await r.close();
    }
  }

  /* 遊べる組 × 閉じた記録・開いた記録で、地図を開く */
  check('地図: 遊び方の全部に、鍵の見本がある', Object.keys(LOCKS).join() === [...new Set(PLAYABLE.map(x => x.mode))].filter(mode => mode !== 'stage').join(), Object.keys(LOCKS));
  for (const { mode, land } of PLAYABLE.filter(x => x.mode !== 'stage')) for (const isOpen of [false, true]) {
    const { need, line, tap, opens } = LOCKS[mode], at = `地図 ${mode} ${land} ${isOpen ? '開' : '閉'}`, before = pathTo(mode, land);
    // 閉じた記録は、条件の1つ手前まで
    const steps = [...before, [need[0], need[1] - (isOpen ? 0 : 1)]];
    const p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo(land, steps), advcfg_tier: mode } }), words = css => p.page.locator(css).last().textContent({ timeout: 3000 }).catch(() => '');
    const shown = () => p.page.evaluate(() => document.querySelector('.adv-view').dataset.tier || 'stage'), button = p.page.locator(`.adv-tier[data-tier="${mode}"]`), openSquares = () => p.page.locator('.adv-square-btn[data-state="open"]').count();
    await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
    check(`${at}: 落ちずに、8つのマスとボタンが出る`, await p.page.locator('.adv-square').count() === BOSS && await button.count() === 1 && !(await broken(p)));
    if (isOpen) {
      check(`${at}: 鍵は無く、覚えていた遊び方のまま開く`, await button.getAttribute('aria-disabled') === null && await shown() === mode, await shown());
      check(`${at}: 選べる面の数`, await openSquares() === opens, await openSquares());
    } else {
      check(`${at}: 鍵の印が付き、覚えていた遊び方でも ふつうの地図`, await button.getAttribute('aria-disabled') === 'true' && await button.locator('.adv-tier-mark svg').count() === 1 && await shown() === 'stage', await shown());
      check(`${at}: 地図の1行`, await words('.adv-tiers-lock') === line, await words('.adv-tiers-lock'));
      await button.click({ force: true });
      check(`${at}: 押すと条件を言い、地図は変わらない`, await words('.adv-toast') === tap(land) && await shown() === 'stage', await words('.adv-toast'));
    }
    noError(p, at);
    await p.close();
  }

  /* 立ち位置。[クリアした面, 立つ面, 次に押すマス（無ければ 0）] */
  const STEP_BY_STEP = [[0, 1, 1], [3, 4, 4], [7, 8, 8], [8, 8, 0], [[5], 6, 6], [[1, 8], 8, 0]];   // 後ろの2つは、前の版の窓などが書いた、間のぬけた記録
  const ALL_OPEN = [[0, 1, 1], [3, 4, 4], [7, 8, 8], [8, 8, 0], [[1, 2, 5], 3, 3], [[8], 1, 1]];
  const PLACES = PLAYABLE.filter(({ mode }) => mode !== 'stage').flatMap(({ mode, land }) => [
    ...(mode === 'lap2' ? ALL_OPEN : STEP_BY_STEP).map(row => ({ mode, land, steps: [...pathTo(mode, land), LOCKS[mode].need], row })),
    ...(mode === 'lap2' ? STEP_BY_STEP.slice(1, 5).map(row => ({ mode, land, steps: pathTo(mode, land), row, note: '（ハードのボスはまだ。前から遊んでいた国）' })) : [])   // 0面は、閉じている
  ]);
  for (const { mode, land, steps, row: [done, stand, next], note = '' } of PLACES) {
    const at = `立ち位置 ${mode} ${land} クリア${JSON.stringify(done)}${note}`;
    const p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo(land, [...steps, [mode, done]]), advcfg_tier: mode } });
    await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
    const seen = await p.page.evaluate(() => { const of = css => [...document.querySelectorAll(css)].map(x => Number(x.closest('.adv-square').dataset.stage)); return [document.querySelector('.adv-view').dataset.tier, of('.adv-here'), of('[data-next]')]; });
    check(`${at}: ${stand}面に立つ`, JSON.stringify(seen) === JSON.stringify([mode, [stand], next ? [next] : []]), seen);
    noError(p, at);
    await p.close();
  }

  /* 札と★。面が全部開いていると、上の段にも★が並ぶ。相棒は いちばん小さい姿と大きい姿で見る */
  const covered = p => p.page.evaluate(() => {
    const here = document.querySelector('.adv-here'), own = here.closest('.adv-square'), box = e => e.getBoundingClientRect();
    const parts = [here.querySelector('.adv-here-text'), ...here.querySelectorAll('svg :is(path, circle, ellipse, rect)')].filter(e => !e.closest('defs, clipPath, mask')).map(box).filter(r => r.width > 0);
    const hits = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    return [...document.querySelectorAll('.adv-square')].filter(sq => sq !== own && parts.some(r => hits(r, box(sq.querySelector('.adv-stars3'))))).map(sq => Number(sq.dataset.stage));
  });
  for (const [width, height] of [[390, 844], [390, 664], [320, 800], [320, 568]]) for (const level of [1, 40]) for (let stand = 1; stand <= BOSS; stand++) {
    const at = `札と★ 幅${width}×${height} レベル${level} ${stand}面に立つ`, state = JSON.parse(clearedUpTo('pf', [['stage', 2], ['ura', BOSS], ['lap2', stand - 1]]));
    state.xp = CORE.totalForLevel(level);
    const p = await open('', { width, height, reduced: true, storage: { ...BASE, adv_state_v1: JSON.stringify(state), advcfg_tier: 'lap2' } });
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf' }));
    check(`${at}: 立っている`, await p.page.locator(`.adv-square[data-stage="${stand}"] .adv-here`).count() === 1);
    const under = await covered(p);
    check(`${at}: ほかの面の★にかからない`, under.length === 0, under);
    noError(p, at);
    await p.close();
  }

  /* 折り返し。word の字が、全部同じ行にあるか（ふりがなは数えない） */
  const inOneLine = (p, css, word) => p.page.locator(css).first().evaluate((box, w) => {
    const chars = [], walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) for (let i = 0; i < walk.currentNode.length; i++) { const r = document.createRange(); r.setStart(walk.currentNode, i); r.setEnd(walk.currentNode, i + 1); chars.push([walk.currentNode.data[i], r.getBoundingClientRect().bottom]); }
    const from = chars.map(c => c[0]).join('').indexOf(w), lines = chars.slice(from, from + w.length).map(c => c[1]);
    return from >= 0 && Math.max(...lines) - Math.min(...lines) < 8;
  }, word);
  for (const { mode, land } of [{ mode: 'stage', land: 'pf' }, { mode: 'ura', land: 'pf' }, { mode: 'lap2', land: 'pf' }]) for (const furigana of [true, false]) for (const [width, fontScale] of [[320, 1], [360, 1], [375, 1], [390, 1], [430, 1], [320, 2], [390, 2]]) {
    const params = { mode, land, stage: 2 }, state = JSON.parse(RECORD), at = `折り返し ${mode} 幅${width} 文字${fontScale}倍 ふりがな${furigana ? 'あり' : 'なし'}`;
    state.settings.furigana = furigana;
    const p = await open('', { width, height: 844, fontScale, reduced: true, storage: { ...withRun(params, finished(params, true), true), adv_state_v1: JSON.stringify(state) } });
    await phase(p, 'result');
    const name = await p.page.evaluate(m => window.ADV_APP.tiers[m], mode), line = await text(p, '.adv-play-lead');
    check(`${at}: 結果の文`, line === flat(mode === 'stage' ? 'ぜんぶ いっぱつ！ かんぺきだね' : `ぜんぶ いっぱつ！ ${name}でも かんぺきだね`), line);
    for (const word of ['いっぱつ！', 'かんぺきだね', ...(mode === 'stage' ? [] : [name])]) check(`${at}: 「${word}」が途中で折れない`, await inOneLine(p, '.adv-play-lead', word));
    check(`${at}: 横のはみ出し0`, await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    noError(p, at);
    await p.close();
  }
  for (const [width, fontScale] of [[320, 1], [360, 1], [375, 1], [390, 1], [320, 2], [390, 2]]) {
    const at = `折り返し 鍵の1行 幅${width} 文字${fontScale}倍`, p = await open('', { width, height: 844, fontScale, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo('mul', [['stage', 2], ['ura', 3]]) } });
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'mul' }));
    check(`${at}: 「裏（ハード）」が途中で折れない`, await inOneLine(p, '.adv-tiers-lock', '裏（ハード）'));
    check(`${at}: 横のはみ出し0`, await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    noError(p, at);
    await p.close();
  }

  /* 遊べない組の やりかけ。殻が知らない遊び方は そのままホーム、知っている遊び方の 遊べない国は「見つからなかったよ」の知らせからホームへ */
  const donor = CORE.runNextQuestion(CORE.startRun({ mode: 'ura', land: 'pf', stage: 1, level: 9 }), CORE.makeRng(3), { recent: [] });
  for (const { mode, land } of CLOSED) {
    const at = `遊べない組の やりかけ ${mode} ${land}`, params = { mode, land, stage: 1 };
    const p = await open('', { ...PHONE, reduced: true, storage: withRun(params, { ...donor, ...params }, false) });
    const view = () => p.page.evaluate(() => document.documentElement.dataset.view), known = await p.page.evaluate(m => Boolean(window.ADV_APP.tierOf(m)), mode);
    await p.page.locator('.adv-view').waitFor({ timeout: 8000 });
    check(`${at}: 戦いは始まらない`, await p.page.locator('.adv-view[data-phase]').count() === 0 && !(await broken(p)), await text(p, '#adv-main'));
    if (known) {
      check(`${at}: 知らせが出て、やりかけは残らない`, (await text(p, '#adv-main')).includes('このぼうけんは見つからなかったよ') && await p.page.evaluate(() => window.ADV_APP.session.get()) === null, await text(p, '#adv-main'));
      await p.page.getByRole('button', { name: 'ホームへ', exact: true }).click();
    }
    check(`${at}: ホームへ行く`, await view() === 'home', await view());
    check(`${at}: 記録は変わらない`, await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === RECORD);
    noError(p, at);
    await p.close();
  }
});
