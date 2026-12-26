'use strict';
// adventure-core.js の試験。答えの検算は core の部品を使わず、ここで別に書いた計算で行う（NUMBER_RULES の表だけは同じ物を読む）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CORE = require('../adventure-core.js');
const KOTOWAZA = require('../kotowaza-data.js');

const N = 2000;
const DS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
}
// core が渡された物を書き換えたら TypeError で落ちるようにしておく
const CTX = deepFreeze({ kotowaza: KOTOWAZA });

const viaJson = v => JSON.parse(JSON.stringify(v));
function eachQuestion(land, d, check) {
  const rng = CORE.makeRng(1000 * d + land.charCodeAt(0));
  for (let i = 0; i < N; i++) {
    const q = CORE.genQuestion(land, d, rng, CTX);
    assert.deepEqual(viaJson(q), q, 'JSON にして戻しても同じ');
    assert.equal(q.land, land);
    assert.equal(q.d, d);
    assert.ok(typeof q.hint === 'string' && q.hint.length > 0);
    check(deepFreeze(q));
  }
}

/* ---------- 検算の道具（core とは別の書き方） ---------- */
const SIEVE = new Array(100001).fill(true);
SIEVE[0] = SIEVE[1] = false;
for (let p = 2; p * p <= 100000; p++) if (SIEVE[p]) for (let k = p * p; k <= 100000; k += p) SIEVE[k] = false;

// 式の値。x は数に置きかえる。式として読めない文字があれば落とす
function valueOf(expr, x) {
  const js = expr.replace(/＋/g, '+').replace(/−/g, '-').replace(/×/g, '*')
    .replace(/([0-9)])(?=[x(])/g, '$1*').replace(/x/g, `(${x})`);
  assert.match(js, /^[0-9+\-*()]+$/, `式として読めない: ${expr}`);
  return Function(`'use strict';return (${js});`)();
}
function assertLineHolds(line, before) {
  // 「＝」で始まる行は前の行の続き。返すのは x を2通り入れた時の値
  const sides = line.split('＝');
  return [3, 17].map((x, i) => {
    const values = sides.filter((s, k) => !(k === 0 && s === '')).map(s => valueOf(s, x));
    if (sides[0] === '') values.push(before[i]);
    assert.equal(new Set(values).size, 1, `計算が合わない: ${line}`);
    return values[0];
  });
}
function checkExplain(q) {
  let before = null, formulas = 0;
  for (const line of q.explain) {
    if (!line.includes('＝')) continue;
    before = assertLineHolds(line, before);
    formulas++;
  }
  assert.ok(formulas >= 1, q.prompt);
  const lastNumbers = q.explain[q.explain.length - 1].match(/[0-9]+/g);
  assert.equal(lastNumbers[lastNumbers.length - 1], String(q.answer), '最後の行に答えが出る');
}
function checkBox(q) {
  assert.equal(q.prompt.split('□').length, 2, '□ はちょうど1つ');
  const sides = v => q.prompt.replace('□', `(${v})`).split('＝').map(s => valueOf(s, 7));
  const [left, right] = sides(q.answer);
  assert.equal(left, right, `答えが式に合わない: ${q.prompt} ${q.answer}`);
  const [l2, r2] = sides(q.answer + 1);
  assert.notEqual(l2, r2, '答えは1つだけ');
}
const inRange = (n, range) => range.only ? range.only.includes(n) : n >= range[0] && n <= range[1] && n % 10 !== 0 && n !== 1;

/* ---------- 部品の決まり ---------- */
test('core は画面・保存・時計・乱数の元に触らない', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'adventure-core.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /Math\.random|Date\b|localStorage|sessionStorage|document\b|console\.|setTimeout|fetch\(/);
});

