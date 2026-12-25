// 殻（ホーム・地図・はじめての案内・ごほうび・記録を読めない時）の機械の確かめ。
//   node tests/shell-check.mjs                 確かめだけ
//   node tests/shell-check.mjs --shots <場所>   レベルアップと進化の途中の絵も撮る
import path from 'node:path';
import { runChecks, SIZES } from './lib.mjs';

const SCENES = ['home-new', 'home-rich', 'map', 'onboard', 'levelup', 'evolve', 'save-error', 'corrupt'];
const OTHER_APPS = { pf_history: '[1,2]', mul_best: '9', dl_x: '{"a":1}', kj_seen: 'はい' };
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;

const storageOf = p => p.page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
const viewOf = p => p.page.evaluate(() => document.documentElement.dataset.view || '');
const h1Of = p => p.page.locator('h1').first().textContent();
const waitView = (p, name) => p.page.waitForFunction(n => document.documentElement.dataset.view === n, name, { timeout: 5000 });
const reload = async p => { await p.page.reload(); await p.page.waitForLoadState('load'); };
// 空の記録から、案内を終えてホームまで
async function throughOnboard(p, name) {
  await waitView(p, 'onboard');
  await p.page.getByRole('button', { name: 'つぎへ' }).click();
  await p.page.getByRole('button', { name: 'つぎへ' }).click();
  await p.page.getByLabel(/きみの 名前/).fill(name);
  await p.page.getByRole('button', { name: 'ぼうけんを はじめる' }).click();
  await waitView(p, 'home');
}
const STUB_PLAY = () => {
  document.addEventListener('DOMContentLoaded', () => {
    const A = window.ADV_APP;
    window.played = [];
    A.view('play', { enter(root, params) { window.played.push(params); root.append(A.h('h1', {}, 'たたかい')); } });
    A.view('speed', { enter(root) { root.append(A.h('h1', {}, '素数スピード')); } });
    A.view('zukan', { enter(root) { root.append(A.h('h1', {}, 'ずかん')); } });
  }, { capture: true, once: true });
};

