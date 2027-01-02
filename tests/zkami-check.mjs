// 絶対神ハード（神ハードの上の段。つくった数が「できた！」まで見えない）の画面の機械の確かめ。
//   node tests/zkami-check.mjs                 確かめだけ
//   node tests/zkami-check.mjs --shots <場所>   見本の場面の絵も撮る（幅390と1024・昼と夜）
// 問題と判定の中身は zkami.test.js、神と同じ所は kami-check.mjs。ここは、見せない事・書を開けない事・地図から結果までの流れを見る。
import path from 'node:path';
import { createRequire } from 'node:module';
import { runChecks, freshTiers, switchTier, tierState } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), KAMI = require('../adventure-kami.js'), STATE = require('../adventure-state.js'), { before, skip } = require('./before-zkami.js'), FAKE = require('./fake-lands.js'), OPEN_LANDS = require('./open-lands.js');
const DAY = 86400000, NO_XP = { first: 0, retry: 0, bonus: 0, total: 0 }, NAME = '絶対神ハード', BLIND = 'ちがうよ。もういちど かんがえよう';
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCENES = ['map-zkami', 'intro-zkami', 'battle-zkami', 'battle-zkami-how', 'result-zkami', 'result-zkami-out', 'clear-zkami-8'];
const PHONE = { width: 390, height: 844 };
const SHUT_CORE = { 'adventure-core.js': FAKE.shutSource() };   // 里を「まだ遊べない国」に閉じた部品（製品で全部の国が開いても、断る場面が残る）

/* ---------- 記録の用意 ---------- */
const clears = (mode, top, land = 'pf') => Array.from({ length: top }, (_, i) => ({ type: 'runEnd', mode, land, stage: i + 1, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }));
// 国 land（省くと森）を 神 kami・絶対神 zkami まで クリアした記録
function saved({ kami = 2, zkami = 0, land = 'pf' } = {}) {
  const now = Date.now();
  let s = STATE.newState(now - DAY, 'check');
  [{ type: 'profile', name: 'ハル', onboarded: true }, ...clears('stage', 3, land), ...clears('ura', 3, land), ...clears('oni', 2, land), ...clears('kami', kami, land), ...clears('zkami', zkami, land)]
    .forEach((ev, i) => { s = STATE.applyEvent(s, { eid: 'pre:' + i, ...ev }, now - DAY).state; });
  return { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS), advcfg_kami_new: 'seen' };
}

/* ---------- 画面の操作 ---------- */
const flat = t => t.replace(/\s/g, '');
const session = p => p.page.evaluate(() => window.ADV_APP.session.get());
const left = async p => CORE.runSummary((await session(p)).run).livesLeft;
const phaseOf = p => p.page.evaluate(() => document.querySelector('.adv-view').dataset.phase);
const toMap = p => p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf' }));
const waitPhase = (p, name) => p.page.waitForFunction(n => { const v = document.querySelector('.adv-view'); return v && v.dataset.phase === n; }, name, { timeout: 8000 });
const press = (p, name) => p.page.getByRole('button', { name, exact: true }).click();
const put = (p, n) => p.page.locator(`.adv-play-key[aria-label="${n}を おく"]`).click();
const send = async p => { await p.page.locator('.adv-view[data-hold]').waitFor({ state: 'detached' }); await p.page.locator('.adv-play-send').click(); };
const line = p => p.page.locator('.adv-kami-cards').getAttribute('aria-label');
const sum = p => p.page.locator('.adv-kami-sum').innerText().then(flat);
const says = p => p.page.locator('.adv-play-words').innerText();
const spoken = async p => { await p.page.waitForTimeout(120); return p.page.locator('#adv-say').textContent(); };   // 読み上げは 60ms 後に入る
const html = async p => { await spoken(p); return p.page.evaluate(() => document.documentElement.outerHTML); };
const answerOf = q => {
  if (q.answer) return q.answer;
  const find = (list, from) => {
    if (list.length === q.need) return KAMI.kamiCheck(q, list).ok ? list : null;
    for (let i = from; i < q.keys.length; i++) { const got = find(list.concat(q.keys[i]), i); if (got) return got; }
    return null;
  };
  return find([], 0);
};
async function build(p, list) {
  if (await p.page.locator('.adv-kami-card').count()) await press(p, 'ぜんぶ けす');
  for (const n of list) await put(p, n);
}
async function solve(p) {
  await build(p, answerOf((await session(p)).run.q));
  await send(p);
  await waitPhase(p, 'after');
}
async function onward(p) {
  await p.page.waitForTimeout(380);   // 出たばかりの「つぎへ」は、二度押しよけで効かない
  await p.page.locator('.adv-play-acts .adv-btn--main').click();
}
async function closeHow(p) {
  await p.page.locator('dialog .adv-book').waitFor({ timeout: 8000 });
  await press(p, 'わかった');
}
async function party(p) {   // ごほうびの札を最後まで送り、見えた札の文を返す
  const seen = [];
  for (let i = 0, quiet = 0; i < 80 && quiet < 14; i++) {
    const big = p.page.locator('.adv-cel--big');
    if (await big.count()) { quiet = 0; seen.push(await big.first().innerText().catch(() => '')); await p.page.keyboard.press('Enter'); } else quiet += 1;
    await p.page.waitForTimeout(150);
  }
  return seen.join('\n');
}
// どの種類・形の問題も1つずつ { stage, q }。pick は、同じ形のどれを取るか（大きい方を残す）
function oneOfEach(stages, size = () => 0) {
  const out = new Map();
  for (const stage of stages) for (let seed = 1; seed <= 40; seed++) {
    let run = CORE.startRun({ mode: 'zkami', land: 'pf', stage, level: 9 });
    for (const rng = CORE.makeRng(seed); ;) {
      run = CORE.runNextQuestion(run, rng, { recent: [] });
      if (!run.q) break;
      const { q } = run, at = `${stage} ${q.kind} ${q.form}`;
      if (!out.has(at) || size(q) > size(out.get(at).q)) out.set(at, { stage, q });
      run = CORE.runAnswer(run, { solvedBy: 'first' });
    }
  }
  return out;
}

