'use strict';
// かけ算の峠（mul）・分配の塔（dl）の 神ハードと 絶対神ハードの試験。間の名前・作れる問題の全部・書・記録・前の版が記録を欠かさない事・しばりの文。
// これを足す前の版（main の 7c03de9）は before-kami-lands.js が git から読む。森の問題の列が前の版と同じ事は kami-lands.test.js、難しさの表は land-rates.mjs、画面の流れは kami-check.mjs が見る。
// 答えの検算は、出題の部品の求め方を使わず、kami-rates.mjs の解き手（think）で行う。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const { before, skip } = require('./before-kami-lands.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], LANDS = ['mul', 'dl'], TIERS = ['kami', 'zkami'];
const ROOMS = LANDS.flatMap(land => TIERS.flatMap(tier => STAGES.map(stage => ({ land, tier, stage }))));
const product = list => list.reduce((a, b) => a * b, 1), sorted = list => [...list].sort((a, b) => a - b), viaJson = v => JSON.parse(JSON.stringify(v));

/* ---------- 間 ---------- */
// 手で書いた物（製品の表から作ると、国を渡し忘れて森の物が出ていても気づけない）。[名前, 問題の数, いのち]
const NAMES = {
  'mul kami': [['かけ算合体の間', 6, 3], ['つりあいの間', 6, 3], ['平方の間', 6, 2], ['三つかけ算の間', 7, 2], ['大つりあいの間', 7, 2], ['二乗の差の間', 7, 1], ['まぜまぜの間', 8, 1], ['かけ算の神の間', 9, 1]],
  'mul zkami': [['真・かけ算合体の間', 7, 2], ['真・つりあいの間', 7, 2], ['真・平方の間', 7, 2], ['真・三つかけ算の間', 7, 1], ['真・大つりあいの間', 7, 1], ['真・二乗の差の間', 8, 1], ['真・まぜまぜの間', 8, 1], ['かけ算の絶対神の間', 9, 1]],
  'dl kami': [['くくり出しの間', 6, 3], ['まとめの間', 6, 2], ['三つくくりの間', 6, 3], ['大まとめの間', 7, 2], ['合体の間', 6, 2], ['大くくりの間', 6, 3], ['まぜまぜの間', 6, 1], ['分配の神の間', 7, 1]],
  'dl zkami': [['真・くくり出しの間', 7, 2], ['真・まとめの間', 7, 2], ['真・三つくくりの間', 7, 2], ['真・大まとめの間', 7, 1], ['真・合体の間', 8, 1], ['真・大くくりの間', 7, 2], ['真・まぜまぜの間', 8, 1], ['分配の絶対神の間', 9, 1]]
};
const KINDS = { mul: ['times', 'fill', 'square', 'fermat'], dl: ['gcd', 'bundle', 'lcm'] };
test('間: 峠と塔の、神と絶対神の 8つずつ（名前・問題の数・いのち）。名前は、神は7字・絶対神は10字まで（登場で1行に入る長さ）。絶対神は、神より問題が少なくも いのちが多くもない', () => {
  for (const { land, tier, stage } of ROOMS) {
    const { name, line, questions, lives } = CORE.kamiRoom(tier, land, stage), at = `${land} ${tier} ${stage}面`;
    assert.deepEqual([name, questions, lives], NAMES[`${land} ${tier}`][stage - 1], at);
    assert.ok(name.length <= (tier === 'kami' ? 7 : 10) && line.length > 0, `${at} ${name}`);
    const { total, lives: start } = CORE.stageRule({ mode: tier, land, stage });
    assert.deepEqual([total, start], [questions, lives], at);
    if (tier === 'zkami') { const was = CORE.kamiRoom('kami', land, stage); assert.ok(questions >= was.questions && lives <= was.lives && name !== was.name, at); }
  }
});

