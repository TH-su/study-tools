// 画面の機械の確かめで使う共通の道具。tests/<名前>-check.mjs はこのファイルだけを読んで書ける。
//
// ■ いちばん小さい例（node tests/play-check.mjs で回る。落ちた数が 0 でなければ終了コード 1）
//   import { runChecks, SIZES } from './lib.mjs';
//   await runChecks(async ({ open, check, checkPage }) => {
//     for (const size of SIZES) for (const theme of ['day', 'night']) {
//       const p = await open('#demo=battle-pf&still=1' + (theme === 'night' ? '&theme=night' : ''), { width: size });
//       await checkPage(p, `battle-pf ${size} ${theme}`);      // エラー0・外への通信0・横のはみ出し0・押す所44px以上
//       check('答えの欄がある', await p.page.locator('.adv-answer').count() === 1);
//       await p.close();
//     }
//   });
//
// ■ runChecks(fn)    配信と Chrome を始め、fn が終わったら（途中で落ちても）必ず止めて片づける。fn に渡す物:
//   url                配信の根（例 http://127.0.0.1:51234）
//   open(hash, opts)   adventure.html を新しいまどで開く → { page, log, close }。page は playwright の page。毎回まっさらな localStorage
//       opts.width・height      画面の大きさ（既定 375×812）
//       opts.dark               端末の設定が暗い時 true ／ opts.reduced  端末が「動きを減らす」の時 true
//       opts.storage            開く前に入れておく localStorage の中身 {鍵: 文字}（最初の1回だけ入る。再読み込みでは入れ直さない）
//       opts.block              読み込みを止めるファイル名の配列（例 ['adventure-fx.js']）。止めた分のエラーは数えない
//       opts.swap               中身を差し替えるファイル {名前: 文字}（例 前の版の画面と見比べる時）
//       opts.hold               届くのを止めておくファイル名の配列。open は画面の部品がそろった所で返り、返った物の release() で届く
//       opts.mouse              マウスの端末（hover・fine）として見る時 true。省くと、指で触る端末（hover:none・coarse）。再読み込みすると指に戻る
//       opts.fontScale          文字の大きさの倍率（例 2 で文字200%）
//       opts.init               ページのスクリプトより先に中で動かす関数
//   check(name, ok, detail)     1件の合否。落ちた物だけ画面に出す
//   checkPage(p, name, opts)    上の4つをまとめて確かめる。opts.noTap で押す所の大きさを見ない
//   shot(p, file)               絵を撮る（file は絶対パス）
// ■ measure(page)      { over: 横にはみ出した px, wide: [はみ出した部品], small: [44px に足りない押す所], close: [隣と 8px 空いていない組] }
// ■ SIZES              幅だけの表 [375, 320, 1280]（高さは既定の 812）
// ■ SHORT              背の低い画面の表 [{width: 375, height: 667}, {width: 320, height: 568}]。open にそのまま渡せる
//       for (const size of SHORT) { const p = await open('#demo=home-rich&still=1', size); … }
// ■ TINY               とても低い画面 {width: 320, height: 454}（小さいスマホの拡大表示や、ブラウザの帯が出ている時の中身の高さ）。open にそのまま渡せる
// ■ inView(page, 部品の配列)   スクロールしていない今の画面に、全部が丸ごと入っているか。入っていない物だけを文で返す（[] なら合格）
//       部品は CSS の書き方。当たる物が無い・見えない時も「無い」として返す
//       check('答える物が画面の中', (await inView(p.page, ['.adv-answer', '.adv-keys'])).length === 0)
// ■ settled(page, opts)   1回きりの動きが終わるのを待つ。位置や見た目は、決まった時間を置いてからでなく、これを待ってから測る
//       くり返す動きは待たない。opts.in（CSS の書き方）を渡すと、その部品の中の動きだけを見る。
//       opts.quiet（ms・既定 120）は、動きの無い間がこれだけ続いたら終わりとする長さ。前の動きが終わってから次が始まる演出では長くする。
//       opts.limit（ms・既定 10000）たっても終わらなければ、残っている物の名前つきで落ちる
//       時間がたってから出る物は、先にその物を待つ（await p.page.locator('.adv-play-gain').waitFor()）
// ■ 国の地図の遊び方の切り替え。画面の作りを知っているのは、ここだけ（試験の本体に、切り替えのボタンの class を書かない）
// ■ openPicker(page)   「あそびかた」のボタンを押して、えらぶ窓を開く
// ■ tierState(page)    今の切り替えの様子（窓を開いて読み、閉じて戻る）{ now: 今の遊び方, side: 'おもて' か 'うら', line: 地図の1行（無ければ ''）, mark: 「あそびかた」のボタンの「あたらしい」の印, list: 窓の行, other: 反対の側のボタン }
//       list の1つは { mode, name, locked: 鍵つきか, icon: 印か鍵の絵があるか, fresh: 「あたらしい」の印, current: 「いま」か, lock: 鍵の文, stars: ★の数 }。other は { name, locked, icon: 鍵の絵, fresh }
// ■ freshTiers(state)  tierState の答えの中で「あたらしい」の印が付いている物の名前の配列（「あそびかた」のボタンは 'mark'・反対の側は 'other'）
// ■ switchTier(page, mode) → 文   その遊び方を選ぶ（側がちがえば、先に「おもて」「うら」を押す）。鍵つきの物は、押しても移らず、出た文を返す（開いていれば ''）
// ■ TIER_PARTS         切り替えの部品の CSS の書き方の配列（inView に渡す）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const CORE = createRequire(import.meta.url)('../adventure-core.js');

