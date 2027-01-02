'use strict';
// 神ハード（mode 'kami'）の試験。出題・手と判定・回の進行・記録・端末の控え・クラウド保存をまとめて見る。
// 答えの検算は、出題の部品の求め方を使わず、kami-rates.mjs の「1から順に数を当てる」解き手で行う。
// 前の版（7df812e）は before-kami.js が git から読む。クラウドの受け口は、本物の gas/adventure-sync.js の判定（judge_）を使う偽物で、外へは通信しない。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const CORE = require('../adventure-core.js');
const KAMI = require('../adventure-kami.js');
const STATE = require('../adventure-state.js');
const STORE = require('../adventure-store.js');
const SYNC = require('../adventure-sync.js');
const KOTOWAZA = require('../kotowaza-data.js');
const { before, skip, COMMIT } = require('./before-kami.js'), FAKE = require('./fake-lands.js'), OPEN_LANDS = require('./open-lands.js');

const STAGES = [1, 2, 3, 4, 5, 6, 7, 8], KINDS = ['lcm', 'gcd', 'square', 'divisors', 'pair', 'fermat'];
const N = 5000;   // 種類ごとの問題の数
const viaJson = v => JSON.parse(JSON.stringify(v));
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
  return o;
}
const product = list => list.reduce((a, b) => a * b, 1), sum = list => list.reduce((a, b) => a + b, 0), sorted = list => [...list].sort((a, b) => a - b);
const CTX = deepFreeze({ kotowaza: KOTOWAZA });
const put = p => ({ type: 'put', p }), SEND = { type: 'send' }, BACK = { type: 'back' }, CLEAR = { type: 'clear' };
const act = (q, play, ...actions) => actions.reduce((r, a) => KAMI.kamiAct(q, r.play, a), { play });
const place = (q, cards) => act(q, KAMI.kamiStart(q), ...cards.map(put));
const find = (stage, kind, form, seed = 1) => {
  const rng = CORE.makeRng(seed);
  for (let i = 0; i < 5000; i++) { const q = KAMI.kamiQuestion(stage, rng, { past: stage === 5 ? new Array(i % 7).fill({}) : [] }); if (q.kind === kind && (!form || q.form === form)) return q; }
  throw new Error(`見つからない ${kind} ${form}`);
};

// その種類・形が次に出る past と、出うる問題の全部（出た物を recent に積んで、同じ物が出るまで）
const pastFor = (stage, kind, form) => {
  const { order, forms } = KAMI.KAMI_RULES[stage];
  if (order) return new Array(order.findIndex(x => x[0] === kind && x[1] === form)).fill({});
  const others = form ? Object.keys(forms[kind]).filter(f => f !== form).map(f => ({ kind, form: f })) : [];   // 形が2つある種類は、ほかの形を先に出した事にする
  return others.concat(Object.keys(forms).filter(k => k !== kind).flatMap(k => new Array(others.length + 1).fill({ kind: k })));
};
function allOf(stage, kind, form) {
  const out = [], rng = CORE.makeRng(1), past = pastFor(stage, kind, form), keys = new Set();
  for (;;) {
    // recent は、部品が使う2つだけを持つ物（数千の問題でも、配列を端から探さずに済む）
    const q = KAMI.kamiQuestion(stage, rng, { recent: { length: keys.size, lastIndexOf: key => (keys.has(key) ? 0 : -1) }, past }), key = KAMI.kamiKey(q);
    assert.deepEqual([q.kind, q.form], [kind, form]);
    if (keys.has(key)) return out;
    keys.add(key); out.push(q);
  }
}

/* ---------- 出題 ---------- */
const HOME_STAGE = { lcm: 1, gcd: 2, square: 3, divisors: 4, pair: 5, fermat: 6 };
for (const kind of KINDS) {
  test(`出題 ${kind}: ${N}問。キーと上限の中で必ず作れる・答えは総当たりと同じ・早とちりは正解にならない・JSON を往復して同じ`, async () => {
    const { think, eachOnce, hasty } = await import('./kami-rates.mjs');
    const seen = new Map(), forms = new Set();
    let n = 0;
    for (let seed = 1; n < N; seed++) for (const stage of [HOME_STAGE[kind], 7, 8]) {
      const q = deepFreeze(KAMI.kamiQuestion(stage, CORE.makeRng(seed * 10 + stage), { past: stage < 7 ? new Array(seed % 7).fill({}) : KINDS.filter(k => k !== kind).map(k => ({ kind: k })) }));
      assert.equal(q.kind, kind);
      n++;
      forms.add(q.form);
      const key = KAMI.kamiKey(q);
      // 同じ印の問題は、並ぶキーと助けの行のほかは同じ物。中身の確かめは1度だけ（キーは毎回）
      assert.deepEqual([q.land, q.d, q.kami, q.hints, q.keys.length], ['pf', 12, true, false, 15]);
      assert.deepEqual(q.keys, sorted(q.keys));
      const answer = think(q);
      assert.ok(answer.every(p => q.keys.includes(p)), key);
      if (seen.has(key)) {
        const body = ({ keys, form, help, ...rest }) => rest;
        assert.deepEqual(body(q), body(seen.get(key)));
        continue;
      }
      seen.set(key, q);
      assert.deepEqual(viaJson(q), q);
      if (q.answer) assert.deepEqual(q.answer, answer, key); else assert.ok(['any', 'triple'].includes(q.form));
      const r = place(q, answer), done = act(q, r.play, SEND);
      assert.deepEqual([r.play.built, done.result, done.play.mistakes], [answer, 'solved', 0], key);
      assert.deepEqual(KAMI.kamiCheck(q, [...answer].reverse()), { ok: true, fits: true }, '置いた順は問わない');
      assert.ok(answer.length <= 12 && (q.op === 'add' ? sum : product)(answer) <= 9999999);
      assert.equal(KAMI.kamiCheck(q, eachOnce(q)).ok, false, `${key} 出た素数を1枚ずつ`);
      const quick = hasty(q, CORE.makeRng(seed));
      if (!['any', 'min', 'triple'].includes(q.form) && kind !== 'fermat') assert.equal(KAMI.kamiCheck(q, quick).ok, false, `${key} 早とちり`);
      assert.ok(q.prompt.length && q.explain.length && [...q.prompt, ...q.explain].every(x => typeof x === 'string' && x && !/undefined|NaN|null/.test(x)));
      checkSums(q.explain.join(' ／ ') + ' ／ ' + (q.help || ''), key);
    }
    assert.ok(seen.size > 20, `問題の種類 ${seen.size}`);
    const want = { lcm: 'three two', gcd: 'three two', square: 'cube square', divisors: 'plain set', pair: 'any max min triple', fermat: 'help plain' }[kind];
    assert.equal([...forms].sort().join(' '), want);
  });
}
// 文の中の「式 ＝ 数 ＝ 式」を計算し直す。a・b や約数の一覧など、数の式でない所は見ない
function checkSums(text, where) {
  let n = 0;
  for (const chain of text.match(/[0-9()＋−×÷ ]+(?:＝[0-9()＋−×÷ ]+)+/g) || []) {
    const parts = chain.split('＝').map(part => part.trim()).filter(Boolean);
    if (!parts.every(part => /[0-9]/.test(part))) continue;   // a×a などの、文字の式のかけら
    const values = parts.map(part => vm.runInNewContext(part.replace(/＋/g, '+').replace(/−/g, '-').replace(/×/g, '*')));
    assert.ok(values.every(v => v === values[0]), `${where}: ${chain}`);
    n++;
  }
  return n;
}

test('出題の決まり: 種類ごとの、つまらない問題を出さない条件', () => {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  for (const stage of STAGES) for (let seed = 1; seed <= 600; seed++) {
    const q = KAMI.kamiQuestion(stage, CORE.makeRng(seed), { past: new Array(seed % 7).fill({}) }), repeats = list => new Set(list).size < list.length;
    if (q.nums) {
      for (const a of q.nums) for (const b of q.nums) if (a !== b) assert.ok(a % b !== 0 && gcd(a, b) > 1, q.nums.join());
      assert.ok(!q.nums.includes(product(q.answer)) && repeats(q.answer));
    }
    if (q.kind === 'divisors') assert.ok(!CORE.isPrime(q.k) && repeats(q.answer));
    if (q.kind === 'square') assert.ok(product(q.answer) > 1 && product(q.answer) * q.n <= 9999999);
    if (q.kind === 'fermat') assert.ok(q.answer[0] > 47 && q.answer[0] !== q.answer[1] && q.answer[1] - q.answer[0] <= (stage < 8 ? 40 : 12));
    if (q.kind === 'fermat') assert.equal(q.help !== null, stage < 8, '助けの行は、神の間では出さない');
    assert.equal(q.need, q.kind === 'fermat' ? 2 : q.kind === 'pair' ? (q.form === 'triple' ? 3 : 2) : null);
  }
  assert.throws(() => KAMI.kamiQuestion(9, CORE.makeRng(1)));
  assert.deepEqual([KAMI.kamiStage(0), KAMI.kamiStage(9), KAMI.kamiStage('x')], [null, null, null]);
});