/* ---------- 問題 ---------- */
// 文の中の「式 ＝ 式」を計算し直す。x の入る式は、x に数を入れて比べる
const worth = (text, x) => Function(`"use strict"; return (${text.replace(/(\d)\s*([xy(])/g, '$1*$2').replace(/×/g, '*').replace(/＋/g, '+').replace(/−/g, '-').replace(/x/g, x).replace(/y/g, x + 2)})`)();
function checkSums(lines, where) {
  let n = 0;
  for (const line of lines) for (const chain of line.match(/[0-9xy()＋−×÷ ]+(?:＝[0-9xy()＋−×÷ ]+)+/g) || []) {
    const parts = chain.split('＝').map(s => s.trim()).filter(s => /[0-9]/.test(s));
    if (parts.length < 2) continue;
    for (const x of [1, 7]) { const values = parts.map(p => worth(p, x)); assert.ok(values.every(v => v === values[0]), `${where}: ${chain}`); }
    n++;
  }
  return n;
}
test('問題: 作れる全部の問題で、答えは解き手と同じ・47 までの札で12枚まで・出た素数を1枚ずつでは解けない・解き方の式が正しい。面ごとに 5000 までで、1回に出うる回数の 10倍以上', async () => {
  const { think, eachOnce } = await import('./kami-rates.mjs'), { supply } = await import('./zkami-rates.mjs');
  for (const { land, tier, stage } of ROOMS) {
    const list = supply(tier, stage, land), up = tier === 'zkami';
    assert.ok(list.reduce((n, x) => n + x.all.length, 0) <= 5000, `${land} ${tier} ${stage}面`);
    for (const { kind, form, all, most } of list) {
      const at = `${land} ${tier} ${stage}面 ${kind} ${form}`;
      assert.ok(KINDS[land].includes(kind), at);
      assert.ok(all.length >= most * 10, `${at} ${all.length}／${most}`);
      for (const q of all) {
        const key = `${at} ${KAMI.kamiKey(q)}`, answer = think(q), sent = [...answer.map(p => ({ type: 'put', p })), { type: 'send' }].reduce((r, a) => KAMI.kamiAct(q, r.play, a), { play: KAMI.kamiStart(q) });
        assert.deepEqual([q.land, q.d, q.kami, q.blind === true, q.nobook === true, q.keys.length], [land, 12, true, up, up, 15], key);
        assert.deepEqual([sent.result, sent.play.mistakes, sorted(answer)], ['solved', 0, q.answer], key);
        assert.ok(answer.length <= 12 && answer.every(p => q.keys.includes(p) && (kind === 'fermat' || p <= 47)) && product(answer) <= KAMI.KAMI_MAX_VALUE, key);
        if (kind !== 'fermat') assert.equal(KAMI.kamiCheck(q, eachOnce(q)).ok, false, `${key} 出た素数を1枚ずつ`);
        assert.ok([...q.prompt, ...q.explain].every(x => typeof x === 'string' && x && !/undefined|NaN|null/.test(x)), key);
        assert.ok(checkSums(q.explain, key) > 0, `${key} 解き方に式がある`);
      }
      assert.deepEqual(viaJson(all[0]), all[0]);
    }
  }
});
test('問題: つまらない問題を出さない（差がそのまま答えの くくり出し・約分が見えている つりあい）。塔の くくり出しは「くくる」と聞き、解き方の最後に くくった式が出る', async () => {
  const { supply } = await import('./zkami-rates.mjs'), seen = new Set();
  for (const { land, tier, stage } of ROOMS) for (const { kind, all } of supply(tier, stage, land)) for (const q of all) {
    seen.add(kind);
    if (kind === 'gcd') {
      const v = product(q.answer);
      for (const a of q.nums) for (const b of q.nums) assert.notEqual(Math.abs(a - b), v, KAMI.kamiKey(q));
      assert.ok(/くくる/.test(q.prompt[0]) && q.explain[q.explain.length - 1].includes(`＝ ${v}(`), q.prompt.join());
    }
    if (kind === 'fill') {
      for (const a of q.left) for (const c of q.right) assert.notEqual(c % a, 0, KAMI.kamiKey(q));
      assert.ok(![...q.left, ...q.right].includes(product(q.answer)), KAMI.kamiKey(q));
    }
  }
  assert.deepEqual([...seen].sort(), ['bundle', 'fermat', 'fill', 'gcd', 'lcm', 'square', 'times']);
});
test('問題: 峠と塔を先に出しても、森の問題の列は変わらない。その逆も同じ（問題の控えが国で混ざらない）', () => {
  const file = require.resolve('../adventure-kami.js'), was = require.cache[file], fresh = () => { delete require.cache[file]; return require(file); };
  const draw = (part, land) => TIERS.flatMap(tier => STAGES.flatMap(stage => { const rng = CORE.makeRng(stage), past = []; for (let i = 0; i < 6; i++) past.push(part.kamiQuestion(stage, rng, { tier, land, past })); return past; }));
  try {
    const all = ['pf', ...LANDS], first = all.map(land => JSON.stringify(draw(fresh(), land))), back = fresh(), list = [...all].reverse().map(land => JSON.stringify(draw(back, land))).reverse();
    assert.deepEqual(list, first);
    assert.equal(new Set(first).size, 3);
  } finally { require.cache[file] = was; }
});

