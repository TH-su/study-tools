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
  [/^(\d+)\((\d+)x＋(\d+)\)＝□x＋\d+$/, 'abc', v => v.a * v.b],
  [/^(\d+)x＋\d+＝□\(x＋(\d+)\)$/, 'ab', v => v.a]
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
      for (const name of names) {
        const range = name === 'a' && v.b === 999 ? rule.aFor999 : rule[name];
        assert.ok(inRange(v[name], range), `${q.prompt} の ${name}`);
      }
      if (rule.sum) assert.ok(rule.sum.includes(v.b + v.c + (v.e || 0)), q.prompt);
      if (rule.diff) assert.equal(v.b - v.c, rule.diff);
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0);
      assert.equal(q.answer, answerOf(v));
      checkBox(q);
      checkExplain(q);
    });
  });
}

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
  assert.deepEqual([1, 2, 3, 4, 5].map(CORE.unlocksAt), [[], ['speed'], ['trial'], [], ['tower']]);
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
const RATING = { pf: 1, mul: 1, dl: 1, kj: 1 };

test('問題数と、終わった後の手', () => {
  const rng = CORE.makeRng(11);
  const total = p => CORE.runSummary(CORE.startRun(p)).total;
  assert.deepEqual(CORE.LANDS.map(land => total({ mode: 'stage', land, stage: 1 })), [6, 6, 6, 8]);
  assert.deepEqual(CORE.LANDS.map(land => total({ mode: 'stage', land, stage: 8 })), [10, 10, 10, 10]);
  assert.equal(total({ mode: 'trial', land: 'pf', stage: 3 }), 3);
  assert.equal(total({ mode: 'tower', floor: 1, rating: RATING }), 5);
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
  assert.equal(perfect.answersXp, 16 + 16 + 18 + 18 + 20 + 20);
  assert.equal(perfect.bonusXp, 40);
  assert.equal(perfect.xp, perfect.answersXp + 40);
  assert.equal(sum([F, F, F, F, F, R]).stars, 2);
  assert.equal(sum([F, F, F, F, R, R]).stars, 1, '4/6 は70%に足りない');
  // 20節: 全部の解き方を見た時は、★もクリアも無い
  assert.deepEqual([sum(times(6, S)).cleared, sum(times(6, S)).stars, sum(times(6, S)).xp], [false, 0, 0]);
  const half = sum([F, F, F]);
  assert.deepEqual([half.done, half.cleared, half.stars, half.bonusXp, half.answersXp], [false, false, 0, 0, 50]);
  const run = play({ mode: 'stage', land: 'mul', stage: 2 }, [F, F, R, F], rng);
  assert.deepEqual(run.results.map(r => [r.d, r.solvedBy, r.combo, r.xp]), [[2, F, 1, 16], [2, F, 2, 16], [2, R, 0, 8], [2, F, 1, 16]]);
  const boss = outs => {
    const s = CORE.runSummary(play({ mode: 'stage', land: 'mul', stage: 8 }, outs, rng));
    return [s.cleared, s.stars, s.bonusXp, s.shieldsLeft];
  };
  assert.deepEqual(boss(times(10, F)), [true, 3, 200, 3]);
  assert.deepEqual(boss([...times(7, F), R, R, R]), [true, 2, 200, 3], '70%ちょうどは★2');
  assert.deepEqual(boss([...times(6, F), R, R, S, S]), [true, 1, 200, 1]);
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
  const allRetry = CORE.runSummary(play({ mode: 'stage', land: 'pf', stage: 8 }, times(10, R), rng));
  assert.deepEqual([allRetry.cleared, allRetry.escaped, allRetry.stars, allRetry.shieldsLeft], [true, false, 1, 3], '自分で解けた問題では割れない');
  const lost = play({ mode: 'stage', land: 'pf', stage: 8 }, [S, F, S, R, S], rng);
  const s = CORE.runSummary(lost);
  assert.deepEqual([s.done, s.escaped, s.cleared, s.stars, s.bonusXp, s.shieldsLeft], [true, true, false, 0, 0, 0]);
  assert.ok(s.xp > 0, '経験値は残る');
  assert.equal(CORE.runNextQuestion(lost, rng, CTX), lost);
});

