// 冒険モードの計算と出題。画面・保存・時計・乱数の元に触らない純関数だけ（乱数 rng は 0以上1未満を返す関数を引数で受ける）。
// 渡された物は書き換えず、返す物は全部 JSON にできる素の値（やりかけの保存とリベンジで使うため）。
//
// ■ 数と乱数
//   makeRng(seed) → rng                      整数の種から。同じ種なら同じ列
//   isPrime(n) → bool ／ smallestFactor(n) → いちばん小さい割れる素数（2より小さい n は null）
//   PRIMES                                    997 までの素数 168 個
//   pfKeysFor(d) → [素数…]                    その段で画面に並ぶキー（小さい順）
//   NUMBER_RULES                              かけ算・分配法則の段ごとの数の範囲と除く条件の表
//
// ■ 出題　land は 'pf' 'mul' 'dl' 'kj'、d は 1〜12。ctx は { kotowaza: データの配列, recent: [questionKey…（古い順）] }
//   genQuestion(land, d, rng, ctx) → q        どの国も hint（先に出すヒント）を持つ
//     pf      { land, d, n, keys, factors, isPrimeCreature, shadow, hint }
//     mul・dl { land, d, prompt（□ がちょうど1つ）, answer, explain:[行…], hint }
//     kj      { land, d, form:'m2t'|'t2m'|'blank'|'sim'|'opp', prompt, choices:[4つ], answerIndex, t, explain:{t,y,m,e}, hint }
//             t は問いの見出し（カードに数える物）、explain は正解の見出しの説明（sim・opp だけ t と違う）
//   questionKey(q) → 文字列                   同じ問題かどうかの印
//   questionRef(q) → ref                      リベンジに残す形（pf {land,d,n}／kj {land,d,t,form}／mul・dl は問題そのもの）
//   questionFromRef(ref, rng, ctx) → q か null（作り直せない時）
//
// ■ 判定
//   pfStart(q) → st ／ pfAct(q, st, {type:'tap',p}|{type:'declare'}) → { st, result, hint }
//     st は { rem, taken, mistakes }。result は 'divided' 'finished' 'miss'。
//     完成した後の手・キーに無い数は 'ignored'（st はそのまま・ミスに数えない）
//   pfSolution(q) → { rows:[{n,p,quotient,remainder,text}…], formula }   はしご算の行
//   checkNumber(q, input) → { ok, empty }     空・数字以外は empty:true（まちがいに数えない）
//   MISS_LIMIT[land]                          この回数まちがえたら解き方を全部見せる（pf 3・ほか 2）
//
// ■ 経験値・レベル・ちから　solvedBy は 'first'（いっぱつ）'retry'（もう1回で）'shown'（解き方を見た）
//   xpForAnswer({ d, attempt: solvedBy の3つのどれか, combo, review, replayHalf, kira }) → 整数（'shown' は 0） ／ clearBonus({ d, boss })
//   totalForLevel(L) ／ levelFromXp(xp) → { level, into, need }（上限99では need が 0）
//   titleFor(level) → { no:1〜11, name, level }（文字列ではない） ／ companionFormFor(level) → 1〜6
//   unlocksAt(level) → そのレベルちょうどで開く物の配列（'speed' 'trial' 'tower'） ／ UNLOCK_LEVEL ／ TITLES
//   CHEST_BONUS                               たからばこの正解のおまけ（50）
//   RATING_START ／ updateRating(r, firstTry, d) → r
//
// ■ ステージの進行
//   RULES（問題数・ボス・塔の決まりの値。TOWER_D_MAX は塔でいちばん上の段、TOWER_SKIP は とびのぼりで のぼる階の数） ／ LAND_NAMES（国の名前）
//   towerD(floor) → 塔の段（階だけで決まる） ／ isGuardFloor(floor) → 番人の階か（段は towerD+1・いっぱつ4問で通過）
//   towerStartFloor(r) → 塔が開いた時の、はじめの階（r は4つの国のちからの平均）
//   startRun({ mode:'stage'|'trial'|'tower'|'review'|'chest', land, stage, floor, rating:{pf,mul,dl,kj}, replayHalf, questions:[ref…] }) → run
//     rating は run に控えるだけで、段は決めない（省いてよい）
//   runNextQuestion(run, rng, ctx) → run      今の問題 run.q・途中の様子 run.play・run.kira・run.eased（やさしい1問＝ヒントを先に出す）を入れる。
//                                             答えていない問題があればそのまま（再読み込みの後に呼んでも同じ問題）
//     run.play は pf が pfStart の st、ほかは { mistakes }。画面が手のたびに { ...run, play } で入れ替えて保存する
//   runAnswer(run, { solvedBy }) → run        今の問題の結果を足す（今の問題が無ければそのまま＝二度押しでも増えない）。
//     足した1問は run.results の最後: { q, d, solvedBy, combo（今のコンボ）, xp（全部の倍率を当てた整数）, kira, eased }
//   runSummary(run) → { done, cleared, escaped, stars, firstCount, answered, total, combo, comboMax, answersXp, bonusXp, xp, shieldsLeft, items }
//       ほかに shownCount（解き方を見た数）, needFirst（クリアに要るいっぱつの数）, maxShown（解き方を見てよい数）, climb（塔でのぼる階 0・1・TOWER_SKIP）
//     ステージ（ボス以外）のクリアは firstCount>=needFirst かつ shownCount<=maxShown。needFirst は塔・ちからだめしにもあり、maxShown はステージだけ。無い物は null
//     塔で kotowaza のデータが無い時は、里の番を飛ばしてほかの3つの国を順に出す
//     途中でも呼べる。xp＝answersXp＋bonusXp。escaped はボスがにげた（まもり3枚が割れた。割れるのは 'shown' の問題ごとに1枚で、'retry' では割れない）。shieldsLeft はボス以外 null。
//     items は { primes:{素数:個数}, kiraPrimes, cards, missed:[ref…] }
(function (root) {
  'use strict';

  const LANDS = ['pf', 'mul', 'dl', 'kj'];
  const MAX_D = 12;

  /* ---------- 数と乱数 ---------- */
  // mulberry32
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function smallestFactor(n) {
    if (!(n >= 2)) return null;
    for (let p = 2; p * p <= n; p++) if (n % p === 0) return p;
    return n;
  }
  const isPrime = n => Number.isInteger(n) && n >= 2 && smallestFactor(n) === n;
  const PRIMES = [];
  for (let n = 2; n <= 997; n++) if (isPrime(n)) PRIMES.push(n);

  const intBetween = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = (rng, list) => list[Math.floor(rng() * list.length)];
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function clampD(d) {
    const n = Math.round(Number(d));
    return Number.isFinite(n) ? clamp(n, 1, MAX_D) : 1;
  }
  function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // [[重み, 値]…] から重みのとおりに1つ選ぶ
  function pickWeighted(rng, table) {
    const rows = table.filter(row => row[0] > 0);
    let left = rng() * rows.reduce((sum, row) => sum + row[0], 0);
    for (const [weight, value] of rows) {
      left -= weight;
      if (left < 0) return value;
    }
    return rows[rows.length - 1][1];
  }

  /* ---------- 素因数の森 ---------- */
  // use: 使う素数の上限 cap: N の上限 count: 因数の個数 key: いちばん大きいキー
  // prime: 素数の生き物の割合 bigPair: 7以上の素数2つの積の割合
  const PF_RULES = [null,
    { use: 5, cap: 60, count: [2, 3], key: 5, prime: 0, bigPair: 0 },
    { use: 7, cap: 100, count: [2, 4], key: 7, prime: 0, bigPair: 0 },
    { use: 7, cap: 200, count: [3, 5], key: 11, prime: 0.1, bigPair: 0 },
    { use: 11, cap: 400, count: [2, 4], key: 13, prime: 0.15, bigPair: 0 },
    { use: 13, cap: 700, count: [2, 5], key: 13, prime: 0.15, bigPair: 0.3 },
    { use: 17, cap: 1200, count: [2, 5], key: 19, prime: 0.15, bigPair: 0 },
    { use: 19, cap: 2500, count: [3, 6], key: 19, prime: 0.15, bigPair: 0 },
    { use: 23, cap: 5000, count: [3, 6], key: 23, prime: 0.15, bigPair: 0 },
    { use: 29, cap: 10000, count: [3, 6], key: 29, prime: 0.15, bigPair: 0 },
    { use: 37, cap: 20000, count: [3, 7], key: 37, prime: 0.15, bigPair: 0 },
    { use: 43, cap: 50000, count: [3, 7], key: 43, prime: 0.15, bigPair: 0 },
    { use: 47, cap: 100000, count: [3, 8], key: 47, prime: 0.15, bigPair: 0 }
  ];
  const SHADOW_FROM = 4;
  const primesUpTo = max => PRIMES.filter(p => p <= max);
  const pfKeysFor = d => primesUpTo(PF_RULES[clampD(d)].key);

  // 見えているキーで全部われなければ素数、と確かめられる素数（図鑑にある 997 まで）
  function creaturePrimes(maxKey) {
    const next = PRIMES.find(p => p > maxKey);
    return PRIMES.filter(p => p > maxKey && p < next * next);
  }
  // 残りを全部2にしても上限をこえない素数だけから選ぶので、行き止まりが無い
  function drawFactors(rng, rule) {
    const count = intBetween(rng, rule.count[0], rule.count[1]);
    const factors = [];
    let n = 1;
    for (let left = count - 1; left >= 0; left--) {
      const room = rule.cap / (n * 2 ** left);
      const p = pick(rng, primesUpTo(Math.min(rule.use, room)));
      factors.push(p);
      n *= p;
    }
    return factors;
  }
  function genPf(d, rng) {
    const rule = PF_RULES[d];
    const kind = pickWeighted(rng, [[rule.prime, 'prime'], [rule.bigPair, 'bigPair'], [1 - rule.prime - rule.bigPair, 'mix']]);
    if (kind === 'prime') return makePf(d, [pick(rng, creaturePrimes(rule.key))]);
    if (kind === 'bigPair') {
      const big = primesUpTo(rule.use).filter(p => p >= 7);
      return makePf(d, [pick(rng, big), pick(rng, big)]);
    }
    return makePf(d, drawFactors(rng, rule));
  }
  function makePf(d, factors) {
    const n = factors.reduce((a, b) => a * b, 1);
    const keys = pfKeysFor(d);
    const isPrimeCreature = factors.length === 1;
    return {
      land: 'pf', d, n, keys, factors: factors.slice().sort((a, b) => a - b), isPrimeCreature, shadow: d >= SHADOW_FROM,
      hint: isPrimeCreature
        ? `${keys.slice(0, 3).join('・')}…と、小さい じゅんに たしかめよう。どのキーでも われなければ 素数だよ`
        : divideHint(smallestFactor(n), n)
    };
  }
  function pfFromRef(ref) {
    const d = clampD(ref.d);
    const keys = pfKeysFor(d);
    if (!Number.isInteger(ref.n) || ref.n < 2 || ref.n > PF_RULES[MAX_D].cap) return null;
    const factors = [];
    for (let n = ref.n; n > 1; n /= factors[factors.length - 1]) factors.push(smallestFactor(n));
    const solvable = factors.length === 1
      ? creaturePrimes(keys[keys.length - 1]).includes(ref.n)
      : factors.every(p => keys.includes(p));
    return solvable ? makePf(d, factors) : null;
  }

  const divisionText = (n, p) => `${n}÷${p}＝${Math.floor(n / p)}${n % p === 0 ? '' : ` あまり ${n % p}`}`;
  // n が p で割れるかの見分け方
  function divideHint(p, n) {
    const last = n % 10;
    if (p === 2) return `一のくらいが 0・2・4・6・8 の数は 2で われるよ。${n} の 一のくらいは ${last} だね`;
    if (p === 5) return `一のくらいが 0 か 5 の数は 5で われるよ。${n} の 一のくらいは ${last} だね`;
    if (p === 3) {
      const digits = String(n).split('').map(Number);
      const sum = digits.reduce((a, b) => a + b, 0);
      const adding = digits.length > 1 ? `${digits.join('＋')}＝${sum}` : String(sum);
      return `ぜんぶの くらいの 数を たして、3で われたら 3で われるよ。${n} は ${adding} だね`;
    }
    return n % p === 0 ? `${divisionText(n, p)} で ぴったり われるよ` : divisionText(n, p);
  }

  const pfStart = q => ({ rem: q.n, taken: [], mistakes: 0 });
  function pfAct(q, st, action) {
    const declared = action.type === 'declare';
    const p = declared ? st.rem : action.p;
    if (st.rem === 1 || (!declared && !q.keys.includes(p))) return { st, result: 'ignored', hint: '' };
    const right = declared ? isPrime(st.rem) : st.rem % p === 0;
    if (!right) {
      const hint = declared ? `まだ われるよ。${divideHint(smallestFactor(st.rem), st.rem)}` : divideHint(p, st.rem);
      return { st: { rem: st.rem, taken: st.taken, mistakes: st.mistakes + 1 }, result: 'miss', hint };
    }
    const rem = st.rem / p;
    return { st: { rem, taken: st.taken.concat(p), mistakes: st.mistakes }, result: rem === 1 ? 'finished' : 'divided', hint: '' };
  }

  function pfSolution(q) {
    const divisionRow = (n, p) => ({ n, p, quotient: Math.floor(n / p), remainder: n % p, text: divisionText(n, p) });
    const lastRow = (n, text) => ({ n, p: null, quotient: null, remainder: null, text });
    if (q.isPrimeCreature) {
      const stop = PRIMES.find(p => p * p > q.n);
      const rows = PRIMES.filter(p => p < stop).map(p => divisionRow(q.n, p));
      rows.push(lastRow(q.n, `${stop}×${stop} は ${q.n} より 大きいから、ここまで われなければ ${q.n} は 素数！`));
      return { rows, formula: `${q.n} は 素数` };
    }
    const rows = [];
    let n = q.n;
    for (const p of q.factors.slice(0, -1)) {
      rows.push(divisionRow(n, p));
      n /= p;
    }
    rows.push(lastRow(n, `${n} は 素数！`));
    return { rows, formula: `${q.n}＝${q.factors.join('×')}` };
  }

  /* ---------- かけ算の峠・分配の塔 ---------- */
  // 数の範囲はこの表だけに書く。[小, 大] は範囲、{ only: […] } は決まった数。
  // 範囲から選ぶ数は 10の倍数と 1 をいつも除く（×1・×10・×100・係数1・0の項が出ない）。only は書いた数をそのまま使う。
  const NUMBER_RULES = {
    mul: [null,
      { a: [11, 19], b: [2, 5] },
      { a: [12, 99], b: [2, 9] },
      { a: [11, 19], b: [11, 19] },
      { a: [12, 89], b: { only: [11] } },
      { a: [11, 99], b: { only: [15, 20, 25, 30, 40, 50] } },
      { a: [11, 39], b: [11, 39] },
      { a: [11, 99], b: [11, 99] },
      { a: [11, 99], b: [11, 99], pair: 'squareOrTen' }, // 同じ数どうしか、十の位が同じで一の位の和が10
      { a: [101, 999], b: [2, 9] },
      { a: [101, 299], b: [11, 39] },
      { a: [101, 999], b: [11, 99] },
      { a: [101, 299], b: [101, 299] }
    ],
    dl: [null,
      { a: [2, 9], b: [2, 9], c: [2, 9] },                                    // a×(b+c)＝a×b+a×□
      { a: [2, 9], b: { only: [20, 30, 40, 50, 60, 70, 80, 90] }, c: [2, 9] }, // a×(b+c)
      { a: [2, 9], b: { only: [100] }, c: [2, 12] },                          // (100+c)×a
      { a: [2, 9], b: { only: [100] }, c: [2, 9] },                           // (100−c)×a
      { a: [12, 98], b: [2, 89], c: [2, 89], sum: [10, 100] },                // a×b+a×c（b+c が sum のどれか）
      { a: [12, 49], b: [12, 39], c: [2, 29], diff: 10 },                     // a×b−a×c（b−c が diff）
      { a: [12, 98], b: { only: [99, 101, 999] }, aFor999: [2, 9] },          // 99×a・101×a・999×a
      { a: [12, 49], b: [11, 69], c: [11, 69], e: [11, 69], sum: [100] },     // a×b+a×c+a×e
      { a: [2, 12], b: [2, 12] },                                             // a(x+b)＝ax+□
      { a: [2, 9], b: [2, 9], c: [2, 9], e: [2, 9] },                         // a(x+b)+c(x+e)＝(a+c)x+□
      { a: [2, 12], b: [2, 9], c: [2, 9] },                                   // a(bx+c)＝□x+ac
      { a: [3, 15], b: [3, 15] }                                              // ax+ab＝□(x+b)
    ]
  };
  function candidates(range) {
    if (range.only) return range.only;
    const out = [];
    for (let n = range[0]; n <= range[1]; n++) if (n > 1 && n % 10 !== 0) out.push(n);
    return out;
  }
  const draw = (rng, range) => pick(rng, candidates(range));
  // 百の位・十の位・一の位に分ける（0 の位は出さない）例 347 → [300, 40, 7]
  function placeParts(n) {
    return [Math.floor(n / 100) * 100, Math.floor(n / 10) % 10 * 10, n % 10].filter(v => v > 0);
  }

  function drawMulPair(rng, rule) {
    const a = draw(rng, rule.a);
    if (rule.pair !== 'squareOrTen') return [a, draw(rng, rule.b)];
    const u = a % 10;
    return [a, rng() < 0.5 ? a : a - u + (10 - u)];
  }
  // かけ算の解き方。返すのは [explain, hint]
  function mulWay(d, a, b) {
    const tens = a - (a % 10), u = a % 10, v = b % 10;
    if (v === 0) {
      const t = b / 10;
      return [[`${a}×${b}＝${a}×${t}×10`, `＝${a * t}×10`, `＝${a * b}`], `${a}×${t} を してから、10ばい しよう`];
    }
    if (d === 3) {
      return [[`${a}×${b}＝(${a}＋${v})×10＋${u}×${v}`, `＝${(a + v) * 10}＋${u * v}`, `＝${a * b}`],
        `${a} に、${b} の 一のくらいの ${v} を たして 10ばい。そこへ 一のくらいどうしの かけ算を たそう`];
    }
    if (d === 8 && a === b) {
      return [[`${a}×${a}＝(${a}＋${u})×${tens}＋${u}×${u}`, `＝${a + u}×${tens}＋${u * u}`, `＝${(a + u) * tens}＋${u * u}`, `＝${a * a}`],
        `かたほうに ${u} を たして、もう かたほうから ${u} を ひくと ${a + u}×${tens}。そこへ ${u}×${u} を たそう`];
    }
    if (d === 8) {
      return [[`${a}×${b}＝${tens}×${tens + 10}＋${u}×${v}`, `＝${tens * (tens + 10)}＋${u * v}`, `＝${a * b}`],
        `一のくらいを たすと 10 だね。${tens}×${tens + 10} に、一のくらいどうしの かけ算を たそう`];
    }
    // 1けたを かける時は a を、ほかは b を 位ごとに分ける
    const splitA = b < 10;
    const parts = placeParts(splitA ? a : b);
    return [[
      `${a}×${b}＝${parts.map(p => splitA ? `${p}×${b}` : `${a}×${p}`).join('＋')}`,
      `＝${parts.map(p => p * (splitA ? b : a)).join('＋')}`,
      `＝${a * b}`
    ], `${splitA ? a : b} を ${parts.join(' と ')} に わけて、べつべつに かけてみよう`];
  }
  function genMul(d, rng) {
    const [a, b] = drawMulPair(rng, NUMBER_RULES.mul[d]);
    const [explain, hint] = mulWay(d, a, b);
    return { land: 'mul', d, prompt: `${a}×${b}＝□`, answer: a * b, explain, hint };
  }

  function drawPairWithSum(rng, rule, sum) {
    const cs = candidates(rule.c);
    const b = pick(rng, candidates(rule.b).filter(v => v !== sum - v && cs.includes(sum - v)));
    return [b, sum - b];
  }
  function drawTripleWithSum(rng, rule, sum) {
    const triples = [];
    const es = candidates(rule.e);
    for (const b of candidates(rule.b)) {
      for (const c of candidates(rule.c)) {
        const e = sum - b - c;
        if (b !== c && c !== e && b !== e && es.includes(e)) triples.push([b, c, e]);
      }
    }
    return pick(rng, triples);
  }

  const boxIs = v => `だから □ は ${v}`;
  // 段ごとに [prompt, answer, explain, hint] を作る。r は NUMBER_RULES.dl の同じ段の行
  const DL_MAKERS = [null,
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b), c = pick(rng, candidates(r.c).filter(v => v !== b));
      return [`${a}×(${b}＋${c})＝${a}×${b}＋${a}×□`, c,
        [`たて ${a}、よこ ${b}＋${c} の 長方形を、よこで 2つに わけるよ`, `${a}×(${b}＋${c})＝${a}×${b}＋${a}×${c}`, boxIs(c)],
        `${a} は、かっこの中の ${b} と もう1つの 数の 両方に かかるよ`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b), c = draw(rng, r.c);
      return [`${a}×(${b}＋${c})＝□`, a * (b + c),
        [`たて ${a} の 長方形を、よこ ${b} と よこ ${c} に わけて 考えるよ`, `${a}×(${b}＋${c})＝${a}×${b}＋${a}×${c}`, `＝${a * b}＋${a * c}`, `＝${a * (b + c)}`],
        `${a}×${b} と ${a}×${c} を べつべつに 出して、たそう`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b), c = draw(rng, r.c);
      return [`(${b}＋${c})×${a}＝□`, (b + c) * a,
        [`よこ ${b} の 大きな 長方形と、よこ ${c} の 細い 長方形に わけるよ`, `(${b}＋${c})×${a}＝${b}×${a}＋${c}×${a}`, `＝${b * a}＋${c * a}`, `＝${(b + c) * a}`],
        `${b}×${a} に、${c}×${a} を たそう`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b), c = draw(rng, r.c);
      return [`(${b}−${c})×${a}＝□`, (b - c) * a,
        [`よこ ${b} の 大きな 長方形から、よこ ${c} の 細い 長方形を 切りとるよ`, `(${b}−${c})×${a}＝${b}×${a}−${c}×${a}`, `＝${b * a}−${c * a}`, `＝${(b - c) * a}`],
        `${b}×${a} から、${c}×${a} を ひこう`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), sum = pick(rng, r.sum), [b, c] = drawPairWithSum(rng, r, sum);
      return [`${a}×${b}＋${a}×${c}＝□`, a * sum,
        [`たてが 同じ ${a} だから、2つの 長方形を よこに くっつけられるよ`, `${a}×${b}＋${a}×${c}＝${a}×(${b}＋${c})`, `＝${a}×${sum}`, `＝${a * sum}`],
        `どちらにも ${a} が あるね。${b} と ${c} を 先に たしてみよう`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), cs = candidates(r.c);
      const b = pick(rng, candidates(r.b).filter(v => cs.includes(v - r.diff))), c = b - r.diff;
      return [`${a}×${b}−${a}×${c}＝□`, a * r.diff,
        [`たてが 同じ ${a} だから、よこの 長さだけ ひけば いいよ`, `${a}×${b}−${a}×${c}＝${a}×(${b}−${c})`, `＝${a}×${r.diff}`, `＝${a * r.diff}`],
        `どちらにも ${a} が あるね。${b} から ${c} を 先に ひいてみよう`];
    },
    (rng, r) => {
      const b = draw(rng, r.b), a = draw(rng, b === 999 ? r.aFor999 : r.a);
      const round = b === 999 ? 1000 : 100, over = b > round, op = over ? '＋' : '−';
      return [`${b}×${a}＝□`, b * a,
        [`${b} は、${round} に 1つ ${over ? '多い' : '足りない'} 数だよ`, `${b}×${a}＝(${round}${op}1)×${a}`, `＝${round * a}${op}${a}`, `＝${b * a}`],
        `${round}×${a} を 出してから、${a} を 1回 ${over ? 'たそう' : 'ひこう'}`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), sum = pick(rng, r.sum), [b, c, e] = drawTripleWithSum(rng, r, sum);
      return [`${a}×${b}＋${a}×${c}＋${a}×${e}＝□`, a * sum,
        [`たてが 同じ ${a} の 長方形を、3つ よこに くっつけるよ`, `${a}×${b}＋${a}×${c}＋${a}×${e}＝${a}×(${b}＋${c}＋${e})`, `＝${a}×${sum}`, `＝${a * sum}`],
        `どれにも ${a} が あるね。${b} と ${c} と ${e} を 先に たしてみよう`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b);
      return [`${a}(x＋${b})＝${a}x＋□`, a * b,
        [`たて ${a} の 長方形を、よこ x と よこ ${b} に わけるよ`, `${a}(x＋${b})＝${a}×x＋${a}×${b}`, `＝${a}x＋${a * b}`, boxIs(a * b)],
        `${a} は、x と ${b} の 両方に かかるよ`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b), c = draw(rng, r.c), e = draw(rng, r.e);
      return [`${a}(x＋${b})＋${c}(x＋${e})＝${a + c}x＋□`, a * b + c * e,
        ['かっこを 1つずつ ひらいて、x の なかまと 数の なかまに わけるよ', `${a}(x＋${b})＋${c}(x＋${e})＝${a}x＋${a * b}＋${c}x＋${c * e}`, `＝${a + c}x＋${a * b + c * e}`, boxIs(a * b + c * e)],
        `${a}×${b} と ${c}×${e} を 出して、たそう`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b), c = draw(rng, r.c);
      return [`${a}(${b}x＋${c})＝□x＋${a * c}`, a * b,
        [`たて ${a} の 長方形を、よこ ${b}x と よこ ${c} に わけるよ`, `${a}(${b}x＋${c})＝${a}×${b}x＋${a}×${c}`, `＝${a * b}x＋${a * c}`, boxIs(a * b)],
        `${b}x は、x が ${b}こ。それを ${a}ばい すると、x は 何こに なるかな`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b);
      return [`${a}x＋${a * b}＝□(x＋${b})`, a,
        ['2つの 長方形の、同じ 長さの たてを さがすよ', `${a}x＋${a * b}＝${a}×x＋${a}×${b}`, `＝${a}(x＋${b})`, boxIs(a)],
        `${a}x と ${a * b} の 両方を わりきれる 数で、くくってみよう`];
    }
  ];
  function genDl(d, rng) {
    const [prompt, answer, explain, hint] = DL_MAKERS[d](rng, NUMBER_RULES.dl[d]);
    return { land: 'dl', d, prompt, answer, explain, hint };
  }

  // 全角の数字・前後の空白・先頭の0 を受ける
  function checkNumber(q, input) {
    const half = String(input == null ? '' : input).trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    if (!/^[0-9]+$/.test(half)) return { ok: false, empty: true };
    return { ok: half.replace(/^0+(?=[0-9])/, '') === String(q.answer), empty: false };
  }

  /* ---------- ことわざの里 ---------- */
  // form: m2t 意味→見出し ／ t2m 見出し→意味 ／ blank 例文の穴うめ ／ sim にた意味 ／ opp はんたい
  // near: 誤答を同じテーマ（まぎらわしい）から選ぶ ／ kotowazaOnly: 種類が「ことわざ」の物だけを問う
  const type = (form, near, kotowazaOnly) => ({ form, near, kotowazaOnly: !!kotowazaOnly });
  const mixOf = (far, near, sim, opp) => [
    ...['m2t', 't2m', 'blank'].flatMap(form => [[far / 3, type(form, false)], [near / 3, type(form, true)]]),
    [sim, type('sim', true)], [opp, type('opp', true)]
  ];
  const KJ_RULES = [null,
    [[1, type('m2t', false, true)]],
    [[1, type('t2m', false, true)]],
    [[1, type('m2t', true, true)]],
    [[1, type('blank', false)]],
    [[1, type('m2t', true)], [1, type('t2m', true)]],
    [[1, type('sim', true)]],
    [[1, type('t2m', true)]],
    [[1, type('opp', true)], [1, type('sim', true)]],
    mixOf(45, 30, 17, 8),
    mixOf(30, 35, 22, 13),
    mixOf(15, 40, 28, 17),
    mixOf(0, 40, 36, 24)
  ];
  const KJ_FORMS = ['m2t', 't2m', 'blank', 'sim', 'opp'];
  const maskHead = (text, item) => text.split(item.t).join('〔　　　〕');

  // その型の問いにできる見出しか（意味の文に見出しが入っている物は、意味を見せると答えが見えてしまう）
  function canAsk(item, form) {
    if (form === 'blank') return item.e.includes(item.t);
    if (form === 'sim') return item.sim.length > 0;
    if (form === 'opp') return item.opp.length > 0;
    return !item.m.includes(item.t);
  }
  const linked = (a, b) => a.sim.includes(b.t) || a.opp.includes(b.t) || b.sim.includes(a.t) || b.opp.includes(a.t);
  // にた意味の、にた意味（例: 馬の耳に念仏 と 豆腐にかすがい）も正解と読めてしまうので、間に1つはさんだつながりまで見る
  function tooClose(data, a, b) {
    return linked(a, b) || a.m === b.m || a.kw.some(v => b.kw.includes(v)) || data.some(x => x !== a && x !== b && linked(a, x) && linked(x, b));
  }
  function drawWrongItems(rng, data, asked, answer, rule) {
    const meaning = rule.form === 't2m';
    const isFar = x => x !== asked && x !== answer && !tooClose(data, x, answer) && !tooClose(data, x, asked);
    // 意味の文が同じ見出しがもう1つある物は、そちらも使える時だけ誤答にする
    const allowed = x => data.every(y => y.m !== x.m || isFar(y)) && !(meaning && x.m.includes(x.t));
    const near = x => x.tags.some(v => answer.tags.includes(v));
    const sameKind = x => x.k === answer.k;
    // 足りない時は、上から順に緩める（つながり・同じ意味の禁止は緩めない）
    const steps = rule.near
      ? [x => near(x) && sameKind(x), near, () => true]
      : [x => !near(x) && sameKind(x), x => !near(x), () => true];
    const pool = shuffle(rng, data);
    const chosen = [];
    for (const fits of steps) {
      for (const x of pool) {
        if (chosen.length === 3) return chosen;
        const repeated = chosen.some(y => y === x || (meaning && y.m === x.m));
        if (!repeated && fits(x) && allowed(x)) chosen.push(x);
      }
    }
    return chosen;
  }
  function makeKj(d, asked, rule, rng, data) {
    const isRelated = rule.form === 'sim' || rule.form === 'opp';
    const answerHead = isRelated ? pick(rng, asked[rule.form]) : asked.t;
    const answer = data.find(x => x.t === answerHead);
    const items = shuffle(rng, [answer, ...drawWrongItems(rng, data, asked, answer, rule)]);
    const [prompt, hint] = {
      m2t: () => [asked.m, `さいしょの 文字は「${asked.y.charAt(0)}」だよ`],
      t2m: () => [asked.t, `こんなふうに 使うよ。「${asked.e}」`],
      blank: () => [maskHead(asked.e, asked), `こんな いみの ことばが 入るよ。「${maskHead(asked.m, asked)}」`],
      sim: () => [asked.t, `「${asked.t}」は、こんな いみだよ。「${asked.m}」`],
      opp: () => [asked.t, `「${asked.t}」は、こんな いみだよ。「${asked.m}」`]
    }[rule.form]();
    return {
      land: 'kj', d, form: rule.form, prompt, choices: items.map(x => rule.form === 't2m' ? x.m : x.t), answerIndex: items.indexOf(answer),
      t: asked.t, explain: { t: answer.t, y: answer.y, m: answer.m, e: answer.e }, hint
    };
  }
  const hasKotowaza = ctx => Boolean(ctx && Array.isArray(ctx.kotowaza) && ctx.kotowaza.length > 0);
  function kotowazaOf(ctx) {
    if (!hasKotowaza(ctx)) throw new Error('ことわざのデータ（ctx.kotowaza）がありません');
    return ctx.kotowaza;
  }
  function genKj(d, rng, ctx) {
    const data = kotowazaOf(ctx);
    const rule = pickWeighted(rng, KJ_RULES[d]);
    const asked = pick(rng, data.filter(x => canAsk(x, rule.form) && (!rule.kotowazaOnly || x.k === 'ことわざ')));
    return makeKj(d, asked, rule, rng, data);
  }
  function kjFromRef(ref, rng, ctx) {
    const data = kotowazaOf(ctx);
    const d = clampD(ref.d);
    const asked = data.find(x => x.t === ref.t);
    if (!asked || !KJ_FORMS.includes(ref.form) || !canAsk(asked, ref.form)) return null;
    // その段で出る形のうち、まぎらわしい誤答の方で作り直す
    const rules = KJ_RULES[d].filter(row => row[0] > 0 && row[1].form === ref.form).map(row => row[1]);
    const rule = rules.find(r => r.near) || rules[0] || type(ref.form, true);
    return makeKj(d, asked, rule, rng, data);
  }

  /* ---------- 出題の入口 ---------- */
  const MAKERS = { pf: genPf, mul: genMul, dl: genDl, kj: genKj };
  const MAX_REDRAW = 200;
  function questionKey(q) {
    if (q.land === 'pf') return `pf:${q.n}`;
    if (q.land === 'kj') return `kj:${q.t}`;
    return `${q.land}:${q.prompt}`;
  }
  // recent に無い問題を出す。作れる種類が足りない時だけ、いちばん前に出た物をもう一度出す
  function genQuestion(land, d, rng, ctx) {
    if (!LANDS.includes(land)) throw new Error(`知らない国です: ${land}`);
    const recent = (ctx && ctx.recent) || [];
    let oldest = null, oldestAt = Infinity;
    for (let i = 0; i < MAX_REDRAW; i++) {
      const q = MAKERS[land](clampD(d), rng, ctx);
      const at = recent.lastIndexOf(questionKey(q));
      if (at < 0) return q;
      if (at < oldestAt) { oldest = q; oldestAt = at; }
    }
    return oldest;
  }
  function questionRef(q) {
    if (q.land === 'pf') return { land: 'pf', d: q.d, n: q.n };
    if (q.land === 'kj') return { land: 'kj', d: q.d, t: q.t, form: q.form };
    return q;
  }
  // 保存から来る物なので、形の合わない物は null にする（段の無い問題を通すと経験値が数でなくなる）
  function questionFromRef(ref, rng, ctx) {
    if (ref.land === 'pf') return pfFromRef(ref);
    if (ref.land === 'kj') return kjFromRef(ref, rng, ctx);
    const isWhole = v => Number.isInteger(v) && v >= 0;
    const ok = (ref.land === 'mul' || ref.land === 'dl') && isWhole(ref.d) && ref.d >= 1 && ref.d <= MAX_D && isWhole(ref.answer) &&
      typeof ref.prompt === 'string' && typeof ref.hint === 'string' && Array.isArray(ref.explain) && ref.explain.every(s => typeof s === 'string');
    return ok ? ref : null;
  }

  /* ---------- 経験値・レベル・ちから ---------- */
  const MAX_LEVEL = 99;
  const MISS_LIMIT = { pf: 3, mul: 2, dl: 2, kj: 2 };
  const CHEST_BONUS = 50;

  function comboBonus(combo) {
    if (combo >= 10) return 6;
    if (combo >= 5) return 4;
    return combo >= 3 ? 2 : 0;
  }
  function xpForAnswer(o) {
    const base = { first: 8 + 4 * o.d + comboBonus(o.combo || 0), retry: 4 + 2 * o.d, shown: 0 }[o.attempt];
    if (base === undefined) throw new Error(`知らない結果です: ${o.attempt}`);
    const kira = o.kira ? 2 : 1;
    return Math.floor(base * kira * (o.review ? 1.5 : 1) * (o.replayHalf ? 0.5 : 1));
  }
  const clearBonus = o => (20 + 10 * o.d) * (o.boss ? 2 : 1);

  const totalForLevel = L => 10 * (L - 1) * (L + 2);
  function levelFromXp(xp) {
    const total = Math.max(0, Number(xp) || 0);
    let level = 1;
    while (level < MAX_LEVEL && total >= totalForLevel(level + 1)) level++;
    const from = totalForLevel(level);
    return { level, into: total - from, need: level < MAX_LEVEL ? totalForLevel(level + 1) - from : 0 };
  }
  const TITLES = [
    { no: 1, level: 1, name: 'たびの はじまり' },
    { no: 2, level: 5, name: '数の たんけんたい' },
    { no: 3, level: 10, name: 'かけら あつめの 名人' },
    { no: 4, level: 15, name: '森の あんない人' },
    { no: 5, level: 20, name: '峠の はやあし' },
    { no: 6, level: 30, name: '塔の かぎもち' },
    { no: 7, level: 40, name: '里の ものしり' },
    { no: 8, level: 50, name: '数を よむ けんじゃ' },
    { no: 9, level: 65, name: '星の みちびき手' },
    { no: 10, level: 80, name: 'でんせつの ぼうけん家' },
    { no: 11, level: 99, name: '数と ことばの 王さま' }
  ];
  const COMPANION_LEVELS = [1, 4, 10, 18, 28, 40];
  const UNLOCK_LEVEL = { speed: 2, trial: 3, tower: 5 };
  const titleFor = level => TITLES.filter(t => t.level <= Math.max(1, level)).pop();
  const companionFormFor = level => Math.max(1, COMPANION_LEVELS.filter(v => v <= level).length);
  const unlocksAt = level => Object.keys(UNLOCK_LEVEL).filter(k => UNLOCK_LEVEL[k] === level);

  const RATING_START = 1;
  // ちからに合わない問題（1以上やさしい問題の正解・1以上むずかしい問題のまちがい）では動かさない
  function updateRating(r, firstTry, d) {
    if (firstTry ? d <= r - 1 : d >= r + 1) return r;
    const next = clamp(r + (firstTry ? 0.10 : -0.55), 1, MAX_D);
    return Math.round(next * 100) / 100; // 0.1 を足し続けた時の端数をためない
  }

  /* ---------- ステージの進行 ---------- */
  const LAND_NAMES = Object.freeze({ pf: '素因数の森', mul: 'かけ算の峠', dl: '分配の塔', kj: 'ことわざの里' });
  const STAGE_QUESTIONS = Object.freeze({ pf: 6, mul: 6, dl: 6, kj: 8 });
  const BOSS_STAGE = 8;
  const BOSS_QUESTIONS = 10;
  const BOSS_D = [6, 8];
  const BOSS_SHIELDS = 3;
  const TRIAL_QUESTIONS = 3;
  const TOWER_QUESTIONS = 5;
  const TOWER_PASS = 3;
  const TOWER_GUARD_PASS = 4;
  const TOWER_GUARD_EVERY = 5;
  const TOWER_D_MAX = MAX_D;
  const TOWER_SKIP = 2;
  const RULES = Object.freeze({
    STAGE_QUESTIONS, BOSS_STAGE, BOSS_QUESTIONS, BOSS_SHIELDS, TRIAL_QUESTIONS, TOWER_QUESTIONS, TOWER_PASS, TOWER_GUARD_PASS, TOWER_GUARD_EVERY,
    TOWER_D_MAX, TOWER_SKIP
  });
  const KIRA_RATE = 1 / 20;

  // 塔の段は階だけで決まる（ちからでは決めない。下がると、のぼるほど難しいと言えなくなる）
  const towerD = floor => Math.min(TOWER_D_MAX, 1 + Math.floor((floor - 1) / 4));
  const isGuardFloor = floor => floor % TOWER_GUARD_EVERY === 0;
  // 塔が開いた時の、はじめの階。r は4つの国のちからの平均
  const towerStartFloor = r => clamp(4 * (Math.round(r) - 2) + 1, 1, 29);

  function startRun(params) {
    const run = {
      mode: params.mode, land: params.land || null, stage: params.stage || null, floor: params.floor || null,
      rating: params.rating || null, // 控えるだけ。段は決めない
      replayHalf: params.mode === 'stage' && !!params.replayHalf,
      questions: params.mode === 'review' ? params.questions : null,
      q: null, play: null, kira: false, eased: false, results: []
    };
    if (!runTotal(run)) throw new Error(`始められない遊び方です: ${params.mode} ${params.land}`);
    return run;
  }
  const isBoss = run => run.mode === 'stage' && run.stage === BOSS_STAGE;
  function runTotal(run) {
    switch (run.mode) {
      case 'stage': return isBoss(run) ? BOSS_QUESTIONS : STAGE_QUESTIONS[run.land];
      case 'trial': return TRIAL_QUESTIONS;
      case 'tower': return TOWER_QUESTIONS;
      case 'chest': return 1;
      case 'review': return run.questions.length;
      default: return 0;
    }
  }
  const missedFirst = result => result.solvedBy !== 'first';
  // 割れるのは、解き方を見た問題ごとに1枚。ヒントを見て自分で解けた問題では割れない
  const shieldsLeft = run => isBoss(run) ? BOSS_SHIELDS - run.results.filter(r => r.solvedBy === 'shown').length : null;
  const isEscaped = run => shieldsLeft(run) === 0;
  const isDone = run => run.results.length >= runTotal(run) || isEscaped(run);

  // 2問続けて1回目をまちがえた後の、次の1問だけ。やさしくした1問の次は、またふつうに戻す
  function needsEasier(run) {
    const last2 = run.results.slice(-2);
    return run.mode === 'stage' && last2.length === 2 && last2.every(missedFirst) && !last2[1].eased;
  }
  // 次の問題の国と段
  function nextLandAndD(run, rng, ctx) {
    if (run.mode === 'tower') {
      const lands = hasKotowaza(ctx) ? LANDS : LANDS.filter(land => land !== 'kj');
      const land = lands[((run.floor - 1) * TOWER_QUESTIONS + run.results.length) % lands.length];
      return [land, Math.min(TOWER_D_MAX, towerD(run.floor) + (isGuardFloor(run.floor) ? 1 : 0))];
    }
    if (run.mode === 'chest') return [run.land, run.stage + 2];
    const d = isBoss(run) ? intBetween(rng, BOSS_D[0], BOSS_D[1]) : run.stage;
    return [run.land, needsEasier(run) ? d - 1 : d];
  }
  function drawRunQuestion(run, rng, ctx) {
    if (run.mode === 'review') {
      const ref = run.questions[run.results.length];
      return questionFromRef(ref, rng, ctx) || genQuestion(LANDS.includes(ref.land) ? ref.land : LANDS[0], ref.d, rng, ctx);
    }
    const [land, d] = nextLandAndD(run, rng, ctx);
    const recent = ((ctx && ctx.recent) || []).concat(run.results.map(r => questionKey(r.q)));
    return genQuestion(land, d, rng, Object.assign({}, ctx, { recent }));
  }
  function runNextQuestion(run, rng, ctx) {
    if (run.q || isDone(run)) return run;
    const q = drawRunQuestion(run, rng, ctx);
    const isPf = q.land === 'pf';
    return Object.assign({}, run, {
      q, play: isPf ? pfStart(q) : { mistakes: 0 }, kira: isPf && rng() < KIRA_RATE, eased: needsEasier(run)
    });
  }
  const lastCombo = run => run.results.length ? run.results[run.results.length - 1].combo : 0;
  function runAnswer(run, outcome) {
    if (!run.q) return run;
    const { q, kira, eased } = run;
    const solvedBy = outcome.solvedBy;
    const combo = solvedBy === 'first' ? lastCombo(run) + 1 : 0;
    const xp = xpForAnswer({ d: q.d, attempt: solvedBy, combo, review: run.mode === 'review', replayHalf: run.replayHalf, kira });
    return Object.assign({}, run, {
      q: null, play: null, kira: false, eased: false, results: run.results.concat({ q, d: q.d, solvedBy, combo, xp, kira, eased })
    });
  }

  // クリアに要る、いっぱつの数と、解き方を見てよい数（決まりの無い物は null）
  function clearLine(run) {
    const total = runTotal(run);
    if (run.mode === 'trial') return { needFirst: total, maxShown: null };
    if (run.mode === 'tower') return { needFirst: isGuardFloor(run.floor) ? TOWER_GUARD_PASS : TOWER_PASS, maxShown: null };
    if (run.mode === 'stage' && !isBoss(run)) return { needFirst: Math.ceil(total / 2), maxShown: Math.floor(total / 3) };
    return { needFirst: null, maxShown: null };
  }
  function isCleared(run, firstCount, shownCount) {
    if (!isDone(run) || isEscaped(run)) return false;
    if (run.mode === 'chest') return shownCount === 0;
    const { needFirst, maxShown } = clearLine(run);
    return (needFirst === null || firstCount >= needFirst) && (maxShown === null || shownCount <= maxShown);
  }
  // 塔でのぼる階の数。ふつうの階を全部いっぱつなら TOWER_SKIP 階（番人の階は飛びこせない）
  function climbOf(run, cleared, firstCount) {
    if (run.mode !== 'tower' || !cleared) return 0;
    return firstCount === TOWER_QUESTIONS && !isGuardFloor(run.floor) && !isGuardFloor(run.floor + 1) ? TOWER_SKIP : 1;
  }
  function starsOf(firstCount, total) {
    if (firstCount === total) return 3;
    return firstCount * 10 >= total * 7 ? 2 : 1;
  }
  // クリアのおまけはステージだけ（たからばこは決まった数）
  function bonusOf(run) {
    if (run.mode === 'chest') return CHEST_BONUS;
    if (run.mode !== 'stage') return 0;
    return Math.floor(clearBonus({ d: run.stage, boss: isBoss(run) }) * (run.replayHalf ? 0.5 : 1));
  }
  function itemsOf(run) {
    const items = { primes: {}, kiraPrimes: [], cards: [], missed: run.results.filter(missedFirst).map(r => questionRef(r.q)) };
    for (const { q, solvedBy, kira } of run.results) {
      if (solvedBy === 'shown') continue;
      if (q.land === 'kj') items.cards.push(q.t);
      if (q.land !== 'pf') continue;
      for (const p of q.factors) {
        items.primes[p] = (items.primes[p] || 0) + 1;
        if (kira && !items.kiraPrimes.includes(p)) items.kiraPrimes.push(p);
      }
    }
    return items;
  }
  function runSummary(run) {
    const total = runTotal(run);
    const firstCount = run.results.filter(r => !missedFirst(r)).length;
    const shownCount = run.results.filter(r => r.solvedBy === 'shown').length;
    const cleared = isCleared(run, firstCount, shownCount);
    const answersXp = run.results.reduce((sum, r) => sum + r.xp, 0);
    const bonusXp = cleared ? bonusOf(run) : 0;
    return {
      done: isDone(run), cleared, escaped: isEscaped(run), stars: cleared && run.mode === 'stage' ? starsOf(firstCount, total) : 0,
      firstCount, shownCount, ...clearLine(run), answered: run.results.length, total, climb: climbOf(run, cleared, firstCount),
      combo: lastCombo(run), comboMax: Math.max(0, ...run.results.map(r => r.combo)),
      answersXp, bonusXp, xp: answersXp + bonusXp, shieldsLeft: shieldsLeft(run), items: itemsOf(run)
    };
  }

  const api = {
    LANDS, PRIMES, NUMBER_RULES, MISS_LIMIT, TITLES, UNLOCK_LEVEL, RATING_START, CHEST_BONUS, RULES, LAND_NAMES,
    makeRng, isPrime, smallestFactor, pfKeysFor,
    genQuestion, questionKey, questionRef, questionFromRef,
    pfStart, pfAct, pfSolution, checkNumber,
    xpForAnswer, clearBonus, totalForLevel, levelFromXp, titleFor, companionFormFor, unlocksAt, updateRating,
    startRun, runNextQuestion, runAnswer, runSummary, towerD, isGuardFloor, towerStartFloor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_CORE = api;
})(typeof window !== 'undefined' ? window : null);