test('出題: 二乗の差の答えの場所は、キーの並びの中でかたよらない（まん中の2つを押すだけでは当たらない）', () => {
  let middle = 0;
  for (let seed = 1; seed <= 1000; seed++) { const q = KAMI.kamiQuestion(6, CORE.makeRng(seed)); if (KAMI.kamiCheck(q, [q.keys[7], q.keys[8]]).ok || KAMI.kamiCheck(q, [q.keys[6], q.keys[7]]).ok) middle++; }
  assert.ok(middle < 120, String(middle));
});

test('出題: 二乗の差のヒントは、答えの2つの まん中の平方数。引くと必ず平方数になり、解き方とも合う。候補になる組が4つ以上あり、答えの位置はかたよらない', async () => {
  const { fermatFacts } = await import('./kami-rates.mjs');
  for (const stage of [6, 7]) {
    const all = allOf(stage, 'fermat', 'help');
    assert.ok(all.length >= 30, `${stage} ${all.length}`);
    for (const q of all) for (let seed = 1; seed <= 6; seed++) {
      const { keys } = KAMI.kamiQuestion(stage, CORE.makeRng(seed), { recent: all.filter(x => x !== q).map(KAMI.kamiKey), past: pastFor(stage, 'fermat') });   // 残った1問。キーの並びだけが変わる
      const [, a, square] = q.help.match(/^(\d+) × \1 ＝ (\d+)$/).map(Number), b = Math.sqrt(square - q.n), [low, high] = q.answer;
      assert.deepEqual([square, Number.isInteger(b), low, high, low * high], [a * a, true, a - b, a + b, q.n]);
      assert.ok(b <= 20 && keys.includes(low) && keys.includes(high));
      assert.ok(keys.filter(p => p < a && keys.includes(2 * a - p)).length >= 4, `${q.n} ${keys}`);
      assert.deepEqual(q.explain, [`${a}×${a} ＝ ${square}`, `${square} − ${q.n} ＝ ${b * b} ＝ ${b}×${b}`, `${q.n} ＝ (${a}−${b})×(${a}＋${b}) ＝ ${low}×${high}`]);
    }
    const { near } = fermatFacts(stage);
    for (const at of [1, 2]) assert.ok(near[at] / 2000 < 0.4, JSON.stringify(near));
  }
  // 助けの行の無い神の間では、「n より大きい いちばん小さい平方数」が まん中
  for (const q of allOf(8, 'fermat', 'plain')) assert.deepEqual([q.help, Math.ceil(Math.sqrt(q.n))], [null, (q.answer[0] + q.answer[1]) / 2]);
});

test('約数: 書と解き方の言うやり方（分け方を全部ならべ、大きい こ数を小さい素数に当て、くらべる）で作った数が、4・7・8の間の全部の問題で答えと同じ', () => {
  const primes = [2, 3, 5, 7, 11, 13, 17, 19], kinds = new Set();
  // k の分け方の全部。1から順に当てて作る（部品の作り方は使わない）
  const splits = (k, least = 2) => (k === 1 ? [[]] : Array.from({ length: k }, (_, i) => i + 1).filter(d => d >= least && k % d === 0).flatMap(d => splits(k / d, d).map(rest => [...rest, d])));
  let n = 0;
  for (const [stage, form] of [[4, 'plain'], [4, 'set'], [7, 'set'], [8, 'set']]) for (const q of allOf(stage, 'divisors', form)) {
    n++;
    const use = q.primes || primes, ways = splits(q.k).filter(s => !q.primes || s.length === q.primes.length).map(s => ({ s, value: s.reduce((v, d, i) => v * use[i] ** (d - 1), 1) })).sort((a, b) => a.value - b.value);
    const at = KAMI.kamiKey(q), answer = product(q.answer), text = q.explain.join(' ／ ');
    assert.equal(ways[0].value, answer, at);
    assert.ok(ways.length === 1 || ways[1].value > answer, at);
    assert.ok(q.explain.length >= 3 && q.explain.length <= 5, text);
    assert.equal(q.explain[0], `${q.answer.join('×')} ＝ ${answer}`);
    assert.equal(q.explain[1].match(/(\d+)＋1/g).reduce((v, x) => v * (parseInt(x, 10) + 1), 1), q.k);
    // ほかの分け方の行: 分け方・素数の こ数・できた数が、小さい順の2番目と3番目
    const others = q.explain.filter(x => / で \d+$/.test(x));
    assert.equal(others.length, Math.min(2, ways.length - 1), text);
    others.forEach((x, i) => {
      const { s, value } = ways[i + 1], count = [...x.matchAll(/(\d+) が (\d+)こ/g)].map(m => [Number(m[1]), Number(m[2])]);
      assert.ok(x.startsWith(s.length > 1 ? `${q.k} ＝ ${s.join('×')} だと ` : `${q.k} を 分けないと `), x);
      assert.deepEqual(count, s.map((d, j) => [use[j], d - 1]));
      assert.deepEqual([Number(x.match(/(\d+)$/)[1]), count.reduce((v, [p, c]) => v * p ** c, 1)], [value, value]);
    });
    if (others.length) assert.equal(q.explain[q.explain.length - 1], `くらべると ${answer} が いちばん小さい`);
    else assert.ok(q.explain[2] === `素数が ${q.primes.length}つ だから、${q.k} の 分け方は ${ways[0].s.join('×')} だけ` && (q.explain.length === 4) === (new Set(ways[0].s).size > 1), text);
    kinds.add(others.length);
  }
  assert.ok(n > 60 && kinds.size === 3, `${n} ${[...kinds]}`);
  // 書の例も同じやり方で
  const book = KAMI.kamiBook('divisors').lines.join(' ／ ');
  assert.deepEqual([2 ** 7 * 3, 2 ** 3 * 3 ** 3, (7 + 1) * (1 + 1), (3 + 1) * (3 + 1)], [384, 216, 16, 16]);
  assert.ok(/2 と 3 で 約数が 16こ なら、8×2 は 2 が 7こ、3 が 1こ で 384。4×4 は 2 が 3こ、3 が 3こ で 216。小さいのは 216/.test(book));
  assert.ok(/2つなら 2つの数/.test(book) && /分けた数より 1こ 少なく/.test(book) && /分け方を ぜんぶ/.test(book) && KAMI.kamiBook('divisors').lines.length <= 5, '例だけでなく、手順も書く');
  assert.ok(KAMI.kamiCheck({ kind: 'divisors', k: 16, primes: [2, 3], keys: CORE.pfKeysFor(12) }, [2, 2, 2, 3, 3, 3]).ok);
});

/* ---------- 判定と手 ---------- */
test('判定: 条件に合うだけの数は fits だけ・合わない数は両方 false・作り物の札は受けない', () => {
  const rows = [
    [{ kind: 'lcm', nums: [12, 18] }, [2, 2, 3, 3], [2, 2, 2, 3, 3], [2, 3]],
    [{ kind: 'gcd', nums: [72, 120] }, [2, 2, 2, 3], [2, 3], [5]],
    [{ kind: 'square', form: 'square', n: 60, power: 2 }, [3, 5], [2, 2, 3, 5], [2, 3, 5]],
    [{ kind: 'square', form: 'cube', n: 12, power: 3 }, [2, 3, 3], [2, 2, 2, 2, 3, 3], [3]],
    [{ kind: 'divisors', form: 'plain', k: 12, primes: null }, [2, 2, 3, 5], [2, 2, 3, 3, 3], [2, 2]],
    [{ kind: 'divisors', form: 'set', k: 6, primes: [3, 5] }, [3, 3, 5], [3, 5, 5], [2, 2, 3]],
    [{ kind: 'pair', form: 'max', op: 'add', need: 2, n: 60 }, [29, 31], [17, 43], [29, 29]],
    [{ kind: 'pair', form: 'min', op: 'add', need: 2, n: 48 }, [5, 43], [19, 29], [2, 43]],
    [{ kind: 'pair', form: 'any', op: 'add', need: 2, n: 94 }, [47, 47], null, [43, 47]]
  ];
  const keys = CORE.pfKeysFor(12);
  for (const [m, right, fits, wrong] of rows) {
    const q = deepFreeze({ op: 'mul', need: null, keys, ...m }), at = JSON.stringify(m);
    assert.deepEqual(KAMI.kamiCheck(q, right), { ok: true, fits: true }, at);
    if (fits) assert.deepEqual(KAMI.kamiCheck(q, fits), { ok: false, fits: true }, at);
    for (const cards of [wrong, [], null, [4], ['2'], [53]]) assert.deepEqual(KAMI.kamiCheck(q, cards), { ok: false, fits: false }, at);
  }
  const f = find(6, 'fermat');
  assert.deepEqual(KAMI.kamiCheck(f, [f.answer[0], f.answer[0]]), { ok: false, fits: false });
  for (const kind of ['nazo', '__proto__', 'constructor']) assert.deepEqual(KAMI.kamiCheck({ kind, keys }, [2]), { ok: false, fits: false });
});