test('画面の側（window だけ・module なし）でも同じ物が読める', () => {
  const page = vm.createContext({ window: {} });
  for (const f of ['kotowaza-data.js', 'adventure-core.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), page);
  assert.equal(vm.runInContext('KOTOWAZA.length', page), 309);
  assert.deepEqual(Object.keys(page.window.ADV_CORE), Object.keys(CORE));
  const q = vm.runInContext('window.ADV_CORE.genQuestion("kj", 12, window.ADV_CORE.makeRng(8), { kotowaza: KOTOWAZA })', page);
  assert.deepEqual(viaJson(q), CORE.genQuestion('kj', 12, CORE.makeRng(8), CTX));
});

test('makeRng は同じ種なら同じ列・0以上1未満', () => {
  const a = CORE.makeRng(42), b = CORE.makeRng(42), c = CORE.makeRng(43);
  const la = Array.from({ length: 1000 }, a), lb = Array.from({ length: 1000 }, b), lc = Array.from({ length: 1000 }, c);
  assert.deepEqual(la, lb);
  assert.notDeepEqual(la, lc);
  assert.ok(la.every(v => v >= 0 && v < 1));
});

test('isPrime・smallestFactor・PRIMES', () => {
  for (let n = 0; n <= 5000; n++) {
    assert.equal(CORE.isPrime(n), SIEVE[n], String(n));
    let expected = null;
    for (let p = 2; p <= n && expected === null; p++) if (n % p === 0) expected = p;
    assert.equal(CORE.smallestFactor(n), expected, String(n));
  }
  assert.equal(CORE.PRIMES.length, 168);
  assert.equal(CORE.PRIMES[167], 997);
});

test('pfKeysFor は段が上がると増えるだけ', () => {
  const last = [5, 7, 11, 13, 13, 19, 19, 23, 29, 37, 43, 47];
  for (const d of DS) {
    const keys = CORE.pfKeysFor(d);
    const expected = [];
    for (let n = 2; n <= last[d - 1]; n++) if (SIEVE[n]) expected.push(n);
    assert.deepEqual(keys, expected);
    if (d > 1) assert.ok(CORE.pfKeysFor(d - 1).every(p => keys.includes(p)));
  }
});

/* ---------- 素因数の森 ---------- */
// ROOT.md 4.1 の表（試験の側の控え）: [使う素数の上限, N の上限, 因数の最小, 最大, 素数の生き物の割合]
const PF_TABLE = [null, [5, 60, 2, 3, 0], [7, 100, 2, 4, 0], [7, 200, 3, 5, .1], [11, 400, 2, 4, .15], [13, 700, 2, 5, .15], [17, 1200, 2, 5, .15],
  [19, 2500, 3, 6, .15], [23, 5000, 3, 6, .15], [29, 10000, 3, 6, .15], [37, 20000, 3, 7, .15], [43, 50000, 3, 7, .15], [47, 100000, 3, 8, .15]];

for (const d of DS) {
  test(`森 d${d}: ${N}問 キーだけで解ける・上限・素数の生き物`, () => {
    const [use, cap, min, max, primeRate] = PF_TABLE[d];
    let primes = 0, bigPairs = 0;
    eachQuestion('pf', d, q => {
      assert.ok(q.n <= cap);
      assert.equal(q.shadow, d >= 4);
      assert.deepEqual(q.keys, CORE.pfKeysFor(d));
      assert.equal(q.factors.reduce((a, b) => a * b, 1), q.n);
      assert.ok(q.factors.every(p => SIEVE[p]));
      assert.equal(q.isPrimeCreature, SIEVE[q.n]);
      const maxKey = q.keys[q.keys.length - 1];
      if (q.isPrimeCreature) {
        primes++;
        let next = maxKey + 1;
        while (!SIEVE[next]) next++;
        assert.ok(q.n > maxKey && q.n < next * next && q.n <= 997);
      } else {
        assert.ok(q.factors.length >= min && q.factors.length <= max);
        assert.ok(q.factors.every(p => p <= use));
        if (q.factors.length === 2 && q.factors.every(p => p >= 7)) bigPairs++;
      }
      // 見えているキーを小さい順に全部ためし、割れなくなったら「素数だ！」。手だけで最後まで行ける
      let st = CORE.pfStart(q), result = '';
      for (const p of q.keys) {
        while (st.rem !== 1 && st.rem % p === 0) ({ st, result } = CORE.pfAct(q, st, { type: 'tap', p }));
      }
      if (st.rem !== 1) ({ st, result } = CORE.pfAct(q, st, { type: 'declare' }));
      assert.equal(result, 'finished');
      assert.deepEqual(st, { rem: 1, taken: q.factors, mistakes: 0 });
      // 解き方の行
      const { rows } = CORE.pfSolution(q);
      for (const r of rows.slice(0, -1)) assert.equal(r.p * r.quotient + r.remainder, r.n);
      assert.equal(rows.slice(0, -1).every(r => r.remainder === 0), !q.isPrimeCreature);
      assert.ok(SIEVE[rows[rows.length - 1].n]);
    });
    assert.ok(Math.abs(primes / N - primeRate) < 0.03, `素数の生き物 ${primes}`);
    if (d === 5) assert.ok(bigPairs / N > 0.27, `7以上の素数2つの積 ${bigPairs}`);
  });
}

test('pfAct: まちがい・早すぎる宣言・残りの素数・終わった後', () => {
  const q = deepFreeze({ land: 'pf', d: 2, n: 91, keys: [2, 3, 5, 7], factors: [7, 13] });
  const st0 = deepFreeze(CORE.pfStart(q));
  const miss2 = CORE.pfAct(q, st0, { type: 'tap', p: 2 });
  assert.equal(miss2.result, 'miss');
  assert.deepEqual(miss2.st, { rem: 91, taken: [], mistakes: 1 });
  assert.match(miss2.hint, /一のくらいは 1 だね/);
  assert.match(CORE.pfAct(q, st0, { type: 'tap', p: 3 }).hint, /9＋1＝10/);
  assert.match(CORE.pfAct(q, st0, { type: 'tap', p: 5 }).hint, /0 か 5/);
  const early = CORE.pfAct(q, st0, { type: 'declare' });
  assert.equal(early.result, 'miss');
  assert.equal(early.hint, 'まだ われるよ。91÷7＝13 で ぴったり われるよ');
  const next = CORE.pfAct(q, st0, { type: 'tap', p: 7 });
  assert.equal(next.result, 'divided');
  assert.equal(CORE.pfAct(q, next.st, { type: 'tap', p: 7 }).hint, '13÷7＝1 あまり 6');
  const end = CORE.pfAct(q, next.st, { type: 'declare' });
  assert.equal(end.result, 'finished');
  assert.deepEqual(end.st.taken, [7, 13]);
  for (const action of [{ type: 'declare' }, { type: 'tap', p: 2 }]) {
    assert.deepEqual(CORE.pfAct(q, end.st, action), { st: end.st, result: 'ignored', hint: '' });
  }
  assert.equal(CORE.pfAct(q, st0, { type: 'tap', p: 11 }).result, 'ignored', 'キーに無い数はミスにしない');
  // 残りが素数の時は、その素数のキーでも完成する
  const six = { keys: [2, 3, 5], n: 6 };
  assert.equal(CORE.pfAct(six, CORE.pfAct(six, CORE.pfStart(six), { type: 'tap', p: 2 }).st, { type: 'tap', p: 3 }).result, 'finished');
});

/* ---------- かけ算の峠・分配の塔 ---------- */
for (const d of DS) {
  test(`峠 d${d}: ${N}問 表の範囲・答え・解説の式`, () => {
    const rule = CORE.NUMBER_RULES.mul[d];
    eachQuestion('mul', d, q => {
      const [, a, b] = q.prompt.match(/^([0-9]+)×([0-9]+)＝□$/).map(Number);
      assert.ok(inRange(a, rule.a) && inRange(b, rule.b), q.prompt);
      if (rule.pair) assert.ok(a === b || (Math.floor(a / 10) === Math.floor(b / 10) && a % 10 + b % 10 === 10), q.prompt);
      assert.ok(![1, 10, 100].includes(a) && ![1, 10, 100].includes(b));
      assert.equal(q.answer, a * b);
      checkBox(q);
      checkExplain(q);
    });
  });
}

// 段ごとに、問題の文から数を取り出して表と照らす
const DL_SHAPES = [null,
  [/^(\d+)×\((\d+)＋(\d+)\)＝\1×\2＋\1×□$/, 'abc', v => v.c],
  [/^(\d+)×\((\d+)＋(\d+)\)＝□$/, 'abc', v => v.a * v.b + v.a * v.c],
  [/^\((\d+)＋(\d+)\)×(\d+)＝□$/, 'bca', v => (v.b + v.c) * v.a],
  [/^\((\d+)−(\d+)\)×(\d+)＝□$/, 'bca', v => (v.b - v.c) * v.a],
  [/^(\d+)×(\d+)＋\1×(\d+)＝□$/, 'abc', v => v.a * v.b + v.a * v.c],
  [/^(\d+)×(\d+)−\1×(\d+)＝□$/, 'abc', v => v.a * v.b - v.a * v.c],
  [/^(\d+)×(\d+)＝□$/, 'ba', v => v.a * v.b],
  [/^(\d+)×(\d+)＋\1×(\d+)＋\1×(\d+)＝□$/, 'abce', v => v.a * v.b + v.a * v.c + v.a * v.e],
  [/^(\d+)\(x＋(\d+)\)＝\1x＋□$/, 'ab', v => v.a * v.b],
  [/^(\d+)\(x＋(\d+)\)＋(\d+)\(x＋(\d+)\)＝\d+x＋□$/, 'abce', v => v.a * v.b + v.c * v.e],
  [/^(\d+)\((\d+)x＋(\d+)\)＝\d+x＋□$/, 'abc', v => v.a * v.c],        // 21節: 式の先頭の数がそのまま答えになる形をやめた
  [/^(\d+)x＋(\d+)＝\1\(x＋□\)$/, 'am', v => v.m / v.a]                  // 21節
];
for (const d of DS) {
  test(`塔の国 d${d}: ${N}問 表の範囲・答え・解説の式`, () => {
    const rule = CORE.NUMBER_RULES.dl[d];
    const [shape, names, answerOf] = DL_SHAPES[d];
    eachQuestion('dl', d, q => {
      const m = q.prompt.match(shape);
      assert.ok(m, q.prompt);
      const v = {};
      names.split('').forEach((name, i) => { v[name] = Number(m[i + 1]); });
      for (const name of names.replace('m', '')) {
        const range = name === 'a' && v.b === 999 ? rule.aFor999 : rule[name];
        assert.ok(inRange(v[name], range), `${q.prompt} の ${name}`);
      }
      if (d === 12) { assert.ok(inRange(v.m / v.a, rule.b), q.prompt); v.b = v.m / v.a; }
      if (rule.sum) assert.ok(rule.sum.includes(v.b + v.c + (v.e || 0)), q.prompt);
      if (rule.diff) assert.ok(rule.diff.includes(v.b - v.c), q.prompt);   // 21節: 差は何通りか
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0);
      assert.equal(q.answer, answerOf(v));
      checkBox(q);
      checkExplain(q);
    });
  });
}

// 21節の線: 分配の問題の重さ。検算は core の表を使わず、式から数を取り出して別に数える
test('21節: 分配は、段2から上で答えが式にそのまま書いてある物が0・段が上がるほど計算が重い', t => {
  const digits = n => String(n).length, means = [];
  for (const d of DS) {
    let sum = 0;
    eachQuestion('dl', d, q => {
      const numbers = q.prompt.match(/[0-9]+/g).map(Number);
      if (d >= 2) assert.ok(!numbers.includes(q.answer), `答えが式に書いてある: ${q.prompt} → ${q.answer}`);
      const w = CORE.dlWeight(q);
      assert.ok(Number.isFinite(w) && w >= 0, q.prompt);
      assert.equal(CORE.dlWeight(viaJson(CORE.questionRef(q))), w);
      sum += w;
      // 段9から上: 2けた×1けた以上のかけ算か、3けた÷1〜2けたのわり算が要る
      const heavy = {
        9: ([a, b]) => digits(a) === 2 && b >= 2, 10: ([a, b]) => digits(a) === 2 && b >= 2, 11: ([a, , c]) => digits(a) === 2 && digits(c) === 2,
        12: ([a, ab]) => digits(ab) === 3 && digits(a) <= 2 && ab / a === q.answer
      }[d];
      if (heavy) assert.ok(heavy(numbers) && w >= 2, `軽すぎる: ${q.prompt}`);
    });
    means.push(sum / N);
  }
  t.diagnostic(`段1〜12 の重さの平均: ${means.map(v => v.toFixed(2)).join(' ')}`);
  for (let i = 2; i < 12; i++) assert.ok(means[i] >= means[i - 1], `段${i + 1}が段${i}より軽い ${means[i]} < ${means[i - 1]}`);
});
test('21節: dlWeight は、けた数の多い計算ほど重い（後ろの0は数えない）', () => {
  const w = (d, prompt) => CORE.dlWeight({ land: 'dl', d, prompt });
  assert.equal(w(9, '12(x＋15)＝12x＋□'), 4);
  assert.equal(w(9, '12(x＋7)＝12x＋□'), 2);
  assert.equal(w(11, '13(4x＋17)＝52x＋□'), 4);
  assert.equal(w(12, '17x＋391＝17(x＋□)'), 6);
  assert.equal(w(5, '17×64＋17×36＝□'), 2.3);   // 17×100
  assert.ok(w(5, '17×8＋17×17＝□') > w(5, '17×8＋17×22＝□'));   // 25 と 30
});

test('checkNumber: 全角・空白・先頭の0・空・記号', () => {
  const q = { answer: 161 };
  for (const s of ['161', '１６１', ' 161 ', '　１61　', '0161', '００161', 161]) assert.deepEqual(CORE.checkNumber(q, s), { ok: true, empty: false }, String(s));
  for (const s of ['160', '1610', '0', '99999999999999999999']) assert.deepEqual(CORE.checkNumber(q, s), { ok: false, empty: false }, s);
  for (const s of ['', '  ', '　', null, undefined, 'abc', '16１x', '-161', '+161', '161.0', '1 61', '①', '16²', '1e2']) {
    assert.deepEqual(CORE.checkNumber(q, s), { ok: false, empty: true }, String(s));
  }
  assert.deepEqual(CORE.checkNumber({ answer: 0 }, '000'), { ok: true, empty: false });
});

/* ---------- ことわざの里 ---------- */
// 出題とは別の書き方の判定: 先に全部の組の関係を表にしておく
const BY_T = new Map(KOTOWAZA.map(x => [x.t, x]));
const LINKS = new Map(KOTOWAZA.map(x => [x.t, new Set()]));
const HEADS_BY_KW = new Map();
for (const x of KOTOWAZA) {
  for (const t of [...x.sim, ...x.opp]) { LINKS.get(x.t).add(t); LINKS.get(t).add(x.t); }
  for (const w of x.kw) HEADS_BY_KW.set(w, (HEADS_BY_KW.get(w) || new Set()).add(x.t));
}
const TWO_STEPS = new Map([...LINKS].map(([t, next]) => [t, new Set([...next].flatMap(n => [n, ...LINKS.get(n)]))]));
function forbiddenFor(head) {
  const out = new Set([head, ...TWO_STEPS.get(head)]);
  for (const w of BY_T.get(head).kw) for (const t of HEADS_BY_KW.get(w)) out.add(t);
  for (const x of KOTOWAZA) if (x.m === BY_T.get(head).m) out.add(x.t);
  return out;
}
const FORBIDDEN = new Map(KOTOWAZA.map(x => [x.t, forbiddenFor(x.t)]));

function checkKj(q) {
  assert.equal(q.choices.length, 4);
  assert.equal(new Set(q.choices).size, 4, '選択肢の重複');
  const asked = BY_T.get(q.t);
  const right = q.choices[q.answerIndex];
  const correct = {
    m2t: s => BY_T.get(s).m === q.prompt,
    t2m: s => s === BY_T.get(q.prompt).m,
    blank: s => q.prompt.replace('〔　　　〕', s) === asked.e,
    sim: s => asked.sim.includes(s),
    opp: s => asked.opp.includes(s)
  }[q.form];
  assert.deepEqual(q.choices.filter(correct), [right], `正解がちょうど1つでない: ${q.form} ${q.t}`);
  assert.equal(q.form === 't2m' ? q.explain.m : q.explain.t, right);
  const { t, y, m, e } = BY_T.get(q.explain.t);
  assert.deepEqual(q.explain, { t, y, m, e });
  if (q.form === 'm2t' || q.form === 'blank') assert.ok(!q.prompt.includes(q.t) && !q.hint.includes(q.t), `答えが見えている: ${q.t}`);
  if (q.form === 'm2t' || q.form === 't2m') assert.ok(!asked.m.includes(q.t), q.t);
  for (const s of q.choices) {
    if (s === right) continue;
    const heads = q.form === 't2m' ? KOTOWAZA.filter(x => x.m === s).map(x => x.t) : [s];
    for (const h of heads) assert.ok(!FORBIDDEN.get(q.t).has(h) && !FORBIDDEN.get(q.explain.t).has(h), `使えない誤答: ${q.t} に ${h}`);
  }
}
const sharesTag = (q, s) => {
  const x = q.form === 't2m' ? KOTOWAZA.find(k => k.m === s) : BY_T.get(s);
  return x.tags.some(v => BY_T.get(q.explain.t).tags.includes(v));
};
const wrongOf = q => q.choices.filter((s, i) => i !== q.answerIndex);

const KJ_FORMS_BY_D = [null, ['m2t'], ['t2m'], ['m2t'], ['blank'], ['m2t', 't2m'], ['sim'], ['t2m'], ['opp', 'sim']];
const hardShare = [];
for (const d of DS) {
  test(`里 d${d}: ${N}問 正解1つ・重複なし・禁止の誤答なし`, () => {
    const forms = new Set();
    let hard = 0;
    eachQuestion('kj', d, q => {
      checkKj(q);
      forms.add(q.form);
      if (d <= 3) assert.equal(BY_T.get(q.t).k, 'ことわざ');
      if (d === 1) assert.ok(wrongOf(q).every(s => !sharesTag(q, s) && BY_T.get(s).k === 'ことわざ'));
      if (q.form === 'sim' || q.form === 'opp' || wrongOf(q).every(s => sharesTag(q, s))) hard++;
    });
    assert.deepEqual([...forms].sort(), (KJ_FORMS_BY_D[d] || ['m2t', 't2m', 'blank', 'sim', 'opp']).slice().sort());
    hardShare[d] = hard / N;
    if (d >= 10) assert.ok(hardShare[d] > hardShare[d - 1], `むずかしい型の割合が増える: ${hardShare.slice(9)}`);
  });
}

test('里: 309件×全部の型の総当たり', () => {
  const rng = CORE.makeRng(77);
  const made = { m2t: 0, t2m: 0, blank: 0, sim: 0, opp: 0 };
  for (const x of KOTOWAZA) {
    for (const form of Object.keys(made)) {
      for (const d of [1, 2, 4, 8, 12]) {
        for (let i = 0; i < 4; i++) {
          const q = CORE.questionFromRef({ land: 'kj', d, t: x.t, form }, rng, CTX);
          if (!q) continue;
          assert.equal(q.t, x.t);
          assert.equal(q.form, form);
          checkKj(q);
          if (d === 12 && i === 0) made[form]++;
        }
      }
    }
  }
  const hasOwnHead = KOTOWAZA.filter(x => x.m.includes(x.t)).length;
  assert.equal(hasOwnHead, 1);
  assert.deepEqual(made, { m2t: 308, t2m: 308, blank: 287, sim: 125, opp: 26 });
});

test('里: データが無い時は、理由の分かるエラーにする', () => {
  assert.throws(() => CORE.genQuestion('kj', 1, CORE.makeRng(1), {}), /ことわざのデータ/);
});

/* ---------- 同じ問題を避ける・作り直す ---------- */
test('recent にある問題は出さない。足りない時も止まらず、いちばん前の物から出す', () => {
  const rng = CORE.makeRng(5);
  const recent = [];
  for (let i = 0; i < 100; i++) {
    const q = CORE.genQuestion('pf', 1, rng, { recent: deepFreeze(recent.slice()) });
    const key = CORE.questionKey(q);
    assert.notEqual(key, recent[recent.length - 1], '直前と同じ');
    if (i < 14) assert.ok(!recent.includes(key), 'd1 の14通りを使い切るまで重複なし');
    recent.push(key);
  }
  assert.equal(new Set(recent).size, 14);
});

test('questionRef から同じ問題を作り直せる。作り直せない物は null', () => {
  const rng = CORE.makeRng(6);
  for (const land of CORE.LANDS) for (const d of DS) for (let i = 0; i < 50; i++) {
    const q = CORE.genQuestion(land, d, rng, CTX);
    const again = CORE.questionFromRef(viaJson(CORE.questionRef(q)), rng, CTX);
    assert.equal(CORE.questionKey(again), CORE.questionKey(q));
    if (land === 'kj') checkKj(again);
    else assert.deepEqual(again, q);
  }
  for (const n of [1, 0, -6, 2.5, 100001, '12', null, 7 * 11, 53]) assert.equal(CORE.questionFromRef({ land: 'pf', d: 1, n }, rng, CTX), null, String(n));
  assert.equal(CORE.questionFromRef({ land: 'kj', d: 1, t: '無い見出し', form: 'm2t' }, rng, CTX), null);
  assert.equal(CORE.questionFromRef({ land: 'kj', d: 1, t: '塞翁が馬', form: 'm2t' }, rng, CTX), null);
  assert.equal(CORE.questionFromRef({ land: 'kj', d: 1, t: '塞翁が馬', form: 'xxx' }, rng, CTX), null);
});

test('壊れたリベンジの控えは null。リベンジの中では別の問題に替わり、経験値は数のまま', () => {
  const rng = CORE.makeRng(7);
  const good = CORE.genQuestion('mul', 3, rng, CTX);
  const broken = [{}, { land: 'zz', d: 2 }, { land: 'mul' }, { land: 'pf', d: 'x' }, { land: 'dl', d: 3, prompt: '□' },
    ...['d', 'answer', 'prompt', 'explain', 'hint'].map(k => Object.assign({}, good, { [k]: null })), Object.assign({}, good, { d: 13 })];
  for (const ref of broken) assert.equal(CORE.questionFromRef(ref, rng, CTX), null, JSON.stringify(ref));
  const run = play({ mode: 'review', questions: broken }, broken.map(() => 'first'), rng);
  assert.ok(run.results.every(r => Number.isInteger(r.xp) && r.xp > 0 && r.q.prompt !== null));
});
test('むずかしい段のことわざは、作り直しても まぎらわしい誤答のまま', () => {
  const rng = CORE.makeRng(8);
  for (const d of [9, 12]) for (const x of KOTOWAZA.filter(k => k.tags.includes('気持ち・態度') && k.k === 'ことわざ' && !k.m.includes(k.t))) {
    const q = CORE.questionFromRef({ land: 'kj', d, t: x.t, form: 'm2t' }, rng, CTX);
    assert.ok(wrongOf(q).every(s => sharesTag(q, s)), x.t);
  }
});

/* ---------- 経験値・レベル・ちから ---------- */
test('1問の経験値（20節: 解き方を見た問題は 0）', () => {
  const xp = o => CORE.xpForAnswer(Object.assign({ d: 3, attempt: 'first', combo: 1 }, o));
  assert.equal(xp({}), 20);
  assert.equal(xp({ attempt: 'retry', combo: 0 }), 10);
  for (let d = 1; d <= 12; d++) assert.equal(xp({ d, attempt: 'shown', combo: 0 }), 0);
  assert.deepEqual([2, 3, 4, 5, 9, 10, 30].map(combo => xp({ combo })), [20, 22, 22, 24, 24, 26, 26]);
  assert.equal(xp({ review: true }), 30);
  assert.equal(xp({ replayHalf: true }), 10);
  assert.equal(xp({ kira: true }), 40);
  assert.equal(xp({ kira: true, review: true, attempt: 'shown', combo: 0 }), 0);
  assert.throws(() => xp({ attempt: 'first?' }));
  for (const attempt of ['first', 'retry']) for (let d = 2; d <= 12; d++) assert.ok(xp({ d, attempt }) > xp({ d: d - 1, attempt }));
  assert.equal(CORE.clearBonus({ d: 1 }), 30);
  assert.equal(CORE.clearBonus({ d: 8, boss: true }), 200);
});

test('レベルは T(L)=10(L−1)(L+2) で単調・上限99', () => {
  assert.deepEqual([1, 2, 10, 50, 99].map(CORE.totalForLevel), [0, 40, 1080, 25480, 98980]);
  for (let L = 1; L <= 99; L++) {
    assert.equal(CORE.totalForLevel(L), 10 * (L - 1) * (L + 2));
    assert.equal(CORE.levelFromXp(CORE.totalForLevel(L)).level, L);
    if (L > 1) assert.equal(CORE.levelFromXp(CORE.totalForLevel(L) - 1).level, L - 1);
  }
  let before = 1;
  for (let xp = 0; xp <= 120000; xp += 7) {
    const r = CORE.levelFromXp(xp);
    assert.ok(r.level >= before && r.into >= 0 && (r.level === 99 ? r.need === 0 : r.into < r.need));
    before = r.level;
  }
  assert.deepEqual(CORE.levelFromXp(100000), { level: 99, into: 1020, need: 0 });
  for (const bad of [-5, NaN, undefined]) assert.equal(CORE.levelFromXp(bad).level, 1);
});

test('称号・相棒の姿（20節: 進化は 1・4・10・18・28・40）・開く物', () => {
  assert.deepEqual(CORE.TITLES.map(t => t.level), [1, 5, 10, 15, 20, 30, 40, 50, 65, 80, 99]);
  assert.equal(new Set(CORE.TITLES.map(t => t.name)).size, 11);
  assert.deepEqual([1, 4, 5, 98, 99].map(L => CORE.titleFor(L).no), [1, 1, 2, 10, 11]);
  assert.deepEqual([1, 3, 4, 9, 10, 17, 18, 27, 28, 39, 40, 99].map(CORE.companionFormFor), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(CORE.unlocksAt), [[], ['speed'], ['trial'], [], ['tower'], [], ['solo']]);   // 21節: ひとりは7
  assert.deepEqual(CORE.COMPANION_LEVELS, [1, 4, 10, 18, 28, 40]);
});

test('21節: 相棒のちから（進化するたびに1つ・前のちからは残る）', () => {
  assert.deepEqual(CORE.PERKS.map(p => [p.form, p.level, p.name]), [[2, 4, 'ほのおの コンボ'], [3, 10, 'まもりの たて'], [4, 18, '大ジャンプ'], [5, 28, 'たからの はな'], [6, 40, 'でんせつの きずな']]);
  assert.ok(CORE.PERKS.every(p => p.text && CORE.companionFormFor(p.level) === p.form && CORE.companionFormFor(p.level - 1) === p.form - 1));
  const list = level => { const p = CORE.perks(level); return [p.comboMul, p.bossShields, p.towerSkip, p.clearMul, p.xpMul]; };
  for (const [level, want] of [[1, [1, 3, 2, 1, 1]], [3, [1, 3, 2, 1, 1]], [4, [2, 3, 2, 1, 1]], [10, [2, 4, 2, 1, 1]], [18, [2, 4, 3, 1, 1]], [28, [2, 4, 3, 1.5, 1]], [40, [2, 4, 3, 1.5, 1.1]], [99, [2, 4, 3, 1.5, 1.1]]]) {
    assert.deepEqual(list(level), want, `レベル${level}`);
  }
  assert.deepEqual([10, 30, 100, 110, 9, 0].map(n => CORE.withPerk(n, 1.1)), [11, 33, 110, 121, 9, 0], '小数の端数で1ずれない');
});
test('21節: 道しるべは、開く遊び・進化・称号のうち いちばん近い物', () => {
  const see = level => { const m = CORE.nextMilestone(level); return m && [m.level, m.kind, m.what || m.no || m.perk.id]; };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 10, 15, 18, 40, 80, 98].map(see), [[2, 'unlock', 'speed'], [3, 'unlock', 'trial'], [4, 'evolve', 'combo'], [5, 'unlock', 'tower'],
    [7, 'unlock', 'solo'], [7, 'unlock', 'solo'], [10, 'evolve', 'shield'], [15, 'title', 4], [18, 'evolve', 'jump'], [20, 'title', 5], [50, 'title', 8], [99, 'title', 11], [99, 'title', 11]]);
  assert.equal(CORE.nextMilestone(99), null);
  for (let level = 1; level < 99; level++) {
    const m = CORE.nextMilestone(level);
    assert.ok(m.level > level && m.label.length > 0);
    // 間に見落としが無い
    for (let l = level + 1; l < m.level; l++) assert.ok(!CORE.unlocksAt(l).length && CORE.companionFormFor(l) === CORE.companionFormFor(level) && CORE.titleFor(l).no === CORE.titleFor(level).no);
  }
});
test('21節: firstMeet は、168個どの素数も、返した所で本当に出る・それより手前では出ない', () => {
  const rng = CORE.makeRng(51), DRAWS = 40000;
  const seen = ds => { const out = new Set(); for (const d of ds) for (let i = 0; i < DRAWS / ds.length; i++) for (const p of CORE.genQuestion('pf', d, rng, {}).factors) out.add(p); return out; };
  // 段は本物の回から取る（ステージ・ボス・塔の階で、森の問題が出る段）
  const dsOf = (params, runs) => { const out = new Set(); for (let i = 0; i < runs; i++) for (const r of play(params, times(CORE.runSummary(CORE.startRun(params)).total, F), rng).results) if (r.q.land === 'pf') out.add(r.d); return [...out]; };
  const byStage = [null];
  for (let stage = 1; stage <= 8; stage++) byStage.push(seen(dsOf({ mode: 'stage', land: 'pf', stage }, stage === 8 ? 20 : 1)));
  const floors = [...new Set(CORE.PRIMES.map(CORE.firstMeet).filter(m => m && m.tower).map(m => m.floor))];
  const byFloor = Object.fromEntries(floors.map(floor => [floor, seen(dsOf({ mode: 'tower', floor }, 1))]));
  for (const p of CORE.PRIMES) {
    const m = CORE.firstMeet(p);
    if (m.tower) {
      assert.ok(byFloor[m.floor].has(p), `${p} が塔の${m.floor}階で出ない`);
      assert.ok(byStage.slice(1).every(set => !set.has(p)), `${p} はステージで出る`);
    } else {
      assert.equal(m.land, 'pf');
      assert.ok(byStage[m.stage].has(p), `${p} がステージ${m.stage}で出ない`);
      assert.ok(byStage.slice(1, m.stage).every(set => !set.has(p)), `${p} はもっと手前で出る`);
    }
  }
  assert.ok(floors.length > 0 && floors.every(f => f <= 45));
  for (const bad of [1, 4, 0, 1009, '7', null]) assert.equal(CORE.firstMeet(bad), null, String(bad));
});