test('ちからだめし・たからばこ・リベンジ', () => {
  const rng = CORE.makeRng(15);
  const trial = outs => CORE.runSummary(play({ mode: 'trial', land: 'dl', stage: 4 }, outs, rng));
  assert.deepEqual([trial([F, F, F]).cleared, trial([F, R, F]).cleared, trial([F, F, F]).bonusXp], [true, false, 0]);
  const chest = (stage, out) => play({ mode: 'chest', land: 'mul', stage }, [out], rng);
  assert.deepEqual([1, 8].map(s => chest(s, F).results[0].d), [3, 10]);
  assert.deepEqual([F, R, S].map(o => CORE.runSummary(chest(1, o)).bonusXp), [50, 50, 0]);
  const refs = [{ land: 'pf', d: 3, n: 60 }, { land: 'kj', d: 6, t: '花に嵐', form: 'sim' }, { land: 'kj', d: 6, t: '消えた見出し', form: 'sim' }];
  const review = play({ mode: 'review', questions: refs }, [F, R, F], rng);
  assert.equal(review.results[0].q.n, 60);
  assert.equal(review.results[1].q.t, '花に嵐');
  assert.equal(review.results[2].q.land, 'kj', '作り直せない物は、同じ国・段の別の問題に替える');
  assert.equal(review.results[1].xp, 24);
  assert.deepEqual(CORE.runSummary(review).items.missed, [refs[1]]);
});

test('ステージのクリア（20節）: いっぱつが半分以上で、解き方を見たのが 1/3 以下', () => {
  const rng = CORE.makeRng(21);
  const sum = (land, outs) => CORE.runSummary(play({ mode: 'stage', land, stage: 3 }, outs, rng));
  const cases = [
    ['mul', [F, F, F, R, S, S], true], ['mul', [F, F, F, S, S, S], false], ['mul', [F, F, R, R, R, R], false],
    ['kj', [...times(4, F), R, R, S, S], true], ['kj', [...times(5, F), S, S, S], false], ['kj', [...times(3, F), ...times(5, R)], false]
  ];
  for (const [land, outs, cleared] of cases) {
    const s = sum(land, outs), n = outs.length;
    assert.deepEqual([s.done, s.cleared, s.stars > 0, s.bonusXp > 0], [true, cleared, cleared, cleared], outs.join());
    assert.deepEqual([s.needFirst, s.maxShown, s.shownCount], [n / 2, 2, outs.filter(o => o === S).length]);
    assert.ok(s.answersXp > 0, '答えで得た経験値は残る');
  }
  const need = p => { const s = CORE.runSummary(CORE.startRun(p)); return [s.needFirst, s.maxShown]; };
  assert.deepEqual(need({ mode: 'stage', land: 'pf', stage: 8 }), [null, null], 'ボスは今のまま（まもりが残ればクリア）');
  assert.deepEqual(need({ mode: 'trial', land: 'pf', stage: 3 }), [3, null]);
  assert.deepEqual([need({ mode: 'tower', floor: 4 }), need({ mode: 'tower', floor: 5 })], [[3, null], [4, null]]);
});

test('公開した決まりの値と国の名前（20節）は書き換えられない', () => {
  assert.deepEqual(CORE.RULES, {
    STAGE_QUESTIONS: { pf: 6, mul: 6, dl: 6, kj: 8 }, BOSS_STAGE: 8, BOSS_QUESTIONS: 10, BOSS_SHIELDS: 3, TRIAL_QUESTIONS: 3,
    TOWER_QUESTIONS: 5, TOWER_PASS: 3, TOWER_GUARD_PASS: 4, TOWER_GUARD_EVERY: 5, TOWER_D_MAX: 12, TOWER_SKIP: 2
  });
  assert.deepEqual(CORE.LAND_NAMES, { pf: '素因数の森', mul: 'かけ算の峠', dl: '分配の塔', kj: 'ことわざの里' });
  for (const o of [CORE.RULES, CORE.RULES.STAGE_QUESTIONS, CORE.LAND_NAMES]) assert.ok(Object.isFrozen(o));
});