// 置き場がちがう時は、環境変数 ADV_PLAYWRIGHT_HOME（node_modules の場所）・ADV_TEMP_PROFILE（chrome-temp.mjs の場所）で渡す
const PLAYWRIGHT_HOME = process.env.ADV_PLAYWRIGHT_HOME || path.join(os.homedir(), 'Claude/Repos/care-tools/check/node_modules');
const TEMP_PROFILE = process.env.ADV_TEMP_PROFILE || path.join(os.homedir(), '.claude/scripts/lib/chrome-temp.mjs');

export const SIZES = [375, 320, 1280];
export const SHORT = [{ width: 375, height: 667 }, { width: 320, height: 568 }];
export const TINY = { width: 320, height: 454 };

export function borrowPlaywright() {
  return createRequire(path.join(PLAYWRIGHT_HOME, 'index.js'))('playwright');
}

export async function measure(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
    const shown = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert]');
    const over = Math.max(0, document.documentElement.scrollWidth - vw);
    const wide = !over ? [] : [...document.body.querySelectorAll('*')].filter(el => shown(el) && el.getBoundingClientRect().right > vw + 1).slice(0, 5).map(name);
    const modal = document.querySelector('dialog[open]');
    const taps = [...(modal || document).querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"]')].filter(shown);
    const boxes = taps.map(el => ({ el, r: el.getBoundingClientRect() })).filter(b => b.r.width > 1 && b.r.height > 1);
    const small = boxes.filter(b => b.r.width < 43.5 || b.r.height < 43.5).map(b => `${name(b.el)} ${Math.round(b.r.width)}×${Math.round(b.r.height)}`);
    const close = [];
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
      if (a.el.contains(b.el) || b.el.contains(a.el)) return;
      const dx = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right);
      const dy = Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom);
      if (Math.max(dx, dy) < 7.5) close.push(`${name(a.el)} と ${name(b.el)} ${Math.round(Math.max(dx, dy))}px`);
    }));
    return { over, wide, small, close };
  });
}