// 1問あたりの平均の動き。上限・下限に当たらない真ん中（6）から毎回はかる
function meanStep(rate, seed) {
  const rng = CORE.makeRng(seed);
  let sum = 0;
  for (let i = 0; i < 10000; i++) sum += CORE.updateRating(6, rng() < rate, 6) - 6;
  return sum / 10000;
}
test('ちから r: 正答率85%でほぼ動かず、90%で上がり80%で下がる', () => {
  assert.ok(Math.abs(meanStep(0.85, 1)) < 0.01, String(meanStep(0.85, 1)));
  assert.ok(meanStep(0.90, 1) > 0.02);
  assert.ok(meanStep(0.80, 1) < -0.02);
});
test('ちから r: 範囲と、ちからに合わない問題', () => {
  assert.equal(CORE.RATING_START, 1);
  assert.equal(CORE.updateRating(5, true, 5), 5.1);
  assert.equal(CORE.updateRating(5, false, 5), 4.45);
  assert.equal(CORE.updateRating(12, true, 12), 12);
  assert.equal(CORE.updateRating(1, false, 1), 1);
  assert.equal(CORE.updateRating(5, true, 4), 5, '1以上やさしい問題の正解では上げない');
  assert.equal(CORE.updateRating(5, true, 4.5), 5.1);
  assert.equal(CORE.updateRating(5, false, 6), 5, '1以上むずかしい問題のまちがいでは下げない');
  assert.equal(CORE.updateRating(5, true, 6), 5.1);
  assert.equal(CORE.updateRating(5, false, 4), 4.45);
});

