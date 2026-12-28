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

// 森を 鬼ハードの2まで進め、神ハードを2つクリアした続き（経験値は足さない）
function withKami(s) {
  const steps = [['stage', 3], ['ura', 3], ['oni', 2], ['kami', 2]].flatMap(([mode, top]) => Array.from({ length: top }, (_, i) => ({ mode, stage: i + 1 })));
  return steps.reduce((x, { mode, stage }) => STATE.applyEvent(x, { eid: `kami:${mode}:${stage}`, type: 'runEnd', mode, land: 'pf', stage, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 60000 }, now - DAY).state, s);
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
// もう1台が、クラウドの続きから1回ぶん進めて書いた事にする。進んだ後の経験値を返す（指紋と送る形は、開いている画面の本物の部品で作る）
async function elsewhere(p, cloud) {
  const next = STATE.applyEvent(cloud.state, { eid: `hoka:${cloud.cur.rev}`, type: 'runEnd', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 100, retry: 0, bonus: 0, total: 100 }, firstCount: 5, comboMax: 5, ms: 60000 }, now).state;
  const made = await p.page.evaluate(s => ({ fp: window.ADV_SYNC.fingerprint(s), state: window.ADV_SYNC.payload(s), shape: window.ADV_SYNC.SHAPE }), next);
  cloud.cur = gas.api.judge_(cloud.cur, { t: TOKEN, action: 'write', base: cloud.cur.rev, by: 'hoka', ...made }, TOKEN).next;
  return next.xp;
}
// 画面を隠す・出す（出す時に、隠れていた長さを決める）
const HIDER = () => {
  let hidden = false, skew = 0;
  const real = Date.now;
  Date.now = () => real() + skew;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
  window.setHidden = (v, ms) => { skew += ms || 0; hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
};
// 本物の戦いの画面で、かけ算の峠の1問に指で答える
const phaseOf = p => p.page.evaluate(() => document.querySelector('.adv-view')?.dataset.phase || '');
async function solve(p) {
  if (await p.page.locator('.adv-play-intro').count()) await p.page.locator('.adv-play-intro').click({ force: true });
  const { run } = await p.page.evaluate(() => window.ADV_APP.session.get());
  for (const d of String(run.q.answer)) await button(p, d).click();
  await button(p, 'こたえる').click();
  await p.page.waitForFunction(() => ['after', 'result'].includes(document.querySelector('.adv-view')?.dataset.phase), null, { timeout: 6000 });
}
async function onward(p) {
  await p.page.waitForTimeout(400);   // 出たばかりの「つぎへ」は、二度押しよけで効かない
  await p.page.locator('.adv-play-acts .adv-btn--main').click();
}
const FIGHT = { mode: 'stage', land: 'mul', stage: 1 };
const SAVED = /^保存済み（\d+時\d\d分）$/;
const APART = 'ほかの スマホや タブレットと きろくが ちがうみたい。おうちの人に 見せてね', NEXT = 'ほかの スマホや タブレットの つづきから はじめるよ';
// 食い違いを選ぶ。確かめの窓まで進めて、答える
async function pickSide(p, name, answer) {
  await button(p, name).click();
  const text = await p.page.locator('dialog[open]').textContent();
  await inDialog(p, answer).click();
  return text;
}
const untilTrue = async (fn, ms = 9000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await fn()) return true;
  return false;
};