/* ---------- ひでんの書 ---------- */
test('書: その面に出る種類の頁が、その国の言い方で出る。例の式は正しく、例と同じ問題は出ない', async () => {
  const { supply } = await import('./zkami-rates.mjs');
  const TITLES = { times: '組みかえの ひでん', fill: 'つりあいの ひでん', square: '平方の ひでん', fermat: '二乗の差の ひでん', gcd: 'くくり出しの ひでん', bundle: 'まとめの ひでん', lcm: '合体の ひでん' };
  for (const { land, tier, stage } of ROOMS) {
    const pages = KAMI.kamiPages(stage, tier, land), at = `${land} ${tier} ${stage}面`, asked = new Set(supply(tier, stage, land).flatMap(x => x.all.map(KAMI.kamiKey)));
    assert.deepEqual(pages.map(p => [p.kind, p.title]), KAMI.kamiStage(stage, tier, land).kinds.map(kind => [kind, TITLES[kind]]), at);
    for (const page of pages) { assert.ok(checkSums(page.lines, `${at} ${page.kind}`) > 0, at); for (const key of page.examples) assert.ok(!asked.has(key), `${at} ${key}`); }
  }
  assert.notEqual(KAMI.kamiBook('gcd', false, false, 'dl').title, KAMI.kamiBook('gcd').title, '森の頁は森の言い方のまま');
});

// 解いている間の「？」が出す頁。画面の kamiHow（adventure-play.js）を切り出して動かす（式を写すと、画面だけが変わった時に気づけない）
const HELP = new Function('K', 'C', 'A', 'rt', `${(fs.readFileSync(path.join(__dirname, '..', 'adventure-play.js'), 'utf8').match(/function kamiHow\([\s\S]*?\n  \}/) || ['throw new Error("adventure-play.js の kamiHow の書き方が変わった")'])[0]} return kamiHow;`)(KAMI, CORE, { bookPage: page => page }, t => t);
const helpOf = (q, stage, mode) => { const { title, body } = HELP(q, 'チャンス', 'めあて', '名前', stage, mode); assert.equal(title, body.title); return body; };
const BOOK_TIERS = TIERS.filter(tier => !CORE.stageRule({ mode: tier, land: 'pf', stage: 1 }).binds), CUBE_LINE = '3回 かけた数は、どの素数も 3の倍数こ', NEAR_LINE = 'ひいた 答えが 平方数に ならない時は、つぎの 数の 平方数で もういちど ためす';
test('「？」の書: 遊べる国の、神の全部の面・出る種類と形の全部で、始める前の窓の同じ種類の頁と同じ行（裏の名前で呼んでも同じ）', async () => {
  const { supply } = await import('./zkami-rates.mjs'), near = [];
  assert.deepEqual(BOOK_TIERS, ['kami'], '解いている間に書を読める段（絶対神は、書の行を出さない）');
  for (const tier of BOOK_TIERS) for (const land of CORE.MODE_TABLE[tier].lands) for (const stage of STAGES) for (const { kind, form, all: [q] } of supply(tier, stage, land)) {
    const at = `${land} ${tier} ${stage}面 ${kind} ${form}`, page = KAMI.kamiPages(stage, tier, land).find(p => p.kind === kind), help = helpOf(q, stage, tier);
    // ただ1つの例外: 森の神7面は、平方数と立方数の両方が出る。窓は立方数の行を出し、「？」は立方数の問題の時だけ出す（公開中からの動き。森の見え方は変えない）
    const only = at === 'pf kami 7面 square square' ? [CUBE_LINE] : [];
    assert.deepEqual([help.title, [...help.lines, ...only]], [page.title, page.lines], at);
    assert.deepEqual(helpOf(q, stage, 'lapKami'), help, `${at} 裏`);
    if (help.lines.includes(NEAR_LINE)) near.push(at);
  }
  assert.deepEqual(near, ['mul kami 8面 fermat plain'], 'つぎの平方数の行が出る所');
});
test('「？」の書: 森の神の全部の面で、行は前の版（7c03de9）の画面が出していた物と同じ', { skip }, async () => {
  const { supply } = await import('./zkami-rates.mjs'), old = before('kami');
  for (const stage of STAGES) for (const { kind, form, all: [q] } of supply('kami', stage)) {
    const was = old.kamiBook(kind, form === 'cube'), help = helpOf(q, stage, 'kami');   // 前の版の画面が していた決め方
    assert.deepEqual([help.title, help.lines], [was.title, was.lines], `${stage}面 ${kind} ${form}`);
  }
});