test('手: 置く・もどす・けす は おてつきに数えない。「できた！」は1回で決まり、同じ中身の札では もう押せない', () => {
  const q = deepFreeze(find(1, 'lcm')), start = deepFreeze(KAMI.kamiStart(q));
  assert.deepEqual(KAMI.kamiCan(q, start), { put: true, back: false, clear: false, send: false });
  for (const a of [SEND, BACK, CLEAR, put(4), { type: 'x' }]) { const r = KAMI.kamiAct(q, start, a); assert.deepEqual([r.result, r.play], ['blocked', start]); }
  let r = act(q, start, put(2), put(47), put(47), BACK);
  assert.deepEqual([r.result, r.play], ['back', { built: [2, 47], mistakes: 0, judged: null }]);
  r = act(q, deepFreeze(r.play), SEND);
  assert.deepEqual([r.result, r.play, r.text], ['miss', { built: [2, 47], mistakes: 1, judged: [2, 47] }, 'じょうけんに あっていないよ。もういちど かんがえよう']);
  const twice = act(q, deepFreeze(viaJson(r.play)), SEND);
  assert.deepEqual([twice.result, twice.play.mistakes, KAMI.kamiCan(q, r.play).send], ['blocked', 1, false], '二度押し');
  const swapped = act(q, r.play, CLEAR, put(47), put(2), SEND);
  assert.deepEqual([swapped.result, swapped.play.mistakes], ['blocked', 1], '順番だけ替えても、同じ札');
  const more = act(q, r.play, put(3), SEND);
  assert.deepEqual([more.result, more.play.mistakes], ['miss', 2]);
  const done = act(q, KAMI.kamiStart(q), ...q.answer.map(put), SEND);
  assert.deepEqual([done.result, done.play.judged], ['solved', q.answer]);
  for (const a of [SEND, BACK, CLEAR, put(2)]) { const late = KAMI.kamiAct(q, deepFreeze(viaJson(done.play)), a); assert.deepEqual([late.result, late.play], ['ignored', done.play]); }
  assert.deepEqual(KAMI.kamiCan(q, done.play), { put: false, back: false, clear: false, send: false });
});

test('見せてよい値: 二乗の差だけは「できた！」の前に見せない。まちがえた札と同じ中身の間だけ見せる。ほかの種類は いつも見せる', () => {
  const q = deepFreeze(find(6, 'fermat')), [x, y] = q.keys.filter(p => !q.answer.includes(p)), shown = play => [KAMI.kamiShown(q, play), KAMI.kamiShownLine(q, play)];
  assert.deepEqual(shown(KAMI.kamiStart(q)), [null, '']);
  const one = place(q, [x]).play, two = act(q, one, put(y)).play;
  assert.deepEqual([shown(one), shown(two)], [[null, `${x} ＝ ？`], [null, `${x} × ${y} ＝ ？`]]);
  assert.deepEqual(shown(place(q, q.answer).play), [null, `${q.answer.join(' × ')} ＝ ？`], '答えの札でも、合っているかは見せない');
  const miss = viaJson(act(q, two, SEND).play);
  assert.deepEqual(shown(miss), [x * y, `${x} × ${y} ＝ ${x * y}`]);
  const less = act(q, miss, BACK).play, other = act(q, less, put(q.answer[0])).play;
  assert.deepEqual([shown(less)[0], shown(other)[0], shown(act(q, less, put(y)).play)[0], shown(act(q, miss, CLEAR, put(y), put(x)).play)[0]], [null, null, x * y, x * y]);
  assert.equal(shown(act(q, act(q, KAMI.kamiStart(q), ...q.answer.map(put)).play, SEND).play)[0], q.n, '正解の後');
  for (const [stage, kind] of [[1, 'lcm'], [2, 'gcd'], [3, 'square'], [4, 'divisors'], [5, 'pair']]) {
    const m = find(stage, kind), { play } = place(m, m.keys.slice(0, 2));
    assert.deepEqual([KAMI.kamiShown(m, play), KAMI.kamiShownLine(m, play)], [KAMI.kamiValue(m, play.built), KAMI.kamiLine(m, play.built)], kind);
  }
  // 解いている間の画面（つくる所）は、値を この口だけから読む
  const page = fs.readFileSync(path.join(__dirname, '..', 'adventure-play.js'), 'utf8'), from = page.indexOf('function padKami('), pad = page.slice(from, page.indexOf('function flyOrb(', from));
  assert.ok(from > 0 && pad.length > 1000 && /K\.kamiShown\(/.test(pad) && /K\.kamiShownLine\(/.test(pad));
  assert.doesNotMatch(pad, /kamiValue|kamiLine|kamiAnswer|kamiCheck|kamiSolution|\.answer\b/);
  assert.deepEqual([(page.match(/kamiValue/g) || []).length, (page.match(/kamiLine/g) || []).length], [1, 0], 'ほかで読むのは、正解の後の玉（merge）だけ');
});

test('手: 札は12枚・値は 9,999,999 まで。need のある問題は、ちょうどの枚数の時だけ「できた！」が押せる', () => {
  const q = find(1, 'lcm');
  let r = place(q, new Array(12).fill(2));
  assert.equal(r.play.built.length, 12);
  assert.deepEqual([KAMI.kamiAct(q, r.play, put(2)).text, KAMI.kamiCan(q, r.play).put], ['これいじょうは つめないよ', false]);
  r = place(q, [47, 47, 47, 47]);   // 4,879,681
  assert.deepEqual([KAMI.kamiAct(q, r.play, put(2)).result, KAMI.kamiAct(q, r.play, put(3)).text], ['put', 'これいじょうは つめないよ']);
  for (const [stage, kind, form] of [[5, 'pair', 'max'], [5, 'pair', 'triple'], [6, 'fermat']]) {
    const two = find(stage, kind, form), full = place(two, new Array(two.need).fill(two.keys[14]));
    assert.equal(KAMI.kamiCan(two, place(two, [two.keys[0]]).play).send, false);
    assert.equal(KAMI.kamiCan(two, full.play).send, true);
    assert.deepEqual([KAMI.kamiAct(two, full.play, put(two.keys[0])).result, KAMI.kamiAct(two, full.play, put(two.keys[0])).text], ['blocked', `ふだは ${two.need}まいまでだよ`]);
  }
});

test('まちがいの一言と、見せる行', () => {
  const keys = CORE.pfKeysFor(12), base = { op: 'mul', need: null, keys, answer: null }, text = (q, cards) => act(q, KAMI.kamiStart(q), ...cards.map(put), SEND).text;
  assert.equal(text({ ...base, kind: 'lcm', nums: [12, 18] }, [2, 2, 2, 3, 3]), 'じょうけんには あうけど、もっと 小さい 数が あるよ');
  assert.equal(text({ ...base, kind: 'gcd', nums: [72, 120] }, [2, 3]), 'じょうけんには あうけど、もっと 大きい 数が あるよ');
  const pair = { ...base, kind: 'pair', op: 'add', need: 2, n: 60 };
  assert.equal(text({ ...pair, form: 'max' }, [17, 43]), 'たすと 60 には なるけど、かけた数が もっと 大きい 組が あるよ');
  assert.equal(text({ ...pair, form: 'min', n: 48 }, [19, 29]), 'たすと 48 には なるけど、かけた数が もっと 小さい 組が あるよ');
  assert.deepEqual([KAMI.kamiLine(base, [2, 2, 3]), KAMI.kamiValue(base, [2, 2, 3]), KAMI.kamiLine(pair, [17, 43]), KAMI.kamiLine(base, []), KAMI.kamiValue(base, [])], ['2 × 2 × 3 ＝ 12', 12, '17 ＋ 43 ＝ 60', '', null]);
  const any = { ...pair, form: 'any' };
  assert.equal(KAMI.kamiAnswer(any, [43, 17]), '17 ＋ 43 ＝ 60', '解いた札があれば、それを見せる');
  for (const built of [undefined, null, [2, 3]]) checkSums(KAMI.kamiAnswer(any, built), 'any の例');
  assert.equal(KAMI.kamiAnswer({ ...base, answer: [11] }), '11');
});

test('ひでんの書: 6枚・数字の検算・立方数の行は立方数の時だけ', () => {
  let n = 0;
  for (const kind of KINDS) { const book = KAMI.kamiBook(kind); assert.ok(book.title && book.lines.length >= 3); n += checkSums(book.lines.join(' ／ ').replace(/こ/g, ' '), kind); }
  assert.ok(n >= 12, `検算した式 ${n}`);
  assert.equal(KAMI.kamiBook('square', true).lines.length, KAMI.kamiBook('square').lines.length + 1);
  assert.deepEqual(KAMI.kamiBook('lcm', true), KAMI.kamiBook('lcm'));
  assert.equal(KAMI.kamiBook('nazo'), null);
  // 書の数字が、本物の決まりでも同じ答えになる
  const keys = CORE.pfKeysFor(12);
  assert.ok(KAMI.kamiCheck({ kind: 'lcm', nums: [12, 18], keys }, [2, 2, 3, 3]).ok && KAMI.kamiCheck({ kind: 'gcd', nums: [72, 120], keys }, [2, 2, 2, 3]).ok && KAMI.kamiCheck({ kind: 'square', n: 60, power: 2, keys }, [3, 5]).ok);
  assert.equal(89 * 97, 8633);
});

test('ひでんの書の例と同じ問題は、どの間でも出ない。除いた後も、同じ回に同じ問題を出さずに済むだけの数がある', () => {
  // 書の行から、例の材料を読み取る（部品の examples は使わない）
  const text = kind => KAMI.kamiBook(kind).lines.join(' ／ '), split = kind => [...text(kind).matchAll(/(\d+) ＝ [235](?:×[235])*(?![\d×])/g)].map(m => m[1]);
  const shown = {
    lcm: [`kami:lcm:${split('lcm').join()}`], gcd: [`kami:gcd:${split('gcd').join()}`], square: split('square').map(n => `kami:square:2:${n}`),
    divisors: [`kami:divisors:${text('divisors').match(/→ .*? ＝ (\d+)こ/)[1]}:`, text('divisors').replace(/^.*?(\d+) と (\d+) で 約数が (\d+)こ.*$/, 'kami:divisors:$3:$1,$2')],
    pair: [], fermat: [`kami:fermat:${text('fermat').match(/(\d+) を 見たら/)[1]}`]
  };
  assert.deepEqual(shown, {
    lcm: ['kami:lcm:12,18'], gcd: ['kami:gcd:72,120'], square: ['kami:square:2:60'], divisors: ['kami:divisors:6:', 'kami:divisors:16:2,3'], pair: [], fermat: ['kami:fermat:8633']
  });
  for (const kind of KINDS) assert.deepEqual(KAMI.kamiBook(kind).examples, shown[kind], '行の例と、出題から除く例は同じ');
  for (const stage of STAGES) for (const [kind, forms] of Object.entries(KAMI.KAMI_RULES[stage].forms)) for (const form of Object.keys(forms)) {
    const keys = allOf(stage, kind, form).map(KAMI.kamiKey);
    assert.deepEqual(keys.filter(key => shown[kind].includes(key)), [], `${stage} ${kind} ${form}`);
    assert.ok(keys.length >= KAMI.KAMI_RULES[stage].questions, `${stage} ${kind} ${form} ${keys.length}`);
  }
});

/* ---------- 回の進行 ---------- */
// outcomes は1問ごとの おてつきの数。手のたびに JSON にして戻す（保存して再読み込みした時と同じ道）
function playKami(stage, misses, { seed = 5, level = 1, replayHalf = false, recent = [] } = {}, solve = q => q.answer || null, think = null) {
  const rng = CORE.makeRng(seed);
  let run = CORE.startRun({ mode: 'kami', land: 'pf', stage, level, replayHalf });
  for (const miss of misses) {
    run = deepFreeze(viaJson(CORE.runNextQuestion(run, rng, { recent })));
    assert.equal(CORE.runNextQuestion(run, rng, {}), run, '再読み込みの後も同じ問題');
    const { q } = run, step = (...a) => { const r = act(q, run.play, ...a); run = deepFreeze(viaJson({ ...run, play: r.play })); return r; };
    for (let i = 0; i < miss; i++) assert.equal(step(CLEAR, ...new Array(q.need || i + 1).fill(put(q.keys[14 - i])), SEND).result, 'miss');
    if (CORE.missesLeft(run) > 0) { if (miss) step(CLEAR); assert.equal(step(...(solve(q) || think(q)).map(put), SEND).result, 'solved'); }
    run = deepFreeze(viaJson(CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) })));
  }
  return run;
}

