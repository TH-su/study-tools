// 殻（ホーム・地図・はじめての案内・ごほうび・記録を読めない時）の機械の確かめ。
//   node tests/shell-check.mjs                 確かめだけ
//   node tests/shell-check.mjs --shots <場所>   レベルアップと進化の途中の絵も撮る
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { runChecks, openPicker, switchTier, tierState, SIZES, SHORT, TINY, TIER_PARTS } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js'), OPEN_LANDS = require('./open-lands.js'), FAKE = require('./fake-lands.js');
const SCENES = ['home-new', 'home-rich', 'map', 'onboard', 'levelup', 'evolve', 'save-error', 'corrupt', 'assist', 'detour', 'milestone', 'perk'];
const OTHER_APPS = { pf_history: '[1,2]', mul_best: '9', dl_x: '{"a":1}', kj_seen: 'はい' };
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const storageOf = p => p.page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
const viewOf = p => p.page.evaluate(() => document.documentElement.dataset.view || '');
const wordsOf = (p, css) => p.page.locator(css).first().textContent();
const h1Of = p => wordsOf(p, 'h1');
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

// 行の終わりが、空白・句読点・部品の切れ目でない所（語の途中）で折れている所を返す
const brokenWords = (p, css) => p.page.evaluate(sel => {
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let node = walk.nextNode(); node; node = walk.nextNode()) for (let i = 1; i < node.data.length; i++) {
      const top = k => { range.setStart(node, k); range.setEnd(node, k + 1); const r = range.getClientRects(); return r.length ? r[0].top : null; };
      const a = top(i - 1), b = top(i);
      if (a !== null && b !== null && b - a > 6 && !/[\s、。・！？」）]/.test(node.data[i - 1]) && !/\s/.test(node.data[i])) out.push(node.data.slice(0, i) + '／' + node.data.slice(i));
    }
  }
  return out;
}, css);

// 出た後に消える物が無くなるのを待つ。時間がたっても残っていれば false
const gone = (p, css) => p.page.waitForFunction(s => !document.querySelector(s), css, { timeout: 5000 }).then(() => true, () => false);