/* ---------- ステージの進行 ---------- */
// outcomes は1問ごとの結果。問題は1問ごとに JSON にして戻す（保存して再読み込みした時と同じ道）
function play(params, outcomes, rng, ctx) {
  let run = CORE.startRun(params);
  for (const solvedBy of outcomes) {
    run = deepFreeze(viaJson(CORE.runNextQuestion(run, rng, ctx || CTX)));
    assert.equal(CORE.runNextQuestion(run, rng, ctx || CTX), run, '答えていない問題があれば、そのまま');
    run = deepFreeze(viaJson(CORE.runAnswer(run, { solvedBy })));
  }
  return run;
}
const F = 'first', R = 'retry', S = 'shown';
const times = (n, v) => new Array(n).fill(v);

test('問題数と、終わった後の手', () => {
  const rng = CORE.makeRng(11);
  const total = p => CORE.runSummary(CORE.startRun(p)).total;
  assert.deepEqual(CORE.LANDS.map(land => total({ mode: 'stage', land, stage: 1 })), [10, 6, 6, 10]);   // 21節: 里と森は10問
  assert.deepEqual(CORE.LANDS.map(land => total({ mode: 'stage', land, stage: 8 })), [10, 10, 10, 10]);
  assert.equal(total({ mode: 'trial', land: 'pf', stage: 3 }), 3);
  assert.equal(total({ mode: 'tower', floor: 1 }), 5);
  assert.equal(total({ mode: 'chest', land: 'pf', stage: 3 }), 1);
  const end = play({ mode: 'stage', land: 'mul', stage: 1 }, times(6, F), rng);
  assert.equal(CORE.runNextQuestion(end, rng, CTX), end);
  assert.equal(CORE.runAnswer(end, { solvedBy: F }), end, '二度押しで増えない');
  for (const bad of [{ mode: 'x' }, { mode: 'stage', land: 'x', stage: 1 }, { mode: 'review', questions: [] }]) assert.throws(() => CORE.startRun(bad));
});