test('回: 問題数・いのち・★・クリア・いのち切れ・残り。結果に札が残り、図鑑・リベンジ・キラには何も入らない', async () => {
  const { think } = await import('./kami-rates.mjs');
  const play = (stage, misses, o) => playKami(stage, misses, o, undefined, think);
  const want = [[6, 3], [6, 3], [6, 2], [6, 2], [7, 2], [8, 2], [6, 2], [7, 1]];
  for (const stage of STAGES) {
    const [total, lives] = want[stage - 1], rule = CORE.stageRule({ mode: 'kami', land: 'pf', stage });
    assert.deepEqual(rule, { total, needFirst: null, maxShown: 0, ds: [12], boss: stage === 8, shields: null, lives });
    const all = play(stage, new Array(total).fill(0)), sum = CORE.runSummary(all);
    assert.deepEqual([sum.done, sum.cleared, sum.stars, sum.livesLeft, sum.toGo, sum.items], [true, true, 3, lives, { first: null, shown: null, questions: 0 }, { primes: {}, kiraPrimes: [], cards: [], missed: [] }]);
    assert.equal(new Set(all.results.map(r => CORE.questionKey(r.q))).size, total, '同じ回で同じ問題を出さない');
    for (const r of all.results) assert.deepEqual([KAMI.kamiCheck(r.q, r.built).ok, r.built, r.mistakes, r.kira, r.d], [true, sorted(r.built), 0, false, 12]);
    if (stage > 6) assert.equal(new Set(all.results.map(r => r.q.kind)).size, 6, '6種類が全部出る');
    if (lives > 1) {
      const some = CORE.runSummary(play(stage, [lives - 1, ...new Array(total - 1).fill(0)]));
      assert.deepEqual([some.cleared, some.stars, some.livesLeft], [true, 2, 1]);
      const split = play(stage, [1, lives - 1]), over = CORE.runSummary(split);
      assert.deepEqual([over.done, over.cleared, over.livesLeft, over.xp.total, over.answered, split.results[1].solvedBy], [true, false, 0, 0, 2, 'shown'], 'いのちは回ぜんぶで使う');
    }
    const out = CORE.runSummary(play(stage, [lives]));
    assert.deepEqual([out.done, out.cleared, out.stars, out.toGo.questions, out.items.missed], [true, false, 0, total, []]);
  }
  assert.equal(play(5, [0, 0, 0, 0, 0, 0, 0]).results.map(r => r.q.form).join(), 'any,any,max,min,max,triple,triple');
  for (const [core, bad] of [[FAKE.shutParts().CORE, { land: FAKE.SHUT, stage: 1 }], [CORE, { land: 'pf', stage: 9 }], [CORE, { land: 'pf', stage: 0 }]]) { assert.equal(core.stageRule({ mode: 'kami', ...bad }), null); assert.throws(() => core.startRun({ mode: 'kami', ...bad })); }
});

test('回: 前の回に出た問題（recent）も出さない。全部出た後は、いちばん前に出た物', () => {
  let recent = [], keys = new Set();
  for (let i = 0; i < 87; i++) { const q = KAMI.kamiQuestion(6, CORE.makeRng(i), { recent }); recent = recent.concat(KAMI.kamiKey(q)); keys.add(KAMI.kamiKey(q)); }
  assert.equal(keys.size, 87);
  assert.equal(KAMI.kamiKey(KAMI.kamiQuestion(6, CORE.makeRng(1), { recent })), recent[0]);
});

test('経験値: 1問は鬼と同じ式・おまけは鬼の1.5倍（ボスの2倍は1度だけ）・★3の後は半分・いちばん多い回でも1回の上限をこえない', async () => {
  const { think } = await import('./kami-rates.mjs');
  const xpOf = (stage, o) => CORE.runSummary(playKami(stage, new Array(CORE.stageRule({ mode: 'kami', land: 'pf', stage }).total).fill(0), o, undefined, think)).xp;
  const oni = stage => CORE.runSummary((() => { let run = CORE.startRun({ mode: 'oni', land: 'pf', stage }); const rng = CORE.makeRng(1); while (!CORE.runSummary(run).done) run = CORE.runAnswer(CORE.runNextQuestion(run, rng, {}), { solvedBy: 'first' }); return run; })()).xp;
  for (const stage of STAGES) assert.equal(xpOf(stage).bonus, oni(stage).bonus * 1.5);
  assert.deepEqual([xpOf(1), xpOf(8).bonus, xpOf(8, { replayHalf: true }).bonus], [{ first: 56 * 6 + 2 + 2 + 4 + 4, retry: 0, bonus: 420, total: 420 + 348 }, 840, 420]);
  assert.ok(Math.max(...STAGES.map(stage => xpOf(stage, { level: 99 }).total)) < 2000);
});