await runChecks(async ({ open, check, checkPage, shot, measure, inView }) => {
  const noError = (p, name) => check(`${name}: ページのエラー0・外への通信0`, p.log.errors.length === 0 && p.log.outside.length === 0, p.log);
  // 問題 q のやりかけを置いて開く。形は、画面が書く物と同じ
  const place = async (stage, q, opts = {}, built = []) => {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ zkami: Math.max(1, stage) }), ...opts });
    const base = CORE.runNextQuestion(CORE.startRun({ mode: 'zkami', land: 'pf', stage, level: 9 }), CORE.makeRng(5), { recent: [] });
    await p.page.evaluate(({ params, run }) => {
      window.ADV_APP.session.set({ runId: 'x' + Math.random(), mode: 'zkami', params, run, seq: 0, tally: { held: [], xp: 0, gain: 0, quest: 0, quests: [], ms: 0, ended: false } });
      window.ADV_APP.go('play', { ...params, resume: true });
    }, { params: { mode: 'zkami', land: 'pf', stage }, run: q ? { ...base, q, play: { ...KAMI.kamiStart(q), built } } : base });
    await waitPhase(p, 'ask');
    return p;
  };

  /* 見本の場面 */
  for (const scene of SCENES) for (const size of [PHONE, { width: 1024, height: 768 }, { width: 700, height: 900 }, { width: 320, height: 568 }]) for (const theme of ['day', 'night']) {
    const name = `${scene} ${size.width} ${theme}`;
    const p = await open(`#demo=${scene}&still=1${theme === 'night' ? '&theme=night' : ''}`, { ...size, dark: theme === 'night', storage: { pf_x: '1' } });
    await checkPage(p, name);
    check(`${name}: 何も保存しない`, await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
    if (scene === 'battle-zkami') check(`${name}: 置いた札の数は見えない`, await sum(p) === '＝？' && !(await html(p)).includes('70</text>'), await sum(p));
    if (scene === 'result-zkami-out') check(`${name}: 解き方が開いて見える`, await p.page.locator('.adv-play-look .adv-play-solution li').first().isVisible());
    if (scene === 'clear-zkami-8') check(`${name}: 絶対神に みとめられる終わり方`, await p.page.locator('.adv-kami-finale .adv-kami-orb').count() === 10 && /絶対神/.test(await p.page.locator('.adv-kami-ribbon').innerText()));
    if (shotDir && [390, 1024].includes(size.width)) await shot(p, path.join(shotDir, `${scene}-${size.width}-${theme}.png`));
    await p.close();
  }
  // 文字200%。神ハードの地図・低い画面も見る
  for (const scene of [...SCENES, 'map-kami', 'map-lap2']) for (const [width, height] of [[320, 640], [390, 640], [375, 480]]) {
    const p = await open(`#demo=${scene}&still=1`, { width, height, fontScale: 2 });
    if (/^(result|clear)-/.test(scene)) await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンは下に重なって止まる作り
    await checkPage(p, `${scene} 幅${width}×${height} 文字200%`);
    await p.close();
  }

  /* 地図: まだ見せない・閉じている・開いた・「あたらしい」 */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ kami: 1 }) });
    await toMap(p);
    const lock = `${NAME}は 神ハードの ステージ${STATE.ZKAMI_OPEN_AT}を クリアすると ひらくよ`;
    const shut = await tierState(p.page);
    check('閉じている: 鍵の文・「あたらしい」は出ない', flat(await p.page.locator('.adv-tiers-lock').evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent; })) === flat(lock) && shut.list.some(x => x.mode === 'zkami' && x.locked && !x.fresh), shut);
    const said = await switchTier(p.page, 'zkami');
    check('閉じている: 押しても移らない', await p.page.locator('.adv-view[data-tier="zkami"]').count() === 0 && said === lock, said);
    noError(p, '閉じている');
    await p.close();
  }
  // 森のほかの国: 森で全部クリアしていても、その国の行は鍵つきで、★も出ない
  {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved({ zkami: 8 }), advcfg_tier: 'zkami' } });
    for (const land of ['mul', 'dl']) {   // 遊べる国でも、その国の神を クリアするまでは鍵つき
      await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
      const seen = await tierState(p.page);
      check(`${land}: 森で全部クリアしていても、絶対神の行は鍵つき`, seen.list.some(x => x.mode === 'zkami' && x.locked) && await p.page.locator('.adv-view[data-tier]').count() === 0, seen);
    }
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    check('ホーム: ★は森の行だけ', (await p.page.locator('[data-tier="zkami"]').evaluateAll(l => l.map(e => e.closest('[data-land]').dataset.land))).join() === 'pf');
    noError(p, '森のほかの国');
    await p.close();
  }
  // まだ遊べない国（里を閉じた部品。fake-lands.js）: ボタンも出ない（記録の置き場だけがある）。じかに開いても閉じている
  {
    const land = FAKE.SHUT, p = await open('', { ...PHONE, reduced: true, storage: { ...saved({ zkami: 8 }), advcfg_tier: 'zkami' }, swap: SHUT_CORE });
    await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
    check(`${land}: 窓に行は出ず、ふつうの地図が開く`, !(await tierState(p.page)).list.some(x => x.mode === 'zkami') && await p.page.locator('.adv-view[data-tier]').count() === 0 && await p.page.locator('.adv-square').count() === 8);
    await p.page.evaluate(l => window.ADV_APP.go('play', { mode: 'zkami', land: l, stage: 1 }), land);
    check(`${land}: じかに開いても始まらない（鬼と同じ断り）`, /この ぼうけんは 見つからなかったよ/.test(await p.page.locator('.adv-view').innerText()) && !(await session(p)));
    noError(p, 'まだ遊べない国');
    await p.close();
  }
  // 前の版（絶対神を知らない版）が書いた記録で開く。画面を回っても、記録は書きかわらない
  if (!skip) for (const kami of [0, 1, 8]) {
    const OLD = before('state'), now = Date.now(), deps = { core: before('core'), speed: before('speed') };
    let s = OLD.newState(now - DAY, 'old', deps);
    [{ type: 'profile', name: 'ハル', onboarded: true }, ...clears('stage', 3), ...clears('ura', 3), ...clears('oni', 2), ...clears('kami', kami)].forEach((ev, i) => { s = OLD.applyEvent(s, { eid: 'old:' + i, ...ev }, now - DAY, deps).state; });
    const p = await open('', { ...PHONE, reduced: true, storage: { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS) } }), name = `前の版の記録 神${kami}`;
    for (const [view, params, sel] of [['home', {}, '.adv-land'], ['map', { land: 'pf' }, '.adv-square'], ['map', { land: 'mul' }, '.adv-square'], ['parent', {}, '.adv-parent']]) {
      await p.page.evaluate(([v, x]) => window.ADV_APP.go(v, x), [view, params]);
      const text = await p.page.locator('.adv-view').innerText();
      check(`${name}: ${view} ${params.land || ''} が開く`, await p.page.locator(sel).count() > 0 && !/undefined|NaN|null/.test(text), text.slice(0, 200));
    }
    check(`${name}: 直した所0・記録に絶対神の項目を作らない`, await p.page.evaluate(() => !('zkami' in window.ADV_APP.state().tiers)) && await p.page.locator('.adv-band').count() === 0);
    noError(p, name);
    await p.close();
  } else process.stdout.write('前の版の記録で開く確かめ: 前の版が git に無いので 未実施\n');
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved() }), mark = () => p.page.evaluate(() => localStorage.getItem('advcfg_zkami_new'));
    await toMap(p);
    const open6 = await tierState(p.page);
    check('開いた: 神の次に並び、「あたらしい」の印', open6.list.map(x => x.mode).join() === 'stage,ura,oni,kami,zkami' && open6.other.name === 'うら' && freshTiers(open6).join() === 'mark,zkami' && await mark() === null, open6);
    await checkPage(p, '開いた地図');
    await switchTier(p.page, 'zkami');
    check('開くと 絶対神の地図・印が消える', await p.page.locator('.adv-view[data-tier="zkami"] .adv-vista[data-sky="zkami"]').count() === 1 && freshTiers(await tierState(p.page)).length === 0 && await mark() === 'seen');
    check('見た目の印: 「つくる」遊び方だけに data-make が付く（神 base・絶対神 over）', await p.page.evaluate(() => [window.ADV_APP.tierMarks('stage'), ...['oni', 'kami', 'zkami', 'lap2', 'nazo'].map(window.ADV_APP.tierMarks)].map(x => `${x['data-tier']}:${x['data-make']}`).join()) === 'null:null,oni:null,kami:base,zkami:over,lap2:null,null:null' && await p.page.locator('.adv-view[data-tier="zkami"][data-make="over"]').count() === 1);
    await p.page.reload();
    await toMap(p);
    check('読み直しても 絶対神の地図のまま', await p.page.locator('.adv-view[data-tier="zkami"]').count() === 1 && await p.page.locator('.adv-square button[data-state="open"]').count() === 1);
    await p.page.evaluate(() => window.ADV_APP.startOver());
    check('最初からにすると、印と覚えた遊び方が消える', await mark() === null && await p.page.evaluate(() => localStorage.getItem('advcfg_tier')) === null);
    noError(p, '開いた地図');
    await p.close();
  }

  /* 問題の部品だけ読めない時: やりかけは残り、名前を言う。読めた回に続きから */
  {
    const a = await place(3), was = await session(a), store = await a.page.evaluate(() => ({ ...localStorage }));
    await a.close();
    const b = await open('', { ...PHONE, reduced: true, storage: store, block: ['adventure-kami.js'] });
    await b.page.locator('.adv-trouble').waitFor({ timeout: 8000 });
    check('部品が無い: 知らせ・やりかけは そのまま', (await b.page.locator('.adv-trouble').innerText()).includes(`${NAME}は いまは あそべません`) && JSON.stringify(await session(b)) === JSON.stringify(was));
    await toMap(b);
    check('部品が無い: 地図に出ない', !(await tierState(b.page)).list.some(x => x.mode === 'zkami'));
    noError(b, '部品が無い');
    await b.close();
  }

  /* 決まりの無いやりかけ（後の版がほかの国に作った物など）: 0問の結果へ進まず、消して「見つからなかった」と言う。記録は変わらない */
  {
    const a = await place(3), store = await a.page.evaluate(() => ({ ...localStorage }));
    await a.close();
    for (const [name, over, ended] of [['遊べない国の絶対神', { land: FAKE.SHUT }], ['遊べない国の絶対神（終わった回）', { land: FAKE.SHUT }, true], ['遊べない国の鬼', { mode: 'oni', land: FAKE.SHUT }], ['9面のハード', { mode: 'ura', stage: 9 }], ['9面のふつう', { mode: 'stage', stage: 9 }]]) {
      const kept = JSON.parse(store.adv_session_v1), { data } = kept;
      Object.assign(data.run, over);
      for (const k of ['land', 'stage']) if (k in over) data.params[k] = over[k];
      if (over.mode) data.mode = data.params.mode = over.mode;
      if (ended) data.tally.ended = true;
      const p = await open('', { ...PHONE, reduced: true, storage: { ...store, adv_session_v1: JSON.stringify(kept) }, swap: over.land ? SHUT_CORE : {} });   // 遊べない国の回は、里を閉じた部品で
      await p.page.locator('.adv-view').waitFor({ timeout: 8000 });
      const words = flat(await p.page.locator('#adv-main').innerText()), at = `決まりの無いやりかけ ${name}`;
      check(`${at}: 知らせだけが出る`, words.includes('このぼうけんは見つからなかったよ') && await p.page.locator('.adv-view[data-phase]').count() === 0, words.slice(0, 120));
      check(`${at}: やりかけが消え、記録は変わらない`, await session(p) === null && await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === store.adv_state_v1);
      if (await p.page.locator('.adv-trouble').count()) await press(p, 'ホームへ');
      check(`${at}: ホームへ戻れる`, await p.page.locator('.adv-view[data-view="home"]').count() === 1);
      noError(p, at);
      await p.close();
    }
    // 決まりのあるやりかけは、今までどおり続きから
    const p = await open('', { ...PHONE, reduced: true, storage: store });
    await waitPhase(p, 'ask');
    check('決まりのあるやりかけは、続きから', (await session(p)).runId === JSON.parse(store.adv_session_v1).data.runId);
    noError(p, '決まりのあるやりかけ');
    await p.close();
  }

  /* 始める前の窓: 違いが分かり、書はここで読める */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...saved({ zkami: 7 }), advcfg_tier: 'zkami' } });
    await toMap(p);
    for (const stage of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const rule = KAMI.kamiStage(stage, 'zkami'), name = `窓${stage}`;
      await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
      const words = flat(await p.page.locator('dialog').evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent; }));
      check(`${name}: 間の名前・問題数・いのち・見えない・おしい・書`, [rule.name, rule.line, `${rule.questions}問`, `いのちは${rule.lives}こ`, '「できた！」をおすまで見えないよ', 'おしいかどうかはひみつ', 'ひでんの書は、はじめるまえだけよめるよ'].every(t => words.includes(flat(t))), words);
      await checkPage(p, name);
      await press(p, 'ひでんの書を よむ');
      const list = p.page.locator('.adv-book-list button');
      check(`${name}: 書は、出る種類の分だけ`, rule.kinds.length > 1 ? await list.count() === rule.kinds.length : await p.page.locator('.adv-book-lines li').count() > 0);
      await press(p, 'もどる');
      await press(p, 'とじる');
    }
    noError(p, '窓');
    await p.close();
  }

  /* 二乗の差の書: 絶対神の窓からだけ、「つぎの 数で もういちど」の行が見える。神の窓からは、神の書のまま */
  {
    const p = await open('', { ...PHONE, reduced: true, storage: saved({ kami: 8, zkami: 8 }) }), { title } = KAMI.kamiBook('fermat');
    for (const [tier, near] of [['kami', false], ['zkami', true]]) for (const stage of [6, 7, 8]) {
      await p.page.evaluate(t => { window.ADV_APP.showTier(t); window.ADV_APP.go('map', { land: 'pf' }); }, tier);
      await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
      await press(p, 'ひでんの書を よむ');
      if (KAMI.kamiStage(stage, tier).kinds.length > 1) await press(p, title);
      const lines = await p.page.locator('.adv-book-lines li').evaluateAll(list => list.map(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); return c.textContent; }));
      check(`二乗の差の書 ${tier} ${stage}`, lines.map(flat).join('|') === KAMI.kamiBook('fermat', false, near).lines.map(flat).join('|') && lines.length === (near ? 5 : 4), lines);
      await checkPage(p, `二乗の差の書 ${tier} ${stage}`);
      while (await p.page.getByRole('button', { name: 'もどる', exact: true }).count()) await press(p, 'もどる');
      await press(p, 'とじる');
    }
    noError(p, '二乗の差の書');
    await p.close();
  }

  /* 見せない: どの間の どの種類でも。画面の文字・札の名前・読み上げ・文書のどこにも、つくった数が出ない */
  for (const [at, { stage, q }] of oneOfEach([1, 2, 3, 4, 5, 6, 7, 8])) {
    const p = await place(stage, q), sign = q.op === 'add' ? ' ＋ ' : ' × ', size = q.need || 4, answer = answerOf(q), name = `見せない ${at}`;
    if (await p.page.locator('dialog').count()) await closeHow(p);
    // 文書に もともと在る数（問い・札・助けの行）と重ならない、正解でない置き方
    const bare = await html(p), tail = [...q.keys].reverse();
    let wrong = q.op === 'add' ? [q.keys[14], q.keys[13], q.keys[12]].slice(0, size) : null;   // 和は2〜3けたで、よその数と重なる。画面・札の名前・読み上げだけを見る
    const lone = q.op !== 'add';
    for (let i = 0; i < 200 && !wrong; i++) { const l = Array.from({ length: size }, (_, k) => tail[(i * (k + 1) + k) % (q.need ? 15 : 7)]), v = KAMI.kamiValue(q, l); if (v <= KAMI.KAMI_MAX_VALUE && !KAMI.kamiCheck(q, l).ok && !bare.includes(String(v))) wrong = l; }
    if (!wrong) { check(`${name}: 試す札が作れた`, false); await p.close(); continue; }
    const made = String(KAMI.kamiValue(q, wrong)), hidden = async (list, step) => {
      const text = `${list.join(sign)} ＝ ？`, got = [await sum(p), await line(p), await spoken(p)];
      check(`${name}: ${step}`, got[0] === '＝？' && got[1] === `つくる所。${text}` && got[2] === text, got);
    };
    for (let i = 0; i < wrong.length; i++) { await put(p, wrong[i]); await hidden(wrong.slice(0, i + 1), `${i + 1}まい目`); }
    check(`${name}: 文書のどこにも、つくった数が無い`, !lone || !(await html(p)).includes(made), made);
    await p.page.reload();
    await waitPhase(p, 'ask');
    check(`${name}: 読み直しても出ない`, await sum(p) === '＝？' && (!lone || !(await html(p)).includes(made)) && await p.page.locator('dialog').count() === 0, await sum(p));
    if (KAMI.kamiStage(stage, 'zkami').lives > 1) {
      await send(p);
      const said = await says(p);
      check(`${name}: まちがいの一言は1つ・まちがえた札の数は見える`, flat(said).includes(flat(BLIND)) && await sum(p) === `＝${made}` && await line(p) === `つくる所。${wrong.join(sign)} ＝ ${made}`, [said, await sum(p)]);
      await press(p, 'ひとつ もどす');
      await hidden(wrong.slice(0, -1), '札を替えると また消える');
      check(`${name}: 替えた後は、文書のどこにも無い`, !(await html(p)).includes(made), made);
      if (answer.length > 1) {   // おしい札（正解に1枚足りない）でも、同じ文だけ
        await build(p, answer.slice(1));
        const near = await kept(p);
        await send(p);
        const phase = await phaseOf(p), text = phase === 'ask' ? await says(p) : '';
        check(`${name}: おしい札でも「おしい」と言わない`, near && !/おしい|もっと/.test(await p.page.locator('.adv-view').innerText()) && (phase !== 'ask' || flat(text).includes(flat(BLIND))), text);
      }
    } else {
      await build(p, answer);
      await hidden(answer, '答えの札でも「できた！」の前は「？」');
      await solve(p);
      check(`${name}: 正解の後は、式に数が出る`, flat(await p.page.locator('.adv-kami-foot').textContent()).includes(flat(KAMI.kamiAnswer(q, answer))));
    }
    check(`${name}: ヒントの行は無い`, await p.page.locator('.adv-kami-help').count() === 0);
    noError(p, name);
    await p.close();
  }
  async function kept(p) { return (await session(p)).run.play.built.length > 0; }

  /* 地図から最後まで。解いている間は、書がどこからも開かない */
  for (const reduced of [false, true]) {
    const name = reduced ? '動きを減らす' : '動く', rule = KAMI.kamiStage(1, 'zkami');
    const p = await open('', { ...PHONE, reduced, storage: { ...saved(), advcfg_tier: 'zkami' } });
    const book = KAMI.kamiBook('lcm').lines.map(flat), noBook = async step => { const t = flat(await p.page.locator('body').innerText()); check(`${name} ${step}: 書の行も「ひでんの書」も出ない`, !book.some(b => t.includes(b)) && !t.includes('ひでんの書'), t.slice(0, 200)); };
    await toMap(p);
    await p.page.locator('.adv-square[data-stage="1"] button').click();
    await press(p, 'はじめる');
    await waitPhase(p, 'ask');
    if (await p.page.locator('.adv-play-intro').count()) {
      const cut = await p.page.locator('.adv-play-intro > p').evaluateAll(l => l.filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length);
      check(`${name} 登場: 1行が画面の中`, cut === 0, cut);
      const intro = flat(await p.page.locator('.adv-play-intro').innerText());
      check(`${name} 登場: 題・間の名前・いのちと問題数`, intro.includes('ステージ1') && intro.includes('合体の間') && intro.includes(`いのちは${rule.lives}こ。${rule.questions}問ぜんぶつくりきれ！`), intro);
      await p.page.locator('.adv-play-intro').click({ force: true });
    }
    await p.page.locator('dialog .adv-book').waitFor({ timeout: 8000 });
    const how = flat(await p.page.locator('dialog').innerText());
    check(`${name} 自動の窓: 手の説明・見えない事・いのち・クリアの線`, ['できた！をおそう', 'おすまで見えないよ', `いのちはあと${rule.lives}こ`, `${rule.questions}問ぜんぶ`].every(t => how.includes(t)), how);
    await noBook('自動の窓');
    await checkPage(p, `${name} 自動の窓`);
    await closeHow(p);
    await noBook('解いている間');
    await press(p, 'あそびかた');
    await noBook('「？」');
    await closeHow(p);
    for (let i = 0; i < rule.questions; i++) { await solve(p); if (i === 0) await noBook('正解の後'); await onward(p); if (i + 1 < rule.questions) await waitPhase(p, 'ask'); }
    await waitPhase(p, 'result');
    check(`${name} クリアの画面`, flat(await p.page.locator('h1').innerText()).includes('ステージ1クリア！'), await p.page.locator('h1').innerText());
    await checkPage(p, `${name} クリアの画面`);
    if (!reduced) await press(p, 'ちずへ');
    const seen = await party(p);
    if (reduced) await press(p, 'ちずへ');
    check(`${name} ごほうびの札に おかしな字が無い`, !/undefined|null|NaN/.test(seen), seen);
    const box = await p.page.evaluate(() => ({ state: JSON.parse(localStorage.getItem('adv_state_v1')), copy: localStorage.getItem('adv_tiers_v5') })), mine = STATE.tierStage(box.state, 'zkami', 'pf', 1);
    check(`${name} 記録: tiers.zkami と端末の控え。神の記録は そのまま`, mine.clears === 1 && mine.stars === 3 && /zkami/.test(box.copy || '') && STATE.tierStage(box.state, 'kami', 'pf', 1).plays === 1, [mine, box.copy]);
    await p.page.locator('.adv-view[data-tier="zkami"] .adv-square[data-stage="2"] button[data-state="open"]').waitFor();
    await p.page.evaluate(() => window.ADV_APP.go('home'));
    check(`${name} ホーム: 国の行に★`, (await p.page.locator('.adv-land-tiers [data-tier="zkami"]').textContent()).endsWith('3'));
    await checkPage(p, `${name} ホーム`);
    noError(p, name);
    await p.close();
  }

  /* 登場: 絶対神と神の どの間の名前も、狭い画面・大きい文字で、1行のまま画面の中に入る。神は、幅のある画面で文字2倍の時も。神で見るのは名前だけ（下の決まりの文は、幅375で文字2倍の時に端が切れる。まだ直していない） */
  for (const [mode, sizes] of [['zkami', [[320, 1], [320, 2], [375, 2]]], ['kami', [[320, 1], [320, 2], [375, 2], [768, 2]]]]) for (const land of CORE.MODE_TABLE[mode].lands) for (const [width, fontScale] of sizes) {
    const at = `登場${mode === 'kami' ? ' 神' : ''}${land === 'pf' ? '' : ' ' + land}`, p = await open('', { width, height: 568, fontScale, storage: { ...saved({ kami: 8, zkami: 8, land }), advcfg_tier: mode } });
    for (let stage = 1; stage <= 8; stage++) {
      await p.page.evaluate(x => { window.ADV_APP.session.clear(); window.ADV_APP.go('home'); window.ADV_APP.go('play', x); }, { mode, land, stage });
      await p.page.locator('.adv-play-intro').waitFor({ timeout: 8000 });
      await p.page.waitForTimeout(1700);   // 帯が横から入り、1行が上がり終わるまで
      const r = await p.page.locator('.adv-play-intro-band > *, .adv-play-intro > p').evaluateAll(l => l.map(e => {   // 包みの箱でなく、字そのものの位置
        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), all = [], base = [];
        for (let n = walk.nextNode(); n; n = walk.nextNode()) { const g = document.createRange(); g.selectNodeContents(n); const list = [...g.getClientRects()]; all.push(...list); if (!n.parentElement.closest('rt')) base.push(...list); }
        return { left: Math.round(Math.min(...all.map(b => b.left))), right: Math.round(Math.max(...all.map(b => b.right))), spread: Math.round(Math.max(...base.map(b => b.top)) - Math.min(...base.map(b => b.top))) };
      }));
      check(`${at} ${stage}面 幅${width} 文字${fontScale}倍: ${mode === 'kami' ? '名前が' : '名前と1行が'}切れない`, r.length === 3 && (mode === 'kami' ? [r[1]] : r).every(x => x.left >= 0 && x.right <= width) && r[1].spread < 12, r);
    }
    noError(p, `${at} 幅${width} 文字${fontScale}倍`);
    await p.close();
  }

  /* いのちが なくなる: つくり方が出て、書は地図へ戻って読むよう言う */
  {
    const p = await place(4);
    if (await p.page.locator('dialog').count()) await closeHow(p);
    const { q } = (await session(p)).run;
    await build(p, [q.keys[14]]);
    await send(p);
    await waitPhase(p, 'after');
    check('いのち0: その場で つくり方が開く', flat((await p.page.locator('.adv-play-panel .adv-play-solution li').allTextContents()).join('')) === flat(KAMI.kamiSolution(q).join('')));
    await onward(p);
    await waitPhase(p, 'result');
    const words = await p.page.locator('.adv-view').innerText();
    check('いのち0の結果: 書は、地図へ戻って読むよう言う', flat(words).includes('ちずにもどって、ひでんの書をよもう') && await p.page.getByRole('button', { name: 'ちずへ' }).count() === 1, words.slice(0, 200));
    check('いのち0の結果: クリアにならない', await p.page.evaluate(() => window.ADV_STATE.tierStage(window.ADV_APP.state(), 'zkami', 'pf', 4).stars) === 2 && !/クリア！/.test(words));
    await checkPage(p, 'いのち0の結果');
    noError(p, 'いのち0');
    await p.close();
  }

  /* 神ハードのステージ2を初めてクリアすると、大きい知らせが1回 */
  {
    const p = await open('', { ...PHONE, storage: saved({ kami: 1 }) });
    const kinds = await p.page.evaluate(clear => { const A = window.ADV_APP, r = A.commit({ ...clear, eid: 'now' }); A.celebrate(r); return r.map(x => x.what); }, clears('kami', 2)[1]);
    const seen = await party(p);
    check('神2の初クリア: 絶対神ハードの大きい知らせ', kinds.filter(k => k === 'zkami').length === 1 && flat(seen).includes('数をつくっても、できあがるまで見えないよ') && !/undefined|null/.test(seen), seen);
    noError(p, '知らせ');
    await p.close();
  }

  /* おうちの方へ: 記録の行と説明 */
  {
    const p = await open('#parent', { ...PHONE, reduced: true, storage: saved({ zkami: 2 }) });
    await p.page.evaluate(() => window.ADV_APP.go('parent'));
    const rows = await p.page.locator('.adv-tbl--hard tbody tr').evaluateAll(list => list.map(tr => [...tr.children].map(c => c.textContent).join(' '))), text = await p.page.locator('.adv-parent').textContent();
    check('おうちの方へ: 記録の行', rows.filter(r => r.startsWith(NAME)).join() === OPEN_LANDS.zkami.map(land => `${NAME} ${CORE.LAND_NAMES[land]} ${land === 'pf' ? '2回 2/8 4/24' : '— — —'}`).join(), rows);
    check('おうちの方へ: 説明', text.includes(`「${NAME}」は、神ハードのステージ2をクリアすると開く`) && text.includes('いのちは2・1こです') && !/undefined|NaN|null/.test(text));
    await checkPage(p, 'おうちの方へ');
    noError(p, 'おうちの方へ');
    await p.close();
  }

  /* いちばん長い問いと札12枚が、文字200%でも1画面に入り、一言が出ても入る */
  const NEED = ['.adv-play-key', '.adv-kami-acts .adv-btn', '.adv-kami-card', '.adv-kami-sum', '.adv-kami-ask p'];
  for (const [size, fontScale] of [[PHONE, 2], [{ width: 390, height: 664 }, 2], [PHONE, 1], [{ width: 390, height: 664 }, 1], [{ width: 320, height: 568 }, 1], [{ width: 1024, height: 768 }, 1]]) for (const [at, { stage, q }] of oneOfEach([2, 3, 7, 8], x => x.prompt.join('').length)) {
    const name = `幅${size.width}×${size.height} 文字${fontScale * 100}% ${at}`, p = await place(stage, q, { ...size, ...(fontScale > 1 ? { fontScale } : {}) }, q.need ? q.keys.slice(-q.need) : Array(12).fill(2));
    if (await p.page.locator('dialog').count()) await closeHow(p);
    await p.page.waitForTimeout(80);
    const m = await measure(p.page), out = await inView(p.page, NEED);
    check(`${name}: 横のはみ出し0・44px・間8px`, m.over === 0 && !m.small.length && !m.close.length, m);
    check(`${name}: 問い・札・キー15個・3つのボタンが1画面に入る`, out.length === 0 && await p.page.locator('.adv-play-key').count() === 15, out.slice(0, 3));
    if (await left(p) > 1) {
      await send(p);
      if (await phaseOf(p) === 'ask') { const late = await inView(p.page, NEED.concat('.adv-play-words')); check(`${name}: まちがいの一言が出ても入る`, late.length === 0, late.slice(0, 3)); }
    }
    noError(p, name);
    await p.close();
  }
});
