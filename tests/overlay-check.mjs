// 国の地図の遊び方の全部 × 場面の、画面の機械の確かめ。core の表（MODE_TABLE）から回すので、遊べる国や遊び方を足すと、見る物も自動で増える。
//   node tests/overlay-check.mjs
// 遊べる組: 登場・途中（1問目）・クリア・失敗が、エラーなしで出て、遊び方の名前・相手の名前・決まりの文が空でない事。
// 地図: 遊べる組の全部で、閉じた記録と開いた記録の両方で開き、鍵の印・鍵の文・押した時の文・開いている面の数。
// えらぶ窓: 4つの国 × 記録の形で、並ぶ行・鍵・開く条件の文・★の数。切り替えた先の地図の中身。地図の頭の高さが、遊び方の数や名前で変わらない事。
// 立ち位置: 地図の「いまここ」と次に押すマス。1面ずつ開く遊び方は開いているいちばん先、全部の面が開いた裏（ハード）は未クリアのいちばん小さい面。
// 札と★: 全部の面が開いた裏（ハード）で、どの面に立っても、「いまここ」の札と相棒が、ほかの面の★にかからない事。
// 折り返し: 遊び方の名前と、全部いっぱつの時のほめ言葉が、語の途中で折れない事。
// 遊べない組: その遊び方の やりかけ（後の版が作った物など）が端末にあっても、落ちずに抜けられて、記録が変わらない事。
import { createRequire } from 'node:module';
import { runChecks, switchTier, tierState } from './lib.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js'), KOTOWAZA = require('../kotowaza-data.js'), OPEN_LANDS = require('./open-lands.js');
const DAY = 86400000, NO_XP = { first: 0, retry: 0, bonus: 0, total: 0 }, PHONE = { width: 390, height: 844 }, BOSS = CORE.RULES.BOSS_STAGE, SAVE_ID = 'check';
const MODES = Object.entries(CORE.MODE_TABLE);
const PLAYABLE = MODES.flatMap(([mode, row]) => row.lands.map(land => ({ mode, land, row })));
const CLOSED = MODES.flatMap(([mode, row]) => CORE.LANDS.filter(land => !row.lands.includes(land)).map(land => ({ mode, land, row })));
const flat = text => text.replace(/\s/g, '');