test('難しさ: 考えない解き手は どのステージも 2% 未満・正しい解き手は 100%', async () => {
  const { kamiRate, meets, SOLVERS } = await import('./kami-rates.mjs');
  for (const stage of STAGES) for (const name of Object.keys(SOLVERS)) { const v = kamiRate(stage, name, 300); assert.ok(meets(name, v, stage), `${stage} ${name} ${v}`); }
});

test('部品の決まり: 画面・時計・乱数の元に触らない。window だけの場所でも同じ物が読め、core だけでもほかの遊び方は動く', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.doesNotMatch(read('adventure-kami.js').replace(/^\s*\/\/.*$/gm, ''), /Math\.random|Date\b|localStorage|sessionStorage|document\b|console\.|setTimeout|fetch\(/);
  const page = vm.createContext({ window: {} });
  vm.runInContext(read('adventure-core.js'), page);
  assert.equal(vm.runInContext('window.ADV_CORE.genOniQuestion(1, window.ADV_CORE.makeRng(1), {}).d', page), 12);
  assert.throws(() => vm.runInContext('window.ADV_CORE.startRun({ mode: "kami", land: "pf", stage: 1 })', page), /adventure-kami\.js/);
  vm.runInContext(read('adventure-kami.js'), page);
  const q = vm.runInContext('window.ADV_CORE.runNextQuestion(window.ADV_CORE.startRun({ mode: "kami", land: "pf", stage: 8 }), window.ADV_CORE.makeRng(3), {}).q', page);
  assert.deepEqual(viaJson(q), CORE.runNextQuestion(CORE.startRun({ mode: 'kami', land: 'pf', stage: 8 }), CORE.makeRng(3), {}).q);
  const html = read('adventure.html'), at = f => html.indexOf(`src="${f}?v=`);
  assert.ok(at('adventure-core.js') > 0 && at('adventure-kami.js') > at('adventure-core.js') && at('adventure-state.js') > at('adventure-kami.js'));
});

/* ---------- 今までの遊び方は、前の版と1つも変わらない ---------- */
test('core: ふつう・ハード・鬼・塔・ちからだめし・たからばこ・リベンジは、同じ種なら問題の列・途中・結果の全部が前の版と同じ', { skip }, () => {
  const OLD = before('core');
  const refs = CORE.LANDS.map((land, i) => OLD.questionRef(OLD.genQuestion(land, 4 + i, OLD.makeRng(i), CTX)));
  const list = [
    ...['stage', 'ura', 'trial', 'chest'].flatMap(mode => CORE.LANDS.flatMap(land => STAGES.flatMap(stage => [1, 45].map(level => ({ mode, land, stage, level }))))),
    ...STAGES.flatMap(stage => [1, 12, 45].flatMap(level => [false, true].map(replayHalf => ({ mode: 'oni', land: 'pf', stage, level, replayHalf })))),
    ...Array.from({ length: 70 }, (_, i) => ({ mode: 'tower', floor: i + 1, level: 20 })), { mode: 'review', questions: refs }, { mode: 'review', questions: [{ ...refs[0], tier: 'ura' }, ...refs.slice(1, 3)] }
  ];
  list.forEach((params, no) => {
    const a = OLD.makeRng(no + 1), b = CORE.makeRng(no + 1), dice = CORE.makeRng(no + 9000), cut = [0.95, 0.7, 0.4][no % 3], at = JSON.stringify(params);
    let x = OLD.startRun(params), y = CORE.startRun(params);
    for (let guard = 0; guard < 20; guard++) {
      assert.deepEqual([y, CORE.runSummary(y)], [x, OLD.runSummary(x)], at);
      if (CORE.runSummary(y).done) break;
      x = OLD.runNextQuestion(x, a, CTX); y = CORE.runNextQuestion(y, b, CTX);
      assert.deepEqual([y, CORE.missLimit(y), CORE.questionKey(y.q), CORE.questionRef(y.q)], [x, OLD.missLimit(x), OLD.questionKey(x.q), OLD.questionRef(x.q)], at);
      const mistakes = dice() < cut ? 0 : 1, solvedBy = mistakes ? (dice() < 0.6 ? 'retry' : 'shown') : 'first';
      x = OLD.runAnswer({ ...x, play: { ...x.play, mistakes } }, { solvedBy }); y = CORE.runAnswer({ ...y, play: { ...y.play, mistakes } }, { solvedBy });
    }
    assert.ok(CORE.runSummary(y).done, at);
    if (params.stage && params.mode !== 'chest') assert.deepEqual(CORE.stageRule(params), OLD.stageRule(params));
  });
  for (let stage = 1; stage <= 8; stage++) { const a = OLD.makeRng(stage), b = CORE.makeRng(stage); for (let i = 0; i < 300; i++) assert.deepEqual(CORE.genOniQuestion(stage, b, {}), OLD.genOniQuestion(stage, a, {})); }
  assert.deepEqual([CORE.RULES, CORE.PRIMES.map(CORE.firstMeet)], [OLD.RULES, OLD.PRIMES.map(OLD.firstMeet)]);
});

// 素数スピードの今までの強さと ひとりが前の版と同じ動きをする事は、speed-kami.test.js の「前の版と同じ」で見る（対戦の神・絶対神を足したので、同じ文字のままではない）

/* ---------- 記録 ---------- */
const D = { tz: 540 }, T0 = '2026-12-25', at = day => Date.parse(day + 'T03:00:00Z');   // 日本時間の昼
let no = 0;
const eid = () => 'k' + (++no);
const fresh = () => STATE.newState(at(T0), 'x', D);
const apply = (s, ev, day = T0) => STATE.applyEvent(s, ev, at(day), D);
const runAll = (s, events) => events.reduce((x, ev) => { const r = apply(x, ev); assert.ok(r.applied, JSON.stringify(ev)); return r.state; }, s);
// 遊べない国（里を閉じた部品。fake-lands.js）の出来事は断る。同じ部品で、遊べる国の同じ出来事は受ける（出来事の形が悪くて断られたのではない事）
function shutOut(s, make) {
  const { STATE: state } = FAKE.shutParts(), take = land => { const ev = make({ land }); return state.applyEvent(s, ev.q ? { ...ev, q: { ...ev.q, land } } : ev, at(T0), D).applied; };
  assert.deepEqual([take(FAKE.SHUT), take('mul')], [false, true]);
}
const end = over => ({ type: 'runEnd', eid: eid(), mode: 'kami', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { total: 10 }, firstCount: 6, comboMax: 6, ms: 1000, ...over });
const missed = over => end({ cleared: false, stars: 0, xp: { total: 0 }, ...over });
const gain = () => end({ mode: 'tower', land: undefined, stage: undefined, floor: 1 });
const toOni = () => [1, 2].map(stage => end({ mode: 'stage', stage })).concat([1, 2].map(stage => end({ mode: 'ura', stage })));   // 鬼が開く所まで
const toKami = () => [...toOni(), end({ mode: 'oni', stage: 1 }), end({ mode: 'oni', stage: 2 })];
const unlocks = r => r.rewards.filter(x => x.type === 'unlock' && /oni|kami/i.test(x.what)).map(({ what, stage }) => (stage ? `${what}${stage}` : what));

