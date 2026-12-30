// 国の地図の遊び方の全部 × 場面の、画面の機械の確かめ。core の表（MODE_TABLE）から回すので、遊べる国や遊び方を足すと、見る物も自動で増える。
//   node tests/overlay-check.mjs
// 遊べる組: 登場・途中（1問目）・クリア・失敗が、エラーなしで出て、遊び方の名前・相手の名前・決まりの文が空でない事。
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