/* ---------- 記録と やりかけの用意 ---------- */
// 遊べる組の全部で、ボスの前までクリアした架空の記録
function openAll() {
  const now = Date.now() - DAY;
  let s = STATE.applyEvent(STATE.newState(now, SAVE_ID), { type: 'profile', eid: 'pre', name: 'ハル', onboarded: true }, now).state;
  for (const { mode, land } of PLAYABLE) for (let stage = 1; stage < BOSS; stage++) {
    s = STATE.applyEvent(s, { type: 'runEnd', eid: `pre:${mode}:${land}:${stage}`, mode, land, stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
  }
  return s;
}
const RECORD = JSON.stringify(openAll());
// 自分のクリアでは開かない遊び方（openRule に upto がある 裏（鬼ハード））の場面だけは、開く条件の面（ハードのボスと、鬼ハードのボス）もクリアした記録で見る
function recordOf(mode) {
  const { after, at, upto } = STATE.openRule(mode) || {}, now = Date.now() - DAY;
  if (!upto) return RECORD;
  const gates = CORE.MODE_TABLE[mode].lands.flatMap(land => [[after, land, at], [upto, land, BOSS]]);
  return JSON.stringify(gates.reduce((s, [gate, land, stage]) => STATE.applyEvent(s, { type: 'runEnd', eid: `gate:${gate}:${land}`, mode: gate, land, stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state, JSON.parse(RECORD)));
}
// 「あそびかた」の窓が自動で出ないように、見た印を全部入れておく
const HOWTO = JSON.stringify(CORE.LANDS.flatMap(land => [land, ...MODES.filter(([, row]) => row.lap).map(([mode]) => `${mode}:${land}`)]));
const BASE = { adv_state_v1: RECORD, advcfg_howto: HOWTO };
const withRun = (params, run, ended) => ({
  ...BASE, adv_state_v1: recordOf(params.mode), advcfg_view: 'play',
  adv_session_v1: JSON.stringify({ saveId: SAVE_ID, data: { runId: 'kept', mode: params.mode, params, run, seq: run.results.length, tally: { held: [], xp: 0, gain: 0, quest: 0, quests: [], ms: 0, ended } } })
});
// 終わりまで進めた回。won なら全部いっぱつ、ちがえば全部 解き方を見る（いのちは使い切る）
function finished(params, won) {
  const rng = CORE.makeRng(20261230), ctx = { recent: [], kotowaza: KOTOWAZA };
  let run = CORE.startRun({ ...params, level: 9 });
  while (!CORE.runSummary(run).done) {
    run = CORE.runNextQuestion(run, rng, ctx);
    run = CORE.runAnswer({ ...run, play: { ...run.play, mistakes: won ? 0 : CORE.missLimit(run) } }, { solvedBy: won ? 'first' : 'shown' });
  }
  return run;
}

/* ---------- 地図の鍵 ---------- */
// 決まりから手で書いた物。製品の表から作ると、表のまちがいに気づけない
//   need 開くのに要る面 [前の遊び方, 何面まで] ／ line 地図の1行（窓の行の中も同じ文） ／ tap 鍵つきの物を押した時の文 ／ opens 開いた時に選べる面の数
const LOCKS = {
  ura: { need: ['stage', 2], line: 'ステージ2を クリアすると ハードが ひらくよ', tap: land => `ハードは ${CORE.LAND_NAMES[land]}の ステージ2を クリアすると ひらくよ`, opens: 1 },
  oni: { need: ['ura', 2], line: 'ハードの ステージ2を クリアすると 鬼ハードが ひらくよ', tap: () => '鬼ハードは ハードの ステージ2を クリアすると ひらくよ', opens: 1 },
  kami: { need: ['oni', 2], line: '神ハードは 鬼ハードの ステージ2を クリアすると ひらくよ', tap: () => '神ハードは 鬼ハードの ステージ2を クリアすると ひらくよ', opens: 1 },
  zkami: { need: ['kami', 2], line: '絶対神ハードは 神ハードの ステージ2を クリアすると ひらくよ', tap: () => '絶対神ハードは 神ハードの ステージ2を クリアすると ひらくよ', opens: 1 },
  lap2: { need: ['ura', BOSS], line: 'ハードの ボスを クリアすると 裏（ハード）が ひらくよ', tap: () => '裏（ハード）は ハードの ボスを クリアすると ひらくよ', opens: BOSS },
  lapPlain: { need: ['ura', BOSS], line: 'ハードの ボスを クリアすると 裏（ふつう）が ひらくよ', tap: () => '裏（ふつう）は ハードの ボスを クリアすると ひらくよ', opens: BOSS },
  // 2つの条件（ハードのボスと、鬼ハードの同じ面）。閉じた見本は ハードのボスの前、開いた見本は 鬼ハードを2面までクリアした所（pathTo）
  lapOni: { need: ['ura', BOSS], line: 'ハードの ボスを クリアすると 裏（鬼ハード）が ひらくよ', tap: () => '裏（鬼ハード）は ハードの ボスを クリアすると ひらくよ', opens: 2 }
};
// ハードのボスはクリアしたが、鬼ハードを まだ1面もクリアしていない時の、裏（鬼ハード）の文
const ONI_FIRST = { line: '鬼ハードの ステージ1を クリアすると 裏（鬼ハード）が ひらくよ', tap: '裏（鬼ハード）は 鬼ハードの ステージ1を クリアすると ひらくよ' };
// [遊び方, 何面まで（配列なら、その面だけ）] の順にクリアした記録。tried は、1面を1回遊んで届かなかった遊び方
function clearedUpTo(land, steps, tried) {
  const now = Date.now() - DAY;
  let s = STATE.applyEvent(STATE.newState(now, SAVE_ID), { type: 'profile', eid: 'pre', name: 'ハル', onboarded: true }, now).state;
  for (const [mode, top] of steps) for (const stage of Array.isArray(top) ? top : Array.from({ length: top }, (_, i) => i + 1)) {
    s = STATE.applyEvent(s, { type: 'runEnd', eid: `pre:${mode}:${stage}`, mode, land, stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
  }
  if (tried) s = STATE.applyEvent(s, { type: 'runEnd', eid: `try:${tried}`, mode: tried, land, stage: 1, cleared: false, stars: 0, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
  return JSON.stringify(s);
}
// 4つの国の全部の遊び方を、top 面までクリアした記録（ハードはボスまで＝裏も開く）
function openedAll(top) {
  const now = Date.now() - DAY;
  let s = STATE.applyEvent(STATE.newState(now, SAVE_ID), { type: 'profile', eid: 'pre', name: 'ハル', onboarded: true }, now).state;
  for (const { mode, land } of PLAYABLE) for (let stage = 1; stage <= (mode === 'ura' ? BOSS : top); stage++) s = STATE.applyEvent(s, { type: 'runEnd', eid: `all:${mode}:${land}:${stage}`, mode, land, stage, cleared: true, stars: 2, xp: NO_XP, firstCount: 0, comboMax: 0, ms: 1000 }, now).state;
  return JSON.stringify(s);
}
const NAMES = { stage: 'ふつう', ura: 'ハード', oni: '鬼ハード', kami: '神ハード', zkami: '絶対神ハード', lap2: '裏（ハード）', lapPlain: '裏（ふつう）', lapOni: '裏（鬼ハード）' };
// 同じ条件で開く遊び方のうち、先に並ぶ物。両方とも閉じている時、地図の1行と「うら」を押した文は、この1つの事を言う
const firstOf = mode => Object.keys(LOCKS).find(m => LOCKS[m].need.join() === LOCKS[mode].need.join());
// その遊び方より前に並ぶ遊び方を開く所まで（地図の1行は、閉じている最初の1つの事を言うため）
const needsTo = (mode, land) => Object.keys(LOCKS).slice(0, Object.keys(LOCKS).indexOf(mode)).filter(m => CORE.MODE_TABLE[m].lands.includes(land) && firstOf(m) !== firstOf(mode)).map(m => LOCKS[m].need);
// 裏（鬼ハード）は、鬼ハードでクリアした面まで開く。鬼の面は、神ハードのある国では上の道に入っている。無い国では、ここで足す
const pathTo = (mode, land) => { const steps = needsTo(mode, land); return mode === 'lapOni' && !steps.some(([m]) => m === 'oni') ? [...steps, ['oni', LOCKS.lapOni.opens]] : steps; };

await runChecks(async ({ open, check }) => {
  const noError = (p, name) => check(`${name}: ページのエラー0・外への通信0`, p.log.errors.length === 0 && p.log.outside.length === 0, p.log);
  const phase = (p, name) => p.page.waitForFunction(n => { const v = document.querySelector('.adv-view'); return v && v.dataset.phase === n; }, name, { timeout: 8000 }).then(() => true, () => false);
  const text = (p, css) => p.page.locator(css).innerText({ timeout: 3000 }).then(flat, () => '');
  // 決まりの数や名前が無いまま、文に入っていないか
  const broken = async p => (await text(p, '#adv-main')).match(/undefined|null|NaN|\[object/);

  /* 遊べる組 × 4つの場面。1面とボスで見る */
  for (const { mode, land, row } of PLAYABLE) for (const stage of [1, BOSS]) {
    const at = `${mode} ${land} ${stage}面`, params = { mode, land, stage }, onMap = mode === 'stage';
    const made = CORE.kamiRoom(mode, land, stage);   // 神・絶対神の、その国の間（ほかの遊び方は null）。相手の名前の所と、ボスのクリアの見出しには、間の名前が出る
    const rule = CORE.stageRule({ ...params, level: STATE.summary(JSON.parse(RECORD), Date.now()).level });
    const p = await open('', { ...PHONE, storage: { ...BASE, adv_state_v1: recordOf(mode) } }), { name, who } = await p.page.evaluate(m => ({ name: window.ADV_APP.tiers[m], who: window.ADV_APP.tierOf(m).who || '' }), mode);
    check(`${at}: 遊び方の名前がある・いのちで戦う遊び方には相手の名前もある`, Boolean(name) && (!row.lives || Boolean(who)), [name, who]);
    await p.page.evaluate(to => window.ADV_APP.go('play', to), params);

    // 登場（ふつうの、ボスでない面には無い）
    if (!onMap || stage === BOSS) {
      const seen = await p.page.locator('.adv-play-intro').waitFor({ timeout: 5000 }).then(() => true, () => false);
      check(`${at} 登場: 出る`, seen);
      const kicker = await text(p, '.adv-play-intro-band span >> nth=0'), foe = await text(p, '.adv-play-intro-band b >> nth=0'), line = await text(p, '.adv-play-intro > p >> nth=0');
      check(`${at} 登場: ${onMap ? '国' : '遊び方'}の名前`, kicker.includes(flat(onMap ? CORE.LAND_NAMES[land] : name)), kicker);
      check(`${at} 登場: 相手の名前`, foe.length > 0 && (!row.lives || foe === flat(made ? made.name : who)), foe);
      check(`${at} 登場: 決まりの文`, line.includes(row.lives ? `いのちは${rule.lives}こ。${rule.total}問` : `${rule.total}問中${rule.needFirst}問いっぱつ`), line);
      if (row.lap) check(`${at} 登場: 裏の しばりの文`, (await text(p, '.adv-play-intro-bind')).length > 0);
      check(`${at} 登場: 文に穴が無い`, !(await broken(p)), await broken(p));
      await p.page.keyboard.press('Enter');
    } else check(`${at} 登場: ボスでない面には無い`, await phase(p, 'ask') && await p.page.locator('.adv-play-intro').count() === 0);

    // 途中（1問目）
    check(`${at} 途中: 1問目が出る`, await phase(p, 'ask') && (await text(p, '.adv-play-steps')).includes(`1/${rule.total}問`), await text(p, '.adv-play-steps'));
    const title = await text(p, '.adv-play-head h1');
    check(`${at} 途中: 見出しに${onMap ? '国' : '遊び方'}の名前`, title.includes(flat(onMap ? CORE.LAND_NAMES[land] : name)), title);
    // はじめての「つくる」面では「？」の窓が自動で出る。出ていなければ開く
    const box = p.page.locator('dialog'), help = p.page.locator('.adv-play-help');
    if (await box.count() === 0) await help.click();
    await box.waitFor({ timeout: 4000 });
    const how = await text(p, 'dialog');
    check(`${at} 途中: 「あそびかた」に、${row.lives ? 'いのち' : 'チャンスと いっぱつの数'}の決まり`, row.lives ? how.includes(`いのちはあと${rule.lives}こ`) && how.includes(`${rule.total}問`) : /チャンスは\d回/.test(how) && how.includes(`${rule.needFirst}問いっぱつ`), how);
    check(`${at} 途中: 文に穴が無い`, !(await broken(p)) && !/undefined|null|NaN|\[object/.test(how), how);
    noError(p, `${at} 登場と途中`);
    await p.close();

    // クリアと失敗。最後の答えの後で閉じた やりかけを開くと、結果が出る
    for (const won of [true, false]) {
      const run = finished(params, won), sum = CORE.runSummary(run), scene = `${at} ${won ? 'クリア' : '失敗'}`, r = await open('', { ...PHONE, reduced: true, storage: withRun(params, run, true) });
      check(`${scene}: 結果が出る`, sum.cleared === won && await phase(r, 'result'), sum);
      const head = await text(r, '.adv-play-report h1'), lead = await text(r, '.adv-play-lead');
      check(`${scene}: 見出しと文がある`, head.length > 0 && lead.length > 0 && !(await broken(r)), [head, lead]);
      if (won && !onMap) check(`${scene}: ${made && stage === BOSS ? '間の名前' : '遊び方か相手の名前'}`, (made && stage === BOSS ? [made.name] : [name, who]).some(w => w && head.includes(flat(w))), head);
      if (!won && row.lives) check(`${scene}: あと何問か`, head.includes(`あと${rule.total}問`), head);
      check(`${scene}: ★は、クリアの時だけ`, await r.page.locator('.adv-play-stars').count() === (won ? 1 : 0));
      noError(r, scene);
      await r.close();
    }
  }

  /* 遊べる組 × 閉じた記録・開いた記録で、地図を開く */
  check('地図: 遊び方の全部に、鍵の見本がある', Object.keys(LOCKS).join() === [...new Set(PLAYABLE.map(x => x.mode))].filter(mode => mode !== 'stage').join(), Object.keys(LOCKS));
  for (const { mode, land, row } of PLAYABLE.filter(x => x.mode !== 'stage')) for (const isOpen of [false, true]) {
    const { need, opens } = LOCKS[mode], { line, tap } = LOCKS[firstOf(mode)], at = `地図 ${mode} ${land} ${isOpen ? '開' : '閉'}`, before = pathTo(mode, land);
    // 閉じた記録は、条件の1つ手前まで
    const steps = [...before, [need[0], need[1] - (isOpen ? 0 : 1)]];
    const p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo(land, steps), advcfg_tier: mode } }), words = css => p.page.locator(css).last().textContent({ timeout: 3000 }).catch(() => '');
    const shown = () => p.page.evaluate(() => document.querySelector('.adv-view').dataset.tier || 'stage'), openSquares = () => p.page.locator('.adv-square-btn[data-state="open"]').count();
    await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
    const seen = await tierState(p.page), mine = seen.list.find(x => x.mode === mode) || (row.lap ? seen.other : null);   // 閉じている裏は、反対の側にある
    check(`${at}: 落ちずに、8つのマスとボタンが出る`, await p.page.locator('.adv-square').count() === BOSS && Boolean(mine) && !(await broken(p)));
    if (isOpen) {
      check(`${at}: 鍵は無く、覚えていた遊び方のまま開く`, !mine.locked && await shown() === mode, await shown());
      check(`${at}: 選べる面の数`, await openSquares() === opens, await openSquares());
    } else {
      check(`${at}: 鍵の印が付き、覚えていた遊び方でも ふつうの地図`, mine.locked && mine.icon && await shown() === 'stage', await shown());
      check(`${at}: 地図の1行`, await words('.adv-tiers-lock') === line, await words('.adv-tiers-lock'));
      const said = await switchTier(p.page, mode);
      check(`${at}: 押すと条件を言い、地図は変わらない`, said === tap(land) && await shown() === 'stage', said);
    }
    noError(p, at);
    await p.close();
  }

  /* えらぶ窓に並ぶ物。国 × 記録の形で、行・鍵・文・★の数が決まりどおりか。決まりから手で書いた物 */
  // 並びは手で書いた物（裏は、元の遊び方の順）。どの国にあるかは open-lands.js から
  const rowsIn = order => Object.fromEntries(CORE.LANDS.map(land => [land, order.filter(mode => OPEN_LANDS[mode].includes(land))]));
  const FRONT = rowsIn(['stage', 'ura', 'oni', 'kami', 'zkami']), BACK = ['lapPlain', 'lap2', 'lapOni'], BACKS = rowsIn(BACK);
  //   steps クリアした面 ／ tried 1回遊んで届かなかった遊び方 ／ open 開いている遊び方 ／ locks いつもと違う鍵の文 {遊び方: {line 窓の行, tap 押した時}} ／ line 地図の1行（見る国だけ） ／ stars ★の数（1面で2こ。書いていない物は 0）
  const SHAPES = {
    '何もしていない': { steps: () => [], open: ['stage'], stars: {} },
    'ハードまで': { steps: () => [['stage', 2]], open: ['stage', 'ura'], stars: { stage: 4 } },
    '全部開いた': { steps: land => [['stage', 8], ['ura', 8], ['oni', 2], ['kami', 2], ['zkami', 3], ['lap2', 1], ['lapPlain', 2], ['lapOni', 1]].filter(([mode]) => OPEN_LANDS[mode].includes(land)), open: ['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2', 'lapPlain', 'lapOni'], stars: { stage: 16, ura: 16, oni: 4, kami: 4, zkami: 6, lap2: 2, lapPlain: 4, lapOni: 2 } },
    'ハードのボスまで（鬼ハードは まだ）': { steps: () => [['stage', 8], ['ura', 8]], open: ['stage', 'ura', 'oni', 'lap2', 'lapPlain'], stars: { stage: 16, ura: 16 }, locks: { lapOni: ONI_FIRST } },
    '昔の決まりで裏（ハード）が開いた': { steps: () => [['stage', 2], ['ura', 3], ['lap2', 2]], open: ['stage', 'ura', 'oni', 'lap2'], stars: { stage: 4, ura: 6, lap2: 4 }, line: land => (OPEN_LANDS.kami.includes(land) ? null : LOCKS.lapPlain.line) },
    '裏（ハード）だけ遊んだ': { steps: () => [], tried: 'lap2', open: ['stage', 'lap2'], stars: {} }
  };
  const starsIn = text => { const m = text.match(/(\d+)\/24$/); return m ? Number(m[1]) : text; };   // 数の全部を取り出す（後ろだけ見ると、16 も 6 に見える）
  for (const land of CORE.LANDS) for (const [shape, { steps, tried, open: opened, stars, line, locks = {} }] of Object.entries(SHAPES)) {
    const at = `えらぶ窓 ${land} ${shape}`, p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo(land, steps(land), tried) } });
    await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
    const rowsOk = (list, modes, now) => list.map(x => x.mode).join() === modes.join() && list.every(x => {
      const shut = !opened.includes(x.mode);
      return x.name === NAMES[x.mode] && x.locked === shut && x.current === (x.mode === now) && x.lock === (shut ? (locks[x.mode] || LOCKS[x.mode]).line : '') && (shut ? x.stars === '' && x.icon : starsIn(x.stars) === (stars[x.mode] || 0));
    });
    const front = await tierState(p.page), backShut = !opened.includes('lap2');
    if (line && line(land)) check(`${at}: 地図の1行は、残っている 裏（ふつう）の事`, front.line === line(land), front.line);
    check(`${at}: 表の行・鍵・開く条件・★の数`, front.side === 'おもて' && rowsOk(front.list, FRONT[land], 'stage'), front);
    check(`${at}: 「うら」の鍵`, front.other.name === 'うら' && front.other.locked === backShut && front.other.icon === backShut, front.other);
    for (const mode of [...FRONT[land], ...BACKS[land]].filter(m => !opened.includes(m))) {
      // 裏が1つでも開いていれば、「うら」で そこへ移り（ふつうの地図からなので、開いていれば 裏（ふつう））、閉じている裏は窓の行を押す
      const said = await switchTier(p.page, mode), viaSheet = BACK.includes(mode) && !backShut, now = await p.page.evaluate(() => document.querySelector('.adv-view').dataset.tier || 'stage');
      check(`${at}: 閉じている ${mode} は、押しても移らず、条件を言う`, said === (locks[mode] ? locks[mode].tap : LOCKS[backShut && BACK.includes(mode) ? 'lap2' : mode].tap(land)) && now === (viaSheet ? (opened.includes('lapPlain') ? 'lapPlain' : 'lap2') : 'stage'), [said, now]);
    }
    if (!backShut) {
      await switchTier(p.page, 'lap2');
      const back = await tierState(p.page);
      check(`${at}: 裏の行`, back.now === 'lap2' && back.side === 'うら' && back.other.name === 'おもて' && !back.other.locked && rowsOk(back.list, BACKS[land], 'lap2'), back);
    }
    noError(p, at);
    await p.close();
  }

  /* 切り替えた先の地図。8つの遊び方の全部へ、窓と「おもて｜うら」で行き、空・相手の絵・面の開き・★が、その遊び方の物か */
  //   [空（null は時刻の空）, 相手の絵の作り方, クリア, 開いている, とじている, ★]
  const MAPS = {
    stage: [null, () => window.ADV_ART.boss('pf', 'idle'), 3, 1, 4, 6], ura: ['yuu', () => window.ADV_ART.boss('pf', 'happy'), 8, 0, 0, 16], oni: ['oni', () => window.ADV_ART.oni({ mood: 'idle' }), 2, 1, 5, 4],
    kami: ['kami', () => window.ADV_ART.kami({ mood: 'idle' }), 4, 1, 3, 8], zkami: ['zkami', () => window.ADV_ART.kami({ mood: 'idle' }), 1, 1, 6, 2], lap2: ['lap2', () => window.ADV_ART.boss('pf', 'idle'), 5, 3, 0, 10], lapPlain: ['lap2', () => window.ADV_ART.boss('pf', 'idle'), 6, 2, 0, 12],
    lapOni: ['lap2', () => window.ADV_ART.oni({ mood: 'idle' }), 1, 1, 6, 2]
  };
  {
    const p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo('pf', [['stage', 3], ['ura', 8], ['oni', 2], ['kami', 4], ['zkami', 1], ['lap2', 5], ['lapPlain', 6], ['lapOni', 1]]) } });
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf' }));
    // どの2つの間も1回は通る順
    for (const mode of ['ura', 'oni', 'kami', 'zkami', 'lap2', 'zkami', 'stage', 'lap2', 'ura', 'kami', 'stage', 'oni', 'lap2', 'stage', 'lapPlain', 'lap2', 'lapPlain', 'lapOni', 'lap2', 'lapOni', 'oni', 'lapOni', 'stage']) {
      const [sky, foe, done, isOpen, shut, stars] = MAPS[mode], said = await switchTier(p.page, mode);
      const want = await p.page.evaluate(src => { const box = document.createElement('div'); box.innerHTML = new Function(`return (${src})()`)(); return box.innerHTML; }, String(foe));
      const got = await p.page.evaluate(() => {
        const count = s => document.querySelectorAll(`.adv-square-btn[data-state="${s}"]`).length;
        return { mode: document.querySelector('.adv-view').dataset.tier || 'stage', color: getComputedStyle(document.querySelector('.adv-view')).getPropertyValue('--adv-land').trim(), sky: document.querySelector('.adv-vista').dataset.sky, foe: document.querySelector('.adv-square-boss').innerHTML, squares: [count('done'), count('open'), count('locked')], stars: document.querySelector('.adv-head-stars').textContent };
      });
      const { foe: _, ...brief } = got;
      check(`切り替えた先 ${mode}: 空・面の開き・★`, said === '' && got.mode === mode && (sky ? got.sky === sky : ['asa', 'hiru', 'yuu', 'yoru'].includes(got.sky)) && got.squares.join() === [done, isOpen, shut].join() && starsIn(got.stars) === stars, brief);
      check(`切り替えた先 ${mode}: 相手の絵`, got.foe === want);
      if (BACK.includes(mode)) check(`切り替えた先 ${mode}: 裏の 鉄色`, got.color === '#465069', got.color);
    }
    noError(p, '切り替えた先');
    await p.close();
  }

  /* 地図の頭の高さ。遊び方の数（森は表が5つ、ほかの国は2つ）や、今の遊び方の名前の長さで変わらない */
  for (const [width, height, fontScale] of [[390, 844, 1], [375, 812, 1], [360, 780, 1], [320, 568, 1], [320, 640, 2], [820, 1180, 1]]) for (const furigana of [true, false]) {
    const at = `地図の頭の高さ 幅${width}${fontScale > 1 ? ' 文字200%' : ''} ふりがな${furigana ? 'あり' : 'なし'}`, state = JSON.parse(openedAll(6)), seen = {};
    state.settings.furigana = furigana;
    const p = await open('', { width, height, fontScale, reduced: true, storage: { ...BASE, adv_state_v1: JSON.stringify(state) } });
    for (const land of CORE.LANDS) for (const mode of [...FRONT[land], ...BACKS[land]]) {
      await p.page.evaluate(([l, m]) => { window.ADV_APP.showTier(m); window.ADV_APP.go('map', { land: l }); }, [land, mode]);
      seen[`${land}:${mode}`] = await p.page.evaluate(() => [document.querySelector('.adv-map-top'), document.querySelector('.adv-tiers-row')].map(e => Math.round(e.getBoundingClientRect().height)).join('/'));
    }
    check(`${at}: どの国・どの遊び方でも同じ`, new Set(Object.values(seen)).size === 1, seen);
    noError(p, at);
    await p.close();
  }

  /* 立ち位置。[クリアした面, 立つ面, 次に押すマス（無ければ 0）] */
  const STEP_BY_STEP = [[0, 1, 1], [3, 4, 4], [7, 8, 8], [8, 8, 0], [[5], 6, 6], [[1, 8], 8, 0]];   // 後ろの2つは、前の版の窓などが書いた、間のぬけた記録
  const ALL_OPEN = [[0, 1, 1], [3, 4, 4], [7, 8, 8], [8, 8, 0], [[1, 2, 5], 3, 3], [[8], 1, 1]];
  // 裏（鬼ハード）は、開いている面の中の、まだクリアしていない いちばん小さい面。[鬼ハードでクリアした面, クリアした面, 立つ面, 次に押すマス]
  const UP_TO = [[1, 0, 1, 1], [3, 0, 1, 1], [3, 1, 2, 2], [3, 3, 3, 0], [3, [2], 1, 1], [8, 7, 8, 8], [8, 8, 8, 0], [5, [1, 3], 2, 2]];
  const PLACES = PLAYABLE.filter(({ mode }) => mode !== 'stage').flatMap(({ mode, land }) => [
    ...(mode === 'lapOni' ? [] : BACK.includes(mode) ? ALL_OPEN : STEP_BY_STEP).map(row => ({ mode, land, steps: [...pathTo(mode, land), LOCKS[mode].need], row })),
    ...(mode === 'lap2' ? STEP_BY_STEP.slice(1, 5).map(row => ({ mode, land, steps: pathTo(mode, land), row, note: '（ハードのボスはまだ。前から遊んでいた国）' })) : [])   // 0面は、閉じている
  ]).concat(UP_TO.map(([oni, ...row]) => ({ mode: 'lapOni', land: 'pf', steps: [['stage', 2], ['ura', BOSS], ['oni', oni]], row, note: `（鬼ハード ${oni}面まで）` })));
  for (const { mode, land, steps, row: [done, stand, next], note = '' } of PLACES) {
    const at = `立ち位置 ${mode} ${land} クリア${JSON.stringify(done)}${note}`;
    const p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo(land, [...steps, [mode, done]]), advcfg_tier: mode } });
    await p.page.evaluate(l => window.ADV_APP.go('map', { land: l }), land);
    const seen = await p.page.evaluate(() => { const of = css => [...document.querySelectorAll(css)].map(x => Number(x.closest('.adv-square').dataset.stage)); return [document.querySelector('.adv-view').dataset.tier, of('.adv-here'), of('[data-next]')]; });
    check(`${at}: ${stand}面に立つ`, JSON.stringify(seen) === JSON.stringify([mode, [stand], next ? [next] : []]), seen);
    noError(p, at);
    await p.close();
  }

  /* 裏（鬼ハード）の、閉じたマスの窓。次にクリアする所（鬼ハードの同じ面）を言う。ほかの遊び方は、前のマス */
  for (const [mode, stage, want] of [['lapOni', 3, '鬼ハードの ステージ3を クリアすると ひらくよ。'], ['lapOni', BOSS, '鬼ハードの ボスを クリアすると ひらくよ。'], ['oni', 4, 'まえの マスを クリアすると ひらくよ。'], ['kami', 2, 'まえの マスを クリアすると ひらくよ。']]) {
    const at = `閉じたマス ${mode} ${stage}面`, p = await open('', { ...PHONE, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo('pf', [['stage', 2], ['ura', BOSS], ['oni', 2]]), advcfg_tier: mode } });
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf' }));
    await p.page.locator(`.adv-square[data-stage="${stage}"] button`).click();
    check(`${at}: 開く条件`, (await p.page.locator('dialog').textContent()).includes(want) && await p.page.locator('dialog .adv-btn--main').count() === 0, await p.page.locator('dialog').textContent());
    noError(p, at);
    await p.close();
  }

  /* 札と★。面が全部開いていると、上の段にも★が並ぶ。相棒は いちばん小さい姿と大きい姿で見る */
  const covered = p => p.page.evaluate(() => {
    const here = document.querySelector('.adv-here'), own = here.closest('.adv-square'), box = e => e.getBoundingClientRect();
    const parts = [here.querySelector('.adv-here-text'), ...here.querySelectorAll('svg :is(path, circle, ellipse, rect)')].filter(e => !e.closest('defs, clipPath, mask')).map(box).filter(r => r.width > 0);
    const hits = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    return [...document.querySelectorAll('.adv-square')].filter(sq => sq !== own && parts.some(r => hits(r, box(sq.querySelector('.adv-stars3'))))).map(sq => Number(sq.dataset.stage));
  });
  for (const [width, height] of [[390, 844], [390, 664], [320, 800], [320, 568]]) for (const level of [1, 40]) for (let stand = 1; stand <= BOSS; stand++) {
    const at = `札と★ 幅${width}×${height} レベル${level} ${stand}面に立つ`, state = JSON.parse(clearedUpTo('pf', [['stage', 2], ['ura', BOSS], ['lap2', stand - 1]]));
    state.xp = CORE.totalForLevel(level);
    const p = await open('', { width, height, reduced: true, storage: { ...BASE, adv_state_v1: JSON.stringify(state), advcfg_tier: 'lap2' } });
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'pf' }));
    check(`${at}: 立っている`, await p.page.locator(`.adv-square[data-stage="${stand}"] .adv-here`).count() === 1);
    const under = await covered(p);
    check(`${at}: ほかの面の★にかからない`, under.length === 0, under);
    noError(p, at);
    await p.close();
  }

  /* 折り返し。word の字が、全部同じ行にあるか（ふりがなは数えない） */
  const inOneLine = (p, css, word) => p.page.locator(css).first().evaluate((box, w) => {
    const chars = [], walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) for (let i = 0; i < walk.currentNode.length; i++) { const r = document.createRange(); r.setStart(walk.currentNode, i); r.setEnd(walk.currentNode, i + 1); chars.push([walk.currentNode.data[i], r.getBoundingClientRect().bottom]); }
    const from = chars.map(c => c[0]).join('').indexOf(w), lines = chars.slice(from, from + w.length).map(c => c[1]);
    return from >= 0 && Math.max(...lines) - Math.min(...lines) < 8;
  }, word);
  for (const { mode, land } of [{ mode: 'stage', land: 'pf' }, { mode: 'ura', land: 'pf' }, { mode: 'lap2', land: 'pf' }, { mode: 'lapPlain', land: 'pf' }]) for (const furigana of [true, false]) for (const [width, fontScale] of [[320, 1], [360, 1], [375, 1], [390, 1], [430, 1], [320, 2], [390, 2]]) {
    const params = { mode, land, stage: 2 }, state = JSON.parse(RECORD), at = `折り返し ${mode} 幅${width} 文字${fontScale}倍 ふりがな${furigana ? 'あり' : 'なし'}`;
    state.settings.furigana = furigana;
    const p = await open('', { width, height: 844, fontScale, reduced: true, storage: { ...withRun(params, finished(params, true), true), adv_state_v1: JSON.stringify(state) } });
    await phase(p, 'result');
    const name = await p.page.evaluate(m => window.ADV_APP.tiers[m], mode), line = await text(p, '.adv-play-lead');
    check(`${at}: 結果の文`, line === flat(mode === 'stage' ? 'ぜんぶ いっぱつ！ かんぺきだね' : `ぜんぶ いっぱつ！ ${name}でも かんぺきだね`), line);
    for (const word of ['いっぱつ！', 'かんぺきだね', ...(mode === 'stage' ? [] : [name])]) check(`${at}: 「${word}」が途中で折れない`, await inOneLine(p, '.adv-play-lead', word));
    check(`${at}: 横のはみ出し0`, await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    noError(p, at);
    await p.close();
  }
  for (const [width, fontScale] of [[320, 1], [360, 1], [375, 1], [390, 1], [320, 2], [390, 2]]) {
    const at = `折り返し 鍵の1行 幅${width} 文字${fontScale}倍`, p = await open('', { width, height: 844, fontScale, reduced: true, storage: { ...BASE, adv_state_v1: clearedUpTo('mul', [['stage', 2], ['ura', 3], ['oni', 2], ['kami', 2]]) } });   // 神・絶対神まで開いていて、次に開くのが裏（ハード）の記録
    await p.page.evaluate(() => window.ADV_APP.go('map', { land: 'mul' }));
    check(`${at}: 「裏（ハード）」が途中で折れない`, await inOneLine(p, '.adv-tiers-lock', '裏（ハード）'));
    check(`${at}: 横のはみ出し0`, await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    noError(p, at);
    await p.close();
  }

  /* 遊べない組の やりかけ。殻が知らない遊び方は そのままホーム、知っている遊び方の 遊べない国は「見つからなかったよ」の知らせからホームへ */
  const donor = CORE.runNextQuestion(CORE.startRun({ mode: 'ura', land: 'pf', stage: 1, level: 9 }), CORE.makeRng(3), { recent: [] });
  for (const { mode, land } of CLOSED) {
    const at = `遊べない組の やりかけ ${mode} ${land}`, params = { mode, land, stage: 1 };
    const p = await open('', { ...PHONE, reduced: true, storage: withRun(params, { ...donor, ...params }, false) });
    const view = () => p.page.evaluate(() => document.documentElement.dataset.view), known = await p.page.evaluate(m => Boolean(window.ADV_APP.tierOf(m)), mode);
    await p.page.locator('.adv-view').waitFor({ timeout: 8000 });
    check(`${at}: 戦いは始まらない`, await p.page.locator('.adv-view[data-phase]').count() === 0 && !(await broken(p)), await text(p, '#adv-main'));
    if (known) {
      check(`${at}: 知らせが出て、やりかけは残らない`, (await text(p, '#adv-main')).includes('このぼうけんは見つからなかったよ') && await p.page.evaluate(() => window.ADV_APP.session.get()) === null, await text(p, '#adv-main'));
      await p.page.getByRole('button', { name: 'ホームへ', exact: true }).click();
    }
    check(`${at}: ホームへ行く`, await view() === 'home', await view());
    check(`${at}: 記録は変わらない`, await p.page.evaluate(() => localStorage.getItem('adv_state_v1')) === recordOf(mode));
    noError(p, at);
    await p.close();
  }
});