test('記録: 開く条件・知らせ・★・回数・summary。最初の神の終わりで初めて項目ができる', () => {
  const SHUT = { open: 0, stars: 0, starsMax: 24, cleared: 0, clears: 0, plays: 0 };   // 森のほかの国の行。森を遊んでも開かない
  const rowsOf = pf => Object.fromEntries(OPEN_LANDS.kami.map(land => [land, land === 'pf' ? pf : SHUT]));
  let s = runAll(fresh(), toOni());
  assert.deepEqual([STATE.KAMI_OPEN_AT, STATE.tierOpen(fresh(), 'kami', 'pf'), STATE.tierOpen(s, 'kami', 'pf'), STATE.tierOpen(s, 'kami', 'mul')], [2, 0, 0, 0]);
  const step = ev => { const r = apply(s, ev); assert.ok(r.applied); s = r.state; return r; };
  assert.deepEqual(unlocks(step(end({ mode: 'oni', stage: 1 }))), ['oniStage2']);
  assert.deepEqual(unlocks(step(missed({ mode: 'oni', stage: 2 }))), []);
  assert.deepEqual(unlocks(step(end({ mode: 'oni', stage: 2 }))), ['oniStage3', 'kami']);
  assert.deepEqual(unlocks(step(end({ mode: 'oni', stage: 2 }))), [], '知らせは1度だけ');
  assert.deepEqual([STATE.tierOpen(s, 'kami', 'pf'), 'kami' in s.tiers, STATE.tierStage(s, 'kami', 'pf', 1)], [1, false, { stars: 0, clears: 0, plays: 0 }]);
  assert.deepEqual(STATE.summary(s, at(T0), D).tiers.kami, rowsOf({ ...SHUT, open: 1 }));
  assert.deepEqual(unlocks(step(missed())), []);
  assert.deepEqual([Object.keys(s.tiers), STATE.tierStage(s, 'kami', 'pf', 1)], [['ura', 'oni', 'speedOni', 'kami'], { stars: 0, clears: 0, plays: 1 }]);
  const r = step(end({ stars: 3 }));
  assert.deepEqual([unlocks(r), r.rewards.find(x => x.type === 'stars')], [['kamiStage2'], { type: 'stars', tier: 'kami', land: 'pf', stage: 1, stars: 3, best: 3 }]);
  step(end({ stage: 2 }));
  assert.deepEqual(STATE.summary(s, at(T0), D).tiers.kami, rowsOf({ open: 3, stars: 5, starsMax: 24, cleared: 2, clears: 2, plays: 3 }));
  const again = STATE.validateState(viaJson(s), D);
  assert.deepEqual([again.fixed, JSON.stringify(again.state)], [[], JSON.stringify(s)]);
  for (const bad of [end({ stage: 9 }), end({ stage: undefined })]) assert.equal(apply(s, bad).applied, false);
  shutOut(s, end);
  // 鬼を全部クリアした後で、神の付いた版を初めて開いた子
  assert.equal(STATE.tierOpen(runAll(fresh(), [...toOni(), ...STAGES.map(stage => end({ mode: 'oni', stage }))]), 'kami', 'pf'), 1);
});

test('記録: 神の答えは日の問題数だけに入る（いっぱつ・おてつきの後・いのち切れ）。成績・ちから・リベンジ・図鑑・印には入らず、q は無くてもよい', () => {
  const s = runAll(fresh(), toKami()), answer = over => ({ type: 'answer', eid: eid(), mode: 'kami', land: 'pf', d: 12, solvedBy: 'first', q: find(3, 'square'), primes: [2, 3], kira: true, marks: { horn: true }, card: 'x', ...over });
  const done = runAll(s, [answer(), answer({ solvedBy: 'retry', q: find(1, 'lcm') }), answer({ solvedBy: 'shown', q: undefined })]);
  assert.deepEqual([done.days[T0].solved, done.days[T0].first], [s.days[T0].solved + 3, s.days[T0].first + 1]);
  for (const k of ['stats', 'rating', 'review', 'primes', 'marks', 'cards', 'xp']) assert.deepEqual(done[k], s[k], k);
  for (const bad of [answer({ d: 13 }), answer({ solvedBy: 'x' })]) assert.equal(apply(s, bad).applied, false);
  shutOut(s, answer);
  const end3 = apply(done, end()), day = end3.state.days[T0], was = done.days[T0];
  assert.deepEqual([day.plays, end3.state.last, end3.state.tower, end3.state.lands], [was.plays + 1, done.last, done.tower, done.lands]);
});

test('記録: 実物の通し。core の回の結果をそのまま渡すと、クリアも いのち切れも記録に入り、経験値は summary の数と同じ', async () => {
  const { think } = await import('./kami-rates.mjs');
  let s = runAll(fresh(), toKami());
  for (const misses of [[0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], [0, 3]]) {
    const run = playKami(1, misses, {}, undefined, think), sum = CORE.runSummary(run), id = eid(), solved = s.days[T0].solved;
    run.results.forEach((r, i) => { s = runAll(s, [{ type: 'answer', eid: `${id}:${i}`, mode: 'kami', land: r.q.land, d: r.d, solvedBy: r.solvedBy, q: CORE.questionRef(r.q), primes: r.q.factors || [], kira: r.kira, card: null, marks: {} }]); });
    const out = apply(s, { ...end({ eid: `${id}:end` }), cleared: sum.cleared, stars: sum.stars, climb: sum.climb, xp: sum.xp, firstCount: sum.firstCount, comboMax: sum.comboMax });
    assert.equal(out.rewards.filter(x => x.type === 'xp').reduce((n, x) => n + x.n, 0), sum.xp.total);
    s = out.state;
    assert.equal(s.days[T0].solved, solved + misses.length);
  }
  assert.deepEqual(STATE.tierStage(s, 'kami', 'pf', 1), { stars: 3, clears: 2, plays: 3 });
});

test('記録: 今までの出来事では、前の版と1文字も同じ記録になる（kami の項目も、指紋の変わりも無い）', { skip }, () => {
  const OLD = before('state'), deps = { tz: 540, core: before('core'), speed: before('speed') }, q = CORE.genQuestion('pf', 9, CORE.makeRng(4), CTX);
  let a = OLD.newState(at(T0), 'x', deps), b = fresh();
  const answers = ['stage', 'ura', 'oni'].flatMap(mode => ['first', 'retry', 'shown'].map(solvedBy => ({ type: 'answer', eid: eid(), mode, land: 'pf', d: 9, solvedBy, q, primes: q.factors, marks: { horn: true } })));
  const oni = { type: 'speedEnd', eid: eid(), mode: 'vs', rival: 0, strength: 'oni', shards: 10, won: true, stars: 3, ms: 9 };
  for (const ev of [...answers, ...toKami(), missed({ mode: 'oni', stage: 3 }), oni, gain()]) {
    const x = OLD.applyEvent(a, ev, at(T0), deps), y = apply(b, ev);
    a = x.state; b = y.state;
    assert.equal(JSON.stringify(b), JSON.stringify(a), ev.mode);
    // 前の版が知らない知らせは、神ハード（kami）と、鬼に初めて勝った時の「対戦の神が ひらいた」（speedKami）だけ
    assert.deepEqual(y.rewards.filter(r => r.what === 'speedKami'), ev === oni ? [{ type: 'unlock', what: 'speedKami', rival: 0 }] : []);
    assert.deepEqual(y.rewards.filter(r => !['kami', 'speedKami'].includes(r.what)), x.rewards);
  }
  assert.equal(JSON.stringify(STATE.validateState(viaJson(b), D).state), JSON.stringify(a));
  assert.equal(SYNC.fingerprint(b), before('sync').fingerprint(a, { state: OLD, core: deps.core }));
});

test('記録: kami の形。足りない所は黙って埋め、合わない値は既定へ戻す。まるごと合わない時は項目を作らない', () => {
  const s = runAll(fresh(), toKami()), read = kami => STATE.validateState({ ...viaJson(s), tiers: { ...viaJson(s.tiers), kami } }, D);
  for (const ok of [{}, { pf: {} }, { pf: { stages: { 2: { clears: 1 } } } }]) { const r = read(ok); assert.deepEqual([r.fixed, Object.keys(r.state.tiers.kami.pf.stages).length], [[], 8]); }
  assert.deepEqual(read({ pf: { stages: { 1: { stars: 4, plays: 1 } } } }).fixed, ['tiers.kami.pf.1.stars']);
  for (const broken of [null, 5, 'x', []]) { const r = read(broken); assert.deepEqual([r.ok, r.fixed, 'kami' in r.state.tiers, STATE.tierOpen(r.state, 'kami', 'pf')], [true, ['tiers.kami'], false, 1]); }
});