await runChecks(async ({ open, check, checkPage, shot, inView, settled }) => {
  /* 見本の8場面 × 幅 × ひる・よる */
  for (const scene of SCENES) for (const width of SIZES) for (const theme of ['day', 'night']) for (const still of [true, false]) {
    if (!still && width !== 375) continue;   // 動く方は iPhone の幅だけ
    const name = `${scene} ${width} ${theme}${still ? '' : ' 動く'}`;
    const p = await open(`#demo=${scene}${still ? '&still=1' : ''}${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: OTHER_APPS });
    const before = JSON.stringify(Object.entries(OTHER_APPS).sort());
    if (!still) await settled(p.page, { quiet: 700 });
    await checkPage(p, name, { noTap: !still });
    check(name + ': 保存に何も書かない', await storageOf(p) === before);
    if (['levelup', 'evolve', 'perk'].includes(scene)) check(name + ': 札が出ている', await p.page.locator('.adv-cel--big').count() === 1);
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
    await p.page.locator('dialog, .adv-toast').first().waitFor();   // 戦いへ移って「あそびかた」が出るか、知らせが出る
    await gone(p, '.adv-iris');
    await settled(p.page);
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
    check('円の切り替えが片づく', await gone(p, '.adv-iris'));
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
    // 21節（S13）: 対戦はやりかけを置かない。素数スピードを見ていただけなら、再読み込みでそこへ戻り、戦いの続きも残る
    await p.page.evaluate(() => { window.ADV_APP.session.set({ runId: 'r2', mode: 'stage', params: { land: 'pf', stage: 1 }, run: {}, seq: 0 }); window.ADV_APP.go('speed'); });
    await reload(p);
    check('21節 素数スピードの再読み込み: 素数スピードへ戻り、戦いのやりかけは残る', await viewOf(p) === 'speed' && await p.page.evaluate(() => window.ADV_APP.session.get().runId) === 'r2');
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
      for (let i = 0; i < 3; i++) A.commit({ type: 'runEnd', eid: 'x' + i, mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, comboMax: 0, ms: 1000 });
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
      return 3;   // 21節（D5・D6）: 札は多くて3枚。4枚目からと小さい物は、最後の「まとめて ひらいたよ」に入る（前は 14）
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
    const wrap = ['素数スピードが ひらいたよ', 'ちからだめしが ひらいたよ', 'むげんの塔が ひらいたよ', '新しい 称号', 'クエスト できた！', 'ぜんぶ できた！', '7日 つづいているよ・お休み券を 1まい つかったよ・お休み券を 1まい もらったよ', 'おかえり！', 'むげんの塔 10階へ', 'きょうそう できるよ', 'ことわざの里 ボスが ひらいたよ'];
    check('21節 まとめの札に、入りきらない札と小さい物が全部入る・経験値と図鑑は出さない', /^まとめて ひらいたよ/.test(last) && wrap.every(w => last.includes(w)) && !/けいけんち|ずかん|キラ|ほし3|undefined/.test(last), { last, 無い: wrap.filter(w => !last.includes(w)) });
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
    await other.evaluate(() => window.ADV_APP.commit({ type: 'runEnd', eid: 't:1', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, xp: { first: 12, retry: 0, bonus: 0, total: 12 }, firstCount: 5, comboMax: 1, ms: 1000 }));   // 21節（21-1）: 経験値は、クリアした回の終わりに入る
    await p.page.waitForFunction(() => window.ADV_APP.state().xp === 12, null, { timeout: 3000 });
    check('ほかのまどの分を読み直す', true);
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'mul' }));
    await other.evaluate(() => window.ADV_STORE.replace({ ...window.ADV_STATE.newState(Date.now(), 'x'), onboarded: true }, Date.now(), 'reset'));   // 21節（S7）: 案内がまだの記録は案内へ行くので、案内を終えた記録で見る
    await waitView(p, 'home');
    check('ほかのまどで記録が入れかわると、知らせてホームへ', await p.page.locator('.adv-band').count() === 1 && await p.page.evaluate(() => window.ADV_APP.state().xp) === 0);
    await other.evaluate(() => localStorage.setItem('adv_state_v1', '{こわれた'));
    await p.page.getByRole('button', { name: 'いまの きろくを 書く' }).click();
    check('保存がこわれても、今の記録を書き直せる', await p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')).v) === 1);
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'mul' }));
    await other.reload();
    await other.evaluate(() => window.ADV_STORE.replace(window.ADV_STATE.newState(Date.now(), 'y'), Date.now(), 'reset'));
    check('21節 ほかのまどで「やり直し」をすると、はじめての案内へ', await waitView(p, 'onboard').then(() => true, () => false), await viewOf(p));
    await other.close();
    await p.page.evaluate(() => Promise.reject(new Error('ためし')) && undefined);
    check('思わぬエラーで帯が出る', await p.page.getByRole('button', { name: 'もういちど ひらく' }).waitFor({ timeout: 3000 }).then(() => true, () => false));
    await p.close();
  }

  /* 20節: 記録が食い違った時の commit と、ホームへ移るまでの止め */
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    await p.page.evaluate(() => {
      window.wait = ms => new Promise(f => setTimeout(f, ms));
      // 21節（21-1）: 答えでは経験値が増えないので、当たった回数は かけらの数で見る
      window.shards = () => (window.ADV_APP.state().primes[2] || { count: 0 }).count;
      window.answer = eid => ({ type: 'answer', eid, mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', xp: 12, combo: 1, primes: [2, 3] });
      window.begin = () => { const A = window.ADV_APP; A.go('play', { mode: 'stage', land: 'pf', stage: 1 }); A.session.set({ runId: 'r1', mode: 'stage', params: { land: 'pf', stage: 1 }, run: {}, seq: 0 }); };
      window.begin();
    });
    // もう1つのまどが、同じやりかけの1問めを先に答えた
    const other = await p.page.context().newPage();
    await other.goto(p.page.url());
    await other.evaluate(() => window.ADV_APP.commit({ type: 'answer', eid: 'same:1', mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', xp: 12, combo: 1, primes: [2, 3] }));
    const r = await p.page.evaluate(async () => {
      const A = window.ADV_APP, out = {};
      out.other = A.commit(window.answer('same:1'));
      out.whileLeaving = A.commit(window.answer('same:2'));
      out.shards = window.shards();
      out.toast = document.querySelector('.adv-toast').textContent;
      await window.wait(50);
      out.view = document.documentElement.dataset.view;
      out.kept = Boolean(A.session.get());
      window.begin();
      out.mine = Array.isArray(A.commit(window.answer('same:3')));
      out.twice = A.commit(window.answer('same:3'));
      await window.wait(50);
      out.stay = document.documentElement.dataset.view;
      out.twiceShards = window.shards();
      return out;
    });
    check('20節 ほかのまどが先に入れた答えは null・知らせ・ホームへ・やりかけは残す', r.other === null && r.toast === 'ほかの まどで すすんでいるよ' && r.view === 'home' && r.kept, r);
    check('20節 ホームへ移り終えるまで次の commit を断り、移った後は受ける', r.whileLeaving === null && r.shards === 1 && r.mine === true, r);
    check('20節 自分で2度送った時は、増えないだけで画面は変わらない', JSON.stringify(r.twice) === '[]' && r.stay === 'play' && r.twiceShards === 2, r);
    await other.close();
    const c = await p.page.evaluate(async () => {
      const A = window.ADV_APP, out = {};
      // 記録が入れかわり、知らせ（storage の出来事）がまだ届いていない時
      localStorage.setItem('adv_state_v1', JSON.stringify({ ...window.ADV_STATE.newState(Date.now(), 'x'), onboarded: true }));   // 21節（S7）
      out.conflict = A.commit(window.answer('same:4'));
      out.next = A.commit(window.answer('same:5'));
      await window.wait(50);
      out.view = document.documentElement.dataset.view;
      out.dropped = A.session.get() === null;
      out.shards = window.shards();
      return out;
    });
    check('20節 記録が入れかわったら null・やりかけも消す', c.conflict === null && c.next === null && c.view === 'home' && c.dropped && c.shards === 0, c);
    check('20節 食い違い: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 20節: 窓・ふりがな・キーの印・離れる前の確かめ・円の切り替え */
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    const dialog = p.page.locator('dialog');
    await p.page.evaluate(() => { window.ADV_APP.ask({ title: 'おしらせ', ok: 'わかった', cancel: null }).then(v => { window.answer = v; }); });
    check('20節 ask cancel:null は1ボタン', await dialog.locator('button').count() === 1);
    await dialog.getByRole('button', { name: 'わかった' }).click();
    check('20節 ask の1ボタンは true', await p.page.evaluate(() => window.answer) === true);

    await p.page.evaluate(() => { window.answer = 'まだ'; window.ADV_APP.prompt({ title: '名前', label: 'あたらしい 名前', ok: 'きめる', cancel: 'やめる', check: t => (t ? '' : 'なにか 書いてね') }).then(v => { window.answer = v; }); });
    await p.page.getByLabel('あたらしい 名前').fill('   ');
    await dialog.getByRole('button', { name: 'きめる' }).click();
    check('20節 prompt は、だめな時は文を出して閉じない', await dialog.count() === 1 && /なにか 書いてね/.test(await dialog.textContent()) && await p.page.evaluate(() => window.answer) === 'まだ');
    await p.page.getByLabel('あたらしい 名前').fill(' アキ ');
    await p.page.keyboard.press('Enter');
    await p.page.waitForFunction(() => window.answer !== 'まだ', null, { timeout: 3000 });
    check('20節 prompt は前後の空白を取った文字を返す', await p.page.evaluate(() => window.answer) === 'アキ');
    await p.page.evaluate(() => { window.answer = 'まだ'; window.ADV_APP.prompt({ title: '名前', label: '名前', ok: 'きめる', cancel: 'やめる' }).then(v => { window.answer = v; }); });
    await dialog.getByRole('button', { name: 'やめる' }).click();
    check('20節 prompt をやめると null', await p.page.evaluate(() => window.answer) === null);

    const api = await p.page.evaluate(async () => {
      const A = window.ADV_APP, out = {};
      const wait = ms => new Promise(f => setTimeout(f, ms));
      out.rt = A.rt('素因数の森と 素数').innerHTML;
      out.names = Object.values(A.lands).map(l => l.name).join() === Object.values(window.ADV_CORE.LAND_NAMES).join();
      out.clock = Math.abs(A.clock() - Date.now()) < 1000;
      A.commit({ type: 'settings', patch: { furigana: false } });
      out.noRt = A.rt('素因数の森').innerHTML;
      A.go('zukan');
      let asked = 0, may = false;
      A.guardLeave(() => { asked += 1; return may; });
      out.stay = await A.leave('home');
      out.stayView = document.documentElement.dataset.view;
      history.back();
      await wait(150);
      out.backView = document.documentElement.dataset.view;
      may = true;
      out.left = await A.leave('home');
      out.leftView = document.documentElement.dataset.view;
      out.asked = asked;
      A.go('zukan');
      out.free = await A.leave('home');
      out.askedAfter = asked;
      let ran = 0;
      const button = document.querySelector('.adv-btn--start');
      const played = () => window.played.length;
      ran = played();
      const one = A.enterPlay({ mode: 'stage', land: 'mul', stage: 1 }, button), two = A.enterPlay({ mode: 'stage', land: 'mul', stage: 1 });
      out.iris = document.querySelectorAll('.adv-iris[data-land="mul"]').length;
      out.depart = [await one, await two, played() - ran];
      for (let i = 0; i < 60 && document.querySelector('.adv-iris'); i++) await wait(50);
      out.irisLeft = document.querySelectorAll('.adv-iris').length;
      ran = played();
      const cut = A.enterPlay({ mode: 'stage', land: 'pf', stage: 1 });
      A.go('map', { land: 'dl' });
      out.departCut = [await cut, played() - ran];
      out.gone = [typeof A.depart, typeof A.keyHints].join();
      return out;
    });
    check('20節 rt: 長い語から読みが付く', /<ruby>素因数<rt aria-hidden="true" data-yomi="そいんすう"><\/rt><\/ruby>の<ruby>森/.test(api.rt) && /<ruby>素数<rt aria-hidden="true" data-yomi="そすう"/.test(api.rt), api.rt);
    check('20節 rt: ふりがなの設定が切なら付けない', api.noRt === '素因数の森', api.noRt);
    check('20節 lands の名前は core と同じ・clock は今の時刻', api.names && api.clock, api);
    check('20節 guardLeave: 離れないと答えたら、ボタンでも「戻る」でも残る', api.stay === false && api.stayView === 'zukan' && api.backView === 'zukan', api);
    check('20節 guardLeave: 離れてよければ移り、次の画面には残らない', api.left === true && api.leftView === 'home' && api.free === true && api.askedAfter === api.asked, api);
    check('21節 enterPlay（depart は中の関数になった）: 二度押しは1回だけ・円は片づく', api.iris === 1 && JSON.stringify(api.depart) === '[true,false,1]' && api.irisLeft === 0, api);
    check('21節 enterPlay: とちゅうで画面が変われば何もしない', JSON.stringify(api.departCut) === '[false,0]' && api.gone === 'undefined,undefined', api);
    check('20節 殻の口: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    const look = async (kind, danger) => {
      await p.page.evaluate(([k, d]) => { window.ADV_APP[k]({ title: 'たしかめ', label: '名前', ok: 'すすむ', cancel: 'やめる', ...(d ? { danger: true } : {}) }); }, [kind, danger]);
      const main = p.page.locator('dialog .adv-btn--main'), css = await main.evaluate(b => { const c = getComputedStyle(b); return [c.backgroundColor, c.color]; });
      const count = await main.count(), focus = await p.page.evaluate(() => document.activeElement.textContent);
      if (shotDir && danger) { await settled(p.page); await shot(p, path.join(shotDir, `danger-${kind}.png`)); }
      await p.page.locator('dialog').getByRole('button', { name: 'やめる' }).click();
      return { css, count, focus };
    };
    const lum = rgb => rgb.match(/\d+/g).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    for (const theme of ['day', 'night']) {
      await p.page.evaluate(t => { window.ADV_APP.commit({ type: 'settings', patch: { sky: t } }); }, theme);
      const plain = await look('ask', false), ask = await look('ask', true), prompt = await look('prompt', true);
      const [a, b] = ask.css.map(lum).sort((x, y) => y - x);
      check(`danger: 主ボタンだけが赤くなる・字との差 4.5:1（${theme}）`, same(ask.css, prompt.css) && !same(ask.css, plain.css) && ask.count === 1 && (a + 0.05) / (b + 0.05) >= 4.5, { plain, ask, prompt });
      check(`danger: はじめのフォーカスは「やめる」（${theme}）`, ask.focus === 'やめる', ask);
    }
    const out = await p.page.evaluate(() => {
      const A = window.ADV_APP, S = window.ADV_STATE, at = new Date(2026, 11, 25, 9, 5).getTime(), calls = [];
      const stop = () => { throw new Error('ためし'); }, real = window.reportError;
      window.reportError = () => { calls.push('知らせた'); };
      A.onStartOver(() => { calls.push('1つ目'); }); A.onStartOver(stop); A.onStartOver(() => { calls.push('3つ目'); });
      A.go('map', { land: 'pf' });
      A.startOver();
      window.reportError = real;
      return {
        stages: [1, 7, 8].map(A.stageName), when: [A.whenText(at), A.whenText(at, { week: true }), A.whenText(null), A.whenText(null, { week: true, unknown: 'なし' }), A.whenText(NaN)],
        secrets: A.secrets.map(s => s.mark).join() === Object.keys(S.secrets(A.state())).join() && Object.isFrozen(A.secrets) && A.secrets.every(s => Object.isFrozen(s) && s.name && s.line && s.why && !s.line.endsWith('。')),
        divide: A.secrets.filter(s => s.p).every(s => s.n % s.p === 0 && s.line.includes(`${s.p}で われる`)), limit: A.limitText, calls
      };
    });
    check('stageName: ボスだけ名前が変わる', same(out.stages, ['ステージ1', 'ステージ7', 'ボス']), out.stages);
    check('whenText: 曜日なし・あり・日時が無い時', same(out.when, ['12月25日 9時05分', '12月25日（金） 9時05分', 'いつの分か わからない きろく', 'なし', 'いつの分か わからない きろく']), out.when);
    check('secrets: 記録の部品と同じ印・同じ順で、書きかえられない', out.secrets && out.divide, out);
    check('onStartOver: 画面が変わっても外れず、1つが落ちても残りを呼ぶ', same(out.calls, ['1つ目', '知らせた', '3つ目']), out.calls);
    await p.page.evaluate(() => { window.ADV_APP.showLimit(); });
    check('limitText: 上限の窓と同じ文', (await p.page.locator('dialog h2').textContent()) === out.limit.title && (await p.page.locator('dialog p').first().textContent()) === out.limit.body, out.limit);
    check('足した口: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
    // 見本の「やり直し」は、本物の印に触らない
    const demo = await open('#demo=home-rich', { storage: { advcfg_howto: '["pf"]' } });
    await demo.page.evaluate(() => window.ADV_APP.startOver());
    check('startOver: 見本では何もしない', await demo.page.evaluate(() => localStorage.getItem('advcfg_howto')) === '["pf"]');
    await demo.close();
  }
  {
    // マウスの無い端末の形。キーを押すまで、キーの印は出さない
    const p = await open('#demo=home-rich', { init: () => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = q => (/hover/.test(q) ? { matches: false, addEventListener() {}, removeEventListener() {} } : real(q));
    } });
    const hints = () => p.page.evaluate(() => String(document.documentElement.hasAttribute('data-keys')));
    check('21節 キーの印（html[data-keys]）: マウスが無ければ出さない', await hints() === 'false', await hints());
    await p.page.keyboard.press('a');
    check('21節 キーの印: キーを1回押すと出す', await hints() === 'true', await hints());
    await p.close();
  }

  /* 20節: 1日の上限の窓 */
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    await p.page.evaluate(() => { window.ADV_APP.showLimit(); });
    check('20節 showLimit の窓', await p.page.locator('dialog h2').textContent() === 'きょうは ここまで。また あした');
    await p.page.locator('dialog').getByRole('button', { name: 'ずかんを 見る' }).click();
    check('20節 showLimit から図鑑へ', await viewOf(p) === 'zukan');
    await p.close();
  }

  /* 20節: ホームの押す所 */
  {
    const p = await open('#demo=home-new', { init: STUB_PLAY });
    const speed = p.page.locator('.adv-btn--speed');
    const box = await speed.boundingBox();
    check('20節 素数スピードは「ぼうけんに出る」のすぐ下の全幅の副ボタン', box.height >= 56 && box.width >= 340 && await p.page.evaluate(() => document.querySelector('.adv-start').lastElementChild.matches('.adv-btn--speed')), box);
    check('20節 開くまでは鍵と「レベル2で ひらくよ」', await speed.getAttribute('aria-disabled') === 'true' && /レベル2で ひらくよ/.test(await speed.textContent()), await speed.textContent());
    await speed.click({ force: true });
    check('20節 鍵の間は知らせるだけ', await viewOf(p) === 'home' && /レベル2で/.test(await p.page.locator('.adv-toast').textContent()));
    check('20節 うでだめしに素数スピードの行は無い', !/素数/.test(await p.page.locator('.adv-rows').textContent()));
    const exit = p.page.getByRole('link', { name: '学習ツールの 入口へ' });
    check('20節 入口へのリンク', await exit.getAttribute('href') === './index.html' && (await exit.boundingBox()).height >= 44);
    await p.close();
  }
  {
    const p = await open('#demo=home-rich', { init: STUB_PLAY });
    await p.page.locator('.adv-btn--speed').click();
    check('20節 開いた後は素数スピードへ', await viewOf(p) === 'speed');
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    await p.page.locator('.adv-row').filter({ hasText: 'リベンジ' }).click();
    check('20節 リベンジも円の切り替え', await p.page.locator('.adv-iris').count() === 1);
    await waitView(p, 'play');
    check('20節 リベンジの行き先', await p.page.evaluate(() => window.played.at(-1).mode) === 'review');
    // クエストは、出る中身が日で変わる。表の全部を1日分ずつ見せて、行き先が合う事を見る
    const quests = await p.page.evaluate(async () => {
      const A = window.ADV_APP, out = [];
      A.view('tower', { enter(root) { root.append(A.h('h1', {}, '塔')); } });
      for (const q of window.ADV_STATE.QUESTS) {
        A.go('home');
        const real = window.ADV_STATE.summary;
        window.ADV_STATE.summary = (...a) => { const s = real(...a); return { ...s, quests: [{ id: q.id, text: q.text || q.id, goal: 1, progress: 0, done: false }] }; };
        A.go('home');
        document.querySelector('.adv-quest').click();
        const want = q.cost.vs ? 'speed' : q.cost.tower ? 'tower' : q.cost.review ? 'play' : 'map';
        for (let i = 0; i < 60 && document.documentElement.dataset.view !== want; i++) await new Promise(r => setTimeout(r, 50));
        window.ADV_STATE.summary = real;
        out.push({ id: q.id, want, got: document.documentElement.dataset.view });
      }
      return out;
    });
    check('20節 クエストの行は、その遊びの画面へ', quests.length > 0 && quests.every(q => q.want === q.got), quests);
    check('20節 ホーム: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 20節: 1字だけ次の行に落ちない（称号・国の名前・行き先・クエスト）。行ごとの字の数を実際の折り返しから数える */
  for (const [scene, fontScale] of [['home-new', 1], ['home-rich', 1], ['home-new', 2], ['home-rich', 2]]) {
    const p = await open(`#demo=${scene}&still=1`, { width: 320, fontScale });
    const alone = await p.page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('.adv-status h1, .adv-status-title, .adv-land-name, .adv-land-count, .adv-start p, .adv-quest-text, .adv-row-name, .adv-row-sub, .adv-speed-words')) {
        const lines = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node; (node = walk.nextNode());) {
          if (node.parentElement.closest('rt')) continue;
          for (let i = 0; i < node.length; i++) {
            if (!node.data[i].trim()) continue;
            const range = document.createRange();
            range.setStart(node, i); range.setEnd(node, i + 1);
            const r = range.getBoundingClientRect(), mid = r.top + r.height / 2;
            const line = lines.find(l => Math.abs(l.mid - mid) < r.height * 0.45);
            if (line) line.text += node.data[i]; else lines.push({ mid, text: node.data[i] });
          }
        }
        if (lines.length > 1 && lines.some(l => l.text.length === 1)) out.push(`${el.className || el.tagName}: ${lines.map(l => l.text).join(' / ')}`);
      }
      return out;
    });
    check(`20節 1字だけの行が無い: ${scene} 幅320 文字${fontScale * 100}%`, alone.length === 0, alone);
    await p.close();
  }

  /* 20節: 練習の文と、地図の次に押すマス */
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    await p.page.evaluate(() => {
      const A = window.ADV_APP;
      window.run = (land, stage, cleared) => A.commit({ type: 'runEnd', mode: 'stage', land, stage, cleared, stars: cleared ? 1 : 0, comboMax: 0, ms: 1000 });
      for (const [stage, cleared] of [[1, true], [2, true], [3, false], [3, false]]) window.run('pf', stage, cleared);
      A.go('home');
    });
    // 21節（21-2・21-9）: 2回続けて届かない時は、前のステージの練習でなく「やさしい回」を勧める
    const next = () => p.page.evaluate(() => window.ADV_APP.nextStop());
    const easy = await next();
    check('21節 2回続けてできなかった時は、同じステージをヒントつきで', easy.assist === true && !easy.practice && easy.land === 'pf' && easy.stage === 3 && easy.how === 'ヒントつきで ちょうせん' && JSON.stringify(easy.params) === JSON.stringify({ mode: 'stage', land: 'pf', stage: 3, assist: true }), easy);
    check('21節 やさしい回の文', await wordsOf(p, '#adv-next') === '素因数の森 ステージ3 ヒントつきで ちょうせん', await wordsOf(p, '#adv-next'));
    await p.page.locator('.adv-btn--start').click();
    await p.page.waitForFunction(() => window.played.length);
    check('21節 主ボタンは assist を渡して始める', await p.page.evaluate(() => window.played.at(-1).assist) === true);
    // 地図の窓: ヒントつきが主、ヒントなしも選べる
    for (const [name, assist] of [['ヒントつきで ちょうせん', true], ['ヒントなしで', undefined]]) {
      await p.page.evaluate(() => { window.played = []; window.ADV_APP.session.clear(); window.ADV_APP.go('map', { land: 'pf' }); });
      const label = await p.page.locator('.adv-square[data-stage="3"] button').getAttribute('aria-label');
      check('21節 地図の次のマスも同じ文', label.startsWith('ヒントつきで ちょうせん') && await p.page.locator('.adv-here-text').textContent() === 'ヒントつき', label);
      await p.page.locator('.adv-square[data-stage="3"] button').click();
      await p.page.getByRole('button', { name, exact: true }).click();
      await p.page.waitForFunction(() => window.played.length);
      check(`21節 地図の窓「${name}」`, await p.page.evaluate(() => window.played.at(-1).assist) === assist);
    }
    // ボスに2回届かない → 練習 → 練習でも2回届かない → ヒントつきの練習 → 練習をクリア → ボスへ
    await p.page.evaluate(() => { for (const stage of [3, 4, 5, 6, 7]) window.run('pf', stage, true); for (let i = 0; i < 2; i++) window.run('pf', 8, false); window.ADV_APP.session.clear(); window.ADV_APP.go('home'); });
    const drill = await next();
    check('21節 ボスに2回届かない時は練習', drill.practice === true && drill.params.practice === true && !drill.assist && drill.stage >= 5 && drill.stage <= 7 && drill.how === `ステージ${drill.stage}で れんしゅう`, drill);
    check('21節 練習の文', await wordsOf(p, '#adv-next') === `素因数の森の ボスに そなえて ステージ${drill.stage}で れんしゅう`, await wordsOf(p, '#adv-next'));
    await p.page.evaluate(s => { for (let i = 0; i < 2; i++) window.run('pf', s, false); }, drill.stage);
    const soft = await next();
    check('21節 練習でも2回届かない時は、ヒントつきの練習', soft.practice && soft.assist && soft.params.assist === true && /れんしゅう（ヒントつき）$/.test(soft.how), soft);
    await p.page.evaluate(s => window.run('pf', s, true), soft.stage);
    const back = await next();
    check('21節 練習をクリアしたら、ボスへ', back.stage === 8 && !back.practice && !back.assist && back.how === '' && !('assist' in back.params) && !('practice' in back.params), back);
    check('21節 行き先: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 3巡目 C-2・C-3: 回り道の文は、ホーム・地図の札・地図の窓で同じ。回り道をクリアしたら元のステージへ */
  for (const size of [{ width: 375, height: 812 }, ...SHORT, TINY]) {
    const p = await open('#demo=detour&still=1', size), name = `回り道 ${size.width}×${size.height}`, HOW = 'さきに 分配の塔 ステージ3で ちからを ためよう';
    const plain = css => p.page.locator(css).first().evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent; });
    const to = await p.page.evaluate(() => window.ADV_APP.nextStop());
    check(`${name}: 行き先`, to.detour === true && to.reason === 'detour' && to.land === 'dl' && to.stage === 3 && !to.assist && to.how === HOW && JSON.stringify(to.params) === JSON.stringify({ mode: 'stage', land: 'dl', stage: 3 }), to);
    check(`${name}: ホームの主ボタンの下`, await plain('#adv-next') === HOW, await plain('#adv-next'));
    const seen = await inView(p.page, ['.adv-btn--start', '#adv-next']);
    check(`${name}: ホームで主ボタンと文が全部見える`, seen.length === 0, seen);
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'dl' }));
    const label = await p.page.locator('[data-next]').getAttribute('aria-label');
    check(`${name}: 地図の次のマス`, label.startsWith(HOW) && await wordsOf(p, '.adv-here-text') === 'まわりみち' && await p.page.locator('[data-next]').count() === 1, label);
    await p.page.evaluate(() => document.querySelector('[data-next]').click());
    check(`${name}: 地図の窓`, (await plain('dialog[open]')).includes(HOW) && (await inView(p.page, ['dialog[open] .adv-btn--main'])).length === 0 && await wordsOf(p, 'dialog[open] .adv-btn--main') === 'はじめる', await plain('dialog[open]'));
    await p.page.locator('dialog[open]').getByRole('button', { name: 'とじる' }).click();
    const back = await p.page.evaluate(() => {
      const A = window.ADV_APP, run = (land, stage, cleared) => A.commit({ type: 'runEnd', mode: 'stage', land, stage, cleared, stars: cleared ? 1 : 0, comboMax: 0, ms: 1000 });
      run('dl', 3, true);
      const first = A.nextStop();
      run('mul', 6, false);
      return [first, A.nextStop()];
    });
    check(`${name}: クリアしたら元のステージへ（ヒントつき）→ また届かなければ回り道`, back[0].land === 'mul' && back[0].stage === 6 && back[0].assist && !back[0].detour && back[1].detour === true, back);
    check(`${name}: エラー0`, p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  // やめる時の文は、殻と戦いの画面で同じ（経験値は入らない・見つけた物は残る）
  {
    const p = await open('#demo=home-rich');
    const words = await p.page.evaluate(() => window.ADV_APP.quitText);
    check('やめる時の文', words.body === 'この回の けいけんちは 入らないよ。見つけた 物は ずかんに のこるよ。' && words.ok === 'やめる' && words.cancel === 'つづける', words);
    await p.close();
    const q = await open('', { init: STUB_PLAY });
    await throughOnboard(q, 'ハル');
    await q.page.locator('.adv-btn--start').click();
    await q.page.waitForFunction(() => window.played.length);
    await q.page.evaluate(() => window.ADV_APP.session.set({ runId: 'x', mode: 'stage' }));
    await q.page.goBack();
    await q.page.locator('dialog[open]').waitFor({ timeout: 3000 }).catch(() => {});
    const shown = await q.page.locator('dialog[open]').count() ? await wordsOf(q, 'dialog[open]') : '';
    check('殻の やめる確かめも同じ文', shown.includes(words.body) && !shown.includes('ここまでの'), shown);
    await q.close();
  }
  for (const theme of ['day', 'night']) {
    const p = await open(`#demo=map${theme === 'night' ? '&theme=night' : ''}`, { dark: theme === 'night' });
    await settled(p.page);
    const m = await p.page.evaluate(() => {
      const next = document.querySelectorAll('[data-next]'), disc = next[0].querySelector('.adv-disc'), css = getComputedStyle(disc);
      const others = [...document.querySelectorAll('.adv-square-btn:not([data-next]):not([data-boss]) .adv-disc')].map(d => d.offsetWidth);
      return { count: next.length, bg: css.backgroundColor, ring: css.boxShadow !== 'none', size: disc.offsetWidth, others: Math.max(...others), moves: disc.getAnimations({ subtree: true }).filter(a => a.playState === 'running').length };
    });
    check(`20節 次のマスは1つだけ・金地・大きい・金の輪・脈打つ（${theme}）`, m.count === 1 && m.bg === 'rgb(255, 217, 94)' && m.ring && m.size > m.others && m.moves > 0, m);
    await p.close();
    const calm = await open('#demo=map', { reduced: true, dark: theme === 'night' });
    check(`20節 動きを控える設定では脈打たない（${theme}）`, await calm.page.evaluate(() => document.querySelector('[data-next] .adv-disc').getAnimations({ subtree: true }).filter(a => a.playState === 'running').length) === 0);
    await calm.close();
  }

  /* 20節: ごほうび */
  {
    const p = await open('#demo=home-rich');
    await p.page.evaluate(() => { window.ADV_APP.celebrate([{ type: 'unlock', what: 'stage', land: 'mul', stage: 3 }]); });
    await p.page.locator('.adv-cel').waitFor();
    // 21節（D5・D6）: 下の帯はボタンつきで主ボタンを隠したので、押す物の無い上の帯に変わった
    check('21節 ステージが開いただけなら上の小さい帯（ボタンなし）', await p.page.locator('.adv-cel--band').count() === 1 && await p.page.locator('.adv-cel--big, .adv-cel button').count() === 0);
    check('21節 小さい帯: 自分で消え、下の画面はその間も押せる', await p.page.evaluate(() => !document.getElementById('adv-main').inert && getComputedStyle(document.querySelector('.adv-cel')).pointerEvents === 'none') && await gone(p, '.adv-cel'));
    await p.close();
    for (const size of [{ width: 375, height: 812 }, ...SHORT, TINY]) for (const reduced of [false, true]) {
      const q = await open('#demo=result', { ...size, reduced }), name = `21節 結果の上の帯 ${size.width}×${size.height}${reduced ? ' 動きを控える' : ''}`;
      await settled(q.page, { quiet: 900 });
      const seen = await q.page.evaluate(async () => {
        const began = performance.now(), party = window.ADV_APP.celebrate([{ type: 'xp', n: 40 }, { type: 'quest', id: 'stage2', xp: 30 }, { type: 'questAll', xp: 50 }, { type: 'streak', count: 2, milestone: 0, ticketUsed: 0, ticketGained: false, restart: false }, { type: 'title', no: 3 }]);
        await party;
        const out = { wait: performance.now() - began, label: document.querySelector('.adv-cel').getAttribute('aria-label'), rows: [], hit: 0, moves: 0 };
        // 出てから消えるまで、毎コマ測る
        const seenRows = new Set(), frame = () => new Promise(f => requestAnimationFrame(f));
        let top = -1e9;
        for (; document.querySelector('.adv-cel'); await frame()) {
          const row = document.querySelector('.adv-chip');
          if (!row) continue;
          if (!seenRows.has(row)) { seenRows.add(row); out.rows.push(row.textContent); }
          const a = row.getBoundingClientRect();
          out.moves += row.getAnimations().length;
          top = Math.max(top, a.top);
          for (const css of ['.adv-play-go .adv-btn--main', '.adv-play-got, .adv-play-loot, .adv-play-gain']) for (const el of document.querySelectorAll(css)) { const b = el.getBoundingClientRect(); if (b.top < a.bottom && b.bottom > a.top) out.hit += 1; }
          if (a.left < 0 || a.right > innerWidth) out.hit += 100;
        }
        if (top < 0) out.hit += 1000;
        return out;
      });
      check(name + ': 帯は待たせない・4つとも順に出る・経験値は出さない', seen.wait < 200 && seen.rows.length === 4 && !/けいけんち/.test(seen.label), seen);
      check(name + ': 主ボタンと手に入れた物に重ならない', seen.hit === 0 && (reduced ? seen.moves === 0 : seen.moves > 0), seen);
      check(name + ': エラー0', q.log.errors.length === 0, q.log.errors);
      await q.close();
    }
  }
  /* 21節（21-5）: 道しるべ・進化の札のちから・タイムアタック・クリアに要る数・見本の記録 */
  {
    const p = await open('#demo=home-rich&still=1');
    const seen = await p.page.evaluate(() => {
      const A = window.ADV_APP, C = window.ADV_CORE, out = [];
      for (let level = 1; level <= 99; level++) { const m = C.nextMilestone(level), row = A.milestone(level); out.push(m ? row.textContent === `つぎは レベル${m.level}で ${m.label}` && row.dataset.kind === m.kind && row.querySelectorAll('svg').length === 1 : row === null && A.milestoneText(level) === ''); }
      return { ok: out.every(Boolean), n: out.length, home: document.querySelector('.adv-milestone').textContent, marks: new Set([1, 2, 3, 6].map(l => A.milestone(l).querySelector('svg').innerHTML)).size };
    });
    check('21節 道しるべ: 全部のレベルで core の答えと同じ・レベル99では出さない', seen.ok && seen.n === 99, seen);
    check('21節 道しるべ: ホームのレベルの帯の下に出る・印は中身で変わる', /^つぎは レベル28で /.test(seen.home) && seen.marks === 4, seen);
    const s = await p.page.evaluate(() => { const A = window.ADV_APP, x = A.summary(), st = A.state(); return { level: x.level, left: x.need - x.into, pf: Object.values(st.lands.pf.stages).map(v => v.stars).join(''), mul: Object.values(st.lands.mul.stages).map(v => v.stars).join(''), kj: st.lands.kj.open }; });
    check('21節 見本の記録: レベル20・あと152・★の数は前と同じ', JSON.stringify(s) === JSON.stringify({ level: 20, left: 152, pf: '33123100', mul: '23122000', kj: 3 }), s);
    // クリアに要る数は、中身の口の答えと同じ
    for (const land of ['pf', 'mul', 'dl', 'kj']) for (const boss of [false, true]) {
      const rule = await p.page.evaluate(async ([l, b]) => {
        const A = window.ADV_APP, C = window.ADV_CORE, S = window.ADV_STATE, stage = b ? 8 : 1;
        let s = A.state();
        if (b) for (let i = 1; i < 8; i++) s = S.applyEvent(s, { type: 'runEnd', eid: l + i + Math.random(), mode: 'stage', land: l, stage: i, cleared: true, stars: 1 }, A.clock()).state;
        window.ADV_STORE.replace(s, A.clock(), 'import');
        A.go('map', { land: l });
        document.querySelector(`.adv-square[data-stage="${stage}"] button`).click();
        const text = document.querySelector('.adv-sheet-rule').textContent, sum = C.runSummary(C.startRun({ mode: 'stage', land: l, stage, level: A.summary().level }));
        return { text, sum: [sum.total, sum.needFirst, sum.maxShown, sum.shields] };
      }, [land, boss]);
      const [total, need, shown, shields] = rule.sum;
      check(`21節 地図の窓 ${land}${boss ? ' ボス' : ''}: クリアに要る数`, rule.text.includes(`${total}問中 ${need}問 いっぱつ`) && rule.text.includes(boss ? `まもりは ${shields}まい` : `${shown}問まで`) && (!boss || shields === 4), rule);
    }
    await p.close();
  }
  {
    const p = await open('#demo=perk&still=1');
    const label = await p.page.locator('.adv-cel').getAttribute('aria-label');
    const perk = await p.page.evaluate(() => { const x = window.ADV_CORE.PERKS.find(q => q.form === 3); return [x.name, x.text, document.querySelector('.adv-perk').textContent]; });
    check('21節 進化の札: ちからの名前と説明・読み上げにも入る', perk[2] === `あたらしい ちから${perk[0]}${perk[1]}` && label.includes(perk[0]) && label.includes(perk[1]), [perk, label]);
    await p.close();
    const q = await open('#demo=levelup&still=1');
    check('21節 レベルアップの札: 次の道しるべ', /つぎは レベル28で /.test(await q.page.locator('.adv-cel .adv-milestone').textContent()) && /つぎは レベル28で /.test(await q.page.locator('.adv-cel').getAttribute('aria-label')));
    await q.close();
    const v = await open('#demo=milestone&still=1');
    check('21節 見本 milestone: つぎは タイムアタック', await v.page.locator('.adv-milestone').textContent() === 'つぎは レベル7で ひとりで タイムアタック');
    const card = await v.page.evaluate(async () => { window.ADV_APP.celebrate([{ type: 'unlock', what: 'solo' }]); while (!document.querySelector('.adv-cel')) await new Promise(f => requestAnimationFrame(f)); return [document.querySelector('.adv-cel').matches('.adv-cel--big'), document.querySelector('.adv-cel h2').textContent]; });
    check('21節 タイムアタックが開いた札は大きい札', card[0] && card[1].replace(/\s/g, '') === 'ひとりでタイムアタック' && v.log.errors.length === 0, [card, v.log.errors]);
    await v.close();
  }
  /* 21節（21-7）: 地図の窓は、低い画面・文字200% でも主ボタンが見える */
  for (const size of [...SHORT, TINY, { width: 320, height: 568, fontScale: 2 }]) for (const [land, stage] of [['mul', 6], ['pf', 8]]) {
    const p = await open('#demo=assist&still=1', size);
    await p.page.evaluate(([l, n]) => {
      const A = window.ADV_APP, S = window.ADV_STATE;
      let s = A.state();
      for (let i = 1; i < 8 && n === 8; i++) s = S.applyEvent(s, { type: 'runEnd', eid: 'o' + i, mode: 'stage', land: l, stage: i, cleared: true, stars: 1 }, A.clock()).state;
      window.ADV_STORE.replace(s, A.clock(), 'import');
      A.go('map', { land: l });
      document.querySelector(`.adv-square[data-stage="${n}"] button`).click();
    }, [land, stage]);
    const out = await inView(p.page, ['dialog[open] .adv-btn--main', 'dialog[open] .adv-dialog-acts .adv-btn']);
    const name = `21節 地図の窓 ${land}${stage} ${size.width}×${size.height}${size.fontScale ? ' 200%' : ''}`;
    check(name + ': 押す所が見える', out.length === 0, out);
    const broken = await brokenWords(p, 'dialog[open] h2, dialog[open] .adv-sheet-rule, dialog[open] .adv-btn');
    check(name + ': 語の途中で折れない', broken.length === 0, broken);
    await p.close();
  }

  /* 21節: 最初のステージの後の札は、レベルアップ・素数スピード・まとめ の3枚 */
  {
    const p = await open('#demo=home-new');
    const labels = await p.page.evaluate(async () => {
      let over = false;
      window.ADV_APP.celebrate([{ type: 'quest', id: 'stage2', xp: 30 }, { type: 'streak', count: 1, milestone: 0, ticketUsed: 0, ticketGained: false, restart: false }, { type: 'levelup', from: 1, to: 3 }, { type: 'unlock', what: 'speed' }, { type: 'unlock', what: 'trial' }, { type: 'unlock', what: 'stage', land: 'pf', stage: 2 }]).then(() => { over = true; });
      const out = [];
      for (let i = 0; i < 600 && !over; i++) { const c = document.querySelector('.adv-cel'); if (c && out.at(-1) !== c.getAttribute('aria-label')) out.push(c.getAttribute('aria-label')); document.querySelector('.adv-cel .adv-btn--main')?.click(); await new Promise(f => requestAnimationFrame(f)); }
      return out;
    });
    check('21節 最初のステージの後の札は3枚', labels.length === 3 && /^レベルアップ/.test(labels[0]) && /^「素数スピード」/.test(labels[1]) && /^まとめて ひらいたよ/.test(labels[2]), labels);
    // 開いた物が先に並んでいても、進化は1枚で見せる。同じ種類が重なって入りきらない時も、まとめに文が出る
    const crowded = await p.page.evaluate(async () => {
      const run = async list => {
        const out = []; let over = false;
        window.ADV_APP.celebrate(list).then(() => { over = true; });
        for (let i = 0; i < 600 && !over; i++) { const c = document.querySelector('.adv-cel'); if (c && out.at(-1) !== c.getAttribute('aria-label')) out.push(c.getAttribute('aria-label')); document.querySelector('.adv-cel .adv-btn--main')?.click(); await new Promise(f => requestAnimationFrame(f)); }
        return out;
      };
      return [await run([{ type: 'levelup', from: 2, to: 5 }, { type: 'unlock', what: 'trial' }, { type: 'unlock', what: 'tower' }, { type: 'evolve', from: 1, to: 2 }]),
        await run([{ type: 'levelup', from: 2, to: 5 }, { type: 'evolve', from: 1, to: 2 }, { type: 'levelup', from: 5, to: 10 }, { type: 'evolve', from: 2, to: 3 }])];
    });
    check('21節 札が多い時: 進化は1枚で見せ、開いた物はまとめに入る', crowded[0].length === 3 && /^レベルアップ/.test(crowded[0][0]) && /^相棒が/.test(crowded[0][1]) && /^まとめて ひらいたよ/.test(crowded[0][2]) && /ちからだめし/.test(crowded[0][2]) && /むげんの塔/.test(crowded[0][2]), crowded[0]);
    check('21節 札が多い時: 入りきらないレベルアップと進化も、まとめに文が出る', crowded[1].length === 3 && /レベル10に なったよ。相棒が .+に そだったよ/.test(crowded[1][2]) && p.log.errors.length === 0, [crowded[1], p.log.errors]);
    check('21節 札の後に帯は残らない・play へ移ると帯は消える', await p.page.locator('.adv-cel').count() === 0 && await p.page.evaluate(() => { const A = window.ADV_APP; A.celebrate([{ type: 'title', no: 2 }]); return new Promise(f => { const look = () => { if (!document.querySelector('.adv-cel--band')) { requestAnimationFrame(look); return; } A.go('speed'); f(document.querySelectorAll('.adv-cel--band').length === 0); }; look(); }); }));
    await p.close();
  }
  /* 21節: レベルアップの札（文字200%・低い画面）は、題・字・ボタンが重ならない */
  for (const [size, fontScale] of [[{ width: 320, height: 568 }, 2], [{ width: 320, height: 568 }, 1], [TINY, 1], [{ width: 375, height: 667 }, 2]]) for (const scene of ['levelup', 'evolve', 'perk', 'unlock', 'solo']) {
    const door = { unlock: 'speed', solo: 'solo' }[scene];
    const p = await open(`#demo=${door ? 'home-new' : scene}&still=1`, { ...size, fontScale });
    if (door) await p.page.evaluate(async what => { window.ADV_APP.celebrate([{ type: 'unlock', what }, { type: 'title', no: 2 }]); while (!document.querySelector('.adv-cel')) await new Promise(f => requestAnimationFrame(f)); }, door);
    const m = await p.page.evaluate(() => {
      const box = css => { const e = document.querySelector('.adv-cel ' + css); return e && e.getBoundingClientRect(); }, hit = (a, b) => Boolean(a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1);
      const head = box('h2'), skip = box('.adv-cel-skip'), line = box('.adv-cel-tail') || box('.adv-cel-line'), main = box('.adv-btn--main'), lv = document.querySelector('.adv-lv > span'), range = document.createRange();
      if (lv) range.selectNodeContents(lv);
      return { skip: hit(head, skip), line: hit(line, main), below: line.bottom <= innerHeight, lvLines: lv ? new Set([...range.getClientRects()].map(r => Math.round(r.top))).size : 1 };
    });
    const broken = await brokenWords(p, '.adv-cel h2, .adv-cel p, .adv-cel h3');
    check(`21節 ${scene} ${size.width}×${size.height} 文字${fontScale * 100}%: 語の途中で折れない`, broken.length === 0, broken);
    check(`21節 ${scene} ${size.width}×${size.height} 文字${fontScale * 100}%: 重ならない・「Lv」は1行`, !m.skip && !m.line && m.below && m.lvLines === 1, m);
    await p.close();
  }
  for (const size of [{ width: 375, height: 812 }, ...SHORT, { width: 1280, height: 800 }]) for (const scene of ['levelup', 'evolve']) {
    const p = await open(`#demo=${scene}&still=1`, size);
    const main = p.page.locator('.adv-cel--big .adv-btn--main'), b = await main.boundingBox();
    const name = `20節 ${scene} ${size.width}×${size.height}`;
    check(name + ': 主ボタンは全幅（420px まで）・高さ62px', Math.round(b.width) === Math.min(420, size.width - 40) && b.height >= 61.5, b);
    const out = await inView(p.page, ['.adv-cel--big .adv-btn--main', scene === 'evolve' ? '.adv-evo' : '.adv-cel-buddy']);
    check(name + ': 絵とボタンが画面の中', out.length === 0, out);
    await p.close();
  }

  /* 20節: はじめての案内 */
  for (const size of [{ width: 375, height: 812 }, ...SHORT, TINY]) {
    const p = await open('', size), name = `20節 案内 ${size.width}×${size.height}`;
    await waitView(p, 'onboard');
    await settled(p.page);
    for (const page of [1, 2, 3]) {
      const out = await inView(p.page, ['.adv-onb-stage', '.adv-card h1', '.adv-onboard-acts button:not([hidden])', ...(page === 2 ? ['.adv-key', '.adv-prime-list'] : page === 3 ? ['#adv-main input'] : [])]);
      check(`${name} ${page}まいめ: スクロールなしで全部見える`, out.length === 0, out);
      const cutWords = await brokenWords(p, '.adv-card h1, .adv-card p');
      check(`21節 ${name} ${page}まいめ: 語の途中で折れない`, cutWords.length === 0, cutWords);
      if (page < 3) { await p.page.getByRole('button', { name: 'つぎへ' }).click(); await settled(p.page); }
    }
    await p.close();
  }
  {
    const p = await open('');
    await waitView(p, 'onboard');
    const egg = await p.page.locator('.adv-onb-stage').evaluate(el => el.querySelector('svg').getBoundingClientRect().height);
    check('20節 案内のたまごは大きい', egg >= 200, egg);
    const hello = () => p.page.locator('.adv-card-hello').evaluate(e => getComputedStyle(e).visibility);
    const panel = () => p.page.locator('.adv-onb-panel').evaluate(e => Math.round(e.getBoundingClientRect().height));
    const early = [await hello(), await panel()];
    check('20節 案内はホームと同じ空と丘', await p.page.locator('.adv-onb-sky .adv-hills').count() === 1);
    const faces = () => p.page.locator('.adv-onb-stage .adv-eye').count();
    const before = await faces();
    await p.page.waitForFunction(() => document.querySelector('.adv-onb-stage .adv-eye') && /こんにちは/.test(document.querySelector('.adv-card-hint').textContent), null, { timeout: 9000 }).catch(() => {});   // 出なければ、次の確かめが落ちる
    check('20節 待つだけで相棒が顔を出す', before === 0 && await faces() > 0 && /こんにちは/.test(await p.page.locator('.adv-card-hint').textContent()), { before, after: await faces() });
    await settled(p.page, { in: '.adv-onb-stage' });
    const born = await p.page.evaluate(() => { const box = document.querySelector('.adv-onb-stage'); return { cup: box.querySelectorAll('.adv-onb-cup').length, tail: box.querySelectorAll('.adv-buddy-body .adv-tail').length, egg: box.querySelectorAll('.adv-crack').length }; });
    check('21節 生まれた相棒は からの外（割れた からと別）・「きみの 相棒だよ」は生まれてから・紙の高さは同じ', early[0] === 'hidden' && await hello() === 'visible' && early[1] === await panel() && born.cup === 2 && born.tail === 1 && born.egg === 0, { early, born, panel: await panel() });
    await p.page.getByRole('button', { name: 'つぎへ' }).click();
    const words = await wordsOf(p, '.adv-onb-page');
    check('21節（D7）素数の意味の1枚', words.includes('2いじょうで、1と じぶんでしか われない数。1は 素数じゃないよ') && /2・3・5・7・11/.test(words), words);
    await p.page.locator('.adv-key').first().click();
    check('20節 数の生き物を割れる', /12÷2＝6/.test(await wordsOf(p, '.adv-card-hint')), await wordsOf(p, '.adv-card-hint'));
    check('20節 案内: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
    const calm = await open('', { reduced: true });
    await waitView(calm, 'onboard');
    await calm.page.locator('.adv-onb-stage button').click();
    await calm.page.locator('.adv-onb-stage button').click();
    await calm.page.locator('.adv-onb-stage button').click();
    check('20節 動きを控える時も、つつけば出てくる', await calm.page.locator('.adv-onb-stage .adv-eye').count() > 0);
    await calm.close();
  }

  /* 20節: 起動の文 */
  {
    const hold = () => { window.addEventListener('DOMContentLoaded', e => e.stopImmediatePropagation(), true); const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 10000 ? 700 : ms, ...a); };
    const p = await open('', { init: hold });   // 部品は読めたのに始まらない形。10秒の時計だけ短くする
    check('20節 はじめは よみこみ中', await h1Of(p) === 'よみこみ中…' && await p.page.getByRole('link', { name: 'もう一度ひらく' }).count() === 0, await h1Of(p));
    await p.page.getByRole('link', { name: 'もう一度ひらく' }).waitFor({ timeout: 5000 });
    check('20節 10秒たっても始まらない時だけ、読めない文とひらき直すボタン', await h1Of(p) === '読みこめませんでした。もう一度ひらいてください' && await p.page.getByRole('link', { name: 'もう一度ひらく' }).count() === 1);
    await p.close();
  }

  /* 20節: 本体が無く控えだけがある時・入れかえの後の設定 */
  {
    const m = await open('');
    await throughOnboard(m, 'アキ');
    await m.page.evaluate(() => window.ADV_APP.commit({ type: 'settings', patch: { sky: 'night', furigana: false } }));
    const good = await m.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    const day = await m.page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => /_day/.test(k))));
    await m.close();
    const copies = Object.fromEntries(Object.keys(day).map(k => [k, day[k]]));
    const p = await open('', { storage: copies });
    check('20節 控えだけの時: 選ぶ画面が出て何も書かない', Object.keys(day).length > 0 && await h1Of(p) === 'きろくを読めませんでした' && await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === null, { keys: Object.keys(day), h1: await h1Of(p) });
    await p.page.getByRole('button', { name: '控えから もどす' }).click();
    const list = await p.page.locator('.adv-copy').count(), want = await p.page.evaluate(() => window.ADV_STORE.backups().length);
    check('20節 控えの全部が並ぶ', list > 0 && list === want, { list, want });
    await checkPage(p, '20節 控えの一覧');
    await p.page.locator('.adv-copy').first().click();
    await p.page.waitForFunction(() => document.documentElement.dataset.view !== 'trouble', null, { timeout: 3000 });
    check('20節 選んだ控えへ戻る', await p.page.evaluate(() => Boolean(localStorage.getItem('adv_state_v1'))) && p.log.errors.length === 0, p.log.errors);
    // 記録の入れかえは、ほかの画面が STORE へ直に頼む。go だけで設定が当たる
    const look = await p.page.evaluate(text => {
      const check = window.ADV_STORE.importCheck(text);
      window.ADV_STORE.replace(check.state, Date.now(), 'import');
      window.ADV_APP.go('home');
      return [document.documentElement.dataset.theme, document.querySelectorAll('#adv-main rt').length].join();
    }, good);
    check('20節 入れかえの後、go だけで設定（よる・ふりがな切）が当たる', look === 'night,0', look);
    await p.close();
  }

  /* 20節: 形の合わないやりかけ */
  {
    const p = await open('', { init: () => {
      document.addEventListener('DOMContentLoaded', () => {
        const A = window.ADV_APP;
        window.played = [];
        A.view('play', { enter(root, params) { window.played.push(params); if (params.resume) throw new Error('形が合わない'); root.append(A.h('h1', {}, 'たたかい')); } });
      }, { capture: true, once: true });
    } });
    await throughOnboard(p, 'ハル');
    await p.page.evaluate(() => { window.ADV_APP.go('play', { mode: 'stage', land: 'pf', stage: 1 }); window.ADV_APP.session.set({ runId: 'r', mode: 'stage', params: { land: 'pf', stage: 1 }, run: { furui: 1 }, seq: 0 }); });
    await reload(p);
    const r = await p.page.evaluate(() => ({ played: window.played, left: window.ADV_APP.session.get(), toast: document.querySelector('.adv-toast')?.textContent }));
    check('20節 開けないやりかけは消して、さいしょから始める', await viewOf(p) === 'play' && r.played.length === 2 && !r.played[1].resume && r.played[1].stage === 1 && r.left === null && /さいしょから/.test(r.toast), r);
    await p.close();
  }

  /* 21節（S1）: ほかのまどが先に進めたやりかけ・答えを書いた直後に閉じたやりかけ */
  for (const [name, applied, tally, fresh] of [['次の答えが もう入っている', 'r:4', {}, true], ['終わりが もう入っている', 'r:end', {}, true], ['結果を見る前に閉じた', 'r:end', { ended: true }, false], ['ふつうの続き', 'r:3', {}, false]]) for (const road of ['再読み込み', 'go']) {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    await p.page.evaluate(([eid, t]) => {
      const A = window.ADV_APP;
      A.go('play', { mode: 'stage', land: 'pf', stage: 1 });
      A.commit({ type: 'answer', eid, mode: 'stage', land: 'pf', d: 1, solvedBy: 'first', primes: [2] });
      A.session.set({ runId: 'r', mode: 'stage', params: { land: 'pf', stage: 1 }, run: {}, seq: 3, tally: t });
    }, [applied, tally]);
    if (road === 'go') await p.page.evaluate(() => { window.played = []; window.ADV_APP.go('home'); window.ADV_APP.go('play', { mode: 'stage', land: 'pf', stage: 1, resume: true }); }); else await reload(p);
    const r = await p.page.evaluate(() => ({ view: document.documentElement.dataset.view, resume: Boolean(window.played.at(-1).resume), left: Boolean(window.ADV_APP.session.get()), stage: window.played.at(-1).stage }));
    check(`21節 やりかけ（${name}・${road}）: ${fresh ? '捨てて新しく始める' : '続きから'}`, r.view === 'play' && r.stage === 1 && r.resume === !fresh && r.left === !fresh, r);
    await p.close();
  }

  /* 21節（S8）: 記録の一部を直して開いた時の知らせ */
  {
    const p = await open('');
    await throughOnboard(p, 'ハル');
    const text = await p.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('adv_state_v1')); s.streak = 'こわれた'; return JSON.stringify(s); });
    await p.close();
    const q = await open('', { storage: { adv_state_v1: text } });
    check('21節 きろくの一部を直した時は、小さい帯で知らせる', await q.page.locator('.adv-cel--band').getAttribute('aria-label', { timeout: 3000 }).catch(() => '') === 'きろくの 一部を なおしたよ' && await viewOf(q) === 'home');
    await q.close();
  }

  /* 21節（S15）: ことわざのデータが遅い時 */
  {
    const p = await open('', { init: STUB_PLAY });
    await throughOnboard(p, 'ハル');
    const text = await p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    await p.close();
    const q = await open('', { storage: { adv_state_v1: text }, hold: ['kotowaza-data.js'] });
    check('21節 ことわざが遅くても始まる', await waitView(q, 'home').then(() => true, () => false) && await h1Of(q) === 'ハル', await h1Of(q));
    const row = () => q.page.locator('.adv-lands li[data-land="kj"]').textContent();
    check('21節 届くまで、里は おやすみ', /いまは おやすみ/.test(await row()), await row());
    q.release();
    check('21節 届いたら、開いたまま里が使える', await q.page.waitForFunction(() => /0\/8 クリア/.test(document.querySelector('.adv-lands li[data-land="kj"]').textContent), null, { timeout: 5000 }).then(() => true, () => false), await row());
    check('21節 ことわざが遅い時: エラー0', q.log.errors.length === 0, q.log.errors);
    await q.close();
    // 里の続きから開いた時は、届いた後で続きが出る
    const v = await open('', { storage: { adv_state_v1: text } });
    await v.page.evaluate(() => window.ADV_APP.go('play', { mode: 'stage', land: 'kj', stage: 1 }));
    await v.page.waitForFunction(() => window.ADV_APP.session.get());
    const kept = await v.page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
    await v.close();
    const w = await open('', { storage: kept, hold: ['kotowaza-data.js'] });
    await w.page.locator('[data-view="play"] .adv-trouble').waitFor({ timeout: 5000 });
    const waiting = await w.page.evaluate(() => Boolean(window.ADV_APP.session.get()));
    w.release();
    check('21節 里の続き: 届いたら続きが出る・やりかけは消えない', waiting && await w.page.locator('[data-view="play"] .adv-trouble').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false) && await w.page.evaluate(() => Boolean(window.ADV_APP.session.get())) && w.log.errors.length === 0, w.log.errors);
    await w.close();
  }

  /* 21節（D11・D12・D14・D18）: よるの★・語の折れ・ふりがな・国の景色 */
  {
    const p = await open('#demo=map&still=1&theme=night', { dark: true });
    const star = await p.page.evaluate(() => { const c = getComputedStyle(document.querySelector('.adv-stars3 .adv-star-off path')), d = getComputedStyle(document.querySelector('.adv-stars3 .adv-art:not(.adv-star-off) path')); return { off: c.fill, on: d.fill, line: c.stroke }; });
    check('21節 よるの地図: 取っていない★は中抜き', star.off === 'none' && star.on === 'rgb(255, 217, 94)', star);
    await p.close();
    for (const width of [320, 375]) for (const [scene, land] of [['home-rich'], ['corrupt'], ['map', 'kj'], ['map', 'pf']]) {
      const q = await open(`#demo=${scene}&still=1`, { width, fontScale: 2 });
      if (land) await q.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
      const broken = await brokenWords(q, scene === 'home-rich' ? 'h2, .adv-land-name, .adv-start p' : 'h1, h2, .adv-land-name, .adv-trouble p, .adv-start p');
      check(`21節 文字200% ${width} ${scene}${land || ''}: 語の途中で折れない`, broken.length === 0, broken);
      await q.close();
    }
    const h = await open('#demo=home-rich&still=1');
    const kana = await h.page.evaluate(() => [...document.querySelectorAll('.adv-rt rt')].map(r => parseFloat(getComputedStyle(r).fontSize)));
    check('21節 ふりがなは 12px から', kana.length > 0 && Math.min(...kana) >= 12, kana);
    check('21節 国の行に、国ごとにちがう景色の絵', await h.page.evaluate(() => new Set([...document.querySelectorAll('.adv-land-view')].map(v => v.innerHTML)).size) === 4);
    await h.close();
  }

  /* 20節: ことわざのデータが無い時の次の行き先 */
  {
    const p = await open('');
    await throughOnboard(p, 'ハル');
    const put = clears => p.page.evaluate(all => {
      const s = JSON.parse(localStorage.getItem('adv_state_v1'));
      s.last.land = 'kj';
      if (all) for (const l of ['pf', 'mul', 'dl']) { s.lands[l].open = 8; for (const i of Object.keys(s.lands[l].stages)) Object.assign(s.lands[l].stages[i], { clears: 1, stars: 1 }); }
      return JSON.stringify(s);
    }, clears);
    const some = await put(false), all = await put(true);
    await p.close();
    for (const [name, text, want] of [['ほかの国が残っている', some, 'stage'], ['ほかの国は全部クリア', all, 'tower']]) {
      const c = await open('', { storage: { adv_state_v1: text }, init: STUB_PLAY });
      check(`20節 里の続きは、データがあれば里（${name}）`, await c.page.evaluate(() => window.ADV_APP.nextStop().land) === 'kj');
      await c.close();
      const n = await open('', { storage: { adv_state_v1: text }, block: ['kotowaza-data.js'], init: STUB_PLAY });
      const next = await n.page.evaluate(() => window.ADV_APP.nextStop());
      await n.page.getByRole('button', { name: 'ぼうけんに出る' }).click();
      await waitView(n, 'play');
      const sent = await n.page.evaluate(() => window.played.at(-1));
      check(`20節 里が閉じた時は別の行き先（${name}）`, next.kind === want && next.land !== 'kj' && sent.mode === want && sent.land !== 'kj' && n.log.errors.length === 0, { next, sent, errors: n.log.errors });
      await n.close();
    }
  }

  /* 20節: 帯の文・横にしたスマホ・背の低い画面 */
  {
    const p = await open('#demo=save-error&still=1');
    check('20節 保存できない帯に、おうちの人への一言', /おうちの人に この画面を 見せてね/.test(await p.page.locator('.adv-band').textContent()));
    await p.close();
  }
  for (const [width, height, shows] of [[667, 375, true], [932, 430, true], [375, 667, false], [1024, 768, false], [1280, 800, false]]) {
    const p = await open('#demo=home-rich', { width, height });
    const r = await p.page.evaluate(() => { const t = document.querySelector('.adv-turn'), b = t.getBoundingClientRect(); return { on: t.checkVisibility(), full: b.width === innerWidth && b.height === innerHeight && t.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) }; });
    check(`20節 横むきの案内 ${width}×${height}: ${shows ? '全画面に出る' : '出ない'}`, r.on === shows && (!shows || r.full), r);
    await p.close();
  }
  // 21節（S3）: 低いだけのパソコンのまどでは出さない。ホームの主ボタンまで見える
  for (const [width, height] of [[720, 395], [640, 360], [1280, 480], [667, 375]]) {
    const p = await open('#demo=home-rich', { width, height, mouse: true });
    const r = await p.page.evaluate(() => [document.querySelector('.adv-turn').checkVisibility(), window.ADV_APP.covered(), matchMedia('(pointer: fine)').matches].join());
    check(`21節 マウスの端末の低いまど ${width}×${height}: 「たてに してね」は出ない`, r === 'false,false,true', r);
    const out = await inView(p.page, ['.adv-btn--start']);
    check(`21節 マウスの端末の低いまど ${width}×${height}: 主ボタンが見える`, out.length === 0, out);
    await p.close();
  }
  {
    const p = await open('#demo=home-rich', { init: STUB_PLAY });
    const turn = async (width, height) => {
      await p.page.setViewportSize({ width, height });
      await settled(p.page);
      return p.page.evaluate(() => ({ heard: window.heard, covered: window.ADV_APP.covered(), seen: document.querySelector('.adv-turn').checkVisibility() }));
    };
    await p.page.evaluate(() => { window.heard = []; window.ADV_APP.go('speed'); window.ADV_APP.onCover(on => { window.heard.push(on); }); });
    const up = await turn(375, 812), side = await turn(812, 375), back = await turn(375, 812);
    check('20節 onCover: 登録しただけ・たてのままでは呼ばない', same(up, { heard: [], covered: false, seen: false }), up);
    check('20節 onCover: 案内が出ると true・covered も true', same(side, { heard: [true], covered: true, seen: true }), side);
    check('20節 onCover: 消えると false', same(back, { heard: [true, false], covered: false, seen: false }), back);
    for (const [w, h] of [[812, 480], [812, 481], [480, 480], [481, 480]]) { const r = await turn(w, h); check(`20節 covered は案内の見えかたと同じ ${w}×${h}`, r.covered === r.seen, r); }
    await turn(375, 812);
    await p.page.evaluate(() => { window.heard = []; window.ADV_APP.go('home'); });
    check('20節 onCover: 画面が変わると外れる', same((await turn(812, 375)).heard, []));
    check('20節 onCover: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  for (const scene of ['levelup', 'save-error']) {
    const p = await open(`#demo=${scene}`, { width: 667, height: 375, reduced: true });
    await settled(p.page);
    const r = await p.page.evaluate(() => {
      const t = document.querySelector('.adv-turn'), hit = [[10, 10], [innerWidth / 2, innerHeight / 2], [innerWidth / 2, innerHeight - 30]].every(([x, y]) => t.contains(document.elementFromPoint(x, y)));
      return { hit, moves: t.getAnimations({ subtree: true }).filter(a => a.playState === 'running').length };
    });
    check(`20節 横むきの案内は ${scene} の上にも出て、動きを控える時は止まる`, r.hit && r.moves === 0, r);
    await p.close();
  }
  for (const size of [...SHORT, TINY]) for (const scene of ['home-new', 'home-rich', 'map']) {
    const p = await open(`#demo=${scene}&still=1`, size);
    await checkPage(p, `20節 ${scene} ${size.width}×${size.height}`);
    const out = await inView(p.page, scene === 'map' ? ['[data-next]'] : ['.adv-btn--start', '#adv-next']);
    check(`20節 ${scene} ${size.width}×${size.height}: 次に押す所がスクロールなしで見える`, out.length === 0, out);
    await p.close();
  }

  /* 動きの途中の絵 */
  if (shotDir) for (const scene of ['levelup', 'evolve']) {
    const p = await open(`#demo=${scene}`);
    let past = 0;
    for (const ms of [300, 1000, 2000, 3600, 4700]) { await p.page.waitForTimeout(Math.max(0, ms - past)); past = ms; await shot(p, path.join(shotDir, `${scene}-${ms}.png`)); }
    await p.close();
  }

  /* ---------- ハードと鬼ハードの切り替え ---------- */
  const hardRecord = (...list) => {
    const now = Date.now();
    let s = STATE.newState(now - 86400000, 'check');
    [['profile'], ...list].forEach(([mode, land, stage], i) => {
      const ev = mode === 'profile' ? { type: 'profile', name: 'ハル', onboarded: true } : { type: 'runEnd', mode, land, stage, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 };
      s = STATE.applyEvent(s, { eid: 'pre:' + i, ...ev }, now - 86400000).state;
    });
    return JSON.stringify(s);
  };
  const upTo = (mode, land, top) => Array.from({ length: top }, (_, i) => [mode, land, i + 1]);
  const URA = [['stage', 'pf', 1], ['stage', 'pf', 2]], ONI = [...URA, ['ura', 'pf', 1], ['ura', 'pf', 2]];
  const tierOf = p => p.page.evaluate(() => document.querySelector('.adv-view').dataset.tier || 'stage');
  const openMap = (p, land) => p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
  const squares = (p, state) => p.page.locator(`.adv-square-btn[data-state="${state}"]`).count();
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord() }, reduced: true });
    await openMap(p, 'pf');
    const first = await tierState(p.page);
    check('切り替え: 森は表の5つと裏・開いていない物は鍵', first.list.map(x => `${x.mode}${x.locked ? '鍵' : ''}`).join() === 'stage,ura鍵,oni鍵,kami鍵,zkami鍵' && first.other.locked, first);   // 閉じている神ハード・絶対神ハードも、窓には鍵つきで出す形に変わった
    check('切り替え: 開く条件の1行', (await wordsOf(p, '.adv-tiers-lock')).includes(`ステージ${STATE.URA_OPEN_AT - 1}を クリアすると ハードが ひらくよ`), await wordsOf(p, '.adv-tiers-lock'));
    const said = [await switchTier(p.page, 'oni')];
    check('切り替え: 閉じている物は押しても変わらず、条件を言う', await tierOf(p) === 'stage' && said[0].includes(`ハードの ステージ${STATE.ONI_OPEN_AT}`), said);
    said.push(await switchTier(p.page, 'ura'));
    await openMap(p, 'mul');
    said.push(await switchTier(p.page, 'ura'));
    check('切り替え: 鍵を押した時の文は、どの国の話かまで言う', said.join() === '鬼ハードは ハードの ステージ2を クリアすると ひらくよ,ハードは 素因数の森の ステージ2を クリアすると ひらくよ,ハードは かけ算の峠の ステージ2を クリアすると ひらくよ', said);
    const mul = await tierState(p.page), here = Object.keys(CORE.MODE_TABLE).filter(mode => !CORE.MODE_TABLE[mode].lap && CORE.MODE_TABLE[mode].lands.includes('mul'));
    check('切り替え: 森のほかの国は、その国で遊べる表の物だけと裏', mul.list.map(x => x.mode).join() === here.join() && mul.other.locked, mul);
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    check('ホーム: 開いていない時は ハードの★を出さない', await p.page.locator('.adv-land-tiers').count() === 0);
    check('切り替え（閉）: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...ONI) }, reduced: true, init: STUB_PLAY });
    check('ホーム: ハードの★（まだ1回も終えていない鬼ハードは出さない）', (await p.page.locator('.adv-land-tiers').allTextContents()).join() === 'ハード4', await p.page.locator('.adv-land-tiers').allTextContents());
    await openMap(p, 'pf');
    await switchTier(p.page, 'ura');
    check('ハードの地図: クリア2・開いている1・とじている5', await tierOf(p) === 'ura' && await squares(p, 'done') === 2 && await squares(p, 'open') === 1 && await squares(p, 'locked') === 5);
    check('ハードの地図: ★は ハードの物', (await wordsOf(p, '.adv-head-stars')).includes('4/24'), await wordsOf(p, '.adv-head-stars'));
    check('ハードの地図: 押した切り替えに フォーカスが残る', await p.page.evaluate(() => document.activeElement.dataset.tier) === 'ura');
    await p.page.locator('.adv-square[data-stage="3"] button').click();
    const sheet = await p.page.locator('dialog').innerText(), rule = CORE.stageRule({ mode: 'ura', land: 'pf', stage: 3 });
    check('ハードの窓: 決まりの数・ヒントつきと ちからだめしは無い', sheet.includes('ハード ステージ3') && sheet.includes(`${rule.total}問中 ${rule.needFirst}問 いっぱつで クリア`) && !/ちからだめし|ヒントつき|null|undefined/.test(sheet), sheet);
    await checkPage(p, 'ハードの窓');
    await p.page.keyboard.press('Escape');
    await p.page.locator('.adv-square[data-stage="6"] button').click();
    check('ハードの窓: とじているマスに ちからだめしは無い', !/ちからだめし/.test(await p.page.locator('dialog').innerText()) && await p.page.locator('dialog .adv-btn--main').count() === 0);
    await p.page.keyboard.press('Escape');
    await switchTier(p.page, 'oni');
    await p.page.locator('.adv-square[data-stage="1"] button').click();
    const oni = await p.page.locator('dialog').innerText(), life = CORE.stageRule({ mode: 'oni', land: 'pf', stage: 1 });
    check('鬼ハードの窓: 問題の数と いのち', oni.includes(`${life.total}問 ぜんぶ ときぬくと クリア`) && oni.includes(`いのちは ${life.lives}こ`) && !/null|undefined/.test(oni), oni);
    await p.page.keyboard.press('Escape');
    await reload(p);
    check('切り替え: 再読み込みで残る', await viewOf(p) === 'map' && await tierOf(p) === 'oni');
    {   // 鬼ハードの無い国は、里を閉じた部品で見る（fake-lands.js。製品では全部の国で遊べる）
      const shut = await open('', { storage: { adv_state_v1: hardRecord(...ONI), advcfg_tier: 'oni' }, reduced: true, swap: { 'adventure-core.js': FAKE.shutSource() } });
      await openMap(shut, 'pf');
      const before = await tierOf(shut);
      await openMap(shut, FAKE.SHUT);
      check(`切り替え: 鬼ハードの無い国では ふつう ${FAKE.SHUT}`, before === 'oni' && await tierOf(shut) === 'stage', before);
      await openMap(shut, 'pf');
      check('切り替え: 鬼ハードの無い国から 森へ戻ると 鬼ハード', await tierOf(shut) === 'oni');
      await shut.close();
    }
    await openMap(p, 'pf');
    check('切り替え: 森へ戻ると 鬼ハード', await tierOf(p) === 'oni');
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf', trial: true }));
    check('ちからだめしの案内は ふつうの地図', await tierOf(p) === 'stage');
    await openMap(p, 'pf');
    await p.page.locator('.adv-square[data-stage="1"] button').click();
    await p.page.locator('dialog').getByRole('button', { name: 'はじめる' }).click();
    await waitView(p, 'play');
    check('鬼ハードの窓: はじめる の行き先', same(await p.page.evaluate(() => window.played), [{ mode: 'oni', land: 'pf', stage: 1 }]), await p.page.evaluate(() => window.played));
    await p.page.evaluate(() => window.ADV_APP.startOver());
    check('切り替え: 最初からにすると消える', await p.page.evaluate(() => localStorage.getItem('advcfg_tier')) === null);
    await openMap(p, 'pf');
    check('切り替え: 最初からの後は ふつう', await tierOf(p) === 'stage');
    check('切り替え（開）: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 「おもて｜うら」と、えらぶ窓の動き */
  const TOP = ['stage', 'ura'].flatMap(mode => Array.from({ length: 8 }, (_, i) => [mode, 'pf', i + 1])).concat([['oni', 'pf', 1], ['oni', 'pf', 2]]);   // 森は、神ハードと裏（ハード）まで開いた
  const kept = p => p.page.evaluate(() => localStorage.getItem('advcfg_tier')), focused = p => p.page.evaluate(() => document.activeElement.className), windows = p => p.page.locator('dialog[open]').count();
  const side = (p, name) => p.page.locator('.adv-side', { hasText: name }), sideNow = p => p.page.locator('.adv-side[aria-pressed="true"]').textContent();
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...TOP) }, reduced: true });
    await openMap(p, 'pf');
    await side(p, 'うら').click();
    check('うら: ふつうの地図からは 裏（ふつう）の地図になり、押した切り替えにフォーカスが残る', await tierOf(p) === 'lapPlain' && await sideNow(p) === 'うら' && await kept(p) === 'lapPlain' && await focused(p) === 'adv-side');
    check('うら: 読み上げ', await p.page.waitForFunction(() => document.getElementById('adv-say').textContent === '裏（ふつう）の 地図', null, { timeout: 3000 }).then(() => true, () => false));
    await side(p, 'うら').click();
    check('うら: もう一度押しても変わらない', await tierOf(p) === 'lapPlain' && await kept(p) === 'lapPlain');
    await reload(p);
    check('うら: 読み直しても同じ遊び方・同じ側', await tierOf(p) === 'lapPlain' && await sideNow(p) === 'うら');
    await side(p, 'おもて').click();
    check('おもて: 前に見ていた物が分からない時は、裏の元の遊び方へ（裏（ふつう）→ ふつう）', await tierOf(p) === 'stage' && await sideNow(p) === 'おもて' && await kept(p) === null && await focused(p) === 'adv-side');
    await switchTier(p.page, 'ura');
    await side(p, 'うら').click();
    check('うら: ハードの地図からは 裏（ハード）', await tierOf(p) === 'lap2' && await kept(p) === 'lap2');
    await reload(p);
    await side(p, 'おもて').click();
    check('おもて: 前に見ていた物が分からない時は、裏の元の遊び方へ（裏（ハード）→ ハード）', await tierOf(p) === 'ura' && await sideNow(p) === 'おもて' && await kept(p) === 'ura' && await focused(p) === 'adv-side');
    await switchTier(p.page, 'oni');
    await side(p, 'おもて').click();
    check('おもて: もう一度押しても変わらない', await tierOf(p) === 'oni' && await kept(p) === 'oni');
    await side(p, 'うら').click();
    check('うら: 鬼ハードの地図からは 裏（鬼ハード）', await tierOf(p) === 'lapOni' && await kept(p) === 'lapOni');
    await side(p, 'おもて').click();
    check('おもて: うらへ移る前に見ていた遊び方へ戻る', await tierOf(p) === 'oni' && await kept(p) === 'oni');
    await switchTier(p.page, 'kami');
    await side(p, 'うら').click();
    check('うら: 元の遊び方が合う裏の無い 神ハードの地図からは 裏（ハード）', await tierOf(p) === 'lap2');
    await openMap(p, 'mul');
    check('おもて: 裏が閉じている国では ふつうの地図・覚えた値は残る', await tierOf(p) === 'stage' && await kept(p) === 'lap2');
    await openMap(p, 'pf');
    check('おもて: 森へ戻ると裏のまま', await tierOf(p) === 'lap2');
    // ちからだめしの地図からの切り替え
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf', trial: true }));
    check('ちからだめしの地図: 表の ふつう', await tierOf(p) === 'stage' && await sideNow(p) === 'おもて');
    await switchTier(p.page, 'oni');
    check('ちからだめしの地図: 窓から切り替えられる', await tierOf(p) === 'oni' && !/ちからだめし/.test(await wordsOf(p, '.adv-map-about')));
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf', trial: true }));
    await side(p, 'うら').click();
    check('ちからだめしの地図: うらへ移れる（ふつうの裏）', await tierOf(p) === 'lapPlain');
    check('おもて・うら: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  // 裏（鬼ハード）がまだ閉じている時（鬼ハードを1面もクリアしていない）の、鬼ハードの地図の「うら」
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...TOP.filter(([mode]) => mode !== 'oni')) }, reduced: true });
    await openMap(p, 'pf');
    await switchTier(p.page, 'oni');
    await side(p, 'うら').click();
    check('うら: 裏（鬼ハード）が閉じている時は、鬼ハードの地図から 裏（ハード）', await tierOf(p) === 'lap2');
    check('うら: 閉じている 裏（鬼ハード）を窓で押すと、次にクリアする所を言う', await switchTier(p.page, 'lapOni') === '裏（鬼ハード）は 鬼ハードの ステージ1を クリアすると ひらくよ' && await tierOf(p) === 'lap2');
    check('うら（閉じた 裏（鬼ハード））: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  // 裏だけ開いていて、ハードは閉じた国（前から裏を1回遊んでいた記録）の「おもて」
  {
    const now = Date.now() - 86400000, tried = STATE.applyEvent(JSON.parse(hardRecord()), { eid: 'try', type: 'runEnd', mode: 'lap2', land: 'dl', stage: 1, cleared: false, stars: 0, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
    const p = await open('', { storage: { adv_state_v1: JSON.stringify(tried), advcfg_tier: 'lap2' }, reduced: true });
    await openMap(p, 'dl');
    check('裏だけ開いた国: 裏の地図', await tierOf(p) === 'lap2');
    await side(p, 'おもて').click();
    check('裏だけ開いた国: 「おもて」は ふつうへ', await tierOf(p) === 'stage' && await kept(p) === null);
    await p.close();
  }
  // 閉じている「うら」・覚えた遊び方がこの国に無い時・今の行の再押し
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...ONI), advcfg_tier: 'oni' }, reduced: true });
    await openMap(p, 'mul');
    const at = await tierState(p.page);
    check('覚えた遊び方が無い国: 窓の「いま」は ふつう', at.now === 'stage' && at.list.filter(x => x.current).map(x => x.mode).join() === 'stage', at);
    await openPicker(p.page);
    await p.page.locator('.adv-way-row[aria-current]').click();
    check('今の行を押す: 窓を閉じるだけで、覚えた値は残る', await windows(p) === 0 && await tierOf(p) === 'stage' && await kept(p) === 'oni' && /adv-way/.test(await focused(p)));
    await side(p, 'おもて').click();
    await side(p, 'うら').click({ force: true });
    check('閉じている「うら」: 移らず、文が出て、覚えた値は残る', await tierOf(p) === 'stage' && await wordsOf(p, '.adv-toast') === '裏（ハード）は ハードの ボスを クリアすると ひらくよ' && await kept(p) === 'oni');
    await openMap(p, 'pf');
    check('森へ戻ると 覚えた 鬼ハード', await tierOf(p) === 'oni');
    await p.close();
  }
  // 端末に覚えた遊び方の値。立ち上げた直後の、側と「いま」の行
  for (const [name, value, block, mode] of [['「stage」の文字そのもの', 'stage', [], 'stage'], ['神', 'kami', [], 'kami'], ['絶対神', 'zkami', [], 'zkami'], ['神・部品が読めない', 'kami', ['adventure-kami.js'], 'stage'], ['絶対神・部品が読めない', 'zkami', ['adventure-kami.js'], 'stage']]) {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...TOP, ['kami', 'pf', 1], ['kami', 'pf', 2]), advcfg_tier: value }, block, reduced: true });
    await openMap(p, 'pf');
    const at = await tierState(p.page);
    check(`覚えた値 ${name}: 開いた直後の側と「いま」の行`, await tierOf(p) === mode && at.now === mode && at.side === 'おもて' && at.list.filter(x => x.current).map(x => x.mode).join() === mode, at);
    check(`覚えた値 ${name}: 開いただけでは変わらない・エラー0`, await kept(p) === value && p.log.errors.length === 0, [await kept(p), p.log.errors]);
    await p.close();
  }
  // 窓の開け閉め・フォーカス・Tab
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...ONI) }, reduced: true });
    await openMap(p, 'pf');
    await switchTier(p.page, 'ura');
    check('窓から切り替えた後: フォーカスは「あそびかた」のボタン', /adv-way/.test(await focused(p)));
    await openPicker(p.page);
    check('窓: 名前と、最初のフォーカス', await p.page.getByRole('dialog', { name: 'どの あそびかたに する？' }).count() === 1 && await p.page.evaluate(() => document.activeElement.dataset.tier) === 'ura' && /adv-way-row/.test(await focused(p)));
    await checkPage(p, '窓');
    const stops = [];
    for (let i = 0; i < 16; i++) { await p.page.keyboard.press(i < 10 ? 'Tab' : 'Shift+Tab'); stops.push(await p.page.evaluate(() => { const e = document.activeElement; return e === document.body || e.closest('dialog') ? '' : e.className; })); }
    check('窓: Tab で外の部品へ出ない', stops.every(x => x === ''), stops);
    for (const [how, shutIt] of [['Esc', () => p.page.keyboard.press('Escape')], ['とじる', () => p.page.locator('dialog').getByRole('button', { name: 'とじる' }).click()], ['窓の外', () => p.page.mouse.click(5, 5)]]) {
      if (!await windows(p)) await openPicker(p.page);
      await shutIt();
      check(`窓: ${how}で閉じ、ボタンへ戻り、遊び方は変わらない`, await windows(p) === 0 && /adv-way/.test(await focused(p)) && await tierOf(p) === 'ura');
    }
    // 閉じている行の文は、窓の中に出る（窓の外の知らせは、幕の下にかくれる）
    await openPicker(p.page);
    await p.page.locator('.adv-way-row[data-tier="zkami"]').click({ force: true });
    check('窓: 閉じている行を押すと、窓の中に文が出て、窓は開いたまま', await windows(p) === 1 && await p.page.locator('dialog [role="status"]').textContent() === '絶対神ハードは 神ハードの ステージ2を クリアすると ひらくよ' && await p.page.locator('.adv-toast').count() === 0 && await tierOf(p) === 'ura');
    check('窓: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  // うら側にいる時の「あたらしい」は、「おもて」に付く
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...TOP) }, reduced: true });
    await openMap(p, 'pf');
    const front = await tierState(p.page);
    check('あたらしい: 表では「あそびかた」のボタンと、窓の神ハードの行。「うら」にも付く（裏（ふつう）と 裏（鬼ハード）を まだ開いていない）', front.mark && front.other.fresh && front.list.filter(x => x.fresh).map(x => x.mode).join() === 'kami', front);
    await checkPage(p, 'あたらしいの印がある地図');
    await side(p, 'うら').click();
    const back = await tierState(p.page);
    check('あたらしい: 裏（ふつう）を開いた後の裏では、「おもて」と、ボタンと 裏（鬼ハード）の行', back.mark && back.other.fresh && back.list.filter(x => x.fresh).map(x => x.mode).join() === 'lapOni', back);
    await switchTier(p.page, 'lapOni');
    const opened = await tierState(p.page);
    check('あたらしい: 裏を全部開いたら、「おもて」だけ', !opened.mark && opened.other.fresh && !opened.list.some(x => x.fresh), opened);
    await switchTier(p.page, 'kami');
    const seen = await tierState(p.page);
    check('あたらしい: 開いたら、どこからも消える', !seen.mark && !seen.other.fresh && !seen.list.some(x => x.fresh), seen);
    await p.close();
  }
  // 「あたらしい」は国ごと。鍵 advcfg_new_lands は {遊び方: [見た国…]}。前の版の鍵（遊び方ごとの 'seen'）は、はじめの1回だけ国ごとに読み替える
  {
    const NEW = 'advcfg_new_lands', ALL_SEEN = { advcfg_lapplain_new: 'seen', advcfg_laponi_new: 'seen' };
    const boss = (land, oni = 0) => [...['stage', 'ura'].flatMap(mode => Array.from({ length: 8 }, (_, i) => [mode, land, i + 1])), ...Array.from({ length: oni }, (_, i) => ['oni', land, i + 1])];
    const start = (list, storage) => open('', { storage: { adv_state_v1: hardRecord(...list), ...storage }, reduced: true });
    const at = async (p, land) => { await openMap(p, land); return tierState(p.page); };
    const marks = seen => [...(seen.mark ? ['ボタン'] : []), ...(seen.other.fresh ? [seen.other.name] : []), ...seen.list.filter(x => x.fresh).map(x => x.mode)].join();
    const kept = p => p.page.evaluate(k => localStorage.getItem(k), NEW);
    const finish = async (name, p) => { check(`あたらしい ${name}: エラー0`, p.log.errors.length === 0, p.log.errors); await p.close(); };
    {   // ほかの国を見た後でも、まだ見ていない国では出る。見た国には出ない
      const p = await start([...boss('pf'), ...boss('kj')], { advcfg_lapplain_new: 'seen', [NEW]: '{"lapPlain":["pf"]}' });
      const pf = await at(p, 'pf'), kj = await at(p, 'kj');
      check('あたらしい 国ごと: 見た国は0・まだの国は「うら」に出る', !pf.other.fresh && kj.other.fresh, [marks(pf), marks(kj)]);
      await switchTier(p.page, 'lapPlain');
      const opened = await tierState(p.page), back = await at(p, 'pf');
      check('あたらしい 国ごと: 開くと消え、前に見た国は0のまま', !opened.mark && !opened.list.some(x => x.fresh) && !back.list.some(x => x.mode === 'lapPlain' && x.fresh), [marks(opened), marks(back)]);
      await reload(p);
      const again = await at(p, 'kj');
      check('あたらしい 国ごと: 読み直しても出ない', !again.mark && !again.list.some(x => x.fresh), marks(again));
      await finish('国ごと', p);
    }
    {   // 裏のまま「ほかの国」で移っても、着いた地図で消える
      const p = await start([...boss('pf'), ...boss('kj')], { advcfg_tier: 'lapPlain' });
      await openMap(p, 'pf');
      await p.page.getByRole('button', { name: 'ことわざの里へ' }).click();
      const seen = await tierState(p.page);
      check('あたらしい ほかの国へ移る: 着いた時点で「あそびかた」に印が無い', seen.now === 'lapPlain' && !seen.mark && !seen.list.some(x => x.fresh), marks(seen));
      check('あたらしい ほかの国へ移る: 両方の国を見た事になる', JSON.parse(await kept(p)).lapPlain.join() === 'pf,kj', await kept(p));
      await finish('ほかの国へ移る', p);
    }
    {   // 前の版の鍵だけがある端末: いま開いている国には、もう1度出さない。読み直しても同じ。その後に開いた国では出る
      const p = await start([...boss('pf', 1), ...boss('mul')], ALL_SEEN), backs = async () => { const out = []; for (const land of ['pf', 'mul']) out.push(land, (await at(p, land)).other.fresh); await switchTier(p.page, 'lap2'); const mul = await tierState(p.page); return [...out, mul.list.filter(x => ['lapPlain', 'lapOni'].includes(x.mode) && x.fresh).length].join(); };
      check('あたらしい 前の版の鍵: 開いている国には出ない', await backs() === 'pf,false,mul,false,0');
      await reload(p);
      await openMap(p, 'mul'); await switchTier(p.page, 'stage');
      check('あたらしい 前の版の鍵: 読み直しても出ない', await backs() === 'pf,false,mul,false,0');
      await switchTier(p.page, 'stage');
      await p.page.evaluate(list => list.forEach(([mode, land, stage], i) => window.ADV_APP.commit({ type: 'runEnd', eid: 'late:' + i, mode, land, stage, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 })), boss('dl'));
      await reload(p);
      const dl = await at(p, 'dl');
      check('あたらしい 前の版の鍵: 読み替えて読み直した後に開いた国では、出る', dl.other.fresh, marks(dl));
      await finish('前の版の鍵', p);
    }
    {   // 前の版の鍵だけがある端末で、開いている物を もう全部遊んでいる子: 読み替えは最初の地図で済み、その後に開いた国では出る
      const p = await start([...boss('pf'), ['lapPlain', 'pf', 1], ...upTo('stage', 'kj', 8), ...upTo('ura', 'kj', 7)], { advcfg_lapplain_new: 'seen' });
      await openMap(p, 'pf');
      check('あたらしい 前の版の鍵・遊んだ後: 最初の地図で、開いている国だけを読み替える', await kept(p) === '{"lapPlain":["pf"]}', await kept(p));
      await p.page.evaluate(() => window.ADV_APP.commit({ type: 'runEnd', eid: 'late:boss', mode: 'ura', land: 'kj', stage: 8, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 }));
      await reload(p);
      const kj = await at(p, 'kj');
      check('あたらしい 前の版の鍵・遊んだ後: その後に開いた国では、出る', kj.other.fresh, marks(kj));
      await finish('前の版の鍵・遊んだ後', p);
    }
    {   // 鬼ハードの印は、印を足す前から遊べた森では出ない。森の裏（鬼ハード）の印は、今までどおり
      const p = await start([...boss('pf', 0)], { advcfg_lapplain_new: 'seen' }), before = await at(p, 'pf');
      check('あたらしい 森の鬼ハード: まだ遊んでいなくても出ない', marks(before) === '' && before.list.some(x => x.mode === 'oni' && !x.locked), marks(before));
      await finish('森の鬼ハード', p);
      const q = await start([...boss('pf', 1)], { advcfg_lapplain_new: 'seen' }), after = await at(q, 'pf');
      check('あたらしい 森の裏（鬼ハード）: 開いたら「うら」に出る', marks(after) === 'うら', marks(after));
      await finish('森の裏（鬼ハード）', q);
    }
    const rest = OPEN_LANDS.oni.filter(land => land !== 'pf');
    {   // 森のほかの国の鬼ハード: 配った時に もう開いている子にも、国ごとに1回出る。地図を開くと消え、読み直しても出ない
      const p = await start(rest.flatMap(land => [...upTo('stage', land, 2), ...upTo('ura', land, 2)]), {});
      for (const land of rest) {
        await openMap(p, land); await switchTier(p.page, 'stage');
        const seen = await at(p, land);
        check(`あたらしい 鬼ハード ${land}: 「あそびかた」のボタンと、窓の行に出る`, marks(seen) === 'ボタン,oni', marks(seen));
        await switchTier(p.page, 'oni');
        const opened = await tierState(p.page);
        await reload(p);
        const again = await at(p, land);
        await switchTier(p.page, 'stage');
        const front = await tierState(p.page);
        check(`あたらしい 鬼ハード ${land}: 開くと消え、読み直しても出ない`, [opened, again, front].map(marks).join('') === '' && opened.now === 'oni' && again.now === 'oni', [opened, again, front].map(marks));
      }
      await finish('鬼ハード', p);
    }
    for (const land of OPEN_LANDS.lapOni.filter(l => l !== 'pf')) {   // 森の裏（鬼ハード）を見た子に、別の国の分が出る
      const list = [...boss('pf', 1), ...boss(land, 1)], p = await start(list, { ...ALL_SEEN, [NEW]: JSON.stringify({ lapPlain: CORE.LANDS, lapOni: ['pf'] }) });
      const pf = await at(p, 'pf'), mine = await at(p, land);
      await switchTier(p.page, 'lapOni');
      const opened = await tierState(p.page), back = await at(p, 'pf');
      check(`あたらしい 裏（鬼ハード） ${land}: 森で見た子にも、この国では出て、開くと消える。森は0のまま`, [pf, mine, opened, back].map(marks).join('/') === '/うら//', [pf, mine, opened, back].map(marks));
      await finish(`裏（鬼ハード） ${land}`, p);
      const q = await start(list, { advcfg_lapplain_new: 'seen', advcfg_tier: 'lapOni' });
      await openMap(q, 'pf');
      await q.page.getByRole('button', { name: `${CORE.LAND_NAMES[land]}へ` }).click();
      const moved = await tierState(q.page);
      check(`あたらしい 裏（鬼ハード） ${land}: 「ほかの国」で移って着いた時点で、印が無い`, moved.now === 'lapOni' && marks(moved) === '', marks(moved));
      await finish(`裏（鬼ハード） ${land} へ移る`, q);
      // 前の版の鍵だけがある端末では、もう開いている 裏（ふつう）・裏（鬼ハード）に、もう1度出さない
      const r = await start(list, ALL_SEEN), seen = [];
      for (const again of [false, true]) { if (again) await reload(r); for (const l of ['pf', land]) seen.push(marks(await at(r, l))); }
      check(`あたらしい 前の版の鍵 ${land}: 裏（ふつう）・裏（鬼ハード）に もう1度出ない。読み直しても同じ`, seen.join('') === '', seen);
      await finish(`前の版の鍵 ${land}`, r);
    }
    for (const bad of ['{', '3', '"seen"', 'null', '[]', '{"lapPlain":"pf","lapOni":{"pf":1}}', '{"lapPlain":["x","constructor"]}']) {
      const p = await start(boss('pf'), { [NEW]: bad }), seen = await at(p, 'pf');
      check(`あたらしい こわれた値 ${bad}: 地図が開き、まだ見ていない印が出る`, seen.other.fresh, marks(seen));
      await finish(`こわれた値 ${bad}`, p);
    }
    {   // 端末に書けない時も、開いている間は2度出ない。最初からにすると、国ごとの鍵も消える
      const p = await start(boss('pf'), {});
      await p.page.evaluate(() => { const set = Storage.prototype.setItem; window.canWrite = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = () => { throw new Error('いっぱい'); }; });
      await openMap(p, 'pf');
      await switchTier(p.page, 'lapPlain'); await switchTier(p.page, 'stage');
      const seen = await tierState(p.page);
      check('あたらしい 書けない端末: 開いている間は2度出ない', !seen.other.fresh && await kept(p) === null, marks(seen));
      await p.page.evaluate(() => window.canWrite());
      await switchTier(p.page, 'lap2'); await openMap(p, 'pf'); await switchTier(p.page, 'lapPlain');
      await reload(p);
      await openMap(p, 'pf'); await switchTier(p.page, 'lapPlain');
      check('あたらしい 最初から: 消す前は、見た国が端末にある', JSON.parse(await kept(p)).lapPlain.join() === 'pf', await kept(p));
      await p.page.evaluate(() => window.ADV_APP.startOver());
      check('あたらしい 最初から: 国ごとの鍵も消え、印がまた出る', await kept(p) === null && (await at(p, 'pf')).other.fresh, await kept(p));
      await finish('書けない端末・最初から', p);
    }
  }
  // 見本では、切り替えても端末に書かない・読まない
  {
    // 始めの値（鬼）と ちがう遊び方で終える。書いてしまうと、値が変わって分かる
    for (const [scene, ...path] of [['map-ura', 'stage', 'oni', 'ura'], ['map-kami', 'stage', 'kami']]) {
      const p = await open(`#demo=${scene}&still=1`, { storage: { pf_x: '1', advcfg_tier: 'oni' } }), end = path[path.length - 1], stored = () => p.page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
      for (const mode of path) {
        await switchTier(p.page, mode);
        check(`見本 ${scene}: ${mode} へ切り替えても、端末の物は前のまま（「あたらしい」の印も書かない）`, await tierOf(p) === mode && await stored() === '[["advcfg_tier","oni"],["pf_x","1"]]', [end, await stored()]);
      }
      await p.close();
    }
  }
  // 窓の大きさ。窓が画面に入り、「とじる」が見えて押せて、どの行も送れば「とじる」の上に出る
  for (const [record, list, mode] of [['何もしていない', [], 'stage'], ['全部開いた', [...TOP, ['kami', 'pf', 1], ['kami', 'pf', 2]], 'kami']]) for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 320, height: 480 }, { width: 390, height: 640, fontScale: 2 }, { width: 320, height: 480, fontScale: 2 }]) {
    const at = `窓の大きさ ${record} ${size.width}×${size.height}${size.fontScale ? ' 文字200%' : ''}`, p = await open('', { ...size, storage: { adv_state_v1: hardRecord(...list), advcfg_tier: mode }, reduced: true });
    await openMap(p, 'pf');
    await openPicker(p.page);
    // 開いた時に、見出しと「いま」の行が見える
    const seenAt = css => p.page.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return ![r.top + 3, r.bottom - 3].every(y => { const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), y); return hit && (e.contains(hit) || hit.contains(e)) && !hit.matches('dialog'); }); }).map(e => e.textContent), css);
    const lost = await seenAt('dialog h2, .adv-way-row[aria-current]');
    check(`${at}: 開いた時に、見出しと「いま」の行が見える`, lost.length === 0, lost);
    // 閉じている行を押して文が出ても、押した行は下の段に かくれない。最後は、いちばん上の行を押して終える（文が出て、下の段がいちばん高い時）
    if (record === '何もしていない') for (const mode of ['zkami', 'kami', 'oni', 'ura']) {
      await p.page.locator(`.adv-way-row[data-tier="${mode}"]`).click({ force: true });
      const gone = await seenAt(`.adv-way-row[data-tier="${mode}"] :is(.adv-way-name, .adv-way-lock)`);
      check(`${at}: 閉じている ${mode} を押した後も、その行の名前と条件が見える`, gone.length === 0, gone);
    }
    const seen = await p.page.evaluate(() => {
      const box = document.querySelector('dialog'), close = box.querySelector('.adv-dialog-acts .adv-btn'), b = box.getBoundingClientRect(), c = close.getBoundingClientRect(), hit = (x, y) => document.elementFromPoint(x, y);
      const top = hit(c.left + c.width / 2, c.top + c.height / 2), bad = [];
      for (const row of box.querySelectorAll('.adv-way-row')) {
        row.scrollIntoView({ block: 'center' });
        const r = row.getBoundingClientRect(), points = [r.top + 6, r.top + r.height / 2, r.bottom - 6].map(y => hit(r.left + r.width / 2, y));
        if (r.height < 44 || !points.every(e => e && row.contains(e)) || row.scrollWidth > row.clientWidth + 1) bad.push([row.dataset.tier || 'stage', Math.round(r.top), Math.round(r.bottom)]);
      }
      return { inside: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth && box.scrollWidth <= box.clientWidth, close: close.contains(top) && c.height >= 44 && c.bottom <= innerHeight, bad };
    });
    check(`${at}: 窓が画面の中・横に送らない`, seen.inside, seen);
    check(`${at}: 「とじる」が見えて押せる`, seen.close, seen);
    check(`${at}: どの行も、送れば全部見えて押せる`, seen.bad.length === 0, seen.bad);
    await p.page.locator('dialog').getByRole('button', { name: 'とじる' }).click();
    check(`${at}: 「とじる」で閉じる`, await windows(p) === 0);
    await checkPage(p, `${at} の地図`);
    await p.close();
  }
  // よるの色・ふりがな無し。字と地の差は 4.5 以上
  for (const sky of ['day', 'night']) for (const furigana of [true, false]) for (const mode of ['stage', 'ura', 'oni', 'kami', 'lap2', 'lapPlain', 'lapOni']) {
    const at = `色 ${sky} ${mode} ふりがな${furigana ? 'あり' : 'なし'}`, state = JSON.parse(hardRecord(...TOP));
    Object.assign(state.settings, { sky, furigana });
    const p = await open('', { width: 320, height: 844, storage: { adv_state_v1: JSON.stringify(state), advcfg_tier: mode }, reduced: true });
    await openMap(p, 'pf');
    await checkPage(p, `${at} 地図`);
    const faint = css => p.page.evaluate(sel => {
      const rgb = c => c.match(/[\d.]+/g).map(Number), light = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ground = e => { for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.length < 4 || c[3] === 1) return c; } return [255, 255, 255]; };
      return [...document.querySelectorAll(sel)].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())).map(e => { const [a, b] = [light(rgb(getComputedStyle(e).color)), light(ground(e))].sort((x, y) => y - x); return [e.className || e.tagName, e.textContent.slice(0, 12), Math.round((a + 0.05) / (b + 0.05) * 10) / 10]; }).filter(x => x[2] < 4.5);
    }, css);
    const map = await faint('.adv-tiers *');
    check(`${at}: 地図の切り替えの字が読める`, map.length === 0, map);
    await openPicker(p.page);
    await checkPage(p, `${at} 窓`);
    const box = await faint('dialog *');
    check(`${at}: 窓の字が読める`, box.length === 0, box);
    await p.close();
  }
  // 低い画面: 次に押すマスが送らずに見えて、「いまここ」が切り替えのボタンに重ならず、国のひとこと（裏のしばり・ちからだめしの説明）も出ている
  // 320×454 のボスの面のうち、説明が2行になる物（ちからだめし・森の裏）だけは、前の版でも画面に入らない高さなので、マスを見ない
  const LOW = [TINY, { width: 320, height: 501 }, { width: 320, height: 529 }, { width: 320, height: 547 }, { width: 360, height: 500 }, { width: 390, height: 500 }];
  for (const size of LOW) for (const [land, mode, trial] of [['pf', 'stage'], ['mul', 'stage'], ['dl', 'stage'], ['kj', 'stage'], ['pf', 'stage', true], ['pf', 'ura'], ['pf', 'kami'], ['pf', 'lap2'], ['pf', 'lapPlain']]) for (const next of [7, 8]) {
    const list = mode === 'stage' ? upTo('stage', land, next - 1) : [...upTo('stage', 'pf', 8), ...upTo('ura', 'pf', mode === 'ura' ? next - 1 : 8), ['oni', 'pf', 1], ['oni', 'pf', 2], ...(['kami', 'lap2', 'lapPlain'].includes(mode) ? upTo(mode, 'pf', next - 1) : [])];
    const at = `低い画面 ${size.width}×${size.height} ${land} ${trial ? 'ちからだめし' : mode} ${next}面`, p = await open('', { ...size, storage: { adv_state_v1: hardRecord(...list), advcfg_tier: mode, advcfg_kami_new: 'seen' }, reduced: true });
    await p.page.evaluate(([l, t]) => window.ADV_APP.go('map', { land: l, trial: t }), [land, Boolean(trial)]);
    const top = await inView(p.page, [...TIER_PARTS, '.adv-here-text', '.adv-map-about']);
    check(`${at}: 切り替え・「いまここ」・ひとことが1画面に入る`, top.length === 0, top);
    if (size !== TINY || next === 7 || !(trial || ['lap2', 'lapPlain'].includes(mode))) {
      const out = await inView(p.page, [`.adv-square[data-stage="${next}"] [data-next]`]);
      check(`${at}: 次のマスが1画面に入る`, out.length === 0, out);
    }
    const gap = await p.page.evaluate(() => Math.round(document.querySelector('.adv-here').getBoundingClientRect().top - Math.max(...[...document.querySelectorAll('.adv-way, .adv-side')].map(e => e.getBoundingClientRect().bottom))));
    check(`${at}: 「いまここ」が切り替えに重ならない`, gap >= 0, gap);
    await p.close();
  }
  // 切り替えを作り直す前の版（6ad606d の画面）で最初の画面に入っていた「次のマス」は、今も入る。前の版は、その場で git から読んで同じ記録で開く
  {
    const OLD = '6ad606d780ef191055a7ccb42f3bf6c9fab51db0', swap = {}, GONE = [];
    for (const file of ['adventure.html', 'adventure.css', 'adventure-app.js']) {
      const r = spawnSync('git', ['show', `${OLD}:${file}`], { cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 24 });
      if (r.error) throw new Error(`git が動きません: ${r.error.message}`);
      if (r.status === 0) swap[file] = r.stdout; else GONE.push(file);
    }
    // 幅375〜430 は、高さ640 以下だけ題のまわりを詰めている
    const NARROW = [320, 328, 329, 337, 359, 360, 374].flatMap(width => [454, 500, 501, 567, 568, 580, 600, 640, 667, 740, 760, 800].map(height => [width, height])), SCREENS = [...NARROW, ...[375, 390, 393, 412, 430].flatMap(width => [454, 480, 568, 580, 590, 600, 620, 640].map(height => [width, height]))];
    const bottoms = async (opts, land, trial) => {
      const p = await open('', opts), out = [];
      await p.page.evaluate(([l, t]) => window.ADV_APP.go('map', { land: l, trial: t }), [land, Boolean(trial)]);
      for (const [width, height] of SCREENS) {
        await p.page.setViewportSize({ width, height });
        out.push(await p.page.evaluate(() => { scrollTo(0, 0); return document.querySelector('[data-next]').getBoundingClientRect().bottom; }));
      }
      const isNew = await p.page.locator('.adv-way').count() === 1;
      await p.close();
      return { out, isNew };
    };
    if (GONE.length) process.stdout.write(`前の版の地図と見比べる確かめ: 前の版が git に無いので 未実施（${GONE.join('・')}）\n`);
    else for (const [land, mode, trial] of [['pf', 'stage'], ['mul', 'stage'], ['dl', 'stage'], ['kj', 'stage'], ['mul', 'stage', true], ['pf', 'ura'], ['pf', 'oni'], ['pf', 'kami'], ['pf', 'lap2'], ['kj', 'lap2']]) for (const next of [1, 4, 7, 8]) {
      const upto = m => upTo(m, land, m === mode ? next - 1 : 8), list = mode === 'stage' ? upto('stage') : [...upto('stage'), ...upto('ura'), ...(land === 'pf' ? upTo('oni', 'pf', mode === 'oni' ? next - 1 : 2) : []), ...(['kami', 'lap2'].includes(mode) ? upto(mode) : [])];
      const opts = { width: 360, height: 640, storage: { adv_state_v1: hardRecord(...list), advcfg_tier: mode, advcfg_kami_new: 'seen' }, reduced: true }, at = `前の版と同じマスが入る ${land} ${trial ? 'ちからだめし' : mode} ${next}面`;
      const was = await bottoms({ ...opts, swap }, land, trial), now = await bottoms(opts, land, trial);
      check(`${at}: 前の版と今の版を開いている`, !was.isNew && now.isNew);
      const lost = SCREENS.map(([w, h], i) => [`${w}×${h}`, Math.round(was.out[i]), Math.round(now.out[i]), was.out[i] <= h + 1 && now.out[i] > h + 1]).filter(x => x[3]);
      check(`${at}: 切れた大きさ0`, lost.length === 0, lost);
    }
  }
  // 裏（鬼ハード）の鍵の1行は、細い画面では出さない（2行になり、地図が下がって次のマスが切れる）。1行がある記録（鬼ハード0面）と無い記録（1面）で、次のマスの下のはしが同じ。森は、神ハードの鍵の文が先に出るので、どちらの記録でも1行は同じ
  {
    const SCREENS = [320, 337, 360, 375, 390, 430, 431, 500, 559].flatMap(width => [454, 568, 640, 800].map(height => [width, height])), follow = 'ステージ1を クリアすると 裏（鬼ハード）が ひらくよ';
    const seen = Object.fromEntries(Object.keys(OPEN_LANDS).map(mode => [mode, CORE.LANDS])), marked = JSON.stringify(seen);   // 印の有無で高さが変わらないように、どちらの記録でも「見た」にする
    const visit = async (land, next, oni, width, swap = {}) => {
      const p = await open('', { swap, width, height: 800, storage: { adv_state_v1: hardRecord(...upTo('stage', land, 8), ...upTo('ura', land, 8), ...upTo('oni', land, oni), ...upTo('lap2', land, next - 1)), advcfg_tier: 'lap2', advcfg_new_lands: marked }, reduced: true });
      await openMap(p, land);
      return p;
    };
    for (const land of OPEN_LANDS.lapOni) {
      for (const next of [1, 4, 7, 8]) {
        const bottoms = [];
        for (const oni of [0, 1]) {   // 窓どうしで保存を分け合うので、1つずつ開く
          const p = await visit(land, next, oni, 320), out = [];
          for (const [width, height] of SCREENS) { await p.page.setViewportSize({ width, height }); out.push(await p.page.evaluate(() => { scrollTo(0, 0); return document.querySelector('[data-next]').getBoundingClientRect().bottom; })); }
          await p.close();
          bottoms.push(out);
        }
        const [with1, without] = bottoms;
        const moved = SCREENS.map(([w, h], i) => [`${w}×${h}`, Math.round(with1[i]), Math.round(without[i])]).filter((x, i) => Math.abs(with1[i] - without[i]) > 1);
        check(`鍵の1行と次のマス ${land} ${next}面: 1行がある記録でも、マスが下がらない`, moved.length === 0, moved);
      }
    }
    {   // 神ハードの無い国では、裏（鬼ハード）が 閉じている最初の1つ。里の神ハードを閉じた部品で見る（fake-lands.js）
      const land = FAKE.SHUT, swap = { 'adventure-core.js': FAKE.shutSource(['kami', 'zkami']) };
      for (const width of [560, 820]) {
        const p = await visit(land, 4, 0, width, swap), line = await p.page.locator('.adv-tiers-lock').evaluate(e => ({ shown: e.checkVisibility(), text: e.textContent, lines: e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight) }));
        check(`鍵の1行 ${land} 幅${width}: 出ていて、1行に収まる`, line.shown && line.text.includes(follow) && line.lines < 2, line);
        await p.close();
      }
      const p = await visit(land, 4, 0, 390, swap), sheet = await tierState(p.page), row = sheet.list.find(x => x.mode === 'lapOni');
      check(`鍵の1行 ${land} 幅390: 地図には出ず、窓の行に開く条件が出る`, !await p.page.locator('.adv-tiers-lock').isVisible() && row.locked && row.lock.includes(follow), row);
      await p.close();
      // ハードのボスがまだの時の1行は、細い画面でも今までどおり出る
      const early = await open('', { swap, width: 390, height: 800, storage: { adv_state_v1: hardRecord(...upTo('stage', land, 8), ...upTo('ura', land, 2), ...upTo('lap2', land, 1)) }, reduced: true });
      await openMap(early, land);
      check(`鍵の1行 ${land} 幅390: ハードのボスの前の1行は出る`, await early.page.locator('.adv-tiers-lock').isVisible());
      await early.close();
    }
  }
  // 1だんに並ぶ いちばん細い幅で、いちばん長い名前と、鍵つきの「うら」。名前・矢印・札がボタンの中で重ならない。「あたらしい」は札にも鍵の1行の字にも重ならない
  for (const width of [320, 328, 329, 338, 359, 360, 374, 375, 390]) for (const [mode, top] of [['zkami', 1], ['stage', 0]]) {   // どちらも「あたらしい」が付く記録（神を まだ見ていない。今 見ている遊び方の印は、地図を開くと消えるので、絶対神は その記録だけがある形で開く）
    const at = `切り替えの中 幅${width} ${mode}`, list = [...upTo('stage', 'pf', 8), ...upTo('ura', 'pf', 7), ['oni', 'pf', 1], ['oni', 'pf', 2], ...upTo('zkami', 'pf', top)];
    const p = await open('', { width, height: 700, storage: { adv_state_v1: hardRecord(...list), advcfg_tier: mode }, reduced: true });
    await openMap(p, 'pf');
    const seen = await p.page.evaluate(() => {
      const box = css => { const e = document.querySelector(css); return e ? e.getBoundingClientRect() : null; }, way = box('.adv-way'), name = box('.adv-way-name'), more = box('.adv-way-more'), tag = box('.adv-way-tag'), mark = box('.adv-way .adv-tier-new');
      const lock = document.createRange(); lock.selectNodeContents(document.querySelector('.adv-tiers-lock'));
      return { inside: name.right <= more.left && more.right <= way.right - 6, mark: mark ? mark.left >= tag.right && mark.top >= lock.getBoundingClientRect().bottom - 1 : null, numbers: [name.right, more.left, more.right, way.right, tag.right, mark && mark.left].map(x => Math.round(x)) };
    });
    check(`${at}: 名前と矢印がボタンの中`, seen.inside, seen);
    check(`${at}: 「あたらしい」が ほかの字に重ならない`, seen.mark === true, seen);
    await checkPage(p, at);
    await p.close();
  }

  // いちばん長い題（里）と 2けたの★が、細い画面でも1行に並ぶ
  for (const width of [328, 329, 335, 336, 337, 360]) {
    const p = await open('', { width, height: 700, storage: { adv_state_v1: hardRecord(...upTo('stage', 'kj', 7)) }, reduced: true });
    await openMap(p, 'kj');
    const lines = await p.page.locator('.adv-head h1').evaluate(e => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    check(`里の題 幅${width}: 1行`, lines < 1.5, lines);
    await p.close();
  }
  // まだ何も開いていない地図（はじめての子が見る形）と、ハードを見ていても「つぎへ」は ふつう
  for (const size of [{ width: 375, height: 812 }, TINY, { width: 320, height: 640, fontScale: 2 }]) {
    const p = await open('', { ...size, storage: { adv_state_v1: hardRecord() }, reduced: true });
    await openMap(p, 'pf');
    await checkPage(p, `切り替え（閉） ${size.width}×${size.height}${size.fontScale ? ' 文字200%' : ''}`);
    await p.close();
  }
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...URA), advcfg_tier: 'ura' }, reduced: true, init: STUB_PLAY });
    await p.page.locator('.adv-btn--main').first().click();
    await waitView(p, 'play');
    check('ハードを見ていても、ホームの主ボタンは ふつうのステージ', (await p.page.evaluate(() => window.played))[0].mode === 'stage', await p.page.evaluate(() => window.played));
    await p.close();
  }
  {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...URA) }, reduced: true });
    await openMap(p, 'pf');
    check('切り替え: 鬼ハードだけ鍵の時も、何がひらくかを言う', (await wordsOf(p, '.adv-tiers-lock')).includes(`ハードの ステージ${STATE.ONI_OPEN_AT}を クリアすると 鬼ハードが ひらくよ`), await wordsOf(p, '.adv-tiers-lock'));
    await p.close();
    const big = await open('', { width: 320, height: 640, fontScale: 2, storage: { adv_state_v1: hardRecord(...ONI, ['oni', 'pf', 1]) }, reduced: true });
    await checkPage(big, 'ホーム ハードと鬼ハードの★ 文字200%');
    const chips = await big.page.locator('.adv-land-tiers > span').evaluateAll(l => l.map(e => [e.textContent, Math.round(e.getBoundingClientRect().right), Math.round(e.closest('.adv-lands').getBoundingClientRect().right)]));
    check('ホーム ★の札 文字200%: 2つとも国の行の中', chips.length === 2 && chips.every(([, right, edge]) => right <= edge), chips);
    await big.close();
  }
  // 端末に残した値だけで決まる。知らない値・閉じている物は ふつうに戻す
  for (const [kept, list, want] of [['ura', URA, 'ura'], ['oni', URA, 'stage'], ['constructor', ONI, 'stage'], ['', ONI, 'stage']]) {
    const p = await open('', { storage: { adv_state_v1: hardRecord(...list), advcfg_tier: kept }, reduced: true });
    await openMap(p, 'pf');
    check(`切り替え: 残した値「${kept}」→ ${want}`, await tierOf(p) === want && p.log.errors.length === 0, [await tierOf(p), p.log.errors]);
    await p.close();
  }
  // 新しい知らせの札と帯が、全部止まらずに出る
  {
    const p = await open('#demo=home-rich', { reduced: true });
    const said = await p.page.evaluate(async () => {
      const list = [{ what: 'ura', land: 'dl' }, { what: 'uraStage', land: 'pf', stage: 8 }, { what: 'oni', land: 'pf' }, { what: 'oniStage', land: 'pf', stage: 3 }, { what: 'speedOni', rival: 2 }, { what: 'speedKami', rival: 2 }, { what: 'speedZettai', rival: 2 }].map(r => ({ type: 'unlock', ...r }));
      const out = [], big = [];
      for (const r of list) {
        const end = window.ADV_APP.celebrate([r]);
        await new Promise(f => setTimeout(f, 200));
        big.push(document.querySelectorAll('.adv-cel--big').length);
        out.push([...document.querySelectorAll('.adv-cel')].map(x => x.getAttribute('aria-label')).join());
        window.ADV_APP.go('home');
        await end;
      }
      return { out, big };
    }).then(r => { check('ハードの知らせ: 大きい札は、鬼ハードと 対戦の神・絶対神', r.big.join() === '0,0,1,0,0,1,1', r.big); return r.out; });
    const want = ['分配の塔の ハードが ひらいたよ', 'ハード ボスが ひらいたよ', '素因数の森の 鬼ハード', '鬼ハード ステージ3が ひらいたよ', '「鬼」が ひらいたよ', '「神」」が ひらいたよ', '「絶対神」」が ひらいたよ'];
    check('ハードの知らせ: 7つとも出る', want.every((w, i) => said[i].includes(w)) && !/undefined/.test(said.join()), said);
    check('ハードの知らせ: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  for (const size of [...SHORT, TINY]) for (const scene of ['map-ura', 'map-oni']) {
    const p = await open(`#demo=${scene}&still=1`, size);
    await checkPage(p, `${scene} ${size.width}×${size.height}`);
    const out = await inView(p.page, TIER_PARTS);
    check(`${scene} ${size.width}×${size.height}: 切り替えがスクロールなしで見える`, out.length === 0, out);
    await p.close();
  }
});