export async function inView(page, selectors) {
  return page.evaluate(list => {
    const out = [];
    if (scrollY > 0) out.push(`もう ${Math.round(scrollY)}px スクロールしている`);
    for (const css of list) {
      const found = [...document.querySelectorAll(css)].filter(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      if (!found.length) out.push(`${css} が無い`);
      for (const el of found) {
        const r = el.getBoundingClientRect();
        if (r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) out.push(`${css} 上${Math.round(r.top)} 下${Math.round(r.bottom)} 左${Math.round(r.left)} 右${Math.round(r.right)}（画面 ${innerWidth}×${innerHeight}）`);
      }
    }
    return out;
  }, selectors);
}

// 時計は描画のコマの時刻だけを使う（setTimeout と performance.now は、試験が差し替えている画面がある）
export async function settled(page, opts) {
  const o = { in: null, quiet: 120, limit: 10000, ...opts };
  const left = await page.evaluate(async ({ css, quiet, limit }) => {
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const moving = () => document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity && (!css || (a.effect.target && a.effect.target.closest(css))));
    const from = await frame();
    for (let still = from; ;) {
      const now = await frame(), list = moving();
      if (list.length) still = now;
      if (now - still >= quiet) return [];
      if (now - from >= limit) return list.length ? list.map(a => a.effect.target ? a.effect.target.className || a.effect.target.tagName : '?') : ['動きが とぎれずに続いた'];
    }
  }, { css: o.in, quiet: o.quiet, limit: o.limit });
  if (left.length) throw new Error(`動きが終わらない: ${left.slice(0, 5).join('・')}`);
}

/* ---------- 国の地図の遊び方の切り替え ---------- */
export const TIER_PARTS = ['.adv-way', '.adv-side'];
const isBack = mode => CORE.MODE_TABLE[mode].base !== null;
export async function openPicker(page) {
  await page.locator('.adv-way').click();
  await page.locator('dialog.adv-dialog--way').waitFor();
}
export async function tierState(page) {
  const top = await page.evaluate(() => {
    const lock = document.querySelector('.adv-tiers-lock'), pick = document.querySelector('.adv-way'), far = document.querySelector('.adv-side[aria-pressed="false"]'), isNew = el => Boolean(el.querySelector('.adv-tier-new'));
    return {
      now: pick.dataset.tier || 'stage', line: lock ? lock.textContent : '', side: document.querySelector('.adv-side[aria-pressed="true"]').firstChild.textContent, mark: isNew(pick),
      other: { name: [...far.childNodes].filter(x => x.nodeType === 3).map(x => x.nodeValue).join(''), locked: far.getAttribute('aria-disabled') === 'true', icon: Boolean(far.querySelector('.adv-tier-mark svg')), fresh: isNew(far) }
    };
  });
  await openPicker(page);
  const list = await page.locator('.adv-way-row').evaluateAll(rows => rows.map(b => {
    const words = css => { const el = b.querySelector(css); return el ? el.textContent : ''; };
    return { mode: b.dataset.tier || 'stage', name: words('.adv-way-name'), locked: b.getAttribute('aria-disabled') === 'true', icon: Boolean(b.querySelector('.adv-tier-mark svg')), fresh: Boolean(b.querySelector('.adv-tier-new')), current: b.getAttribute('aria-current') === 'true', lock: words('.adv-way-lock'), stars: words('.adv-way-stars') };
  }));
  await page.keyboard.press('Escape');
  return { ...top, list };
}
export const freshTiers = ({ mark, list, other }) => [...(mark ? ['mark'] : []), ...list.filter(x => x.fresh).map(x => x.mode), ...(other && other.fresh ? ['other'] : [])];
export async function switchTier(page, mode) {
  const back = isBack(mode), now = () => page.evaluate(() => document.querySelector('.adv-way').dataset.tier || 'stage');
  // 鍵つきの物は、押せない物として待たれてしまうので force で押す
  const press = async button => { const locked = await button.getAttribute('aria-disabled') === 'true'; await button.click({ force: locked }); return locked; };
  if (isBack(await now()) !== back && await press(page.locator('.adv-side', { hasText: back ? 'うら' : 'おもて' }))) return (await page.locator('.adv-toast').last().textContent()).trim();
  if (await now() === mode) return '';
  await openPicker(page);
  if (!await press(page.locator(mode === 'stage' ? '.adv-way-row:not([data-tier])' : `.adv-way-row[data-tier="${mode}"]`))) return '';
  const said = (await page.locator('dialog .adv-way-said').textContent()).trim();
  await page.keyboard.press('Escape');
  return said;
}

export async function shot(p, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await p.page.screenshot({ path: file });
}