/* ---------- 端末の控え ---------- */
const MAIN = 'adv_state_v1', V1 = 'adv_tiers_v1', V2 = 'adv_tiers_v2';
let ids = 0;
const tab = st => { const s = STORE.create({ tz: 540, newId: () => 'save-' + (++ids) }); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const oldDeps = () => ({ tz: 540, state: before('state'), core: before('core'), speed: before('speed') });
const oldTab = st => { const s = before('store').create(oldDeps()); s.first = s.open({ storage: st, now: at(T0) }); return s; };
const good = r => { assert.deepEqual([r.ok, r.problem, r.applied], [true, null, true]); return r; };
const saved = (st, key = MAIN) => JSON.parse(st.getItem(key));
const kamiTab = (...more) => { const st = STORE.memoryStorage(), a = tab(st); for (const ev of [...toKami(), ...more]) good(a.commit(ev, at(T0))); return { st, a }; };

test('控え: 神を遊ぶまでは新しい控えを作らない。遊んだ後は、保存のたびに両方の控えが今の記録と同じ', () => {
  const { st, a } = kamiTab();
  assert.deepEqual([st.getItem(V2), 'kami' in saved(st).tiers], [null, false]);
  for (const ev of [missed(), end(), gain()]) {
    good(a.commit(ev, at(T0)));
    for (const key of [V1, V2]) assert.deepEqual(saved(st, key), { saveId: a.get().saveId, xp: a.get().xp, tiers: a.get().tiers });
  }
});

test('控え: 前の版の窓が保存して kami を消しても、開いている窓・開き直した窓・知らせより先の保存のどれでも戻る', { skip }, () => {
  for (const how of ['知らせを受けた', '知らせより先に保存した', '開き直した']) for (const times of [1, 3]) {
    const { st, a } = kamiTab(end({ stars: 3 }), missed({ stage: 2 })), want = viaJson(a.get().tiers.kami), old = oldTab(st);
    assert.equal(old.first.status, 'ok');
    for (let i = 0; i < times; i++) good(old.commit(end({ mode: 'oni', stage: 3 + i }), at(T0)));
    assert.deepEqual([MAIN, V1].map(k => 'kami' in saved(st, k).tiers), [false, false], '前の版は、本体からも前の控えからも消す');
    const now = how === '開き直した' ? tab(st) : a;
    if (how === '知らせを受けた') assert.deepEqual([a.externalChange(MAIN).problem, a.get().tiers.kami], [null, want]);
    if (how === '開き直した') assert.deepEqual([now.first.status, now.first.fixed, now.get().tiers.kami], ['ok', [], want]);
    good(now.commit(gain(), at(T0)));
    assert.deepEqual([saved(st).tiers.kami, saved(st).tiers.oni.pf.stages[2 + times].clears], [want, 1], `${how}: 前の版で遊んだ鬼の分も残る`);
  }
});

test('控え: tiers ごと消えて、kami の無い控えから戻った後も、2段目で kami が戻る。戻すのは、いちばん進んだ物', () => {
  const s = runAll(fresh(), toKami()), more = runAll(s, [missed()]), most = runAll(more, [missed()]), { tiers, ...bare } = most;
  assert.deepEqual([most.xp, more.xp], [s.xp, s.xp], '届かない回は、経験値が増えない');
  assert.deepEqual(STATE.restoreTiers(bare, [s, more, null, most]), most, '1段目は s（kami 無し）・2段目は most');
  assert.deepEqual(STATE.restoreTiers(s, [more, most]).tiers.kami, most.tiers.kami);
  for (const list of [[], [null], [s], [{ ...most, saveId: 'y' }], [{ ...most, xp: s.xp + 1 }]]) assert.equal(STATE.restoreTiers(s, list), s);
  assert.equal(STATE.keepTiers(more, most), more, 'もうある物とは混ぜない');
});

test('控え: 新しい控えが壊れていれば1回だけ知らせて片づける・書けない時は backup:false・最初から で消え、別の記録には使わない', { skip }, () => {
  for (const text of ['{x', 'null', '[]', '', JSON.stringify({ saveId: 'a', xp: 0, tiers: {} })]) {
    const { st } = kamiTab(end());
    good(oldTab(st).commit(gain(), at(T0))); good(oldTab(st).commit(gain(), at(T0)));
    st.setItem(V2, text);
    const { first } = tab(st);
    assert.deepEqual([first.status, first.fixed, 'kami' in first.state.tiers, st.getItem(V2)], ['ok', ['tiers'], false, null], text);
    assert.equal(Array.from({ length: st.length }, (_, i) => st.key(i)).filter(k => k.startsWith(V2 + '_corrupt_')).length, 1);
    assert.deepEqual(tab(st).first.fixed, []);
  }
  {
    const { st } = kamiTab(end());
    st.setItem(V2, '{x');
    const again = tab(st);
    assert.deepEqual([again.first.fixed, st.getItem(V2)], [[], '{x'], '本体に kami があれば、知らせず、次の保存で書き直す');
    good(again.commit(gain(), at(T0)));
    assert.deepEqual(saved(st, V2).tiers, again.get().tiers);
    const { setItem } = st;
    st.setItem = (k, v) => { if (k === V2) throw new Error('いっぱい'); setItem.call(st, k, v); };
    assert.deepEqual([good(again.commit(end({ stage: 2 }), at(T0))).backup, saved(st).tiers.kami.pf.stages[2].clears], [false, 1]);
    st.setItem = setItem;
  }
  const { st, a } = kamiTab(end()), box = st.getItem(V2), other = runAll(fresh(), toKami());
  assert.equal(a.replace(other, at(T0), 'import').ok, true);
  assert.deepEqual([st.getItem(V2), 'kami' in saved(st, V1).tiers], [null, false], 'kami の無い記録に替えた');
  st.setItem(V2, box);
  good(a.commit(gain(), at(T0)));
  assert.deepEqual([tab(st).first.fixed, 'kami' in tab(st).get().tiers], [[], false], '番号の違う控えは使わない');
  assert.equal(a.replace(fresh(), at(T0), 'reset').ok, true);
  assert.deepEqual([st.getItem(V1), st.getItem(V2)], [null, null]);
});

test('控え: 書き出し・読み込み・控えから戻す でも kami が同じ物になる', () => {
  const { a } = kamiTab(end({ stars: 3 })), { kami } = a.get().tiers;
  assert.deepEqual(a.importCheck(a.exportText()).state, a.get());
  assert.equal(a.replace(fresh(), at(T0), 'reset').ok, true);
  assert.equal(a.restoreFrom('prev', at(T0)).ok, true);
  assert.deepEqual(a.get().tiers.kami, kami);
});

test('前の版が、神の やりかけのある端末を開いても、落ちず・記録を壊さず・やりかけは使われない', { skip }, async () => {
  const { think } = await import('./kami-rates.mjs'), { st, a } = kamiTab(end());
  const run = CORE.runNextQuestion(playKami(7, [0, 1], {}, undefined, think), CORE.makeRng(2), {}), box = { runId: 'r', mode: 'kami', params: { mode: 'kami', land: 'pf', stage: 7 }, run, seq: 2, tally: {} };
  a.session.set(box);
  const back = tab(st).session.get();
  assert.deepEqual([back, CORE.runNextQuestion(back.run, CORE.makeRng(9), {}).q], [viaJson(box), run.q], '今の版は、同じ問題と札に戻る');
  const old = oldTab(st);
  assert.deepEqual([old.first.status, old.first.fixed, old.session.get().mode], ['ok', [], 'kami']);
  // 前の版の殻は、知っている遊び方の やりかけだけを開く
  const source = spawnSync('git', ['show', `${COMMIT}:adventure-app.js`], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 24 }).stdout;
  assert.match(source, /const RUN_MODES = \['stage', 'ura', 'oni', 'trial', 'tower', 'review', 'chest'\];/);
  assert.match(source, /if \(run && RUN_MODES\.includes\(run\.mode\) && views\.has\('play'\)/);
  assert.throws(() => before('core').startRun(box.params));
  assert.equal(old.commit(end({ stage: 7 }), at(T0)).applied, false, '終わりを送られても、記録は受けない');
  good(old.commit(gain(), at(T0)));
  assert.deepEqual(tab(st).get().tiers.kami, a.get().tiers.kami);
});

/* ---------- 2か所にある決まり ---------- */
test('遊び方の決まり: いのちで戦うか（core の表と、面の決まり）・図鑑とリベンジに入れるか（core と state）が、2か所でそろっている', () => {
  // 画面の表は DOM の要る部品の中にあるので、表の所だけを切り出して読む
  const source = fs.readFileSync(path.join(__dirname, '..', 'adventure-app.js'), 'utf8');
  const [, body] = source.match(/\n(  const TIER_TABLE = \{[\s\S]*?)\n  const tierOf = /) || [];
  assert.ok(body, 'adventure-app.js に TIER_TABLE が見つからない');
  const table = new Function('root', 'STATE', 'ART', 'LANDS', `${body}\nreturn TIER_TABLE;`)({ ADV_KAMI: KAMI }, STATE, {}, {});
  assert.deepEqual(Object.keys(table), ['stage', 'ura', 'oni', 'kami', 'zkami', 'lap2', 'lapPlain', 'lapOni']);
  const s = runAll(fresh(), toKami());
  for (const mode of Object.keys(table)) {
    const { lives } = CORE.MODE_TABLE[mode];
    for (const stage of STAGES) assert.equal(Boolean(CORE.stageRule({ mode, land: 'pf', stage }).lives), Boolean(lives), `いのち ${mode} ${stage}`);
    // 1問目を2回目で解いた回。core がまとめに入れる物と、state が記録に足す物を比べる
    const run = CORE.runNextQuestion(CORE.startRun({ mode, land: 'pf', stage: 1 }), CORE.makeRng(3), CTX);
    const { items } = CORE.runSummary(CORE.runAnswer({ ...run, play: { ...run.play, mistakes: 1 } }, { solvedBy: 'retry' }));
    const after = runAll(s, [{ type: 'answer', eid: eid(), mode, land: 'pf', d: run.q.d, solvedBy: 'retry', q: run.q.kami ? run.q : CORE.questionRef(run.q), primes: run.q.factors || [2, 3], kira: false, marks: {} }]);
    const grew = k => JSON.stringify(after[k]) !== JSON.stringify(s[k]);
    assert.deepEqual([grew('primes'), grew('review')], [Object.keys(items.primes).length > 0, items.missed.length > 0], `図鑑・リベンジ ${mode}`);
  }
});

/* ---------- クラウド保存 ---------- */
const G = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'gas', 'adventure-sync.js'), 'utf8'), G);
const TOKEN = 'kakuu-no-aikotoba-0123456789', PLACE = 'https://script.google.com/macros/s/KAKUU_noBasho-1/exec';
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };
// 偽の受け口と、手で進める時計。答えは本物の judge_ が決める
function makeCloud() {
  const c = { cur: G.blank_(), now: at(T0), timers: [], shapes: [], errors: [] };
  c.state = () => (c.cur.text ? JSON.parse(c.cur.text) : null);
  c.fetch = async (url, init) => {
    const body = JSON.parse(init.body), r = G.judge_(c.cur, body, TOKEN);
    if (r.next) { c.cur = r.next; c.shapes.push(body.shape); }
    if (r.out.error) c.errors.push(r.out.error);
    const text = JSON.stringify(r.out);
    return { json: async () => JSON.parse(text) };
  };
  c.pass = async ms => {
    const until = c.now + ms;
    for (await settle(); ; await settle()) {
      const due = c.timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      c.now = Math.max(c.now, due.at);
      c.timers = c.timers.filter(t => t !== due);
      due.f();
    }
    c.now = until;
  };
  return c;
}
function device(c, { old = false, storage = STORE.memoryStorage() } = {}) {
  const d = { storage, adopts: [] }, deps = old ? oldDeps() : { tz: 540 };
  storage.setItem('advcfg_sync', JSON.stringify({ u: PLACE, t: TOKEN }));
  d.store = (old ? before('store') : STORE).create({ ...deps, newId: () => 'save-' + (++ids) });
  d.first = d.store.open({ storage, now: c.now });
  d.sync = (old ? before('sync') : SYNC).create({
    store: d.store, state: old ? before('state') : STATE, core: old ? before('core') : CORE, storage, now: () => c.now, fetch: c.fetch, random: () => ((++ids * 7919) % 1000) / 1000,
    setTimeout: (f, ms) => { const t = { f, at: c.now + ms }; c.timers.push(t); return t; }, clearTimeout: t => { c.timers = c.timers.filter(x => x !== t); }, onAdopt: kind => d.adopts.push(kind)
  });
  d.boot = async () => { d.sync.boot(); await settle(); return d; };
  d.put = (...events) => { for (const ev of events) good(d.store.commit(ev, c.now)); d.sync.touch(); return d; };
  d.kind = () => d.sync.status().kind;
  d.kami = () => (d.store.get().tiers || {}).kami;
  d.again = o => device(c, { ...o, storage });   // 同じ端末で、窓を開き直す
  return d;
}

