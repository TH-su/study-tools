// 神ハードが、考えない解き方では通らず、正しく考えれば必ず通る事の表を出す道具（試験ではない）。
//   node tests/kami-rates.mjs            素因数の森
//   node tests/kami-rates.mjs mul|dl     かけ算の峠・分配の塔（表は land-rates.mjs が作る）
// 作り物の解き手に、core と adventure-kami.js の本物の口で遊ばせて数える。種を決めてあるので、何度回しても同じ表になる。
// 線: 考えない解き手は、どのステージも 2% 未満。正しい解き手は 100%。1つでも外れたら ✖ を出して終了コード 1。
// ただし「見える値で直す」は、「ふたつの素数」だけの間では線を当てず、数字だけ出す（和が見えても、たして確かめるのは考えの内か、を人が決めるため）。
// 二乗の差（fermat）は、置いた札の かけた数が「できた！」の前には見えない。解き手が読む値は kamiShown だけなので、払った後の値で直す分も数に入る。
// 「対称の組・下の1けた」にも線を当てない。下1けたのかけ算と、まん中から同じだけ離れた組を使う＝半分考える解き方
//   「両どなり」「対称の組」は fermat のための解き手。ほかの種類の問題では、早とちりと同じ札を出す
// 二乗の差だけの間の「出た素数を1枚ずつ」は、出せる札が無くて止まるだけ（考えずに解けない証拠にはならない）なので、表では「—」にする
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
  fermat: q => split(q.n),
  // かけ算の峠・分配の塔。式を そのまま計算してから、割って分ける
  times: q => split(q.nums.reduce((a, b) => a * b)),
  fill: q => { const [left, right] = [q.left, q.right].map(product); for (let x = 1; x * left <= right; x++) if (x * left === right) return split(x); return null; },
  bundle: q => split(q.parts.reduce((sum, p) => sum + q.a * p, 0))
};
const known = new Map();
export function think(q) {
  const key = KAMI.kamiKey(q);
  if (!known.has(key)) known.set(key, SEARCH[q.kind](q));
  return known.get(key);
}