export async function runChecks(fn) {
  const { makeTempProfile } = await import(pathToFileURL(TEMP_PROFILE).href);
  const { chromium } = borrowPlaywright();
  const profile = makeTempProfile('adv-check-');
  const server = await startServer();
  let context = null, passed = 0;
  const failed = [];

  const check = (name, ok, detail) => {
    if (ok) { passed += 1; return; }
    failed.push(name);
    process.stdout.write(`✖ ${name}${detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}\n`);
  };

  // 使い捨てのプロファイルは1つだけなので、まどごとに大きさ・記録・色の設定を入れ直して使う
  async function open(hash, opts) {
    const o = { width: 375, height: 812, dark: false, reduced: false, storage: {}, block: [], swap: {}, ...opts };
    const page = await context.newPage();
    const log = { errors: [], outside: [], blocked: 0 };
    const isBlocked = url => o.block.some(f => url.includes('/' + f));
    page.on('console', m => { if (m.type() === 'error' && !isBlocked(m.location().url || '')) log.errors.push('console: ' + m.text()); });
    page.on('pageerror', e => log.errors.push('page: ' + (e.stack || e.message)));
    page.on('requestfailed', r => { if (!isBlocked(r.url())) log.errors.push('読み込めない: ' + r.url()); });
    page.on('request', r => { if (!r.url().startsWith(server.url) && !/^(data|blob|about):/.test(r.url())) log.outside.push(r.url()); });
    let release = () => {};
    const released = new Promise(done => { release = done; });
    const isHeld = url => (o.hold || []).some(f => url.includes('/' + f));
    await page.route('**/*', async route => {
      if (isHeld(route.request().url())) await released;
      const name = new URL(route.request().url()).pathname.slice(1);
      if (Object.hasOwn(o.swap, name)) return route.fulfill({ body: o.swap[name], contentType: { html: 'text/html', css: 'text/css', js: 'text/javascript' }[name.split('.').pop()] + '; charset=utf-8' });
      if (!isBlocked(route.request().url())) return route.continue();
      log.blocked += 1;
      return route.abort();
    });
    await page.setViewportSize({ width: o.width, height: o.height });
    await page.emulateMedia({ colorScheme: o.dark ? 'dark' : 'light', reducedMotion: o.reduced ? 'reduce' : 'no-preference' });
    // 記録を触るのは、何も動かないページ（無い住所）の上で。冒険の画面の中で消すと、画面がそれに反応してしまう
    await page.goto(server.url + '/tests/serve.mjs');
    await page.evaluate(items => {
      localStorage.clear();
      for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
    }, o.storage);
    if (o.init) await page.addInitScript(o.init);
    const ready = o.hold ? 'domcontentloaded' : 'load';
    await page.goto(server.url + '/adventure.html' + (hash || ''), { waitUntil: ready });
    await page.waitForLoadState(ready);
    if (o.mouse) await (await page.context().newCDPSession(page)).send('Emulation.setTouchEmulationEnabled', { enabled: false });
    if (o.fontScale) await page.evaluate(k => { document.documentElement.style.fontSize = k * 100 + '%'; }, o.fontScale);
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
    return { page, log, release, close: () => page.close() };
  }

  async function checkPage(p, name, opts) {
    const m = await measure(p.page);
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    check(name + ': 外への通信0', p.log.outside.length === 0, p.log.outside);
    check(name + ': 横のはみ出し0', m.over === 0, m);
    if (!(opts && opts.noTap)) {
      check(name + ': 押す所44px以上', m.small.length === 0, m.small);
      check(name + ': 押す所の間8px以上', m.close.length === 0, m.close);
    }
  }

  try {
    context = await chromium.launchPersistentContext(profile.dir, {
      headless: true, channel: 'chrome', args: profile.args.filter(a => !a.startsWith('--user-data-dir')),
      hasTouch: true
    });
    await fn({ url: server.url, open, check, checkPage, shot, measure, inView, settled });
  } catch (e) {
    check('最後まで動いた', false, e.stack || String(e));
  } finally {
    if (context) await context.close();
    await server.stop();
    profile.cleanup();
  }
  process.stdout.write(`確かめ ${passed + failed.length} 件・合格 ${passed}・不合格 ${failed.length}\n`);
  if (failed.length) process.exitCode = 1;
}