test('★・経験値・おまけ・1問ごとの値', () => {
  const rng = CORE.makeRng(12);
  const sum = outs => CORE.runSummary(play({ mode: 'stage', land: 'mul', stage: 2 }, outs, rng));
  const perfect = sum(times(6, F));
  assert.deepEqual([perfect.cleared, perfect.stars, perfect.firstCount, perfect.total, perfect.comboMax], [true, 3, 6, 6, 6]);
  assert.deepEqual(perfect.xp, { first: 16 + 16 + 18 + 18 + 20 + 20, retry: 0, bonus: 40, total: 148 });   // 21節: 内訳つき
  assert.equal(sum([F, F, F, F, F, R]).stars, 2);
  assert.equal(sum([F, F, F, F, R, R]).stars, 1, '4/6 は8割に足りない');
  // 20節: 全部の解き方を見た時は、★もクリアも無い
  assert.deepEqual([sum(times(6, S)).cleared, sum(times(6, S)).stars, sum(times(6, S)).xp.total], [false, 0, 0]);
  const half = sum([F, F, F]);
  assert.deepEqual([half.done, half.cleared, half.stars, half.xp.total], [false, false, 0, 0]);   // 21節: とちゅうは0
  const run = play({ mode: 'stage', land: 'mul', stage: 2 }, [F, F, R, F], rng);
  assert.deepEqual(run.results.map(r => [r.d, r.solvedBy, r.combo, r.xp]), [[2, F, 1, 16], [2, F, 2, 16], [2, R, 0, 8], [2, F, 1, 16]]);
  const boss = outs => {
    const s = CORE.runSummary(play({ mode: 'stage', land: 'mul', stage: 8 }, outs, rng));
    return [s.cleared, s.stars, s.xp.bonus, s.shieldsLeft];
  };
  assert.deepEqual(boss(times(10, F)), [true, 3, 200, 3]);
  assert.deepEqual(boss([...times(8, F), R, R]), [true, 2, 200, 3], '21節: 8割ちょうどは★2');
  assert.deepEqual(boss([...times(7, F), R, R, R]), [true, 1, 200, 3]);
  assert.deepEqual(boss([...times(6, F), R, R, S, S]), [true, 1, 200, 1]);
});

test('21節: ★は、どの国もボスも、全部いっぱつ＝3・8割以上＝2・それ未満のクリア＝1', () => {
  const rng = CORE.makeRng(46);
  const stars = (land, stage) => {
    const { total } = CORE.runSummary(CORE.startRun({ mode: 'stage', land, stage }));
    return Array.from({ length: total + 1 }, (_, firsts) => CORE.runSummary(play({ mode: 'stage', land, stage }, [...times(firsts, F), ...times(total - firsts, R)], rng)).stars);
  };
  const want = { pf: [0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3], mul: [0, 0, 0, 1, 1, 2, 3], dl: [0, 0, 0, 1, 1, 2, 3], kj: [0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 3] };
  for (const land of CORE.LANDS) {
    assert.deepEqual(stars(land, 3), want[land], land);
    assert.deepEqual(stars(land, 8), land === 'kj' ? want.kj : [0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3], `${land}のボス`);
  }
});

test('2問続けてまちがえたら、次の1問だけ1段やさしく', () => {
  const rng = CORE.makeRng(13);
  const ds = (stage, outs) => play({ mode: 'stage', land: 'kj', stage }, outs, rng).results.map(r => [r.d, r.eased]);
  assert.deepEqual(ds(3, [R, S, F, F, R, F]), [[3, false], [3, false], [2, true], [3, false], [3, false], [3, false]]);
  assert.deepEqual(ds(3, times(8, S)).map(r => r[0]), [3, 3, 2, 3, 2, 3, 2, 3], 'やさしい1問が続かない');
  assert.deepEqual(ds(1, [R, R, F])[2], [1, true], '下限は1');
  const trial = play({ mode: 'trial', land: 'pf', stage: 5 }, [R, R, F], rng);
  assert.deepEqual(trial.results.map(r => r.d), [5, 5, 5], 'ちからだめしではやさしくしない');
});

