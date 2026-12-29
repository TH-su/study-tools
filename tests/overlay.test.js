'use strict';
// 裏の決まり（core の LAP_RULES と lapPlan。元の遊び方の決まりに、裏の決まりを重ねる）の試験。
// 直す前の版（bacab0b）は before-overlay.js が git から読む。同じ種・同じ手なら、決まり・問題・途中・まとめが1字も同じ事を見る。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip } = require('./before-overlay.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], SEEDS = Array.from({ length: 10 }, (_, i) => i + 1), CTX = { kotowaza: KOTOWAZA };
const LEVELS = [1, 10, 28, 45];   // 相棒のちからが変わる級（まもりは10から・おまけは28から・ぜんぶの経験値は40から）
const same = (a, b, why) => assert.equal(JSON.stringify(a), JSON.stringify(b), why);   // 並びまで同じ
// 遊べる国の8つの面の全部。前の版の表から回すので、国が減っても落ちる
const roomsOf = (core, modes) => modes.flatMap(mode => core.MODE_TABLE[mode].lands.flatMap(land => STAGES.map(stage => ({ mode, land, stage }))));

// 同じ種・同じ手で、2つの版を最後まで進めて比べる。返すのは今の版のまとめ
//   手は決まった割合で、いっぱつ・まちがえてから正解・解き方を見る（チャンスを使い切る）を混ぜる
function playBoth(OLD, params, seed, prepare = run => run) {
  const a = OLD.makeRng(seed), b = CORE.makeRng(seed), dice = CORE.makeRng(seed + 500), right = [1, 0.85, 0.6][seed % 3], why = `${JSON.stringify(params)} 種${seed}`;
  let x = prepare(OLD.startRun(params)), y = prepare(CORE.startRun(params));
  for (let i = 0; i < 20 && !CORE.runSummary(y).done; i++) {
    x = OLD.runNextQuestion(x, a, CTX); y = CORE.runNextQuestion(y, b, CTX);
    same([y, CORE.missLimit(y), CORE.missesLeft(y)], [x, OLD.missLimit(x), OLD.missesLeft(x)], why);
    const mistakes = dice() < right ? 0 : dice() < 0.5 ? 1 : CORE.missLimit(y);
    x = { ...x, play: { ...x.play, mistakes } }; y = { ...y, play: { ...y.play, mistakes } };
    const solvedBy = CORE.solvedByOf(y);
    same([solvedBy, CORE.missesLeft(y), CORE.runSummary(y)], [OLD.solvedByOf(x), OLD.missesLeft(x), OLD.runSummary(x)], why);
    x = OLD.runAnswer(x, { solvedBy }); y = CORE.runAnswer(y, { solvedBy });
    same([y, CORE.runSummary(y)], [x, OLD.runSummary(x)], why);
  }
  assert.ok(CORE.runSummary(y).done, why);
  return CORE.runSummary(y);
}
function compareAll(modes) {
  const OLD = before('core'), ends = {};
  for (const room of roomsOf(OLD, modes)) {
    const seen = ends[room.mode] || (ends[room.mode] = { clear: 0, out: 0, bonus: 0 }), sums = [];
    for (const level of LEVELS) same(CORE.stageRule({ ...room, level }), OLD.stageRule({ ...room, level }), JSON.stringify(room));
    for (const seed of SEEDS) {
      for (const level of LEVELS) sums.push(playBoth(OLD, { ...room, level, replayHalf: (seed + level) % 2 === 0 }, seed));
      sums.push(playBoth(OLD, room, seed, ({ perks, ...run }) => run));   // 相棒のちからを持たない、前の版で始めた回
    }
    for (const sum of sums) { seen[sum.cleared ? 'clear' : 'out'] += 1; if (sum.xp.bonus > 0) seen.bonus += 1; }
  }
  // クリアも失敗も、おまけの入る回も通っている（どちらかだけなら、比べた事にならない）
  for (const mode of modes) assert.ok(ends[mode].clear > 20 && ends[mode].out > 20 && ends[mode].bonus > 20, `${mode} ${JSON.stringify(ends[mode])}`);
}

test('前と同じ: 裏モードの4つの国の8つの面で、始める前の決まり・問題の列・途中・まとめ・おまけが、直す前と1字も同じ', { skip }, () => compareAll(['lap2']));
test('前と同じ: ほかの5つの遊び方も、遊べる国の8つの面で1字も同じ', { skip }, () => {
  compareAll(Object.keys(before('core').MODE_TABLE).filter(mode => mode !== 'lap2' && before('core').MODE_TABLE[mode].lands.length));
});
test('前と同じ: 裏の数の幅（lap2Width）と、クリアの線（lap2Line）の返りも、全部の面で同じ', { skip }, () => {
  const OLD = before('core');
  for (const stage of STAGES) {
    for (let d = 1; d <= CORE.RULES.D_MAX; d++) same(CORE.lap2Width(stage, d), OLD.lap2Width(stage, d), `${stage}面 段${d}`);
    for (const land of CORE.LANDS) for (const level of LEVELS) for (const once of [undefined, 0, 1, 2]) {
      const hard = { ...OLD.stageRule({ mode: 'ura', land, stage, level }), once };
      same(CORE.lap2Line(land, stage, hard), OLD.lap2Line(land, stage, hard), `${land} ${stage}面 級${level} ${once}`);
    }
  }
});

