// クラウド保存（adventure-sync.js）の、画面での動きの機械の確かめ。
//   node tests/sync-check.mjs
// 受け口は偽物。返事は本物の gas/adventure-sync.js の judge_ に決めさせる（シートの代わりに、ここの変数へ置く）。外へは通信しない。
// 合言葉と URL は架空の物。1台の端末は「そのまどの localStorage の中身」。2台目は、まどを閉じて中身を入れ直して開く（道具のプロファイルが1つのため）。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';
import { runChecks, SIZES } from './lib.mjs';

const require = createRequire(import.meta.url);
const STATE = require('../adventure-state.js'), CORE = require('../adventure-core.js');
const gas = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../gas/adventure-sync.js', import.meta.url), 'utf8') + ';this.api = { judge_, blank_ };', gas);

const TOKEN = 'kakuu-no-aikotoba-0123456789', PLACE = 'https://script.google.com/macros/s/KAKUU_no_basho-1/exec';
const linkOf = (u, t) => '#sync=' + Buffer.from(JSON.stringify({ u, t })).toString('base64url');
const LINK = linkOf(PLACE, TOKEN), CONFIG = JSON.stringify({ u: PLACE, t: TOKEN });
const block = ['adventure-play.js', 'adventure-speed-ui.js'];
const STUB = () => document.addEventListener('DOMContentLoaded', () => {
  const A = window.ADV_APP;
  if (!A) return;   // 中身を入れるためだけに開いたページ
  A.view('play', { enter(root) { root.append(A.h('h1', {}, 'たたかい')); } });
}, { capture: true, once: true });

const now = Date.now(), today = STATE.dayKey(now), DAY = 86400000;
const record = over => ({ ...STATE.newState(now - 9 * DAY, 'test'), name: 'ハル', onboarded: true, ...over });
// 遊んだ記録。n 回ぶんの経験値が入る。同じ start から作れば、多い方は少ない方の続きになる
function played(n, over) {
  let s = record(over);
  for (let i = 0; i < n; i++) s = STATE.applyEvent(s, { eid: `t:${i}`, type: 'runEnd', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 100, retry: 0, bonus: 0, total: 100 }, firstCount: 5, comboMax: 5, ms: 60000 }, now - DAY).state;
  return s;
}

const X = n => played(n).xp;   // その日のはじめのおまけも入るので、数を直に書かない

/* 偽の受け口。答える前に wait（Promise）を待つ。mode で、つながらない・HTML を返す・壊れている、を選ぶ */
function makeCloud() {
  const c = {
    cur: gas.api.blank_(), mode: 'ok', wait: null, asked: [],
    get state() { return c.cur.text ? JSON.parse(c.cur.text) : null; },
    async answer(route) {
      const body = JSON.parse(route.request().postData());
      c.asked.push({ ...body, method: route.request().method(), url: route.request().url() });
      if (c.wait) await c.wait;
      const headers = { 'access-control-allow-origin': '*' };
      if (c.mode === 'off') return route.abort();
      if (c.mode === 'html') return route.fulfill({ status: 200, headers, contentType: 'text/html', body: '<html>だめ</html>' });
      const r = gas.api.judge_(c.cur, body, TOKEN);
      if (r.next) c.cur = r.next;
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(r.out) });
    }
  };
  return c;
}

const viewOf = p => p.page.evaluate(() => document.documentElement.dataset.view || '');
const waitView = (p, name) => p.page.waitForFunction(n => document.documentElement.dataset.view === n, name, { timeout: 9000 });
const go = (p, name, params) => p.page.evaluate(([n, x]) => window.ADV_APP.go(n, x), [name, params]);
const stateOf = p => p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
const storageOf = p => p.page.evaluate(() => ({ ...localStorage }));
const prevs = p => p.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('adv_state_v1_prev_')).map(k => localStorage.getItem(k)));
const button = (p, name) => p.page.getByRole('button', { name, exact: true });
const inDialog = (p, name) => p.page.locator('dialog[open]').getByRole('button', { name, exact: true });
const panel = p => p.page.locator('.adv-sync');
const line = p => p.page.locator('.adv-sync > .adv-sync-state');
const saysState = (p, re) => p.page.waitForFunction(([s, f]) => new RegExp(s, f).test((document.querySelector('.adv-sync > .adv-sync-state') || {}).textContent || ''), [re.source, re.flags], { timeout: 9000 });
const bandText = (p, text) => p.page.locator('.adv-band', { hasText: text });
const toastText = (p, text) => p.page.locator('.adv-toast', { hasText: text });
const earn = p => p.page.evaluate(() => window.ADV_APP.commit({ type: 'runEnd', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 100, retry: 0, bonus: 0, total: 100 }, firstCount: 5, comboMax: 5, ms: 60000 }));
const SAVED = /^保存済み（\d+時\d\d分）$/;
const APART = 'ほかの たんまつの きろくと ちがうみたい。おうちの人に 見せてね', NEXT = 'ほかの たんまつの つづきから はじめるよ';
const untilTrue = async (fn, ms = 9000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await fn()) return true;
  return false;
};