/* ---------- 考えない解き手。出す札を返す（出せる物が無い時は null） ---------- */
// 問題の文に出ている数（種類ごと）
const NUMBERS = {
  lcm: q => q.nums, gcd: q => q.nums, square: q => [q.n], divisors: q => [q.k], pair: q => [q.n], fermat: q => [q.n],
  times: q => q.nums, fill: q => [...q.left, ...q.right], bundle: q => [q.a, ...q.parts]
};
export const numbersIn = q => NUMBERS[q.kind](q);
const factorsIn = q => numbersIn(q).flatMap(split).concat(q.primes || []);
// 問題に出た数（約数の問題は k と、使う素数）の素数を1枚ずつ。分かるのは、森のキー（47 まで）で割れる素数だけ:
// 二乗の差の問題（fermat）は、出た数の素数が答えそのものなので、それが見えている解き手は「考えない解き手」ではない
export const eachOnce = q => unique(factorsIn(q)).filter(p => p <= 47).sort((a, b) => a - b);
// 種類ごとの、ありがちな早とちり
const HASTY = {
  lcm: q => q.nums.flatMap(split), gcd: q => unique(split(q.nums[0])).filter(p => q.nums.every(n => n % p === 0)), square: q => unique(split(q.n)),
  divisors: q => new Array(q.k - 1).fill(2),
  pair: q => { for (const a of q.keys) for (const b of q.keys) { if (q.need === 2 && a + b === q.n) return [a, b]; if (q.need === 3 && q.keys.includes(q.n - a - b)) return [a, b, q.n - a - b]; } return null; },
  fermat: (q, rng) => randomCards(q, rng),
  times: q => q.nums.flatMap(n => unique(split(n))), fill: q => numbersIn(q).flatMap(split), bundle: q => numbersIn(q).flatMap(split)
};
export const hasty = (q, rng) => HASTY[q.kind](q, rng);
export function randomCards(q, rng) {
  const n = q.need || 1 + Math.floor(rng() * 6);
  return Array.from({ length: n }, () => pickOne(q.keys, rng));
}
/* 画面に見える物だけを読む解き手。look(札) は、札を本物の口で置いた時に見える値（kamiShown）。seen は、この問題でもう まちがえた {cards, value}（value は、まちがえた後に見えた値） */
export const isTried = (cards, seen) => seen.some(s => s.cards.join() === [...cards].sort((a, b) => a - b).join());
// ヒントの数（無ければ、n より大きいか同じで いちばん小さい平方数の元）
const middleOf = q => (q.help ? Number(q.help.split(' ')[0]) : Math.ceil(Math.sqrt(q.n)));
// まん中を はさんで 同じだけ離れた組。近い順
export function mirrorPairs(q) {
  const a = middleOf(q);
  return q.keys.filter(p => p < a && q.keys.includes(2 * a - p)).reverse().map(p => [p, 2 * a - p]);
}
function besideHint(q) {
  const a = middleOf(q), low = q.keys.filter(p => p < a), high = q.keys.filter(p => p > a);
  return [low[low.length - 1], high[0]];
}
// 対称な組の from 番目に近い物から。はずれたら、まだ出していない近い物へ
const mirrorFrom = from => (q, rng, { seen }) => { const list = mirrorPairs(q); return [...list.slice(from), ...list].find(two => !isTried(two, seen)) || null; };
const mirrorAny = (q, rng, { seen }) => { const left = mirrorPairs(q).filter(two => !isTried(two, seen)); return left.length ? pickOne(left, rng) : null; };
// 対称な組のうち、かけた数の下の1けたが 問いの数と同じ物を、まん中に近い順に
const mirrorDigit = (q, rng, { seen }) => mirrorPairs(q).find(two => product(two) % 10 === q.n % 10 && !isTried(two, seen)) || null;
// 払った後に見えた値の大小と食い違わない、対称な組（かけた数は、離れた組ほど小さい）
const mirrorLeft = (q, seen) => mirrorPairs(q).filter(two => seen.every(({ cards, value }) => (value > q.n ? two[0] < cards[0] : two[0] > cards[0])));
// 頭のけたを見くらべる: まん中の平方数と 問いの数を左から見くらべ、違いが始まる所から右のけた数で、何番目に近い組かを決める（2けた以下→1番目・3けた→2番目・4けた以上→3番目）。
// はずれたら、残った組で同じ事をする。bySize なら、払った後に見えた値の大小でも組をしぼる
const mirrorHead = bySize => (q, rng, { seen }) => {
  const square = String(middleOf(q) ** 2), n = String(q.n), left = bySize ? mirrorLeft(q, seen) : mirrorPairs(q).filter(two => !isTried(two, seen));
  let head = 0;
  while (square.length === n.length && head < n.length && square[head] === n[head]) head++;
  const rest = n.length - head;
  return left[Math.min(rest <= 2 ? 0 : rest === 3 ? 1 : 2, left.length - 1)] || null;
};
// 対称な組を、払った後に見えた値の大小で はさみうちにする
function mirrorBySeen(q, rng, { seen }) {
  const left = mirrorLeft(q, seen);
  return left.length ? left[Math.min(1, left.length - 1)] : null;
}
// 見える値が 問いの数に合うまで置き直す
const WATCH = {
  fermat(q, rng, ctx) {
    let i = 0, j = q.keys.length - 1;
    while (i < j) {
      const v = ctx.look([q.keys[i], q.keys[j]]);
      if (v === null) return mirrorBySeen(q, rng, ctx);   // 値が見えないので、見えている ヒントと、払った後の値だけで決める
      if (v === q.n) return [q.keys[i], q.keys[j]];
      if (v < q.n) i++; else j--;
    }
    return null;
  },
  // かけた数が いちばん大きい組は、まん中に近い方から探す（書の言い方どおり）。ほかは小さい素数から
  pair(q, rng, { look, seen }) {
    if (q.form === 'max') {
      const at = q.keys.filter(p => 2 * p <= q.n).reverse().flatMap(p => q.keys.map(x => [p, x]));
      return at.find(cards => look(cards) === q.n && !isTried(cards, seen)) || null;
    }
    const find = cards => {
      if (cards.length === q.need) return look(cards) === q.n && !isTried(cards, seen) ? cards : null;
      for (const p of q.keys) if (!cards.length || p >= cards[cards.length - 1]) { const got = find([...cards, p]); if (got) return got; }
      return null;
    };
    return find([]);
  },
  // 見える値を、問いに出た数のどれかと同じにする
  number(q, rng, { look, seen }) { return numbersIn(q).map(split).find(cards => look(cards) === product(cards) && !isTried(cards, seen)) || null; }
};
const watch = (q, rng, ctx) => (WATCH[q.kind] || WATCH.number)(q, rng, ctx);
const onFermat = cards => (q, rng, ctx) => (q.kind === 'fermat' ? cards : hasty)(q, rng, ctx);
// free はこの種類だけの間では線を当てない（true は どの間でも） ／ never はこの種類だけの間では数えない
export const SOLVERS = {
  でたらめ: { cards: randomCards }, 出た素数を1枚ずつ: { cards: eachOnce, never: 'fermat' }, 早とちり: { cards: hasty },
  見える値で直す: { cards: watch, free: 'pair' }, ヒントの両どなり: { cards: onFermat(besideHint) },
  '対称の組・いちばん近い': { cards: onFermat(mirrorFrom(0)) }, '対称の組・2番目に近い': { cards: onFermat(mirrorFrom(1)) }, '対称の組・でたらめ': { cards: onFermat(mirrorAny) },
  '対称の組・下の1けた': { cards: onFermat(mirrorDigit), free: true },
  '対称の組・頭のけた': { cards: onFermat(mirrorHead(false)) }, '対称の組・頭のけたと大小': { cards: onFermat(mirrorHead(true)) }, 正しく考える: { cards: think, right: true }
};