test('ボス: 段は6〜8のまぜ・まもりは解き方を見た問題ごとに1枚・3枚割れたらにげる', () => {
  const rng = CORE.makeRng(14);
  const seen = new Set();
  for (let i = 0; i < 60; i++) for (const r of play({ mode: 'stage', land: 'dl', stage: 8 }, times(10, F), rng).results) seen.add(r.d);
  assert.deepEqual([...seen].sort(), [6, 7, 8]);
  const run = play({ mode: 'stage', land: 'pf', stage: 8 }, [S, F, S, R], rng);
  assert.equal(CORE.runSummary(run).shieldsLeft, 1);
  // 21節: まもりは割れないが、いっぱつが足りないのでクリアではない
  const allRetry = CORE.runSummary(play({ mode: 'stage', land: 'pf', stage: 8 }, times(10, R), rng));
  assert.deepEqual([allRetry.cleared, allRetry.escaped, allRetry.stars, allRetry.shieldsLeft], [false, false, 0, 3], '自分で解けた問題では割れない');
  const lost = play({ mode: 'stage', land: 'pf', stage: 8 }, [S, F, S, R, S], rng);
  const s = CORE.runSummary(lost);
  assert.deepEqual([s.done, s.escaped, s.cleared, s.stars, s.shields, s.shieldsLeft], [true, true, false, 0, 3, 0]);
  assert.deepEqual(s.xp, { first: 0, retry: 0, bonus: 0, total: 0 }, '21節: にげられたら経験値は無い');
  assert.equal(CORE.runNextQuestion(lost, rng, CTX), lost);
});

test('ちからだめし・たからばこ・リベンジ', () => {
  const rng = CORE.makeRng(15);
  const trial = outs => CORE.runSummary(play({ mode: 'trial', land: 'dl', stage: 4 }, outs, rng));
  assert.deepEqual([trial([F, F, F]).cleared, trial([F, R, F]).cleared, trial([F, F, F]).xp.bonus], [true, false, 0]);
  const chest = (stage, out) => play({ mode: 'chest', land: 'mul', stage }, [out], rng);
  assert.deepEqual([1, 8].map(s => chest(s, F).results[0].d), [3, 10]);
  // 21節: たからばこは いっぱつの時だけ（段3の1問 20＋おまけ 50）
  assert.deepEqual([F, R, S].map(o => { const m = CORE.runSummary(chest(1, o)); return [m.cleared, m.xp.total]; }), [[true, 70], [false, 0], [false, 0]]);
  const refs = [{ land: 'pf', d: 3, n: 60 }, { land: 'kj', d: 6, t: '花に嵐', form: 'sim' }, { land: 'kj', d: 6, t: '消えた見出し', form: 'sim' }];
  const review = play({ mode: 'review', questions: refs }, [F, R, F], rng);
  assert.equal(review.results[0].q.n, 60);
  assert.equal(review.results[1].q.t, '花に嵐');
  assert.equal(review.results[2].q.land, 'kj', '作り直せない物は、同じ国・段の別の問題に替える');
  assert.equal(review.results[1].xp, 24);
  assert.deepEqual(CORE.runSummary(review).items.missed, [refs[1]]);
});

test('21節: クリアの決まり（ステージ・里・ボス）と、届かなければ経験値は全部0', () => {
  const rng = CORE.makeRng(21);
  const sum = (land, stage, outs) => CORE.runSummary(play({ mode: 'stage', land, stage }, outs, rng));
  const cases = [   // [国, ステージ, 結果, クリアか, needFirst, maxShown]
    ['mul', 3, [F, F, F, R, S, S], true, 3, 2], ['mul', 3, [F, F, F, S, S, S], false, 3, 2], ['mul', 3, [F, F, R, R, R, R], false, 3, 2],
    ['pf', 3, [...times(5, F), R, R, S, S, S], true, 5, 3], ['pf', 3, [...times(6, F), S, S, S, S], false, 5, 3], ['pf', 3, [...times(4, F), ...times(6, R)], false, 5, 3],
    ['kj', 3, [...times(7, F), S, S, S], true, 7, 3], ['kj', 3, [...times(6, F), ...times(4, R)], false, 7, 3],
    ['pf', 8, [...times(6, F), R, R, S, S], true, 6, 2], ['pf', 8, [...times(5, F), ...times(5, R)], false, 6, 2], ['dl', 8, [...times(7, F), S, S, S], false, 6, 2],
    ['kj', 8, [...times(7, F), R, S, S], true, 7, 2], ['kj', 8, [...times(6, F), ...times(4, R)], false, 7, 2]
  ];
  for (const [land, stage, outs, cleared, needFirst, maxShown] of cases) {
    const s = sum(land, stage, outs);
    assert.deepEqual([s.done, s.cleared, s.stars > 0, s.xp.total > 0], [true, cleared, cleared, cleared], `${land}${stage} ${outs.join()}`);
    assert.deepEqual([s.needFirst, s.maxShown, s.shownCount], [needFirst, maxShown, outs.filter(o => o === S).length]);
    assert.equal(s.xp.total, s.xp.first + s.xp.retry + s.xp.bonus);
  }
  const need = p => { const s = CORE.runSummary(CORE.startRun(p)); return [s.needFirst, s.maxShown]; };
  assert.deepEqual(need({ mode: 'trial', land: 'pf', stage: 3 }), [3, null]);
  assert.deepEqual(need({ mode: 'chest', land: 'pf', stage: 3 }), [1, null]);
  assert.deepEqual([need({ mode: 'tower', floor: 4 }), need({ mode: 'tower', floor: 5 })], [[3, null], [4, null]]);
});

test('21節: 経験値の内訳と、相棒のちからの倍率', () => {
  const rng = CORE.makeRng(41);
  const stage = (level, over) => CORE.runSummary(play({ mode: 'stage', land: 'mul', stage: 2, level, ...over }, [F, F, F, R, F, S], rng)).xp;
  assert.deepEqual(stage(1), { first: 16 + 16 + 18 + 16, retry: 8, bonus: 40, total: 114 });
  assert.deepEqual(stage(4), { first: 16 + 16 + 20 + 16, retry: 8, bonus: 40, total: 116 }, 'コンボのおまけが2倍');
  assert.deepEqual(stage(28), { first: 68, retry: 8, bonus: 60, total: 136 }, 'クリアのおまけが1.5倍');
  assert.deepEqual(stage(40), { first: 74, retry: 8, bonus: 66, total: 148 }, 'ぜんぶ1.1倍（切り捨て）');
  assert.deepEqual(stage(1, { replayHalf: true }), { first: 8 + 8 + 9 + 8, retry: 4, bonus: 20, total: 57 });
  // まもりの たて: 4つになり、解き方を見てよい数も1つ増える
  const boss = CORE.runSummary(play({ mode: 'stage', land: 'mul', stage: 8, level: 10 }, [...times(7, F), S, S, S], rng));
  assert.deepEqual([boss.cleared, boss.shields, boss.shieldsLeft, boss.maxShown], [true, 4, 1, 3]);
  // 大ジャンプ: 3階。番人の階は飛びこせない
  const climb = (floor, level) => CORE.runSummary(play({ mode: 'tower', floor, level }, times(5, F), rng)).climb;
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(f => climb(f, 18)), [3, 3, 2, 1, 1, 3]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(f => climb(f, 17)), [2, 2, 2, 1, 1, 2]);
});

test('21節: リベンジは前から3問・全部いっぱつの時だけ経験値', () => {
  const rng = CORE.makeRng(42);
  const refs = [60, 84, 90, 70].map(n => ({ land: 'pf', d: 3, n }));
  const sum = outs => CORE.runSummary(play({ mode: 'review', questions: refs }, outs, rng));
  assert.deepEqual([sum([F, F, F]).total, sum([F, F, F]).needFirst, sum([F, F, F]).cleared], [3, 3, true]);
  assert.ok(sum([F, F, F]).xp.total >= 30 + 30 + 33 && sum([F, F, F]).xp.bonus === 0);
  for (const outs of [[F, R, F], [F, F, S]]) assert.deepEqual([sum(outs).done, sum(outs).cleared, sum(outs).xp.total], [true, false, 0]);
  // 1〜2問の回は、遊べるが経験値は無い
  for (const n of [1, 2]) {
    const short = CORE.runSummary(play({ mode: 'review', questions: refs.slice(0, n) }, times(n, F), rng));
    assert.deepEqual([short.done, short.cleared, short.xp], [true, true, { first: 0, retry: 0, bonus: 0, total: 0 }]);
  }
});

