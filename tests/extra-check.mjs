// 図鑑・むげんの塔の入口・せってい・おうちの方へ の機械の確かめ。
//   node tests/extra-check.mjs
// 戦いと素数スピードの画面は読みこまず、仮の画面を差し込む（作りかけや不具合に引きずられないように）。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { runChecks, SIZES, SHORT, TINY } from './lib.mjs';

const require = createRequire(import.meta.url);
const STATE = require('../adventure-state.js'), CORE = require('../adventure-core.js'), SPEED = require('../adventure-speed.js'), OPEN_LANDS = require('./open-lands.js');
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
const isAlert = p => p.page.locator('dialog[open] .adv-btn--main').evaluate(b => b.classList.contains('adv-btn--alert'));
const inDialog = (p, name) => p.page.locator('dialog[open]').getByRole('button', { name, exact: true });
const bytes = text => Buffer.from(text);

await runChecks(async ({ open, check, checkPage, inView, settled }) => {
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
    await settled(p.page);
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
    const near = await p.page.evaluate(() => [...document.querySelectorAll('.adv-gems h2')].flatMap(t => [...t.parentElement.querySelectorAll('.adv-new')].map(n => Math.round(n.getBoundingClientRect().top - t.getBoundingClientRect().bottom))));
    check('素数: NEW の札が見出しと数にかからない', near.length === 4 && near.every(d => d >= 0), near);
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
    await settled(p.page);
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
    await p.page.evaluate(() => window.ADV_APP.commit({ type: 'answer', eid: 'n:1', mode: 'stage', land: 'pf', d: 3, solvedBy: 'first', primes: [2, 11] }));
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
    for (let i = 0; i < 60 && await p.page.locator('.adv-fuda-more').isVisible(); i++) { await p.page.mouse.wheel(0, 4000); await p.page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await settled(p.page); }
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
    await waitView(p, 'play');   // 20節: 円が閉じてから移る
    check('のぼる → 今の階で始まる', JSON.stringify(await p.page.evaluate(() => window.played)) === '[{"mode":"tower","floor":7}]', await p.page.evaluate(() => window.played));
    await go(p, 'home');
    await p.page.evaluate(() => {
      window.ADV_APP.commit({ type: 'settings', patch: { dailyLimit: 3 } });
      for (let i = 0; i < 3; i++) window.ADV_APP.commit({ type: 'runEnd', eid: 'e' + i, mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 1, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 });
    });
    await go(p, 'tower');
    check('上限: 先に知らせる', /きょうの 回数は ここまで/.test(await p.page.locator('#adv-climb-note').textContent()));
    await button(p, 'のぼる').click();
    check('上限: 始めない', await viewOf(p) === 'tower' && await p.page.evaluate(() => window.played.length) === 1);
    await p.close();
    const low = await start(record({ xp: 0 }));
    await go(low, 'tower');
    check('20節 鍵の間は、難しさを出さない', await low.page.locator('.adv-tower-now').count() === 0);
    check('Lv5 より前は鍵', await button(low, 'のぼる').count() === 0 && /Lv5で ひらくよ/.test(await low.page.locator('.adv-locked').textContent()));
    await checkPage(low, '鍵の塔');
    await low.close();
  }

  /* 20節・21節: 塔の段・要る数・次の番人・とびのぼり・引き上げ。段と階は手で書いた値、決まりの部品とも合う事を見る */
  // [階, 最高, 段, 要る数, 次の番人, 番人に要る数, ひとこと, レベル, とびのぼり]
  const FLOORS = [
    [1, 0, 1, 3, 5, 4, '1階に ちょうせん', 12, 2], [5, 4, 3, 4, 5, 4, '番人の 階', 12, 2], [7, 6, 2, 3, 10, 4, '7階に ちょうせん', 17, 2],
    [16, 15, 4, 3, 20, 4, '16階に ちょうせん', 18, 3], [20, 19, 6, 4, 20, 4, '番人の 階', 18, 3],
    [17, 0, 5, 3, 20, 4, 'ちからが ついたので 17階から！', 12, 2], [25, 7, 8, 4, 25, 4, 'ちからが ついたので 25階から！', 12, 2],
    [45, 44, 12, 5, 45, 5, '番人の 階', 40, 3], [46, 45, 12, 4, 50, 5, '46階に ちょうせん', 40, 3], [64, 63, 12, 4, 65, 5, '64階に ちょうせん', 40, 3],
    [65, 64, 12, 5, 65, 5, 'さいごの うでだめし', 40, 3], [66, 65, 12, 5, 70, 5, 'さいごの うでだめし', 40, 3], [100, 99, 12, 5, 100, 5, 'さいごの うでだめし', 40, 3]
  ];
  for (const [floor, best, step, need, guard, guardNeed, said, level, skip] of FLOORS) {
    const p = await start(record({ xp: CORE.totalForLevel(level), tower: { floor, best } })), name = `21節 塔 ${floor}階（最高${best}・レベル${level}）`, R = CORE.RULES;
    await go(p, 'tower');
    check(name + ': 決まりの部品と合う', need === CORE.towerPass(floor) && guardNeed === CORE.towerPass(guard) && skip === CORE.perks(level).towerSkip && step === Math.min(R.TOWER_D_MAX, CORE.towerD(floor) + (CORE.isGuardFloor(floor) ? 1 : 0)));
    check(name + ': 段', await p.page.locator('.adv-tower-now .adv-power-step').textContent() === `${step}/${R.TOWER_D_MAX}` && await p.page.locator('.adv-tower-now i[data-on]').count() === step);
    const now = await p.page.locator('.adv-tower-now').textContent(), note = await p.page.locator('#adv-climb-note').textContent(), goal = await p.page.locator('.adv-tower-goal').textContent();
    check(name + ': 要る数', goal === (floor >= 65 ? 'いちばん むずかしい問題を 5問とも いっぱつ' : `5問中 ${need}問 いっぱつで、${guard === floor ? '番人に かてるよ' : 'つぎの 階へ'}`), goal);
    check(name + ': 次の番人', guard === floor ? !/つぎの 番人/.test(now) : now.includes(`番人は ${guard}階（あと ${guard - floor}階）。${guardNeed}問 いっぱつで`), now);
    check(name + ': ひとこと', note.includes(said), note);
    check(name + ': 今の階に番人がいるのは、番人の階だけ', await p.page.locator('.adv-floor[data-now] .adv-floor-guard svg').count() === (guard === floor ? 1 : 0));
    check(name + ': 明かりは のぼった階だけ', await p.page.locator('.adv-floor[data-done]').count() === Array.from({ length: 9 }, (_, i) => floor + 5 - i).filter(n => n >= 1 && n <= best).length);
    const rules = await p.page.locator('.adv-tower-rules').textContent();
    check(name + ': のぼりかた', [`${R.TOWER_QUESTIONS}問とも いっぱつなら ${skip}階 のぼれる`, '番人の 階は とびこせない', `${R.TOWER_GUARD_EVERY}階ごと`].every(t => rules.includes(t)) && rules.includes('大ジャンプ') === (skip === 3), rules);
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  for (const size of [...SHORT, TINY]) for (const over of [{ floor: 16, best: 15 }, { floor: 1, best: 0 }, { floor: 20, best: 19 }, { floor: 66, best: 65 }]) {   // 21節: 番人の階・320×454 も
    const p = await start(record({ tower: over }), size), name = `20節 塔 ${over.floor}階 ${size.width}×${size.height}`;
    await go(p, 'tower');
    await settled(p.page);
    const out = await inView(p.page, ['.adv-climb', '.adv-floor-me', ...(over.floor === 20 ? ['.adv-floor[data-now] .adv-floor-guard'] : [])]);
    check(name + ': 「のぼる」と相棒（番人）がスクロールなしで見える', out.length === 0, out);
    await checkPage(p, name);
    await p.close();
  }
  for (const size of [...SHORT, TINY]) for (const scene of ['zukan', 'settings', 'parent']) {   // 21節: 320×454 も
    const p = await open(`#demo=${scene}&still=1`, { ...size, block });
    await checkPage(p, `20節 ${scene} ${size.width}×${size.height}`);
    const out = await inView(p.page, ['.adv-head .adv-btn', scene === 'zukan' ? '.adv-tab' : 'h1']);
    check(`20節 ${scene} ${size.width}×${size.height}: もどる所と選ぶ所が見える`, out.length === 0, out);
    await p.close();
  }

  /* 21節: 図鑑の「つぎの ねらい」が core の firstMeet と合う */
  for (const [next, said] of [[2, '素因数の森 ステージ1で 会えるかも'], [11, '素因数の森 ステージ4で 会えるかも'], [103, null], [997, 'むげんの塔 35階から 会えるかも']]) {
    const primes = Object.fromEntries(CORE.PRIMES.filter(p => p < next).map(p => [p, { first: ago(1), count: 1, kira: false }]));
    const p = await start(record({ primes })), at = CORE.firstMeet(next);
    await go(p, 'zukan');
    const aim = await p.page.locator('.adv-aim').textContent();
    const want = at.tower ? `むげんの塔 ${at.floor}階から` : `素因数の森 ${at.stage === CORE.RULES.BOSS_STAGE ? 'ボス' : 'ステージ' + at.stage}で`;
    check(`21節 つぎの ねらい ${next}: はじめて会える所を案内する`, aim.includes(want) && (!said || aim.includes(said)), aim);
    await p.close();
  }
  {
    const p = await start(record({ primes: Object.fromEntries(CORE.PRIMES.map(n => [n, { first: ago(1), count: 1, kira: false }])) }));
    await go(p, 'zukan');
    check('21節 つぎの ねらい: 全部あつめたら場所を出さない', /ぜんぶ あつめた/.test(await p.page.locator('.adv-aim').textContent()) && !/会えるかも/.test(await p.page.locator('.adv-aim').textContent()));
    await p.page.evaluate(() => { window.ADV_CORE.firstMeet = () => null; window.ADV_APP.state().primes = {}; window.ADV_APP.go('home'); window.ADV_APP.go('zukan'); });
    const aim = await p.page.locator('.adv-aim').textContent();
    check('21節 つぎの ねらい: 会える所が無い数は、場所を出さない', /なんだろう/.test(aim) && !/会える|undefined|null/.test(aim), aim);
    await p.close();
  }

  /* 21節: 相棒の ちから。覚えた物・つぎの1つ・その先 */
  for (const [level, learned, next] of [[1, 0, 'レベル4で ほのおの コンボ'], [4, 1, 'レベル10で まもりの たて'], [18, 3, 'レベル28で たからの はな'], [40, 5, null]]) {
    const p = await start(record({ xp: CORE.totalForLevel(level) })), name = `21節 ちから レベル${level}`;
    await go(p, 'zukan');
    await p.page.locator('#adv-tab-walk').click();
    const rows = await p.page.locator('.adv-perks li').evaluateAll(list => list.map(li => ({ met: li.dataset.met === '1', next: li.dataset.next === '1', text: li.textContent })));
    check(name + ': 覚えたちからの名前と説明', rows.length === CORE.PERKS.length && rows.filter(r => r.met).length === learned && CORE.PERKS.slice(0, learned).every((k, i) => rows[i].text === k.name + k.text), rows);
    check(name + ': つぎのちから', next ? rows[learned].next && rows[learned].text.startsWith(next) : rows.every(r => !r.next), rows);
    check(name + ': その先は名前を出さない', rows.slice(learned + 1).every((r, i) => r.text === `レベル${CORE.PERKS[learned + 1 + i].level}で ？？？`), rows);
    check(name + ': エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* 20節・21節: おうちの方へ の説明が、決まりの部品の数と合う */
  {
    const p = await start(record());
    await go(p, 'parent');
    const text = await p.page.locator('.adv-parent').textContent(), R = CORE.RULES;
    const line = (land, stage) => CORE.runSummary(CORE.startRun({ mode: 'stage', land, stage }));
    const says = ['問題の段（難しさ）が上がるほど、1問の経験値も多く', '番号が大きいほど難しく', '上の階ほど難しく', '後に出てくるほど強く', '対戦の前に「やさしめ・ふつう・つよめ」から強さを選べ',
      'まぐれではほとんど進めない', 'クリアした回の終わりにまとめて', `${R.BOSS_SHIELDS}枚のまもり`, '6問なら2問、10問なら3問まで', '2回続けて届かないと、初めからヒントが出る', '2回続けて届かないと手前のステージの練習を、4回からは',
      '「いっぱつ」は3問、46階からは4問', '番人の階は4問、45階からは5問', '65階から上は', `${SPEED.FREEZE_MS / 1000}秒休み`, '自分のかけら1こが相手に', '勝った時だけ', `「とめる」は${SPEED.PAUSE_FREE}回まで`, `止めるたびに相手に${SPEED.PAUSE_COST}こ`,
      `${R.REVIEW_QUESTIONS}問とも「いっぱつ」の時だけ`, `1日${R.REVIEW_XP_RUNS_PER_DAY}回まで`, '控えは8つまで', '古い物から消えます', ...CORE.PERKS.map(k => `レベル${k.level} ${k.name}${k.text}`)];
    check('21節 おうちの方へ: 決まりの説明がそろっている', SPEED.MISS_GIFT_EVERY === 1 && says.every(t => text.includes(t)), says.filter(t => !text.includes(t)));
    const rows = await p.page.locator('.adv-rule .adv-tbl tbody tr').evaluateAll(list => list.map(tr => [...tr.children].map(c => c.textContent)));
    const want = ['pf', 'mul', 'dl', 'kj'].map(l => [CORE.LAND_NAMES[l], ...[1, R.BOSS_STAGE].map(n => `${line(l, n).total}問中 ${line(l, n).needFirst}問`)]);
    check('21節 おうちの方へ: 国ごとの要る数の表', JSON.stringify(rows) === JSON.stringify(want), rows);
    check('21節 おうちの方へ: 前の説明が残っていない', !/先へ進むほど|クリアできなくても残ります|半分以上でクリア|undefined|NaN|null/.test(text));
    await p.close();
  }
  // 8つの控えの数は、保存の部品で実際に入れかえた数と合う
  {
    const p = await start(record());
    const kept = await p.page.evaluate(() => { for (let i = 1; i <= 12; i++) window.ADV_STORE.replace({ ...window.ADV_STATE.newState(Date.now(), 'k'), onboarded: true, xp: i }, Date.now() + i, 'import'); return window.ADV_STORE.backups().length; });
    await go(p, 'parent');
    check('21節 おうちの方へ: 控えの数が本当の数と同じ', (await p.page.locator('.adv-parent').textContent()).includes(`控えは${kept}つまで`) && await p.page.locator('.adv-past .adv-copy').count() === kept, kept);
    await p.close();
  }

  /* 21節（S4）: 対戦の部品だけ読めなくても、おうちの方へ は開く */
  {
    const p = await start(record(), { block: ['adventure-speed.js'] });
    await go(p, 'parent');
    const text = await p.page.locator('.adv-parent').textContent();
    check('21節 対戦の部品が無くても おうちの方へ が開く・おてつきの行だけ出さない', await p.page.evaluate(() => document.documentElement.dataset.view) === 'parent' && /クリアの決まり/.test(text) && !/おてつき|undefined|NaN/.test(text));
    await p.close();
  }
  /* その時に、クラウドの記録と食い違っていても、どちらの記録で続けるかを選べる（食い違いは、窓口の返事を差し替えて作る。通信しない） */
  {
    const win = strength => STATE.applyEvent(record(), { type: 'speedEnd', eid: 'c:' + strength, mode: 'vs', rival: 0, strength, shards: 10, won: true, stars: 1, ms: 1000 }, now).state;
    for (const [label, other, rows] of [['対戦の記録なし', record({ name: 'よその子' }), 0], ['クラウドに神の勝ち', win('kami'), 2]]) {
      const p = await start(record(), { block: ['adventure-speed.js'], init: `(${STUB})(); (${state => document.addEventListener('DOMContentLoaded', () => {
        Object.assign(window.ADV_APP.cloud, { configured: () => true, status: () => ({ kind: 'conflict', at: null, conflict: { cloud: state } }), syncNow: () => Promise.resolve() });
      }, { capture: true, once: true })})(${JSON.stringify(other)});` });
      await go(p, 'parent');
      const sides = await Promise.all(['この端末の記録で続ける', 'クラウドの記録で続ける'].map(name => button(p, name).count())), lines = await p.page.locator('.adv-sync .adv-swap-kami').allTextContents();
      check(`対戦の部品が無い時の食い違い（${label}）: おうちの方へ が開き、選ぶボタンが出る`, await viewOf(p) === 'parent' && sides.join() === '1,1' && p.log.errors.length === 0, [await viewOf(p), sides, p.log.errors.map(e => e.slice(0, 200))]);
      check(`対戦の部品が無い時の食い違い（${label}）: 対戦の神・絶対神の行`, lines.length === rows && (!rows || lines.join() === '素数スピード 神・絶対神 まだ,素数スピード 神 1人に勝ち・絶対神 0人に勝ち'), lines);
      await p.close();
    }
  }
  /* せってい: すぐ効く・残る・名前 */
  {
    const p = await start(record({ settings: { ...record().settings, cpu: 'hard' } }));   // cpu は、前の版で選んだ値
    const html = key => p.page.evaluate(k => document.documentElement.dataset[k], key);
    await go(p, 'settings');
    await p.page.getByRole('radio', { name: 'よる' }).check();
    check('空: すぐ よるになる', await html('theme') === 'night');
    await p.page.getByRole('radio', { name: 'ひかえめ' }).check();
    check('うごき: すぐ ひかえめになる', await html('motion') === 'reduced');
    await p.page.getByRole('radio', { name: '小' }).check();
    check('「あいての つよさ」は出さない（対戦の前に、相手ごとに選ぶ）', await p.page.getByRole('radio', { name: 'つよめ' }).count() === 0 && !/つよさ/.test(await p.page.locator('.adv-set').textContent()));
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
    check('前の版で選んだ強さも、記録から消さずに読める', s.cpu === 'hard', s);
    check('再読み込みしても残る', await html('theme') === 'night' && await html('motion') === 'reduced' && s.sound === 'low' && await field.inputValue() === 'アキ', s);
    check('選んだ印も残る', await p.page.getByRole('radio', { name: 'よる' }).isChecked() && await p.page.getByRole('radio', { name: '小' }).isChecked());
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

  /* 20節: ふりがな・1字落ち・前の決まりの長い名前・ほかのまどで記録が入れかわった時 */
  {
    const p = await start(record({ name: '前の決まりで付けた十二文字より長い名前' }));
    await go(p, 'settings');
    const readings = () => p.page.locator('.adv-set rt').count();
    check('20節 ふりがな: はじめは付いている', await readings() > 0);
    await p.page.getByRole('radio', { name: 'つけない' }).check();
    check('20節 ふりがな: つけない がすぐ効いて残る', await readings() === 0 && (await stateOf(p)).settings.furigana === false);
    await go(p, 'tower');
    check('20節 ふりがな: ほかの画面にも付かない', await p.page.locator('.adv-view rt').count() === 0);
    await go(p, 'settings');
    await p.page.getByRole('radio', { name: 'つける' }).check();
    check('20節 ふりがな: つける に戻せる', await readings() > 0 && (await stateOf(p)).settings.furigana === true);
    await go(p, 'home');
    check('長い名前を、せっていを開いただけで切らない', (await stateOf(p)).name === '前の決まりで付けた十二文字より長い名前', (await stateOf(p)).name);
    await go(p, 'settings');
    // 知らせが届く前に、保存だけがほかの記録に変わった
    const other = await p.page.evaluate(() => {
      const text = JSON.stringify({ ...JSON.parse(localStorage.getItem('adv_state_v1')), saveId: 'other', name: 'べつの子' });
      localStorage.setItem('adv_state_v1', text);
      window.sounds = 0;
      window.ADV_APP.sfx = () => { window.sounds += 1; };
      return text;
    });
    await p.page.getByLabel('なまえ', { exact: true }).fill('まえの子');
    await p.page.getByRole('radio', { name: '小' }).click();
    await waitView(p, 'home');
    check('20節 入れかわった後は、設定も名前も書かず音も出さずにホームへ', await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === other && await p.page.evaluate(() => window.sounds) === 0, await stateOf(p));
    check('20節 設定: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }
  for (const [width, fontScale] of [[375, 1], [320, 1], [320, 2]]) {
    const p = await open('#demo=settings&still=1', { width, fontScale, block });
    const broken = await p.page.evaluate(() => [...document.querySelectorAll('.adv-pick-one span')].filter(e => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map(b => Math.round(b.top))).size > 1 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.textContent));
    check(`20節 せってい ${width} 文字${fontScale * 100}%: 選ぶ字が1行に入る`, broken.length === 0, broken);
    await p.close();
  }

  /* 20節: 図鑑の NEW と件数の札が、字にかぶらない */
  for (const [width, fontScale] of [[375, 1], [320, 1], [320, 2], [375, 2]]) {
    const p = await open('#demo=zukan&still=1', { width, fontScale, block });
    const found = await p.page.evaluate(() => {
      const box = node => { const r = document.createRange(); r.selectNodeContents(node); return r.getBoundingClientRect(); };
      const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      const out = [], tabs = [...document.querySelectorAll('.adv-tab')], words = tabs.map(t => box(t.firstChild));
      const badges = document.querySelectorAll('.adv-tab-new'), news = document.querySelectorAll('.adv-gem .adv-new');
      if (badges.length !== 2 || news.length !== 3) out.push(`札 ${badges.length}・NEW ${news.length}`);
      for (const b of badges) words.forEach((w, i) => { if (hit(b.getBoundingClientRect(), w)) out.push('札が「' + tabs[i].firstChild.data + '」に重なる'); });
      for (const n of news) {
        const r = n.getBoundingClientRect(), number = n.parentElement.querySelector('svg text');
        if (r.width < r.height) out.push('NEW が縦長');
        if (!number || hit(r, number.getBoundingClientRect())) out.push('NEW が数字に重なる ' + n.parentElement.textContent);
      }
      return out;
    });
    check(`20節 図鑑 ${width} 文字${fontScale * 100}%: 札と NEW が字に重ならない`, found.length === 0, found);
    await p.page.locator('#adv-tab-card').click();
    const cards = await p.page.evaluate(() => [...document.querySelectorAll('.adv-fuda .adv-new')].map(n => {
      const range = document.createRange(), r = n.getBoundingClientRect();
      range.selectNodeContents(n.parentElement.querySelector('.adv-fuda-text'));
      return { wide: r.width > r.height, over: [...range.getClientRects()].some(t => Math.min(r.right, t.right) - Math.max(r.left, t.left) > 1 && r.bottom - t.top > 1) };
    }));
    check(`20節 図鑑の札 ${width} 文字${fontScale * 100}%: NEW が横長で、札の字に重ならない`, cards.length === 3 && cards.every(c => c.wide && !c.over), cards);
    await p.close();
  }

  /* 図鑑のタブ: 文字を大きくした時は1段で横へ流し、画面をふさがない */
  for (const [width, height, fontScale] of [[320, 568, 2], [375, 667, 2], [375, 667, 1.5], [320, 568, 1.3], [320, 568, 1]]) {
    const p = await open('#demo=zukan&still=1', { width, height, fontScale, block }), name = `図鑑のタブ ${width}×${height} 文字${fontScale * 100}%`;
    const look2 = () => p.page.evaluate(() => {
      const bar = document.querySelector('.adv-tabs').getBoundingClientRect(), on = document.querySelector('.adv-tab[aria-selected="true"]').getBoundingClientRect(), row = document.querySelector('.adv-tab-row');
      return { high: bar.height / innerHeight, rows: new Set([...document.querySelectorAll('.adv-tab')].map(t => Math.round(t.getBoundingClientRect().top))).size, seen: on.left >= -1 && on.right <= innerWidth + 1, slides: row.scrollWidth > row.clientWidth, scrollY, badges: [...document.querySelectorAll('.adv-tab-new')].every(b => b.getBoundingClientRect().top >= bar.top - 1) };
    });
    const m = await look2();
    check(`${name}: 画面の1/4までの高さ・大きい字では1段・件数の札が切れない`, m.high <= 0.25 && m.rows === (fontScale === 1 ? 2 : 1) && m.badges, m);
    await p.page.locator('#adv-tab-prime').focus();
    for (const tab of [...TABS.slice(1), TABS[0]]) {
      await p.page.keyboard.press('ArrowRight');
      const on = await look2();
      check(`${name}: 矢印で選んだ ${tab} が見える所へ来る・ページは動かない`, await p.page.locator('#adv-tab-' + tab).getAttribute('aria-selected') === 'true' && on.seen && on.scrollY === 0, on);
    }
    await p.close();
  }
  {
    const p = await start(record(), { width: 320, height: 568, storage: { ...saved(record()), advcfg_view: 'zukan', advcfg_zukan: '{"tab":"walk","seen":{}}' }, init: `(${STUB})(); document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }, { capture: true, once: true });` });
    const r = await p.page.locator('#adv-tab-walk').boundingBox();
    check('図鑑のタブ 文字200%: 開き直した時も、選んでいた物が見える', r.x >= -1 && r.x + r.width <= 321, r);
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
    check('控えが無い時は「前の記録へ戻す」を出さない', await p.page.locator('.adv-past').count() === 0);
    const [file] = await Promise.all([p.page.waitForEvent('download'), button(p, 'ファイルに書き出す').click()]);
    const text = fs.readFileSync(await file.path(), 'utf8');
    check('書き出し: 名前と中身', file.suggestedFilename() === `bouken-kiroku-${today}.json` && JSON.parse(text).xp === record().xp, file.suggestedFilename());
    await button(p, '文字で写す').click();
    check('文字を写す欄に全部入る', await p.page.locator('#adv-out').inputValue() === text);
    const raw = () => p.page.evaluate(() => localStorage.getItem('adv_state_v1'));
    const before = await raw();
    await p.page.evaluate(() => { window.fresh = 0; window.ADV_APP.onStartOver(() => { window.fresh += 1; }); });
    await button(p, 'やり直しに進む').click();
    const first = await isAlert(p);
    await inDialog(p, 'やめる').click();
    await button(p, 'やり直しに進む').click();
    await inDialog(p, 'つぎへ').click();
    check('やり直し: 赤いのは最後の確かめだけ', !first && await isAlert(p));
    await inDialog(p, 'さいしょから やり直す').click();
    check('打たないと進まない', await raw() === before && await p.page.locator('dialog .adv-dialog-wrong').isVisible());   // A-1: 殻の A.prompt の断りの文
    await p.page.locator('#adv-dialog-input').fill('やり直す');
    await inDialog(p, 'さいしょから やり直す').click();
    await waitView(p, 'onboard');
    const fresh = await stateOf(p);
    check('やり直し: 記録は最初から・設定は残る', fresh.xp === 0 && fresh.name === '' && Object.keys(fresh.primes).length === 0 && fresh.settings.sky === 'night', fresh);
    check('やり直し: 「最初からにした」を1回だけ知らせる', await p.page.evaluate(() => window.fresh) === 1, await p.page.evaluate(() => window.fresh));
    await othersSame(p, 'やり直し');

    await go(p, 'parent');
    check('「前の記録へ戻す」が中身つきで出る', /レベル12/.test(await p.page.locator('.adv-past').textContent()));
    await p.page.evaluate(() => window.ADV_APP.commit({ type: 'settings', patch: { sky: 'day' } }));
    await p.page.locator('#adv-in-file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: bytes(text) });
    await p.page.locator('dialog[open]').waitFor();
    check('読み込み: レベルと日付の要点を見せる', /レベル12/.test(await p.page.locator('dialog').textContent()) && /遊/.test(await p.page.locator('dialog').textContent()));
    check('読み込み: 1回で入れかわる時は、その確かめが赤い', await isAlert(p));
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
    await p.page.locator('.adv-past [data-source^="prev:"]').first().click();
    check('記録を戻す: 確かめが赤い', await isAlert(p));
    await inDialog(p, '戻す').click();
    await waitView(p, 'onboard');
    check('ひとつ前へ戻せる・読み込みと戻しでは「最初からにした」を知らせない', (await stateOf(p)).xp === 0 && await p.page.evaluate(() => window.fresh) === 1);
    await othersSame(p, '読み込みと戻し');
    check('控え: エラー0', p.log.errors.length === 0, p.log.errors);
    await p.close();
  }

  /* B-2 の 3: 読み込みを2回まちがえても、元の記録へ画面から戻せる */
  {
    const p = await start(record({ name: 'もとの子', xp: 1305 }));
    await go(p, 'parent');
    await p.page.getByRole('radio', { name: '5回' }).check();   // ふだんの保存で控え（bak・day）もできる
    for (const [i, name] of ['まちがい1', 'まちがい2'].entries()) {
      await p.page.locator('#adv-in-file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: bytes(JSON.stringify(record({ name, xp: 5000 + i }))) });
      await inDialog(p, '入れかえる').click();
      await p.page.waitForFunction(n => JSON.parse(localStorage.getItem('adv_state_v1')).name === n, name);
      const theme = await p.page.evaluate(() => [JSON.parse(localStorage.getItem('adv_state_v1')).xp, localStorage.getItem('adv_state_v1_bak').includes('もとの子')]);
      check(`${name}: 入れかえただけでは、その後の保存をしない（控えを押し出さない）`, theme[0] === 5000 + i && theme[1], theme);
    }
    const rows = () => p.page.locator('.adv-past .adv-copy').allTextContents();
    const list = await rows(), saved2 = await p.page.evaluate(() => window.ADV_STORE.backups());
    check('控えを全部、日時・レベル・経験値つきで並べる', list.length === saved2.length && list.length >= 3 && list.every((t, i) => t.includes(`レベル${saved2[i].level}・経験値${saved2[i].xp}`) && /月.*日.*時.*分/.test(t)), list);
    await p.page.locator('.adv-past .adv-copy', { hasText: 'もとの子' }).filter({ hasText: '入れかえる前' }).click();
    check('戻す前に、日時と中身を見せる', /戻す記録（.*時.*分）/.test(await p.page.locator('dialog[open]').textContent()) && /もとの子・レベル\d+・経験値1305/.test(await p.page.locator('dialog[open]').textContent()));
    await inDialog(p, '戻す').click();
    await p.page.waitForFunction(() => JSON.parse(localStorage.getItem('adv_state_v1')).name === 'もとの子');
    const back = await stateOf(p);
    check('読み込みを2回まちがえても、元の記録へ画面から戻せる', back.xp === 1305 && back.settings.dailyLimit === 5, back.xp);
    const kept = (await rows()).join('/');
    check('戻した後も、ほかの控えが残る', ['まちがい1', 'まちがい2', 'もとの子'].every(n => kept.includes(n)), kept);
    check('2回のまちがい: エラー0', p.log.errors.length === 0, p.log.errors);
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
    const mild = await isAlert(p);
    await inDialog(p, 'つぎへ').click();
    check('経験値が少ない: 強い確かめ（赤いのは2つ目だけ）', /経験値が少ない/.test(await p.page.locator('dialog[open] h2').textContent()) && !mild && await isAlert(p));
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
    await go(empty, 'parent');
    check('何も無い記録: 「おうちの方へ」が最後まで出て、裏の行は無い', await empty.page.locator('.adv-tbl--hard tbody tr').count() > 0 && await empty.page.locator('.adv-rules').count() > 0 && !(await empty.page.locator('.adv-tbl--hard').textContent()).includes('裏'));
    await go(empty, 'zukan');
    await empty.page.locator('#adv-tab-walk').click();
    check('何も無い記録: 図鑑の「あゆみ」が出て、裏の歩みは無い', await empty.page.locator('.adv-titles li').count() > 0 && !(await empty.page.locator('#adv-zukan-panel').textContent()).includes('裏') && empty.log.errors.length === 0, empty.log.errors);
    await go(empty, 'zukan');
    check('はじめの称号とたまごは NEW にしない', await empty.page.locator('.adv-new, .adv-tab-new').count() === 0);
    await empty.close();
  }

  /* ハードと鬼ハードの記録と決まり。数は記録と決まりの部品から */
  {
    let s = record();
    const put = (ev, i) => { s = STATE.applyEvent(s, { eid: 'hard:' + i, ...ev }, now).state; };
    const end = (mode, stage, cleared, stars) => ({ type: 'runEnd', mode, land: 'pf', stage, cleared, stars, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 1000 });
    [end('stage', 1, true, 1), end('stage', 2, true, 1), end('ura', 1, false, 0), end('ura', 1, true, 2), end('ura', 2, true, 3), end('oni', 1, false, 0), end('oni', 1, true, 3),
      ...[true, false].map(won => ({ type: 'speedEnd', mode: 'vs', rival: 0, strength: 'oni', shards: 5, won, stars: 0, ms: 1000 }))].forEach(put);
    const p = await start(s);
    await go(p, 'parent');
    const rows = await p.page.locator('.adv-parent .adv-tbl tbody tr').evaluateAll(list => list.map(tr => [...tr.children].map(c => c.textContent).join(' ')));
    check('おうちの方へ: ハードの行', rows.includes('ハード 素因数の森 3回 2/8 5/24') && rows.includes('鬼ハード 素因数の森 2回 1/8 3/24') && rows.includes('ハード 分配の塔 — — —'), rows.filter(r => r.includes('ハード')));
    const rowsOf = (name, lands) => lands.map(land => `${name} ${CORE.LAND_NAMES[land]}`), heads = rows.map(r => r.split(' ').slice(0, 2).join(' ')).filter(r => /ハード /.test(r));
    check('おうちの方へ: 行の並びは、遊び方の順・国の順', heads.join() === [...rowsOf('ハード', CORE.LANDS), ...rowsOf('鬼ハード', OPEN_LANDS.oni), ...rowsOf('神ハード', OPEN_LANDS.kami), ...rowsOf('絶対神ハード', OPEN_LANDS.zkami)].join(), heads);
    const text = await p.page.locator('.adv-parent').textContent(), ura = CORE.stageRule({ mode: 'ura', land: 'pf', stage: 1 });
    check('おうちの方へ: 対戦の鬼の記録', text.includes('「鬼」は、2回対戦して1回勝ちました（勝った相手 1人'), text.slice(0, 200));
    check('おうちの方へ: 鬼に勝つと、対戦の神の行が出る。絶対神は、神に勝つまで出ない', text.includes('「神」は、まだ対戦していません（いま選べる相手 1人）') && !text.includes('「絶対神」は、まだ'));
    check('おうちの方へ: 神・絶対神の決まり', text.includes('最後まで見えません。おてつきでは、かけら2こが相手にわたります'));
    check('おうちの方へ: ハードの決まりの数', text.includes(`素因数の森が${ura.total}問中${ura.needFirst}問`) && text.includes(`ステージ${STATE.URA_OPEN_AT - 1}をクリアすると開きます`) && !/undefined|NaN|null/.test(text));
    await checkPage(p, 'おうちの方へ ハードの記録');
    await p.close();
  }
  /* 鬼ハード・裏（鬼ハード）の説明は、国ごとに分けて言う。森の決まり（割った後の数・「素数だ！」）が、ほかの国の話に読めない。遊べる国が森だけの時は、前の言い方に戻る */
  {
    const lines = async opts => {
      const p = await start(record(), opts);
      await go(p, 'parent');
      const all = await p.page.locator('.adv-rules p').allTextContents();
      check('おうちの方へ 国ごとの説明: 文に穴が無い・エラー0', !/undefined|NaN|null/.test(all.join('')) && p.log.errors.length === 0, p.log.errors);
      await checkPage(p, 'おうちの方へ 国ごとの説明');
      await p.close();
      return all;
    };
    const names = lands => lands.map(land => CORE.LAND_NAMES[land]).join('・'), where = lands => (lands.length === CORE.LANDS.length ? '4つの国で遊べ' : `${names(lands)}だけで`);
    const all = await lines(), at = all.findIndex(x => x.startsWith('「裏（鬼ハード）」は')), kami = all.find(x => x.startsWith('「神ハード」'));
    check('おうちの方へ 裏（鬼ハード）: どの国でも同じ決まり（遊べる国・問題の数・いのち）を先に言う', all[at].startsWith(`「裏（鬼ハード）」は${where(OPEN_LANDS.lapOni)}、鬼ハードをもう1周する遊び方です。`) && all[at].includes('問題の数（5〜12問）と「いのち」（3・2・1こ）は、鬼ハードと同じです。') && !/素数|割った後/.test(all[at]), all[at]);
    check('おうちの方へ 裏（鬼ハード）: 森の決まりは、森の話として言う', all[at + 1] === '素因数の森では、割った後の数を画面に出さないので、暗算して覚えておく必要があります（ステージ4からは、選んだ素数も見えません）。最後に残った素数は「素数だ！」で答えます。押すと、いのちが1つ減ります。', all[at + 1]);
    check('おうちの方へ 裏（鬼ハード）: 峠・塔の決まり', all[at + 2] === 'かけ算の峠・分配の塔では、鬼ハードより大きい数の問題が出て、まちがえてもヒントが出ません。', all[at + 2]);
    check('おうちの方へ: 鬼ハードと神ハードを遊べる国。同じ時だけ「神ハードも」と言う', all.some(x => x.startsWith(`「鬼ハード」は${where(OPEN_LANDS.oni)}、`)) && kami.startsWith(`「神ハード」${OPEN_LANDS.oni.join() === OPEN_LANDS.kami.join() ? 'も' : 'は'}${where(OPEN_LANDS.kami)}、`), kami);
    check('おうちの方へ: 神ハードでつくる数を、国ごとに言う', ['素因数の森では最小公倍数', 'かけ算の峠ではかけ算と同じ数', '分配の塔ではくくり出せるいちばん大きい数'].every(t => kami.includes(t)) && kami.includes('ことわざの里では') === OPEN_LANDS.kami.includes('kj'), kami);
    const zkami = all.find(x => x.startsWith('「絶対神ハード」')), KAMI_TAIL = '考え方は、始める前に「ひでんの書」で読めます。いのち（3・2・1こ）とクリアの決まりは、鬼ハードと同じです。';
    check('おうちの方へ: 神ハードの説明の全文（国の並びのほか）', kami.includes('鬼ハードのステージ2をクリアすると開きます。素数の札を置いて、条件に合う数を「つくる」遊び方です。素因数の森では最小公倍数・最大公約数・平方数・約数の個数などの条件に合う数、かけ算の峠ではかけ算と同じ数や、式の左右がつり合う数、分配の塔ではくくり出せるいちばん大きい数や、まとめて計算した数') && kami.endsWith(`をつくります。${KAMI_TAIL}`), kami);
    check('おうちの方へ: 絶対神ハードの説明の全文', zkami === '「絶対神ハード」は、神ハードのステージ2をクリアすると開く、その上の段です。問題の種類は神ハードと同じですが、つくった数が「できた！」を押すまで見えないので、暗算で確かめる必要があります。二乗の差のヒントと「おしい」の知らせはなく、「ひでんの書」は始める前にだけ読めます。いのちは2・1こです。クリアできなくて当たり前の難しさにしてあります。', zkami);
    check('おうちの方へ: 鬼・神・絶対神の説明の並び', all.indexOf(kami) === all.findIndex(x => x.startsWith('「鬼ハード」は')) + 1 && all.indexOf(zkami) === all.indexOf(kami) + 1);
    const source = fs.readFileSync(new URL('../adventure-core.js', import.meta.url), 'utf8'), swap = { 'adventure-core.js': source.replace(/((?:(?:oni|kami|zkami): modeRow\(null|lapOni: modeRow\('oni'), )openLands\(\{[^}]*\}\)/g, "$1['pf']") }, only = await lines({ swap });
    check('おうちの方へ: 遊べる国が森だけなら「神ハードも」・裏（鬼ハード）は森の分だけ', swap['adventure-core.js'] !== source && only.some(x => x.startsWith('「神ハード」も素因数の森だけで、') && !/かけ算の峠|分配の塔/.test(x)) && only.some(x => x.startsWith('「裏（鬼ハード）」は素因数の森だけで、')) && !only.some(x => x.includes('鬼ハードより大きい数の問題')), only.filter(x => x.includes('神ハード')));
  }
  /* おてつきの罰の数は、強さごとに対戦の部品から読む */
  {
    const p = await start(record(), { init: `(${STUB})(); (${() => document.addEventListener('DOMContentLoaded', () => {
      const S = window.ADV_SPEED, { speedPenalty } = S;
      S.speedPenalty = k => ({ ...speedPenalty(k), ...({ kami: { give: 3 }, zettai: { give: 4 } })[k] });
    }, { capture: true, once: true })})();` });
    await go(p, 'parent');
    const text = await p.page.locator('.adv-rules').textContent();
    check('おうちの方へ: 神と絶対神の罰の数を、別々に読む', text.includes('神では3こ、絶対神では4こ'), text.match(/最後まで見えません。[^。]*。/));
    await p.close();
  }
  /* 神・絶対神で対戦した後の文 */
  {
    let s = record();
    [['hard', true], ['oni', true], ['kami', true], ['kami', false], ['zettai', false]].forEach(([strength, won], i) => { s = STATE.applyEvent(s, { type: 'speedEnd', eid: 'up' + i, mode: 'vs', rival: 0, strength, shards: 5, won, stars: 0, ms: 1000 }, now).state; });
    const p = await start(s);
    await go(p, 'parent');
    const text = await p.page.locator('.adv-parent').textContent();
    check('おうちの方へ: 対戦の神・絶対神の記録', text.includes('「神」は、2回対戦して1回勝ちました（勝った相手 1人・いま選べる相手 1人）') && text.includes('「絶対神」は、1回対戦して0回勝ちました（勝った相手 0人・いま選べる相手 1人）'), text.match(/素数スピードの「.{0,60}/g));
    await checkPage(p, 'おうちの方へ 神・絶対神の記録');
    await p.close();
  }
  /* 「いま選べる相手」は、相手そのものが とじている分を数えない（神で勝った記録だけが、とじている4人目にある）。鬼・神・絶対神で同じ数え方 */
  {
    let s = record();
    [[0, 'oni', true], [3, 'kami', true], [0, 'kami', true]].forEach(([rival, strength, won], i) => { s = STATE.applyEvent(s, { type: 'speedEnd', eid: 'shut' + i, mode: 'vs', rival, strength, shards: 10, won, stars: 0, ms: 1000 }, now).state; });
    const { tiers, rivalsOpen } = STATE.summary(s, now);
    const p = await start(s);
    await go(p, 'parent');
    const lines = (await p.page.locator('.adv-parent').textContent()).match(/素数スピードの「[^」]*」は、[^。]*。/g) || [];
    check('おうちの方へ: いま選べる相手に、とじている相手を数えない', rivalsOpen[3] === false && tiers.speedKami[3].open && tiers.speedZettai[3].open && lines.slice(0, 3).join() === [
      '素数スピードの「鬼」は、1回対戦して1回勝ちました（勝った相手 1人・いま選べる相手 1人）。', '素数スピードの「神」は、2回対戦して2回勝ちました（勝った相手 2人・いま選べる相手 1人）。', '素数スピードの「絶対神」は、まだ対戦していません（いま選べる相手 1人）。'].join(), lines);
    await p.close();
  }
  /* 鬼の「いま選べる相手」は、ふつうに進んだ記録では、ふつうの強さで勝った相手の数と同じ */
  for (const beaten of [1, 2, 8]) {
    let s = record({ speed: { rivals: {}, soloBest: {} } });
    for (let i = 0; i < beaten; i++) s = STATE.applyEvent(s, { type: 'speedEnd', eid: 'step' + i, mode: 'vs', rival: i, strength: 'normal', shards: 10, won: true, stars: 1, ms: 1000 }, now).state;
    const p = await start(s);
    await go(p, 'parent');
    const text = await p.page.locator('.adv-parent').textContent();
    check(`おうちの方へ: ${beaten}人に勝った記録の、鬼の いま選べる相手`, text.includes(`「鬼」は、まだ対戦していません（いま選べる相手 ${beaten}人）`), text.match(/素数スピードの「.{0,60}/g));
    await p.close();
  }
  /* 対戦の鬼が開いただけで、まだ対戦していない時の文・表の見出しが途中で折れない */
  for (const width of [320, 375]) {
    const s = STATE.applyEvent(record(), { type: 'speedEnd', eid: 'won', mode: 'vs', rival: 0, strength: 'hard', shards: 10, won: true, stars: 1, ms: 1000 }, now).state;
    const p = await start(s, { width });
    await go(p, 'parent');
    const text = await p.page.locator('.adv-parent').textContent();
    check(`おうちの方へ ${width}: 鬼と まだ対戦していない時`, text.includes('「鬼」は、まだ対戦していません') && !text.includes('0回対戦'));
    check(`おうちの方へ ${width}: 鬼に勝つまで、対戦の神の行は無い`, !/「(神|絶対神)」は、(まだ|[0-9])/.test(text));
    const tall = await p.page.locator('.adv-tbl--hard thead th').evaluateAll(l => l.map(e => { const r = document.createRange(); r.selectNodeContents(e); return [e.textContent, r.getClientRects().length]; }));
    check(`おうちの方へ ${width}: 表の見出しは1行`, tall.length === 4 && tall.every(([, n]) => n === 1), tall);
    await checkPage(p, `おうちの方へ ${width} 鬼の表`);
    await p.close();
  }
});
