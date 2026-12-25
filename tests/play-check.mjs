// 戦いの画面（4つの国・ボス・解説・結果・たからばこ・ちからだめし・塔・リベンジ）の機械の確かめ。
//   node tests/play-check.mjs                 確かめだけ
//   node tests/play-check.mjs --shots <場所>   割った直後と結果の★の途中の絵も撮る
import path from 'node:path';
import { createRequire } from 'node:module';
import { runChecks, SIZES, SHORT } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js');
const SCENES = ['battle-pf', 'battle-mul', 'battle-dl', 'battle-kj', 'boss', 'explain', 'result', 'chest'];
const DAY = 86400000;
const shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const SCOLD = /ざんねん|しっぱい|ダメ/;

/* ---------- 記録の用意 ---------- */
// 案内を終えた記録に、出来事を当てて作る
// 「あそびかた」は4つの国とも見た事にしておく（はじめて出る所は、専用の場面で確かめる）
function saved(...events) {
  const now = Date.now();
  let s = STATE.newState(now - DAY, 'check');
  [{ type: 'profile', name: 'ハル', onboarded: true }, ...events].forEach((ev, i) => { s = STATE.applyEvent(s, { eid: 'pre:' + i, ...ev }, now - DAY).state; });
  return { adv_state_v1: JSON.stringify(s), advcfg_howto: JSON.stringify(CORE.LANDS) };
}
const opened = (land, stage) => ({ type: 'runEnd', mode: 'trial', land, stage, cleared: true, stars: 0, bonusXp: 0, comboMax: 0, ms: 1000 });
const xp = n => ({ type: 'runEnd', mode: 'stage', land: 'mul', stage: 1, cleared: false, stars: 0, bonusXp: n, comboMax: 0, ms: 1000 });

/* ---------- 画面の操作 ---------- */
const session = p => p.page.evaluate(() => window.ADV_APP.session.get());
const record = p => p.page.evaluate(() => JSON.parse(localStorage.getItem('adv_state_v1')));
const phase = p => p.page.evaluate(() => document.querySelector('.adv-view')?.dataset.phase || '');
const viewOf = p => p.page.evaluate(() => document.documentElement.dataset.view);
const go = (p, params) => p.page.evaluate(x => window.ADV_APP.go('play', x), params);
const waitPhase = (p, name) => p.page.waitForFunction(n => document.querySelector('.adv-view')?.dataset.phase === n, name, { timeout: 6000 });
const waitView = (p, name) => p.page.waitForFunction(n => document.documentElement.dataset.view === n, name, { timeout: 6000 });
const text = p => p.page.locator('.adv-view').innerText();
const press = (p, name) => p.page.getByRole('button', { name, exact: true }).click();
async function skipIntro(p) {
  if (await p.page.locator('.adv-play-intro').count()) await p.page.locator('.adv-play-intro').click({ force: true });
}
// 今の問題に正しく答える
async function solve(p) {
  const { run } = await session(p), { q } = run;
  if (q.land === 'pf') {
    let { rem } = run.play;
    while (rem > 1) {
      const f = CORE.smallestFactor(rem);
      if (q.keys.includes(f)) await p.page.locator(`[aria-label="${f}で わる"]`).click(); else await press(p, '素数だ！');
      rem /= f;
    }
  } else if (q.land === 'kj') {
    await p.page.locator('.adv-play-choice').nth(q.answerIndex).click();
  } else {
    for (const d of String(q.answer)) await press(p, d);
    await press(p, 'こたえる');
  }
  await waitPhase(p, 'after');
}
// 今の問題を1回まちがえる
async function slip(p) {
  const { run } = await session(p), { q } = run;
  if (q.land === 'pf') {
    const bad = q.keys.find(k => run.play.rem % k !== 0);
    if (bad) await p.page.locator(`[aria-label="${bad}で わる"]`).click(); else await press(p, '素数だ！');
  } else if (q.land === 'kj') {
    const wrong = (run.play.wrong || []).concat(q.answerIndex);
    await p.page.locator('.adv-play-choice').nth([0, 1, 2, 3].find(i => !wrong.includes(i))).click();
  } else {
    await press(p, q.answer === 1 ? '2' : '1');
    await press(p, 'こたえる');
  }
}
async function fail(p) {
  while (await phase(p) === 'ask') await slip(p);
}
async function onward(p) {
  await p.page.waitForTimeout(380);   // 出たばかりの「つぎへ」は、二度押しよけで効かない
  await p.page.locator('.adv-play-acts .adv-btn--main').click();
}
// 最後まで。how(何問目) が 'fail' を返した問題は解き方を見る、'slip' は1回まちがえてから解く
async function finish(p, how = () => 'solve') {
  await skipIntro(p);
  for (let i = 0; i < 12; i++) {
    if (await phase(p) === 'result') return i;
    const way = how(i);
    if (way === 'slip') await slip(p);
    if (way === 'fail') await fail(p); else await solve(p);
    await onward(p);
  }
  return -1;
}
async function party(p) {   // ごほうびの札を最後まで送る
  for (let i = 0, quiet = 0; i < 80 && quiet < 12; i++) {
    if (await p.page.locator('.adv-cel--big').count()) { quiet = 0; await p.page.keyboard.press('Enter'); } else quiet += 1;
    await p.page.waitForTimeout(150);
  }
}

// 答えるための全部のボタンと主ボタン
const ANSWERS = { pf: ['.adv-play-key', '.adv-play-declare'], mul: ['.adv-play-digit', '.adv-play-send'], dl: ['.adv-play-digit', '.adv-play-send'], kj: ['.adv-play-choice'] };
const ACTS = ['.adv-play-acts .adv-btn'], EXIT = ['.adv-play-go .adv-btn--main'];
const NEEDED = { 'battle-pf': ANSWERS.pf, 'battle-mul': ANSWERS.mul, 'battle-dl': ANSWERS.dl, 'battle-kj': ANSWERS.kj, boss: ANSWERS.pf, explain: ACTS, result: EXIT, chest: EXIT };
// 決まった問題から始める（answers は、もう終わった問題の結果）
const place = (p, { params, ref, q, answers = [], seed = 7, play, kira }) => p.page.evaluate(o => {
  const A = window.ADV_APP, C = window.ADV_CORE, rng = C.makeRng(o.seed), ctx = { kotowaza: typeof KOTOWAZA === 'undefined' ? [] : KOTOWAZA, recent: [] };
  let run = C.startRun(o.params);
  for (const solvedBy of o.answers) run = C.runAnswer(C.runNextQuestion(run, rng, ctx), { solvedBy });
  const quiz = o.q || (o.ref && C.questionFromRef(o.ref, rng, ctx));
  run = quiz ? { ...run, q: quiz, play: { ...(quiz.land === 'pf' ? C.pfStart(quiz) : { mistakes: 0 }), ...o.play }, kira: Boolean(o.kira) } : C.runNextQuestion(run, rng, ctx);
  const { questions, ...params } = o.params;
  A.session.set({ runId: 'x' + Math.random(), mode: params.mode, params, run, seq: run.results.length, tally: { held: [], xp: 0, ms: 0, ended: false } });
  A.go('play', { ...params, resume: true });
}, { params, ref, q, answers, seed, play, kira });

async function calmData() {
  const vm = await import('node:vm'), fs = await import('node:fs');
  return { KOTOWAZA: vm.runInNewContext(fs.readFileSync(new URL('../kotowaza-data.js', import.meta.url), 'utf8') + ';KOTOWAZA') };
}

// 円・飛ぶかけらなど、出た後に消える物が無くなるのを待つ。時間がたっても残っていれば false
const gone = (p, css) => p.page.waitForFunction(s => !document.querySelector(s), css, { timeout: 5000 }).then(() => true, () => false);

