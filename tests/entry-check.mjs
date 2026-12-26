// 今あるアプリ（入口・素因数分解・分配法則ラボ）から冒険モードへ入るリンクの機械の確かめ。
//   node tests/entry-check.mjs
// 直す前との比べは、main から分かれた所の版で行う（取れない時は HEAD。ファイルは作らず、一時の名前の住所で配る）。
// 127.0.0.1 の外への通信は止める（素因数分解のアプリはクラウドへ読みに行く作りのため）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { runChecks, measure, SIZES } from './lib.mjs';

const ROOT = new URL('../', import.meta.url);
const git = (...args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
// コミットした後も、PR の間は直す前と比べられるようにする
function findBase() {
  try {
    return git('merge-base', 'HEAD', 'origin/main').toString().trim();
  } catch (e) {
    process.stdout.write('main から分かれた所が取れないので、HEAD と比べます\n');
    return 'HEAD';
  }
}
const BASE = findBase();
const head = file => git('show', `${BASE}:${file}`);
const now = file => fs.readFileSync(new URL(file, ROOT));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 足した行・消した行の全部
const EDITS = {
  'index.html': {
    added: [
      'a.adv{background:linear-gradient(135deg,#1b2d66,#2c6fbd);box-shadow:0 2px 10px rgba(27,45,102,.3)}',
      '</head><body><a class="adv" href="./adventure.html">🗺️ 冒険モード を開く</a>',
      '<a href="./prime-factorization.html">🔢 素因数分解 ・ ✖️ 二桁の掛け算 を開く</a>'
    ],
    removed: ['</head><body><a href="./prime-factorization.html">🔢 素因数分解 ・ ✖️ 二桁の掛け算 を開く</a>']
  },
  'prime-factorization.html': {
    added: [
      'a.mode-tab { text-decoration:none; text-align:center; display:flex; align-items:center; justify-content:center; }',
      '@media print { a.mode-tab { display:none; } }',
      '  <a class="mode-tab" href="./adventure.html">🗺️ 冒険モード</a>'
    ],
    removed: []
  },
  'distributive-law.html': {
    added: [
      '.advlink{margin:-4px 0 8px;text-align:right}',
      '  h+=`<p class="advlink"><a class="back" href="./adventure.html">🗺️ 冒険モードで あそぶ</a></p>`;'
    ],
    removed: []
  }
};

const linksOf = page => page.evaluate(() => [...document.querySelectorAll('a')].map(a => [a.getAttribute('href'), a.textContent]));
const keysOf = page => page.evaluate(() => Object.keys(localStorage).sort());
const tabsOf = page => page.evaluate(() => ({
  mode: document.body.dataset.mode,
  active: [...document.querySelectorAll('.mode-tab')].map(t => t.classList.contains('active')),
  heights: [...document.querySelectorAll('.mode-tab')].map(t => t.getBoundingClientRect().height),
  // 字のかたまり（2行の時は2行まとめて）の縦の中央
  middles: [...document.querySelectorAll('.mode-tab')].map(t => {
    const range = document.createRange();
    range.selectNodeContents(t);
    const r = range.getBoundingClientRect();
    return (r.top + r.bottom) / 2;
  })
}));

await runChecks(async ({ url, open, check }) => {
  const seed = await open('');
  const context = seed.page.context();
  await seed.close();

  // まっさらな記録で1つの画面を開く。old は直す前の版を一時の名前で配る
  async function visit(file, { width = 375, old = false } = {}) {
    const page = await context.newPage();
    const errors = [];
    const address = `${url}/${old ? 'head-' : ''}${file}`;
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.route(u => !u.href.startsWith(url + '/'), route => route.abort());
    if (old) await page.route(address, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: head(file) }));
    await page.setViewportSize({ width, height: 812 });
    await page.goto(url + '/tests/serve.mjs');
    await page.evaluate(() => localStorage.clear());
    errors.length = 0;
    await page.goto(address);
    await page.waitForTimeout(800);   // 起動の読み込み（クラウドの読み取りを含む）が落ち着くまで
    return { page, errors, keys: await keysOf(page), close: () => page.close() };
  }

  // リンクを押すと冒険モードが開き、はじめての画面の見出しが出る
  async function opensAdventure(v, link, name) {
    v.errors.length = 0;
    await link.click();
    await v.page.waitForURL(url + '/adventure.html*', { timeout: 5000 });
    await v.page.waitForFunction(() => document.documentElement.dataset.view === 'onboard', null, { timeout: 5000 });
    const h1 = v.page.locator('h1').first();
    check(name + ': 押すと冒険モードの見出しが出る', await h1.isVisible() && (await h1.textContent()) === 'ふしぎな たまごを 見つけた', await h1.textContent());
    check(name + ': 冒険モードでエラー0', v.errors.length === 0, v.errors);
  }

  async function sameAsBefore(file) {
    const before = await visit(file, { old: true }), after = await visit(file);
    check(file + ': コンソールのエラーが増えていない', after.errors.length <= before.errors.length, { 前: before.errors, 後: after.errors });
    check(file + ': localStorage の鍵が直す前と同じ', same(after.keys, before.keys), { 前: before.keys, 後: after.keys });
    const links = { before: await linksOf(before.page), after: await linksOf(after.page) };
    await before.close();
    await after.close();
    return links;
  }

  /* 入口 */
  {
    const links = await sameAsBefore('index.html');
    const others = list => list.filter(([href]) => href !== './adventure.html');
    check('index: 冒険モードが先頭に1つ', same(links.after[0], ['./adventure.html', '🗺️ 冒険モード を開く']) && links.after.length === 5, links.after);
    check('index: 今ある4つのリンクが同じ', others(links.after).length === 4 && same(others(links.after), others(links.before)), links);
    for (const width of SIZES) {
      const v = await visit('index.html', { width });
      const m = await measure(v.page);
      check(`index ${width}: 横のはみ出し0`, m.over === 0, m);
      check(`index ${width}: エラー0`, v.errors.length === 0, v.errors);
      await v.close();
    }
    const v = await visit('index.html');
    await opensAdventure(v, v.page.locator('a').first(), 'index');
    await v.close();
  }

  /* 素因数分解・二桁の掛け算 */
  {
    await sameAsBefore('prime-factorization.html');
    for (const width of SIZES) {
      const v = await visit('prime-factorization.html', { width });
      const tab = v.page.locator('.mode-tab');
      const see = async (name, mode, active) => {
        const t = await tabsOf(v.page), m = await measure(v.page);
        check(`${name}: モードと選んだ印`, t.mode === mode && same(t.active, active), t);
        check(`${name}: 横のはみ出し0`, m.over === 0, m);
        check(`${name}: 3つの高さが同じで44px以上`, t.heights.length === 3 && t.heights.every(h => Math.abs(h - t.heights[0]) < 0.5 && h >= 44), t.heights);
        check(`${name}: 3つの字の縦の中央がそろう`, t.middles.length === 3 && t.middles.every(y => Math.abs(y - t.middles[0]) <= 1), t.middles);
      };
      await see(`素因数分解 ${width} はじめ`, 'pf', [true, false, false]);
      await tab.nth(1).click();
      await see(`素因数分解 ${width} 掛け算`, 'mul', [false, true, false]);
      await tab.nth(0).click();
      await see(`素因数分解 ${width} もどす`, 'pf', [true, false, false]);
      await v.page.emulateMedia({ media: 'print' });
      check(`素因数分解 ${width}: 紙にリンクが出ない`, !(await tab.nth(2).isVisible()) && await tab.nth(1).isVisible());
      await v.close();
    }
    const v = await visit('prime-factorization.html');
    await opensAdventure(v, v.page.locator('.mode-tab').nth(2), '素因数分解');
    await v.close();
  }

  /* 分配法則ラボ */
  {
    await sameAsBefore('distributive-law.html');
    for (const width of SIZES) {
      const v = await visit('distributive-law.html', { width });
      const link = v.page.locator('a[href="./adventure.html"]'), back = v.page.locator('.topbar a.back');
      const m = await measure(v.page);
      check(`分配法則 ${width}: ホームにリンクが1つ`, await link.count() === 1 && await link.isVisible());
      check(`分配法則 ${width}: 横のはみ出し0`, m.over === 0, m);
      const upper = await back.boundingBox(), lower = await link.boundingBox();
      check(`分配法則 ${width}: 上のリンクとのすき間8px以上`, lower.y - (upper.y + upper.height) >= 8, { upper, lower });
      check(`分配法則 ${width}: 入口へもどるリンクが同じ`, await back.count() === 1 && await back.getAttribute('href') === './index.html' && await back.textContent() === '← 学習ツールの入口');
      for (const [button, title] of [['#bCards', '技カード図鑑'], ['#bHist', '成績の記録'], ['#bMake', '問題を作る']]) {
        await v.page.locator(button).click();
        check(`分配法則 ${width} ${title}: リンクが出ない`, (await v.page.locator('h1').textContent()).includes(title) && await link.count() === 0);
        await v.page.locator('#bBack').click();
      }
      check(`分配法則 ${width}: ホームへもどるとまた1つ`, await link.count() === 1);
      await v.close();
    }
    const v = await visit('distributive-law.html');
    await v.page.locator('.topbar a.back').click();
    await v.page.waitForURL(url + '/index.html', { timeout: 5000 });
    check('分配法則: 入口へもどれる', await v.page.title() === '学習ツール');
    await v.close();
    const w = await visit('distributive-law.html');
    await opensAdventure(w, w.page.locator('a[href="./adventure.html"]'), '分配法則');
    await w.close();
  }

  /* ファイルの中身 */
  check('ことわざじてんが直す前と1バイトも違わない', now('kotowaza-jiten.html').equals(head('kotowaza-jiten.html')));
  for (const [file, { added, removed }] of Object.entries(EDITS)) {
    const lines = now(file).toString().split('\n');
    check(file + ': 足した行が1回ずつある', added.every(line => lines.filter(l => l === line).length === 1));
    // main に取り込まれた後は、比べる元にもリンクが入り、差分は無くなる。行の数は、まだ入っていない時だけ比べられる
    if (head(file).includes('./adventure.html')) continue;
    const numstat = git('diff', '--numstat', BASE, '--', file).toString().trim().split('\t').slice(0, 2).map(Number);
    check(file + ': 差分の行の数', same(numstat, [added.length, removed.length]), numstat);
    const diff = git('diff', '--no-color', '--no-ext-diff', '-U0', BASE, '--', file).toString().split('\n').filter(l => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));
    const pick = sign => diff.filter(l => l[0] === sign).map(l => l.slice(1));
    check(file + ': 差分が決めた行だけ', same(pick('+'), added) && same(pick('-'), removed), diff);
  }
});