test('塔（20節）: 教科を順ぐり・段は階だけで決まる・番人は+1で4問・とびのぼり', () => {
  const rng = CORE.makeRng(16);
  const tower = (floor, outs, rating) => play({ mode: 'tower', floor, rating }, outs, rng);
  assert.deepEqual([1, 4, 5, 8, 9, 44, 45, 500].map(CORE.towerD), [1, 1, 2, 2, 3, 11, 12, 12]);
  for (let floor = 2; floor <= 300; floor++) assert.ok(CORE.towerD(floor) >= CORE.towerD(floor - 1));
  assert.equal(CORE.towerD(Infinity), CORE.RULES.TOWER_D_MAX);
  assert.deepEqual([1, 5, 9, 10].map(CORE.isGuardFloor), [false, true, false, true]);
  assert.deepEqual([1, 2.4, 2.5, 3, 4, 9, 12].map(CORE.towerStartFloor), [1, 1, 5, 5, 9, 29, 29]);
  for (const rating of [RATING, { pf: 12, mul: 12, dl: 12, kj: 12 }, undefined]) {   // ちからが違っても同じ
    assert.deepEqual(tower(9, times(5, F), rating).results.map(r => [r.q.land, r.d]), [['pf', 3], ['mul', 3], ['dl', 3], ['kj', 3], ['pf', 3]]);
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

test('塔（20節）: ことわざのデータが無い時は、ほかの国の問題だけを出す', () => {
  const rng = CORE.makeRng(22), seen = new Set();
  for (const ctx of [{}, { kotowaza: [] }]) for (let floor = 1; floor <= 12; floor++) {
    for (const r of play({ mode: 'tower', floor }, times(5, F), rng, ctx).results) seen.add(r.q.land);
  }
  assert.deepEqual([...seen].sort(), ['dl', 'mul', 'pf']);
});

/* ---------- 20節の合格の線（模擬） ---------- */
test('20節: ことわざをでたらめに選ぶ役は、ステージ1のクリアが10%未満', t => {
  const rng = CORE.makeRng(23);
  // 残っている選択肢からでたらめに選ぶ。MISS_LIMIT までまちがえたら解き方を見る
  const guess = q => {
    const left = q.choices.map((_, i) => i);
    for (let miss = 0; miss < CORE.MISS_LIMIT.kj; miss++) {
      const [i] = left.splice(Math.floor(rng() * left.length), 1);
      if (i === q.answerIndex) return miss ? R : F;
    }
    return S;
  };
  let cleared = 0;
  for (let i = 0; i < 200; i++) {
    let run = CORE.startRun({ mode: 'stage', land: 'kj', stage: 1 });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, CTX);
      run = CORE.runAnswer(run, { solvedBy: guess(run.q) });
    }
    if (CORE.runSummary(run).cleared) cleared++;
  }
  t.diagnostic(`でたらめ役のクリア ${cleared}/200`);
  assert.ok(cleared < 20, String(cleared));
});

test('20節: 正答率85%の子は、ステージ1〜7を平均1.5回以内でクリアできる', t => {
  const rng = CORE.makeRng(24);
  // まちがえた時に毎回解き方を見る（いちばん不利な）子で確かめる
  let tries = 0, stages = 0;
  for (let i = 0; i < 40; i++) for (const land of CORE.LANDS) for (let stage = 1; stage <= 7; stage++) {
    const outs = () => Array.from({ length: CORE.RULES.STAGE_QUESTIONS[land] }, () => rng() < 0.85 ? F : S);
    do tries++; while (!CORE.runSummary(play({ mode: 'stage', land, stage }, outs(), rng)).cleared);
    stages++;
  }
  t.diagnostic(`85%の子の平均 ${(tries / stages).toFixed(3)}回`);
  assert.ok(tries / stages <= 1.5, String(tries / stages));
});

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
    if (floor > 100) return { floor, tries: i };
  }
  return { floor, tries };
}
test('20節: 塔は力の分だけのぼれる（段3で五分なら2000回でも40階に届かず、段10で五分なら100階に届く）', t => {
  for (const seed of [25, 26, 27]) {
    const low = climbTower(3, 2000, seed), high = climbTower(10, 2000, seed);
    t.diagnostic(`段3で五分: ${low.floor}階（2000回） ／ 段10で五分: ${high.floor}階（${high.tries}回）`);
    assert.ok(low.floor < 40, String(low.floor));
    assert.ok(high.floor >= 100, String(high.floor));
  }
});

test('1つのステージの中で同じ問題を2回出さない', () => {
  for (const land of CORE.LANDS) for (let stage = 1; stage <= 8; stage++) for (let seed = 0; seed < 100; seed++) {
    const outs = land === 'pf' && stage === 1 ? [F, F, S, S, F, F] : times(land === 'kj' && stage < 8 ? 8 : stage === 8 ? 10 : 6, F);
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
      const n = land === 'kj' ? 8 : 6;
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
      const run = play({ mode: 'stage', land, stage, replayHalf }, times(land === 'kj' ? 8 : 6, F), rng);
      if (run.results.every(r => !r.kira)) return CORE.runSummary(run).xp;
    }
    throw new Error('キラの出ない回が無い');
  }
  for (const land of CORE.LANDS) {
    const replay = xpOf(land, 1, true);
    for (let front = 1; front <= 7; front++) assert.ok(replay * 2 <= xpOf(land, front, false), `${land} ${front}`);
  }
});