/* ---------- 表どうしの つなぎ ---------- */
const MODES = Object.keys(CORE.MODE_TABLE), LAPS = MODES.filter(mode => CORE.MODE_TABLE[mode].lap);
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
test('つなぎ: 遊べる国のある裏には、必ず重ねる決まりがある（8つの面の全部で始められて、しばりが付く）', () => {
  assert.ok(LAPS.length >= 5 && LAPS.includes('lap2'));
  for (const { mode, land, stage } of roomsOf(CORE, LAPS)) {
    const rule = CORE.stageRule({ mode, land, stage }), why = `${mode} ${land} ${stage}面`;
    assert.ok(rule && rule.total > 0 && rule.binds && Object.keys(rule.binds).length > 0, why);
    assert.equal(CORE.runSummary(CORE.startRun({ mode, land, stage })).total, rule.total, why);
  }
});
test('つなぎ: 遊び方ごとの決まりの表（core の PLANS）に、裏の遊び方を名前で書かない（裏は、元の遊び方に重ねて作る）', () => {
  const plans = read('adventure-core.js').match(/\n  const PLANS = \{\n([\s\S]*?)\n  \};/);
  assert.ok(plans, 'adventure-core.js の PLANS の書き方が変わった');
  const names = [...plans[1].matchAll(/(?:^ {4}|, )(\w+)(?:\(|:)/gm)].map(m => m[1]);
  assert.ok(['stage', 'ura', 'oni', 'kami', 'zkami'].every(mode => names.includes(mode)), names.join());
  assert.deepEqual(LAPS.filter(mode => new RegExp(`\\b${mode}\\b`).test(plans[1])), []);
});
test('つなぎ: 神の部品へ渡す名前（makeName）は、裏なら元の遊び方。「つくる」問題の遊び方の全部で、部品の表に行がある', () => {
  assert.deepEqual(MODES.map(CORE.makeName), ['stage', 'ura', 'oni', 'kami', 'zkami', 'ura', 'stage', 'oni', 'kami', 'zkami']);
  for (const mode of ['tower', 'review', 'constructor', '__proto__', '', undefined]) assert.equal(CORE.makeName(mode), mode);
  const tiers = read('adventure-core.js').match(/const MAKE_TIERS = (\{[\s\S]*?\n  \});/);
  assert.ok(tiers, 'adventure-core.js の MAKE_TIERS の書き方が変わった');
  const rows = Object.keys(new Function(`return ${tiers[1]};`)()), making = MODES.filter(mode => CORE.MODE_TABLE[mode].needsKami);
  assert.deepEqual(making, ['kami', 'zkami', 'lapKami', 'lapZkami']);
  for (const mode of making) {
    const name = CORE.makeName(mode);
    assert.ok(rows.includes(name) && Object.keys(KAMI.MAKE_RULES).includes(name), mode);
    for (const stage of STAGES) assert.ok(KAMI.kamiStage(stage, name).questions > 0, `${mode} ${stage}面`);
  }
});
// 「つくる」形の裏は、まだ遊べないので画面では通せない。じかに渡す所が1つでも増えたら、ここで落ちる
test('つなぎ: 神の部品と MAKE_TIERS へ、遊び方の名前をじかに渡している所が無い（全部 makeName を通す）', () => {
  const USES = [/kamiStage\([\w.]+, ([\w.(]+)/g, /MAKE_RULES\[([^\]]*)/g, /MAKE_TIERS\[([^\]]*)/g, /kamiQuestion\([^;]*?\btier: ([^,}]*)/g];
  const found = ['core', 'app', 'play', 'extra', 'state', 'speed-ui'].flatMap(name => {
    const code = read(`adventure-${name}.js`).split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n');
    // 遊び方の名前を渡していない呼び方（段を省いた kamiStage・tier の無い kamiQuestion）も、神の表に固まるので数える
    const bare = [...code.matchAll(/kamiStage\([\w.]+\)|kamiQuestion\((?![^;]*\btier:)[^;]*/g)].map(m => [name, m[0]]);
    return [...USES.flatMap(re => [...code.matchAll(re)].map(m => [name, m[1]])), ...bare];
  });
  assert.deepEqual(found.filter(([, given]) => !/^(CORE\.|C\.)?makeName\(/.test(given)), []);
  assert.deepEqual(['core', 'app', 'play'].map(name => found.filter(([at]) => at === name).length), [3, 6, 2], '数え方が、呼ぶ所の全部に当たっている');
});
test('遊べない組（表の遊べる国に無い国の全部）は、8つの面のどれも、始める前の決まりが null で、始められない', () => {
  const closed = MODES.flatMap(mode => CORE.LANDS.filter(land => !CORE.MODE_TABLE[mode].lands.includes(land)).map(land => ({ mode, land })));
  for (const mode of ['lapPlain', 'lapOni', 'lapKami', 'lapZkami', 'oni', 'kami', 'zkami']) assert.ok(closed.some(room => room.mode === mode && room.land === 'mul'), mode);
  for (const room of closed) for (const stage of STAGES) for (const level of LEVELS) {
    const params = { ...room, stage, level };
    assert.equal(CORE.stageRule(params), null, JSON.stringify(params));
    assert.throws(() => CORE.startRun(params), /始められない遊び方です/, JSON.stringify(params));
  }
});
