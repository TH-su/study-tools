// 素数スピードの画面（相手えらび・対戦・結果・ひとり）の機械の確かめ。
//   node tests/speed-check.mjs                 確かめだけ
//   node tests/speed-check.mjs --shots <場所>   動きの途中（秒読み・取った直後・おてつき・最後の1こ・止めた時）の絵も撮る
// 90秒を待たないよう、ページの時計とタイマーを試験の手で進める（go(ミリ秒)）。画面のコードは何も知らない。
import path from 'node:path';
import { createRequire } from 'node:module';
import { runChecks, SIZES, SHORT, TINY } from './lib.mjs';

const require = createRequire(import.meta.url);
const STORE = require('../adventure-store.js');
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCENES = ['speed-select', 'speed-match', 'speed-result'];

// 遊んだ時と同じ出来事を当てて作った記録。wins は勝っておく相手の番号
function record({ xp = 60, wins = [], stars = 1, settings } = {}) {
  const box = STORE.memoryStorage(), now = Date.now(), store = STORE.create();
  store.open({ storage: box, now });
  store.commit({ type: 'profile', eid: 't:p', name: 'ハル', onboarded: true }, now);
  if (xp) store.commit({ type: 'answer', eid: 't:1', mode: 'stage', land: 'mul', d: 1, solvedBy: 'first', xp, combo: 1, q: { land: 'mul', d: 1, a: 12, b: 3, prompt: '12×3', answer: 36 }, primes: [], kira: false, marks: {}, card: null }, now);
  wins.forEach(i => store.commit({ type: 'speedEnd', eid: 't:w' + i, mode: 'vs', rival: i, shards: 10, won: true, stars, ms: 50000 }, now));
  if (settings) store.commit({ type: 'settings', eid: 't:s', patch: settings }, now);
  return { adv_state_v1: box.getItem('adv_state_v1'), advcfg_view: 'speed' };
}

function handClock() {
  let now = 1000, no = 0, seed = 20261226;
  Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };   // 毎回同じ対戦になるように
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
const matchMark = p => p.page.evaluate(() => sessionStorage.getItem('advcfg_speed_match'));   // 21節（S13）: 対戦の印は、戦いのやりかけと別の鍵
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

// 相手の手を試験が決める。window.cpuDoes が 'wait'（打たない）・'miss'（0.5秒後に おてつき）・'take'（0.5秒後に取る）
function leadCpu() {
  document.addEventListener('DOMContentLoaded', () => {
    window.cpuDoes = 'wait';
    window.ADV_SPEED.speedCpuPlan = s => {
      if (s.mode !== 'vs' || s.phase !== 'play' || window.cpuDoes === 'wait') return null;
      const right = s.keys.find(p => s.rem % p === 0), wrong = s.keys.find(p => s.rem % p !== 0);
      const action = window.cpuDoes === 'miss' ? (wrong ? { type: 'tap', p: wrong } : { type: 'declare' }) : right ? { type: 'tap', p: right } : { type: 'declare' };
      return { delay: Math.max(350, s.cpuFrom - s.t + 500), action, step: s.step };
    };
  }, { once: true, capture: true });
}
const noMouse = () => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = q => (/hover/.test(q) ? { matches: false, addEventListener() {}, removeEventListener() {} } : real(q));
};
const PLAY_PARTS = ['.adv-sp-number', '.adv-sp-key', '.adv-sp-declare'];

