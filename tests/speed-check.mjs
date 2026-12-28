// 素数スピードの画面（相手えらび・対戦・結果・ひとり）の機械の確かめ。
//   node tests/speed-check.mjs                 確かめだけ
//   SEED=7 node tests/speed-check.mjs          対戦の種を替える（出る数と相手の手が変わる）。どの種でも通るように書く
//   node tests/speed-check.mjs --shots <場所>   動きの途中（秒読み・取った直後・おてつき・最後の1こ・止めた時）の絵も撮る
// 90秒を待たないよう、ページの時計とタイマーを試験の手で進める（go(ミリ秒)）。画面のコードは何も知らない。
import path from 'node:path';
import { createRequire } from 'node:module';
import { runChecks, SIZES, SHORT, TINY } from './lib.mjs';

const require = createRequire(import.meta.url);
const STORE = require('../adventure-store.js'), CORE = require('../adventure-core.js'), SPEED = require('../adventure-speed.js');
const STATE = require('../adventure-state.js');
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCENES = ['speed-select', 'speed-lock', 'speed-match', 'speed-pause', 'speed-result', 'speed-lose'];
const SEED = Number(process.env.SEED || 20261226);
const { PAUSE_COST, RESUME_COUNT_MS } = SPEED;
const SOLO_XP = CORE.totalForLevel(CORE.UNLOCK_LEVEL.solo);   // ひとりで タイムアタックが 開く経験値

// 遊んだ時と同じ出来事を当てて作った記録。wins は勝っておく相手の番号。経験値は、クリアした回の終わりだけで入る（21節 21-1）
function record({ xp = 60, wins = [], stars = 1, settings } = {}) {
  const box = STORE.memoryStorage(), now = Date.now(), store = STORE.create();
  store.open({ storage: box, now });
  store.commit({ type: 'profile', eid: 't:p', name: 'ハル', onboarded: true }, now);
  if (xp) store.commit({ type: 'runEnd', eid: 't:1', mode: 'stage', land: 'mul', stage: 1, cleared: true, stars: 1, xp: { first: xp, retry: 0, bonus: 0, total: xp }, firstCount: 0, comboMax: 0, ms: 60000 }, now);
  wins.forEach(i => store.commit({ type: 'speedEnd', eid: 't:w' + i, mode: 'vs', rival: i, shards: 10, won: true, stars, ms: 50000 }, now));
  if (settings) store.commit({ type: 'settings', eid: 't:s', patch: settings }, now);
  return { adv_state_v1: box.getItem('adv_state_v1'), advcfg_view: 'speed' };
}

function handClock(seed) {
  let now = 1000, no = 0;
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
  window.skip = ms => { now += ms; for (const j of jobs.values()) j.at += ms; };   // 何も起こさずに時計だけ進める。待ちの残りは そのまま
  document.addEventListener('DOMContentLoaded', () => {
    const A = window.ADV_APP, commit = A.commit;
    window.sent = [];
    A.commit = ev => { window.sent.push(ev); return commit(ev); };
  }, { once: true, capture: true });
}

// ページに入れる形。turn を変えると、同じ SEED のまま別の対戦になる
const clock = (turn = 0) => `(${handClock})(${SEED + turn});`;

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

// 相手の手を試験が決める（途中で変えても 0.1秒で効く。'wait' は、もう予約してある手も打たせない）。window.cpuDoes が 'wait'（打たない）・'miss'（0.5秒後に おてつき）・'take'（0.5秒後に取る）
// 21節: 前は「とめる→つづける」で考え直させていたが、数が変わり こ数も動くようになったので、この形にした
function leadCpu() {
  document.addEventListener('DOMContentLoaded', () => {
    window.cpuDoes = 'wait';
    window.ADV_SPEED.speedCpuPlan = s => {
      if (s.mode !== 'vs' || s.phase !== 'play') return null;
      // 無いキーの手は、何も起こさずに次の手番になる。「とめる」で考え直させると、数が変わり相手に こ数が入る（21節 21-9）
      if (window.cpuDoes === 'wait') return { delay: 100, action: { type: 'tap', p: 0 }, step: s.step };
      const right = s.keys.find(p => s.rem % p === 0), wrong = s.keys.find(p => s.rem % p !== 0);
      const action = window.cpuDoes === 'miss' ? (wrong ? { type: 'tap', p: wrong } : { type: 'declare' }) : right ? { type: 'tap', p: right } : { type: 'declare' };
      // 画面は打つ時に action を読む。ここで見直さないと、'wait' にした後に予約の1手が打たれ、9こで止めたつもりの相手が 10こで決着する
      return { delay: Math.max(350, s.cpuFrom - s.t + 500), get action() { return window.cpuDoes === 'wait' ? { type: 'tap', p: 0 } : action; }, step: s.step };
    };
  }, { once: true, capture: true });
}
const noMouse = () => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = q => (/hover/.test(q) ? { matches: false, addEventListener() {}, removeEventListener() {} } : real(q));
};
const PLAY_PARTS = ['.adv-sp-number', '.adv-sp-key', '.adv-sp-declare'];