// 札を本物の口で置く。受けてもらえない札（多すぎる）なら null
export function placed(q, play, cards) {
  let now = play;
  if (now.built.length) now = KAMI.kamiAct(q, now, { type: 'clear' }).play;
  for (const p of cards || []) {
    const r = KAMI.kamiAct(q, now, { type: 'put', p });
    if (r.result !== 'put') return null;
    now = r.play;
  }
  return now;
}
// 置いて「できた！」。受けてもらえない（多すぎる・同じ札のまま）なら null
function tryCards(q, play, cards) {
  const now = placed(q, play, cards);
  if (!now) return null;
  const r = KAMI.kamiAct(q, now, { type: 'send' });
  return r.result === 'blocked' ? null : r;
}
// 解き手 cards で runs 回。答えは { rate クリア率, stuck 出せる札が無くなって止まった率 }
export function playRuns({ tier, land, stage }, cards, rng, runs) {
  let cleared = 0, halted = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode: tier, land, stage }), stuck = false;
    while (!stuck && !CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, {});
      const seen = [], { q } = run;
      const look = list => { const now = placed(q, run.play, list); return now ? KAMI.kamiShown(q, now) : undefined; };
      for (let solved = false; !solved && !stuck && CORE.missesLeft(run) > 0;) {
        const r = tryCards(q, run.play, cards(q, rng, { look, seen }));
        stuck = !r;
        if (r) { run = { ...run, play: r.play }; solved = r.result === 'solved'; seen.push({ cards: r.play.judged, value: KAMI.kamiShown(q, r.play) }); }
      }
      if (!stuck) run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
    }
    if (stuck) halted++; else if (CORE.runSummary(run).cleared) cleared++;
  }
  return { rate: cleared / runs, stuck: halted / runs };
}
// 森のクリア率。tier は段（絶対神の表は zkami-rates.mjs が、同じ解き手・同じ種で数える）
export const kamiRate = (stage, name, runs = RUNS, tier = 'kami') => playRuns({ tier, land: 'pf', stage }, SOLVERS[name].cards, CORE.makeRng(stage * 100 + Object.keys(SOLVERS).indexOf(name)), runs).rate;
// その間が、この種類だけか（種類は、面の番号でなく表から見る。段と国で、同じ番号でも種類がちがう）
export const isOnly = (kind, { tier = 'kami', land = 'pf', stage }) => Object.keys(KAMI.LAND_RULES[land][tier][stage].forms).every(x => x === kind);
const isFree = (name, stage, tier) => SOLVERS[name].free === true || isOnly(SOLVERS[name].free, { tier, stage });
export const meets = (name, rate, stage, tier) => (SOLVERS[name].right ? rate === 1 : rate < LINE || isFree(name, stage, tier));