await runChecks(async ({ open, check, checkPage, shot, measure, inView, settled }) => {
  const calm = (storage, more) => open('', { reduced: true, storage, ...more });
  const noError = (p, name) => check(name + ': エラー0', p.log.errors.length === 0 && p.log.outside.length === 0, p.log);

  const fits = async (p, name, list) => { const out = await inView(p.page, list); check(name, out.length === 0, out.slice(0, 3)); };

  /* 見本の8場面 */
  for (const scene of SCENES) for (const width of SIZES) for (const theme of ['day', 'night']) for (const still of [true, false]) {
    if (!still && width !== 375) continue;
    const name = `${scene} ${width} ${theme}${still ? '' : ' 動く'}`;
    const p = await open(`#demo=${scene}${still ? '&still=1' : ''}${theme === 'night' ? '&theme=night' : ''}`, { width, height: width === 1280 ? 800 : 812, dark: theme === 'night', storage: { pf_x: '1' } });
    if (!still) {   // 経験値の数がのび終わり、出てくる動きが止まった所で測る
      const xpEnd = { result: '＋268', chest: '＋72' }[scene];
      if (xpEnd) await p.page.waitForFunction(t => document.querySelector('.adv-play-xp b').textContent === t, xpEnd, { timeout: 8000 });
      await settled(p.page, { quiet: 500 });
    }
    await checkPage(p, name);
    if (scene.startsWith('battle') && !still) {
      await solve(p);
      await p.page.locator('.adv-play-gain').waitFor({ timeout: 4000 });
      await settled(p.page, { quiet: 500 });
      check(name + ': 取れた経験値が浮く', /＋[1-9]/.test(await p.page.locator('.adv-play-gain').innerText()));
      await checkPage(p, name + ' 答えた後');
    }
    check(name + ': 場面が出ている', (await text(p)).length > 20 && await viewOf(p) === 'play');
    check(name + ': 何も保存しない', await p.page.evaluate(() => JSON.stringify(Object.entries(localStorage))) === '[["pf_x","1"]]');
    // ことわざの問いは、4つの答えのどれも目立たせない
    check(name + ': 塗りのボタンは多くて1つ', await p.page.locator('.adv-btn--main').count() === (scene === 'battle-kj' && still ? 0 : 1));
    await p.close();
  }
  for (const scene of SCENES) {
    const p = await open(`#demo=${scene}&still=1`, { width: 320, height: 640, fontScale: 2 });
    await checkPage(p, `${scene} 幅320 文字200%`);
    await p.close();
  }
  // 背の低い画面（20節 20-5）: 答える物と主ボタンが、スクロールなしで画面の中
  const { KOTOWAZA } = await calmData();
  const sizeOf = q => q.choices.reduce((n, c) => n + Math.ceil(c.length / 15), 0) + Math.ceil(q.prompt.length / 12);
  const rngK = CORE.makeRng(1), proverbs = Array.from({ length: 6000 }, (_, i) => CORE.genQuestion('kj', 1 + i % 12, rngK, { kotowaza: KOTOWAZA, recent: [] }));
  // ヒントと読みまで入れた、おおよその行の数（低い画面の確かめで、いちばん場所をとる問題から順に見るため。読みの行は 21節 21-7 で足した）
  const readings = new Map(KOTOWAZA.map(k => [k.t, k.y])), yomiLines = t => (readings.has(t) ? 1 : 0);
  const tallness = q => q.choices.reduce((n, c) => n + Math.ceil(c.length / 15) + yomiLines(c), 0) + Math.ceil(q.prompt.length / 14) + yomiLines(q.prompt) + Math.ceil(q.hint.length / 17);
  const longest = proverbs.reduce((a, b) => (sizeOf(b) > sizeOf(a) ? b : a));
  const longBoss = proverbs.filter(q => q.d >= 6 && q.d <= 8).reduce((a, b) => (sizeOf(b) > sizeOf(a) ? b : a));
  for (const size of [...SHORT, { width: 375, height: 812 }]) {
    const at = `${size.width}×${size.height}`;
    for (const scene of SCENES) {
      const p = await open(`#demo=${scene}&still=1`, size);
      await checkPage(p, `20節 ${scene} ${at}`);
      await fits(p, `20節 ${scene} ${at}: 答える物と主ボタンが画面の中`, NEEDED[scene]);
      const foe = await p.page.evaluate(() => Math.round((document.querySelector('.adv-play-foe svg') || document.querySelector('.adv-play-hero svg')).getBoundingClientRect().height));
      check(`20節 ${scene} ${at}: 生き物が小さすぎない`, foe >= 70, foe);
      if (shotDir) await shot(p, path.join(shotDir, `${size.width}x${size.height}-${scene}.png`));
      await p.close();
    }
    const p = await calm(saved(), size);
    const stage = (land, stage2) => ({ mode: 'stage', land, stage: stage2 });
    for (const [what, land, spec] of [
      ['キー15個の段', 'pf', { params: { mode: 'review', questions: [{ land: 'pf', d: 12, n: 87480 }] } }],
      ['いちばん長い ことわざ', 'kj', { params: stage('kj', 1), q: longest }],
      ['ボスの いちばん長い ことわざ', 'kj', { params: stage('kj', 8), q: longBoss }],
      ['かけ算のヒントの後', 'mul', { params: stage('mul', 3), q: { land: 'mul', d: 3, prompt: '13×12＝□', answer: 156, explain: ['13×12＝156'], hint: '13 に、12 の 一のくらいの 2 を たして 10ばい。そこへ 一のくらいどうしの かけ算を たそう' }, play: { mistakes: 1 } }],
      ['かけ算のボス', 'mul', { params: stage('mul', 8) }], ['番人の階', 'pf', { params: { mode: 'tower', floor: 5 } }]
    ]) {
      await place(p, spec);
      await fits(p, `20節 ${what} ${at}: 答える物が画面の中`, ANSWERS[land]);
      if (shotDir) await shot(p, path.join(shotDir, `${size.width}x${size.height}-worst-${what}.png`));
    }
    // 1回まちがえてヒントが出た後も、4つの答えが画面の中。問いの長い物から順に、どれをまちがえても
    for (const [what, params, pool] of [['ことわざ', stage('kj', 1), proverbs], ['ボスの ことわざ', stage('kj', 8), proverbs.filter(q => q.d >= 6 && q.d <= 8)], ['番人の ことわざ', { mode: 'tower', floor: 15 }, proverbs]]) {
      const worst = [...pool].sort((a, b) => tallness(b) - tallness(a)).slice(0, 12);
      for (const q of worst) for (const bad of [0, 1, 2, 3].filter(i => i !== q.answerIndex)) {
        await place(p, { params, q });
        const before = await inView(p.page, ANSWERS.kj);
        await p.page.locator('.adv-play-choice').nth(bad).click();
        const after = await inView(p.page, ANSWERS.kj), hint = await p.page.locator('.adv-play-talk').innerText();
        check(`20節 ${what} ${at}: ヒントの前も後も、4つの答えが画面の中（${q.t}・${bad + 1}）`, before.length === 0 && after.length === 0 && hint.includes(q.hint), { before, after, hint });
        const foe = await p.page.locator('.adv-play-foe').evaluate(f => (getComputedStyle(f).visibility === 'hidden' ? null : f.querySelector('svg').getBoundingClientRect().height));
        check(`20節 ${what} ${at}: ヒントの後の絵は、見える大きさか、出さないか（${q.t}・${bad + 1}）`, foe === null || foe >= 50, foe);
        const small = await measure(p.page);
        check(`20節 ${what} ${at}: ヒントの後も押す所44px・間8px（${q.t}・${bad + 1}）`, small.small.length === 0 && small.close.length === 0 && small.over === 0, small);
      }
      if (shotDir) await shot(p, path.join(shotDir, `${size.width}x${size.height}-hint-${what}.png`));
      await p.page.locator('.adv-play-choice').nth((await session(p)).run.q.answerIndex).click();
      check(`20節 ${what} ${at}: 答えた後は、たたんだ絵が戻る`, await p.page.evaluate(() => !document.querySelector('.adv-view').hasAttribute('data-tight')));
    }
    noError(p, `低い画面 ${at}`);
    await p.close();
  }

  /* 背の低い画面（21節 21-7）: 問いかけ・ヒントの後・解き方の後の どれでも、答えるボタンと「つぎへ」が画面の中。ふりがなは出した まま（既定） */
  {
    const TINY = { width: 320, height: 454 };   // 初代 iPhone SE で、Safari の帯が出ている時の高さ
    const lines = (s, n) => Math.ceil(s.length / n), ctx = { kotowaza: KOTOWAZA, recent: [] };
    // その遊び方が本当に出す問題の中から、いちばん場所をとる物を選ぶ
    const bulk = {
      pf: q => q.factors.length * 2 + q.keys.length, mul: q => q.prompt.length * 2 + q.hint.length / 4, dl: q => q.prompt.length * 2 + q.hint.length / 4,
      kj: tallness
    };
    const drawn = (params, land, count, keep) => {
      const rng = CORE.makeRng(21), seen = new Map();
      for (let i = 0; i < count; i++) {
        const { q } = CORE.runNextQuestion(CORE.startRun(params), rng, ctx);
        if (q.land === land) seen.set(CORE.questionKey(q) + (q.form || ''), q);
      }
      return [...seen.values()].sort((a, b) => bulk[land](b) - bulk[land](a)).slice(0, keep);
    };
    const of = (land, d, count, keep) => {
      const rng = CORE.makeRng(22), list = Array.from({ length: count }, () => CORE.genQuestion(land, d, rng, ctx));
      return list.sort((a, b) => bulk[land](b) - bulk[land](a)).slice(0, keep);
    };
    const plans = CORE.LANDS.flatMap(land => [
      ...[3, 7, 8].map(stage => [`${land} ステージ${stage}`, { mode: 'stage', land, stage }, drawn({ mode: 'stage', land, stage }, land, 400, 3)]),
      [`${land} ちからだめし`, { mode: 'trial', land, stage: 7 }, drawn({ mode: 'trial', land, stage: 7 }, land, 400, 2)],
      [`${land} たからばこ`, { mode: 'chest', land, stage: 6 }, drawn({ mode: 'chest', land, stage: 6 }, land, 400, 2)],
      ...[4, 45, 50].map(floor => [`${land} ${floor}階`, { mode: 'tower', floor }, of(land, CORE.isGuardFloor(floor) ? Math.min(12, CORE.towerD(floor) + 1) : CORE.towerD(floor), 400, 2)]),
      [`${land} リベンジ`, { mode: 'review' }, of(land, 12, 400, 3)]
    ]);
    plans.push(['pf キー15個', { mode: 'review' }, [CORE.questionFromRef({ land: 'pf', d: 12, n: 87480 }, CORE.makeRng(1), ctx)]]);
    plans.push(['kj 長い順150問', { mode: 'stage', land: 'kj', stage: 1 }, [...proverbs].sort((a, b) => tallness(b) - tallness(a)).filter((q, i, all) => all.findIndex(x => x.t === q.t && x.form === q.form) === i).slice(0, 150)]);
    for (const size of [TINY, SHORT[1], SHORT[0]]) {
      const at = `${size.width}×${size.height}`, p = await calm(saved(), size);
      for (const [name, params, list] of plans) for (const q of list) {
        await place(p, { params: params.mode === 'review' ? { ...params, questions: [{ land: q.land, d: q.d }] } : params, q });
        const label = `21節 ${name} ${at}（${q.t || q.prompt || q.n}）`, answers = ANSWERS[q.land], ng = {};
        const look = async when => { const out = await inView(p.page, answers); if (out.length) ng[when] = out.slice(0, 2); };
        await look('問いかけ');
        if (q.land === 'pf') {
          await slip(p); await look('ヒントの後');
          for (let i = 1; i < q.factors.length; i++) {   // 最後の1つの前まで割る（ふくろの式が いちばん長くなる）
            const { run } = await session(p);
            await p.page.locator(`[aria-label="${CORE.smallestFactor(run.play.rem)}で わる"]`).click();
            await look(`${i}回 割った後`);
          }
          if (await phase(p) === 'ask') { await slip(p); await look('割った後のヒント'); }
        } else if (q.land === 'kj') {
          await slip(p); await look('ヒントの後');
        } else {
          await press(p, 'こたえる'); await look('空のこたえる');
          for (let i = 0; i < 7; i++) await press(p, '9');
          await look('7けた 入れた時');
          await press(p, 'こたえる'); await look('ヒントの後');
        }
        const m = await measure(p.page);
        check(`${label}: 答えるボタンが いつも画面の中`, Object.keys(ng).length === 0, ng);
        check(`${label}: ヒントの後も 押す所44px・間8px・横のはみ出し0`, m.small.length === 0 && m.close.length === 0 && m.over === 0, m);
        const foe = await p.page.evaluate(() => { const f = document.querySelector('.adv-play-foe svg'); return f.checkVisibility({ visibilityProperty: true }) ? f.getBoundingClientRect().height : null; });
        check(`${label}: ヒントの後の絵は、見える大きさか、出さないか`, foe === null || foe >= 50, foe);
        if (q === list[0] && shotDir) await shot(p, path.join(shotDir, `low-${at}-${name}-ヒントの後.png`));
        await fail(p);
        await fits(p, `${label}: 解き方の後の「つぎへ」が画面の中`, ACTS);
        if (q === list[0] && shotDir) await shot(p, path.join(shotDir, `low-${at}-${name}-解き方.png`));
      }
      noError(p, `21節 低い画面 ${at}`);
      await p.close();
    }
  }

  // キーが15個の段・因数が8個・いちばん長い式
  for (const width of [375, 320]) for (const [land, ref] of [['pf', { land: 'pf', d: 12, n: 87480 }], ['pf', { land: 'pf', d: 12, n: 2 ** 7 * 3 * 5 }], ...[8, 10, 12].map(d => ['dl', CORE.genQuestion('dl', d, CORE.makeRng(3), { recent: [] })])]) {
    const p = await calm(saved(), { width, height: 640 });
    await p.page.evaluate(([l, r]) => {
      const q = ADV_CORE.questionFromRef(r, Math.random, {}), A = window.ADV_APP;
      const run = { ...ADV_CORE.startRun({ mode: 'review', questions: [r] }), q, play: l === 'pf' ? ADV_CORE.pfStart(q) : { mistakes: 0 } };
      A.session.set({ runId: 'x', mode: 'review', params: { mode: 'review' }, run, seq: 0, tally: { held: [], xp: 0, ms: 0, ended: false } });
      A.go('play', { mode: 'review', resume: true });
    }, [land, ref]);
    const name = `${land} ${ref.n || ref.prompt} 幅${width}`;
    await checkPage(p, name);
    await fail(p);
    await checkPage(p, name + ' 解き方');
    check(name + ': 解き方の行がある', await p.page.locator('.adv-play-solution li').count() >= 3);
    await p.close();
  }

  // いちばん長いことわざを解いた後（図鑑に入った札・メダル・ことわざの札）
  for (const width of [375, 320]) for (const fontScale of [1, 2]) {
    const p = await calm(saved(), { width, height: 640, fontScale });
    const t = await p.page.evaluate(() => {
      const A = window.ADV_APP, C = window.ADV_CORE, rng = C.makeRng(5), ctx = { kotowaza: KOTOWAZA };
      const long = KOTOWAZA.reduce((a, b) => (b.t.length > a.t.length ? b : a)).t;
      let q = null;
      for (let i = 0; i < 20000 && !(q && q.t === long); i++) q = C.genQuestion('kj', 1 + i % 12, rng, { recent: [], ...ctx });
      const run = { ...C.startRun({ mode: 'stage', land: 'kj', stage: 1 }), q, play: { mistakes: 0 } };
      A.session.set({ runId: 'x', mode: 'stage', params: { mode: 'stage', land: 'kj', stage: 1 }, run, seq: 0, tally: { held: [], xp: 0, ms: 0, ended: false } });
      A.go('play', { mode: 'stage', land: 'kj', stage: 1, resume: true });
      return q.t === long ? long : '';
    });
    const name = `長いことわざ（${t.length}字） 幅${width} 文字${fontScale * 100}%`;
    check(name + ': 用意できた', t.length > 12);
    await checkPage(p, name);
    await solve(p);
    check(name + ': 図鑑の札が出る', (await p.page.locator('.adv-play-lights').innerText()).includes(t));
    await checkPage(p, name + ' 答えた後');
    if (shotDir) await shot(p, path.join(shotDir, `long-${width}-${fontScale}.png`));
    await p.close();
  }

  /* 4つの国のステージ1を最後まで */
  for (const land of ['pf', 'mul', 'dl', 'kj']) {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land, stage: 1 });
    const asked = await finish(p), total = land === 'kj' ? 8 : 6;
    const s = await record(p), st = s.lands[land].stages[1];
    check(`${land}: 最後まで解ける`, asked === total, asked);
    check(`${land}: ★3・次が開く・たからばこ`, st.stars === 3 && st.clears === 1 && st.chest === 'ready' && s.lands[land].open === 2, st);
    // いっぱつ12点にコンボのおまけ（3問目から2・5問目から4）を足した数と、クリアの30。クエストの分は、その日の中身で変わる
    const least = total * 12 + 2 * 2 + (total - 4) * 4 + 30;
    // キラの生き物（20回に1回）は その1問の経験値が2倍になるので、出た時は下回らない事だけを見る
    const kira = Object.values(s.primes).some(x => x.kira);
    check(`${land}: 経験値`, s.xp >= least && (kira || (s.xp - least) % 10 === 0), { xp: s.xp, least });
    check(`${land}: 図鑑`, land === 'kj' ? Object.keys(s.cards).length === 8 : land !== 'pf' || Object.keys(s.primes).length >= 1);
    check(`${land}: 結果の画面の経験値が記録と同じ`, (await text(p)).includes(`＋${s.xp}`), await text(p));
    check(`${land}: やりかけが消える`, await session(p) === null);
    await party(p);
    await checkPage(p, `${land} 結果`);
    await p.page.locator('.adv-play-chest').click();
    await waitPhase(p, 'ask');
    check(`${land}: たからばこの問題`, (await session(p)).mode === 'chest' && (await session(p)).run.q.d === 3);
    await finish(p);
    const after = await record(p);
    check(`${land}: たからばこが開く`, after.lands[land].stages[1].chest === 'done' && after.xp >= s.xp + 70 && /ひらいた/.test(await text(p)), after.xp - s.xp);
    noError(p, `${land} 通し`);
    await p.close();
  }

  /* まちがえる道 */
  for (const land of ['pf', 'mul', 'dl', 'kj']) {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land, stage: 1 });
    await slip(p);
    const { run } = await session(p);
    check(`${land}: 1回まちがえるとヒント`, /おしい！/.test(await p.page.locator('.adv-play-talk').innerText()) && run.play.mistakes === 1 && await phase(p) === 'ask');
    await p.page.reload();
    await waitPhase(p, 'ask');
    const back = await session(p);
    check(`${land}: 再読み込みで同じ問題・同じミスの数`, JSON.stringify(back.run) === JSON.stringify(run), back.run);
    await fail(p);
    check(`${land}: 解き方が出る`, land === 'kj' ? await p.page.locator('.adv-play-card').count() === 1 : await p.page.locator('.adv-play-solution li').count() >= 2);
    const s = await record(p);
    check(`${land}: リベンジに入る`, s.review.length === 1 && s.review[0].land === land && s.xp === 0 /* 20節 */,
      s.review);
    check(`${land}: 責めない文`, !SCOLD.test(await text(p)));
    await onward(p);
    await slip(p); await solve(p); await onward(p);
    const eased = await session(p);
    check(`${land}: 2問まよった後は ヒントつき`, eased.run.eased === true && (await text(p)).includes('ヒントつき') && (await p.page.locator('.adv-play-talk').innerText()).includes('ヒント'));
    noError(p, `${land} まちがい`);
    await p.close();
  }

  /* 連打・空のこたえる・二重の記録・答えた直後の再読み込み */
  {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    await press(p, 'こたえる');
    check('空の「こたえる」はまちがいにしない', (await session(p)).run.play.mistakes === 0 && await phase(p) === 'ask');
    const { run, runId } = await session(p);
    for (const d of String(run.q.answer)) await press(p, d);
    await p.page.evaluate(() => { const b = document.querySelector('.adv-play-send'); b.click(); b.click(); b.click(); });
    check('「こたえる」の連打でも1回だけ', (await record(p)).xp === 12 && (await session(p)).run.results.length === 1);
    await p.page.evaluate(id => window.ADV_APP.commit({ type: 'answer', eid: id + ':1', mode: 'stage', land: 'mul', d: 1, solvedBy: 'first', xp: 12, combo: 1 }), runId);
    check('同じ答えを2回送っても増えない', (await record(p)).xp === 12);
    await p.page.evaluate(() => { const b = document.querySelector('.adv-play-acts .adv-btn--main'); b.click(); b.click(); });
    check('出たばかりの「つぎへ」は効かない', await phase(p) === 'after');
    await p.page.reload();
    await waitPhase(p, 'ask');
    check('答えた後の再読み込みは次の問題へ', (await session(p)).run.results.length === 1 && (await record(p)).xp === 12);
    // 最後の答えの後、結果を見る前に閉じる
    for (let i = 0; i < 4; i++) { await solve(p); await onward(p); }
    await solve(p);
    const xpBefore = (await record(p)).xp;
    check('最後の答えでクリアが記録に入る', (await record(p)).lands.mul.stages[1].clears === 1);
    await p.page.reload();
    await waitPhase(p, 'result');
    check('結果の前に再読み込みしても、結果が出て二重に入らない', (await record(p)).xp === xpBefore && (await record(p)).lands.mul.stages[1].clears === 1 && (await text(p)).includes(`＋${xpBefore}`), await text(p));
    noError(p, '連打');
    await p.close();
  }

  /* ボス */
  for (const land of ['pf', 'mul', 'kj']) {
    const p = await open('', { storage: saved(opened(land, 8)) });   // 登場の演出も見るので、動きは止めない
    await go(p, { mode: 'stage', land, stage: 8 });
    check(`${land} ボス: 登場の札`, await p.page.locator('.adv-play-intro').count() === 1);
    await p.page.keyboard.press('Enter');
    check(`${land} ボス: Enter でとばせる`, await p.page.locator('.adv-play-intro').count() === 0 && (await session(p)).run.play.mistakes === 0);
    const asked = await finish(p, i => (i === 1 ? 'fail' : i === 3 ? 'slip' : 'solve'));
    const st = (await record(p)).lands[land].stages[8];
    check(`${land} ボス: 10問でクリア`, asked === 10 && st.clears === 1 && st.stars === 2, { asked, st });
    noError(p, `${land} ボス`);
    await p.close();
  }
  {
    const p = await calm(saved(opened('dl', 8)));
    await go(p, { mode: 'stage', land: 'dl', stage: 8 });
    await fail(p);
    check('ボス: まもりが1枚われる', await p.page.locator('.adv-play-shields i[data-broken]').count() === 1);
    await onward(p);
    const more = await finish(p, () => 'fail');
    const s = await record(p), words = await text(p);
    check('ボス: 3枚で逃げられる・責めない文', more === 2 && s.lands.dl.stages[8].clears === 0 && s.xp === 0 /* 20節 */ && !/＋0/.test(words) && /にげていった/.test(words) && !SCOLD.test(words), words);
    await party(p);
    await press(p, 'もういちど ちょうせん');
    await waitPhase(p, 'ask');
    check('ボス: もういちど ちょうせん できる', (await session(p)).run.results.length === 0 && (await session(p)).run.stage === 8);
    noError(p, 'ボスに逃げられる');
    await p.close();
  }

  /* 塔・ちからだめし・リベンジ */
  {
    const p = await calm(saved(xp(300)));
    await go(p, { mode: 'tower' });
    check('塔: 5問で終わる', await finish(p, i => (i < 2 ? 'fail' : 'solve')) === 5);
    check('塔: 3問いっぱつで次の階へ', (await record(p)).tower.floor === 2 && (await record(p)).tower.best === 1);
    await party(p);
    await press(p, 'つぎの かいへ');
    await waitPhase(p, 'ask');
    check('塔: 2階が始まる', (await session(p)).run.floor === 2);
    await finish(p, () => 'fail');
    check('塔: 足りない時は同じ階', (await record(p)).tower.floor === 2 && /もういちど/.test(await text(p)) && !SCOLD.test(await text(p)));
    noError(p, '塔');
    await p.close();
    const n = await calm(saved(xp(300)), { block: ['kotowaza-data.js'] });
    await go(n, { mode: 'tower' });
    check('ことわざが無い塔も5問', await finish(n) === 5 && !(await record(n)).stats.kj[1]);
    await n.page.evaluate(() => window.ADV_APP.go('home'));
    await go(n, { mode: 'stage', land: 'kj', stage: 1 });
    check('ことわざが無い里は始まらない', /いまは あそべません/.test(await text(n)) && await session(n) === null);
    noError(n, 'ことわざが無い');
    await n.close();
  }
  {
    const p = await calm(saved(xp(120)));
    await go(p, { mode: 'trial', land: 'pf', stage: 4 });
    await finish(p, i => (i === 1 ? 'slip' : 'solve'));
    check('ちからだめし: 届かない時は開かない', (await record(p)).lands.pf.open === 1 && !SCOLD.test(await text(p)));
    await party(p);
    await press(p, 'もういちど ちょうせん');
    await waitPhase(p, 'ask');
    await finish(p);
    // 20節: ステージが開いただけの知らせは、大きい札でなく小さい帯
    await p.page.locator('.adv-cel').first().waitFor({ timeout: 4000 });
    const door = await p.page.locator('.adv-cel').evaluateAll(list => list.map(x => ({ big: x.matches('.adv-cel--big'), text: x.getAttribute('aria-label') })));
    check('20節 ちからだめし: 受かって先が開く知らせ（小さい帯）', (await record(p)).lands.pf.open === 4 && door.length === 1 && !door[0].big && /ステージ4/.test(door[0].text), door);
    noError(p, 'ちからだめし');
    await p.close();
  }
  {
    // 1日目: 1問まちがえる → 翌日（時計を1日進める）: リベンジに出る
    const p = await calm(saved(), { init: () => { const real = Date.now; Date.now = () => real() + Number(sessionStorage.getItem('ahead') || 0); } });
    await go(p, { mode: 'stage', land: 'pf', stage: 1 });
    await fail(p);
    const missed = (await record(p)).review[0].q.n;
    await go(p, { mode: 'review' });
    check('リベンジ: その日のうちは出ない', /リベンジは ないよ/.test(await text(p)));
    await p.page.evaluate(ms => { sessionStorage.setItem('ahead', ms); window.ADV_APP.go('home'); }, DAY);
    await p.page.reload();
    await p.page.getByRole('button', { name: /^リベンジ/ }).click();
    await waitPhase(p, 'ask');
    check('リベンジ: 翌日に同じ問題が出る', (await session(p)).run.q.n === missed);
    await finish(p);
    check('リベンジ: 段が進む', (await record(p)).review[0].step === 1);
    noError(p, 'リベンジ');
    await p.close();
  }

  /* 途中でやめる・ブラウザの戻る・1日の上限・離れた後 */
  {
    const p = await open('', { storage: saved() });
    await p.page.getByRole('button', { name: 'ぼうけんに出る' }).click();
    await waitPhase(p, 'ask');
    check('円の切り替えが片づく', await gone(p, '.adv-iris'));
    await p.page.goBack();
    await p.page.locator('dialog').waitFor();
    await press(p, 'つづける');
    check('ブラウザの戻る→つづける', await viewOf(p) === 'play' && await phase(p) === 'ask');
    await solve(p);
    const kept = (await record(p)).xp;
    await press(p, 'やめる');
    await p.page.locator('dialog').getByRole('button', { name: 'やめる' }).click();
    await waitView(p, 'map');
    check('やめる→地図へ・経験値は残る・クリアにしない', (await record(p)).xp === kept && kept > 0 && (await record(p)).lands.pf.stages[1].clears === 0 && await session(p) === null);
    await p.page.evaluate(() => { window.ADV_APP.go('home'); window.ADV_APP.go('play', { mode: 'review' }); window.ADV_APP.go('play', { mode: 'stage', land: 'pf', stage: 1 }); });
    await solve(p);   // 粒・飛ぶかけら・遅れて出る札が残っている間に離れる
    await p.page.evaluate(() => {
      window.ADV_APP.go('map', { land: 'mul' });
      window.changes = 0;
      setTimeout(() => new MutationObserver(list => { window.changes += list.length; }).observe(document.getElementById('adv-main'), { childList: true, subtree: true, attributes: true, characterData: true }), 200);
    });
    await p.page.waitForTimeout(2200);
    check('離れた後に画面が書き換わらない', await p.page.evaluate(() => window.changes) === 0, await p.page.evaluate(() => window.changes));
    check('離れた後に残り物が無い', await p.page.locator('.adv-play-fly, .adv-iris, .adv-play-intro').count() === 0 && await p.page.evaluate(() => window.ADV_FX.status().particles) === 0);
    await p.page.evaluate(() => {
      window.ADV_APP.commit({ type: 'settings', patch: { dailyLimit: 3 } });
      for (let i = 0; i < 3; i++) window.ADV_APP.commit({ type: 'runEnd', eid: 'y' + i, mode: 'stage', land: 'pf', stage: 1, cleared: false, stars: 0, bonusXp: 0, comboMax: 0, ms: 1 });
    });
    check('1日の上限では始めない', await go(p, { mode: 'stage', land: 'pf', stage: 1 }) === false && await viewOf(p) === 'map');
    noError(p, 'やめる');
    await p.close();
  }

  /* 戦いの途中で、ほかのまどが記録をやり直した・保存がいっぱい */
  {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    const other = await p.page.context().newPage();
    await other.goto(p.page.url());
    await other.evaluate(() => window.ADV_STORE.replace({ ...window.ADV_STATE.newState(Date.now(), 'x'), onboarded: true }, Date.now(), 'reset'));
    await waitView(p, 'home');
    check('ほかのまどのやり直し: ホームへ・前の答えは入らない', (await record(p)).xp === 0 && await session(p) === null);
    noError(p, 'ほかのまど');
    await other.close();
    await p.close();
    const f = await calm(saved());
    await f.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('いっぱい', 'QuotaExceededError'); }; });
    await go(f, { mode: 'stage', land: 'mul', stage: 1 });
    const answers = [];
    for (let i = 0; i < 6; i++) {   // やりかけも書けないので、答えは画面の式から計算する
      const [x, y] = (await f.page.locator('.adv-play-eq').innerText()).match(/\d+/g).map(Number);
      for (const d of String(x * y)) await press(f, d);
      await press(f, 'こたえる');
      answers.push(await phase(f));
      await onward(f);
    }
    check('保存がいっぱい: 帯を出して最後まで遊べる', answers.every(x => x === 'after') && await phase(f) === 'result' && await f.page.locator('.adv-band').count() === 1);
    noError(f, '保存がいっぱい');
    await f.close();
  }

  /* もうすこし！（20節 20-1） */
  for (const [answers, line, pips] of [
    [['first', 'shown', 'first', 'retry', 'shown'], 'いっぱつ あと 1問で クリア', 2],
    [['first', 'first', 'first', 'shown', 'shown'], 'とき方を 見る 問題が あと 1問 へると クリア', 3]
  ]) for (const width of [375, 320, 1280]) {
    const p = await calm(saved(), { width, height: width === 1280 ? 800 : 667 });
    await place(p, { params: { mode: 'stage', land: 'mul', stage: 1 }, answers });
    await fail(p);
    await onward(p);
    const words = await text(p), name = `20節 もうすこし（いっぱつ${pips}） ${width}`;
    check(`${name}: 文`, words.includes('もうすこし！') && words.includes(line) && !/あと 0問|＋0/.test(words) && !SCOLD.test(words), words);
    check(`${name}: 丸の数`, await p.page.locator('.adv-play-report .adv-play-need i').count() === 3 && await p.page.locator('.adv-play-report .adv-play-need [data-is="on"]').count() === pips);
    const shown = answers.filter(x => x === 'shown').length + 1;
    check(`${name}: 解き方を見た問題を見直せる`, await p.page.locator('.adv-play-look details').count() === shown && /＝\d+$/.test((await p.page.locator('.adv-play-look summary').first().innerText()).trim()));
    const cheer = await p.page.evaluate(() => { const c = document.querySelector('.adv-play-cheer').getBoundingClientRect(), v = document.querySelector('.adv-play-scene').getBoundingClientRect(); return { w: c.width, h: c.height, in: c.left >= v.left && c.right <= v.right && c.top >= v.top && c.bottom <= v.bottom }; });
    check(`${name}: はげましの ふきだしが絵の中・★は出さない`, cheer.in && cheer.w > 120 && cheer.h < 150 && await p.page.locator('.adv-play-stars').count() === 0, cheer);
    await party(p);
    await p.page.locator('.adv-play-look summary').first().click();
    check(`${name}: 開くと解き方`, await p.page.locator('.adv-play-look li li').first().isVisible());
    check(`${name}: 主は もういちど・副は ちずへ`, await p.page.locator('.adv-play-go .adv-btn--main').innerText() === 'もういちど' && await p.page.locator('.adv-play-exits').innerText() === 'ちずへ');
    await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));   // 主ボタンが下に貼り付いていない所で、間を測る
    await checkPage(p, name);
    if (shotDir) { await p.page.evaluate(() => scrollTo(0, 0)); await shot(p, path.join(shotDir, `almost-${pips}-${width}.png`)); }
    await press(p, 'もういちど');
    await waitPhase(p, 'ask');
    check(`${name}: 次の段は開かず、もういちど始まる`, (await record(p)).lands.mul.open === 1 && (await session(p)).run.results.length === 0);
    noError(p, name);
    await p.close();
  }
  {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    await finish(p, () => 'fail');
    check('20節 全問 解き方を見た時: 経験値の行を出さない', await p.page.locator('.adv-play-xp').count() === 0 && (await record(p)).xp === 0, await text(p));
    await p.close();
  }

  /* 塔の番人・とびのぼり（20節 20-2） */
  {
    const { TOWER_GUARD_EVERY, TOWER_GUARD_PASS, TOWER_QUESTIONS } = CORE.RULES;
    const high = { ...saved(xp(300), { type: 'runEnd', mode: 'tower', floor: TOWER_GUARD_EVERY - 1, cleared: true, climb: 1, stars: 0, bonusXp: 0, comboMax: 0, ms: 1 }) };
    const p = await open('', { storage: high });
    await go(p, { mode: 'tower', floor: TOWER_GUARD_EVERY });
    check('20節 番人: 登場の演出と決まり', (await p.page.locator('.adv-play-intro').innerText()).includes(`${TOWER_QUESTIONS}問中 ${TOWER_GUARD_PASS}問 いっぱつで とおれる`), await text(p));
    await settled(p.page, { in: '.adv-play-intro' });
    if (shotDir) await shot(p, path.join(shotDir, 'guard-intro.png'));
    check('20節 番人: 要る数の丸が出ている', await p.page.locator('.adv-play-boss .adv-play-need i').count() === TOWER_GUARD_PASS);
    await finish(p, i => (i < 2 ? 'slip' : 'solve'));
    check('20節 番人: いっぱつ3問では とおれない', (await record(p)).tower.floor === TOWER_GUARD_EVERY && (await text(p)).includes('いっぱつ あと 1問'), await text(p));
    if (shotDir) { await settled(p.page, { quiet: 500 }); await shot(p, path.join(shotDir, 'guard-again.png')); }
    await party(p);
    await press(p, 'もういちど ちょうせん');
    await p.page.locator('.adv-play-intro').waitFor();
    await finish(p, i => (i < 1 ? 'slip' : 'solve'));
    check('20節 番人: いっぱつ4問で とおれる', (await record(p)).tower.floor === TOWER_GUARD_EVERY + 1 && (await text(p)).includes('番人に かった！'), await text(p));
    noError(p, '番人');
    await p.close();
  }
  for (const size of [SHORT[1], { width: 375, height: 812 }, { width: 1280, height: 800 }]) {
    const p = await open('', { storage: saved(xp(300)), ...size });
    await go(p, { mode: 'tower', floor: 1 });
    const from = (await session(p)).run.floor;
    await finish(p);
    const words = await text(p), to = (await record(p)).tower.floor;
    check(`20節 とびのぼり ${size.width}: 2かい とびこえた`, words.includes('2かい とびこえた！') && to === from + 2 && await p.page.locator('.adv-play-stair').count() === 3, { words, from, to });
    if (shotDir) { await p.page.waitForTimeout(1000); await shot(p, path.join(shotDir, `climb-${size.width}-mid.png`)); }
    await settled(p.page, { in: '.adv-play-stairs' });   // とびのぼって、着くまで
    const box = await p.page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), a = r('.adv-play-stairs .adv-play-hero'), b = r('.adv-play-stair:nth-child(3)'), c = r('.adv-play-scene'); return { side: Math.abs(a.left + a.width / 2 - b.left - b.width / 2), foot: a.bottom - b.top, head: a.top - c.top }; });
    check(`20節 とびのぼり ${size.width}: 相棒が着いた段の上に立つ`, box.side < 12 && box.foot > -4 && box.foot < 14 && box.head >= 0, box);
    if (shotDir) await shot(p, path.join(shotDir, `climb-${size.width}.png`));
    noError(p, 'とびのぼり');
    await p.close();
  }

  /* あそびかた（20節 20-5） */
  {
    const fresh = () => { const { advcfg_howto, ...rest } = saved(); return rest; };
    const p = await open('', { storage: fresh(), ...SHORT[1] });
    for (const land of CORE.LANDS) {
      await go(p, { mode: 'stage', land, stage: 1 });
      const box = p.page.locator('dialog');
      await box.waitFor({ timeout: 4000 });
      const words = await box.innerText();
      check(`20節 あそびかた ${land}: 1問目の前に出る`, words.includes(CORE.LAND_NAMES[land].slice(0, 2)) && words.includes(`チャンスは ${CORE.MISS_LIMIT[land]}回`) && (await session(p)).run.results.length === 0, words);
      if (land === 'pf') check('20節 あそびかた pf: 素数の意味', words.includes('1と じぶんでしか われない数') && words.includes('もう われなければ「素数だ！」') && await box.locator('ruby').count() >= 3, words);
      await settled(p.page, { in: 'dialog' });
      await fits(p, `20節 あそびかた ${land}: 低い画面でも ボタンまで見える`, ['dialog', 'dialog h2', 'dialog li', 'dialog .adv-btn--main']);
      const over = await box.evaluate(x => x.scrollHeight - x.clientHeight);
      check(`20節 あそびかた ${land}: 窓の中でスクロールしない`, over <= 0, over);
      await checkPage(p, `あそびかた ${land}`);
      if (shotDir) await shot(p, path.join(shotDir, `howto-${land}.png`));
      await press(p, 'わかった');
      await box.waitFor({ state: 'detached' });
      await solve(p); await onward(p);
      await p.page.waitForTimeout(700);
      check(`20節 あそびかた ${land}: 2問目からは出ない`, await box.count() === 0);
      await p.page.getByRole('button', { name: 'あそびかた' }).click();
      check(`20節 あそびかた ${land}: ？ でいつでも`, await box.count() === 1);
      await press(p, 'わかった');
    }
    check('20節 あそびかた: 置くのは国の名前だけ', await p.page.evaluate(() => localStorage.getItem('advcfg_howto')) === JSON.stringify(CORE.LANDS), await p.page.evaluate(() => localStorage.getItem('advcfg_howto')));
    // 答えた後（次の問題が無い間）に押しても開ける
    await solve(p);
    await p.page.getByRole('button', { name: 'あそびかた' }).click();
    await press(p, 'わかった');
    noError(p, 'あそびかた');
    await p.close();
    const n = await calm({ ...fresh(), advcfg_howto: '{"こわれた"' });
    await n.page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'advcfg_howto') throw new DOMException('いっぱい', 'QuotaExceededError'); return real.call(this, k, v); }; });
    await go(n, { mode: 'stage', land: 'mul', stage: 1 });
    await n.page.locator('dialog').waitFor();
    await press(n, 'わかった');
    await go(n, { mode: 'stage', land: 'mul', stage: 1 });
    await n.page.waitForTimeout(400);
    check('20節 あそびかた: 読めない・書けない端末でも、開いている間は1回だけ', await n.page.locator('dialog').count() === 0);
    noError(n, 'あそびかた（書けない）');
    await n.close();
  }
  // おうちの方へ の「やり直し」の後は、次の子にも はじめての国で もういちど出る
  {
    const p = await calm(saved(xp(300))), how = () => p.page.evaluate(() => localStorage.getItem('advcfg_howto')), box = p.page.locator('dialog');
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    await solve(p); await onward(p); await solve(p);
    check('20節 やり直しの前: 見た国では出ない', await box.count() === 0 && await how() === JSON.stringify(CORE.LANDS));
    await p.page.evaluate(() => { window.ADV_APP.session.clear(); window.ADV_APP.go('parent'); });
    await press(p, 'やり直しに進む');
    await box.getByRole('button', { name: 'つぎへ' }).click();
    await p.page.locator('#adv-dialog-input').fill('やり直す');
    await box.getByRole('button', { name: 'さいしょから やり直す' }).click();
    await waitView(p, 'onboard');
    check('20節 やり直し: 「あそびかた」を見た印が消える', await how() === null, await how());
    await p.page.evaluate(() => { window.ADV_APP.commit({ type: 'profile', name: 'アキ', onboarded: true }); });
    await go(p, { mode: 'stage', land: 'pf', stage: 1 });
    await box.waitFor({ timeout: 4000 });
    check('20節 やり直しの後: はじめての国で、あそびかたが また出る', (await box.innerText()).includes('1と じぶんでしか われない数'));
    await press(p, 'わかった');
    await p.page.waitForFunction(() => localStorage.getItem('advcfg_howto') !== null, null, { timeout: 3000 });
    check('20節 やり直しの後: 新しく見た国だけを覚える', await how() === '["pf"]', await how());
    noError(p, 'やり直しの後');
    await p.close();
  }

  /* 新しい見た目を、幅320・文字200%・よるでも */
  {
    const storage = saved(xp(300), { type: 'settings', patch: { sky: 'night' } });
    const p = await open('', { storage, width: 320, height: 640, fontScale: 2, dark: true, reduced: true });
    const look = async name => { await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await checkPage(p, `20節 ${name} 幅320 文字200% よる`); await p.page.evaluate(() => scrollTo(0, 0)); if (shotDir) await shot(p, path.join(shotDir, `big-${name}.png`)); };
    await place(p, { params: { mode: 'stage', land: 'mul', stage: 1 }, answers: ['first', 'shown', 'first', 'retry', 'shown'] });
    await fail(p); await onward(p); await party(p);
    await p.page.evaluate(() => scrollTo(0, 0));
    const cheer = await p.page.evaluate(() => { const c = document.querySelector('.adv-play-cheer').getBoundingClientRect(), v = document.querySelector('.adv-play-scene').getBoundingClientRect(); return { w: Math.round(c.width), top: Math.round(c.top - v.top), bottom: Math.round(v.bottom - c.bottom) }; });
    check('20節 もうすこし 文字200%: ふきだしが つぶれない・切れない', cheer.w > 130 && cheer.top >= 0 && cheer.bottom >= 0, cheer);
    await look('もうすこし');
    await place(p, { params: { mode: 'tower', floor: 5 } });
    await look('番人の札');
    for (const land of CORE.LANDS) {
      await place(p, { params: { mode: 'stage', land, stage: 1 } });
      await p.page.getByRole('button', { name: 'あそびかた' }).click();
      const over = await p.page.locator('dialog').evaluate(x => x.scrollWidth - x.clientWidth);
      check(`20節 あそびかた ${land} 文字200%: 横にはみ出さない`, over <= 0, over);
      await p.page.locator('dialog').evaluate(x => x.scrollTo(0, 0));
      await look(`あそびかた-${land}`);
      await press(p, 'わかった');
    }
    await place(p, { params: { mode: 'tower', floor: 1 }, answers: Array(4).fill('first') });
    await solve(p); await onward(p); await party(p);
    await p.page.evaluate(() => scrollTo(0, 0));
    await look('とびのぼり');
    noError(p, '文字200%');
    await p.close();
  }
  // 里のヒントは、ことばの中の「里」などに ちがう読みを付けない
  {
    const p = await calm(saved());
    await place(p, { params: { mode: 'stage', land: 'kj', stage: 1 } });
    await slip(p);
    check('里のヒントに ふりがなを付けない', await p.page.locator('.adv-play-words p ruby').count() === 0);
    await p.close();
  }

  /* 正解の式（21節の前の見直し D3）: × が入る・後ろに立つボスの絵に重ならない。式は、どの幅でも絵の枠の中 */
  for (const size of [{ width: 320, height: 454 }, ...SHORT, { width: 375, height: 812 }, { width: 1280, height: 800 }]) for (const [what, params, n] of [
    ['ふつう', { mode: 'stage', land: 'pf', stage: 2 }, 10], ['ボス', { mode: 'stage', land: 'pf', stage: 8 }, 2310], ['ボス', { mode: 'stage', land: 'pf', stage: 8 }, 2760],
    ['ボス', { mode: 'stage', land: 'pf', stage: 8 }, 640], ['番人', { mode: 'tower', floor: 5 }, 2760]
  ]) {
    const p = await open('', { storage: saved(), ...size });
    await place(p, { params, q: CORE.questionFromRef({ land: 'pf', d: 8, n }, CORE.makeRng(1), {}) });
    await solve(p);
    await p.page.locator('.adv-play-gain').waitFor();
    await settled(p.page, { quiet: 500 });
    const { run } = await session(p), { factors } = run.results[0].q;
    const m = await p.page.evaluate(() => {
      const r = s => { const e = document.querySelector(s); return e && e.checkVisibility({ visibilityProperty: true }) ? e.getBoundingClientRect() : null; };
      const f = r('.adv-play-trophy b'), b = r('.adv-play-behind svg'), v = r('.adv-play-scene'), g = r('.adv-play-gain'), bar = r('.adv-play-boss');
      return {
        text: [...document.querySelectorAll('.adv-play-trophy b > span')].map(x => [...x.childNodes].filter(t => t.nodeType === 3).map(t => t.textContent).join('')).join('|'), over: b && Math.round(b.bottom - f.top), boss: b && Math.round(b.height),
        in: f.left >= v.left && f.right <= v.right && f.top >= v.top && g.bottom <= v.bottom + 1, bar: bar && Math.round((b || f).top - bar.bottom), kasanari: Math.round(g.top - f.bottom)
      };
    });
    const name = `正解の式 ${what} ${n} ${size.width}×${size.height}`;
    check(`${name}: かけらの間に × がある`, m.text === `${n}＝|` + '|×'.repeat(factors.length - 1), m);
    check(`${name}: ボスの絵・札・けいけんち と重ならず、枠の中`, (m.over === null || m.over <= 0) && (m.bar === null || m.bar >= 0) && m.in && m.kasanari >= 0, m);
    await fits(p, `${name}: 「つぎへ」が画面の中`, ACTS);
    if (shotDir) await shot(p, path.join(shotDir, `formula-${what}-${n}-${size.width}x${size.height}.png`));
    noError(p, name);
    await p.close();
  }

  /* ことわざの読み（21節 21-7） */
  for (const furigana of [true, false]) for (const [width, fontScale, dark = false] of [[375, 1], [375, 1, true], [320, 1], [320, 2]]) {
    const p = await calm(saved({ type: 'settings', patch: { furigana } }), { width, fontScale, dark });
    for (const form of ['m2t', 't2m', 'blank', 'sim', 'opp']) {
      const q = proverbs.find(x => x.form === form), name = `21節 ことわざの読み ${form} 幅${width} 文字${fontScale * 100}% ふりがな${furigana ? 'あり' : 'なし'}${dark ? ' よる' : ''}`;
      await place(p, { params: { mode: 'stage', land: 'kj', stage: 1 }, q });
      const got = await p.page.evaluate(() => {
        const behind = e => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (!/^(transparent|rgba\(.*, 0\))$/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
        const ink = e => { const s = getComputedStyle(e); return { y: e.dataset.yomi, px: parseFloat(s.fontSize), drawn: getComputedStyle(e, '::before').content.includes(e.dataset.yomi), color: s.color, back: behind(e), h: e.getBoundingClientRect().height, hidden: e.getAttribute('aria-hidden') }; };
        const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(x => x / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        const all = [...document.querySelectorAll('.adv-play-yomi')], ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        return { word: [...document.querySelectorAll('.adv-play-word .adv-play-yomi')].map(ink), choices: [...document.querySelectorAll('.adv-play-choice')].map(b => { const e = b.querySelector('.adv-play-yomi'); return e ? ink(e) : null; }), ratio: all.map(e => ratio(lum(behind(e)), lum(getComputedStyle(e).color))), night: lum(behind(document.querySelector('.adv-play-word'))) < 0.2, text: document.querySelector('.adv-play-word').textContent, list: [...document.querySelectorAll('.adv-play-choice > span:last-child')].map(x => x.textContent) };
      });
      const want = t => (furigana && readings.get(t)) || null, all = [...got.word, ...got.choices.filter(Boolean)];
      check(`${name}: 問題の読み`, (got.word[0] ? got.word[0].y : null) === want(q.prompt), got.word);
      check(`${name}: 4つの答えの読み`, JSON.stringify(got.choices.map(c => c && c.y)) === JSON.stringify(q.choices.map(want)), got.choices);
      check(`${name}: 字は 12〜13px（文字200%では その倍）・地との差 4.5 以上・読み上げに入らない`, all.every(x => x.drawn && x.px >= 12 * fontScale && x.px <= 13 * fontScale && x.h > 0 && x.hidden === 'true') && got.ratio.every(x => x >= 4.5) && got.night === dark, { all, r: got.ratio });
      check(`${name}: 文そのものは変わらない`, got.text === q.prompt && JSON.stringify(got.list) === JSON.stringify(q.choices), got);
      await checkPage(p, name);
      if (shotDir) await shot(p, path.join(shotDir, `yomi-${form}-${width}-${fontScale}-${furigana ? 'on' : 'off'}${dark ? '-dark' : ''}.png`));
    }
    noError(p, '読み');
    await p.close();
  }

  /* 文字200% で、見出しと答えの文が語の途中・1字で折れない。Chrome だけの折り方に頼らず、文節で折る指定がある事と、出た行の両方を見る */
  {
    const p = await calm(saved(), { width: 320, height: 640, fontScale: 2 }), rowsOf = css => p.page.evaluate(s => [...document.querySelectorAll(s)].map(e => {
      const rows = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) for (let i = 0; i < t.length; i++) {
        const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1);
        const b = r.getBoundingClientRect(), row = rows[rows.length - 1];
        if (row && Math.abs(row.top - b.top) < b.height * 0.6) row.text += t.data[i]; else rows.push({ top: b.top, text: t.data[i] });
      }
      return rows.map(x => x.text.trim()).filter(Boolean);
    }), css);
    for (const width of [320, 375]) {
      await p.page.setViewportSize({ width, height: 640 });
      for (const land of CORE.LANDS) {
        await place(p, { params: { mode: 'stage', land, stage: 8 } });
        const rows = (await rowsOf('.adv-play-head h1'))[0];
        check(`見出し ${land} 幅${width} 文字200%: 国の名前が途中で折れない`, rows.join('|').replace('|ボス', '').replace(' ボス', '') === CORE.LAND_NAMES[land], rows);
        const over = await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check(`見出し ${land} 幅${width} 文字200%: 横にはみ出さない`, over <= 0, over);
        if (shotDir) await shot(p, path.join(shotDir, `head-${land}-${width}-200.png`));
      }
      const bad = [];
      let many = 0;
      for (const q of proverbs.slice(0, 60)) {
        await place(p, { params: { mode: 'stage', land: 'kj', stage: 1 }, q });
        for (const rows of await rowsOf('.adv-play-choice > span:last-child')) { many += 1; if (rows.length > 1 && rows.some(r => r.length === 1 || /^[、。」っゃゅょー]/.test(r))) bad.push(rows); }
        const cut = await p.page.evaluate(() => { const c = document.querySelector('.adv-play-choice'); return getComputedStyle(c).wordBreak; });
        if (cut !== 'keep-all') bad.push(cut);
      }
      check(`ことわざの答え 幅${width} 文字200%: 1字だけの行・小さい字で始まる行が無い（${many}の文）`, bad.length === 0, bad.slice(0, 6));
      if (shotDir) await shot(p, path.join(shotDir, `choices-${width}-200.png`));
    }
    noError(p, '文字200% の折り所');
    await p.close();
  }

  /* あそびかた（21節 21-7）: 素数の説明・お手本の絵・語の途中で折れない */
  for (const [width, height, fontScale] of [[320, 454, 1], [320, 568, 1], [375, 667, 1], [320, 640, 2]]) {
    const p = await calm(saved(), { width, height, fontScale }), name = `21節 あそびかた ${width}×${height} 文字${fontScale * 100}%`;
    await place(p, { params: { mode: 'stage', land: 'pf', stage: 1 } });
    await p.page.getByRole('button', { name: 'あそびかた' }).click();
    const m = await p.page.evaluate(() => {
      const box = document.querySelector('.adv-play-how-what p'), bits = [...box.querySelectorAll('.adv-play-how-say > span')], px = e => parseFloat(getComputedStyle(e).fontSize), row = document.querySelector('.adv-play-how-row');
      const tops = [...row.querySelectorAll('.adv-play-how-foe, .adv-play-how-cut')].map(e => { const r = e.getBoundingClientRect(); return { x: r.left, mid: r.top + r.height / 2, right: r.right }; });
      return {
        text: box.textContent, cut: bits.filter(s => s.getClientRects().length !== 1 || s.scrollWidth > box.clientWidth + 1).map(s => s.textContent), numbers: [...row.querySelectorAll('.adv-play-how-foe b')].map(e => [e.textContent, px(e)]),
        ops: [...row.querySelectorAll('.adv-play-how-cut b')].map(e => [e.textContent.slice(0, 1), px(e), e.querySelectorAll('svg').length]), arrows: row.querySelectorAll('.adv-play-how-cut > i').length,
        inLine: tops.every((t, i) => !i || (t.x >= tops[i - 1].right - 1 && Math.abs(t.mid - tops[0].mid) < 30)), over: document.querySelector('dialog').scrollWidth - document.querySelector('dialog').clientWidth
      };
    });
    check(`${name}: 素数の説明`, m.text.includes('2いじょうで、1と じぶんでしか われない数。1は 素数じゃないよ'), m.text);
    check(`${name}: 語の途中で折れない`, m.cut.length === 0 && m.over <= 0, m);
    check(`${name}: お手本は 12 ÷2 → 6 ÷2 → 3（数は 15px 以上・横に1列）`, JSON.stringify(m.numbers.map(x => x[0])) === '["12","6","3"]' && m.ops.length === 2 && m.ops.every(x => x[0] === '÷' && x[2] === 1) && m.arrows === 2 && [...m.numbers, ...m.ops].every(x => x[1] >= 15) && m.inLine, m);
    if (fontScale === 1) await fits(p, `${name}: ボタンまで画面の中`, ['dialog h2', 'dialog .adv-btn--main']);
    if (shotDir) { await settled(p.page, { in: 'dialog' }); await shot(p, path.join(shotDir, `howto21-${width}x${height}-${fontScale}.png`)); }
    noError(p, name);
    await p.close();
  }

  /* 遊んでいる途中で Safari の帯が出入りして高さが変わっても、答えるボタンは画面の中 */
  for (const land of CORE.LANDS) {
    const p = await calm(saved(), { width: 320, height: 568 });
    await place(p, { params: { mode: 'stage', land, stage: 8 } });
    await slip(p);
    for (const height of [454, 568, 454]) {
      await p.page.setViewportSize({ width: 320, height });
      await p.page.evaluate(() => new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))));
      await fits(p, `21節 途中で高さが${height}に変わった時 ${land}: 答えるボタンが画面の中`, ANSWERS[land]);
    }
    noError(p, '高さが変わった時');
    await p.close();
  }

  /* 正解して次の問題へ進んだ後に高さが変わっても、後ろのボスは前の式の札のためによけない・消えない */
  {
    const p = await calm(saved(), { width: 375, height: 667 });
    await place(p, { params: { mode: 'stage', land: 'pf', stage: 8 } });
    const boss = () => p.page.evaluate(() => { const b = document.querySelector('.adv-play-behind svg'), r = b.getBoundingClientRect(); return { foot: document.querySelector('.adv-play-scene').dataset.foot || null, h: b.checkVisibility({ visibilityProperty: true }) ? Math.round(r.height) : 0 }; });
    await solve(p);
    await onward(p);
    await waitPhase(p, 'ask');
    const was = await boss();
    for (const height of [640, 667]) {
      await p.page.setViewportSize({ width: 375, height });
      await p.page.evaluate(() => new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))));
    }
    const now = await boss();
    check(`次の問題で高さが変わった時: 後ろのボスの大きさが元のまま（前の式の札が残らない）`, now.foot === null && now.h === was.h && now.h > 0, { was, now });
    noError(p, '次の問題で高さが変わった時');
    await p.close();
  }

  /* 炎と紙吹雪は、絵の枠の中（札の下）だけに見える。終わりと離れた後は切らない */
  for (const width of [375, 1280]) {
    const p = await open('', { storage: saved(), width, height: width === 1280 ? 800 : 667 });
    const cut = () => p.page.evaluate(() => {
      const c = document.getElementById('adv-fx'), v = document.querySelector('.adv-play-scene').getBoundingClientRect(), chips = document.querySelector('.adv-play-chips').getBoundingClientRect(), [t, r, b, l = r] = (c.style.clipPath.match(/-?[\d.]+/g) || []).map(Number);   // 左右が同じ時、ブラウザは左を省いて返す
      return { t, r: innerWidth - r, b: innerHeight - b, l, scene: [v.top, v.right, v.bottom, v.left].map(Math.round), chips: Math.round(chips.bottom), on: window.ADV_FX.status().particles };
    });
    const inside = m => m.t >= m.chips - 1 && m.t >= m.scene[0] - 1 && m.r <= m.scene[1] + 1 && m.b <= m.scene[2] + 1 && m.l >= m.scene[3] - 1 && m.b > m.t;
    await place(p, { params: { mode: 'stage', land: 'mul', stage: 1 }, answers: ['first', 'first'] });
    await solve(p);
    await p.page.waitForFunction(() => window.ADV_FX.status().particles > 40);
    const m = await cut();
    check(`炎と紙吹雪 幅${width}: 上の見出し・コンボの札・ほめ言葉・「つぎへ」には出ない`, inside(m) && m.on > 0, m);
    if (shotDir) await shot(p, path.join(shotDir, `flame-${width}.png`));
    await onward(p);
    await waitPhase(p, 'ask');
    check(`炎と紙吹雪 幅${width}: 次の問題でも枠に合う`, inside(await cut()), await cut());
    await p.page.setViewportSize({ width: width - 20, height: 700 });
    await p.page.evaluate(() => new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))));
    check(`炎と紙吹雪 幅${width}: 画面の大きさが変わっても枠に合う`, inside(await cut()), await cut());
    for (let i = 0; i < 3; i++) { await solve(p); await onward(p); }
    await waitPhase(p, 'result');
    check(`炎と紙吹雪 幅${width}: 結果の画面では切らない`, await p.page.evaluate(() => document.getElementById('adv-fx').style.clipPath) === '');
    await place(p, { params: { mode: 'stage', land: 'mul', stage: 1 } });
    await p.page.evaluate(() => { window.ADV_APP.session.clear(); window.ADV_APP.go('home'); });
    check(`炎と紙吹雪 幅${width}: 離れた後は切らない`, await p.page.evaluate(() => document.getElementById('adv-fx').style.clipPath) === '');
    noError(p, '炎');
    await p.close();
  }

  /* まちがえた時: 敵は笑わずに揺れ、相棒が はげます。動きを控える時は動かない */
  for (const reduced of [false, true]) for (const land of CORE.LANDS) {
    const p = await open('', { storage: saved(), reduced });
    await place(p, { params: { mode: 'stage', land, stage: 1 }, ...(land === 'pf' ? { ref: { land: 'pf', d: 2, n: 60 } } : {}) });
    const art = () => p.page.evaluate(() => ({ foe: document.querySelector('.adv-play-foe svg').innerHTML, buddy: document.querySelector('.adv-play-buddy').innerHTML }));
    const was = await art();
    await slip(p);
    const now = await art(), moving = await p.page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect.target && a.effect.target.closest('.adv-play-foe, .adv-play-buddy') && a.effect.getComputedTiming().endTime !== Infinity).length);
    const mouths = await p.page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = window.ADV_ART.companion(window.ADV_APP.summary().form, 'happy'); return box.querySelector('svg').innerHTML; });
    check(`まちがえた時 ${land}${reduced ? ' 動きを控える' : ''}: 敵の顔が変わり、相棒が はげます（勝ちの笑顔ではない）`, now.foe !== was.foe && now.buddy !== was.buddy && !now.buddy.includes(mouths));
    check(`まちがえた時 ${land}${reduced ? ' 動きを控える: 動き0' : ': 敵と相棒が動く'}`, reduced ? moving === 0 : moving >= 2, moving);
    if (shotDir && !reduced) { await settled(p.page, { in: '.adv-play-words' }); await shot(p, path.join(shotDir, `miss-${land}.png`)); }
    noError(p, 'まちがえた時');
    await p.close();
  }

  /* ほかのまどが先に進めた やりかけ（S1） */
  {
    const p = await calm(saved());
    await place(p, { params: { mode: 'stage', land: 'mul', stage: 1 }, answers: ['first'] });
    const mine = await session(p);
    await p.page.evaluate(b => window.ADV_APP.session.set({ ...b, seq: 3, run: { ...b.run, results: [...b.run.results, ...b.run.results, ...b.run.results] } }), mine);
    await slip(p);
    check('やりかけ: ほかのまどが先に進めた番号を、前へもどさない', (await session(p)).seq === 3 && (await session(p)).run.results.length === 3, (await session(p)).seq);
    await p.close();
    // 答えはもう記録に入っていて、やりかけだけが前の番号で残った時
    for (const [what, mark] of [['次の答え', ':2'], ['終わり', ':end']]) {
      const n = await calm(saved());
      await place(n, { params: { mode: 'stage', land: 'mul', stage: 1 }, answers: ['first'] });
      const { runId, run } = await session(n);
      await n.page.evaluate(id => window.ADV_APP.commit({ type: 'answer', eid: id, mode: 'stage', land: 'mul', d: 1, solvedBy: 'first', xp: 12, combo: 1 }), runId + mark);
      await n.page.reload();
      await waitPhase(n, 'ask');
      const box = await session(n);
      check(`やりかけ: ${what}が もう記録にある時は、新しく始める`, box.runId !== runId && box.run.results.length === 0 && run.results.length === 1, box.runId);
      await solve(n);
      check(`やりかけ: ${what}が もう記録にある時も、その後の答えが進む`, await phase(n) === 'after' && (await session(n)).run.results.length === 1);
      noError(n, 'やりかけ');
      await n.close();
    }
  }

  /* 早い「つぎへ」・記録が入れかわった直後・時計が戻った時（構造の検品） */
  for (const ms of [352, 370, 400]) {
    const p = await open('', { storage: saved() });
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    const left = await p.page.evaluate(async wait => {
      const key = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })), first = window.ADV_APP.session.get().run.q;
      for (const d of String(first.answer)) key(d);
      key('Enter');
      await new Promise(f => setTimeout(f, wait));
      document.querySelector('.adv-play-acts .adv-btn--main').click();
      const moved = document.querySelectorAll('.adv-play-eq').length;
      await new Promise(f => setTimeout(f, 900));
      return { moved, old: document.querySelectorAll('.adv-play-trophy, .adv-play-gain').length, foe: document.querySelector('.adv-play-foe').hidden };
    }, ms);
    check(`${ms}ms で「つぎへ」: 前の答えの札が残らない`, left.moved === 1 && left.old === 0 && left.foe === false, left);
    noError(p, `${ms}ms`);
    await p.close();
  }
  for (const step of ['answer', 'end']) {   // 答えの記録／終わりの記録 のどちらで入れかわりが分かっても
    const p = await calm(saved());
    await place(p, { params: { mode: 'stage', land: 'mul', stage: 1 }, answers: Array(5).fill('first') });
    await p.page.evaluate(when => {
      const swap = () => localStorage.setItem('adv_state_v1', JSON.stringify({ ...window.ADV_STATE.newState(Date.now(), 'other'), onboarded: true }));
      if (when === 'answer') { swap(); return; }
      const real = window.ADV_APP.commit;
      window.ADV_APP.commit = ev => { if (ev.type === 'runEnd') swap(); return real(ev); };
    }, step);
    const { run } = await session(p);
    for (const d of String(run.q.answer)) await press(p, d);
    await press(p, 'こたえる');
    await waitView(p, 'home');
    const s = await record(p);
    check(`最後の1問の${step}で記録が入れかわっていた: 前の記録のクリアが入らない`, s.saveId === 'other' && s.xp === 0 && s.lands.mul.stages[1].clears === 0 && await session(p) === null, s.lands.mul);
    noError(p, `入れかわり ${step}`);
    await p.close();
  }
  {
    const p = await calm(saved());
    await go(p, { mode: 'stage', land: 'mul', stage: 1 });
    const other = await p.page.context().newPage();
    await other.goto(p.page.url());
    const { runId } = await session(p);
    await other.evaluate(id => window.ADV_APP.commit({ type: 'answer', eid: id + ':1', mode: 'stage', land: 'mul', d: 1, solvedBy: 'first', xp: 12, combo: 1 }), runId);
    await solve(p).catch(() => {});
    await waitView(p, 'home');
    check('ほかのまどが先に答えていた: ホームへ・やりかけは書きかえない', (await session(p)).run.results.length === 0 && (await record(p)).xp === 12);
    noError(p, 'ほかのまどが先');
    await other.close();
    await p.close();
    const c = await calm(saved());
    await go(c, { mode: 'stage', land: 'mul', stage: 1 });
    await solve(c);
    await c.page.evaluate(() => { const real = Date.now; Date.now = () => real() - 3600000; });
    await onward(c);
    check('時計が戻っても「つぎへ」が効く', await phase(c) === 'ask');
    await c.close();
  }

  /* 開けないやりかけ・ことわざのデータが無い時のやりかけ */
  {
    const p = await calm(saved());
    for (const run of [null, { furui: 1 }]) {
      await p.page.evaluate(r => { const A = window.ADV_APP; A.go('home'); A.session.set({ runId: 'r', mode: 'stage', params: { mode: 'stage', land: 'pf', stage: 1 }, run: r, seq: 0, tally: { held: [], xp: 0, ms: 0, ended: false } }); A.go('play', { mode: 'stage', land: 'pf', stage: 1, resume: true }); }, run);
      await waitPhase(p, 'ask');
      const box = await session(p);
      check(`開けないやりかけは消して新しく始める（${JSON.stringify(run)}）`, box.runId !== 'r' && box.run.results.length === 0 && box.run.q.land === 'pf');
    }
    await p.close();
    const n = await calm(saved(), { block: ['kotowaza-data.js'] });
    const kj = { land: 'kj', d: 1, t: 'ないことわざ', form: 'm2t' }, pf = { land: 'pf', d: 2, n: 60 };
    const put = (params, questions) => n.page.evaluate(([par, qs]) => {
      const A = window.ADV_APP, run = window.ADV_CORE.startRun({ ...par, questions: qs });
      A.session.set({ runId: 'r', mode: par.mode, params: par, run, seq: 0, tally: { held: [], xp: 0, ms: 0, ended: false } });
      A.go('play', { ...par, resume: true });
    }, [params, questions]);
    await put({ mode: 'stage', land: 'kj', stage: 1 }, null);
    check('データが無い時の里のやりかけ: 案内を出す', /いまは あそべません/.test(await text(n)));
    await put({ mode: 'review' }, [pf, kj]);
    check('データが無い時の里を含むリベンジ: 案内を出す', /いまは あそべません/.test(await text(n)) && await n.page.locator('.adv-band').count() === 0);
    await put({ mode: 'review' }, [pf]);
    check('里を含まないリベンジは続けられる', await phase(n) === 'ask');
    noError(n, 'データが無い時のやりかけ');
    await n.close();
  }

  /* 結果: 先に新しいレベルを見せない・キラのまとめ */
  {
    const p = await open('', { storage: saved() });
    await place(p, { params: { mode: 'stage', land: 'pf', stage: 1 }, ref: { land: 'pf', d: 1, n: 12 }, answers: Array(5).fill('first'), kira: true });
    await solve(p); await onward(p);
    const level = () => p.page.locator('.adv-play-lv b').innerText();
    const before = await level(), bar = await p.page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.adv-xp-fill')).transform).a);
    check('結果: はじめは遊ぶ前のレベルと帯', before === '1' && bar < 0.01, { before, bar });
    check('結果: キラは素数ごとに「2の キラ ×1」', /2の キラ ×1/.test(await text(p)) && /3の キラ ×1/.test(await text(p)), await text(p));
    const now = CORE.levelFromXp((await record(p)).xp).level;
    await p.page.waitForFunction(v => document.querySelector('.adv-play-lv b').textContent === v, String(now), { timeout: 5000 });
    check('結果: 帯がのびた後でレベルが上がる・ごほうびの札はその後', now > 1 && await p.page.locator('.adv-cel').count() === 0, now);
    noError(p, '結果の順番');
    await p.close();
  }

  /* 式の折り所が、後読みを使っていた前の書き方と同じ */
  {
    const p = await calm(saved()), rng = CORE.makeRng(11), ng = [];
    const old = t => t.split(t.split('×').length > 6 ? /(?=[＝×])/ : /(?=＝)|(?<=\)|\d)(?=[＋−](?![^(]*\)))/);
    const list = [2, 4, 6, 8, 10, 12].flatMap(d => ['mul', 'dl', 'dl', 'dl'].map(land => CORE.genQuestion(land, d, rng, { recent: [] })));
    for (const q of list) {
      await place(p, { params: { mode: 'review', questions: [q] }, q });
      const got = await p.page.locator('.adv-play-eq > span').evaluateAll(x => x.map(e => e.textContent.replace('？', '□')));
      if (JSON.stringify(got) !== JSON.stringify(old(q.prompt))) ng.push([q.prompt, got]);
      const mine = await p.page.evaluate(async () => { const A = window.ADV_APP; return A.session.get().run.q.prompt; });
      if (mine !== q.prompt) ng.push(['別の問題', mine]);
    }
    for (const n of [60, 87480, 1024, 97]) {
      await place(p, { params: { mode: 'review', questions: [{ land: 'pf', d: 12, n }] } });
      await fail(p);
      const got = await p.page.locator('.adv-play-answer > span').allTextContents(), line = got.join('');
      if (JSON.stringify(got) !== JSON.stringify(old(line))) ng.push([line, got]);
    }
    check('式の折り所が前の書き方と同じ（28とおり）', ng.length === 0, ng.slice(0, 3));
    await p.close();
  }

  /* ボスの札（文字200%）: 名前が1段目・帯と盾が2段目。ボスの絵にかぶらない */
  for (const size of [{ width: 320, height: 640 }, { width: 320, height: 800 }, { width: 375, height: 812 }]) for (const fontScale of [1, 2]) {
    const p = await open('#demo=boss&still=1', { ...size, fontScale });
    const m = await p.page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect(), hp = r('.adv-play-hp'), sh = r('.adv-play-shields'), name = r('.adv-play-boss-name');
      const face = document.querySelector('.adv-play-behind .adv-eye').getBoundingClientRect();
      return { same: Math.abs(hp.top + hp.height / 2 - sh.top - sh.height / 2), under: hp.top - name.bottom, face: face.top - r('.adv-play-boss').bottom, tree: r('.adv-play-behind svg').top - r('.adv-play-boss').bottom };
    });
    check(`ボスの札 ${size.width}×${size.height} 文字${fontScale * 100}%: 帯と盾が同じ段・顔にかぶらない`, m.same < 2 && m.face > 10 && m.tree > -6 && (fontScale === 1 || m.under >= 0), m);
    if (shotDir) await shot(p, path.join(shotDir, `bossbar-${size.width}x${size.height}-${fontScale}.png`));
    await p.close();
  }

  /* キーボードだけで1つ解く（動きのある方） */
  for (const land of ['pf', 'mul', 'kj']) {
    const p = await open('', { storage: saved(), width: 1280, height: 800 });
    await go(p, { mode: 'stage', land, stage: 1 });
    const KEYS = '1234567890qwert';
    for (let i = 0; i < 10 && await phase(p) !== 'result'; i++) {
      const { run } = await session(p), { q } = run;
      if (land === 'pf') {
        for (let { rem } = run.play; rem > 1;) {
          const f = CORE.smallestFactor(rem);
          if (rem === f) { await p.page.keyboard.press('Enter'); break; }
          await p.page.keyboard.press(KEYS[q.keys.indexOf(f)]);
          rem /= f;
        }
      } else if (land === 'mul') {
        await p.page.keyboard.type('9');
        await p.page.keyboard.press('Backspace');
        await p.page.keyboard.type(String(q.answer));
        await p.page.keyboard.press('Enter');
      } else {
        await p.page.keyboard.press(String(q.answerIndex + 1));
      }
      await waitPhase(p, 'after');
      await p.page.waitForTimeout(400);
      await p.page.keyboard.press('Enter');
    }
    check(`キーボードだけ ${land}: ★3`, (await record(p)).lands[land].stages[1].stars === 3 && await phase(p) === 'result');
    await p.page.waitForTimeout(500);
    await p.page.keyboard.press('Enter');   // ★の途中で「つぎへ」→ ごほうびを見せてから次へ
    await p.page.locator('.adv-cel').first().waitFor({ timeout: 4000 });
    check(`キーボードだけ ${land}: 先に押しても ごほうびを見せる`, await phase(p) === 'result');
    await party(p);
    await waitPhase(p, 'ask');
    check(`キーボードだけ ${land}: つぎのステージへ`, (await session(p)).run.stage === 2 && (await session(p)).run.land === land);
    noError(p, `キーボード ${land}`);
    await p.close();
  }

  /* 動きの途中の絵 */
  if (shotDir) {
    const film = async (p, name, times) => {
      const from = Date.now();
      for (const ms of times) { await p.page.waitForTimeout(Math.max(0, ms - (Date.now() - from))); await shot(p, path.join(shotDir, `${name}-${ms}.png`)); }
    };
    const pf = await open('#demo=battle-pf');
    await pf.page.locator('[aria-label="3で わる"]').click();
    await film(pf, 'split', [100, 400, 1000]);
    for (const f of [2, 2, 5]) await pf.page.locator(`[aria-label="${f}で わる"]`).click();
    await film(pf, 'win', [100, 450, 800, 1400]);
    await pf.close();
    const res = await open('#demo=result');
    await film(res, 'stars', [500, 1100, 1500, 2300]);
    await res.close();
    const boss = await open('', { storage: saved(opened('mul', 8)) });
    await go(boss, { mode: 'stage', land: 'mul', stage: 8 });
    await film(boss, 'boss', [700, 1100, 1700]);
    await boss.close();
    for (const land of ['mul', 'kj']) {
      const p = await open(`#demo=battle-${land}`);
      const q = await p.page.evaluate(() => window.ADV_APP.session.get().run.q);
      if (land === 'mul') { for (const d of String(q.answer)) await press(p, d); await press(p, 'こたえる'); } else await p.page.locator('.adv-play-choice').nth(q.answerIndex).click();
      await film(p, `after-${land}`, [900]);
      await p.close();
    }
  }
});