await runChecks(async ({ open, check, checkPage, shot }) => {
  /* 見本の8場面 × 幅 × ひる・よる */
  for (const scene of SCENES) for (const width of SIZES) for (const theme of ['day', 'night']) for (const still of [true, false]) {
    if (!still && width !== 375) continue;   // 動く方は iPhone の幅だけ
    const name = `${scene} ${width} ${theme}${still ? '' : ' 動く'}`;
    const p = await open(`#demo=${scene}${still ? '&still=1' : ''}${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: OTHER_APPS });
    const before = JSON.stringify(Object.entries(OTHER_APPS).sort());
    if (!still) await p.page.waitForTimeout(1200);
    await checkPage(p, name, { noTap: !still });
    check(name + ': 保存に何も書かない', await storageOf(p) === before);
    if (['levelup', 'evolve'].includes(scene)) check(name + ': 札が出ている', await p.page.locator('.adv-cel--big').count() === 1);
    if (scene === 'save-error') check(name + ': 帯が出ている', await p.page.locator('.adv-band').count() === 1);
    if (scene === 'corrupt') check(name + ': 3つの道がある', await p.page.locator('.adv-trouble li').count() === 3);
    await p.close();
  }

  /* 文字200%・幅320 */
  for (const scene of SCENES) {
    const p = await open(`#demo=${scene}&still=1`, { width: 320, fontScale: 2 });
    await checkPage(p, `${scene} 文字200%`);
    await p.close();
  }
  {
    const p = await open('#demo=nanika');
    check('知らない場面: 文と一覧', await h1Of(p) === 'この見本は まだ ありません' && await p.page.locator('.adv-demo-list a').count() >= 8);
    await p.close();
  }

  /* 素の起動 → 案内 → 名前 → ホーム → 再読み込み。ほかのアプリの鍵は変わらない */
  {
    const p = await open('', { storage: OTHER_APPS });
    await throughOnboard(p, '<b>ハル</b>');
    check('名前がそのままの文字で出る', await h1Of(p) === '<b>ハル</b>', await h1Of(p));
    await reload(p);
    check('再読み込みでホームへ戻る', await viewOf(p) === 'home' && await h1Of(p) === '<b>ハル</b>');
    await p.page.locator('.adv-land').first().click();
    await waitView(p, 'map');
    check('地図へ移ると見出しにフォーカスがある', await p.page.evaluate(() => document.activeElement.tagName) === 'H1');
    await reload(p);
    check('再読み込みで地図へ戻る', await viewOf(p) === 'map' && await h1Of(p) === '素因数の森');
    await p.page.goBack();
    await waitView(p, 'home');
    check('ブラウザの戻るでホームへ戻る', await viewOf(p) === 'home');
    await p.page.getByRole('button', { name: 'ぼうけんに出る' }).click();
    await p.page.waitForTimeout(700);
    check('まだ無い画面は知らせるだけ', await viewOf(p) === 'home' || await viewOf(p) === 'play', await viewOf(p));
    const kept = await p.page.evaluate(keys => keys.map(k => localStorage.getItem(k)), Object.keys(OTHER_APPS));
    check('ほかのアプリの鍵が前後で同じ', JSON.stringify(kept) === JSON.stringify(Object.values(OTHER_APPS)));
    const mine = await p.page.evaluate(() => Object.keys(localStorage));
    check('書いた鍵は adv_ と advcfg_ だけ', mine.every(k => /^(adv_|advcfg_)/.test(k) || k in OTHER_APPS), mine);
    await checkPage(p, '素の起動');
    await p.close();
  }

  /* 戦いの画面がある時の道（仮の play・speed・zukan を差し込む） */
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    await p.page.getByRole('button', { name: 'ぼうけんに出る' }).click();
    await waitView(p, 'play');
    check('主ボタンで次のステージへ', JSON.stringify(await p.page.evaluate(() => window.played)) === '[{"mode":"stage","land":"pf","stage":1}]', await p.page.evaluate(() => window.played));
    await p.page.waitForTimeout(700);
    check('円の切り替えが片づく', await p.page.locator('.adv-iris').count() === 0);
    await p.page.evaluate(() => window.ADV_APP.session.set({ runId: 'r1', mode: 'stage', params: { land: 'pf', stage: 1 }, run: {}, seq: 0 }));
    await reload(p);
    const again = await p.page.evaluate(() => window.played[0]);
    check('やりかけは再読み込みで戦いへ戻る', await viewOf(p) === 'play' && again.resume === true && again.stage === 1, again);
    await p.page.goBack();
    await p.page.getByRole('button', { name: 'つづける' }).click();
    check('戻る→つづける で戦いのまま', await viewOf(p) === 'play');
    await p.page.goBack();
    await p.page.locator('dialog').getByRole('button', { name: 'やめる' }).click();
    await waitView(p, 'home');
    check('戻る→やめる でホームへ', await p.page.evaluate(() => window.ADV_APP.session.get()) === null);
    await p.page.evaluate(() => { window.ADV_APP.go('speed'); window.ADV_APP.session.set({ mode: 'speed', rival: 0 }); });
    await reload(p);
    check('対戦中の印は素数スピードへ戻る', await viewOf(p) === 'speed');
    await p.page.evaluate(() => { window.ADV_APP.session.clear(); window.ADV_APP.go('play', { mode: 'tower', floor: 1 }); });
    await reload(p);
    check('やりかけの無い戦いはホームへ', await viewOf(p) === 'home', await viewOf(p));

    /* 殻の口 */
    const api = await p.page.evaluate(async () => {
      const A = window.ADV_APP, out = {};
      A.go('home');
      let hits = 0;
      A.after(30, () => { hits += 1; }); A.every(20, () => { hits += 1; }); A.keys({ a: () => { hits += 1; } });
      A.go('map', { land: 'mul' });
      dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      await new Promise(r => setTimeout(r, 120));
      out.afterLeave = hits;
      A.keys({ a: () => { hits += 1; } });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Ａ' }));
      out.fullWidthKey = hits;
      const asking = A.ask({ title: 'たしかめ' });
      A.go('home');
      out.ask = await asking;
      const party = A.celebrate([{ type: 'levelup', from: 1, to: 2 }, { type: 'unlock', what: 'speed' }]);
      await new Promise(r => setTimeout(r, 60));
      A.go('map', { land: 'pf' });
      out.celebrate = await Promise.race([party.then(() => 'おわった'), new Promise(r => setTimeout(() => r('とまった'), 1500))]);
      out.left = document.querySelectorAll('.adv-cel, dialog').length + (document.getElementById('adv-main').inert ? 1 : 0);
      out.unknown = A.go('shiranai');
      out.view = document.documentElement.dataset.view;
      A.commit({ type: 'settings', patch: { dailyLimit: 3 } });
      for (let i = 0; i < 3; i++) A.commit({ type: 'runEnd', eid: 'x' + i, mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, bonusXp: 0, comboMax: 0, ms: 1000 });
      out.limit = A.go('play', { mode: 'stage', land: 'pf', stage: 2 });
      out.limitText = document.querySelector('dialog h2').textContent;
      return out;
    });
    check('離れるとタイマーもキーも止まる', api.afterLeave === 0, api);
    check('全角のキーも受ける', api.fullWidthKey === 1, api);
    check('画面が変わると ask は false で終わる', api.ask === false, api);
    check('画面が変わると celebrate も終わる', api.celebrate === 'おわった' && api.left === 0, api);
    check('知らない画面はホームへ', api.unknown === true && api.view === 'home', api);
    check('1日の上限で始めない', api.limit === false && api.limitText === 'きょうは ここまで。また あした', api);
    check('戦いの道: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 地図の札・ごほうび全種類を、キーボードだけで進める */
  {
    const p = await open('#demo=map');
    await p.page.locator('.adv-square[data-stage="1"] button').focus();
    await p.page.keyboard.press('Enter');
    check('マスの案内が開く', await p.page.locator('dialog h2').textContent() === 'ステージ1');
    check('★3の後の注意がある', /はんぶん/.test(await p.page.locator('dialog').textContent()));
    await p.page.keyboard.press('Escape');
    check('Escape で閉じ、マスへフォーカスが戻る', await p.page.locator('dialog').count() === 0 && await p.page.evaluate(() => document.activeElement.className) === 'adv-square-btn');
    await p.page.locator('.adv-square[data-stage="8"] button').click();
    check('とじているマスは ちからだめし', await p.page.locator('dialog').getByRole('button', { name: 'ちからだめし' }).count() === 1);
    await p.page.keyboard.press('Escape');
    const kinds = await p.page.evaluate(() => {
      window.party = window.ADV_APP.celebrate([
        { type: 'xp', n: 40 }, { type: 'zukan', kind: 'prime', key: '7' }, { type: 'zukan', kind: 'card', key: '猿も木から落ちる' }, { type: 'kira', p: 13 },
        { type: 'secret', mark: 'horn' }, { type: 'graduate', id: 'a' }, { type: 'stars', land: 'pf', stage: 8, stars: 3, best: 3 }, { type: 'chestReady', land: 'pf', stage: 8 },
        { type: 'towerUp', floor: 10, best: 9 }, { type: 'streak', count: 7, milestone: 7, ticketUsed: 1, ticketGained: true, restart: false }, { type: 'streak', count: 1, milestone: 0, ticketUsed: 0, ticketGained: false, restart: true },
        { type: 'quest', id: 'stage2', xp: 30 }, { type: 'questAll', xp: 50 }, { type: 'levelup', from: 9, to: 10 }, { type: 'title', no: 3 }, { type: 'evolve', from: 1, to: 2 },
        { type: 'unlock', what: 'speed' }, { type: 'unlock', what: 'trial' }, { type: 'unlock', what: 'tower' }, { type: 'unlock', what: 'rival', rival: 7 }, { type: 'unlock', what: 'stage', land: 'kj', stage: 8 }, { type: 'shiranai' }
      ]).then(() => { window.partyDone = true; });
      return 15;
    });
    const first = () => p.page.evaluate(() => document.querySelector('.adv-cel').getAttribute('aria-label'));
    const opening = await first();
    await p.page.evaluate(() => { for (let i = 0; i < 5; i++) if (document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }))) window.repeatPassed = true; });
    check('押しっぱなしの Enter では進まない', await first() === opening && !await p.page.evaluate(() => window.repeatPassed));
    let seen = 0, last = '';
    for (let i = 0; i < 80 && !await p.page.evaluate(() => window.partyDone === true); i++) {
      const label = await p.page.evaluate(() => document.querySelector('.adv-cel')?.getAttribute('aria-label') || '');
      if (label && label !== last) { seen += 1; last = label; const over = await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check('札のはみ出し0: ' + label, over <= 0, over); }
      await p.page.keyboard.press('Enter');
      await p.page.waitForTimeout(40);
    }
    check('ごほうび全種類が最後まで進む', await p.page.evaluate(() => window.partyDone === true) && seen === kinds, { seen, kinds });
    check('ごほうび: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 部品を1本止めた起動 */
  for (const file of ['adventure-core.js', 'adventure-state.js', 'adventure-store.js', 'adventure-art.js']) {
    const p = await open('', { block: [file] });
    check(file + ' が無い: 読めない文のまま', await h1Of(p) === '読みこめませんでした。もう一度ひらいてください' && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  for (const file of ['adventure-fx.js', 'adventure-speed.js', 'adventure-play.js']) {
    const p = await open('', { block: [file] });
    await throughOnboard(p, 'ハル');
    await p.page.locator('.adv-buddy').click();
    await p.page.waitForTimeout(1200);
    check(file + ' が無い: 遊べる', await viewOf(p) === 'home' && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await open('', { block: ['kotowaza-data.js'] });
    await throughOnboard(p, 'ハル');
    check('ことわざのデータが無い: 里だけ閉じる', await p.page.locator('.adv-land[aria-disabled="true"]').count() === 1 && p.log.errors.length === 0, p.log.errors);
    await p.page.locator('.adv-land[aria-disabled="true"]').click({ force: true });
    check('里を押しても入らない', await viewOf(p) === 'home');
    await p.close();
  }

  /* 壊れた保存・新しすぎる保存・控えから戻る */
  {
    const p = await open('', { storage: { adv_state_v1: '{こわれた' } });
    const kept = () => p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    check('壊れた保存: 画面が出て書き換えない', await h1Of(p) === 'きろくを読めませんでした' && await kept() === '{こわれた', await h1Of(p));
    await p.page.getByRole('button', { name: '控えから もどす' }).click();
    check('控えが無ければそのまま', await kept() === '{こわれた');
    await p.page.getByRole('button', { name: 'あたらしく はじめる' }).click();
    await p.page.getByRole('button', { name: 'つぎへ' }).click();
    check('1段目だけでは書き換えない', await kept() === '{こわれた');
    await p.page.getByRole('button', { name: 'さいしょから はじめる' }).click();
    await throughOnboard(p, 'アキ');
    check('新しく始められる', await h1Of(p) === 'アキ' && p.log.errors.length === 0, p.log.errors);
    const good = await kept();
    await p.close();

    const f = await open('', { storage: { adv_state_v1: '{こわれた' } });
    await f.page.locator('#adv-file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(good) });
    await waitView(f, 'home');
    check('書き出したファイルから戻る', await h1Of(f) === 'アキ');
    await f.close();

    const r = await open('', { storage: { adv_state_v1: '{こわれた', adv_state_v1_bak: good } });
    check('控えがあれば自動で戻る', await viewOf(r) === 'home' && await h1Of(r) === 'アキ' && /ひとつ前/.test(await r.page.locator('.adv-toast').textContent()));
    await r.close();

    const newer = JSON.stringify({ ...JSON.parse(good), v: 2 });
    const n = await open('', { storage: { adv_state_v1: newer } });
    check('新しすぎる保存: 書き換えない', await h1Of(n) === 'このアプリを新しくしてください' && await n.page.evaluate(() => localStorage.getItem('adv_state_v1')) === newer);
    await n.close();
  }

  /* 保存が使えない端末・ほかのまど */
  {
    const p = await open('', { init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('だめ'); } }); } });
    check('保存が使えない: 帯を出して遊べる', await viewOf(p) === 'onboard' && await p.page.locator('.adv-band').count() === 1 && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await open('');
    await throughOnboard(p, 'ハル');
    const other = await p.page.context().newPage();
    await other.goto(p.page.url());
    await other.evaluate(() => window.ADV_APP.commit({ type: 'answer', eid: 't:1', mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', xp: 12, combo: 1, primes: [2, 3] }));
    await p.page.waitForFunction(() => window.ADV_APP.state().xp === 12, null, { timeout: 3000 });
    check('ほかのまどの分を読み直す', true);
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'mul' }));
    await other.evaluate(() => window.ADV_STORE.replace(window.ADV_STATE.newState(Date.now(), 'x'), Date.now(), 'reset'));
    await waitView(p, 'home');
    check('ほかのまどで記録が入れかわると、知らせてホームへ', await p.page.locator('.adv-band').count() === 1 && await p.page.evaluate(() => window.ADV_APP.state().xp) === 0);
    await other.evaluate(() => localStorage.setItem('adv_state_v1', '{こわれた'));
    await p.page.getByRole('button', { name: 'いまの きろくを 書く' }).click();
    check('保存がこわれても、今の記録を書き直せる', await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')).v) === 1);
    await other.close();
    await p.page.evaluate(() => Promise.reject(new Error('ためし')) && undefined);
    await p.page.waitForTimeout(100);
    check('思わぬエラーで帯が出る', await p.page.getByRole('button', { name: 'もういちど ひらく' }).count() === 1);
    await p.close();
  }

  /* 動きの途中の絵 */
  if (shotDir) for (const scene of ['levelup', 'evolve']) {
    const p = await open(`#demo=${scene}`);
    let past = 0;
    for (const ms of [300, 1000, 2000, 3600, 4700]) { await p.page.waitForTimeout(Math.max(0, ms - past)); past = ms; await shot(p, path.join(shotDir, `${scene}-${ms}.png`)); }
    await p.close();
  }
});