test('クラウド: 神の記録がもう1台へ届く。前の版の窓は「新しい版」で止まり、クラウドの kami を消せない', { skip }, async () => {
  assert.equal(SYNC.SHAPE, 7);
  const c = makeCloud(), a = await device(c).boot();
  a.put(...toKami(), end({ stars: 3 })); await c.pass(5000);
  assert.deepEqual([a.kind(), c.cur.shape, c.state().tiers.kami], ['ok', 7, a.kami()]);
  const b = await device(c).boot();
  assert.deepEqual([b.kind(), b.kami(), b.store.get().xp], ['ok', a.kami(), a.store.get().xp]);
  assert.deepEqual(saved(b.storage, V2).tiers.kami, a.kami());
  const want = viaJson(a.kami()), old = await a.again({ old: true }).boot();
  assert.equal(old.kind(), 'newer');
  old.put(end({ mode: 'oni', stage: 3 })); await c.pass(5000); old.sync.flush(); await c.pass(5000);
  assert.deepEqual([c.cur.shape, c.state().tiers.kami], [7, want]);
  // もう一度、今の版で開くと、前の版で遊んだ分と kami の両方がそろう
  const back = await a.again().boot(); await c.pass(5000);
  assert.deepEqual([back.kind(), back.kami(), c.state().tiers.kami, c.state().tiers.oni.pf.stages[3].clears], ['ok', want, want, 1]);
});

test('クラウド: 開いたままの前の版の窓が書こうとしても、受け口が older で断る', { skip }, async () => {
  const c = makeCloud(), a = await device(c).boot();
  a.put(...toKami()); await c.pass(5000);
  const old = await device(c, { old: true }).boot();
  assert.equal(old.kind(), 'newer');
  const r = G.judge_(c.cur, { t: TOKEN, action: 'write', base: c.cur.rev, fp: 'fp-old', by: 'mae', shape: 1, state: c.state() }, TOKEN);
  assert.deepEqual([r.out.error, r.next], ['older', null]);
});

// 前の版で そろえた端末で、神の控えだけが端末に残り、もう1台（前の版）がクラウドを進めた所
async function carried(more = [gain()]) {
  const c = makeCloud(), old = await device(c, { old: true }).boot();
  old.put(...toKami()); await c.pass(5000);
  assert.deepEqual([old.kind(), c.cur.shape], ['ok', 1]);
  const { saveId, xp } = old.store.get(), kami = runAll(old.store.get(), [missed()]).tiers;
  old.storage.setItem(V2, JSON.stringify({ saveId, xp, tiers: kami }));
  if (more.length) { const other = await device(c, { old: true }).boot(); other.put(...more); await c.pass(5000); assert.equal(other.kind(), 'ok'); }
  return { c, a: old.again(), kami: kami.kami };
}

test('クラウド: まだ shape 1 の時に聞かずに取り込んでも、手元の kami は残り、そのまま今の番号（shape 7）で送られる', { skip }, async () => {
  const { c, a, kami } = await carried(), before2 = c.shapes.length;
  assert.deepEqual([a.kami(), 'kami' in c.state().tiers], [kami, false]);
  await a.boot();
  assert.deepEqual([a.adopts, a.kami(), a.store.get().xp], [['boot'], kami, c.state().xp]);
  assert.equal(a.kind(), 'wait', '載せた分は、まだ送っていない');
  await c.pass(5000);
  assert.deepEqual([a.kind(), c.cur.shape, c.state().tiers.kami, c.shapes.length - before2], ['ok', 7, kami, 1]);
  await c.pass(60000); await a.sync.syncNow();
  assert.deepEqual([a.kind(), c.shapes.length - before2, saved(a.storage, V2).tiers.kami], ['ok', 1, kami], '送るのは1回だけ');
});

test('クラウド: shape 1 のままで もう1台が進んでいなければ、手元の kami が普通に送られる。kami の無い端末は、余分に送らない', { skip }, async () => {
  const { c, a, kami } = await carried([]);
  await a.boot(); await c.pass(5000);
  assert.deepEqual([a.adopts, a.kind(), c.state().tiers.kami], [[], 'ok', kami]);
  const c2 = makeCloud(), old = await device(c2, { old: true }).boot();
  old.put(...toKami()); await c2.pass(5000);
  const n = c2.shapes.length, now = await old.again().boot(); await c2.pass(60000);
  assert.deepEqual([now.kind(), c2.shapes.length, now.adopts], ['ok', n, []], '版を上げただけでは、何も送らない');
});

test('クラウド: 食い違いで保護者がクラウドを選ぶ道と、shape 2 の記録を取り込む道では、手元の kami を載せない', { skip }, async () => {
  const { c, a } = await carried();
  a.store.commit(end({ stage: 1 }), c.now);   // この端末だけの進み
  await a.boot();
  assert.equal(a.kind(), 'conflict');
  assert.equal((await a.sync.choose('cloud')).ok, true);
  assert.deepEqual([a.kami(), a.storage.getItem(V2), a.kind()], [undefined, null, 'ok']);
  const two = await carried(), text = JSON.stringify(two.c.state());
  two.c.cur = { ...two.c.cur, shape: 2, text };
  await two.a.boot();
  assert.deepEqual([two.a.adopts, two.a.kami(), two.a.kind()], [['boot'], undefined, 'ok']);
});
