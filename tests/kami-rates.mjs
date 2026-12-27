// 神ハードが、考えない解き方では通らず、正しく考えれば必ず通る事の表を出す道具（試験ではない）。
//   node tests/kami-rates.mjs
// 作り物の解き手に、core と adventure-kami.js の本物の口で遊ばせて数える。種を決めてあるので、何度回しても同じ表になる。
// 線: 考えない解き手3つは、どのステージも 2% 未満。正しい解き手は 100%。1つでも外れたら ✖ を出して終了コード 1。
// 組ならどれでも正解の問題（pair の any・triple）は、最初に見つけた組がそのまま正解なので、早とちりの解き手にはいつも解けた事にして数える（残りの問題だけで線を見る）。
// 同じ札をもう1度出そうとした解き手は、そこで「届かない」と数える。kami.test.js も、ここの解き手を借りる
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), KAMI = require('../adventure-kami.js');

const STAGES = Array.from({ length: CORE.RULES.STAGES }, (_, i) => i + 1);
const RUNS = 2000, LINE = 0.02;
const pickOne = (list, rng) => list[Math.floor(rng() * list.length)];
const product = list => list.reduce((a, b) => a * b, 1);
const unique = list => [...new Set(list)];

/* ---------- 正しい解き手。出題の部品の求め方は使わず、1から順に数を当てて探す ---------- */
const TOP = 100000;
const DIVISORS = new Uint16Array(TOP + 1);   // 約数の数
for (let d = 1; d <= TOP; d++) for (let n = d; n <= TOP; n += d) DIVISORS[n]++;
const PRIME = n => n > 1 && n <= TOP && DIVISORS[n] === 2;
export function split(n) {
  const out = [];
  for (let p = 2; n > 1; p++) while (n % p === 0) { out.push(p); n /= p; }
  return out;
}
function firstNumber(ok, from = 1) {
  for (let n = from; n <= TOP; n++) if (ok(n)) return n;
  return null;
}
const isPower = (n, k) => Math.round(n ** (1 / k)) ** k === n;
const SEARCH = {
  lcm: q => split(firstNumber(v => q.nums.every(n => v % n === 0))),
  gcd: q => { let best = 1; for (let v = 1; v <= q.nums[0]; v++) if (q.nums.every(n => n % v === 0)) best = v; return split(best); },
  square: q => { for (let m = 1; m * q.n <= KAMI.KAMI_MAX_VALUE; m++) if (isPower(m * q.n, q.power)) return split(m); return null; },
  divisors: q => split(firstNumber(v => DIVISORS[v] === q.k && (!q.primes || unique(split(v)).join() === q.primes.join()))),
  pair: q => {
    const found = [];
    if (q.form === 'triple') { for (const a of q.keys) for (const b of q.keys) if (q.keys.includes(q.n - a - b)) found.push([a, b, q.n - a - b]); return found[0]; }
    for (let a = 2; a <= q.n - a; a++) if (PRIME(a) && PRIME(q.n - a)) found.push([a, q.n - a]);
    const usable = found.filter(two => two.every(p => q.keys.includes(p)));
    const by = q.form === 'any' ? usable : found, sign = q.form === 'max' ? -1 : 1;
    return by.sort((a, b) => sign * (product(a) - product(b)))[0];
  },
  fermat: q => split(q.n)
};
const known = new Map();
export function think(q) {
  const key = KAMI.kamiKey(q);
  if (!known.has(key)) known.set(key, SEARCH[q.kind](q));
  return known.get(key);
}

/* ---------- 考えない解き手。出す札を返す（出せる物が無い時は null） ---------- */
const factorsIn = q => (q.nums || [q.n, q.k].filter(Boolean)).flatMap(split).concat(q.primes || []);
// 問題に出た数（約数の問題は k と、使う素数）の素数を1枚ずつ。分かるのは、森のキー（47 まで）で割れる素数だけ:
// 二乗の差の問題（fermat）は、出た数の素数が答えそのものなので、それが見えている解き手は「考えない解き手」ではない
export const eachOnce = q => unique(factorsIn(q)).filter(p => p <= 47).sort((a, b) => a - b);
// 種類ごとの、ありがちな早とちり
const HASTY = {
  lcm: q => q.nums.flatMap(split), gcd: q => unique(split(q.nums[0])).filter(p => q.nums.every(n => n % p === 0)), square: q => unique(split(q.n)),
  divisors: q => new Array(q.k - 1).fill(2),
  pair: q => { for (const a of q.keys) for (const b of q.keys) { if (q.need === 2 && a + b === q.n) return [a, b]; if (q.need === 3 && q.keys.includes(q.n - a - b)) return [a, b, q.n - a - b]; } return null; },
  fermat: (q, rng) => randomCards(q, rng)
};
export const hasty = (q, rng) => HASTY[q.kind](q, rng);
function randomCards(q, rng) {
  const n = q.need || 1 + Math.floor(rng() * 6);
  return Array.from({ length: n }, () => pickOne(q.keys, rng));
}
export const SOLVERS = {
  でたらめ: { cards: randomCards }, 出た素数を1枚ずつ: { cards: eachOnce }, 早とちり: { cards: hasty }, 正しく考える: { cards: think, right: true }
};

// 札を本物の口で置いて「できた！」。受けてもらえない札（多すぎる・同じ札のまま）なら null
function tryCards(q, play, cards) {
  let now = play;
  if (now.built.length) now = KAMI.kamiAct(q, now, { type: 'clear' }).play;
  for (const p of cards || []) {
    const r = KAMI.kamiAct(q, now, { type: 'put', p });
    if (r.result !== 'put') return null;
    now = r.play;
  }
  const r = KAMI.kamiAct(q, now, { type: 'send' });
  return r.result === 'blocked' ? null : r;
}
export function kamiRate(stage, name, runs = RUNS) {
  const rng = CORE.makeRng(stage * 100 + name.length), { cards } = SOLVERS[name];
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode: 'kami', land: 'pf', stage }), stuck = false;
    while (!stuck && !CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, {});
      for (let solved = false; !solved && !stuck && CORE.missesLeft(run) > 0;) {
        const r = tryCards(run.q, run.play, cards(run.q, rng));
        stuck = !r;
        if (r) { run = { ...run, play: r.play }; solved = r.result === 'solved'; }
      }
      if (!stuck) run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
    }
    if (!stuck && CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
export const meets = (name, rate) => (SOLVERS[name].right ? rate === 1 : rate < LINE);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = Object.keys(SOLVERS), say = text => process.stdout.write(text + '\n');
  let missed = 0;
  say(`### 神ハードのクリア率（1ます ${RUNS}回）\n\n| ステージ | 名前 | 問題・いのち | ${names.join(' | ')} |\n|${'---|'.repeat(names.length + 3)}`);
  for (const stage of STAGES) {
    const { name, questions, lives } = KAMI.kamiStage(stage);
    say(`| ${stage} | ${name} | ${questions}・${lives} | ${names.map(who => { const v = kamiRate(stage, who), ok = meets(who, v); if (!ok) missed++; return (v * 100).toFixed(2) + '%' + (ok ? '' : ' ✖'); }).join(' | ')} |`);
  }
  say(missed ? `\n満たしていない線 ${missed}件` : '\n線は全部みたした');
  process.exitCode = missed ? 1 : 0;
}
