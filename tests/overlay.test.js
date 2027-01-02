'use strict';
// 裏の決まり（core の LAP_RULES と lapPlan。元の遊び方の決まりに、裏の決まりを重ねる）の試験。
// 直す前の版（bacab0b）は before-overlay.js が git から読む。同じ種・同じ手なら、決まり・問題・途中・まとめが1字も同じ事を見る。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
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
test('つなぎ: 遊べる国のある裏には、必ず重ねる決まりがある（8つの面の全部で始められて、しばりが付き、全部いっぱつなら最後まで進んでクリアになる）', () => {
  assert.ok(LAPS.length >= 5 && LAPS.includes('lap2'));
  for (const { mode, land, stage } of roomsOf(CORE, LAPS)) {
    const rule = CORE.stageRule({ mode, land, stage }), why = `${mode} ${land} ${stage}面`;
    assert.ok(rule && rule.total > 0 && rule.binds && Object.keys(rule.binds).length > 0, why);
    assert.equal(CORE.runSummary(CORE.startRun({ mode, land, stage })).total, rule.total, why);
    // 1問目から最後まで。重ねる決まりの行に書き忘れ（数の幅・★の数え方など）があると、ここで落ちる
    const rng = CORE.makeRng(stage);
    let run = CORE.startRun({ mode, land, stage });
    for (let i = 1; i <= rule.total; i++) {
      run = CORE.runNextQuestion(run, rng, CTX);
      assert.ok(run.q && run.q.land === land, `${why} ${i}問目が出ない`);
      run = CORE.runAnswer(run, { solvedBy: 'first' });
    }
    const { done, cleared, stars, answered } = CORE.runSummary(run);
    assert.deepEqual([done, cleared, answered], [true, true, rule.total], why);
    assert.ok(stars >= 1, `${why} ★${stars}`);
  }
});
test('つなぎ: 遊び方ごとの決まりの表（core の PLANS）に、裏の遊び方を名前で書かない（裏は、元の遊び方に重ねて作る）', () => {
  const plans = read('adventure-core.js').match(/\n  const PLANS = \{\n([\s\S]*?)\n  \};/);
  assert.ok(plans, 'adventure-core.js の PLANS の書き方が変わった');
  // 「つくる」遊び方の行は MODE_TABLE から作るので、文字でなく、出来上がった表の鍵で見る
  const source = read('adventure-core.js'), box = vm.createContext({ window: {} }), opened = source.replace('\n  function lapPlan(', '\n  window.PLAN_NAMES = Object.keys(PLANS);\n  function lapPlan(');
  assert.notEqual(opened, source, 'adventure-core.js の lapPlan の書き方が変わった');
  vm.runInContext(opened, box);
  const names = [...box.window.PLAN_NAMES];
  assert.ok(['stage', 'ura', 'oni', 'kami', 'zkami'].every(mode => names.includes(mode)), names.join());
  assert.deepEqual(names.sort(), [...MODES.filter(mode => !LAPS.includes(mode)), 'trial', 'tower', 'chest', 'review'].sort(), '裏のほかの全部の遊び方に行があり、裏の行は無い');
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
// 「つくる」形の裏は、まだ遊べないので画面では通せない。代わりに、部品ごとに2つの数を比べる
//   uses  神の部品の口と表の名前（下の7つ）が出てくる回数。どんな書き方でも数える（コメントだけの行と、MAKE_TIERS の定義は除く）
//   named そのうち、makeName を通し、国（land）も渡していると認めた形の回数。国を省くと、どの国でも森の物が出てしまう
// 合わなければ、名前をじかに渡した・段や国を省いた・別の名前に移した など、認めていない使い方がある（正しい使い方でも、新しい形なら PASSED に足す）
const NAMED = '(?:CORE\\.|C\\.)?makeName\\(', PASSED = [
  `\\b(?:kamiStage|kamiPages)\\(\\s*[\\w.]+,\\s*${NAMED}[\\w.]+\\),\\s*(?:\\w+\\.)?land\\b`, `\\bMAKE_TIERS\\[${NAMED}`, '\\bkamiBook\\([^()]*\\bland\\)',   // 書の1枚は、段を取らない
  `\\bkamiQuestion\\((?=(?:[^();]|\\([^()]*\\))*?\\bland:)(?:[^();]|\\([^()]*\\))*?\\btier:\\s*${NAMED}`   // その呼び出しの かっこの中だけを見る
].map(form => new RegExp(form, 'g'));
function countUses(source) {
  const code = source.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n').replace(/\bconst MAKE_TIERS = /, ''), count = re => [...code.matchAll(re)].length;
  return { uses: count(/\b(?:kamiStage|kamiPages|kamiBook|kamiQuestion|MAKE_RULES|LAND_RULES|MAKE_TIERS)\b/g), named: PASSED.reduce((sum, re) => sum + count(re), 0) };
}
test('つなぎ: 神の部品と MAKE_TIERS へ、遊び方の名前をじかに渡している所が無い（全部 makeName を通し、国も渡す）', () => {
  // 見るのは、神の部品そのものを除いた、冒険の部品の全部
  const parts = fs.readdirSync(path.join(__dirname, '..')).filter(file => /^adventure-.*\.js$/.test(file) && file !== 'adventure-kami.js');
  const found = Object.fromEntries(parts.map(file => [file.slice('adventure-'.length, -'.js'.length), countUses(read(file))]));
  for (const [name, { uses, named }] of Object.entries(found)) assert.equal(named, uses, `adventure-${name}.js に、makeName を通していると認められない使い方がある`);
  assert.deepEqual(['core', 'app', 'play'].map(name => found[name].uses), [3, 2, 1], '数え方が、呼ぶ所の全部に当たっている（画面は、間の名前と一言を core の kamiRoom から読むので、じかに呼ぶのは 種類の見分けと書だけ）');
});
test('つなぎ: 上の数え方は、じかに渡す書き方のどれを1つ足しても合わなくなり、makeName を通した物を足しても合ったまま', () => {
  const app = read('adventure-app.js'), core = read('adventure-core.js'), { uses, named } = countUses(app);
  const direct = [
    'KAMI.kamiStage(stage + 1, tier);', 'K.kamiStage(run.stage || 1, mode);', 'KAMI.kamiStage(Number(stage), tier);', 'KAMI.kamiStage(\n  stage,\n  tier\n);',
    'own(MAKE_TIERS, mode);', 'const { [tier]: rows } = KAMI.MAKE_RULES;',
    'KAMI.kamiStage(stage, CORE.makeName(tier));', 'KAMI.kamiPages(stage, CORE.makeName(tier));', 'KAMI.kamiPages(stage, tier, land);', 'K.kamiBook(q.kind);', 'kamiQuestion(stage, rng, { past: [], tier: makeName(mode) });', 'KAMI.MAKE_RULES[CORE.makeName(tier)];',   // 国を省いた物と、森だけの表
    'KAMI.kamiStage(stage, tier);', 'KAMI.kamiStage(stage);', 'KAMI.MAKE_RULES[tier];', 'KAMI.kamiQuestion(stage, rng, { tier });', 'KAMI.kamiQuestion(stage, rng), { tier: makeName(mode) };'
  ];
  for (const line of direct) {
    assert.deepEqual(countUses(`${app}\n${line}`), { uses: uses + 1, named }, line);
    const inCore = countUses(`${core}\n${line}`);
    assert.notEqual(inCore.named, inCore.uses, line);
  }
  for (const line of ['KAMI.kamiStage(stage, CORE.makeName(tier), land);', 'KAMI.kamiStage(\n  stage,\n  C.makeName(tier),\n  params.land\n);', 'KAMI.kamiPages(stage, CORE.makeName(tier), land);', 'K.kamiBook(q.kind, cube, false, q.land);', 'MAKE_TIERS[makeName(mode)];', 'kamiQuestion(stage, rng, { past: list.map(r => r.q), tier: makeName(mode), land: run.land });']) {
    assert.deepEqual(countUses(`${app}\n${line}`), { uses: uses + 1, named: named + 1 }, line);
  }
});
test('遊べない組（表の遊べる国に無い国の全部）は、8つの面のどれも、始める前の決まりが null で、始められない', () => {
  const closed = MODES.flatMap(mode => CORE.LANDS.filter(land => !CORE.MODE_TABLE[mode].lands.includes(land)).map(land => ({ mode, land })));
  assert.ok(closed.length > 0, '遊べない組が、表から取れている');   // いま遊べる国そのものは、slots.test.js の「いま遊べる国」が見る
  for (const room of closed) for (const stage of STAGES) for (const level of LEVELS) {
    const params = { ...room, stage, level };
    assert.equal(CORE.stageRule(params), null, JSON.stringify(params));
    assert.throws(() => CORE.startRun(params), /始められない遊び方です/, JSON.stringify(params));
  }
});
