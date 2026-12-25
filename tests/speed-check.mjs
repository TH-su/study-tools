// 素数スピードの画面（相手えらび・対戦・結果・ひとり）の機械の確かめ。
//   node tests/speed-check.mjs                 確かめだけ
//   node tests/speed-check.mjs --shots <場所>   動きの途中（秒読み・取った直後・おてつき・最後の1こ・止めた時）の絵も撮る
// 90秒を待たないよう、ページの時計とタイマーを試験の手で進める（go(ミリ秒)）。画面のコードは何も知らない。
import path from 'node:path';
import { createRequire } from 'node:module';
import { runChecks, SIZES } from './lib.mjs';

const require = createRequire(import.meta.url);
const STORE = require('../adventure-store.js');
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCENES = ['speed-select', 'speed-match', 'speed-result'];

// 遊んだ時と同じ出来事を当てて作った記録。wins は勝っておく相手の番号
function record({ xp = 60, wins = [], settings } = {}) {
  const box = STORE.memoryStorage(), now = Date.now(), store = STORE.create();
  store.open({ storage: box, now });
  store.commit({ type: 'profile', eid: 't:p', name: 'ハル', onboarded: true }, now);
  if (xp) store.commit({ type: 'answer', eid: 't:1', mode: 'stage', land: 'mul', d: 1, solvedBy: 'first', xp, combo: 1, q: { land: 'mul', d: 1, a: 12, b: 3, prompt: '12×3', answer: 36 }, primes: [], kira: false, marks: {}, card: null }, now);
  wins.forEach(i => store.commit({ type: 'speedEnd', eid: 't:w' + i, mode: 'vs', rival: i, shards: 10, won: true, stars: 1, ms: 50000 }, now));
  if (settings) store.commit({ type: 'settings', eid: 't:s', patch: settings }, now);
  return { adv_state_v1: box.getItem('adv_state_v1'), advcfg_view: 'speed' };
}

function handClock() {
  let now = 1000, no = 0;
  const jobs = new Map();
  performance.now = () => now;
  const add = (fn, ms, every) => { jobs.set(++no, { at: now + Math.max(every ? 1 : 0, Number(ms) || 0), fn, every, ms: Math.max(1, Number(ms) || 0) }); return no; };
  window.setTimeout = (fn, ms) => add(fn, ms, false);
  window.setInterval = (fn, ms) => add(fn, ms, true);
  window.clearTimeout = window.clearInterval = id => { jobs.delete(id); };
  window.go = async ms => {
    const end = now + ms;
    for (;;) {
      const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, job] = next;
      now = Math.max(now, job.at);
      if (job.every) job.at += job.ms; else jobs.delete(id);
      job.fn();
      await Promise.resolve();
    }
    now = end;
  };
  document.addEventListener('DOMContentLoaded', () => {
    const A = window.ADV_APP, commit = A.commit;
    window.sent = [];
    A.commit = ev => { window.sent.push(ev); return commit(ev); };
  }, { once: true, capture: true });
}

const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29];
const go = (p, ms) => p.page.evaluate(x => window.go(x), ms);
const saved = p => p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
const session = p => p.page.evaluate(() => localStorage.getItem('adv_session_v1'));
const text = (p, css) => p.page.locator(css).first().textContent();
const numberOf = async p => Number(await text(p, '.adv-sp-number'));
const score = (p, who) => p.page.locator(`[data-who="${who}"] .adv-sp-score`).textContent().then(Number);
const seconds = async p => parseInt(await text(p, '.adv-sp-time b'), 10);
const button = (p, name) => p.page.getByRole('button', { name, exact: true });
const frozen = p => p.page.locator('.adv-sp-ice').isVisible();
const hide = (p, on) => p.page.evaluate(x => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => x });
  document.dispatchEvent(new Event('visibilitychange'));
}, on);
const reload = async p => { await p.page.reload(); await p.page.waitForLoadState('load'); };