test('21節: やさしい回は、全部の問題でヒントを先に出し、★は1まで。決まりと経験値は同じ', () => {
  const rng = CORE.makeRng(43);
  for (const land of CORE.LANDS) for (const stage of [2, 8]) {
    const params = { mode: 'stage', land, stage, assist: true }, n = CORE.runSummary(CORE.startRun(params)).total;
    const run = play(params, times(n, F), rng), s = CORE.runSummary(run);
    assert.ok(run.results.every(r => r.eased && r.q.hint));
    assert.deepEqual([s.cleared, s.stars], [true, 1]);
    const plain = CORE.runSummary(CORE.startRun({ mode: 'stage', land, stage }));
    assert.deepEqual([s.needFirst, s.maxShown, s.total], [plain.needFirst, plain.maxShown, plain.total]);
  }
  const easy = CORE.runSummary(play({ mode: 'stage', land: 'dl', stage: 2, assist: true }, times(6, F), rng));
  assert.deepEqual(easy.xp, { first: 108, retry: 0, bonus: 40, total: 148 });
  // 2問続けてまちがえた後に1段やさしくするのは、やさしい回でも同じ
  assert.deepEqual(play({ mode: 'stage', land: 'dl', stage: 3, assist: true }, [R, S, F, F], rng).results.map(r => r.d), [3, 3, 2, 3]);
  assert.equal(CORE.startRun({ mode: 'trial', land: 'pf', stage: 3, assist: true }).assist, false, 'ステージのほかには無い');
});

test('21節: ことわざのヒントは、選択肢を減らさない', () => {
  const rng = CORE.makeRng(44);
  for (let stage = 1; stage <= 8; stage++) for (const assist of [false, true]) {
    for (const { q } of play({ mode: 'stage', land: 'kj', stage, assist }, times(10, F), rng).results) {
      assert.deepEqual([q.choices.length, new Set(q.choices).size], [4, 4]);
      assert.ok(typeof q.hint === 'string' && !q.choices.includes(q.hint));
      assert.ok(!('removed' in q), '消した選択肢を持たない');
    }
  }
});

test('21節: 前の版で始めた回（held が無い・まもりの数などが無い）の続きは、もう入っている経験値を二重に数えない', () => {
  const rng = CORE.makeRng(45);
  // 前の版の回: 答えた時に経験値が入っている
  const old = play({ mode: 'stage', land: 'mul', stage: 2 }, [F, F, R], rng);
  const before = viaJson(old);
  delete before.perks; delete before.assist; delete before.lowered;
  before.rating = null;
  for (const r of before.results) { delete r.held; delete r.lowered; }
  const finish = (run, outs) => outs.reduce((x, solvedBy) => CORE.runAnswer(CORE.runNextQuestion(x, rng, CTX), { solvedBy }), run);
  const s = CORE.runSummary(finish(before, [F, F, S]));
  assert.deepEqual([s.cleared, s.xp], [true, { first: 32, retry: 0, bonus: 40, total: 72 }], '残りの答えの分と、おまけだけ');
  assert.deepEqual(CORE.runSummary(finish(before, [S, S, S])).xp.total, 0);
  // 里の途中（前は8問）でも、10問まで続けられる。ボスのまもりは3つのまま
  const kj = viaJson(play({ mode: 'stage', land: 'kj', stage: 1 }, times(7, F), rng));
  delete kj.perks;
  assert.deepEqual([CORE.runSummary(kj).done, CORE.runSummary(finish(kj, [F, F, F])).cleared], [false, true]);
  const boss = viaJson(CORE.startRun({ mode: 'stage', land: 'pf', stage: 8 })); delete boss.perks;
  assert.equal(CORE.runSummary(boss).shieldsLeft, 3);
});

test('公開した決まりの値と国の名前（20節）は書き換えられない', () => {
  assert.deepEqual(CORE.RULES, {   // 21節: 里と森は10問・ボスで要るいっぱつ・リベンジの数・ステージの数と段の上限
    STAGES: 8, D_MAX: 12, STAGE_QUESTIONS: { pf: 10, mul: 6, dl: 6, kj: 10 }, BOSS_STAGE: 8, BOSS_QUESTIONS: 10, BOSS_NEED_FIRST: { pf: 6, mul: 6, dl: 6, kj: 7 },
    BOSS_SHIELDS: 3, TRIAL_QUESTIONS: 3, REVIEW_QUESTIONS: 3, REVIEW_XP_RUNS_PER_DAY: 3,
    TOWER_QUESTIONS: 5, TOWER_PASS: 3, TOWER_GUARD_PASS: 4, TOWER_GUARD_EVERY: 5, TOWER_D_MAX: 12, TOWER_SKIP: 2
  });
  assert.deepEqual(CORE.LAND_NAMES, { pf: '素因数の森', mul: 'かけ算の峠', dl: '分配の塔', kj: 'ことわざの里' });
  for (const o of [CORE.RULES, CORE.RULES.STAGE_QUESTIONS, CORE.RULES.BOSS_NEED_FIRST, CORE.LAND_NAMES, CORE.PERKS, CORE.PERKS[0], CORE.COMPANION_LEVELS]) assert.ok(Object.isFrozen(o));
});

test('塔（20節）: 教科を順ぐり・段は階だけで決まる・番人は+1で4問・とびのぼり', () => {
  const rng = CORE.makeRng(16);
  const tower = (floor, outs, level) => play({ mode: 'tower', floor, level }, outs, rng);
  assert.deepEqual([1, 4, 5, 8, 9, 44, 45, 500].map(CORE.towerD), [1, 1, 2, 2, 3, 11, 12, 12]);
  for (let floor = 2; floor <= 300; floor++) assert.ok(CORE.towerD(floor) >= CORE.towerD(floor - 1));
  assert.equal(CORE.towerD(Infinity), CORE.RULES.TOWER_D_MAX);
  assert.deepEqual([1, 5, 9, 10].map(CORE.isGuardFloor), [false, true, false, true]);
  assert.deepEqual([1, 2.4, 2.5, 3, 4, 9, 12].map(CORE.towerStartFloor), [1, 1, 5, 5, 9, 29, 29]);
  for (const level of [1, 99, undefined]) {   // レベルが違っても同じ（21節: 使われていない rating を外した）
    assert.deepEqual(tower(9, times(5, F), level).results.map(r => [r.q.land, r.d]), [['pf', 3], ['mul', 3], ['dl', 3], ['kj', 3], ['pf', 3]]);
  }
  assert.deepEqual(tower(2, times(5, F)).results.map(r => r.q.land), ['mul', 'dl', 'kj', 'pf', 'mul']);
  assert.deepEqual([5, 60].map(floor => tower(floor, times(5, F)).results[0].d), [3, 12]);
  const end = (floor, outs) => { const s = CORE.runSummary(tower(floor, outs)); return [s.cleared, s.climb]; };
  assert.deepEqual(end(1, [F, R, F, S, F]), [true, 1]);
  assert.deepEqual(end(1, [F, R, F, S, R]), [false, 0]);
  assert.deepEqual(end(1, times(5, F)), [true, 2]);
  assert.equal(CORE.RULES.TOWER_SKIP, 2, '公開した数と、とびのぼりで のぼる階が同じ');
  assert.deepEqual(end(4, times(5, F)), [true, 1], '番人の階は飛びこせない');
  assert.deepEqual([end(5, [F, F, F, F, S]), end(5, [F, F, F, R, R]), end(5, times(5, F))], [[true, 1], [false, 0], [true, 1]]);
  assert.equal(CORE.runSummary(play({ mode: 'stage', land: 'pf', stage: 2 }, times(6, F), rng)).climb, 0);
});

test('21節: 塔の通過に要る いっぱつの数は、45階・65階で増え、階について下がらない（番人は番人どうし）', () => {
  const at = list => list.map(CORE.towerPass);
  assert.deepEqual(at([1, 4, 44, 46, 49, 64, 66, 999]), [3, 3, 3, 4, 4, 4, 5, 5]);
  assert.deepEqual(at([5, 40, 45, 50, 65, 70, 1000]), [4, 4, 5, 5, 5, 5, 5]);
  const last = { true: 0, false: 0 };
  for (let floor = 1; floor <= 300; floor++) {
    const guard = CORE.isGuardFloor(floor), n = CORE.towerPass(floor);
    assert.ok(n >= last[guard] && n <= CORE.RULES.TOWER_QUESTIONS, String(floor));
    last[guard] = n;
    assert.equal(CORE.runSummary(CORE.startRun({ mode: 'tower', floor })).needFirst, n);
    if (floor > 1) assert.ok(CORE.towerD(floor) >= CORE.towerD(floor - 1));
  }
  const rng = CORE.makeRng(46), end = (floor, firsts) => CORE.runSummary(play({ mode: 'tower', floor }, [...times(firsts, F), ...times(5 - firsts, R)], rng)).cleared;
  assert.deepEqual([end(46, 3), end(46, 4), end(45, 4), end(45, 5), end(66, 4), end(66, 5)], [false, true, false, true, false, true]);
});

