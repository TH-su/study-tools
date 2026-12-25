// 図鑑・むげんの塔の入口・せってい・おうちの方へ の機械の確かめ。
//   node tests/extra-check.mjs
// 戦いと素数スピードの画面は読みこまず、仮の画面を差し込む（作りかけや不具合に引きずられないように）。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { runChecks, SIZES } from './lib.mjs';

const require = createRequire(import.meta.url);
const STATE = require('../adventure-state.js'), CORE = require('../adventure-core.js');
const KOTOWAZA = new Function(fs.readFileSync(new URL('../kotowaza-data.js', import.meta.url), 'utf8') + ';return KOTOWAZA')();

const SCENES = ['zukan', 'tower', 'settings', 'parent'];
const TABS = ['prime', 'card', 'secret', 'rival', 'walk'];
const OTHER_APPS = { pf_history: '[1,2]', mul_best: '9', dl_x: '{"a":1}', kj_seen: 'はい' };
const block = ['adventure-play.js', 'adventure-speed-ui.js'];
const STUB = () => document.addEventListener('DOMContentLoaded', () => {
  const A = window.ADV_APP;
  window.played = [];
  A.view('play', { enter(root, params) { window.played.push(params); root.append(A.h('h1', {}, 'たたかい')); } });
}, { capture: true, once: true });

const now = Date.now(), today = STATE.dayKey(now), ago = n => STATE.addDays(today, -n);
function record(over) {
  const s = STATE.newState(now - 9e8, 'test');
  const primes = Object.fromEntries([2, 3, 5, 7].map(p => [p, { first: ago(3), count: 4, kira: p === 5 }]));
  const cards = Object.fromEntries(KOTOWAZA.slice(0, 5).map((c, i) => [c.t, { seen: 2, first: i, lastDay: i ? ago(1) : '' }]));
  return { ...s, name: 'ハル', onboarded: true, xp: CORE.totalForLevel(12) + 5, primes, cards, marks: { horn: 6, tail: 3, spot: 0 }, speed: { rivals: { 0: { wins: 1, losses: 2, stars: 2 } }, soloBest: {} }, ...over };
}
const saved = s => ({ ...OTHER_APPS, adv_state_v1: JSON.stringify(s) });

const viewOf = p => p.page.evaluate(() => document.documentElement.dataset.view || '');
const waitView = (p, name) => p.page.waitForFunction(n => document.documentElement.dataset.view === n, name, { timeout: 5000 });
const go = (p, name) => p.page.evaluate(n => window.ADV_APP.go(n), name);
const stateOf = p => p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
const reload = async p => { await p.page.reload(); await p.page.waitForLoadState('load'); };
const button = (p, name) => p.page.getByRole('button', { name, exact: true });
const inDialog = (p, name) => p.page.locator('dialog[open]').getByRole('button', { name, exact: true });
// 1回きりの登場の動きが終わった所で測る（くり返す動きは待たない）
const settled = async p => {
  await p.page.waitForTimeout(80);
  await p.page.evaluate(() => Promise.race([
    Promise.allSettled(document.getAnimations().filter(a => a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished)),
    new Promise(r => setTimeout(r, 3000))]));
};
const bytes = text => Buffer.from(text);