await runChecks(async ({ open, check, checkPage, shot, inView, settled }) => {
  const snap = async (p, name) => { if (shotDir) await shot(p, path.join(shotDir, name + '.png')); };
  const start = async (opts, name) => {
    const p = await open('', { init: opts && opts.lead ? `(${handClock})(); (${leadCpu})(); ${opts.lead === 'touch' ? `(${noMouse})();` : ''}` : handClock, storage: record(opts && opts.record), ...opts });
    await button(p, name || 'もちたと たいけつ').click();
    return p;
  };
  // 今の数に効く手を1つ打つ。press は「何番目のキーか（素数だ！は -1）」を受けて押す
  async function hit(p, press) {
    const n = await numberOf(p);
    if (!n) { await go(p, 100); return false; }
    const keys = await p.page.locator('.adv-sp-key').count();
    await press(PRIMES.slice(0, keys).findIndex(q => n % q === 0));
    await go(p, 100);   // 80ms 以内の同じキーは二度押しよけで捨てられる（20節 20-7）
    return true;
  }
  const byMouse = p => i => (i < 0 ? p.page.locator('.adv-sp-declare') : p.page.locator('.adv-sp-key').nth(i)).click();
  const byKeyboard = p => i => p.page.keyboard.press(i < 0 ? 'p' : '1234567890'[i]);
  async function winMatch(p, press) {
    await go(p, 3050);
    for (let i = 0; i < 80 && await p.page.locator('.adv-sp-key').count() && await score(p, 'me') < 10; i++) await hit(p, press);
  }
  // 自分は動かず、数が出るまで進める。prefer(数) が真の数だけを待つなら、相手に取らせながら進める
  const untilNumber = async (p, want = () => true) => {
    for (let i = 0; i < 200; i++) { const n = await numberOf(p); if (n && want(n)) return n; await go(p, 100); }
    return 0;
  };
  const cpuDoes = (p, what) => p.page.evaluate(x => { window.cpuDoes = x; }, what);
  const wrongKey = n => [2, 3, 5, 7].findIndex(q => n % q !== 0);
  const spoken = p => text(p, '#adv-say');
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
      check(name + ': 20節 おてつきの決まりを書く', (await text(p, '.adv-sp-about')).endsWith('おてつきすると かけらが 1こ あいてに わたる'), await text(p, '.adv-sp-about'));
      check(name + ': 20節 ふりがな', await p.page.locator('h1 ruby').count() === 1);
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
    if (scene !== 'speed-match') await settled(live.page, { quiet: 500 });   // 対戦は手が続いて止まらないので、始まった所をそのまま見る
    else await live.page.waitForFunction(() => Number(document.querySelector('.adv-sp-number').textContent) > 0, null, { timeout: 8000 });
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
    check('21節 対戦の印がある・戦いのやりかけは置かない', await matchMark(p) === '1' && await session(p) === null);
    await winMatch(p, byMouse(p));
    check('10こで 勝ち', await score(p, 'me') === 10);
    await go(p, 2000);
    check('結果: 勝ちの見出し', await text(p, 'h1') === 'やった！ もちたに かった！', await text(p, 'h1'));
    const s1 = await saved(p), r0 = s1.speed.rivals[0];
    check('記録: 勝ちが1つ', r0.wins === 1 && r0.losses === 0 && r0.stars >= 1, r0);
    check('記録: 経験値が増えた', s1.xp >= 60 + 10 * 6 + 80, s1.xp);
    check('21節 対戦の印が消えた', await matchMark(p) === null);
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
    const gap = await p.page.locator('.adv-sp-end-score b').allTextContents().then(l => l[1] - l[0]);
    const want = gap <= 2 ? `おしい！ あと ${gap}こ` : gap <= 5 ? 'いい しょうぶ！' : 'ここから つよく なろう！';
    check('20節 負け: 見出しは点の差で変わる（大差で「おしい」と言わない）', await text(p, 'h1') === want, [gap, await text(p, 'h1')]);
    const s = await saved(p);
    check('負け: 記録', s.speed.rivals[0].losses === 1 && s.speed.rivals[0].wins === 0, s.speed.rivals);
    check('負け: 「まけ」「ざんねん」を大きく出さない', !/まけ|ざんねん/.test(await text(p, '.adv-sp-end')));
    check('負け: 主ボタンは もういちど（やさしめの時は、もう下げない）', await text(p, '.adv-btn--main') === 'もういちど');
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
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    await hit(p, byMouse(p));
    while (PRIMES.concat(0).includes(await numberOf(p))) await hit(p, byMouse(p));
    await go(p, 300);
    const me = await score(p, 'me');
    await p.page.keyboard.press('Enter');
    check('マウスの後の Enter は「素数だ！」（早すぎるので おてつき）', await frozen(p) && await score(p, 'me') === me - 1);   // 20節 20-7: 罰で1こ減る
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
    await p.close();
  }

  /* 20節 20-7: おてつきをした側の かけら1こが、相手にわたる */
  {
    const p = await start({ reduced: true, lead: true });
    const both = async () => [await score(p, 'me'), await score(p, 'cpu')].join();
    const lit = who => p.page.locator(`[data-who="${who}"] .adv-sp-slots i[data-on]`).count();
    const wrong = async () => { const n = await untilNumber(p); await go(p, 300); await p.page.keyboard.press('1234'[wrongKey(n)]); await go(p, 100); };
    await go(p, 3050);
    await wrong();
    check('20節 0この時の おてつき: 相手だけ 1こ', await both() === '0,1' && await lit('cpu') === 1, await both());
    check('20節 おてつき: 氷の札に行き先', await text(p, '.adv-sp-ice') === 'おてつき1こ もちたへ', await text(p, '.adv-sp-ice'));
    check('20節 おてつき: 相手に ＋1 の印だけ', await p.page.locator('[data-who="cpu"] .adv-sp-change').textContent() === '＋1' && await p.page.locator('[data-who="me"] .adv-sp-change').isHidden());
    check('20節 おてつき: 読み上げは1回で全部', /^おてつき。\d+は .*われ.*。かけらが 1こ もちたに わたった。0たい1$/.test(await spoken(p)), await spoken(p));
    await go(p, 1500);
    check('20節 おてつき: 印は消える', await p.page.locator('.adv-sp-change:visible').count() === 0);
    while (!await hit(p, byKeyboard(p)));
    await go(p, 200);
    while (!await hit(p, byKeyboard(p)));
    check('2こ取った', await both() === '2,1', await both());
    await wrong();
    check('20節 おてつき: 自分の1こが相手へ', await both() === '1,2' && await lit('me') === 1 && await lit('cpu') === 2, await both());
    check('20節 おてつき: −1 と ＋1', (await p.page.locator('.adv-sp-change').allTextContents()).join() === '−1,＋1');
    await go(p, 1500);
    // 相手のおてつきは、こちらへ来る
    await cpuDoes(p, 'miss');
    while (!await hit(p, byKeyboard(p)));
    const before = [await score(p, 'me'), await score(p, 'cpu')];
    for (let i = 0; i < 40 && await score(p, 'cpu') === before[1]; i++) await go(p, 50);
    await cpuDoes(p, 'wait');
    check('20節 相手の おてつき: こちらへ 1こ', await both() === [before[0] + 1, before[1] - 1].join(), [before, await both()]);
    check('20節 相手の おてつき: 文と氷', await text(p, '.adv-sp-line') === 'もちたが おてつき！ 1こ もらった！' && await p.page.locator('[data-who="cpu"] .adv-ice').count() === 1, await text(p, '.adv-sp-line'));
    await go(p, 1100);
    check('20節 相手の おてつき: とけたら しょんぼり', await p.page.locator('[data-who="cpu"] .adv-ice').count() === 0 && await p.page.locator('[data-who="cpu"] .adv-sp-face').innerHTML() === await p.page.evaluate(() => window.ADV_APP.art(window.ADV_APP.rivalArt(0, 'sad')).outerHTML));
    check('20節 おてつき: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 20節 20-7: 罰のかけらで 10こに届いたら、そこで決着 */
  {
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    for (let i = 0; i < 60 && await score(p, 'me') < 9; i++) await hit(p, byKeyboard(p));
    await go(p, 2500);
    check('20節 あと1こ: 相手は あせった顔', await p.page.locator('[data-who="cpu"] .adv-sp-face').innerHTML() === await p.page.evaluate(() => window.ADV_APP.art(window.ADV_APP.rivalArt(0, 'sad')).outerHTML));
    await untilNumber(p);
    // 9こから おてつきで 8こへ戻ると、「あと1こ」の空気も戻る
    await p.page.keyboard.press('1234'[wrongKey(await numberOf(p))]);
    await go(p, 100);
    check('20節 9こから8こへ戻ると「あと1こ」が消える', await score(p, 'me') === 8 && await p.page.locator('.adv-sp-match').getAttribute('data-last') === '', await score(p, 'me'));
    await go(p, 1200);
    for (let i = 0; i < 20 && await score(p, 'me') < 9; i++) await hit(p, byKeyboard(p));
    await untilNumber(p);
    // 相手の考え直しは、自分のおてつき（数は変わらない）では起きないので、続きから考えさせる
    await cpuDoes(p, 'miss');
    await p.page.keyboard.press('Escape'); await p.page.keyboard.press('Escape');
    for (let i = 0; i < 40 && await p.page.locator('.adv-sp-match[data-over]').count() === 0; i++) await go(p, 50);
    check('20節 相手の おてつきで 10こ: そこで勝ち', await score(p, 'me') === 10 && await text(p, '.adv-sp-count') === 'やった！', await score(p, 'me'));
    check('20節 決着の後に氷が残らない', await p.page.locator('.adv-ice').count() === 0 && !await frozen(p));
    await go(p, 2100);
    check('20節 結果へ進む・強さも記録する', (await text(p, 'h1')).startsWith('やった！') && (await saved(p)).speed.rivals[0].beat === 'easy', (await saved(p)).speed.rivals);
    check('20節 決着: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 20節 20-7: 数が変わった直後の押しまちがい。相手が取った時だけ見のがす */
  {
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    const split = n => PRIMES.slice(0, 4).filter(q => n % q === 0 && n > q && (n / q) % q !== 0);
    let own = false, his = false;
    for (let i = 0; i < 120 && !(own && his); i++) {
      const n = await untilNumber(p), first = PRIMES.find(q => n % q === 0), key = '1234'[PRIMES.indexOf(first)];
      if (split(n)[0] !== first) { await hit(p, byKeyboard(p)); continue; }
      const me = await score(p, 'me');
      if (!own) {
        await p.page.keyboard.press(key); await go(p, 100); await p.page.keyboard.press(key); await go(p, 50);
        check('20節 自分で取った直後（80msより後）の同じキーは、今の数で判定する', await frozen(p) && await score(p, 'me') === me, [n, me, await score(p, 'me')]);
        own = true;
        await go(p, 1100);
        continue;
      }
      await cpuDoes(p, 'take');
      await p.page.keyboard.press('Escape'); await p.page.keyboard.press('Escape');
      const cpu = await score(p, 'cpu');
      for (let k = 0; k < 60 && await score(p, 'cpu') === cpu; k++) await go(p, 20);
      await cpuDoes(p, 'wait');
      await p.page.keyboard.press(key); await go(p, 50);
      check('20節 相手が取った直後の、前の数なら正しい手には罰が無い', !await frozen(p) && await score(p, 'me') === me, [n, await numberOf(p)]);
      his = true;
    }
    check('数が変わった直後の場面を2つとも作れた', own && his);
    await p.close();
  }
  /* 二度押しよけ: 80ms 以内の同じキーは何も起きない */
  {
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    const n = await numberOf(p), key = '1234'[PRIMES.findIndex(q => n % q === 0)];
    await p.page.keyboard.press(key); await go(p, 60); await p.page.keyboard.press(key); await go(p, 10);
    check('20節 二度押し: 点も罰も1回分だけ', await score(p, 'me') === 1 && !await frozen(p), await score(p, 'me'));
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
    const view = () => p.page.evaluate(() => document.documentElement.dataset.view);
    await p.page.goBack();
    await button(p, 'つづける').waitFor();
    check('20節 対戦中の戻る: 離れずに「とめる」', await view() === 'speed' && await text(p, '.adv-sp-number') === '');
    await button(p, 'つづける').click();
    check('20節 対戦中の戻る: つづけられる', await numberOf(p) > 0);
    await p.page.goBack();
    await button(p, 'つづける').waitFor();
    await p.page.goBack();
    await p.page.locator('dialog').getByRole('button', { name: 'もどる' }).click();
    check('20節 止めた後の戻る: やめない と答えると残る', await view() === 'speed');
    await p.page.goBack();
    await p.page.locator('dialog').getByRole('button', { name: 'やめる' }).click();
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
    check('21節 再読み込み: 印が消えた', await matchMark(p) === null);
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
    await go(p, 1800); await settled(p.page);
    check('相手が 9こ: 文と空気', await p.page.locator('.adv-sp-match').getAttribute('data-last') === 'cpu', await score(p, 'cpu'));
    await snap(p, 'state-cpu-last');
    await go(p, 30000); await go(p, 2500); await snap(p, 'state-lose');
    await p.close();
  }

  /* 20節 強さの勧め: 記録から始まり、選んだ強さで始まり、結果で変わる */
  {
    const p = await open('', { init: `(${handClock})(); (${leadCpu})();`, storage: record({ wins: [0] }), reduced: true });
    const on = () => p.page.locator('.adv-sp-level[aria-pressed="true"]').textContent();
    check('20節 強さ: 初めての相手は やさしめ', await on() === 'やさしめ', await on());
    await p.page.locator('.adv-sp-tile').first().click();
    check('20節 強さ: 勝った相手は ふつう', await on() === 'ふつう' && (await text(p, '.adv-sp-strength')).includes('おすすめは ふつう'), await on());
    await button(p, 'つよめ').click();
    await button(p, 'もちたと たいけつ').click();
    await cpuDoes(p, 'take');
    await go(p, 95000); await go(p, 3000);
    await cpuDoes(p, 'wait');
    check('20節 結果: 大差の負けは やさしめを勧める', await text(p, '.adv-btn--main') === 'やさしめで もういちど' && (await text(p, '.adv-sp-end-tip')).startsWith('やさしめに すると'), await text(p, '.adv-sp-end'));
    check('20節 強さ: 選んだ強さを記録へ渡す', await p.page.evaluate(() => window.sent[0].strength) === 'hard');
    await closeParty(p);
    await p.page.locator('.adv-btn--main').click();
    await winMatch(p, byKeyboard(p));
    await go(p, 2000);
    check('20節 強さ: 勧めた強さで始まった', await p.page.evaluate(() => window.sent[1].strength) === 'easy');
    const margin = await p.page.locator('.adv-sp-end-score b').allTextContents().then(l => l[0] - l[1]);
    check('20節 結果: 大差の勝ちは つよめを勧める', margin >= 6 && await button(p, 'つよめに ちょうせん').count() === 1, [margin, await text(p, '.adv-sp-end')]);
    await p.close();
  }
  /* 20節 負けの言葉: 2こ差・4こ差・10こ差。4こ差からは、やさしめの時も次にできる事を言う */
  for (const [mine, want] of [[8, 'おしい！ あと 2こ'], [6, 'いい しょうぶ！'], [0, 'ここから つよく なろう！']]) {
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    for (let i = 0; i < 60 && await score(p, 'me') < mine; i++) await hit(p, byKeyboard(p));
    await cpuDoes(p, 'take');
    await p.page.keyboard.press('Escape'); await p.page.keyboard.press('Escape');
    for (let i = 0; i < 300 && await p.page.locator('.adv-sp-match').count(); i++) await go(p, 300);
    check(`20節 負け: ${mine}対10 は「${want}」`, await text(p, 'h1') === want, await text(p, 'h1'));
    check(`20節 負け: ${mine}対10 の ひとこと`, await p.page.locator('.adv-sp-end-tip').count() === (mine <= 6 ? 1 : 0) && await text(p, '.adv-btn--main') === 'もういちど');
    if (mine === 8) await snap(p, 'state-lose-close');
    await p.close();
  }
  /* 20節 体の印: 3人目から出さない。ひとりは同じ段の相手と同じ */
  for (const [i, name, marks] of [[1, 'カタリン', true], [2, 'はねすけ', false]]) for (const solo of [false, true]) {
    const p = await open('', { init: `(${handClock})(); window.addEventListener('DOMContentLoaded', () => { const A = window.ADV_ART, make = A.creature; window.hints = []; A.creature = o => { window.hints.push(o.hints); return make(o); }; }, { capture: true, once: true });`, storage: record({ wins: [0, 1] }), reduced: true });
    await p.page.locator('.adv-sp-tile').nth(i).click();
    await p.page.locator('.adv-sp-hero-acts .adv-btn').nth(solo ? 1 : 0).click();
    await go(p, 3100);
    const seen = await p.page.evaluate(() => window.hints);
    check(`20節 体の印: ${name}${solo ? 'の段で ひとり' : ''}は ${marks ? 'あり' : 'なし'}`, seen.length > 0 && seen.every(x => x === marks), seen);
    await p.close();
  }
  /* 20節 キーの案内: マウスが無ければ、キーを押すまで出さない。「よーい」の間は薄い */
  {
    const p = await start({ reduced: true, lead: 'touch' });
    const seen = () => p.page.evaluate(() => [getComputedStyle(document.querySelector('.adv-sp-key'), '::after').display !== 'none', document.querySelector('.adv-sp-declare kbd').checkVisibility()].join());
    const faint = () => p.page.locator('.adv-sp-declare').evaluate(e => Number(getComputedStyle(e).opacity));
    check('20節 よーいの間: キーが薄い', await faint() < 0.6, await faint());
    await snap(p, 'state-ready');
    await go(p, 3050);
    check('20節 合図の後: キーが濃い', await faint() === 1);
    check('20節 キーの案内: タッチだけなら出さない', await seen() === 'false,false', await seen());
    await p.page.keyboard.press('x');
    check('20節 キーの案内: キーを押すと出る', await seen() === 'true,true', await seen());
    await p.close();
  }
  /* 20節 ほかの まどで 記録が入れかわった（commit が null）: 結果も演出も出さず、ホームへ */
  {
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    for (let i = 0; i < 60 && await score(p, 'me') < 9; i++) await hit(p, byKeyboard(p));
    await p.page.evaluate(other => localStorage.setItem('adv_state_v1', other), record({ xp: 40 }).adv_state_v1);
    while (!await hit(p, byKeyboard(p)));
    await go(p, 3000);
    check('20節 記録の入れかわり: ホームへ・新しい記録に入らない', await p.page.evaluate(() => document.documentElement.dataset.view) === 'home' && !(await saved(p)).speed.rivals[0] && await p.page.locator('.adv-sp-end').count() === 0, (await saved(p)).speed);
    check('20節 記録の入れかわり: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 20節 横に持った時の案内が出たら止める・その下では始めない */
  {
    const p = await start({ reduced: true });
    await go(p, 5000);
    const sec = await seconds(p);
    check('20節 殻に onCover と covered がある', await p.page.evaluate(() => typeof window.ADV_APP.onCover === 'function' && window.ADV_APP.covered() === false));
    await p.page.setViewportSize({ width: 812, height: 375 });
    await p.page.waitForFunction(() => !document.querySelector('.adv-sp-cover').hidden);
    await p.page.keyboard.press('Escape');
    await go(p, 20000);
    check('20節 横向き: 時計が止まる・下で始まらない', await seconds(p) === sec && await text(p, '.adv-sp-number') === '');
    await p.page.setViewportSize({ width: 375, height: 812 });
    await button(p, 'つづける').click();
    check('20節 たてに戻して つづける', await numberOf(p) > 0);
    await p.close();
    const side = await open('', { init: handClock, storage: record(), reduced: true, width: 812, height: 375 });
    await side.page.evaluate(() => document.querySelector('.adv-sp-hero-acts .adv-btn--main').click());
    await go(side, 9000);
    check('20節 はじめから横向き: 止まったまま', await side.page.locator('.adv-sp-cover').evaluate(e => !e.hidden) && await seconds(side) === 90);
    await side.close();
  }

  /* 21節（S6）: 決まった直後の「戻る」は、結果の画面へ進む */
  for (const times of [1, 2]) {
    const p = await open('', { init: handClock, storage: record(), reduced: true });
    await p.page.evaluate(() => { window.ADV_APP.go('home'); window.ADV_APP.go('speed'); });
    await button(p, 'もちたと たいけつ').click();
    await winMatch(p, byMouse(p));
    for (let i = 0; i < times; i++) await p.page.evaluate(() => { history.back(); });
    const came = await p.page.waitForFunction(() => { window.go(20); return document.querySelector('.adv-sp-end'); }, null, { timeout: 4000 }).then(() => true, () => false);
    await go(p, 50);
    const seen = [await p.page.locator('.adv-sp-end').count(), await p.page.locator('.adv-sp-end-acts .adv-btn--main').count()].join();
    check(`21節 決まった後の「戻る」${times}回: 結果へ進む・記録は1回`, came && seen === '1,1' && await p.page.evaluate(() => window.sent.length) === 1, seen);
    await go(p, 5000);
    check(`21節 決まった後の「戻る」${times}回: 結果のまま・エラー0`, await p.page.locator('.adv-sp-end').count() === 1 && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 21節（S13）: 対戦をしても、戦いのやりかけは消えない */
  {
    const keep = { runId: 'k', mode: 'stage', params: { land: 'pf', stage: 1 }, run: {}, seq: 0, tally: {} };
    const p = await open('', { init: handClock, storage: record(), reduced: true });
    await p.page.evaluate(k => window.ADV_APP.session.set(k), keep);
    const before = (await saved(p)).xp;
    await p.page.locator('.adv-sp-hero-acts .adv-btn--main').click();
    await winMatch(p, byMouse(p));
    await go(p, 2000);
    check('21節 対戦の後も、戦いのやりかけが残る', JSON.stringify(await p.page.evaluate(() => window.ADV_APP.session.get())) === JSON.stringify(keep));
    const xp = (await saved(p)).xp, shown = Number((await text(p, '.adv-sp-gain b')).replace(/\D/g, ''));
    check('21節 結果の「けいけんち」は、増えた分の全部', shown === xp - before, { shown, xp, before });
    await p.close();
  }
  /* 21節（D4）: 秒読みの数字は、0.8秒まで消えない */
  {
    const p = await start({});
    const least = await p.page.evaluate(() => { const a = document.querySelector('.adv-sp-count').getAnimations()[0], out = []; a.pause(); for (let t = 0; t <= 800; t += 50) { a.currentTime = t; out.push(Number(getComputedStyle(document.querySelector('.adv-sp-count')).opacity)); } return Math.min(...out); });
    check('21節 秒読みの数字は 0〜0.8秒 の間 不透明', least === 1, least);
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
  // 20節: 低い画面（375×667・320×568）と、文字200%（375×812・320×700）でも、数・キー全部・「素数だ！」がスクロールなしで見える
  for (const [width, height, fontScale] of [[375, 812], [375, 640], [320, 640], ...[...SHORT, TINY].map(s => [s.width, s.height]), [900, 500], [1280, 720], [375, 812, 2], [320, 700, 2]]) {
    const p = await start({ width, height, fontScale, reduced: true, record: { wins: [0, 1, 2, 3, 4, 5, 6] } }, 'ソスキングと たいけつ');
    await go(p, 3100);
    const name = `8人目 ${width}×${height}${fontScale ? ' 文字200%' : ''}`;
    await checkPage(p, name);
    const sizes = await p.page.locator('.adv-sp-key').evaluateAll(l => l.map(k => k.getBoundingClientRect()).map(r => Math.min(r.width, r.height)));
    check(name + ': キー10こ・48px以上', sizes.length === 10 && Math.min(...sizes) >= 48, sizes);
    const box = await p.page.locator('.adv-sp-declare').boundingBox();
    check(name + ': 1画面に入る', box.y + box.height <= height, box);
    const out = await inView(p.page, PLAY_PARTS);
    check(name + ': 20節 数・キー全部・「素数だ！」が画面の中', out.length === 0, out);
    check(name + ': 20節 下にはみ出さない', await p.page.evaluate(() => document.documentElement.scrollHeight - innerHeight) <= 1);
    const cut = await p.page.evaluate(() => [...document.querySelectorAll('.adv-sp-name span, .adv-sp-line, .adv-sp-number, .adv-sp-time')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.className || e.textContent));
    check(name + ': 字が切れない', cut.length === 0, cut);
    check(name + ': 20節 相手の顔が 64px以上', await p.page.locator('[data-who="cpu"] .adv-sp-face').evaluate(e => e.getBoundingClientRect().width) >= 64);
    await snap(p, `rival8-${width}x${height}${fontScale ? '-200' : ''}`);
    await p.page.keyboard.press('1234'[wrongKey(await numberOf(p))]); await go(p, 100);
    await snap(p, `rival8-ice-${width}x${height}${fontScale ? '-200' : ''}`);
    await p.close();
  }
  /* 20節 いちばん長い名前の相手で、対戦の1行が切れない（競技場は はみ出しを隠すので、横のはみ出しの確かめには出ない） */
  for (const [width, height, fontScale] of [[320, 568], [375, 667], [375, 812], [320, 700, 2], [375, 812, 2]]) {
    const p = await start({ width, height, fontScale, lead: true, reduced: true, record: { wins: [0, 1, 2, 3, 4, 5, 6] } }, 'ソスキングと たいけつ');
    const seen = {};
    const look = async () => {
      const m = await p.page.locator('.adv-sp-line').evaluate(e => {
        const range = document.createRange(), box = e.getBoundingClientRect();
        range.selectNodeContents(e);
        const r = range.getBoundingClientRect();
        return { text: e.textContent, over: Math.round(Math.max(box.left - r.left, r.right - box.right)), scroll: e.scrollWidth - e.clientWidth };
      });
      seen[m.text] = Math.max(m.over, m.scroll);
    };
    await go(p, 3050);
    await look();
    for (const what of ['miss', 'take']) {
      await cpuDoes(p, what);
      await p.page.keyboard.press('Escape'); await p.page.keyboard.press('Escape');
      for (let i = 0; i < 90 && await p.page.locator('.adv-sp-match:not([data-over])').count() && await score(p, 'cpu') < 9; i++) { await go(p, 150); await look(); if (what === 'miss' && i > 12) break; }
    }
    await cpuDoes(p, 'wait');
    await go(p, 2500);
    await look();
    const bad = Object.entries(seen).filter(([, over]) => over > 0);
    check(`8人目 ${width}×${height}${fontScale ? ' 文字200%' : ''}: 20節 対戦の1行が切れない`, bad.length === 0, bad);
    check(`8人目 ${width}×${height}${fontScale ? ' 文字200%' : ''}: 長い文を見た`, ['1こ もらった', 'あと 1こ！ とめよう', '÷'].every(w => Object.keys(seen).some(k => k.includes(w))), Object.keys(seen));
    for (let i = 0; i < 100 && await p.page.locator('.adv-sp-match').count(); i++) await go(p, 1000);
    if (!fontScale && height < 700) {
      const out = await inView(p.page, ['.adv-btn--main', '.adv-sp-end-tip']);
      check(`大差の負け ${width}×${height}: 20節 主ボタンと ひとことが画面の中`, (await text(p, 'h1')).startsWith('ここから') && out.length === 0, [await text(p, 'h1'), out]);
      await snap(p, `short-lose-${width}`);
    }
    await p.close();
  }
  /* 20節 相手えらびと結果も、低い画面で主ボタンがスクロールなしで見える。相手の名前は1行（21節: 320×454 も） */
  for (const size of [...SHORT, TINY]) for (const scene of ['speed-select', 'speed-match', 'speed-result']) {
    const p = await open(`#demo=${scene}&still=1`, size), name = `${scene} ${size.width}×${size.height}`;
    const out = await inView(p.page, scene === 'speed-match' ? PLAY_PARTS : ['.adv-btn--main']);
    check(name + ': 20節 押す物が画面の中', out.length === 0, out);
    if (scene === 'speed-select') {
      const tall = await p.page.locator('.adv-sp-tile-name').evaluateAll(l => l.filter(e => e.getBoundingClientRect().height > 30 || e.getBoundingClientRect().width > e.parentElement.clientWidth).map(e => e.textContent));
      check(name + ': 20節 名前が1行', tall.length === 0, tall);
      // 言葉がいちばん長い相手（★3・ひとことが長い）でも
      const full = await open('', { ...size, storage: record({ wins: [0, 1, 2, 3, 4, 5, 6], stars: 3 }), reduced: true });
      for (let i = 0; i < 8; i++) {
        await full.page.evaluate(k => { document.querySelectorAll('.adv-sp-tile')[k].click(); scrollTo(0, 0); }, i);
        const gone = await inView(full.page, ['.adv-btn--main', '.adv-sp-level']);
        check(`${name}: 20節 ${i + 1}人目を えらんでも「たいけつ」が画面の中`, gone.length === 0, gone);
      }
      await full.close();
    }
    await snap(p, `short-${scene}-${size.width}`);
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
    for (const [ms, label] of [[60, '01'], [170, '02'], [170, '04'], [160, '06'], [240, '08']]) { await both(ms); await snap(p, 'live-gift-' + label); }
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
    check('動く1戦: 飛んだ絵が残らない', await p.page.locator('.adv-sp-fly, .adv-sp-mark, .adv-sp-loot').count() === 0);
    check('動く1戦: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
});