test('21節: 塔の1つの階に、里の問題は1問まで。ほかの国は片寄らない', () => {
  const rng = CORE.makeRng(47), count = {};
  for (let floor = 1; floor <= 60; floor++) {
    const lands = play({ mode: 'tower', floor }, times(5, F), rng).results.map(r => r.q.land);
    assert.equal(lands.filter(l => l === 'kj').length, 1, `${floor}階 ${lands}`);
    assert.equal(new Set(lands).size, 4, `${floor}階 ${lands}`);
    lands.forEach(l => { count[l] = (count[l] || 0) + 1; });
  }
  assert.deepEqual(count, { pf: 80, mul: 80, dl: 80, kj: 60 });
});

test('21節: 前の版で始めたリベンジ（4問以上・途中）は、もとの問題数のまま終えられる', () => {
  const rng = CORE.makeRng(48), refs = [12, 18, 20, 28, 45].map(n => ({ land: 'pf', d: 2, n }));
  for (let done = 0; done <= 4; done++) for (const last of [F, R]) {
    let run = viaJson({ ...CORE.startRun({ mode: 'review', questions: refs }), questions: refs });
    delete run.perks; delete run.assist; delete run.lowered;
    for (let i = 0; i < 5; i++) {
      run = CORE.runAnswer(CORE.runNextQuestion(run, rng, CTX), { solvedBy: i === 4 ? last : F });
      if (i < done) { delete run.results[i].held; delete run.results[i].lowered; }   // 前の版で答えた分
    }
    const s = CORE.runSummary(run), left = run.results.slice(done).reduce((n, r) => n + r.xp, 0);
    assert.deepEqual([s.done, s.answered, s.cleared, s.xp.total], [true, 5, last === F, last === F ? left : 0]);
  }
});

test('塔（20節）: ことわざのデータが無い時は、ほかの国の問題だけを出す', () => {
  const rng = CORE.makeRng(22), seen = new Set();
  for (const ctx of [{}, { kotowaza: [] }]) for (let floor = 1; floor <= 12; floor++) {
    for (const r of play({ mode: 'tower', floor }, times(5, F), rng, ctx).results) seen.add(r.q.land);
  }
  assert.deepEqual([...seen].sort(), ['dl', 'mul', 'pf']);
});

/* ---------- 20節の合格の線（模擬）。21節の「遊び方×役」の表は state.test.js に置く ---------- */
// 段ごとに正答率が下がる子。half の段で五分、1段むずかしくなるごとに対数オッズが 0.5 下がる
function climbTower(half, tries, seed) {
  const rng = CORE.makeRng(seed);
  let floor = 1;
  for (let i = 1; i <= tries; i++) {
    let run = CORE.startRun({ mode: 'tower', floor });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, CTX);
      run = CORE.runAnswer(run, { solvedBy: rng() < 1 / (1 + Math.exp(0.5 * (run.q.d - half))) ? F : R });
    }
    floor += CORE.runSummary(run).climb;
    if (floor >= 100) return { floor, tries: i };
  }
  return { floor, tries };
}
// 21節（21-9）の線。65階から上は、いちばん上の段を5問ともいっぱつが続く腕だめし
test('20節・21節: 塔は力の分だけのぼれる（段3で五分なら2000回で40階に届かず、段10で五分なら500回で45階、段12で五分なら1100回以内に100階）', t => {
  const people = (half, tries, n) => Array.from({ length: n }, (_, i) => climbTower(half, tries, 25 + i));
  const low = people(3, 2000, 3), high = people(10, 500, 10), top = people(12, 1100, 10);
  t.diagnostic(`段3で五分（2000回）: ${low.map(p => p.floor).join(' ')}階 ／ 段10で五分（500回）: ${high.map(p => p.floor).join(' ')}階 ／ 段12で五分が100階に届いた回: ${top.map(p => (p.floor >= 100 ? p.tries : `${p.floor}階まで`)).join(' ')}`);
  assert.ok(low.every(p => p.floor < 40));
  assert.ok(high.every(p => p.floor >= 45));
  assert.ok(top.every(p => p.floor >= 100));
});

test('1つのステージの中で同じ問題を2回出さない', () => {
  for (const land of CORE.LANDS) for (let stage = 1; stage <= 8; stage++) for (let seed = 0; seed < 100; seed++) {
    const outs = land === 'pf' && stage === 1 ? [F, F, S, S, F, F, F, F, F, F] : times(CORE.runSummary(CORE.startRun({ mode: 'stage', land, stage })).total, F);
    const keys = play({ mode: 'stage', land, stage }, outs, CORE.makeRng(seed)).results.map(r => CORE.questionKey(r.q));
    assert.equal(new Set(keys).size, keys.length, `${land} ${stage} 種${seed}`);
  }
});

test('キラは森だけ・およそ20回に1回・図鑑に入る物', () => {
  const rng = CORE.makeRng(17);
  let kira = 0;
  for (let i = 0; i < 1000; i++) {
    const run = play({ mode: 'stage', land: 'pf', stage: 6 }, times(6, F), rng);
    kira += run.results.filter(r => r.kira).length;
    const { items } = CORE.runSummary(run);
    assert.equal(Object.values(items.primes).reduce((a, b) => a + b, 0), run.results.reduce((n, r) => n + r.q.factors.length, 0));
    assert.deepEqual(items.kiraPrimes.slice().sort(), [...new Set(run.results.filter(r => r.kira).flatMap(r => r.q.factors))].sort());
  }
  assert.ok(Math.abs(kira / 6000 - 0.05) < 0.01, String(kira));
  assert.ok(play({ mode: 'stage', land: 'kj', stage: 8 }, times(10, F), rng).results.every(r => !r.kira));
  const cards = CORE.runSummary(play({ mode: 'stage', land: 'kj', stage: 1 }, [F, R, S], rng)).items.cards;
  assert.equal(cards.length, 2, '解き方を見た問題はカードに数えない');
});

/* ---------- 進むほど難しく・易しい面の周回は半分以下 ---------- */
test('正答率90%の模擬: ステージも塔も（20節: 塔は階で）、進むほど出る段が上がる', () => {
  const rng = CORE.makeRng(18);
  const answer = () => rng() < 0.9 ? F : R;
  for (const land of CORE.LANDS) {
    let before = 0;
    for (let stage = 1; stage <= 7; stage++) {
      const n = CORE.RULES.STAGE_QUESTIONS[land];
      const results = play({ mode: 'stage', land, stage }, Array.from({ length: n }, answer), rng).results;
      const mean = results.reduce((s, r) => s + r.d, 0) / n;
      assert.ok(mean > before, `${land} ${stage}`);
      before = mean;
    }
  }
  let floor = 1;
  const means = [];
  for (let i = 0; i < 400; i++) {
    const run = play({ mode: 'tower', floor }, Array.from({ length: 5 }, answer), rng);
    if (CORE.runSummary(run).cleared) floor++;
    means.push(run.results.reduce((s, r) => s + r.d, 0) / 5);
  }
  const avg = list => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(avg(means.slice(300)) > avg(means.slice(0, 100)) + 2, `${avg(means.slice(0, 100))} → ${avg(means.slice(300))}`);
});

test('★3済みの d1 の周回は、先頭の面の経験値の半分以下', () => {
  // 全問いっぱつどうしを比べる。キラ（森だけ・運で2倍）が出た回は比べない
  const rng = CORE.makeRng(19);
  function xpOf(land, stage, replayHalf) {
    for (let i = 0; i < 100; i++) {
      const run = play({ mode: 'stage', land, stage, replayHalf }, times(CORE.RULES.STAGE_QUESTIONS[land], F), rng);
      if (run.results.every(r => !r.kira)) return CORE.runSummary(run).xp.total;
    }
    throw new Error('キラの出ない回が無い');
  }
  for (const land of CORE.LANDS) {
    const replay = xpOf(land, 1, true);
    for (let front = 1; front <= 7; front++) assert.ok(replay * 2 <= xpOf(land, front, false), `${land} ${front}`);
  }
});