await runChecks(async ({ open, check, checkPage }) => {
  const start = (state, more) => open('', { storage: saved(state), init: STUB, block, ...more });
  const othersSame = async (p, name) => {
    const kept = await p.page.evaluate(keys => keys.map(k => localStorage.getItem(k)), Object.keys(OTHER_APPS));
    check(name + ': ほかのアプリの鍵が同じ', JSON.stringify(kept) === JSON.stringify(Object.values(OTHER_APPS)), kept);
  };

  /* 見本の4場面 × 幅 × ひる・よる。図鑑は5つの種類とも */
  const cases = SCENES.flatMap(s => (s === 'zukan' ? TABS.map(t => [s, t]) : [[s, null]]));
  const look = async (scene, tab, name, opts, hash) => {
    const p = await open(`#demo=${scene}${hash}`, { storage: OTHER_APPS, block, ...opts });
    if (tab) await p.page.locator('#adv-tab-' + tab).click();
    if (scene === 'parent') {
      await p.page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      for (const label of ['文字で写す', '文字から読み込む']) await button(p, label).click();
    }
    await settled(p);
    await checkPage(p, name);
    const small = await p.page.evaluate(() => [...document.querySelectorAll('.adv-view *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && !e.closest('svg, .adv-hide') && parseFloat(getComputedStyle(e).fontSize) < 15).map(e => e.className));
    check(name + ': 字15px以上', small.length === 0, small);
    const labels = await p.page.evaluate(() => [...document.querySelectorAll('.adv-pick-one')].filter(e => e.getBoundingClientRect().height < 44).length);
    check(name + ': 選ぶ所44px以上', labels === 0, labels);
    const keys = await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    check(name + ': 保存に何も書かない', keys === JSON.stringify(Object.entries(OTHER_APPS).sort()), keys);
    await p.close();
  };
  for (const [scene, tab] of cases) {
    const name = scene + (tab ? '/' + tab : '');
    for (const width of SIZES) for (const theme of ['day', 'night']) await look(scene, tab, `${name} ${width} ${theme}`, { width, dark: theme === 'night' }, `&still=1${theme === 'night' ? '&theme=night' : ''}`);
    await look(scene, tab, `${name} 文字200%`, { width: 320, fontScale: 2 }, '&still=1');
    await look(scene, tab, `${name} 動く`, {}, '');
  }

  /* 図鑑: NEW が付いて消える・種類・札の表・再読み込み */
  {
    const p = await start(record());
    await go(p, 'zukan');
    check('素数: 数', /168こ中 4こ/.test(await p.page.locator('.adv-tally').textContent()));
    check('素数: NEW が4つ', await p.page.locator('.adv-gem .adv-new').count() === 4);
    check('素数: まだの分は164こ', await p.page.locator('.adv-gem-none').count() === 164);
    const hidden = await p.page.locator('#adv-zukan-panel').evaluate(e => e.innerHTML.includes('素数 11') || e.innerHTML.includes('>11<'));
    check('素数: まだの数を画面の中に書いていない', !hidden);
    await p.page.getByRole('button', { name: /^素数 5/ }).click();
    const sheet = await p.page.locator('dialog[open]').textContent();
    check('素数の窓: 日・数・キラ', /出会った日/.test(sheet) && /4こ/.test(sheet) && /キラ/.test(sheet), sheet);
    await p.page.keyboard.press('Escape');
    await p.page.locator('dialog').waitFor({ state: 'detached' });
    const after = { view: await viewOf(p), focus: await p.page.evaluate(() => document.activeElement.textContent) };
    check('Escape は窓だけを閉じ、押した所へ戻る', after.view === 'zukan' && /^素数 5/.test(after.focus), after);

    await p.page.locator('#adv-tab-prime').focus();
    await p.page.keyboard.press('ArrowRight');
    check('矢印で次の種類へ', await p.page.evaluate(() => document.activeElement.id) === 'adv-tab-card' && await p.page.locator('#adv-tab-card').getAttribute('aria-selected') === 'true');
    check('札: 数と NEW', /309まい中 5まい/.test(await p.page.locator('.adv-tally').textContent()) && await p.page.locator('.adv-fuda .adv-new').count() === 5);
    const card = KOTOWAZA[3];
    await p.page.getByRole('button', { name: new RegExp('^' + card.t) }).click();
    const front = await p.page.locator('dialog[open]').textContent();
    check('札の表: 見出し・読み・意味・例文・位', [card.t, card.y, card.m, card.e, 'きんの札'].every(t => front.replace(/ /g, '').includes(t.replace(/ /g, ''))), front);
    await inDialog(p, 'とじる').click();
    await p.page.getByLabel('しゅるい', { exact: true }).selectOption('慣用句');
    const kinds = KOTOWAZA.filter(c => c.k === '慣用句').length;
    check('しゅるいで絞れる', new RegExp(`${kinds}まい中`).test(await p.page.locator('.adv-find-result').textContent()));
    await p.page.getByLabel('テーマ', { exact: true }).selectOption('自然・季節');
    const both = KOTOWAZA.filter(c => c.k === '慣用句' && c.tags.includes('自然・季節')).length;
    await settled(p);
    check('2つで絞れる', await p.page.locator('.adv-fudas li').count() === both, both);
    check('0まいでも文が出る', /まい|ないよ/.test(await p.page.locator('.adv-find-result').textContent()));
    await p.page.locator('#adv-tab-secret').click();
    check('ひみつ: つのだけ開き、しっぽは あと2たい', await p.page.locator('.adv-notebook li[data-open]').count() === 1 && /あと 2たい/.test(await p.page.locator('.adv-notebook').textContent()));
    await p.page.locator('#adv-tab-rival').click();
    check('ライバル: 1人の絵と勝ち負け', await p.page.locator('.adv-foe[data-won]').count() === 1 && /1勝 2敗/.test(await p.page.locator('.adv-foes').textContent()));
    await p.page.locator('#adv-tab-walk').click();
    check('あゆみ: 称号3つ・すがた3つ・次の Lv', await p.page.locator('.adv-titles [data-met]').count() === 3 && await p.page.locator('.adv-forms [data-met]').count() === 3 && /Lv15で もらえるよ/.test(await p.page.locator('.adv-titles').textContent()));
    await reload(p);
    check('再読み込みで同じ種類に戻る', await viewOf(p) === 'zukan' && await p.page.locator('#adv-tab-walk').getAttribute('aria-selected') === 'true');
    check('見た後は NEW の数が消える', await p.page.locator('.adv-tab-new').count() === 0);
    await p.page.locator('#adv-tab-prime').click();
    check('見た後は NEW が消える', await p.page.locator('.adv-new').count() === 0);
    await go(p, 'home');
    await p.page.evaluate(() => window.ADV_APP.commit({ type: 'answer', eid: 'n:1', mode: 'stage', land: 'pf', d: 3, solvedBy: 'first', xp: 5, combo: 1, primes: [2, 11] }));
    await go(p, 'zukan');
    check('増えた1つだけ NEW', await p.page.locator('.adv-new').count() === 1 && await p.page.getByRole('button', { name: '素数 11、NEW' }).count() === 1);
    const desk = await p.page.evaluate(() => localStorage.getItem('advcfg_zukan'));
    check('覚えるのは種類と番号だけ', !/ハル|悪事/.test(desk) && Object.values(JSON.parse(desk).seen).flat().every(Number.isInteger), desk);
    await othersSame(p, '図鑑');
    check('図鑑: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await start(record(), { storage: { ...saved(record()), advcfg_zukan: '{"tab":"__proto__","seen":{"prime":"x","card":[null,"a"]}}' } });
    await go(p, 'zukan');
    check('覚えた印がこわれていても開く', await p.page.locator('#adv-tab-prime').getAttribute('aria-selected') === 'true' && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 札309枚・素数168個を全部持っている記録 */
  {
    const all = record({
      primes: Object.fromEntries(CORE.PRIMES.map(p => [p, { first: ago(1), count: 3, kira: p % 7 === 1 }])),
      cards: Object.fromEntries(KOTOWAZA.map(c => [c.t, { seen: 5, first: 3, lastDay: ago(1) }]))
    });
    const p = await start(all);
    const ms = await p.page.evaluate(async () => {
      const t = performance.now(), painted = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
      window.ADV_APP.go('zukan');
      await painted();
      const prime = performance.now() - t, t2 = performance.now();
      document.getElementById('adv-tab-card').click();
      await painted();
      return { prime, card: performance.now() - t2, laid: document.querySelectorAll('.adv-fuda').length };
    });
    process.stdout.write(`全部持っている記録: 素数 ${Math.round(ms.prime)}ms・札 ${Math.round(ms.card)}ms（はじめに並べた札 ${ms.laid}枚）\n`);
    check('全部あっても1秒以内に使える', ms.prime < 1000 && ms.card < 1000, ms);
    check('はじめから309枚を作らない', ms.laid < 309, ms);
    for (let i = 0; i < 60 && await p.page.locator('.adv-fuda-more').isVisible(); i++) { await p.page.mouse.wheel(0, 4000); await p.page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await settled(p); }
    const shown = await p.page.evaluate(() => new Set([...document.querySelectorAll('.adv-fuda-text')].map(e => e.textContent)).size);
    check('スクロールで309枚ぜんぶ見られる', shown === 309, shown);
    check('全部持っている記録: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  {
    const p = await start(record(), { block: [...block, 'kotowaza-data.js'] });
    await go(p, 'zukan');
    await p.page.locator('#adv-tab-card').click();
    check('データが無い: 「いまは 見られません」', /いまは 見られません/.test(await p.page.locator('#adv-zukan-panel').textContent()) && p.log.errors.length === 0, p.log.errors);
    await go(p, 'tower');
    check('データが無い: 塔の ちからは3つ', await p.page.locator('.adv-power li').count() === 3 && p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 塔 */
  {
    const p = await start(record({ tower: { floor: 7, best: 6 } }));
    await go(p, 'tower');
    await button(p, 'のぼる').click();
    check('のぼる → 今の階で始まる', JSON.stringify(await p.page.evaluate(() => window.played)) === '[{"mode":"tower","floor":7}]', await p.page.evaluate(() => window.played));
    await go(p, 'home');
    await p.page.evaluate(() => {
      window.ADV_APP.commit({ type: 'settings', patch: { dailyLimit: 3 } });
      for (let i = 0; i < 3; i++) window.ADV_APP.commit({ type: 'runEnd', eid: 'e' + i, mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, bonusXp: 0, comboMax: 0, ms: 1000 });
    });
    await go(p, 'tower');
    check('上限: 先に知らせる', /きょうの 回数は ここまで/.test(await p.page.locator('#adv-climb-note').textContent()));
    await button(p, 'のぼる').click();
    check('上限: 始めない', await viewOf(p) === 'tower' && await p.page.evaluate(() => window.played.length) === 1);
    await p.close();
    const low = await start(record({ xp: 0 }));
    await go(low, 'tower');
    check('Lv5 より前は鍵', await button(low, 'のぼる').count() === 0 && /Lv5で ひらくよ/.test(await low.page.locator('.adv-locked').textContent()));
    await checkPage(low, '鍵の塔');
    await low.close();
  }

  /* せってい: すぐ効く・残る・名前 */
  {
    const p = await start(record());
    const html = key => p.page.evaluate(k => document.documentElement.dataset[k], key);
    await go(p, 'settings');
    await p.page.getByRole('radio', { name: 'よる' }).check();
    check('空: すぐ よるになる', await html('theme') === 'night');
    await p.page.getByRole('radio', { name: 'ひかえめ' }).check();
    check('うごき: すぐ ひかえめになる', await html('motion') === 'reduced');
    await p.page.getByRole('radio', { name: '小' }).check();
    await p.page.getByRole('radio', { name: 'つよめ' }).check();
    const field = p.page.getByLabel('なまえ', { exact: true });
    await field.fill('<img src=x onerror=alert(1)>');
    await go(p, 'home');
    check('名前: 12文字で切り、文字のまま出る', await p.page.locator('h1').first().textContent() === '<img src=x o', await p.page.locator('h1').first().textContent());
    await go(p, 'settings');
    await field.fill('𠮷野家👨‍👩‍👧"\'&;とても長い名前');
    await reload(p);
    check('打ってすぐの再読み込みでも、画面は壊れない', await viewOf(p) === 'settings' && p.log.errors.length === 0, p.log.errors);
    await field.fill('アキ');
    await field.press('Tab');
    await reload(p);
    const s = (await stateOf(p)).settings;
    check('再読み込みしても残る', await html('theme') === 'night' && await html('motion') === 'reduced' && s.sound === 'low' && s.cpu === 'hard' && await field.inputValue() === 'アキ', s);
    check('選んだ印も残る', await p.page.getByRole('radio', { name: 'よる' }).isChecked() && await p.page.getByRole('radio', { name: 'つよめ' }).isChecked());
    const links = await p.page.evaluate(async () => Promise.all([...document.querySelectorAll('.adv-set a')].map(async a => [a.getAttribute('href'), (await fetch(a.href)).status])));
    check('もとのアプリへのリンク先がある', links.length === 3 && links.every(l => l[1] === 200), links);
    await button(p, 'おうちの方へ').click();
    await waitView(p, 'parent');
    await p.page.getByRole('radio', { name: '5回' }).check();
    await p.page.getByRole('radio', { name: '30分' }).check();
    await reload(p);
    const s2 = (await stateOf(p)).settings;
    check('上限と休けいが残る', await viewOf(p) === 'parent' && s2.dailyLimit === 5 && s2.breakMin === 30, s2);
    await othersSame(p, 'せってい');
    check('せってい: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* キーボードだけ */
  {
    const p = await start(record());
    await go(p, 'settings');
    for (let i = 0; i < 12 && await p.page.evaluate(() => document.activeElement.name) !== 'adv-pick-空'; i++) await p.page.keyboard.press('Tab');
    await p.page.keyboard.press('ArrowRight');
    await p.page.keyboard.press('ArrowRight');
    check('キーボードで 空を よるに', (await stateOf(p)).settings.sky === 'night' && await p.page.evaluate(() => document.documentElement.dataset.theme) === 'night');
    await p.page.keyboard.press('Escape');
    await go(p, 'zukan');
    for (let i = 0; i < 5 && await p.page.evaluate(() => document.activeElement.getAttribute('role')) !== 'tab'; i++) await p.page.keyboard.press('Tab');
    await p.page.keyboard.press('End');
    check('キーボードで さいごの種類へ', await p.page.evaluate(() => document.activeElement.id) === 'adv-tab-walk');
    await p.page.keyboard.press('ArrowRight');
    check('さいごの次は はじめへ', await p.page.evaluate(() => document.activeElement.id) === 'adv-tab-prime');
    await p.page.keyboard.press('Tab');
    await p.page.keyboard.press('Enter');
    check('Tab と Enter で 素数の窓が開く', await p.page.locator('dialog[open] h2').textContent() === '素数 2');
    await p.close();
  }

  /* 書き出し → やり直し → 読み込み → ひとつ前へ */
  {
    const p = await start(record({ settings: { ...record().settings, sky: 'night' } }));
    await go(p, 'parent');
    check('控えが無い時は「ひとつ前へ戻す」を出さない', await p.page.locator('.adv-past').count() === 0);
    const [file] = await Promise.all([p.page.waitForEvent('download'), button(p, 'ファイルに書き出す').click()]);
    const text = fs.readFileSync(await file.path(), 'utf8');
    check('書き出し: 名前と中身', file.suggestedFilename() === `bouken-kiroku-${today}.json` && JSON.parse(text).xp === record().xp, file.suggestedFilename());
    await button(p, '文字で写す').click();
    check('文字を写す欄に全部入る', await p.page.locator('#adv-out').inputValue() === text);
    const raw = () => p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    const before = await raw();
    await button(p, 'やり直しに進む').click();
    await inDialog(p, 'やめる').click();
    await button(p, 'やり直しに進む').click();
    await inDialog(p, 'つぎへ').click();
    await inDialog(p, 'さいしょから やり直す').click();
    check('打たないと進まない', await raw() === before && await p.page.locator('dialog .adv-msg').isVisible());
    await p.page.locator('#adv-reset-word').fill('やり直す');
    await inDialog(p, 'さいしょから やり直す').click();
    await waitView(p, 'onboard');
    const fresh = await stateOf(p);
    check('やり直し: 記録は最初から・設定は残る', fresh.xp === 0 && fresh.name === '' && Object.keys(fresh.primes).length === 0 && fresh.settings.sky === 'night', fresh);
    await othersSame(p, 'やり直し');

    await go(p, 'parent');
    check('「ひとつ前へ戻す」が中身つきで出る', /レベル12/.test(await p.page.locator('.adv-past').textContent()));
    await p.page.evaluate(() => window.ADV_APP.commit({ type: 'settings', patch: { sky: 'day' } }));
    await p.page.locator('#adv-in-file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: bytes(text) });
    await p.page.locator('dialog[open]').waitFor();
    check('読み込み: レベルと日付の要点を見せる', /レベル12/.test(await p.page.locator('dialog').textContent()) && /遊/.test(await p.page.locator('dialog').textContent()));
    await inDialog(p, 'やめる').click();
    check('やめると変わらない', (await stateOf(p)).xp === 0);
    await button(p, '文字から読み込む').click();
    await p.page.locator('#adv-in-text').fill(text);
    await button(p, 'この文字を読み込む').click();
    await inDialog(p, '入れかえる').click();
    await p.page.locator('.adv-toast').waitFor();
    const back = await stateOf(p), want = JSON.parse(text);
    check('読み込みで元に戻る', ['name', 'xp', 'primes', 'cards', 'marks', 'speed', 'settings'].every(k => JSON.stringify(back[k]) === JSON.stringify(want[k])));
    check('読み込んだ設定がすぐ効く', await p.page.evaluate(() => document.documentElement.dataset.theme) === 'night');
    await go(p, 'zukan');
    check('読み込んだだけでは NEW にしない', await p.page.locator('.adv-new, .adv-tab-new').count() === 0);
    await go(p, 'parent');
    await p.page.getByRole('button', { name: '入れかえる前の記録に戻す' }).click();
    await inDialog(p, '戻す').click();
    await waitView(p, 'onboard');
    check('ひとつ前へ戻せる', (await stateOf(p)).xp === 0);
    await othersSame(p, '読み込みと戻し');
    check('控え: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 読みこめない物・経験値の少ない物・ほかの版 */
  {
    const p = await start(record());
    await go(p, 'parent');
    const before = await p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    const give = (body, name) => p.page.locator('#adv-in-file').setInputFiles({ name: name || 'k.json', mimeType: 'application/json', buffer: bytes(body) });
    const bad = { 'こわれた物': '{こわれた', 'よその JSON': '{"items":[1,2,3]}', '配列': '[]', '新しすぎる版': JSON.stringify({ ...record(), v: 2 }), '2MB超': ' '.repeat(2 * 1024 * 1024 + 1), '2MB超（日本語）': 'あ'.repeat(800000) };
    const texts = new Set();
    for (const [name, body] of Object.entries(bad)) {
      await p.page.evaluate(() => { const m = document.querySelector('.adv-parent .adv-msg'); m.textContent = ''; m.hidden = true; });
      await give(body);
      await p.page.locator('.adv-parent .adv-msg').waitFor();
      const said = await p.page.locator('.adv-parent .adv-msg').textContent();
      texts.add(said);
      if (name.startsWith('2MB超')) check(name + ': 大きさの理由を言う', /2MBを超えている/.test(said), said);
      check(name + ': 断って、記録は同じ', /そのまま残っています/.test(said) && await p.page.locator('dialog').count() === 0 && await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === before, said);
    }
    check('理由ごとに文が違う', texts.size >= 4, [...texts]);
    const less = record({ xp: 3, name: '<b>だれか</b>' });
    await give(JSON.stringify(less));
    check('読み込む名前は文字のまま', /<b>だれか<\/b>/.test(await p.page.locator('dialog[open]').textContent()));
    await inDialog(p, 'つぎへ').click();
    check('経験値が少ない: 強い確かめ', /経験値が少ない/.test(await p.page.locator('dialog[open] h2').textContent()));
    await inDialog(p, 'やめる').click();
    check('強い確かめで やめると同じ', await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === before);
    await give(JSON.stringify(less));
    await inDialog(p, 'つぎへ').click();
    await inDialog(p, '少ない方に入れかえる').click();
    await p.page.locator('.adv-toast').waitFor();
    check('2回答えると入れかわる', (await stateOf(p)).xp === 3);
    await othersSame(p, '読みこめない物');
    check('読みこめない物: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 書けない保存・窓を出したまま画面を離れる・何も無い記録 */
  {
    const p = await start(record());
    await go(p, 'parent');
    const before = await p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    await p.page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('いっぱい'); }; });
    await p.page.locator('#adv-in-file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: bytes(JSON.stringify(record({ xp: 9999 }))) });
    await inDialog(p, '入れかえる').click();
    check('書けない時は入れかえず、理由を言う', /場所が足りず/.test(await p.page.locator('.adv-parent .adv-msg').textContent()) && await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === before);
    await go(p, 'zukan');
    await p.page.locator('.adv-gem').first().click();
    await go(p, 'home');
    check('窓を出したまま離れると、窓も消える', await p.page.locator('dialog').count() === 0 && p.log.errors.length === 0, p.log.errors);
    await p.close();

    const empty = await start({ ...STATE.newState(now, 'x'), onboarded: true });
    for (const view of SCENES) {
      await go(empty, view);
      for (const tab of view === 'zukan' ? TABS : [null]) {
        if (tab) await empty.page.locator('#adv-tab-' + tab).click();
        await checkPage(empty, `何も無い記録 ${view} ${tab || ''}`);
      }
    }
    await go(empty, 'zukan');
    check('はじめの称号とたまごは NEW にしない', await empty.page.locator('.adv-new, .adv-tab-new').count() === 0);
    await empty.close();
  }
});