await runChecks(async ({ open, check, checkPage, settled, measure }) => {
  // 最初は必ず未設定で開き、受け口を差し替えてから、端末の中身を入れて開き直す
  async function device(cloud, storage, more) {
    const { hash = '', init, wait = true, real } = more || {};   // real は、戦いの画面を本物にする
    const p = await open('', real ? {} : { init: STUB, block });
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
    else check(name + ': 2つの要点と2つのボタン', await button(p, 'この端末の記録で続ける').isVisible() && await button(p, 'クラウドの記録で続ける').isVisible() && (await panel(p).textContent()).match(/経験値\d+/g).length === 2 && /クラウドの方が経験値が 340 多い/.test(await panel(p).textContent()));
    check(name + ': 冒頭の知らせは食い違いの時だけ', await button(p, '選ぶ所へ').isVisible() === (scene === 'parent-sync-conflict'));
    if (scene === 'parent-sync-conflict') {
      const far = await p.page.evaluate(() => { const b = n => [...document.querySelectorAll('.adv-sync button')].find(e => e.textContent === n).getBoundingClientRect(); return b('クラウド保存をやめる').top - b('クラウドの記録で続ける').bottom; });
      check(name + ': やめるボタンは選ぶ所から40px以上はなす', far >= 40, far);
    }
    await p.close();
  }

  /* ほかの状態の見た目。文が出ていて、はみ出さず、押す所が足りている */
  for (const o of [{ width: 375, theme: 'day' }, { width: 320, theme: 'night' }, { width: 320, theme: 'day', fontScale: 2 }]) {
    const p = await open(`#demo=parent-sync&still=1${o.theme === 'night' ? '&theme=night' : ''}`, { ...o, dark: o.theme === 'night' });
    for (const kind of ['idle', 'busy', 'wait', 'err', 'token', 'newer', 'broken', 'bad', 'rejected', 'size', 'full', 'off']) {
      await p.page.evaluate(k => window.ADV_APP.cloud.show({ kind: k, at: null, conflict: null }), kind);
      await checkPage(p, `状態 ${kind} ${o.width} ${o.theme} ${o.fontScale || ''}`);
      check(`状態 ${kind}: 文がある`, await line(p).isVisible() === (kind !== 'off') && (kind === 'off' || (await line(p).textContent()).length > 3));
      const want = { idle: ['今すぐ保存'], busy: ['今すぐ保存'], wait: ['今すぐ保存'], err: ['今すぐ保存'], newer: ['読み込み直す'], rejected: ['読み込み直す'], full: ['読み込み直す'], broken: ['この端末の記録でクラウドを作り直す'], bad: ['この端末の記録でクラウドを作り直す'], token: ['設定する'], off: ['設定する'] }[kind] || [];
      const shown = await p.page.evaluate(() => [...document.querySelectorAll('.adv-sync button')].filter(b => b.checkVisibility()).map(b => b.textContent));
      check(`状態 ${kind}: 効くボタンだけを出す`, shown.join() === [...want, ...(kind === 'off' ? [] : ['クラウド保存をやめる'])].join(), shown);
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
    await saysState(p, /^送信待ち（端末には保存済み・あとで自動で送ります）$/);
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
    const left = await storageOf(p);
    check('やめる: 設定が消え・記録は残り・もう送らない', !('advcfg_sync' in left) && last > before.xp && cloud.asked.length === asked && cloud.state.xp === before.xp);
    check('やめる: 合言葉と保存先の URL は、どこにも残らない', !Object.values(left).some(v => v.includes(TOKEN) || v.includes('script.google.com')));
    await go(p, 'parent');
    await p.page.locator('#adv-sync-link').fill(LINK);
    await button(p, '設定する').click();
    await saysState(p, SAVED);
    check('やめた後に同じリンク: 食い違いにならず、その間の分も送る', cloud.state.xp === last);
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
    check('1台目へ戻る: 続きから・帯・ホームから', (await stateOf(a2)).xp === far && (await stateOf(a2)).name === 'ハル' && await bandText(a2, NEXT).count() === 1 && await viewOf(a2) === 'home', await viewOf(a2));
    await go(a2, 'play', { mode: 'stage', land: 'pf', stage: 1 });
    check('続きの帯は、戦いに入ると消える', await bandText(a2, NEXT).count() === 0);
    noErrors(a2, '2台');
    // 遊んでいる間に、ほかの端末が進む。返事が届いたら、その場で取り込んでホームへ
    const ahead = await elsewhere(a2, cloud);
    await a2.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await bandText(a2, NEXT).waitFor({ timeout: 9000 });
    await waitView(a2, 'home');
    check('戦いの間でも、続きを取り込んでホームへ戻す', ahead > far && (await stateOf(a2)).xp === ahead);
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
  /* クラウドに続きがある時の貼り付け: その場で取り込む。画面は「おうちの方へ」のまま */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, alone(record()));
    await go(p, 'parent');
    await p.page.locator('#adv-sync-link').fill(LINK);
    await button(p, '設定する').click();
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    await saysState(p, SAVED);
    check('続きがある貼り付け: すぐ取り込み、画面はそのまま', (await stateOf(p)).xp === X(3) && await viewOf(p) === 'parent' && (await p.page.locator('.adv-lead').first().textContent()).includes(`レベル${CORE.levelFromXp(X(3)).level}`));
    await hidden(p, '続きがある貼り付け');
    noErrors(p, '続きがある貼り付け');
    await p.close();
  }
  /* 直された記録・1つ前の控えで始まった時: それでクラウドを上書きせず、クラウドの続きに戻る */
  for (const how of ['一部がこわれた記録', '1つ前の控えに戻った記録']) {
    const cloud = makeCloud(), first = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await go(first, 'parent');
    await saysState(first, SAVED);
    const store = await storageOf(first), dented = JSON.parse(store.adv_state_v1);
    await first.close();
    dented.days = 'こわれた';
    const hurt = how === '一部がこわれた記録' ? { adv_state_v1: JSON.stringify(dented) } : { adv_state_v1: '{こわれた', adv_state_v1_bak: JSON.stringify(played(2)) };
    const text = cloud.cur.text, p = await device(cloud, { ...store, ...hurt });
    await go(p, 'home');
    await p.page.waitForTimeout(3600);
    const s = await stateOf(p), days = x => Object.keys(x.days).length;
    check(how + ': クラウドはそのまま・端末はクラウドの続きに戻る', cloud.cur.text === text && s.xp === X(3) && days(s) === days(JSON.parse(text)) && days(s) > 0, [s.xp, days(s)]);
    noErrors(p, how);
    await p.close();
  }
  /* 作り直せなかった時は、どの理由でも文が出る */
  {
    const p = await open('#demo=parent-sync&still=1');
    for (const why of ['err', 'none', 'conflict', 'full', 'token', 'newer', 'broken', 'bad', 'size', 'rejected', 'wait']) {
      await p.page.evaluate(k => { const { cloud } = window.ADV_APP; cloud.repair = () => Promise.resolve({ ok: false, problem: k }); cloud.show({ kind: 'broken', at: null, conflict: null }); }, why);
      await button(p, 'この端末の記録でクラウドを作り直す').click();
      await inDialog(p, '作り直す').click();
      check(`作り直せない（${why}）: 理由の文が出る`, await untilTrue(async () => (await p.page.locator('.adv-sync-wrong').textContent()).length > 8, 2000));
    }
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
    check(name + ': 文と2つの要点', text.includes('この端末の記録と、クラウドの記録が食い違っています。続ける方を選んでください。選ばなかった方は、下の「前の記録へ戻す」に残ります。') && text.includes(`クラウドの方が経験値が ${X(5) - X(3)} 多い`) && text.includes(`経験値${X(3)}・`) && text.includes(`経験値${X(5)}・`) && !await button(p, '今すぐ保存').isVisible());
    await p.page.evaluate(() => window.scrollTo(0, 0));
    await button(p, '選ぶ所へ').click();
    check(name + ': 「選ぶ所へ」で区画が見え、フォーカスも移る', await p.page.evaluate(() => { const t = document.querySelector('.adv-sync').getBoundingClientRect().top; return t >= 0 && t < 120 && document.activeElement.textContent === 'クラウド保存'; }));
    const label = which === 'device' ? 'この端末の記録で続ける' : 'クラウドの記録で続ける';
    {
      const before = JSON.stringify(await storageOf(p)), rev = cloud.cur.rev, asks = await pickSide(p, label, 'やめる');
      check(name + ': 確かめの窓に、残る記録と控えに回る記録', asks.includes(`残る記録（${label.slice(0, -4)}）`) && /控えに回る記録/.test(asks) && asks.includes(`経験値${X(3)}・`) && asks.includes(`経験値${X(5)}・`), asks);
      check(name + ': 少ない方を残す時だけ、その事を書く', asks.includes(`経験値が ${X(5) - X(3)} 少ない方を残します。`) === (which === 'device'));
      check(name + ': 取り消すと何も変わらない', JSON.stringify(await storageOf(p)) === before && cloud.cur.rev === rev && await button(p, label).isVisible());
    }
    if (which === 'device') {   // つながらない時は、何も変えずに理由を言う
      cloud.mode = 'off';
      await pickSide(p, label, '続ける');
      await p.page.locator('.adv-sync-wrong').waitFor();
      check(name + ': つながらないと選べない', /まだ選べていません/.test(await p.page.locator('.adv-sync-wrong').textContent()) && cloud.state.xp === X(5));
      cloud.mode = 'ok';
    }
    await pickSide(p, label, '続ける');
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

  /* 食い違いで、片方にだけ神ハードの記録がある（前の版のまま遊んだ端末と、新しい版の端末）。無い方を選んでも、「前の記録へ戻す」で戻る */
  for (const lose of ['device', 'cloud']) {
    const name = `食い違い・神ハードの無い方（${lose}）を選ぶ`, more = withKami(played(3)), less = played(5);
    const cloud = makeCloud(), first = await device(cloud, linked({ ...(lose === 'device' ? more : less), name: 'よその子' }));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, linked(lose === 'device' ? less : more)), kami = s => (s.tiers && s.tiers.kami ? JSON.stringify(s.tiers.kami) : null), want = kami(more);
    await go(p, 'parent');
    const swaps = () => p.page.locator('.adv-sync-apart .adv-swap > span').allTextContents(), at = ['device', 'cloud'].indexOf(lose);
    await button(p, '選ぶ所へ').waitFor();
    check(name + ': 両方に神ハードの行が出る', /神ハード まだ$/.test((await swaps())[at]) && /神ハード クリア 2$/.test((await swaps())[1 - at]), await swaps());
    const m = await measure(p.page);
    check(name + ': 横のはみ出し0・押す所44px', m.over === 0 && !m.small.length && !m.close.length, m);
    const label = side => (side === 'device' ? 'この端末の記録で続ける' : 'クラウドの記録で続ける'), LOST = '神ハードの記録が無い方を残します。';
    check(name + ': 有る方を選ぶ時は、注意を出さない', !(await pickSide(p, label(lose === 'device' ? 'cloud' : 'device'), 'やめる')).includes(LOST));
    const asks = await pickSide(p, label(lose), '続ける');
    check(name + ': 確かめの窓に、神ハードの行と注意', asks.includes(LOST) && /神ハード まだ/.test(asks) && /神ハード クリア 2/.test(asks), asks);
    await p.page.locator('.adv-toast').waitFor();
    await saysState(p, SAVED);
    check(name + ': 端末からもクラウドからも、神ハードの記録が無くなる', kami(await stateOf(p)) === null && kami(cloud.state) === null);
    await p.page.locator('.adv-past .adv-copy', { hasText: `経験値${more.xp}` }).first().click();
    await inDialog(p, '戻す').click();
    check(name + ': 「前の記録へ戻す」で、神ハードの記録が戻る', await untilTrue(async () => kami(await stateOf(p)) === want), kami(await stateOf(p)));
    // 戻した記録とクラウドは また食い違うので、もういちど選ぶと、クラウドにも戻る
    await button(p, '選ぶ所へ').waitFor({ timeout: 9000 });
    check(name + ': 戻した後は、また選ぶ所が出る', /神ハード クリア 2$/.test((await swaps())[0]) && /神ハード まだ$/.test((await swaps())[1]) && kami(cloud.state) === null, await swaps());
    await pickSide(p, label('device'), '続ける');
    await saysState(p, SAVED);
    check(name + ': 戻した方を選ぶと、クラウドにも戻る', kami(await stateOf(p)) === want && kami(cloud.state) === want);
    noErrors(p, name);
    await p.close();
  }
  /* 食い違いで、片方にだけ対戦の神・絶対神の記録がある */
  for (const lose of ['device', 'cloud']) {
    const name = `食い違い・対戦の神の無い方（${lose}）を選ぶ`, less = played(5);
    const more = [['hard', 0, true], ['oni', 0, true], ['kami', 0, true], ['zettai', 0, false], ['hard', 1, true], ['oni', 1, true], ['kami', 1, true]]
      .reduce((s, [strength, rival, won], i) => STATE.applyEvent(s, { type: 'speedEnd', eid: `duel:${i}`, mode: 'vs', rival, strength, shards: 10, won, stars: 0, ms: 1000 }, Date.now()).state, played(3));
    const cloud = makeCloud(), first = await device(cloud, linked({ ...(lose === 'device' ? more : less), name: 'よその子' }));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, linked(lose === 'device' ? less : more));
    await go(p, 'parent');
    const swaps = () => p.page.locator('.adv-sync-apart .adv-swap > span').allTextContents(), at = ['device', 'cloud'].indexOf(lose);
    await button(p, '選ぶ所へ').waitFor();
    check(name + ': 両方に、勝った相手の数の行が出る', /素数スピード 神・絶対神 まだ$/.test((await swaps())[at]) && /素数スピード 神 2人に勝ち・絶対神 0人に勝ち$/.test((await swaps())[1 - at]) && !(await swaps()).join().includes('神ハード'), await swaps());
    const m = await measure(p.page);
    check(name + ': 横のはみ出し0・押す所44px', m.over === 0 && !m.small.length && !m.close.length, m);
    const label = side => (side === 'device' ? 'この端末の記録で続ける' : 'クラウドの記録で続ける'), LOST = '素数スピードの神・絶対神の記録が無い方を残します。';
    check(name + ': 有る方を選ぶ時は、注意を出さない', !(await pickSide(p, label(lose === 'device' ? 'cloud' : 'device'), 'やめる')).includes(LOST));
    const asks = await pickSide(p, label(lose), 'やめる');
    check(name + ': 無い方を選ぶ時は、窓に行と注意', asks.includes(LOST) && asks.includes('神 2人に勝ち'), asks);
    noErrors(p, name);
    await p.close();
  }
  /* 食い違いの2つに神ハードの記録が無い時は、文を1字も変えない */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(5)));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, linked(played(3)));
    await go(p, 'parent');
    await button(p, '選ぶ所へ').waitFor();
    const says = n => `ハル・レベル${CORE.levelFromXp(X(n)).level}・経験値${X(n)}・まだ遊んでいない記録`;
    const [mine, other] = await p.page.locator('.adv-sync-apart .adv-swap > span').evaluateAll(l => l.map(e => ({ text: e.textContent, tags: [...e.querySelectorAll('*')].map(x => x.tagName).join() })));
    check('神ハードの無い食い違い: 要点は今までの1行だけ', mine.text === 'この端末の記録' + says(3) && other.text === 'クラウドの記録' + says(5) && mine.tags === 'B,SPAN' && other.tags === 'B,SPAN', [mine, other]);
    const asks = await pickSide(p, 'この端末の記録で続ける', 'やめる');
    check('神ハードの無い食い違い: 神ハードの字はどこにも出ない', ![mine.text, other.text, asks].some(t => t.includes('神ハード')), asks);
    noErrors(p, '神ハードの無い食い違い');
    await p.close();
  }

  /* やり直しの後は、保護者が選ぶまで自動でクラウドを変えない */
  {
    const cloud = makeCloud(), before = await device(cloud, linked(played(4)));
    await untilTrue(() => cloud.state);
    await go(before, 'parent');
    await saysState(before, SAVED);
    const otherStore = await storageOf(before);
    await before.close();
    // もう1台は、別の端末の番号でそろっていた事にする
    const p = await device(cloud, { ...otherStore, advcfg_sync_dev: 'dbetsu' });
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
    await go(p, 'parent');
    await pickSide(p, 'この端末の記録で続ける', '続ける');
    await saysState(p, SAVED);
    check('やり直し: 選ぶと、最初からの記録がクラウドに入る', cloud.state.xp === 0);
    await p.close();
    const other = await device(cloud, otherStore);
    await go(other, 'home');
    await other.page.waitForTimeout(3600);
    check('やり直し: もう1台を開いても、前の記録がクラウドへ戻らない', cloud.state.xp === 0 && (await stateOf(other)).xp === 0, [cloud.state.xp, (await stateOf(other)).xp]);
    check('やり直し: もう1台の前の記録は、その端末の控えに残る', (await prevs(other)).some(t => t.includes(`"xp":${X(4)}`)));
    noErrors(other, 'やり直しのもう1台');
    await other.close();
  }

  /* 壊れたクラウドを作り直す・新しい版 */
  {
    const cloud = makeCloud();
    cloud.cur = { ...gas.api.blank_(), rev: 3, broken: true };
    const p = await device(cloud, linked(played(2)));
    await go(p, 'parent');
    await saysState(p, /^クラウドの記録が読めません。この端末の記録で作り直せます。$/);
    await button(p, 'この端末の記録でクラウドを作り直す').click();
    await inDialog(p, 'やめる').click();
    check('作り直す: やめると変わらない', cloud.cur.broken);
    await button(p, 'この端末の記録でクラウドを作り直す').click();
    cloud.mode = 'off';
    await inDialog(p, '作り直す').click();
    await p.page.locator('.adv-sync-wrong').waitFor();
    check('作り直す: つながらない時は理由を言い、ボタンが残る', /まだ作り直せていません/.test(await p.page.locator('.adv-sync-wrong').textContent()) && await button(p, 'この端末の記録でクラウドを作り直す').isVisible() && cloud.cur.broken);
    cloud.mode = 'ok';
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
    const off = () => p.page.locator('.adv-trouble button').evaluateAll(list => list.map(b => b.disabled));
    check('読めない: だめだった後は、また押せる', await untilTrue(async () => (await off()).every(x => !x)));
    let release;
    cloud.wait = new Promise(done => { release = done; });
    await button(p, 'クラウドの記録から戻す').click();
    check('読めない: 待つ間は、ほかのボタンも止まる', (await off()).every(Boolean) && (await off()).length === 4);
    release();
    await waitView(p, 'home');
    check('読めない: 戻した後に、名前と設定の帯', await bandText(p, 'なまえと せっていを たしかめてね').count() === 1);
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
    let release;
    cloud.wait = new Promise(done => { release = done; });
    const p = await device(cloud, saved, { wait: false }), from = Date.now();
    const ahead = await elsewhere(p, cloud);
    await p.page.waitForTimeout(1200);
    check('待つ間は「よみこみ中」のまま', await p.page.locator('#adv-boot-title').textContent() === 'よみこみ中…');
    await p.page.keyboard.press('Enter');
    await waitView(p, 'home');
    const ms = Date.now() - from;
    check('遅い受け口でも5.5秒までに始まる', ms < 5500, ms);
    check('待つ間のキーでも落ちない', await p.page.locator('.adv-band').count() === 0);
    release();
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    check('始めた後に届いた続きを取り込む', (await stateOf(p)).xp === ahead && ahead > X(5));
    noErrors(p, '起動の待ち');
    await p.close();
  }

  /* 隠す時に送る・15秒より長く隠れていたら読み直す */
  {
    const cloud = makeCloud(), p = await device(cloud, linked(played(2)), {
      init: HIDER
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
    await p.page.evaluate(() => { window.setHidden(true); window.setHidden(false, 16000); });
    check('長く隠れて戻った時は読む', await untilTrue(() => count() > before, 3000));
    noErrors(p, '隠す・戻る');
    await p.close();
  }

  /* 2台を閉じずに交互に: 隠す → もう1台で遊ぶ → 戻って、返事が届く前に1問 → 食い違いにならず、続きになる */
  for (const [where, away] of [['問題の途中', 120000], ['結果の画面', 120000], ['ホーム', 120000], ['ホーム', 50000]]) {
    const name = `交互に（${where}・${away / 1000}秒）`;
    const cloud = makeCloud(), p = await device(cloud, linked(played(3), { advcfg_howto: JSON.stringify(CORE.LANDS) }), { init: HIDER, real: true });
    await untilTrue(() => cloud.state);
    await p.page.waitForFunction(() => window.ADV_SYNC.status().kind === 'ok', null, { timeout: 9000 });
    if (where !== 'ホーム') {
      await go(p, 'play', FIGHT);
      await solve(p);
      await onward(p);
      for (let i = 0; where === '結果の画面' && i < 12 && await phaseOf(p) !== 'result'; i++) { await solve(p); await onward(p); }
    }
    const mine = (await stateOf(p)).xp;
    await p.page.evaluate(() => window.setHidden(true));
    check(name + ': 隠す時に送る', await untilTrue(() => cloud.state.xp === mine && JSON.stringify(cloud.state.days) === JSON.stringify(JSON.parse(cloud.cur.text).days), 3000));
    await p.page.waitForTimeout(400);
    const ahead = await elsewhere(p, cloud);
    let release;
    cloud.wait = new Promise(done => { release = done; });
    await p.page.evaluate(ms => window.setHidden(false, ms), away);
    for (let i = 0; i < 20 && await p.page.locator('.adv-cel--big').count(); i++) { await p.page.keyboard.press('Enter'); await p.page.waitForTimeout(150); }
    if (where !== '問題の途中') await go(p, 'play', FIGHT);
    await solve(p);
    release();
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    await waitView(p, 'home');
    check(name + ': 食い違いにならず、続きになる', (await stateOf(p)).xp === ahead && await bandText(p, APART).count() === 0 && await p.page.evaluate(() => window.ADV_SYNC.status().conflict) === null, [(await stateOf(p)).xp, ahead]);
    check(name + ': 答えた分は控えに残る', (await prevs(p)).some(t => JSON.parse(t).xp === mine || JSON.parse(t).state?.xp === mine));
    check(name + ': やりかけを残さない', await p.page.evaluate(() => window.ADV_APP.session.get()) === null);
    noErrors(p, name);
    await p.close();
  }
  /* 鬼ハードの回の途中: ふつうの回と同じに、続きを取り込んでホームへ戻す。ハード・鬼の記録（tiers）は両方に残り、「おうちの方へ」には2つの欄が両方出る */
  {
    let s = played(3);
    [['stage', 2], ['ura', 1], ['ura', 2], ['oni', 1]].forEach(([mode, stage], i) => { s = STATE.applyEvent(s, { eid: `tier:${i}`, type: 'runEnd', mode, land: 'pf', stage, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 }, now - DAY).state; });
    const cloud = makeCloud(), p = await device(cloud, linked(s, { advcfg_howto: JSON.stringify(CORE.LANDS), advcfg_tier: 'oni' }), { real: true }), text = JSON.stringify(s.tiers);
    await untilTrue(() => cloud.state);
    check('鬼の回の途中: クラウドに tiers が入る', JSON.stringify(cloud.state.tiers) === text);
    await p.page.waitForFunction(() => window.ADV_SYNC.status().kind === 'ok', null, { timeout: 9000 });
    await go(p, 'play', { mode: 'oni', land: 'pf', stage: 1 });
    check('鬼の回の途中: やりかけがある', await p.page.evaluate(() => window.ADV_APP.session.get().mode) === 'oni');
    const ahead = await elsewhere(p, cloud);
    await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    await waitView(p, 'home');
    const got = await stateOf(p), box = JSON.parse((await storageOf(p)).adv_tiers_v1 || 'null');
    check('鬼の回の途中: 続きになり、やりかけを残さない', got.xp === ahead && await p.page.evaluate(() => window.ADV_APP.session.get()) === null, [got.xp, ahead]);
    check('鬼の回の途中: tiers と その控えは、取り込んだ記録の物', JSON.stringify(got.tiers) === text && box && box.saveId === got.saveId && JSON.stringify(box.tiers) === text, box);
    await go(p, 'map', { land: 'pf' });
    check('鬼の回の途中: 地図の切り替えは、見ていた鬼ハードのまま', await p.page.locator('.adv-tier[aria-pressed="true"]').getAttribute('data-tier') === 'oni');
    await go(p, 'parent');
    await saysState(p, SAVED);
    const rows = await p.page.locator('.adv-parent .adv-tbl--hard tbody tr').evaluateAll(list => list.map(tr => [...tr.children].map(c => c.textContent).join(' ')));
    check('おうちの方へ: ハードの記録と クラウド保存の両方が出る', rows.includes('鬼ハード 素因数の森 1回 1/8 2/24') && await panel(p).isVisible() && await p.page.getByRole('heading', { name: 'ハードと鬼ハードの記録' }).isVisible() && await p.page.getByRole('heading', { name: 'クラウド保存' }).isVisible(), rows);
    noErrors(p, '鬼の回の途中');
    await p.close();
  }
  /* 取り込む前の自動の控え: ふつうの控えが8つある端末でも押し出さずに並び、選ぶと戻る */
  {
    const full = Object.fromEntries([...Array(8)].map((_, i) => [`adv_state_v1_prev_${now - (i + 1) * 3600000}`, JSON.stringify(played(10 + i))]));
    const cloud = makeCloud(), p = await device(cloud, linked(played(3), { ...full, advcfg_howto: JSON.stringify(CORE.LANDS) }), { real: true });
    await untilTrue(() => cloud.state);
    await p.page.waitForFunction(() => window.ADV_SYNC.status().kind === 'ok', null, { timeout: 9000 });
    await go(p, 'play', FIGHT);
    await solve(p);
    const mine = await stateOf(p), ahead = await elsewhere(p, cloud);
    await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    await waitView(p, 'home');
    const kept = await storageOf(p);
    check('自動の控え: ふつうの控え8つを押し出さない', Object.entries(full).every(([k, v]) => kept[k] === v) && (await prevs(p)).length === 9, (await prevs(p)).length);
    await go(p, 'parent');
    check('自動の控え: 説明の数が、並ぶ数と合う', /控えは8つまで、.*取り込む前の控えは、別に1つ残ります。/.test(await p.page.locator('.adv-parent').textContent()));
    const row = p.page.locator('.adv-past .adv-copy', { hasText: '入れかえる前の記録' }).filter({ hasText: `経験値${mine.xp}` });
    check('自動の控え: 一覧に1つ並ぶ', await row.count() === 1, await row.count());
    await row.click();
    const asks = await p.page.locator('dialog[open]').textContent();
    check('自動の控え: 戻す窓に中身が出る', asks.includes(`経験値${mine.xp}いまの記録`) && asks.includes(`経験値${ahead}・`), asks);
    await inDialog(p, '戻す').click();
    await toastText(p, '選んだ記録に戻しました').waitFor();
    const back = await stateOf(p);
    check('自動の控え: 選ぶと、取り込む前に答えた分まで戻る', ahead > mine.xp && back.xp === mine.xp && JSON.stringify(back.days) === JSON.stringify(mine.days));
    noErrors(p, '自動の控え');
    await p.close();
  }
  /* 受け口が遅い新しい端末: 始めて1問答えた後に届いても、続きになる */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await first.close();
    let release;
    cloud.wait = new Promise(done => { release = done; });
    const p = await device(cloud, { advcfg_howto: JSON.stringify(CORE.LANDS) }, { hash: LINK, real: true });
    check('遅い受け口の新しい端末: 案内から始まる', await viewOf(p) === 'onboard');
    await button(p, 'とばす').click();
    await go(p, 'play', FIGHT);
    await solve(p);
    release();
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    await waitView(p, 'home');
    check('遅い受け口の新しい端末: 続きになる', (await stateOf(p)).xp === X(3) && await bandText(p, APART).count() === 0);
    noErrors(p, '遅い受け口の新しい端末');
    await p.close();
  }
  /* 控えから戻す・読み込む: ホームへ出なくても、その画面で食い違いの知らせと選ぶ所が出る */
  for (const how of ['控えから戻す', '読み込む']) {
    const cloud = makeCloud(), p = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await earn(p);
    await go(p, 'parent');
    await button(p, '今すぐ保存').click();
    await saysState(p, SAVED);
    const rev = cloud.cur.rev;
    if (how === '控えから戻す') {
      await p.page.locator('.adv-past .adv-copy', { hasText: `経験値${X(3)}` }).first().click();
      await inDialog(p, '戻す').click();
    } else {
      await button(p, '文字から読み込む').click();
      await p.page.locator('#adv-in-text').fill(JSON.stringify(played(2)));
      await button(p, 'この文字を読み込む').click();
      await inDialog(p, 'つぎへ').click();
      await inDialog(p, '少ない方に入れかえる').click();
    }
    await button(p, '選ぶ所へ').waitFor({ timeout: 9000 });
    check(how + ': その画面のまま、選ぶ所が出る', await viewOf(p) === 'parent' && await button(p, 'この端末の記録で続ける').isVisible() && await button(p, 'クラウドの記録で続ける').isVisible() && !/送信待ち/.test(await panel(p).textContent()));
    check(how + ': 選ぶまで、クラウドは変わらない', cloud.cur.rev === rev);
    noErrors(p, how);
    await p.close();
  }
  /* 案内で名前を打っている途中に届いた時: 打った字が名前になる。打っていなければ、名前は空のまま */
  for (const typed of ['ミナト', '']) {
    const name = `案内の途中の取り込み（${typed ? '名前あり' : '名前なし'}）`;
    const cloud = makeCloud(), first = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await first.close();
    let release;
    cloud.wait = new Promise(done => { release = done; });
    const p = await device(cloud, {}, { hash: LINK });
    await button(p, 'つぎへ').click();
    await button(p, 'つぎへ').click();
    await p.page.locator('#adv-name').pressSequentially(typed);
    check(name + ': まだ案内の画面', await viewOf(p) === 'onboard' && (await stateOf(p))?.name !== 'ミナト');
    release();
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    await waitView(p, 'home');
    const s = await stateOf(p);
    check(name + ': ホームで、その名前と続きになる', s.name === typed && s.xp === X(3) && s.onboarded === true, [s.name, s.xp]);
    await p.page.waitForTimeout(3600);
    check(name + ': 名前はクラウドへ送らず、食い違いにもならない', cloud.state.name === '' && await p.page.evaluate(() => window.ADV_SYNC.status().conflict) === null);
    noErrors(p, name);
    await p.close();
  }
  /* 起動で取り込んだ時は、最後の画面が素数スピードでも、ホームから・帯が出る */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(20)), { real: true });
    await untilTrue(() => cloud.state);
    await first.page.waitForFunction(() => window.ADV_SYNC.status().kind === 'ok', null, { timeout: 9000 });
    await go(first, 'speed');
    const store = await storageOf(first);
    await elsewhere(first, cloud);
    await first.close();
    const p = await device(cloud, store, { real: true });
    check('最後が素数スピード: ホームから・帯が出る', store.advcfg_view === 'speed' && await viewOf(p) === 'home' && await bandText(p, NEXT).count() === 1, [store.advcfg_view, await viewOf(p)]);
    await p.close();
  }
  /* 「おうちの方へ」で窓を開いている間に取り込みが来る: 窓を閉じて描き直す。その後に戻すと、選んだ控えが戻る */
  {
    const cloud = makeCloud(), p = await device(cloud, linked(played(3)));
    await untilTrue(() => cloud.state);
    await earn(p);
    await go(p, 'parent');
    await button(p, '今すぐ保存').click();
    await saysState(p, SAVED);
    const row = p.page.locator('.adv-past .adv-copy', { hasText: `経験値${X(3)}` }).first();
    await row.click();
    await p.page.locator('dialog[open]').waitFor();
    const ahead = await elsewhere(p, cloud);
    await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await bandText(p, NEXT).waitFor({ timeout: 9000 });
    check('窓の間の取り込み: 窓が閉じ、画面はそのまま新しくなる', await p.page.locator('dialog').count() === 0 && await viewOf(p) === 'parent' && (await stateOf(p)).xp === ahead);
    await row.click();
    check('窓の間の取り込み: 次の窓の「いまの記録」が新しい', (await p.page.locator('dialog[open]').textContent()).includes(`経験値${ahead}・`));
    await inDialog(p, '戻す').click();
    await toastText(p, '選んだ記録に戻しました').waitFor();
    check('窓の間の取り込み: 選んだ控えが戻る', (await stateOf(p)).xp === X(3));
    noErrors(p, '窓の間の取り込み');
    await p.close();
  }
  /* 食い違いの時に開くと読み直して、今の数を見せる */
  {
    const cloud = makeCloud(), first = await device(cloud, linked(played(5)));
    await untilTrue(() => cloud.state);
    await first.close();
    const p = await device(cloud, linked(played(3))), ahead = await elsewhere(p, cloud);
    await go(p, 'parent');
    check('食い違い: 開いた時に読み直す', await untilTrue(async () => (await panel(p).textContent()).includes(`経験値${ahead}・`)));
    await p.close();
  }
});