/* ---------- 神が開いた知らせ ---------- */
// 画面の2つの表（adventure-app.js の MAKE_TEXTS と UNLOCKS）を、ファイルから切り出して動かす。文は手で書いた物
test('知らせ: 神ハードが開いた時の文は、その国の言い方。「つくる」問題で遊べる国の全部に言い方の行があり、行の無い国でも undefined や空の文にならない', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'adventure-app.js'), 'utf8'), cut = name => text.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n  \\});`));
  const texts = cut('MAKE_TEXTS'), unlocks = cut('UNLOCKS'), makeText = text.match(/\n  (const makeText = [^\n]+)/), own = text.match(/\n  (const own = [^\n]+)/);
  assert.ok(texts && unlocks && makeText && own, 'adventure-app.js の MAKE_TEXTS・makeText・own か UNLOCKS の書き方が変わった');
  const LANDS = Object.fromEntries([...CORE.LANDS, 'nazo'].map(land => [land, { name: land }]));   // nazo は、言い方の行が まだ無い国
  const { MAKE_TEXTS, UNLOCKS } = new Function('LANDS', 'MAKE_NAMES', 'ART', `${own[1]}\nconst MAKE_TEXTS = ${texts[1]};\n${makeText[1]}\nreturn { MAKE_TEXTS, UNLOCKS: ${unlocks[1]} };`)(LANDS, { kami: '神ハード' }, { kami: () => '' });
  const lands = [...new Set(Object.values(CORE.MODE_TABLE).filter(m => m.make).flatMap(m => m.lands))], line = land => UNLOCKS.kami({ what: 'kami', land }).line;
  assert.ok(lands.length >= 3 && lands.every(land => MAKE_TEXTS[land].about), lands.join());
  assert.deepEqual(['pf', 'mul', 'dl'].map(line), [
    '素数を おいて、ぴったりの 数を つくろう。きみに できるかな？',
    '素数を おいて、かけ算を 組みなおそう。きみに できるかな？',
    '素数を おいて、くくった 数を つくろう。きみに できるかな？'
  ]);
  assert.equal(new Set(lands.map(line)).size, lands.length, '国ごとに ちがう文');
  assert.equal(line('nazo'), 'きみに できるかな？');
});

/* ---------- 1回の経験値 ---------- */
test('経験値: 全部いっぱつ・レベル99でも、1回の合計は 2000 まで（記録に入る上限で切れない）', async () => {
  const { fullXp } = await import('./land-rates.mjs');
  for (const { land, tier, stage } of ROOMS) { const v = fullXp(tier, land, stage); assert.ok(v > 0 && v <= 2000, `${land} ${tier} ${stage}面 ${v}`); }
});

/* ---------- 記録 ---------- */
const D = { tz: 540 }, T0 = '2027-01-02', at = day => Date.parse(day + 'T03:00:00Z'), MAIN = 'adv_state_v1';
let ids = 0;
const end = over => ({ type: 'runEnd', eid: 'm' + (++ids), mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 7, comboMax: 7, ms: 1000, ...over });
const answer = over => ({ type: 'answer', eid: 'm' + (++ids), d: 12, solvedBy: 'first', ...over });
const upTo = (mode, top, land) => Array.from({ length: top }, (_, i) => end({ mode, land, stage: i + 1 }));
const fresh = () => STATE.newState(at(T0), 'x', D);
const apply = (s, ev, part = STATE, deps = D) => { const r = part.applyEvent(s, ev, at(T0), deps); assert.ok(r.applied, JSON.stringify(ev)); return r; };
const runAll = (s, list) => list.reduce((x, ev) => apply(x, ev).state, s);
const toKami = land => [...upTo('stage', 2, land), ...upTo('ura', 2, land), ...upTo('oni', 2, land)];
const told = r => r.rewards.filter(x => x.type === 'unlock').map(x => [x.what, x.land, x.stage].filter(v => v !== undefined).join(' '));
test('開く面: その国の鬼の2面で神が、神の2面で絶対神が開き、知らせに国が付く。ほかの国は開かない', () => {
  for (const land of LANDS) {
    let s = runAll(fresh(), toKami(land).slice(0, -1));
    const step = ev => { const r = apply(s, ev); s = r.state; return told(r); }, open = () => TIERS.map(tier => CORE.LANDS.map(l => STATE.tierOpen(s, tier, l)).join(''));
    assert.deepEqual(open(), ['0000', '0000']);
    assert.ok(step(end({ mode: 'oni', land, stage: 2 })).includes(`kami ${land}`));
    const only = n => CORE.LANDS.map(l => (l === land ? n : 0)).join('');
    assert.deepEqual(open(), [only(1), '0000']);
    assert.deepEqual(step(end({ mode: 'kami', land, stage: 1 })), [`kamiStage ${land} 2`]);
    assert.deepEqual(step(end({ mode: 'kami', land, stage: 2 })), [`kamiStage ${land} 3`, `zkami ${land}`]);
    assert.deepEqual(open(), [only(3), only(1)]);
    assert.deepEqual(step(end({ mode: 'zkami', land, stage: 1 })), [`zkamiStage ${land} 2`]);
  }
});
test('記録: 神は tiers.kamiRest、絶対神は tiers.zkami の、その国の所にだけ入る。ちから・段の成績・リベンジ・図鑑・ほかの国・ほかの遊び方は1字も動かない', () => {
  const all = runAll(fresh(), [...LANDS, 'pf'].flatMap(land => [...toKami(land), ...upTo('kami', 2, land), ...upTo('zkami', 1, land)]));
  for (const land of LANDS) for (const [mode, slot] of [['kami', 'kamiRest'], ['zkami', 'zkami']]) for (const s of [runAll(fresh(), [...toKami(land), ...upTo('kami', mode === 'zkami' ? 2 : 0, land)]), all]) {
    const q = CORE.runNextQuestion(CORE.startRun({ mode, land, stage: 1 }), CORE.makeRng(3), {}).q;
    const done = runAll(s, [answer({ mode, land, q }), answer({ mode, land, q, solvedBy: 'retry' }), answer({ mode, land, q, solvedBy: 'shown' }), end({ mode, land, stage: 1, stars: 3 })]);
    const rest = x => { const copy = viaJson(x); if (copy.tiers[slot]) delete copy.tiers[slot][land]; for (const k of ['applied', 'days', 'xp']) delete copy[k]; return copy; };
    const before = viaJson(s);
    if (!before.tiers[slot]) before.tiers[slot] = viaJson(done.tiers[slot]);   // 初めての回で置き場ができる。ほかの国の所は、まっさら
    for (const l of Object.keys(done.tiers[slot])) if (!s.tiers[slot] && l !== land) for (const row of Object.values(done.tiers[slot][l].stages)) assert.deepEqual(row, { stars: 0, clears: 0, plays: 0 }, `${mode} ${land} ${l}`);
    const a = rest(done), b = rest(before);
    for (const key of ['stats', 'rating', 'review', 'primes', 'marks', 'cards', 'lands']) assert.deepEqual(done[key], s[key], `${mode} ${land} ${key}`);
    assert.deepEqual(a.tiers, b.tiers, `${mode} ${land}`);
    const was = STATE.tierStage(s, mode, land, 1), now = STATE.tierStage(done, mode, land, 1);
    assert.deepEqual(now, { stars: 3, clears: was.clears + 1, plays: was.plays + 1 });
    assert.deepEqual([done.days[T0].solved, done.days[T0].first], [(s.days[T0].solved || 0) + 3, (s.days[T0].first || 0) + 1]);
    const again = STATE.validateState(viaJson(done), D);
    assert.deepEqual([again.fixed, JSON.stringify(again.state)], [[], JSON.stringify(done)]);
  }
});
test('前の版: 峠と塔の神・絶対神に進みのある記録を、読む・保存する・読み直す・書き出して取り込む のどれでも欠かさない', { skip }, () => {
  const deps = { tz: 540, state: before('state'), core: before('core'), speed: before('speed') }, open = (st, store, d) => { const s = store.create({ ...d, newId: () => 'save-' + (++ids) }); return Object.assign(s, { first: s.open({ storage: st, now: at(T0) }) }); };
  const s = runAll(fresh(), LANDS.flatMap(land => [...toKami(land), ...upTo('kami', 3, land), ...upTo('zkami', 2, land)])), want = JSON.stringify([s.tiers.kamiRest, s.tiers.zkami]), kept = x => JSON.stringify([x.tiers.kamiRest, x.tiers.zkami]);
  const st = STORE.memoryStorage(), now = open(st, STORE, D);
  assert.equal(now.replace(s, at(T0), 'import').ok, true);
  const old = open(st, before('store'), deps);
  assert.deepEqual([old.first.status, old.first.fixed, kept(old.get())], ['ok', [], want]);
  for (let i = 0; i < 2; i++) assert.equal(old.commit(end({ mode: 'ura', land: 'pf', stage: 1 }), at(T0)).ok, true);
  assert.equal(kept(JSON.parse(st.getItem(MAIN))), want, '前の版が保存した後');
  const other = open(STORE.memoryStorage(), before('store'), deps), read = other.importCheck(now.exportText());
  assert.equal(kept(read.state), want, '前の版が取り込む時');
  assert.equal(other.replace(read.state, at(T0), 'import').ok, true);
  assert.equal(kept(other.get()), want);
  const back = open(st, STORE, D);
  assert.deepEqual([back.first.status, back.first.fixed, kept(back.get())], ['ok', [], want], '今の版で開き直した時');
  assert.equal(before('sync').fingerprint(s, deps), require('../adventure-sync.js').fingerprint(s), '同期の指紋も同じ');
});

/* ---------- 画面の文の表 ---------- */
test('しばりの文: 神の部品の しばり（core の MAKE_TIERS）の全部に、始める前の窓の文がある', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'adventure-app.js'), 'utf8'), table = source.match(/const MAKE_BIND_LINES = \{([\s\S]*?)\n {2}\};/);
  assert.ok(table, 'adventure-app.js の MAKE_BIND_LINES の書き方が変わった');
  const has = [...table[1].matchAll(/^ {4}(\w+):/gm)].map(m => m[1]);
  const tiers = fs.readFileSync(path.join(__dirname, '..', 'adventure-core.js'), 'utf8').match(/const MAKE_TIERS = \{([\s\S]*?)\n {2}\};/);
  const binds = new Set([...tiers[1].matchAll(/binds: \{([^}]*)\}/g)].flatMap(m => [...m[1].matchAll(/(\w+):/g)].map(x => x[1])));
  assert.ok(binds.has('blind') && binds.has('nobook'));
  for (const name of binds) assert.ok(has.includes(name), `${name} の文が無い`);
});