// 間の fermat の問題の内わけ: 出うる問題の数・対称な組の数・答えが何番目に近い組か・1問を最初の1回で当てる率
export function fermatFacts(stage, runs = RUNS, tier = 'kami', land = 'pf') {
  const rng = CORE.makeRng(stage), { forms, order } = KAMI.LAND_RULES[land][tier][stage], kinds = Object.keys(forms);
  const past = order ? new Array(order.findIndex(x => x[0] === 'fermat')).fill({}) : kinds.filter(k => k !== 'fermat').map(kind => ({ kind }));
  const all = new Set(), ways = {}, near = {}, hit = { ヒントの両どなり: 0, いちばん近い: 0, '2番目に近い': 0, でたらめな対称の組: 0, 下の1けたが合う対称の組: 0 };
  const count = (box, k) => { box[k] = (box[k] || 0) + 1; }, none = { seen: [] };
  for (let recent = []; ;) {   // 出し切るまで
    const key = KAMI.kamiKey(KAMI.kamiQuestion(stage, rng, { recent, past, tier, land }));
    if (all.has(key)) break;
    all.add(key);
    recent = recent.concat(key);
  }
  for (let i = 0; i < runs; i++) {
    const q = KAMI.kamiQuestion(stage, rng, { past, tier, land }), list = mirrorPairs(q), ok = two => Boolean(two) && KAMI.kamiCheck(q, two).ok;
    count(ways, list.length);
    count(near, list.findIndex(ok) + 1);
    [besideHint(q), mirrorFrom(0)(q, rng, none), mirrorFrom(1)(q, rng, none), mirrorAny(q, rng, none), mirrorDigit(q, rng, none)].forEach((two, no) => { if (ok(two)) hit[Object.keys(hit)[no]] += 1 / runs; });
  }
  return { all: all.size, ways, near, hit };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href, part = process.argv[2];
if (isMain && part) import('./land-rates.mjs').then(lands => lands.printLand('kami', part));   // 待つと、向こうがここを読み終えるのを待つので止まる
else if (isMain) {
  const names = Object.keys(SOLVERS), say = text => process.stdout.write(text + '\n');
  let missed = 0;
  say(`### 神ハードのクリア率（1ます ${RUNS}回）\n\n| ステージ | 名前 | 問題・いのち | ${names.join(' | ')} |\n|${'---|'.repeat(names.length + 3)}`);
  for (const stage of STAGES) {
    const { name, questions, lives } = KAMI.kamiStage(stage);
    say(`| ${stage} | ${name} | ${questions}・${lives} | ${names.map(who => { if (isOnly(SOLVERS[who].never, { stage })) return '—'; const v = kamiRate(stage, who), ok = meets(who, v, stage); if (!ok) missed++; return (v * 100).toFixed(2) + '%' + (ok ? '' : ' ✖') + (isFree(who, stage) ? '（線なし）' : ''); }).join(' | ')} |`);
  }
  say('\n「対称の組・下の1けた」は、下1けたのかけ算と、まん中から同じだけ離れた組を使う＝半分考える解き方なので、線を当てない');
  say('\n### 二乗の差の問題（1ます ' + RUNS + '問・率は、1問を最初の1回で当てる率）\n');
  for (const stage of STAGES.filter(s => KAMI.KAMI_RULES[s].forms.fermat)) {
    const { all, ways, near, hit } = fermatFacts(stage), rows = o => Object.entries(o).map(([k, n]) => `${k}→${n}`).join('・');
    say(`- 間${stage}: 出うる問題 ${all}種類 ／ 対称な組の数→問題数 ${rows(ways)} ／ 答えが何番目に近いか→問題数 ${rows(near)} ／ ${Object.entries(hit).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join('・')}`);
  }
  say(missed ? `\n満たしていない線 ${missed}件` : '\n線は全部みたした');
  process.exitCode = missed ? 1 : 0;
}