await runChecks(async ({ open, check, checkPage, settled }) => {
  // 最初は必ず未設定で開き、受け口を差し替えてから、端末の中身を入れて開き直す
  async function device(cloud, storage, more) {
    const { hash = '', init, wait = true } = more || {};
    const p = await open('', { init: STUB, block });
    p.said = [];
    p.page.on('console', m => p.said.push(m.text()));
    await p.page.route('https://script.google.com/**', route => cloud.answer(route));
    // 本体を入れると、開いているまどが「入れかわった」と受け取るので、何も動かないページで入れる
    const home = p.page.url().replace(/#.*$/, '');
    await p.page.goto(new URL('/tests/serve.mjs', home).href);
    await p.page.evaluate(items => {
      localStorage.clear();
      for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
    }, storage);
    if (init) await p.page.addInitScript(init);
    await p.page.goto(home + hash);
    if (wait) await p.page.waitForFunction(() => document.documentElement.dataset.view, null, { timeout: 9000 });
    return p;
  }
  const linked = (state, more) => ({ adv_state_v1: JSON.stringify(state), advcfg_sync: CONFIG, ...more });
  const alone = state => ({ adv_state_v1: JSON.stringify(state) });
  // 合言葉と保存先が、画面の文字・入力欄・URL・console・エラーに出ていない
  async function hidden(p, name) {
    const found = await p.page.evaluate(() => [document.documentElement.outerHTML, location.href, document.title, ...[...document.querySelectorAll('input, textarea')].map(e => e.value), JSON.stringify(history.state)].join('\n'));
    const all = [found, ...p.said, ...p.log.errors.filter(e => !e.startsWith('読み込めない: '))].join('\n');   // 除いた物は、道具が通信の失敗を書きとめた行
    const secret = [TOKEN, 'KAKUU_no_basho', LINK.slice(6, 40)].filter(s => all.includes(s));
    check(name + ': 合言葉と保存先が残らない', secret.length === 0, secret);
  }
  // つながらない時にブラウザが出す console の1行は、わざと起こした物なので数えない
  const noErrors = (p, name) => {
    const own = p.log.errors.filter(e => !/script\.google\.com|Failed to load resource/.test(e));
    check(name + ': エラー0', own.length === 0, own);
  };

  /* 見本の2場面 × 幅 × ひる・よる・動きを減らす・文字200% */
  const DEMOS = ['parent-sync', 'parent-sync-conflict'];
  const sizes = [...SIZES.flatMap(width => ['day', 'night'].map(theme => ({ width, theme }))), { width: 375, theme: 'day', reduced: true }, { width: 320, theme: 'day', fontScale: 2 }];
  for (const scene of DEMOS) for (const o of sizes) {
    const p = await open(`#demo=${scene}&still=1${o.theme === 'night' ? '&theme=night' : ''}`, { ...o, dark: o.theme === 'night', storage: { advcfg_sync: CONFIG } });
    const name = `${scene} ${o.width} ${o.theme}${o.reduced ? ' 動きを減らす' : ''}${o.fontScale ? ' 文字200%' : ''}`;
    await settled(p.page);
    await checkPage(p, name);
    const s = await p.page.evaluate(() => ({ keys: Object.keys(localStorage), small: [...document.querySelectorAll('.adv-sync *')].filter(e => e.checkVisibility() && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 15).length, top: document.querySelector('.adv-sync').getBoundingClientRect().top }));
    check(name + ': 端末に何も書かない・字15px以上・区画が見えている', s.keys.join() === 'advcfg_sync' && s.small === 0 && s.top >= 0 && s.top < 300, s);
    if (scene === 'parent-sync') check(name + ': 保存済み', SAVED.test(await line(p).textContent()));
    else check(name + ': 2つの要点と2つのボタン', await button(p, 'この端末の記録で続ける').isVisible() && await button(p, 'クラウドの記録で続ける').isVisible() && (await panel(p).textContent()).match(/経験値\d+/g).length === 2);
    await p.close();
  }

  /* ほかの状態の見た目。文が出ていて、はみ出さず、押す所が足りている */
  for (const o of [{ width: 375, theme: 'day' }, { width: 320, theme: 'night' }, { width: 320, theme: 'day', fontScale: 2 }]) {
    const p = await open(`#demo=parent-sync&still=1${o.theme === 'night' ? '&theme=night' : ''}`, { ...o, dark: o.theme === 'night' });
    for (const kind of ['idle', 'busy', 'wait', 'err', 'token', 'newer', 'broken', 'bad', 'size', 'full', 'off']) {
      await p.page.evaluate(k => window.ADV_APP.cloud.show({ kind: k, at: null, conflict: null }), kind);
      await checkPage(p, `状態 ${kind} ${o.width} ${o.theme} ${o.fontScale || ''}`);
      check(`状態 ${kind}: 文がある`, await line(p).isVisible() === (kind !== 'off') && (kind === 'off' || (await line(p).textContent()).length > 3));
    }
    await p.close();
  }

  /* 未設定: 外への通信0・起動を待たない・文は今のまま */
  {
    const p = await open('', { init: STUB, block, storage: alone(played(2)) });
    await earn(p);
    await go(p, 'parent');
    const text = await p.page.locator('.adv-parent').textContent();
    check('未設定: 説明と欄', /未設定：保護者の方が専用リンクを開くと、クラウドにも自動で保存されます。/.test(text) && await p.page.getByLabel('専用リンクを貼り付ける').isVisible() && await button(p, '設定する').isVisible());
    check('未設定: 置き場所の文は今のまま・設定した後の物は出さない', text.includes('この端末のこのブラウザの中だけにあります。外へは送りません。') && !await button(p, '今すぐ保存').isVisible() && !await line(p).isVisible());
    check('未設定: 貼り付けの字は16px以上', await p.page.locator('#adv-sync-link').evaluate(e => parseFloat(getComputedStyle(e).fontSize)) >= 16);
    await go(p, 'home');
    await p.page.waitForTimeout(3600);
    await p.page.evaluate(() => { window.dispatchEvent(new Event('online')); window.dispatchEvent(new Event('pagehide')); });
    await checkPage(p, '未設定');
    check('未設定: クラウドの鍵を作らない', !Object.keys(await storageOf(p)).some(k => k.startsWith('advcfg_sync')));
    await p.close();
  }
  /* 部品を読めない時も遊べる。区画は出さない */
  {
    const p = await open('', { init: STUB, block: [...block, 'adventure-sync.js'], storage: linked(played(2)) });
    await go(p, 'parent');
    check('部品なし: 開ける・区画を出さない', await viewOf(p) === 'parent' && await panel(p).count() === 0);
    await checkPage(p, '部品なし');
    await p.close();
  }

  /* 起動の時の専用リンク → # が消える → 保存済み → 今すぐ保存 → やめる */
  {
    const cloud = makeCloud(), p = await device(cloud, alone(played(3)), { hash: LINK });
    check('リンク: はじめた知らせ・# が消える', await toastText(p, 'クラウド保存をはじめました').count() === 1 && await p.page.evaluate(() => location.hash === ''));
    check('リンク: クラウドに入る', await untilTrue(() => cloud.state) && cloud.state.xp === X(3));
    check('リンク: 名前を送らない・URL に載せない', cloud.asked.every(a => a.method === 'POST' && a.url === PLACE && (!a.state || a.state.name === '')) && !JSON.stringify(cloud.asked.map(a => a.state)).includes('ハル'));
    await go(p, 'parent');
    await saysState(p, SAVED);
    const text = await p.page.locator('.adv-parent').textContent();
    check('設定済み: 説明と置き場所の文が替わる', text.split('学習の記録を、この端末とクラウド（ご家庭の Google スプレッドシート）に保存しています。名前と設定は送りません。').length === 3 && !text.includes('外へは送りません'));
    check('設定済み: 貼り付けの欄を出さない', !await p.page.locator('#adv-sync-link').isVisible());
    await earn(p);
    await saysState(p, /^送信待ち（端末には保存済み）$/);
    await button(p, '今すぐ保存').click();
    await saysState(p, SAVED);
    check('今すぐ保存: クラウドが新しくなる', cloud.state.xp === (await stateOf(p)).xp && cloud.state.xp > X(3), cloud.state.xp);
    await hidden(p, 'リンク');
    // つながらない・HTML が返る・合言葉ちがい
    for (const mode of ['off', 'html']) {
      cloud.mode = mode;
      await button(p, '今すぐ保存').click();
      await saysState(p, /^つながりません（端末には保存済み・あとで自動で送り直します）$/);
      check(`つながらない（${mode}）: 理由を言う`, true);
      cloud.mode = 'ok';
      await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
      await saysState(p, SAVED);
    }
    // やめる
    const before = await stateOf(p);
    await button(p, 'クラウド保存をやめる').click();
    check('やめる: 確かめの文', /クラウド保存をやめますか？この端末の記録はそのまま残ります。クラウドに保存した記録も消えません/.test(await p.page.locator('dialog[open]').textContent()));
    await inDialog(p, '続ける').click();
    check('やめる: 続けるなら変わらない', await button(p, '今すぐ保存').isVisible());
    await button(p, 'クラウド保存をやめる').click();
    await inDialog(p, 'クラウド保存をやめる').click();
    await p.page.locator('#adv-sync-link').waitFor();
    const asked = cloud.asked.length;
    await earn(p);
    const last = (await stateOf(p)).xp;
    await go(p, 'home');
    await p.page.waitForTimeout(3600);
    check('やめる: 設定の鍵が消え・記録は残り・もう送らない', !Object.keys(await storageOf(p)).some(k => k.startsWith('advcfg_sync')) && last > before.xp && cloud.asked.length === asked && cloud.state.xp === before.xp);
    noErrors(p, 'リンク');
    await p.close();
  }

  /* 貼り付けの欄・開いたままのまどでのリンク・使えないリンク・合言葉ちがい */
  {
    const cloud = makeCloud(), p = await device(cloud, alone(played(3)));
    await go(p, 'parent');
    const field = p.page.locator('#adv-sync-link');
    await button(p, '設定する').click();
    check('空のままなら欄へ戻す', await p.page.evaluate(() => document.activeElement.id) === 'adv-sync-link' && cloud.asked.length === 0);
    await field.fill('https://example.com/' + LINK.slice(0, 30));
    await button(p, '設定する').click();
    check('使えないリンク: 知らせて欄を空にする', await toastText(p, 'このリンクは使えません。クラウド保存の設定は変えていません').count() === 1 && await field.inputValue() === '' && await field.isVisible() && cloud.asked.length === 0);
    await field.fill('https://example.com/adventure.html' + linkOf(PLACE, 'chigau-aikotoba-0123456789'));
    await field.press('Enter');
    await saysState(p, /^合言葉が合いません。専用リンクを開き直してください$/);
    check('合言葉ちがい: 欄をもう一度出す', await field.isVisible() && await field.inputValue() === '');
    await field.fill('https://example.com/adventure.html' + LINK);
    await button(p, '設定する').click();
    await saysState(p, SAVED);
    check('貼り付け: 保存済み・欄は空で隠れる', cloud.state.xp === X(3) && !await field.isVisible() && await field.inputValue() === '');
    await hidden(p, '貼り付け');
    await go(p, 'home');
    await p.page.evaluate(h => { location.hash = h; }, linkOf(PLACE, 'mijikai'));
    await toastText(p, 'このリンクは使えません').waitFor();
    check('開いたまま使えないリンク: # が消える・設定はそのまま', await p.page.evaluate(() => location.hash === '') && (await storageOf(p)).advcfg_sync === CONFIG);
    await p.page.evaluate(h => { location.hash = h; }, LINK);
    await toastText(p, 'クラウド保存をはじめました').waitFor();
    check('開いたままリンク: # が消える・画面はそのまま', await p.page.evaluate(() => location.hash === '') && await viewOf(p) === 'home');
    await hidden(p, '開いたままリンク');
    noErrors(p, '貼り付け');
    await p.close();
  }

  /* 2台: A で進む → 新しい B がリンクで続きになる → B で進む → A を開く → 続きになる */
  {
    const cloud = makeCloud();
    const a = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await go(a, 'zukan');
    const aStore = await storageOf(a);
    await a.close();
    const b = await device(cloud, alone({ ...STATE.newState(now, 'b'), name: 'ビー', onboarded: true, settings: { ...STATE.newState(now, 'b').settings, sky: 'night' } }), { hash: LINK });
    const got = await stateOf(b);
    check('2台目: 聞かずに続きから・名前と設定は端末の物・控えを増やさない', got.xp === X(3) && got.name === 'ビー' && got.settings.sky === 'night' && (await prevs(b)).length === 0, [got.xp, got.name]);
    check('2台目: 帯が出て、ホームにいる', await bandText(b, NEXT).count() === 1 && await viewOf(b) === 'home');
    await go(b, 'zukan');
    check('2台目: 取り込んだだけでは NEW にしない', await b.page.locator('.adv-new, .adv-tab-new').count() === 0);
    await earn(b);
    await go(b, 'home');
    const far = (await stateOf(b)).xp;
    check('2台目: 進んだ分が、押さなくてもクラウドに入る', far > X(3) && await untilTrue(() => cloud.state.xp === far));
    await b.close();
    const a2 = await device(cloud, aStore);
    check('1台目へ戻る: 続きから・帯・画面はそのまま', (await stateOf(a2)).xp === far && (await stateOf(a2)).name === 'ハル' && await bandText(a2, NEXT).count() === 1 && await viewOf(a2) === 'zukan', await viewOf(a2));
    await go(a2, 'play', { mode: 'stage', land: 'pf', stage: 1 });
    check('続きの帯は、戦いに入ると消える', await bandText(a2, NEXT).count() === 0);
    noErrors(a2, '2台');
    // 遊んでいる間に、ほかの端末が進む。戦いの間は取り込まず、ホームへ戻ってから
    const more = await stateOf(a2), ahead = STATE.applyEvent(more, { eid: 'x', type: 'runEnd', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 100, retry: 0, bonus: 0, total: 100 }, firstCount: 5, comboMax: 5, ms: 60000 }, now).state;
    const pure = await a2.page.evaluate(s => ({ fp: window.ADV_SYNC.fingerprint(s), state: window.ADV_SYNC.payload(s) }), ahead);
    cloud.cur = gas.api.judge_(cloud.cur, { t: TOKEN, action: 'write', base: cloud.cur.rev, by: 'hoka', shape: 1, ...pure }, TOKEN).next;
    await a2.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await a2.page.waitForTimeout(3600);
    check('戦いの間は取り込まない', (await stateOf(a2)).xp === far && await viewOf(a2) === 'play');
    await go(a2, 'map', { land: 'pf' });
    await bandText(a2, NEXT).waitFor({ timeout: 9000 });
    await waitView(a2, 'home');
    check('静かになったら取り込んで、ホームへ戻す', ahead.xp > far && (await stateOf(a2)).xp === ahead.xp);
    await a2.close();
  }

  /* まっさらな端末（案内もまだ）でリンクを開く → 案内を飛ばして、クラウドの続きから */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, {}, { hash: LINK });
    check('まっさらな端末: ホームから・続きになる・帯が出る', await viewOf(p) === 'home' && (await stateOf(p)).xp === X(3) && await bandText(p, NEXT).count() === 1, await viewOf(p));
    check('まっさらな端末: # が消える', await p.page.evaluate(() => location.hash === ''));
    await hidden(p, 'まっさらな端末');
    noErrors(p, 'まっさらな端末');
    await p.close();
  }
  /* 部品が欠けて始められない時も、合言葉を URL に残さない */
  {
    const p = await open(LINK, { block: ['adventure-core.js'] });
    check('始められない時も # が消える', await p.page.evaluate(() => location.hash === '' && document.getElementById('adv-boot-title').textContent !== 'よみこみ中…'));
    await p.close();
  }

  /* 食い違い: 帯は1回・保護者が選ぶ（両方向） */
  for (const which of ['device', 'cloud']) {
    const cloud = makeCloud(), first = await device(cloud, linked(played(5, { name: 'よその子' })));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, linked(played(3)));
    const name = `食い違い（${which}）`;
    check(name + ': 子どもへの帯・記録はそのまま', await bandText(p, APART).count() === 1 && (await stateOf(p)).xp === X(3));
    await bandText(p, APART).getByRole('button', { name: 'とじる' }).click();
    await go(p, 'map', { land: 'pf' });
    await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await p.page.waitForTimeout(800);
    check(name + ': 帯は1回の起動に1度', await bandText(p, APART).count() === 0);
    await go(p, 'parent');
    const text = await panel(p).textContent();
    check(name + ': 文と2つの要点', text.includes('この端末の記録と、クラウドの記録が食い違っています。続ける方を選んでください。選ばなかった方は、下の「前の記録」に残ります。') && text.includes(`経験値${X(3)}・`) && text.includes(`経験値${X(5)}・`) && !await button(p, '今すぐ保存').isVisible());
    if (which === 'device') {   // つながらない時は、何も変えずに理由を言う
      cloud.mode = 'off';
      await button(p, 'この端末の記録で続ける').click();
      await p.page.locator('.adv-sync-wrong').waitFor();
      check(name + ': つながらないと選べない', /まだ選べていません/.test(await p.page.locator('.adv-sync-wrong').textContent()) && cloud.state.xp === X(5));
      cloud.mode = 'ok';
    }
    await button(p, which === 'device' ? 'この端末の記録で続ける' : 'クラウドの記録で続ける').click();
    await p.page.locator('.adv-toast').waitFor();
    await saysState(p, SAVED);
    const mine = which === 'device' ? X(3) : X(5), dropped = which === 'device' ? X(5) : X(3);
    check(name + ': 選んだ方になる', (await stateOf(p)).xp === mine && cloud.state.xp === mine && (await stateOf(p)).name === 'ハル');
    check(name + ': 選ばなかった方が控えに残り、画面に並ぶ', (await prevs(p)).some(t => t.includes(`"xp":${dropped}`)) && (await p.page.locator('.adv-past').textContent()).includes(`ハル・レベル${CORE.levelFromXp(dropped).level}・経験値${dropped}`));
    await go(p, 'zukan');
    check(name + ': NEW だらけにしない', which === 'device' || await p.page.locator('.adv-new, .adv-tab-new').count() === 0);
    await hidden(p, name);
    noErrors(p, name);
    await p.close();
  }

  /* やり直しの後は、保護者が選ぶまで自動でクラウドを変えない */
  {
    const cloud = makeCloud(), p = await device(cloud, linked(played(4)));
    await untilTrue(() => cloud.state);
    await go(p, 'parent');
    await saysState(p, SAVED);
    await button(p, 'やり直しに進む').click();
    await inDialog(p, 'つぎへ').click();
    await p.page.locator('#adv-dialog-input').fill('やり直す');
    await inDialog(p, 'さいしょから やり直す').click();
    await waitView(p, 'onboard');
    await button(p, 'とばす').click();
    await waitView(p, 'home');
    await bandText(p, APART).waitFor({ timeout: 9000 });
    check('やり直し: クラウドはそのまま・食い違いになる', cloud.state.xp === X(4) && (await stateOf(p)).xp === 0);
    await p.close();
  }

  /* 壊れたクラウドを作り直す・新しい版 */
  {
    const cloud = makeCloud();
    cloud.cur = { ...gas.api.blank_(), rev: 3, broken: true };
    const p = await device(cloud, linked(played(2)));
    await go(p, 'parent');
    await saysState(p, /^クラウドの記録が読めません$/);
    await button(p, 'この端末の記録でクラウドを作り直す').click();
    await inDialog(p, 'やめる').click();
    check('作り直す: やめると変わらない', cloud.cur.broken);
    await button(p, 'この端末の記録でクラウドを作り直す').click();
    await inDialog(p, '作り直す').click();
    await saysState(p, SAVED);
    check('作り直す: この端末の記録が入る', cloud.state.xp === X(2) && !await button(p, 'この端末の記録でクラウドを作り直す').isVisible());
    cloud.cur = { ...cloud.cur, shape: 99 };
    await button(p, '今すぐ保存').click();
    await saysState(p, /^新しい版の記録がクラウドにあります。この画面を読み込み直してください$/);
    check('新しい版: 読み込み直すボタン', await button(p, '読み込み直す').isVisible() && !await button(p, '今すぐ保存').isVisible());
    noErrors(p, '作り直す');
    await p.close();
  }

  /* 端末の記録が読めない時: 設定があれば「クラウドの記録から戻す」 */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(6)));
    await untilTrue(() => cloud.state);
    await first.close();
    const broken = { adv_state_v1: '{こわれた', advcfg_sync: CONFIG };
    const none = await open('', { init: STUB, block, storage: { adv_state_v1: '{こわれた' } });
    check('読めない・未設定: 道は3つのまま', await none.page.locator('.adv-trouble li').count() === 3);
    await checkPage(none, '読めない・未設定');
    await none.close();
    const asked = cloud.asked.length, p = await device(cloud, broken);
    await p.page.waitForTimeout(500);
    check('読めない: 自動では何もしない', cloud.asked.length === asked && await p.page.locator('.adv-trouble li').count() === 4 && (await storageOf(p)).adv_state_v1 === '{こわれた');
    cloud.mode = 'off';
    await button(p, 'クラウドの記録から戻す').click();
    await toastText(p, 'つながらなかったよ').waitFor();
    cloud.mode = 'ok';
    await button(p, 'クラウドの記録から戻す').click();
    await waitView(p, 'home');
    check('読めない: クラウドから戻る', (await stateOf(p)).xp === X(6));
    noErrors(p, '読めない');
    await p.close();
    const late = await device(cloud, { adv_state_v1: '{こわれた' });
    await late.page.evaluate(h => { location.hash = h; }, LINK);
    await button(late, 'クラウドの記録から戻す').waitFor();
    check('読めない画面でリンクを開くと、道が足される', await late.page.evaluate(() => location.hash === ''));
    await late.close();
  }

  /* 起動の待ち: 遅い受け口でも4秒で始まる。待つ間のキーで落ちない。届いたら、静かな時に取り込む */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(5)));
    await untilTrue(() => cloud.state);
    const saved = await storageOf(first);
    await first.close();
    const pure = JSON.parse(cloud.cur.text), next = STATE.applyEvent(pure, { eid: 'y', type: 'runEnd', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 100, retry: 0, bonus: 0, total: 100 }, firstCount: 5, comboMax: 5, ms: 60000 }, now).state;
    let release;
    cloud.wait = new Promise(done => { release = done; });
    const p = await device(cloud, saved, { wait: false }), from = Date.now();
    const made = await p.page.evaluate(s => ({ fp: window.ADV_SYNC.fingerprint(s), state: window.ADV_SYNC.payload(s) }), next);
    cloud.cur = gas.api.judge_(cloud.cur, { t: TOKEN, action: 'write', base: cloud.cur.rev, by: 'hoka', shape: 1, ...made }, TOKEN).next;
    await p.page.waitForTimeout(1200);
    check('待つ間は「よみこみ中」のまま', await p.page.locator('#adv-boot-title').textContent() === 'よみこみ中…');
    await p.page.keyboard.press('Enter');
    await waitView(p, 'home');
    const ms = Date.now() - from;
    check('遅い受け口でも5.5秒までに始まる', ms < 5500, ms);
    check('待つ間のキーでも落ちない', await p.page.locator('.adv-band').count() === 0);
    release();
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    check('始めた後に届いた続きを取り込む', (await stateOf(p)).xp === next.xp && next.xp > X(5));
    noErrors(p, '起動の待ち');
    await p.close();
  }

  /* 隠す時に送る・60秒より長く隠れていたら読み直す */
  {
    const cloud = makeCloud(), p = await device(cloud, linked(played(2)), {
      init: () => {
        let hidden = false;
        Object.defineProperty(document, 'hidden', { get: () => hidden });
        Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
        window.setHidden = v => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
      }
    });
    await untilTrue(() => cloud.state && cloud.state.xp === X(2));
    await go(p, 'home');
    await earn(p);
    const far = (await stateOf(p)).xp;
    await p.page.evaluate(() => window.setHidden(true));
    check('隠す時に、待たずに送る', await untilTrue(() => cloud.state.xp === far, 2000));
    const count = () => cloud.asked.filter(a => a.action === 'read').length;
    const before = count();
    await p.page.evaluate(() => window.setHidden(false));
    await p.page.waitForTimeout(400);
    check('すぐ戻った時は読まない', count() === before);
    await p.page.evaluate(() => { window.setHidden(true); const real = Date.now; Date.now = () => real() + 61000; window.setHidden(false); });
    check('長く隠れて戻った時は読む', await untilTrue(() => count() > before, 3000));
    noErrors(p, '隠す・戻る');
    await p.close();
  }
});