await runChecks(async ({ open, check, checkPage, shot }) => {
  const snap = async (p, name) => { if (shotDir) await shot(p, path.join(shotDir, name + '.png')); };
  const start = async (opts, name) => {
    const p = await open('', { init: handClock, storage: record(opts && opts.record), ...opts });
    await button(p, name || 'もちたと たいけつ').click();
    return p;
  };
  // 今の数に効く手を1つ打つ。press は「何番目のキーか（素数だ！は -1）」を受けて押す
  async function hit(p, press) {
    const n = await numberOf(p);
    if (!n) { await go(p, 100); return false; }
    const keys = await p.page.locator('.adv-sp-key').count();
    await press(PRIMES.slice(0, keys).findIndex(q => n % q === 0));
    await go(p, 60);
    return true;
  }
  const byMouse = p => i => (i < 0 ? p.page.locator('.adv-sp-declare') : p.page.locator('.adv-sp-key').nth(i)).click();
  const byKeyboard = p => i => p.page.keyboard.press(i < 0 ? 'p' : '1234567890'[i]);
  async function winMatch(p, press) {
    await go(p, 3050);
    for (let i = 0; i < 80 && await p.page.locator('.adv-sp-key').count() && await score(p, 'me') < 10; i++) await hit(p, press);
  }
  const closeParty = async p => {
    for (let i = 0; i < 40; i++) {
      await go(p, 800);
      const more = p.page.locator('.adv-cel .adv-btn--main');
      if (await more.count()) await more.click(); else if (i > 5) return;
    }
  };

  /* 見本の3場面 */
  for (const scene of SCENES) for (const width of SIZES) for (const theme of ['day', 'night']) {
    const name = `${scene} ${width} ${theme}`;
    const p = await open(`#demo=${scene}&still=1${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: { pf_x: '1' } });
    await checkPage(p, name);
    check(name + ': 保存に何も書かない', await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
    if (scene === 'speed-select') {
      check(name + ': 3人目まで開いている', await p.page.locator('.adv-sp-tile:not([data-locked])').count() === 3);
      check(name + ': ★3の相手は半分と書く', (await text(p, '.adv-sp-hero')).includes('けいけんち はんぶん'));
    }
    if (scene === 'speed-match') {
      check(name + ': 5対4', await score(p, 'me') === 5 && await score(p, 'cpu') === 4);
      const before = await p.page.locator('.adv-sp-field').innerHTML();
      await p.page.waitForTimeout(300);
      check(name + ': 止め絵は動かない', before === await p.page.locator('.adv-sp-field').innerHTML());
      const box = await p.page.locator('.adv-sp-declare').boundingBox();
      check(name + ': キーまで1画面に入る', box.y + box.height <= (width === 1280 ? 800 : 812), box);
    }
    if (scene === 'speed-result') check(name + ': 次の相手が主ボタン', await text(p, '.adv-btn--main') === 'つぎの あいて はねすけ');
    await p.close();
  }
  for (const scene of SCENES) {
    const p = await open(`#demo=${scene}&still=1`, { width: 320, fontScale: 2 });
    await checkPage(p, `${scene} 文字200%`);
    await p.close();
    const live = await open(`#demo=${scene}`);
    await live.page.waitForTimeout(1500);
    await checkPage(live, `${scene} 動く`, { noTap: true });
    check(`${scene} 動く: 保存に何も書かない`, await live.page.evaluate(() => localStorage.length) === 0);
    await live.close();
  }

  /* Lv2 より前は始められない */
  {
    const p = await open('', { init: handClock, storage: record({ xp: 0 }) });
    await snap(p, 'state-lv1');
    check('Lv1: 全部とじている', await p.page.locator('.adv-sp-tile[data-locked]').count() === 8);
    check('Lv1: ひらく条件を言う', (await text(p, '.adv-sp-hero')).includes('Lv2 で ひらくよ'));
    check('Lv1: 対戦のボタンが無い', await p.page.getByRole('button', { name: /たいけつ|タイムアタック/ }).count() === 0);
    await p.close();
  }

  /* マウスで1戦して勝つ → 結果 → 記録 → 二重に入らない */
  {
    const p = await start({ reduced: true });
    check('秒読みの間は数を出さない', await numberOf(p) === 0 && await text(p, '.adv-sp-count') === '3');
    check('対戦の印がある', JSON.parse(await session(p)).data.mode === 'speed');
    await winMatch(p, byMouse(p));
    check('10こで 勝ち', await score(p, 'me') === 10);
    await go(p, 2000);
    check('結果: 勝ちの見出し', await text(p, 'h1') === 'やった！ もちたに かった！', await text(p, 'h1'));
    const s1 = await saved(p), r0 = s1.speed.rivals[0];
    check('記録: 勝ちが1つ', r0.wins === 1 && r0.losses === 0 && r0.stars >= 1, r0);
    check('記録: 経験値が増えた', s1.xp >= 60 + 10 * 6 + 80, s1.xp);
    check('対戦の印が消えた', await session(p) === null);
    check('送ったのは1回', await p.page.evaluate(() => window.sent.length) === 1);
    await p.page.evaluate(() => window.ADV_APP.commit(window.sent[0]));
    check('同じ結果をもう一度送っても増えない', (await saved(p)).xp === s1.xp && (await saved(p)).speed.rivals[0].wins === 1);
    await closeParty(p);
    await checkPage(p, '結果の画面');
    await button(p, 'つぎの あいて カタリン').click();
    check('次の相手と始まる', (await text(p, 'h1')) === 'カタリンと たいけつ');
    await p.close();
  }

  /* 何もしないで負ける。結果まで行く */
  {
    const p = await start({ reduced: true });
    await go(p, 95000);
    await go(p, 3000);
    check('負け: 見出しは「おしい！」', /^おしい！ あと \d+こ$/.test(await text(p, 'h1')), await text(p, 'h1'));
    const s = await saved(p);
    check('負け: 記録', s.speed.rivals[0].losses === 1 && s.speed.rivals[0].wins === 0, s.speed.rivals);
    check('負け: 「まけ」「ざんねん」を大きく出さない', !/まけ|ざんねん/.test(await text(p, '.adv-sp-end')));
    check('負け: 主ボタンは もういちど', await text(p, '.adv-btn--main') === 'もういちど');
    check('負け: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* キーボードだけで1戦。押しっぱなしは無視・マウスの後の Enter は「素数だ！」になる */
  {
    const p = await open('', { init: handClock, storage: record(), reduced: true });
    for (let i = 0; i < 30 && await p.page.evaluate(() => document.activeElement.textContent) !== 'もちたと たいけつ'; i++) await p.page.keyboard.press('Tab');
    await p.page.keyboard.press('Enter');
    await go(p, 3050);
    const n = await numberOf(p), first = PRIMES.findIndex(q => n % q === 0);
    await p.page.keyboard.down('1234567890'[first]);
    await p.page.keyboard.down('1234567890'[first]);   // 2回目は repeat
    await p.page.keyboard.up('1234567890'[first]);
    check('押しっぱなしは1回だけ', await score(p, 'me') === 1);
    await go(p, 60);
    await winMatch(p, byKeyboard(p));
    await go(p, 2000);
    check('キーボードだけで勝てる', (await text(p, 'h1')).startsWith('やった！'), await text(p, 'h1'));
    await closeParty(p);
    check('キーボード: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await start({ reduced: true });
    await go(p, 3050);
    await hit(p, byMouse(p));
    for (let i = 0; i < 30 && [0, 2, 3, 5, 7].includes(await numberOf(p)); i++) await go(p, 300);
    await go(p, 300);
    const me = await score(p, 'me');
    await p.page.keyboard.press('Enter');
    check('マウスの後の Enter は「素数だ！」（早すぎるので おてつき）', await frozen(p) && await score(p, 'me') === me);
    check('理由を文で言う', /は まだ われるよ$/.test(await text(p, '.adv-sp-line')), await text(p, '.adv-sp-line'));
    await p.close();
  }

  /* おてつき・古い手 */
  {
    const p = await start({ reduced: true });
    await go(p, 3050);
    await go(p, 300);
    const n = await numberOf(p), bad = [2, 3, 5, 7].findIndex(q => n % q !== 0), good = [2, 3, 5, 7].findIndex(q => n % q === 0);
    await p.page.locator('.adv-sp-key').nth(bad).dispatchEvent('pointerdown', { button: 0 });
    check('おてつき: 氷が出る', await frozen(p));
    const me = await score(p, 'me');
    await p.page.keyboard.press('1234'[good]);
    await go(p, 900);
    await p.page.keyboard.press('1234'[good]);
    check('おてつき: 0.9秒は効かない', await frozen(p) && await score(p, 'me') === me && await numberOf(p) === n);
    await go(p, 150);
    check('おてつき: 1.0秒で とける', !await frozen(p));
    await p.page.keyboard.press('1234'[good]);
    check('おてつき: とけたら効く', await score(p, 'me') === me + 1);
    // 数が変わった直後（250ms より前）の、割れないキー
    let tried = false;
    for (let i = 0; i < 40 && !tried; i++) {
      const now = await numberOf(p), wrong = [2, 3, 5, 7].findIndex(q => now % q !== 0);
      if (now && wrong >= 0) {
        await p.page.keyboard.press('1234'[wrong]);
        check('数が変わった直後の押しまちがいに罰が無い', !await frozen(p), now);
        tried = true;
      } else await hit(p, byKeyboard(p));
    }
    check('数が変わった直後の場面を作れた', tried);
    await p.close();
  }

  /* 画面を隠す → 止まる → 「つづける」まで動かない */
  {
    const p = await start({ reduced: true });
    await go(p, 5000);
    const n = await numberOf(p), sec = await seconds(p), cpu = await score(p, 'cpu');
    await hide(p, true);
    check('隠すと数が消える', await text(p, '.adv-sp-number') === '' && await p.page.locator('.adv-sp-creature').isHidden());
    await go(p, 30000);
    await hide(p, false);
    await go(p, 20000);
    check('戻っても動かない', await seconds(p) === sec && await score(p, 'cpu') === cpu && await text(p, '.adv-sp-number') === '');
    check('つづける にフォーカスがある', await p.page.evaluate(() => document.activeElement.textContent) === 'つづける');
    await checkPage(p, '止めた時');
    await button(p, 'つづける').click();
    check('同じ数から続く', await numberOf(p) === n && Math.abs(await seconds(p) - sec) <= 1);
    await go(p, 20000);
    check('続きは相手も動く', await score(p, 'cpu') > cpu);
    await p.page.keyboard.press('Escape');
    check('Esc で止まる', await button(p, 'つづける').isVisible());
    await button(p, 'やめる').click();
    await p.page.locator('dialog').getByRole('button', { name: 'もどる' }).click();
    check('やめない と答えると止まったまま', await button(p, 'つづける').isVisible());
    await button(p, 'やめる').click();
    await p.page.locator('dialog').getByRole('button', { name: 'やめる' }).click();
    check('やめると相手えらびへ', await text(p, 'h1') === '素数スピード' && await p.page.locator('.adv-sp-stopped').count() === 0);
    check('やめても記録しない', !(await saved(p)).speed.rivals[0] && await p.page.evaluate(() => window.sent.length) === 0);
    const html = await p.page.locator('#adv-main').innerHTML();
    await go(p, 100000);
    check('離れた後に何も動かない', html === await p.page.locator('#adv-main').innerHTML() && await p.page.evaluate(() => window.sent.length) === 0);
    check('止める・やめる: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 対戦中に「戻る」やホームへ。再読み込み */
  {
    const p = await open('', { init: handClock, storage: { ...record(), advcfg_view: 'home' }, reduced: true });
    await p.page.evaluate(() => window.ADV_APP.go('speed'));
    await button(p, 'もちたと たいけつ').click();
    await go(p, 6000);
    await p.page.goBack();
    await p.page.waitForFunction(() => document.documentElement.dataset.view === 'home');
    await p.page.evaluate(() => { window.changes = 0; new MutationObserver(l => { window.changes += l.length; }).observe(document.querySelector('#adv-main'), { childList: true, subtree: true, attributes: true, characterData: true }); });
    await go(p, 100000);
    check('ブラウザの戻る: タイマーが残らない', await p.page.evaluate(() => window.changes) === 0 && await p.page.evaluate(() => window.sent.length) === 0);
    check('ブラウザの戻る: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await start({ reduced: true });
    const before = JSON.stringify(await saved(p));
    await go(p, 8000);
    await reload(p);
    check('再読み込み: ちゅうだんの知らせ', await text(p, '.adv-sp-stopped') === 'さっきの たいけつは ちゅうだん しました');
    check('再読み込み: 記録は変わらない', JSON.stringify(await saved(p)) === before);
    check('再読み込み: 印が消えた', await session(p) === null);
    await reload(p);
    check('もう一度開くと知らせは無い', await p.page.locator('.adv-sp-stopped').count() === 0 && await text(p, 'h1') === '素数スピード');
    await p.close();
  }

  /* ひとりで タイムアタック */
  {
    const p = await open('', { init: handClock, storage: record(), reduced: true });
    await p.page.getByRole('button', { name: /タイムアタック/ }).click();
    await go(p, 3050);
    for (let i = 0; i < 6;) if (await hit(p, byKeyboard(p))) i += 1;
    check('ひとり: 6こ', await score(p, 'me') === 6);
    await snap(p, 'state-solo');
    await go(p, 62000);
    await go(p, 2000);
    await snap(p, 'state-solo-end');
    check('ひとり: 結果', await text(p, 'h1') === '6こ とれた！' && await text(p, '.adv-sp-end-best') === 'はじめての きろく！', await text(p, '.adv-sp-end'));
    const s = await saved(p);
    check('ひとり: 自己ベストと経験値', s.speed.soloBest[1] === 6 && s.xp >= 72, s.speed);
    check('ひとり: 60秒で終わる', Math.abs(await p.page.evaluate(() => window.sent[0].ms) - 60000) <= 100);
    await closeParty(p);
    await button(p, 'あいてえらびへ').click();
    check('ひとり: えらぶ画面に自己ベスト', (await text(p, '.adv-sp-solo')).includes('じこベスト 6こ'));
    check('ひとり: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 同点で時間切れ → 延長 → 次の1こで決まる（相手が手を出さない形にして、必ず 0対0 で迎える） */
  {
    const p = await open('', { init: handClock, storage: record(), reduced: true });
    await p.page.evaluate(() => { window.ADV_SPEED.speedCpuPlan = () => null; });
    await button(p, 'もちたと たいけつ').click();
    await go(p, 94000);
    check('延長: 文と時計', await text(p, '.adv-sp-line') === 'つぎの 1こで きまる！' && await text(p, '.adv-sp-time b') === 'えんちょう');
    await snap(p, 'state-overtime');
    while (!await hit(p, byKeyboard(p)));
    await go(p, 2000);
    check('延長: 1こで勝ち', (await text(p, 'h1')).startsWith('やった！') && await p.page.locator('.adv-sp-end-score b').allTextContents().then(l => l.join()) === '1,0');
    await p.close();
  }

  /* 相手だけが 9こ・相手のおてつき・負け（絵で見る場面） */
  {
    const p = await start({ reduced: true });
    let ice = false;
    for (let i = 0; i < 900 && await p.page.locator('.adv-sp-key').count() && await score(p, 'cpu') < 9; i++) {
      await go(p, 200);
      if (!ice && await p.page.locator('[data-who="cpu"] .adv-ice').count()) { ice = true; await snap(p, 'state-cpu-ice'); }
    }
    await go(p, 1800); await p.page.waitForTimeout(100);
    check('相手が 9こ: 文と空気', await p.page.locator('.adv-sp-match').getAttribute('data-last') === 'cpu', await score(p, 'cpu'));
    await snap(p, 'state-cpu-last');
    await go(p, 30000); await go(p, 2500); await snap(p, 'state-lose');
    await p.close();
  }

  /* 1日の回数の上限 */
  {
    const p = await open('', { init: handClock, storage: record({ wins: [0, 1, 2], settings: { dailyLimit: 3 } }), reduced: true });
    await p.page.locator('.adv-sp-hero-acts .adv-btn--main').click();
    check('上限: 始めずに案内', await p.page.locator('dialog h2').textContent() === 'きょうは ここまで。また あした' && await p.page.locator('.adv-sp-match').count() === 0);
    await p.close();
  }

  /* いちばん多い並び（8人目）・小さい画面・動く時の絵 */
  for (const [width, height] of [[375, 812], [375, 640], [320, 640], [812, 375], [1280, 720]]) {
    const p = await start({ width, height, reduced: true, record: { wins: [0, 1, 2, 3, 4, 5, 6] } }, 'ソスキングと たいけつ');
    await go(p, 3100);
    const name = `8人目 ${width}×${height}`;
    await checkPage(p, name);
    const sizes = await p.page.locator('.adv-sp-key').evaluateAll(l => l.map(k => k.getBoundingClientRect()).map(r => Math.min(r.width, r.height)));
    check(name + ': キー10こ・48px以上', sizes.length === 10 && Math.min(...sizes) >= 48, sizes);
    const box = await p.page.locator('.adv-sp-declare').boundingBox();
    check(name + ': 1画面に入る', box.y + box.height <= height, box);
    await snap(p, `rival8-${width}x${height}`);
    await p.close();
  }
  /* 動きを控えない1戦（かけらが飛ぶ・印が取れる・氷）を最後まで */
  {
    const p = await start({});
    const wait = ms => p.page.waitForTimeout(ms);
    const both = async ms => { await Promise.all([go(p, ms), wait(ms)]); };
    await wait(250); await snap(p, 'live-count');
    await go(p, 3050); await both(500); await snap(p, 'live-number');
    for (let i = 0; i < 20 && await score(p, 'me') < 3; i++) { await hit(p, byKeyboard(p)); await both(400); }
    while (!await numberOf(p)) await go(p, 100);
    await both(400);
    const n = await numberOf(p), good = PRIMES.findIndex(q => n % q === 0);
    await p.page.keyboard.press('1234'[good]);
    for (const [ms, label] of [[100, '01'], [200, '03'], [500, '08']]) { await both(ms); await snap(p, 'live-take-' + label); }
    while (!await numberOf(p)) await go(p, 100);
    await both(400);
    const m2 = await numberOf(p);
    await p.page.keyboard.press('1234'[[2, 3, 5, 7].findIndex(q => m2 % q !== 0)]);
    await both(300); await snap(p, 'live-ice');
    await go(p, 1000);
    for (let i = 0; i < 40 && await score(p, 'me') < 9; i++) await hit(p, byKeyboard(p));
    while (!await numberOf(p)) await go(p, 100);
    await wait(1800); await go(p, 1800); await snap(p, 'live-last');
    await p.page.keyboard.press('Escape'); await wait(200); await snap(p, 'live-paused');
    await p.page.keyboard.press('Escape');
    for (let i = 0; i < 9 && await score(p, 'me') < 10; i++) await hit(p, byKeyboard(p));
    await wait(350); await snap(p, 'live-win');
    await go(p, 2000); await both(1300); await snap(p, 'live-result');
    await closeParty(p);
    check('動く1戦: 勝って結果へ', (await text(p, 'h1')).startsWith('やった！'));
    check('動く1戦: 飛んだ絵が残らない', await p.page.locator('.adv-sp-fly, .adv-sp-mark').count() === 0);
    check('動く1戦: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
});