await runChecks(async ({ open, check, checkPage, shot, inView, measure, settled }) => {
  const snap = async (p, name) => { if (shotDir) await shot(p, path.join(shotDir, name + '.png')); };
  const snapAfter = async (p, ms, name) => { if (shotDir) { await p.page.waitForTimeout(ms); await snap(p, name); } };   // 動きの途中の絵のためだけの待ち
  const start = async (opts, name) => {
    const p = await open('', { init: opts && opts.lead ? `${clock(opts.turn)} (${leadCpu})(); ${opts.lead === 'touch' ? `(${noMouse})();` : ''}` : clock(), storage: record(opts && opts.record), ...opts });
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
  // 自分が want こになるまで取る。21節: 素数が出ると1こごとに次の数を待つので、回数は 全部が素数でも届く分にする
  async function takeUntil(p, press, want) {
    for (let i = 0; i < 200 && await p.page.locator('.adv-sp-key').count() && await score(p, 'me') < want; i++) await hit(p, press);
  }
  async function winMatch(p, press) {
    await go(p, 3050);
    await takeUntil(p, press, 10);
  }
  // 21節: 最初の数から素数の事がある。まだ われる数（キーで割れて、割っても続く数）が出るまで、「素数だ！」などで取って進む
  async function untilSplittable(p, press) {
    for (let i = 0; i < 200; i++) { const n = await numberOf(p); if (n && !CORE.isPrime(n)) return n; await hit(p, press); }
    return 0;
  }
  // 自分は動かず、数が出るまで進める。prefer(数) が真の数だけを待つなら、相手に取らせながら進める
  const untilNumber = async (p, want = () => true) => {
    for (let i = 0; i < 200; i++) { const n = await numberOf(p); if (n && want(n)) return n; await go(p, 100); }
    return 0;
  };
  const goOn = async p => { await button(p, 'つづける').click(); await go(p, RESUME_COUNT_MS + 100); };   // 21節: 戻ると、秒読みの後に新しい数
  const cpuDoes = (p, what) => p.page.evaluate(x => { window.cpuDoes = x; }, what);
  const wrongKey = n => [2, 3, 5, 7].findIndex(q => n % q !== 0);
  // 飛んだ かけらを、消えた後でも数えられるように書きとめる。[丸ごとの数, われた片側の数]
  const watchLoot = p => p.page.evaluate(() => {
    window.loot = [0, 0];
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(x => { if (x.classList && x.classList.contains('adv-sp-loot')) window.loot[x.dataset.half ? 1 : 0] += 1; }))).observe(document.querySelector('.adv-sp-match'), { childList: true });
  });
  const lootSeen = p => p.page.evaluate(() => { const seen = window.loot.join(); window.loot = [0, 0]; return seen; });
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
    if (scene === 'speed-lock') check(name + ': 21節 ひとりは鍵つき', await text(p, '.adv-sp-solo') === `ひとりで タイムアタックレベル${CORE.UNLOCK_LEVEL.solo}で ひらくよ` && await p.page.locator('.adv-sp-solo[aria-disabled="true"] svg').count() === 1, await text(p, '.adv-sp-solo'));
    if (scene === 'speed-pause') check(name + ': 21節 動いた数と、つぎの事', await text(p, '.adv-sp-cover-paid') === `かけらが ${PAUSE_COST}こ カタリンに わたったよ。いま 4たい${3 + PAUSE_COST}` && await text(p, '.adv-sp-cover-next') === `つぎに とめると、あいてに ${PAUSE_COST}こ わたるよ`, await text(p, '.adv-sp-cover-words'));
    if (scene === 'speed-lose') check(name + ': 21節 経験値の行が無く、助言と もういちど', await p.page.locator('.adv-sp-gain').count() === 0 && await p.page.locator('.adv-sp-end-tip').count() === 1 && await text(p, '.adv-btn--main') === 'やさしめで もういちど');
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
    const p = await open('', { init: clock(), storage: record({ xp: 0 }) });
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
    check('21節 負け: 経験値の行が無い・経験値も増えない', await p.page.locator('.adv-sp-gain').count() === 0 && !(await text(p, '.adv-sp-end')).includes('けいけんち') && s.xp === JSON.parse(record().adv_state_v1).xp, s.xp);
    check('負け: 記録', s.speed.rivals[0].losses === 1 && s.speed.rivals[0].wins === 0, s.speed.rivals);
    check('負け: 「まけ」「ざんねん」を大きく出さない', !/まけ|ざんねん/.test(await text(p, '.adv-sp-end')));
    check('負け: 主ボタンは もういちど（やさしめの時は、もう下げない）', await text(p, '.adv-btn--main') === 'もういちど');
    check('負け: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* キーボードだけで1戦。押しっぱなしは無視・マウスの後の Enter は「素数だ！」になる */
  {
    const p = await open('', { init: clock(), storage: record(), reduced: true });
    for (let i = 0; i < 30 && await p.page.evaluate(() => document.activeElement.textContent) !== 'もちたと たいけつ'; i++) await p.page.keyboard.press('Tab');
    await p.page.keyboard.press('Enter');
    await go(p, 3050);
    const n = await untilSplittable(p, byKeyboard(p)), first = PRIMES.findIndex(q => n % q === 0), had = await score(p, 'me');
    await p.page.keyboard.down('1234567890'[first]);
    await p.page.keyboard.down('1234567890'[first]);   // 2回目は repeat
    await p.page.keyboard.up('1234567890'[first]);
    check('押しっぱなしは1回だけ', await score(p, 'me') === had + 1, [n, had, await score(p, 'me')]);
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
    await untilSplittable(p, byMouse(p));   // 21節: 31〜47 の素数も出る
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
    await untilSplittable(p, byKeyboard(p));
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
    await takeUntil(p, byKeyboard(p), 9);
    await go(p, 2500);
    check('20節 あと1こ: 相手は あせった顔', await p.page.locator('[data-who="cpu"] .adv-sp-face').innerHTML() === await p.page.evaluate(() => window.ADV_APP.art(window.ADV_APP.rivalArt(0, 'sad')).outerHTML));
    await untilNumber(p);
    // 9こから おてつきで 8こへ戻ると、「あと1こ」の空気も戻る
    await p.page.keyboard.press('1234'[wrongKey(await numberOf(p))]);
    await go(p, 100);
    check('20節 9こから8こへ戻ると「あと1こ」が消える', await score(p, 'me') === 8 && await p.page.locator('.adv-sp-match').getAttribute('data-last') === '', await score(p, 'me'));
    await go(p, 1200);
    await takeUntil(p, byKeyboard(p), 9);
    await untilNumber(p);
    await cpuDoes(p, 'miss');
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
    const split = n => PRIMES.slice(0, 4).filter(q => n % q === 0 && n > q && (n / q) % q !== 0);
    let own = false, his = false;
    // 21節: 場面に合う数（2×3・2×3×3 など）は4つに1つほど。どちらかが 10こに近づいたら、次の対戦でさがす
    for (let turn = 0; turn < 30 && !(own && his); turn++) {
      const p = await start({ reduced: true, lead: true, turn });
      await go(p, 3050);
      while (!(own && his) && await score(p, 'me') < 9 && await score(p, 'cpu') < 9) {
        const n = await untilNumber(p), first = PRIMES.slice(0, 4).find(q => n % q === 0), key = '1234'[PRIMES.indexOf(first)];
        if (!first || split(n)[0] !== first) { await hit(p, byKeyboard(p)); continue; }
        const me = await score(p, 'me');
        if (!own) {
          await p.page.keyboard.press(key); await go(p, 100); await p.page.keyboard.press(key); await go(p, 50);
          check('20節 自分で取った直後（80msより後）の同じキーは、今の数で判定する', await frozen(p) && await score(p, 'me') === me, [n, me, await score(p, 'me')]);
          own = true;
          await go(p, 1100);
          continue;
        }
        await cpuDoes(p, 'take');
        const cpu = await score(p, 'cpu');
        for (let k = 0; k < 60 && await score(p, 'cpu') === cpu; k++) await go(p, 20);
        await cpuDoes(p, 'wait');
        await p.page.keyboard.press(key); await go(p, 50);
        check('20節 相手が取った直後の、前の数なら正しい手には罰が無い', !await frozen(p) && await score(p, 'me') === me, [n, await numberOf(p)]);
        his = true;
      }
      await p.close();
    }
    check('数が変わった直後の場面を2つとも作れた', own && his);
  }
  /* 二度押しよけ: 80ms 以内の同じキーは何も起きない */
  {
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    const n = await untilSplittable(p, byKeyboard(p)), key = '1234'[PRIMES.findIndex(q => n % q === 0)], had = await score(p, 'me');
    await p.page.keyboard.press(key); await go(p, 60); await p.page.keyboard.press(key); await go(p, 10);
    check('20節 二度押し: 点も罰も1回分だけ', await score(p, 'me') === had + 1 && !await frozen(p), [n, had, await score(p, 'me')]);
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
    const ready = [await text(p, '.adv-sp-count'), await p.page.locator('.adv-sp-count').isVisible(), await text(p, '.adv-sp-number'), await seconds(p)].join();
    check('21節 つづける: 数を出さずに秒読み・時計は止まったまま', ready === `${Math.ceil(RESUME_COUNT_MS / 1000)},true,,${sec}`, ready);
    await go(p, RESUME_COUNT_MS - 100);
    check('21節 つづける: 秒読みの間は出ない', await text(p, '.adv-sp-number') === '' && await seconds(p) === sec);
    await go(p, 200);
    check('21節 つづける: 前と違う、新しい数', await numberOf(p) > 0 && await numberOf(p) !== n && Math.abs(await seconds(p) - sec) <= 1, [n, await numberOf(p)]);
    check('21節 1回目の「とめる」: 相手の こ数は変わらない', await score(p, 'cpu') === cpu);
    for (let i = 0; i < 60 && await score(p, 'cpu') === cpu; i++) await go(p, 1000);   // 21節: 素数の時は考える時間が長く、おてつきもするので、取るまで待つ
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
    const p = await open('', { init: clock(), storage: { ...record(), advcfg_view: 'home' }, reduced: true });
    await p.page.evaluate(() => window.ADV_APP.go('speed'));
    await button(p, 'もちたと たいけつ').click();
    await go(p, 6000);
    const view = () => p.page.evaluate(() => document.documentElement.dataset.view);
    await p.page.goBack();
    await button(p, 'つづける').waitFor();
    check('20節 対戦中の戻る: 離れずに「とめる」', await view() === 'speed' && await text(p, '.adv-sp-number') === '');
    await goOn(p);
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
    const p = await open('', { init: clock(), storage: record({ xp: SOLO_XP }), reduced: true });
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
    check('ひとり: 自己ベストと経験値（21節: レベル7の記録から）', s.speed.soloBest[1] === 6 && s.xp >= SOLO_XP + 12, s.speed);
    check('ひとり: 60秒で終わる', Math.abs(await p.page.evaluate(() => window.sent[0].ms) - 60000) <= 100);
    await closeParty(p);
    await button(p, 'あいてえらびへ').click();
    check('ひとり: えらぶ画面に自己ベスト', (await text(p, '.adv-sp-solo')).includes('じこベスト 6こ'));
    check('ひとり: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 21節 21-6: ひとりの おてつきは、取った1こが くだける。動きを出したまま（飛ぶ絵の道で例外が出ない事も見る） */
  {
    const p = await open('', { init: clock(), storage: record({ xp: SOLO_XP }) });
    await p.page.getByRole('button', { name: /タイムアタック/ }).click();
    await go(p, 3050);
    const wrong = async () => { const n = await untilNumber(p); await go(p, 300); await p.page.keyboard.press('1234'[wrongKey(n)]); await go(p, 100); };
    await watchLoot(p);
    await wrong();
    check('21節 ひとりの おてつき: 0この時は減らず、印も出ない', await score(p, 'me') === 0 && await text(p, '.adv-sp-ice') === 'おてつき' && await p.page.locator('.adv-sp-change:visible').count() === 0 && await lootSeen(p) === '0,0', await text(p, '.adv-sp-ice'));
    await go(p, 1500);
    for (let i = 0; i < 3;) if (await hit(p, byKeyboard(p))) i += 1;
    await wrong();
    check('21節 ひとりの おてつき: 1こ減る', await score(p, 'me') === 2 && await p.page.locator('[data-who="me"] .adv-sp-change').textContent() === '−1' && await text(p, '.adv-sp-ice') === 'おてつき1こ くだけた', [await score(p, 'me'), await text(p, '.adv-sp-ice')]);
    check('21節 ひとりの おてつき: 読み上げ', /^おてつき。.*。かけらが 1こ くだけた。2こ$/.test(await spoken(p)), await spoken(p));
    await snapAfter(p, 150, 'solo-miss-1');
    await p.page.locator('.adv-sp-loot[data-half]').first().waitFor();
    await snapAfter(p, 150, 'solo-miss-2');
    const broke = await lootSeen(p);
    check('21節 ひとりの おてつき: かけら1こが 2つに われる', broke === '1,2', broke);
    await go(p, 1500);
    // ひとりの「とめる」。1回目は ただ・2回目は へる
    await p.page.keyboard.press('Escape');
    check('21節 ひとりの「とめる」1回目: 減らない・つぎを知らせる', await p.page.locator('.adv-sp-cover-paid').isHidden() && await text(p, '.adv-sp-cover-next') === `つぎに とめると、${PAUSE_COST}こ へるよ`, await text(p, '.adv-sp-cover-words'));
    await goOn(p);
    check('21節 ひとりの「とめる」1回目: こ数は同じ', await score(p, 'me') === 2);
    for (let i = 0; i < 2;) if (await hit(p, byKeyboard(p))) i += 1;
    await p.page.keyboard.press('Escape');
    check('21節 ひとりの「とめる」2回目: へった数を言う', await text(p, '.adv-sp-cover-paid') === `かけらが ${PAUSE_COST}こ くだけたよ。いま ${4 - PAUSE_COST}こ`, await text(p, '.adv-sp-cover-words'));
    await snapAfter(p, 200, 'solo-stop');
    await settled(p.page);
    const gone2 = await lootSeen(p);
    check('21節 ひとりの「とめる」2回目: へった数だけ くだける', gone2 === [PAUSE_COST, PAUSE_COST * 2].join(), gone2);
    check('21節 ひとり: 飛んだ絵が残らない', await p.page.locator('.adv-sp-loot').count() === 0);
    await goOn(p);
    check('21節 ひとりの「とめる」2回目: こ数が減る', await score(p, 'me') === 4 - PAUSE_COST);
    for (let i = 0; i < 3; i++) { await p.page.keyboard.press('Escape'); await goOn(p); }
    check('21節 ひとりの「とめる」: 0より下がらない', await score(p, 'me') === 0);
    check('21節 ひとり: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 21節 21-9 (7)(10): 「とめる」は1回目だけ ただ。2回目からは、止めるたびに相手に入る。タブが隠れた時も同じ */
  for (const reduced of [false, true]) {
    const p = await start({ reduced, lead: true }), name = `21節 とめる${reduced ? '（動きなし）' : ''}`;
    await p.page.keyboard.press('Escape');
    check(`${name}: はじめの秒読みの間は数えない`, await p.page.locator('.adv-sp-cover-next').isHidden() && await p.page.locator('.adv-sp-cover-paid').isHidden());
    await button(p, 'つづける').click();
    await go(p, 3050);
    await p.page.keyboard.press('Escape');
    check(`${name} 1回目: こ数は動かず、つぎを知らせる`, await p.page.locator('.adv-sp-cover-paid').isHidden() && await text(p, '.adv-sp-cover-next') === `つぎに とめると、あいてに ${PAUSE_COST}こ わたるよ`, await text(p, '.adv-sp-cover-words'));
    const before = await p.page.evaluate(() => document.activeElement.textContent);
    await goOn(p);
    check(`${name} 1回目: 相手は 0このまま`, before === 'つづける' && await score(p, 'cpu') === 0);
    await watchLoot(p);
    await hide(p, true);
    await hide(p, false);
    if (!reduced) { await snapAfter(p, 330, 'stop-fly'); }
    check(`${name} 2回目（画面を隠した）: 相手に ${PAUSE_COST}こ・文で言う`, await text(p, '.adv-sp-cover-paid') === `かけらが ${PAUSE_COST}こ もちたに わたったよ。いま 0たい${PAUSE_COST}`, await text(p, '.adv-sp-cover-words'));
    const flew = await lootSeen(p);
    check(`${name} 2回目: かけらが ${reduced ? 'とばない' : '相手へ とぶ'}`, flew === (reduced ? '0,0' : `${PAUSE_COST},0`), flew);
    if (!reduced) {
      await go(p, 900);
      await settled(p.page, { in: '.adv-sp-loot' });
      await snapAfter(p, 200, 'stop-paid');
      check(`${name}: 飛んだ絵が残らない`, await p.page.locator('.adv-sp-loot').count() === 0);
    }
    await checkPage(p, `${name} 2回目の画面`);
    await button(p, 'つづける').click();
    check(`${name} つづけると、枠と印に出る`, await score(p, 'cpu') === PAUSE_COST && await p.page.locator('[data-who="cpu"] .adv-sp-slots i[data-on]').count() === PAUSE_COST && await p.page.locator('[data-who="cpu"] .adv-sp-change').textContent() === `＋${PAUSE_COST}`);
    await snap(p, `stop-back${reduced ? '-calm' : ''}`);
    await go(p, RESUME_COUNT_MS + 100);
    // 止め続けると相手が 10こになり、止まらずに決着する
    let warned = '';
    for (let i = 0; i < 9 && await p.page.locator('.adv-sp-match[data-over]').count() === 0; i++) {
      await p.page.keyboard.press('Escape');
      if (await p.page.locator('.adv-sp-match[data-over]').count()) break;
      warned = await text(p, '.adv-sp-cover-next');
      await goOn(p);
    }
    check(`${name} 決着の前: つぎで決まると言う`, warned === 'つぎに とめると、もちたの かちに なるよ', warned);
    check(`${name} 相手が10こ: おおいを出さずに決着`, await score(p, 'cpu') === SPEED.GOAL && await p.page.locator('.adv-sp-cover').isHidden() && await text(p, '.adv-sp-line') === 'とめたので もちたの かち', await text(p, '.adv-sp-line'));
    if (!reduced) { await snapAfter(p, 500, 'stop-end'); }
    await go(p, 2100);
    check(`${name} 決着の後: 結果へ・記録は負け1つ`, await p.page.locator('.adv-sp-end').count() === 1 && (await saved(p)).speed.rivals[0].losses === 1);
    check(`${name}: エラー0`, p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 21節: 延長の間の「とめる」。ただの回は知らせだけ・次はその場で決まる */
  {
    const p = await start({ reduced: true, lead: true });
    await go(p, 94000);
    await p.page.keyboard.press('Escape');
    check('21節 延長: つぎで決まると言う', await text(p, '.adv-sp-cover-next') === 'つぎに とめると、もちたの かちに なるよ');
    await goOn(p);
    await p.page.keyboard.press('Escape');
    check('21節 延長: 2回目の「とめる」で決着', await p.page.locator('.adv-sp-match[data-over]').count() === 1 && await p.page.locator('.adv-sp-cover').isHidden());
    await go(p, 2100);
    check('21節 延長: 結果へ・エラー0', await p.page.locator('.adv-sp-end').count() === 1 && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 21節: 画面が知らない出来事が来ても止まらない */
  {
    const p = await start({ reduced: true, lead: true });
    await p.page.evaluate(() => { const S = window.ADV_SPEED, step = S.speedStep; S.speedStep = (...a) => { const r = step(...a); return { ...r, fx: [{ type: 'mada-nai' }, ...r.fx] }; }; });
    await go(p, 3050);
    while (!await hit(p, byKeyboard(p)));
    check('21節 知らない出来事: 対戦が続く・エラー0', await score(p, 'me') === 1 && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* 21節 21-5: ひとりで タイムアタックの鍵。開くレベルの1つ手前と、ちょうど */
  for (const [xp, open1] of [[SOLO_XP - 40, false], [SOLO_XP, true]]) {
    const p = await open('', { init: clock(), storage: record({ xp }), reduced: true }), name = `21節 ひとりの鍵 経験値${xp}`;
    await p.page.locator('.adv-sp-solo').click({ force: true });   // aria-disabled でも押せる（知らせが出る）
    check(`${name}: ${open1 ? '始まる' : '始まらずに知らせる'}`, await p.page.locator('.adv-sp-match').count() === (open1 ? 1 : 0) && (open1 || await p.page.locator('.adv-toast').textContent() === `ひとりで タイムアタックは レベル${CORE.UNLOCK_LEVEL.solo}で ひらくよ`));
    await p.close();
  }
  /* 21節 あそびかたの窓: 決まりの数が中身の口と同じ・スクロールなしで「わかった」まで */
  for (const size of [{ width: 375, height: 812 }, ...SHORT, TINY]) {
    const p = await open('', { ...size, storage: record(), reduced: true }), name = `21節 あそびかた ${size.width}×${size.height}`;
    await button(p, 'あそびかた').click();
    const words = await text(p, 'dialog');
    check(`${name}: おてつき・とめる・負けた時`, [`${SPEED.PAUSE_FREE}回までは ただ`, `つぎからは ${PAUSE_COST}こ あいてへ`, `ひとりなら ${PAUSE_COST}こ へる`, 'ひとりなら 1こ くだける', 'かった時だけ もらえる'].every(w => words.includes(w)), words);
    check(`${name}: スクロールなしで全部`, await p.page.locator('dialog').evaluate(e => e.scrollHeight - e.clientHeight) <= 1 && (await inView(p.page, ['dialog .adv-btn--main'])).length === 0, await p.page.locator('dialog').evaluate(e => e.scrollHeight - e.clientHeight));
    await checkPage(p, name);
    await snap(p, `how-${size.width}x${size.height}`);
    await button(p, 'わかった').click();
    await p.close();
  }

  /* 同点で時間切れ → 延長 → 次の1こで決まる（相手が手を出さない形にして、必ず 0対0 で迎える） */
  {
    const p = await open('', { init: clock(), storage: record(), reduced: true });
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
    // 21節: 相手まかせだと、数の並びによっては 9こになる前に時間が切れる。相手の手を決めて、必ず 9こにする
    const p = await start({ reduced: true, lead: true });
    await go(p, 3050);
    await cpuDoes(p, 'miss');
    for (let i = 0; i < 40 && await p.page.locator('[data-who="cpu"] .adv-ice').count() === 0; i++) await go(p, 50);
    await snap(p, 'state-cpu-ice');
    await cpuDoes(p, 'take');
    for (let i = 0; i < 300 && await score(p, 'cpu') < 9; i++) await go(p, 100);
    await cpuDoes(p, 'wait');
    await go(p, 1800); await settled(p.page);
    check('相手が 9こ: 文と空気', await p.page.locator('.adv-sp-match').getAttribute('data-last') === 'cpu', await score(p, 'cpu'));
    await snap(p, 'state-cpu-last');
    await cpuDoes(p, 'take');
    await go(p, 30000); await go(p, 2500); await snap(p, 'state-lose');
    await p.close();
  }

  /* 20節 強さの勧め: 記録から始まり、選んだ強さで始まり、結果で変わる */
  {
    const p = await open('', { init: `${clock()} (${leadCpu})();`, storage: record({ wins: [0] }), reduced: true });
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
    await takeUntil(p, byKeyboard(p), mine);
    await cpuDoes(p, 'take');
    for (let i = 0; i < 300 && await p.page.locator('.adv-sp-match').count(); i++) await go(p, 300);
    check(`20節 負け: ${mine}対10 は「${want}」`, await text(p, 'h1') === want, await text(p, 'h1'));
    check(`20節 負け: ${mine}対10 の ひとこと`, await p.page.locator('.adv-sp-end-tip').count() === (mine <= 6 ? 1 : 0) && await text(p, '.adv-btn--main') === 'もういちど');
    if (mine === 8) await snap(p, 'state-lose-close');
    await p.close();
  }
  /* 20節 体の印: 3人目から出さない。ひとりは同じ段の相手と同じ（21節: ひとりが開くレベルの記録で見る） */
  for (const [i, name, marks] of [[1, 'カタリン', true], [2, 'はねすけ', false]]) for (const solo of [false, true]) {
    const p = await open('', { init: `${clock()} window.addEventListener('DOMContentLoaded', () => { const A = window.ADV_ART, make = A.creature; window.hints = []; A.creature = o => { window.hints.push(o.hints); return make(o); }; }, { capture: true, once: true });`, storage: record({ xp: SOLO_XP, wins: [0, 1] }), reduced: true });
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
    await takeUntil(p, byKeyboard(p), 9);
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
    await goOn(p);
    check('20節 たてに戻して つづける', await numberOf(p) > 0);
    await p.close();
    const side = await open('', { init: clock(), storage: record(), reduced: true, width: 812, height: 375 });
    await side.page.evaluate(() => document.querySelector('.adv-sp-hero-acts .adv-btn--main').click());
    await go(side, 9000);
    check('20節 はじめから横向き: 止まったまま', await side.page.locator('.adv-sp-cover').evaluate(e => !e.hidden) && await seconds(side) === 90);
    await side.close();
  }

  /* 21節（S6）: 決まった直後の「戻る」は、結果の画面へ進む */
  for (const times of [1, 2]) {
    const p = await open('', { init: clock(), storage: record(), reduced: true });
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
    const p = await open('', { init: clock(), storage: record(), reduced: true });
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
    const p = await open('', { init: clock(), storage: record({ wins: [0, 1, 2], settings: { dailyLimit: 3 } }), reduced: true });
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
  for (const [width, height, fontScale] of [[320, 454], [320, 568], [375, 667], [375, 812], [320, 700, 2], [375, 812, 2]]) {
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
      await snap(p, `short-lose-${width}x${height}`);
    }
    await p.close();
  }
  /* 20節 相手えらびと結果も、低い画面で主ボタンがスクロールなしで見える。相手の名前は1行（21節: 320×454 も） */
  for (const size of [...SHORT, TINY]) for (const scene of SCENES) {
    const p = await open(`#demo=${scene}&still=1`, size), name = `${scene} ${size.width}×${size.height}`;
    const out = await inView(p.page, { 'speed-match': PLAY_PARTS, 'speed-pause': ['.adv-sp-cover h2', '.adv-sp-cover-words p', '.adv-sp-cover .adv-btn'], 'speed-lose': ['h1', '.adv-sp-end-tip', '.adv-btn--main'] }[scene] || ['.adv-btn--main']);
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
      // 21節: ひとりに鍵が付いている記録でも
      const locked = await open('', { ...size, storage: record({ wins: [0] }), reduced: true });
      const hid = await inView(locked.page, ['.adv-btn--main', '.adv-sp-level']);
      check(`${name}: 21節 ひとりの鍵が付いた時も「たいけつ」が画面の中`, hid.length === 0 && await locked.page.locator('.adv-sp-solo[aria-disabled]').count() === 1, hid);
      await locked.close();
    }
    if (scene === 'speed-select' || scene === 'speed-lock') {
      const { close } = await measure(p.page);
      check(name + ': 押す所の間8px以上', close.length === 0, close);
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
    await untilSplittable(p, byKeyboard(p));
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
    await takeUntil(p, byKeyboard(p), 9);
    while (!await numberOf(p)) await go(p, 100);
    await wait(1800); await go(p, 1800); await snap(p, 'live-last');
    await p.page.keyboard.press('Escape'); await wait(200); await snap(p, 'live-paused');
    await p.page.keyboard.press('Escape');
    await go(p, RESUME_COUNT_MS + 100);   // 21節: 秒読みの後に新しい数
    for (let i = 0; i < 9 && await score(p, 'me') < 10; i++) await hit(p, byKeyboard(p));
    await wait(350); await snap(p, 'live-win');
    await go(p, 2000); await both(1300); await snap(p, 'live-result');
    await closeParty(p);
    check('動く1戦: 勝って結果へ', (await text(p, 'h1')).startsWith('やった！'));
    check('動く1戦: 飛んだ絵が残らない', await p.page.locator('.adv-sp-fly, .adv-sp-mark, .adv-sp-loot').count() === 0);
    check('動く1戦: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* ---------- 強さ「鬼」 ---------- */
  const ONI_SCENES = ['speed-oni', 'speed-oni-match', 'speed-oni-result', 'speed-oni-lose'];
  for (const scene of ONI_SCENES) {
    for (const width of SIZES) for (const theme of ['day', 'night']) {
      const name = `${scene} ${width} ${theme}`, p = await open(`#demo=${scene}&still=1${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: { pf_x: '1' } });
      await checkPage(p, name);
      check(name + ': 保存に何も書かない', await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
      await snap(p, name.replace(/ /g, '-'));
      await p.close();
    }
    const large = await open(`#demo=${scene}&still=1`, { width: 320, fontScale: 2 });
    await checkPage(large, `${scene} 文字200%`);
    await large.close();
    for (const size of [...SHORT, TINY]) {
      const p = await open(`#demo=${scene}&still=1`, size), out = await inView(p.page, scene === 'speed-oni-match' ? PLAY_PARTS : scene === 'speed-oni' ? ['.adv-btn--main', '.adv-sp-level'] : ['.adv-btn--main']);
      check(`${scene} ${size.width}×${size.height}: 押す物が画面の中`, out.length === 0, out);
      await p.close();
    }
  }
  // まだ1ども かっていない時（鍵と条件の1行が出ている形）
  for (const size of [...SHORT, TINY, { width: 320, height: 640, fontScale: 2 }]) {
    const p = await open('', { ...size, storage: record(), reduced: true }), name = `鬼が とじている ${size.width}×${size.height}${size.fontScale ? ' 文字200%' : ''}`;
    await checkPage(p, name);
    const out = size.fontScale ? [] : await inView(p.page, ['.adv-btn--main', '.adv-sp-level']);
    check(name + ': 押す物が画面の中', out.length === 0, out);
    await p.close();
  }
  const oniLevel = p => p.page.locator('.adv-sp-level[data-level="oni"]');
  {
    const p = await open('', { init: clock(), storage: record(), reduced: true });
    check('鬼: 1ども かっていない相手では とじていて、条件を言う', await oniLevel(p).getAttribute('aria-disabled') === 'true' && await text(p, '.adv-sp-level-note') === '「鬼」は、1ど かつと ひらくよ');
    await oniLevel(p).click({ force: true });   // 鍵の付いた物も押す
    check('鬼: とじている時は えらべない', await oniLevel(p).getAttribute('aria-pressed') === 'false');
    await button(p, 'もちたと たいけつ').click();
    await winMatch(p, byMouse(p));
    await go(p, 2000);
    check('鬼: はじめて かった後の結果が出る', await text(p, 'h1') === 'やった！ もちたに かった！');
    let said = '';
    for (let i = 0; i < 40; i++) {
      await go(p, 400);
      said += await p.page.evaluate(() => [...document.querySelectorAll('.adv-cel')].map(x => x.textContent).join());
      const more = p.page.locator('.adv-cel .adv-btn--main');
      if (await more.count()) await more.click();
    }
    check('鬼: ひらいた知らせが出る', said.includes('もちたの「鬼」が ひらいたよ') && !/undefined/.test(said), said.slice(0, 400));
    check('鬼: 知らせまで エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  for (const won of [true, false]) {
    const name = `鬼に ${won ? 'かった' : 'まけた'}`, p = await open('', { init: `${clock()} (${leadCpu})();`, storage: record({ wins: [0], stars: 3 }), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    check(name + ': えらぶ前は「はんぶん」がある', await p.page.locator('.adv-sp-half').isVisible());
    await oniLevel(p).click();
    check(name + ': 鬼では「はんぶん」を出さない', await oniLevel(p).getAttribute('aria-pressed') === 'true' && await p.page.locator('.adv-sp-half').isHidden());
    const before = await saved(p);
    await button(p, 'もちたと たいけつ').click();
    if (won) await winMatch(p, byKeyboard(p)); else { await cpuDoes(p, 'take'); await go(p, 95000); await go(p, 3000); await cpuDoes(p, 'wait'); }
    await go(p, 2000);
    const s = await saved(p), got = s.tiers.speedOni[0];
    check(name + ': 強さを記録へ渡す', await p.page.evaluate(() => window.sent[0].strength) === 'oni');
    check(name + ': 鬼の記録だけが増え、ふつうの記録は同じ', got.wins === (won ? 1 : 0) && got.losses === (won ? 0 : 1) && JSON.stringify(s.speed) === JSON.stringify(before.speed), [got, s.speed.rivals]);
    check(name + ': 主ボタンは もういちど（鬼）・弱い強さをすすめない', await text(p, '.adv-btn--main') === 'もういちど（鬼）' && !/やさしめ|つよめに/.test(await text(p, '.adv-sp-end')), await text(p, '.adv-sp-end'));
    check(name + ': 見出し', won ? await text(p, 'h1') === '鬼の もちたに かった！！' && await p.page.locator('.adv-sp-end-oni').count() === 1 : !/まけ|ざんねん/.test(await text(p, '.adv-sp-end')), await text(p, 'h1'));
    check(name + ': 経験値', won ? s.xp > before.xp && (await text(p, '.adv-sp-gain')).includes(`＋${s.xp - before.xp}`) : s.xp === before.xp, [before.xp, s.xp]);
    await checkPage(p, name + ' 結果');
    await closeParty(p);
    await p.page.locator('.adv-btn--main').click();
    await go(p, 3050);
    check(name + ': もういちども 鬼', await p.page.locator('.adv-sp-match').getAttribute('data-tier') === 'oni');
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    await p.page.evaluate(() => window.ADV_APP.go('speed'));
    check(name + ': 相手の札の印', (await p.page.locator('.adv-sp-tile').first().getAttribute('aria-label')).includes('鬼にも かった') === won);
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  // 鬼に決まった回数かった相手は、鬼の経験値も はんぶん（その1行）。回数は記録の部品が持つ
  for (const extra of STATE.ONI_HALF_WINS ? [-1, 0] : []) {
    const base = JSON.parse(record({ wins: [0], stars: 1 }).adv_state_v1), wins = STATE.ONI_HALF_WINS + extra;
    let s = base;
    for (let i = 0; i < wins; i++) s = STATE.applyEvent(s, { type: 'speedEnd', eid: 'oni:' + i, mode: 'vs', rival: 0, strength: 'oni', shards: 10, won: true, stars: 0, ms: 1000 }, Date.now()).state;
    const p = await open('', { storage: { adv_state_v1: JSON.stringify(s) }, reduced: true });
    await p.page.evaluate(() => window.ADV_APP.go('speed'));
    await p.page.locator('.adv-sp-tile').first().click();
    check(`鬼に ${wins}回: ふつうの強さでは はんぶんを言わない`, await p.page.locator('.adv-sp-half:visible').count() === 0);
    await oniLevel(p).click();
    const line = await p.page.locator('.adv-sp-half:visible').allTextContents();
    check(`鬼に ${wins}回: はんぶんの文`, extra < 0 ? line.length === 0 : line.join() === `鬼に ${STATE.ONI_HALF_WINS}かい かった あいては けいけんち はんぶん`, line);
    await p.close();
  }
  for (const [width, fontScale] of [[320, 1], [375, 1], [320, 2]]) {
    const p = await open('#demo=speed-oni-result&still=1', { width, height: 640, fontScale });
    const rows = await p.page.locator('.adv-sp-chunk').evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; });
    check(`鬼に かった しるしの文 ${width} 文字${fontScale * 100}%: 1字だけで折れない`, rows <= fontScale, rows);
    await p.close();
  }

  /* ---------- 強さ「神」「絶対神」 ---------- */
  const KAMI_SCENES = ['speed-kami', 'speed-kami-book', 'speed-kami-match', 'speed-zettai-match', 'speed-kami-result', 'speed-kami-lose'];
  const RIVAL_NOS = [...Array(8).keys()];
  const SHOW_PARTS = ['.adv-sp-number', '.adv-sp-taken', '.adv-sp-line', '.adv-sp-key', '.adv-sp-declare'];
  // 上の強さの記録。beats は [相手の番号, 強さ] の並び（その順に勝った事にする）
  const upperRecord = (beats, settings) => {
    let s = JSON.parse(record({ wins: [...new Set(beats.map(([i]) => i))], settings }).adv_state_v1);
    beats.forEach(([rival, strength], i) => { s = STATE.applyEvent(s, { type: 'speedEnd', eid: `up:${i}`, mode: 'vs', rival, strength, shards: 10, won: true, stars: 0, ms: 1000 }, Date.now()).state; });
    return { adv_state_v1: JSON.stringify(s), advcfg_view: 'speed' };
  };
  // 画面が持つ対戦の状態の、答えに当たる所（数・残り・途中の分け方）を、でたらめな数（seed しだい）に替える。対戦の計算は本物の状態で進み、本物は window.truth に置く。
  // 画面が、見せてよい口（speedView・fx）でなく 状態を直に読んで 何かに使うと、でたらめの数が変わった時に画面も変わる
  function fakeState(seed) {
    document.addEventListener('DOMContentLoaded', () => {
      const S = window.ADV_SPEED, real = new WeakMap(), { speedInit, speedStep, speedView, speedCpuPlan, speedResult } = S;
      const wrap = s => {
        window.truth = s;
        if (!s.kami || s.n === null) { real.set(s, s); return s; }
        const n = 1000 + seed * 137 + s.questionNo * 11 + s.step * 7, fake = { ...s, n, rem: n - 1, lastTake: s.lastTake && { ...s.lastTake, from: n }, kami: { ...s.kami, parts: [[n, 2]], past: s.kami.past.map(x => ({ ...x, n, parts: [[n]], factors: [n] })) } };
        real.set(fake, s);
        return fake;
      };
      const own = s => real.get(s) || s;
      S.speedInit = (...a) => wrap(speedInit(...a));
      S.speedStep = (s, ...a) => { const r = speedStep(own(s), ...a); return { ...r, state: wrap(r.state) }; };
      S.speedView = (s, ...a) => speedView(own(s), ...a);
      S.speedCpuPlan = (s, ...a) => speedCpuPlan(own(s), ...a);
      S.speedResult = (s, ...a) => speedResult(own(s), ...a);
      window.heard = [];
      const { say } = window.ADV_APP;
      window.ADV_APP.say = text => { window.heard.push(text); return say(text); };
    }, { once: true, capture: true });
  }
  const kamiInit = (seed, turn) => `${clock(turn)} (${leadCpu})(); (${fakeState})(${seed});`;
  const truth = p => p.page.evaluate(() => { const s = window.truth; return s && { n: s.n, rem: s.rem, keys: s.keys, phase: s.phase, taken: s.kami.taken.map(x => x.p), points: s.points }; });
  const level = (p, key) => p.page.locator(`.adv-sp-level[data-level="${key}"]`);
  async function startKami(strength, { rival = 0, seed = 1, turn = 0, ...opts } = {}) {
    const p = await open('', { init: kamiInit(seed, turn), storage: upperRecord([...Array(8).keys()].flatMap(i => [[i, 'oni'], [i, 'kami']])), reduced: true, ...opts });
    await p.page.locator('.adv-sp-tile').nth(rival).click();
    await level(p, strength).click();
    await p.page.locator('.adv-sp-hero-acts > .adv-btn--main').click();
    await go(p, 3050);
    return p;
  }
  // 本物の残りに効く手を1つ打つ
  async function hitTrue(p) {
    const t = await truth(p);
    if (t.phase !== 'play' || t.n === null || t.rem === 1) { await go(p, 100); return false; }
    const i = t.keys.findIndex(q => t.rem % q === 0);
    await (i < 0 ? p.page.locator('.adv-sp-declare') : p.page.locator('.adv-sp-key').nth(i)).click();
    await go(p, 100);
    return true;
  }
  const untilShow = async p => { for (let i = 0; i < 60; i++) { if (await p.page.locator('.adv-sp-number[data-show]').count()) return true; await go(p, 100); } return false; };
  // 式の読み上げの文。画面の部品を使わずに、式の文字から作る
  const wordsOf = show => SPEED.speedShowText(show).replace(/²/g, 'の 2じょう').replace(/[×＋−]/g, c => ` ${{ '×': 'かける', '＋': 'たす', '−': 'ひく' }[c]} `);
  // 画面と読み上げに出ている、文字のある所の数字を全部（キー・点・時計・取った素数は除く。式の中の数は、使う所で除く）
  const numbersOut = p => p.page.evaluate(() => {
    const box = document.querySelector('.adv-sp-match').cloneNode(true), out = [];
    for (const e of box.querySelectorAll('.adv-sp-key, .adv-sp-score, .adv-sp-time, .adv-sp-gems')) e.remove();
    const walk = e => {
      for (const a of e.attributes || []) if (/^(aria-|title$|alt$|data-|id$|value$)/.test(a.name)) out.push(a.value);
      for (const c of e.childNodes) { if (c.nodeType === 3) out.push(c.data); else walk(c); }
    };
    walk(box);
    return [...out, document.getElementById('adv-say').textContent, document.title].flatMap(t => t.match(/\d+/g) || []).map(Number);
  });

  for (const scene of KAMI_SCENES) {
    const isMatch = scene.endsWith('-match');
    for (const width of SIZES) for (const theme of ['day', 'night']) {
      const name = `${scene} ${width} ${theme}`, p = await open(`#demo=${scene}&still=1${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: { pf_x: '1' } });
      await checkPage(p, name);
      check(name + ': 保存に何も書かない', await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
      await snap(p, name.replace(/ /g, '-'));
      await p.close();
    }
    const large = await open(`#demo=${scene}&still=1`, { width: 320, fontScale: 2 });
    await checkPage(large, `${scene} 文字200%`);
    await snap(large, `${scene}-200`);
    await large.close();
    for (const size of [...SHORT, TINY]) {
      const p = await open(`#demo=${scene}&still=1`, size), out = await inView(p.page, isMatch ? SHOW_PARTS : scene === 'speed-kami' ? ['.adv-btn--main', '.adv-sp-level', '.adv-sp-book-open'] : scene === 'speed-kami-book' ? ['.adv-dialog .adv-btn--main', '.adv-dialog h2'] : ['.adv-btn--main']);
      check(`${scene} ${size.width}×${size.height}: 押す物が画面の中`, out.length === 0, out);
      await p.close();
    }
  }

  /* 鍵と開く条件・6つ並ぶ・えらんだ時の印と一言・わざの書 */
  {
    const p = await open('', { init: clock(), storage: record(), reduced: true });
    check('神: 6つ並ぶ', (await p.page.locator('.adv-sp-level').allTextContents()).join() === 'やさしめ,ふつう,つよめ,鬼,神,絶対神');
    for (const [key, line] of [['kami', '「神」は、鬼に 1ど かつと ひらくよ'], ['zettai', '「絶対神」は、神に 1ど かつと ひらくよ']]) {
      await level(p, key).click({ force: true });
      check(`${key}: とじている時は えらべず、押すと条件を言う`, await level(p, key).getAttribute('aria-disabled') === 'true' && await level(p, key).getAttribute('aria-pressed') === 'false' && await text(p, '.adv-toast') === line, await text(p, '.adv-toast'));
    }
    check('神: えらんでいない時は、わざの書を出さない', await p.page.locator('.adv-sp-book-open').isHidden());
    await p.close();
    for (const [beats, open1, open2, note] of [[[[0, 'oni']], true, false, '「絶対神」は、神に 1ど かつと ひらくよ'], [[[0, 'oni'], [0, 'kami']], true, true, null], [[[1, 'oni'], [1, 'kami']], false, false, '「鬼」は、1ど かつと ひらくよ']]) {
      const q = await open('', { init: clock(), storage: upperRecord(beats, { furigana: false }), reduced: true });
      await q.page.locator('.adv-sp-tile').first().click();
      const isOpen = async key => await level(q, key).getAttribute('aria-disabled') === null;
      const line = await q.page.locator('.adv-sp-level-note').allTextContents();
      check(`神: 開き方 ${beats.join('・')}`, await isOpen('kami') === open1 && await isOpen('zettai') === open2 && line.join() === (note || ''), line);
      await q.close();
    }
  }
  for (const [strength, about] of [['kami', '数が 式で 出るよ。1こ\u00a0とられると のこりが 見える'], ['zettai', '数が 式で 出るよ。のこりは さいごまで 見えない']]) {
    const p = await open('', { init: clock(), storage: upperRecord([...Array(7).keys()].flatMap(i => [[i, 'oni'], [i, 'kami']]), { furigana: false }), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    const rule = () => p.page.locator('.adv-sp-about').textContent(), words = () => p.page.locator('.adv-sp-hero-words').textContent();
    check(`${strength}: えらぶ前の罰は 1こ`, (await rule()).includes('かけらが 1こ あいてに わたる'), await rule());
    await level(p, strength).click();
    check(`${strength}: えらぶと、数の出方と罰 2こを言う`, (await words()).includes(about) && (await rule()).includes('かけらが 2こ あいてに わたる'), [await words(), await rule()]);
    await button(p, 'わざの 書').click();
    const titles = () => p.page.locator('.adv-sp-book h3').allTextContents();
    check(`${strength}: わざの書は、その相手に出る種類だけ`, (await titles()).join() === SPEED.speedBook(0).map(b => b.title).join(), await titles());
    check(`${strength}: 書の例の ² は上つき`, await p.page.locator('.adv-sp-book').evaluate(e => !/\^/.test(e.textContent)));
    await p.page.locator('.adv-dialog .adv-btn--main').click();
    await button(p, 'あそびかた').click();
    check(`${strength}: あそびかたの罰も 2こ`, (await p.page.locator('.adv-dialog').textContent()).includes('かけらも 2こ あいてへ'));
    await p.page.locator('.adv-dialog .adv-btn--main').click();
    await p.page.locator('.adv-sp-tile').nth(6).click();
    await level(p, strength).click();
    await button(p, 'わざの 書').click();
    check(`${strength}: 7人目の書は 全部の種類`, (await titles()).length === 6 && (await titles()).join() === SPEED.speedBook(6).map(b => b.title).join(), await titles());
    await p.page.locator('.adv-dialog .adv-btn--main').click();
    await level(p, 'hard').click();
    check(`${strength}: つよめに戻すと、罰は 1こ・書は出ない`, (await rule()).includes('かけらが 1こ') && await p.page.locator('.adv-sp-book-open').isHidden());
    check(`${strength}: えらぶ画面 エラー0`, p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 神をえらんだまま、まだ開いていない相手へ移ると、「あそびかた」の罰も 見出しと同じ 1こ に戻る */
  {
    const p = await open('', { init: clock(), storage: upperRecord([[0, 'oni'], [0, 'kami']], { furigana: false }), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    await level(p, 'kami').click();
    await p.page.locator('.adv-sp-tile').nth(5).click();
    await button(p, 'あそびかた').click();
    const rule = await text(p, '.adv-sp-about'), how = await text(p, '.adv-dialog');
    check('神から とじた相手へ: 見出しも あそびかたも 罰は 1こ', rule.includes('かけらが 1こ あいてに わたる') && how.includes('かけらも 1こ あいてへ'), [rule, how]);
    await p.close();
  }
  /* わざの書の説明: ² は上つきで、本文より ひと回り小さい。折れるのは ＝ の前と ことばの切れ目だけで、1つの式は2行に分かれない。「、」の後の「55 ＝ 5×11」は、1行に入る幅なら分かれない。横にはみ出さない */
  const SMALL_SUP = 0.77;   // 見出しの式（0.63）と同じ見え方になる、² の大きさ÷本文の字の上限
  const supRates = (p, css) => p.page.locator(css).evaluateAll(l => l.map(e => parseFloat(getComputedStyle(e).fontSize) / parseFloat(getComputedStyle(e.parentElement).fontSize)));
  for (const [width, height, fontScale, rivals] of [[375, 812, 1, [6]], [320, 568, 1, RIVAL_NOS], [320, 700, 2, RIVAL_NOS], [1280, 800, 1, [6]]]) {
    const p = await open('#demo=speed-kami&still=1', { width, height, fontScale, init: () => document.addEventListener('DOMContentLoaded', () => { const S = window.ADV_SPEED, { speedBook } = S; S.speedBook = () => speedBook(window.bookOf); }, { capture: true, once: true }) });
    let whole = 0;
    for (const rival of rivals) {
      await p.page.evaluate(i => { window.bookOf = i; }, rival);
      await button(p, 'わざの 書').click();
      const seen = await p.page.locator('.adv-dialog').evaluate(box => {
        const lines = [...box.querySelectorAll('.adv-book-lines li')], range = document.createRange(), cut = [], split = [];
        let whole = 0;
        for (const li of lines) {
          // 字を1つずつ見て、行が変わった所の前後の字を集める
          const walk = document.createTreeWalker(li, NodeFilter.SHOW_TEXT), chars = [];
          for (let node = walk.nextNode(); node; node = walk.nextNode()) if (!node.parentElement.closest('rt, rp')) for (let i = 0; i < node.length; i++) {
            range.setStart(node, i); range.setEnd(node, i + 1);
            const r = range.getBoundingClientRect();
            if (r.width && node.data[i].trim()) chars.push([node.data[i], r]);
          }
          const turned = i => i > 0 && chars[i][1].left < chars[i - 1][1].left && chars[i][1].top > chars[i - 1][1].top;
          chars.forEach(([c], i) => { if (turned(i) && (/[\dab×＋−()＝]/.test(chars[i - 1][0]) && /[\dab×＋−()]/.test(c) || /[、。]/.test(c))) cut.push(`${li.textContent}: ${chars[i - 1][0]}/${c}`); });
          // 「、」の後の「55 ＝ 5×11」。分かれている時は、つなげた幅が行に入らない時だけ
          const all = chars.map(([c]) => c).join(''), room = li.getBoundingClientRect().width;
          for (const m of all.matchAll(/、(\d+＝[\d×]+)(?=、|$)/g)) {
            const from = m.index + 1, to = from + m[1].length, turns = chars.slice(from, to).map((_, i) => i && turned(from + i) ? from + i : 0).filter(Boolean);
            if (!turns.length) { whole++; continue; }
            const rows = [from, ...turns, to], wide = rows.slice(1).reduce((n, end, i) => n + chars[end - 1][1].right - chars[rows[i]][1].left, 0) + parseFloat(getComputedStyle(li).fontSize) * 0.4;   // 0.4 は、折れた所の空白の分
            if (wide <= room) split.push(`${m[1]} ${Math.round(wide)}/${Math.round(room)}`);
          }
        }
        const labels = [...box.querySelectorAll('.adv-book-lines [role="img"]')].map(e => e.getAttribute('aria-label'));
        return { cut, split, whole, labels, flat: lines.filter(li => li.textContent.includes('²')).length, sup: box.querySelectorAll('.adv-book-lines sup').length, over: Math.max(box.scrollWidth - box.clientWidth, ...lines.map(li => li.scrollWidth - li.clientWidth)) };
      });
      const name = `わざの書の説明 ${rival + 1}人目 ${width}×${height} 文字${fontScale * 100}%`, squares = (SPEED.speedBook(rival).flatMap(b => b.lines).join('').match(/²/g) || []).length;
      check(name + ': ² は 式と同じ上つき', seen.flat === 0 && seen.sup === squares, [seen.flat, seen.sup, squares]);
      const rates = await supRates(p, '.adv-book-lines sup');
      check(name + ': ² は 本文より ひと回り小さい', rates.length === squares && rates.every(x => x <= SMALL_SUP), rates);
      check(name + ': 式の途中で折れない', seen.cut.length === 0, seen.cut);
      check(name + ': 「、」の後の「数 ＝ かけ算」は、入る幅なら1行', seen.split.length === 0, seen.split);
      check(name + ': 横にはみ出さない', seen.over <= 0, seen.over);
      if (rival === 6) check(name + ': ² のある式の読み上げは ことば', seen.labels.includes('48の 2じょう ひく 1') && seen.labels.length === 4, seen.labels);
      whole += seen.whole;
      await p.page.locator('.adv-dialog .adv-btn--main').click();
    }
    check(`わざの書の説明 ${width}×${height} 文字${fontScale * 100}%: 1行に入った「数 ＝ かけ算」がある`, whole > 0, whole);
    await p.close();
  }
  for (const scene of ['speed-kami-result', 'speed-kami-lose']) {
    const p = await open(`#demo=${scene}&still=1`), rates = await supRates(p, '.adv-sp-end-list sup');
    check(`${scene}: 式の正体の ² は 本文より ひと回り小さい`, rates.length > 0 && rates.every(x => x <= SMALL_SUP), rates);
    await p.close();
  }

  /* 対戦: 式の出方・とった素数・のこりが 見える／見えない */
  for (const strength of ['kami', 'zettai']) {
    const p = await startKami(strength, { rival: 3 }), name = `${strength} の対戦`;
    check(name + ': 式が出る・² は上つき・読み上げは言葉', await untilShow(p) && await p.page.locator('.adv-sp-number sup').count() > 0 && /の 2じょう ひく /.test(await p.page.locator('.adv-sp-number [role="img"]').getAttribute('aria-label')), await text(p, '.adv-sp-number'));
    check(name + ': キーは 6つ・空の色', await p.page.locator('.adv-sp-key').count() === 6 && await p.page.locator('.adv-sp-match').getAttribute('data-tier') === strength);
    const show = await text(p, '.adv-sp-number');
    while (!(await hitTrue(p)));
    const t = await truth(p);
    check(name + ': とった素数の札', await p.page.locator('.adv-sp-gems [data-who="me"]').allTextContents().then(x => x.join()) === String(t.taken[0]) && (await p.page.locator('.adv-sp-taken').getAttribute('aria-label')) === `とった 素数。きみ ${t.taken[0]}`);
    if (t.rem > 1) check(name + (strength === 'kami' ? ': 1こ取られると のこりが出る' : ': 1こ取られても 式のまま'), await text(p, '.adv-sp-number') === (strength === 'kami' ? String(t.rem) : show), [await text(p, '.adv-sp-number'), t]);
    // おてつき: きみ→相手へ 2こ（持っている分まで。足りない分は 相手にだけ入る）
    while ((await truth(p)).points.me < 3) await hitTrue(p);
    await untilShow(p);
    const was = await truth(p), wrong = was.keys.findIndex(q => was.rem % q !== 0);
    await p.page.locator('.adv-sp-key').nth(wrong).click(); await go(p, 100);
    const now = await truth(p);
    check(name + ': おてつきで 2こ わたる', now.points.me === was.points.me - 2 && now.points.cpu === was.points.cpu + 2 && await score(p, 'me') === now.points.me && await score(p, 'cpu') === now.points.cpu, [was.points, now.points]);
    check(name + ': 減った数・増えた数の印', (await p.page.locator('.adv-sp-change').allTextContents()).sort().join() === ['−2', '＋2'].sort().join(), await p.page.locator('.adv-sp-change').allTextContents());
    check(name + ': 氷の文・読み上げも 2こ', (await text(p, '.adv-sp-ice')).includes('2こ ネジローへ') && await p.page.evaluate(() => window.heard.some(x => x.includes('かけらが 2こ ネジローに わたった'))));
    await go(p, 3000);
    await cpuDoes(p, 'miss');
    let line = '';
    for (let i = 0; i < 60 && !/おてつき！/.test(line); i++) { await go(p, 100); line = await text(p, '.adv-sp-line'); }
    check(name + ': 相手の おてつきは「2こ もらった！」', line === 'ネジローが おてつき！ 2こ もらった！', line);
    await cpuDoes(p, 'wait');
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 背の低い画面では、名前と「わざの 書」が1段に並ぶ。8人のだれでも、名前が割れず、ボタンと重ならない。320×568・360×640・375×667 は、次の輪で文字の大きさも変えて見る */
  for (const [width, height] of [[320, 454], [320, 700]]) {
    const p = await open('#demo=speed-kami', { width, height, reduced: true });
    const bad = await p.page.evaluate(() => {
      const h2 = document.querySelector('.adv-sp-hero h2'), book = document.querySelector('.adv-sp-book-open').getBoundingClientRect(), range = document.createRange();
      return window.ADV_ART.RIVALS.map(r => r.name).filter(name => {
        h2.textContent = name;
        range.selectNodeContents(h2);
        const t = range.getBoundingClientRect();
        return t.height > parseFloat(getComputedStyle(h2).fontSize) * 1.9 || (t.right > book.left && t.left < book.right && t.bottom > book.top && t.top < book.bottom);
      });
    });
    check(`強さ選び ${width}x${height}: 名前が1行で「わざの 書」と重ならない`, bad.length === 0, bad);
    await p.close();
  }
  /* 文字を大きくした時も、名前は ボタンと重ならず、枠からもはみ出さない。背の低い画面（高さ700まで）では、名前は1行（高い画面では、長い名前が2行になってよい）。強さのボタンの字も、どれを えらんでいても 枠の中 */
  for (const [width, height] of [[320, 568], [320, 812], [360, 640], [375, 667], [375, 812], [390, 664]]) for (const fontScale of [1, 1.3, 2]) {
    const p = await open('#demo=speed-kami&still=1', { width, height, fontScale }), name = `強さ選び ${width}x${height} 文字${fontScale * 100}%`;
    const bad = await p.page.evaluate(() => {
      const h2 = document.querySelector('.adv-sp-hero h2'), range = document.createRange(), side = document.querySelector('.adv-sp-select').getBoundingClientRect().right - 16;
      return window.ADV_ART.RIVALS.map(r => r.name).filter(name => {
        h2.textContent = name;
        range.selectNodeContents(h2);
        const t = range.getBoundingClientRect(), book = document.querySelector('.adv-sp-book-open').getBoundingClientRect();
        return (innerHeight <= 700 && t.height > parseFloat(getComputedStyle(h2).fontSize) * 1.9) || t.right > side + 1 || book.right > side + 1 || (t.right > book.left && t.left < book.right && t.bottom > book.top && t.top < book.bottom);
      });
    });
    check(name + ': 8人の名前が「わざの 書」と重ならず、はみ出さない（高さ700までは1行）', bad.length === 0, bad);
    const wide = await p.page.evaluate(() => {
      const out = [], buttons = [...document.querySelectorAll('.adv-sp-level')];
      document.querySelectorAll('.adv-sp-level-lock').forEach(x => x.remove());   // 角から わざと はみ出している絵
      for (const b of buttons) {
        buttons.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        for (const x of buttons) if (x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight) out.push(`${x === b ? '✓' : ''}${x.textContent} ${x.scrollWidth}/${x.clientWidth}`);
      }
      return [...new Set(out)];
    });
    check(name + ': 強さのボタンの字が 枠の中', wide.length === 0, wide);
    await p.close();
  }
  {
    const p = await open('#demo=speed-kami&still=1', { width: 568, height: 320 }), { close } = await measure(p.page);
    check('強さ選び 568×320: 押す所の間8px以上', close.length === 0, close);
    await p.close();
  }
  /* 負けた画面: 案内している「わざの 書」は1つだけで、最初の画面の中（式の一覧より上） */
  {
    const p = await open('#demo=speed-kami-lose&still=1', { height: 812 }), book = button(p, 'わざの 書');
    const out = await inView(p.page, ['.adv-sp-end-tip', '.adv-btn--main']);
    // 箱は見つかった分だけ返る（一覧やボタンが無い時は、待たずに落とす）
    const boxes = async target => target.evaluateAll(els => els.map(el => { const b = el.getBoundingClientRect(); return [b.top, b.bottom]; }));
    const books = await boxes(book), lists = await boxes(p.page.locator('.adv-sp-end-list'));
    check('神に まけた: 「わざの 書」が最初の画面の中', out.length === 0 && books.length === 1 && lists.length === 1 && books[0][1] <= 812 && books[0][1] <= lists[0][0], [out, books, lists]);
    // 見本の相手は4人目。1人目とは、書の中身がちがう
    const titlesOf = rival => SPEED.speedBook(rival).map(b => b.title).join();
    await book.click();
    for (let i = 0; i < 20 && !await p.page.locator('.adv-sp-book').count(); i++) {   // 先に ごほうびの札が出ていれば、とじる
      const more = p.page.locator('.adv-cel .adv-btn--main');
      if (await more.count()) await more.click();
      await p.page.waitForTimeout(100);
    }
    const titles = await p.page.locator('.adv-sp-book h3').allTextContents();
    check('神に まけた: 開くのは、その相手の書', titles.join() === titlesOf(3) && titlesOf(3) !== titlesOf(0), titles);
    await p.close();
  }
  /* 結果で「わざの 書」を先に押しても、ごほうびの札が先に出て、とじた後に書が開く */
  {
    const p = await open('', { init: kamiInit(1, 0), storage: upperRecord([[0, 'oni']], { furigana: false }), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    await level(p, 'kami').click();
    await button(p, 'もちたと たいけつ').click();
    await go(p, 3050);
    while ((await truth(p)).phase !== 'done') await hitTrue(p);
    await go(p, 1950);
    await button(p, 'わざの 書').click();
    const first = [await p.page.locator('.adv-cel').count(), await p.page.locator('.adv-sp-book').count()];
    check('神に かった: 「わざの 書」を押しても、書より先に ごほうびの札', first.join() === '1,0', first);
    if (first[1] === 0) await closeParty(p);   // 書が先に出ていると、札は書の下で押せない
    check('神に かった: 札をとじると 書が開く', await p.page.locator('.adv-sp-book').count() === 1 && await p.page.locator('.adv-cel').count() === 0);
    check('神に かった: 書とごほうび エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  /* キーの数は、神・絶対神の 1・2人目だけ 6つ。鬼は今までどおり（きめた数は対戦の口が持つ） */
  for (const [strength, want] of [['oni', SPEED.speedInit({ mode: 'vs', rival: 0, strength: 'oni', seed: 1 }).keys.length], ['kami', 6], ['zettai', 6]]) {
    const p = await open('', { init: clock(), storage: upperRecord([[0, 'oni'], [0, 'kami']]), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    await level(p, strength).click();
    await button(p, 'もちたと たいけつ').click();
    check(`1人目の ${strength}: キーは ${want}こ`, await p.page.locator('.adv-sp-key').count() === want && (strength !== 'oni' || want < 6), want);
    await p.close();
  }
  /* 持ち分が 1こ の時・相手が 9こ の時の罰は、実際に動いた数だけを見せる */
  {
    const p = await startKami('zettai');
    while ((await truth(p)).points.me < 1) await hitTrue(p);
    await untilShow(p);
    const was = await truth(p);
    await p.page.locator('.adv-sp-key').nth(was.keys.findIndex(q => was.rem % q !== 0)).click(); await go(p, 100);
    const now = await truth(p), lost = was.points.me - now.points.me, got = now.points.cpu - was.points.cpu, shown = await p.page.locator('.adv-sp-change').allTextContents();
    check('絶対神: 持ち分が 1こなら、減るのは 1こ・相手に入るのは 2こ', was.points.me === 1 && (lost === 1 && got === 2 && shown.sort().join() === ['−1', '＋2'].sort().join()), [was.points, now.points, shown]);
    await p.close();
  }

  /* 漏れ: 絶対神は対戦の間ずっと、神は 1こ取られるまで、数も のこりも 画面・読み上げ・絵に出ない */
  for (const [strength, title] of [['zettai', '絶対神'], ['kami', '神']]) for (const rival of [0, 3, 5, 7]) {
    const run = async seed => {
      const p = await startKami(strength, { rival, seed, turn: rival }), frames = [], leaks = [];
      let turns = 0, gaps = 0, marks = 0, stops = 0, reads = 0;
      const misread = [];
      const look = async () => {
        const t = await truth(p), done = t.phase === 'gap' || t.rem === 1;
        const html = await p.page.evaluate(() => { const m = document.querySelector('.adv-sp-match'); return m ? m.outerHTML + '\n' + window.heard.join('|') : ''; });
        frames.push(html);
        if (!html || t.n === null) return;
        marks += await p.page.locator('.adv-sp-creature :is(.adv-horn, .adv-tail, .adv-spot, .adv-glow)').count();
        if (done) { gaps++; check(`${title} ${rival + 1}人目: 取り切った後の 大きい数の所は 空`, await text(p, '.adv-sp-number') === ''); return; }
        if (strength === 'kami' && t.taken.length) return;   // 神は、1こ取られた後は のこりを見せる
        const small = new Set([...t.taken, 0, 1, 2, 10, ...((await p.page.evaluate(() => window.ADV_SPEED.speedShowText(window.truth.kami.show))).match(/\d+/g)).map(Number)]);   // 取った素数・こ数の文に出る数と、画面に出ている式の中の数（読み上げに入る）
        const out = (await numbersOut(p)).filter(x => (x === t.n || x === t.rem) && !small.has(x));
        if (out.length) leaks.push([t, out]);
        // 式が出ている間の読み上げは、式の文字と同じ事だけを言う
        const label = await p.page.locator('.adv-sp-number [role="img"]').evaluateAll(l => l.map(e => e.getAttribute('aria-label')));
        if (label.length) { reads++; const want = wordsOf(await p.page.evaluate(() => window.truth.kami.show)); if (label.join() !== want) misread.push([label, want]); }
        turns++;
      };
      for (let i = 0; i < 90 && await p.page.locator('.adv-sp-match').count(); i++) {
        // 7回に1回は おてつき、5回に1回は相手に取らせる
        const t = await truth(p);
        if (t.phase === 'play' && t.n !== null && i % 7 === 6) { const w = t.keys.findIndex(q => t.rem % q !== 0); if (w >= 0) { await p.page.locator('.adv-sp-key').nth(w).click(); await go(p, 100); await look(); await go(p, 2000); } }
        else if (i % 5 === 4) { await cpuDoes(p, 'take'); await go(p, 700); await cpuDoes(p, 'wait'); await go(p, 100); } else await hitTrue(p);
        await look();
        if (i === 12 && await button(p, 'とめる').count()) {   // とめて、つづける（とめている間・秒読み・新しい式）
          await button(p, 'とめる').click(); await go(p, 100); await look();
          await button(p, 'つづける').click(); await go(p, 500); await look();
          await go(p, RESUME_COUNT_MS); await look();
          stops++;
        }
        if ((await truth(p)).phase === 'done') break;
      }
      const errors = p.log.errors.slice();
      await p.close();
      return { frames, leaks, misread, reads, turns, gaps, marks, stops, errors };
    };
    const a = await run(1), b = await run(2), name = `${title} ${rival + 1}人目`;
    check(name + ': 対戦の間、数も のこりも 文字・aria・title に無い', a.leaks.length === 0 && a.turns > (strength === 'kami' ? 2 : 10) && a.gaps > 0 && a.stops === 1, [a.leaks.slice(0, 3), a.turns, a.gaps, a.stops]);
    check(name + ': 式の読み上げは、式の文字のとおり', a.misread.length === 0 && a.reads > (strength === 'kami' ? 2 : 10), [a.misread.slice(0, 2), a.reads]);
    check(name + ': 生き物に、つの・しっぽなどの印（手がかり）が無い', a.marks === 0, a.marks);
    const at = a.frames.findIndex((f, i) => f !== b.frames[i]);
    check(name + ': 状態の答えを でたらめに替えても、画面・絵・読み上げは1字も同じ', at < 0 && a.frames.length === b.frames.length, at < 0 ? [a.frames.length, b.frames.length] : (() => { const x = a.frames[at], y = b.frames[at] || ''; let i = 0; while (x[i] === y[i]) i++; return [at, x.slice(i - 60, i + 60), y.slice(i - 60, i + 60)]; })());
    check(name + ': エラー0', !a.errors.length && !b.errors.length, [a.errors, b.errors]);
  }

  /* 漏れ（動きあり・本物の相手）: 時間切れ・延長・結果まで、画面は 状態の答えに当たる所を1度も読まない */
  function guardState() {
    document.addEventListener('DOMContentLoaded', () => {
      const S = window.ADV_SPEED, real = new WeakMap(), whole = { ...S }, own = s => real.get(s) || s;
      window.reads = [];
      const wrap = s => {
        const o = { ...s };
        for (const k of ['n', 'rem', 'kami', 'lastTake', 'seed', 'cpuTurn']) Object.defineProperty(o, k, { get() { window.reads.push(`${k} ${new Error().stack.split('\n')[2]}`); return s[k]; } });
        real.set(o, s);
        window.truth = s;
        return o;
      };
      S.speedInit = (...a) => wrap(whole.speedInit(...a));
      S.speedStep = (s, ...a) => { const r = whole.speedStep(own(s), ...a); return { ...r, state: wrap(r.state) }; };
      for (const f of ['speedView', 'speedCpuPlan', 'speedResult']) S[f] = (s, ...a) => whole[f](own(s), ...a);
    }, { once: true, capture: true });
  }
  for (const [strength, title] of [['kami', '神'], ['zettai', '絶対神']]) for (const [plan, rival] of [['時間切れ', 2], ['延長', 5]]) {
    const p = await startKami(strength, { rival, reduced: false, init: `${clock(rival)} (${guardState})();` }), name = `動きあり・本物の相手 ${title} ${plan}`, leaks = [];
    const now = () => p.page.evaluate(() => { const s = window.truth; return { phase: s.phase, n: s.n, rem: s.rem, keys: s.keys, taken: s.kami.taken.map(x => x.p), me: s.points.me, cpu: s.points.cpu, left: s.deadline - s.t }; });
    let looks = 0;
    const look = async () => {
      const t = await now();
      if (t.phase !== 'play' || t.rem === 1 || (strength === 'kami' && t.taken.length)) return;
      // 前の式の正体は 次の式が出た後も少し残るので、その数と、今の式に見えている数は除く
      const known = await p.page.evaluate(() => { const { past, show } = window.truth.kami; return [show, ...past.slice(0, -1).flatMap(f => [f.show, f.parts, f.factors, f.n])].flatMap(x => JSON.stringify(x).match(/\d+/g)).map(Number); });
      const small = new Set([...known, ...t.taken, 0, 1, 2, 10]), out = (await numbersOut(p)).filter(x => (x === t.n || x === t.rem) && !small.has(x));
      if (out.length) leaks.push([t, out]);
      looks++;
    };
    // 相手に1こ取らせてから、延長は同じ点・時間切れは きみが1こ多い所で、時計を終わりまで進める
    let t = await now();
    for (let i = 0; i < 400 && t.phase !== 'done' && !(t.phase === 'play' && t.cpu > 0 && t.me === t.cpu + (plan === '延長' ? 0 : 1)); i++) {
      if (t.phase === 'play' && t.cpu > 0 && t.me <= t.cpu) await p.page.keyboard.press(t.keys.some(q => t.rem % q === 0) ? '1234567890'[t.keys.findIndex(q => t.rem % q === 0)] : 'Enter');
      await go(p, 100);
      await look();
      t = await now();
    }
    await p.page.evaluate(ms => window.skip(ms), t.left);
    await go(p, 60);
    await look();
    if (plan === '延長') {
      check(name + ': えんちょう に なる', await text(p, '.adv-sp-time b') === 'えんちょう' && (await now()).phase !== 'done', [t, await now()]);
      for (let i = 0; i < 300 && (await now()).phase !== 'done'; i++) { await go(p, 100); await look(); }
      check(name + ': 相手が つぎの1こで決める', (await now()).cpu === t.cpu + 1, [t, await now()]);
    } else check(name + ': じかんで きまる', await text(p, '.adv-sp-line') === 'じかんで きまり', await text(p, '.adv-sp-line'));
    await go(p, 2000);
    check(name + ': 結果に 式の正体が出る', await p.page.locator('.adv-sp-end-list li').count() === await p.page.evaluate(() => window.truth.kami.past.length));
    await closeParty(p);
    const reads = await p.page.evaluate(() => window.reads);
    check(name + ': 画面は 答えを読まない', reads.length === 0, reads.slice(0, 3));
    check(name + ': 数も のこりも 出ない', leaks.length === 0 && looks > 5, [leaks.slice(0, 3), looks]);
    check(name + ': 読んだら分かる仕掛けが効いている', await p.page.evaluate(() => { const s = window.ADV_SPEED.speedInit({ mode: 'vs', rival: 0, strength: 'kami', seed: 1 }); return [s.n, s.kami, window.reads.length][2]; }) === 2);
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 負けた結果: 式の正体は、対戦に出た式の全部・わざの書の案内・もういちども同じ強さ */
  for (const [strength, title] of [['kami', '神'], ['zettai', '絶対神']]) {
    const p = await startKami(strength, { storage: upperRecord([[0, 'oni'], [0, 'kami']], { furigana: false }) }), name = `${title}に まけた`, shows = [];
    await cpuDoes(p, 'take');
    for (let i = 0; i < 400 && (await truth(p)).phase !== 'done'; i++) {
      await go(p, 100);
      const show = await p.page.locator('.adv-sp-number[data-show]').allTextContents();
      if (show.length && show[0] !== shows[shows.length - 1]) shows.push(show[0]);
    }
    await go(p, 2000);
    const rows = await p.page.locator('.adv-sp-end-list li').allTextContents();
    check(name + ': 式の正体は、出た式の全部を 出た順に', shows.length > 1 && rows.map(r => r.split(' ＝ ')[0]).join() === shows.join(), [rows, shows]);
    check(name + ': わざの書の案内', await p.page.locator('.adv-sp-end-tip').allTextContents().then(x => x.join()) === '「わざの 書」を 読むと、式の 見ぬき方が わかるよ');
    await closeParty(p);
    await button(p, `もういちど（${title}）`).click();
    await go(p, 3050);
    check(name + ': もういちども 同じ強さ', await p.page.locator('.adv-sp-match').getAttribute('data-tier') === strength, await p.page.locator('.adv-sp-match').getAttribute('data-tier'));
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 決まった回数かった相手は、その強さの経験値も はんぶん（鬼の分は上で見る） */
  for (const [strength, title] of [['kami', '神'], ['zettai', '絶対神']]) for (const wins of [STATE.ONI_HALF_WINS - 1, STATE.ONI_HALF_WINS]) {
    const p = await open('', { init: clock(), storage: upperRecord([[0, 'oni'], [0, 'kami'], ...Array(wins - (strength === 'kami' ? 1 : 0)).fill([0, strength])]), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    await level(p, strength).click();
    const line = await p.page.locator('.adv-sp-half:visible').allTextContents();
    check(`${title}に ${wins}回: はんぶんの文`, line.join() === (wins < STATE.ONI_HALF_WINS ? '' : `${title}に ${STATE.ONI_HALF_WINS}かい かった あいては けいけんち はんぶん`), line);
    await p.close();
  }

  /* 式の先作り: 重い計算（素数に分ける事の回数で見る）は、強さを選んだ後の待ちの間に済み、「たいけつ」を押してからは ほとんど無い */
  const openWork = opts => open('', { init: `${clock()} (${() => document.addEventListener('DOMContentLoaded', () => {
    const C = window.ADV_CORE, { smallestFactor } = C;
    window.work = 0;
    C.smallestFactor = n => { window.work += 1; return smallestFactor(n); };
  }, { once: true, capture: true })})();`, storage: upperRecord(RIVAL_NOS.flatMap(i => [[i, 'oni'], [i, 'kami']])), ...opts });
  const workOf = p => p.page.evaluate(() => { const n = window.work; window.work = 0; return n; });
  const pickRival = (p, i) => p.page.locator('.adv-sp-tile').nth(i).click();
  for (const [strength, title] of [['kami', '神'], ['zettai', '絶対神']]) for (const reduced of [false, true]) {
    const p = await openWork({ reduced }), name = `${title}${reduced ? '（動きを減らす端末）' : ''}`;
    await pickRival(p, 7);
    await workOf(p);
    await level(p, strength).click();
    let early = 0;
    if (reduced) {
      await go(p, 60);
      early = await workOf(p);
      check(name + ': 式の先作りは、待つ動きが無いので すぐ始まる', early > 1000, early);
    } else {
      await go(p, 640);
      const during = await workOf(p);
      check(name + ': 式の先作りは、相手が のび上がる動き（0.64秒）の間は始まらない', during === 0, during);
      await go(p, 900);
      early = await workOf(p);
    }
    await p.page.locator('.adv-sp-hero-acts > .adv-btn--main').click();
    await go(p, 3050);
    const late = await workOf(p);
    check(name + ': 式の先作りは、「たいけつ」を押す前に済む', early > 1000 && late < 200 && await p.page.locator('.adv-sp-number[data-show]').count() === 1, [early, late]);
    await p.close();
  }
  /* 続けて選び直した時は、前に選んだ分の先作りが、後の動きの途中で走らない。最後に選んだ分だけを、その動きの後に作る */
  {
    const p = await openWork(), during = async ms => { await go(p, ms); return workOf(p); };
    await pickRival(p, 7);
    await workOf(p);
    await level(p, 'kami').click();
    await go(p, 400);
    await level(p, 'zettai').click();
    const roar = await during(640), after = await during(300);
    check('先作り: 強さを選び直すと、後の のび上がる動きの間は始まらず、その後に作る', roar === 0 && after > 1000, [roar, after]);
    await pickRival(p, 6);
    await workOf(p);
    await level(p, 'kami').click();
    await go(p, 500);
    await pickRival(p, 5);
    const come = await during(420);
    await level(p, 'kami').click();
    const again = await during(640), last = await during(300);
    check('先作り: 相手を選び直すと、相手が出る動き・のび上がる動きの間は始まらず、その後に作る', come === 0 && again === 0 && last > 0, [come, again, last]);
    await p.close();
    // まだ とじている相手へ移った時も同じ
    const q = await openWork({ storage: upperRecord([[0, 'oni'], [0, 'kami']]) });
    await pickRival(q, 0);
    await level(q, 'kami').click();
    await go(q, 500);
    await workOf(q);
    await pickRival(q, 5);
    await go(q, 420);
    const closed = await workOf(q);
    check('先作り: とじた相手へ移っても、出る動きの間は始まらない', closed === 0, closed);
    await q.close();
  }

  /* 勝ちの結果: 見出し・★なし・式の正体・つぎの強さが ひらいた知らせ・記録 */
  for (const [strength, title, told] of [['oni', '鬼', 'もちたの「神」数が 式で 出る きょうそうだよ'], ['kami', '神', 'もちたの「絶対神」のこりの 数が さいごまで 見えない きょうそうだよ'], ['zettai', '絶対神', null]]) {
    const beats = { oni: [], kami: [[0, 'oni']], zettai: [[0, 'oni'], [0, 'kami']] }[strength], name = `${title}に かった`;
    const p = await open('', { init: strength === 'oni' ? clock() : kamiInit(1, 0), storage: beats.length ? upperRecord(beats, { furigana: false }) : record({ wins: [0], settings: { furigana: false } }), reduced: true });
    await p.page.locator('.adv-sp-tile').first().click();
    await level(p, strength).click();
    await button(p, 'もちたと たいけつ').click();
    await go(p, 3050);
    if (strength === 'oni') await takeUntil(p, byMouse(p), 10); else while ((await truth(p)).phase !== 'done') await hitTrue(p);
    await go(p, 2000);
    check(name + ': 見出し', await text(p, 'h1') === `${title}の もちたに かった！！`, await text(p, 'h1'));
    check(name + ': ★は無く、しるしの1行', await p.page.locator('.adv-sp-end > .adv-sp-stars').count() === 0 && (await text(p, '.adv-sp-end-oni')).includes(`${title}に かった`));
    check(name + ': 主ボタン', await text(p, '.adv-btn--main') === `もういちど（${title}）`);
    const rows = await p.page.locator('.adv-sp-end-list li').allTextContents();
    if (strength === 'oni') check(name + ': 鬼には 式の正体が無い', rows.length === 0);
    else check(name + ': 式の正体の一覧（式 ＝ 途中 ＝ 素数）', rows.length > 1 && rows.every(r => /^.+ ＝ .+×.+$/.test(r)) && !rows.some(r => /null|undefined/.test(r)), rows);
    let said = '';
    for (let i = 0; i < 40; i++) {
      await go(p, 400);
      said += await p.page.evaluate(() => [...document.querySelectorAll('.adv-cel, #adv-bands')].map(x => x.textContent).join());
      const more = p.page.locator('.adv-cel .adv-btn--main');
      if (await more.count()) await more.click();
    }
    check(name + ': つぎの強さの知らせ', (told ? said.includes(told) : !/もちたの「(鬼|神|絶対神)」/.test(said)) && !/undefined/.test(said), said.slice(0, 300));
    const s = await saved(p), key = STATE.SPEED_TIERS[strength].key;
    check(name + ': その強さの記録に 1勝', s.tiers[key][0].wins === 1 && s.tiers[key][0].losses === 0, s.tiers[key]);
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    await p.page.evaluate(() => window.ADV_APP.go('speed'));
    check(name + ': 相手の札の印', (await p.page.locator('.adv-sp-tile').first().getAttribute('aria-label')).includes(`${title}にも かった`));
    await p.close();
  }

  /* いちばん長い式・いちばん長い正体でも切れない。式のプールは相手とキーで決まるので、その式だけが出るようにして見る */
  for (const [rival, pickBy] of [[6, f => SPEED.speedShowText(f.show).length], [6, f => [f.parts, f.factors].join().length], [5, f => [f.parts, f.factors].join().length]]) {
    const list = SPEED.speedFormulas(rival), longest = list.reduce((a, b) => (pickBy(b) > pickBy(a) ? b : a));
    for (const [width, height, fontScale] of [[375, 812], [360, 740], [375, 667], [320, 568], [320, 454], [900, 720], [1280, 800], [320, 700, 2]]) {
      const p = await open('', { init: `${kamiInit(1, 0)} (${want => {
        document.addEventListener('DOMContentLoaded', () => {
          const S = window.ADV_SPEED, view = S.speedView, step = S.speedStep;
          // 見せる口の式と、取り切った時の正体だけを、長い物に替える（対戦の計算はそのまま）
          S.speedView = (...a) => { const v = view(...a); return v.kami ? { ...v, kami: { ...v.kami, show: want.show, taken: want.taken || v.kami.taken } } : v; };
          S.speedStep = (...a) => { const r = step(...a); return { ...r, fx: r.fx.map(f => (f.type === 'clear' && f.show ? { ...f, ...want } : f)) }; };
        }, { once: true, capture: true });
      }})(${JSON.stringify({ show: longest.show, parts: longest.parts, factors: longest.factors, taken: longest.factors.map((q, i) => ({ p: q, who: i % 2 ? 'cpu' : 'me' })) })});`, storage: upperRecord([...Array(8).keys()].flatMap(i => [[i, 'oni'], [i, 'kami']])), reduced: true, width, height, fontScale });
      await p.page.locator('.adv-sp-tile').nth(rival).click();
      await level(p, 'zettai').click();
      await p.page.locator('.adv-sp-hero-acts > .adv-btn--main').click();
      await go(p, 3050);
      const name = `長い式 ${SPEED.speedShowText(longest.show)}（${rival + 1}人目） ${width}×${height}${fontScale ? ' 文字200%' : ''}`;
      const over = css => p.page.locator(css).evaluateAll(l => l.map(e => {
        const range = document.createRange(), box = e.closest('.adv-sp-stage, .adv-sp-line').getBoundingClientRect(), pad = document.querySelector('.adv-sp-pad').getBoundingClientRect();
        range.selectNodeContents(e);
        const r = range.getBoundingClientRect(), side = innerHeight <= 520 && innerWidth >= 600;
        return Math.round(Math.max(box.left - r.left, r.right - box.right, r.right - innerWidth, side ? 0 : r.bottom - pad.top));
      }));
      await untilShow(p);
      const cut = [...await over('.adv-sp-number'), ...await over('.adv-sp-gems')];
      check(name + ': 式と札が切れない', cut.length === 2 && cut.every(x => x <= 1), cut);
      const covered = await p.page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), a = r('.adv-sp-number [role="img"]'), b = r('.adv-sp-gems'); return Math.round(a.bottom - b.top); });
      check(name + ': 式と札が重ならない', covered <= 8, covered);
      const row = await p.page.locator('.adv-sp-gems b').evaluateAll(l => l.map(e => e.getBoundingClientRect())), gaps = row.slice(1).map((r, i) => Math.round((r.left - row[i].right) * 2) / 2);
      check(name + ': 札は1段で、間が同じ', new Set(row.map(r => r.top)).size === 1 && new Set(gaps).size === 1, gaps);
      const out = await inView(p.page, SHOW_PARTS.filter(x => x !== '.adv-sp-line'));
      check(name + ': 数・札・キーが画面の中', out.length === 0, out);
      for (let i = 0; i < 60 && !await p.page.locator('.adv-sp-truth').count(); i++) await hitTrue(p);
      const line = await over('.adv-sp-truth');
      check(name + ': 正体の1行が切れない', line.length === 1 && line[0] <= 1, line);
      check(name + ': 正体が出ても 下にはみ出さない', await p.page.evaluate(() => document.documentElement.scrollHeight - innerHeight) <= 1, await p.page.evaluate(() => document.documentElement.scrollHeight - innerHeight));
      await snap(p, `long-${rival}-${longest.show.length}-${width}x${height}${fontScale ? '-200' : ''}`);
      await p.close();
    }
  }
});
