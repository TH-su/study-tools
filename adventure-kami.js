// 神ハード（mode 'kami'）と絶対神ハード（'zkami'）の「つくる」型の問題。素数を札として置き、条件に合う数をつくる。
// 決まりは adventure-core.js と同じ: 画面・保存・時計に触らない純関数だけ・乱数は引数の rng だけ・渡された物は書き換えない・返す物は全部 JSON にできる素の値。
// 回の進行（startRun・runNextQuestion・runAnswer・runSummary）は core の口をそのまま使う。core が、ここの口を呼ぶ。
//
// ■ 画面が使う口
// どの口も、land はその回の国（省くと森 'pf'）。国の表に行が無ければ、森の物で埋めずに「無い」と答える
// MAKE_RULES[tier][stage]              森の、段（'kami'・'zkami'）とステージごとの表。KAMI_RULES は神の分。全部の国の表は LAND_RULES（国 → 段 → 面）で、MAKE_RULES は その森の分の別名
// LAND_RULES[land][tier][stage]        全部の国の表。画面は読まない（間は core の kamiRoom・書は kamiPages）。道具と試験が読む
// KAMI_RULES[stage]                    ステージ（1〜8）ごとの問題数・いのち・種類・数の範囲。難しさはこの表だけで決まる（tests/kami-rates.mjs の表を見て決めた）
// kamiStage(stage, tier?, land?) → { stage, name（間の名前）, line（種類の一言）, questions, lives, kinds:[種類…] } か null（無いステージ）
// kamiPages(stage, tier?, land?) → [書の頁…]（kamiBook と同じ形）   その面に出る種類の頁。足す行（立方数・つぎの平方数）も、その面の表から決めて入れてある。無い面は []
// kamiQuestion(stage, rng, { recent:[問題の印…], past:[この回で出た q…], tier, land, binds }) → q     ふだんは core の runNextQuestion が呼ぶ。tier は段（省くと神）・binds は q に付ける しばりの印（無ければ付けない）
//   q ＝ { land（その回の国）, d:12, kami:true, kind, form, op:'mul'|'add', need, 材料, prompt:[行…], help, keys:[15個・小さい順], answer, explain:[行…], hints:false }
//     kind 'lcm'|'gcd'|'square'|'divisors'|'pair'|'fermat'（森）・'times'|'fill'（峠）・'bundle'（塔）。峠と塔は、森の種類も使う
//     form lcm・gcd・times は 'two'|'three'、fill は 'one'|'two'（左の数の こ数）、bundle は 'round'（まとめると きりのよい数）|'plain'、square は 'square'（平方数）|'cube'（立方数）、divisors は 'plain'|'set'（使う素数が決まっている）、pair は 'any'|'max'|'min'|'triple'、fermat は 'help'|'plain'
//     need   札の数が決まっている時の数（決まっていない時は null）
//     材料   lcm・gcd・times は nums、fill は left・right、bundle は a・parts、square は n・power（2か3）、divisors は k・primes（無ければ null）、pair・fermat は n
//     help   助けの行の文字（fermat の help だけ。「a × a ＝ …」の a は、答えの2つの まん中）    answer 答えの札（小さい順。答えが1つでない any・triple は null）
//     blind・nobook  しばりの印（core の MAKE_TIERS の binds。絶対神だけ・神には無い）: できた値を見せない・解いている間は書を読めない
//     n と factors は無い事がある。素因数の森の口（pfAct・pfSolution）には渡さない
// kamiStart(q) → play                  { built:[押した順の素数…], mistakes, judged:[最後に「できた！」で見た札・小さい順] か null }。run.play に入り、やりかけにも残る
// kamiAct(q, play, action) → { play, result, text }
//   action は {type:'put', p} 置く ／ {type:'back'} ひとつ もどす ／ {type:'clear'} ぜんぶ けす ／ {type:'send'} できた！
//   result 'put' 'back' 'clear' 札が変わった ／ 'solved' 正解 ／ 'miss' まちがい（play.mistakes が1つ増える。text が一言）
//          'blocked' 受けなかった手（play はそのまま・おてつきに数えない。text があれば画面に出して、札の列をゆらす）
//          'ignored' もう正解した後の手（play はそのまま）
//   画面は手のたびに run = { ...run, play } で入れ替えて保存する。'solved' と、core の missesLeft(run) が 0 の時は、core の runAnswer(run, { solvedBy: core.solvedByOf(run) }) へ
//   窓が出ている間・いのちが 0 の後の手と、問題が出た直後・窓を閉じた直後の「できた！」は、画面が止める（ここは時計を持たない）
// kamiCan(q, play) → { put, back, clear, send }   ボタンを押せるか（真偽）。put は札の数だけで見る（値の上限は kamiAct が断る）
// kamiCheck(q, built) → { ok, fits }    正解か・条件には合うか（ok の時は fits も true。fermat のまちがいは、いつも false）
// kamiShown(q, play) → 数か null        問題を解いている間に、見せてよい値（空・まだ見せない時は null。画面は「？」を出す）。
//   fermat と、問題に blind の印がある時（絶対神ハードは全部）は、置いただけで かけた数が見えると、合うまで置き直すだけで解けるので見せない。いのちを払った札（judged）と同じ中身の間だけ見せる
// kamiShownLine(q, play) → 文字         「2 × 2 × 3 ＝ 12」「89 × 97 ＝ ？」（空は ''）。解いている間の画面・読み上げは、この2つだけから値を読む
// kamiSign(q) → '×'|'＋'              札の間の記号
// kamiValue(q, built) → 数か null       できた値（かけ算かたし算。空は null）。使うのは、答えが決まった後だけ
// kamiOrder(q, built) → 札の配列         そのつくり方（OPS の行）の並びに そろえた札。結果の1問に残す札は、これ
// kamiLine(q, built) → 文字             「2 × 2 × 3 ＝ 12」「17 ＋ 47 ＝ 64」（空は ''）。使うのは、答えが決まった後だけ
// kamiAnswer(q, built?) → 文字          答えの行。答えが1つでない物は、built が正解ならそれ、でなければ例の1つ。結果の1問（run.results）は built（小さい順）を持つ
// kamiSolution(q) → [行…]               解き方の行（q.explain）
// kamiKey(q) → 文字列                   同じ問題かどうかの印（core の questionKey も、これを返す）
// kamiBook(kind, cube?, near?, land?) → { kind, title, lines:[行…], examples:[問題の印…] }   ひでんの書の1枚。examples は、行に載せた例の印（出題しない問題）。cube が true なら、立方数の行も入れる。near が true なら、1回目の平方数で当たらない時の行も入れる（表の fermat に near がある間）。問題からは kamiBook(q.kind, q.form === 'cube', kamiNear(…), q.land)
// kamiNear(kind, stage, tier?, land?) → 真偽   その面の その種類の頁に、near の行が要るか（面の表から決める）。始める前の窓（kamiPages）と、解いている間の「？」の両方が、これで決める
// KAMI_MAX_CARDS ／ KAMI_MAX_VALUE      札の数とかけ算の値の上限 ／ KAMI_HOW 手の説明の1行
(function (root) {
  'use strict';

  const KAMI_MAX_CARDS = 12, KAMI_MAX_VALUE = 9999999;
  const KAMI_HOW = '素数を おいて 数を つくり、できた！を おそう';
  const D = 12, KEY_COUNT = 15;

  // 種類ごとの形（forms）と数の範囲。どの種類・形を出すかは、order があればその順、無ければ、この回でまだ少ない種類から選ぶ
  //   lcm      from〜to の数（素因数は prime まで）・答えは cap まで
  //   gcd      from〜to の数（素因数は prime まで）・答えは least から
  //   square   n は from〜to（素因数は prime まで）・答えの素数は min 個から
  //   divisors 約数の数 k は [小, 大]・答えは cap まで。set は、prime までの素数を size 個つかう
  //   pair     n は from〜to・キーで作れる組が ways 個から
  //   times    from〜to の数（素因数は prime まで）の積。two は2つ・three は3つ ／ 答えの素数は size[0]〜size[1] 個
  //   fill     左の数は left[0]〜left[1]・右の数は right[0]〜right[1]（素因数は prime まで）。one は a×□＝c×d・two は a×b×□＝c×d ／ □ の素数は size[0]〜size[1] 個
  //   bundle   a×p＋a×q。a は a[0]〜a[1]・p と q は p[0]〜p[1]（素因数は どれも prime まで）・p＋q は sum[0]〜sum[1] で、step の倍数。素数の個数は size[0]〜size[1]
  //   gcd の out は、「くくり出す」式で聞く印（答えの決め方は同じ）。apart は、2つの数の差が そのまま答えになる組を出さない
  //   fermat   2つの素数は to まで・差は gap まで。near は下の ZKAMI_RULES の説明。ways は、キーの中にある「答えの まん中を はさんで 同じだけ離れた 素数の組」の数（これより少ないキーは出さない）
  const KAMI_RULES = [null,
    { name: '合体の間', line: 'どちらでも われる 数を つくる', questions: 6, lives: 3, forms: { lcm: { two: { from: 12, to: 72, prime: 11, cap: 1000 } } } },
    { name: 'わかちあいの間', line: 'どの数も わりきる 数を つくる', questions: 6, lives: 3,
      forms: { gcd: { two: { from: 40, to: 240, prime: 13, least: 8 }, three: { from: 40, to: 240, prime: 13, least: 8 } } } },
    { name: '平方の間', line: 'かけると 平方数に なる 数を つくる', questions: 6, lives: 2, forms: { square: { square: { from: 60, to: 1000, prime: 13, min: 1 } } } },
    { name: '約数の間', line: '約数の こ数が ぴったりの 数を つくる', questions: 6, lives: 2,
      order: [['divisors', 'plain'], ['divisors', 'set'], ['divisors', 'set'], ['divisors', 'plain'], ['divisors', 'set'], ['divisors', 'set']],
      forms: { divisors: { plain: { k: [6, 24], cap: 1000 }, set: { size: 2, prime: 11, k: [6, 20], cap: 20000 } } } },
    { name: 'ふたつの素数の間', line: 'たすと ぴったりに なる 素数を えらぶ', questions: 7, lives: 2,
      order: [['pair', 'any'], ['pair', 'any'], ['pair', 'max'], ['pair', 'min'], ['pair', 'max'], ['pair', 'triple'], ['pair', 'triple']],
      forms: { pair: { any: { from: 40, to: 94, ways: 1 }, max: { from: 30, to: 94, ways: 3 }, min: { from: 20, to: 50, ways: 3 }, triple: { from: 41, to: 129, ways: 1 } } } },
    { name: '二乗の差の間', line: '大きな数を 2つの 素数に わける', questions: 8, lives: 2, forms: { fermat: { help: { to: 199, gap: 40, ways: 4 } } } },
    { name: 'まぜまぜの間', line: '6つの ひでんを ぜんぶ つかう', questions: 6, lives: 2,
      forms: {
        lcm: { three: { from: 12, to: 72, prime: 11, cap: 5000 } }, gcd: { three: { from: 60, to: 480, prime: 13, least: 12 } },
        square: { square: { from: 200, to: 3000, prime: 17, min: 2 }, cube: { from: 24, to: 600, prime: 7, min: 2 } },
        divisors: { set: { size: 2, prime: 13, k: [8, 24], cap: 50000 } }, pair: { max: { from: 40, to: 94, ways: 3 } }, fermat: { help: { to: 299, gap: 40, ways: 4 } }
      } },
    { name: '神の間', line: '6つの ひでんの いちばん むずかしい 問題', questions: 7, lives: 1,
      forms: {
        lcm: { three: { from: 24, to: 100, prime: 13, cap: 20000 } }, gcd: { three: { from: 100, to: 720, prime: 17, least: 16 } },
        square: { cube: { from: 60, to: 1500, prime: 11, min: 2 } }, divisors: { set: { size: 3, prime: 11, k: [12, 36], cap: 100000 } },
        pair: { max: { from: 44, to: 94, ways: 3 } }, fermat: { plain: { to: 499, gap: 12, ways: 1 } }
      } }
  ];

  // 絶対神ハードの表。形は上と同じ。かけた数（たした数）を見せない・二乗の差はヒント無し・書は始める前だけ、の決まりは core の MAKE_TIERS（tests/zkami-rates.mjs の表を見て決めた）
  //   作れる問題の数は、1回の中でその形が出うる回数の 10倍以上（和の問題は、キーが 47 までなので数が少ない。だから出る回数を order と、形を2つにする事でおさえる）
  //   near  ヒントの無い二乗の差でも、答えが「まん中に何番目に近い組か」で分けて出す（いちばん近い組ばかりだと、√n を切り上げるだけで当たる）
  const ZKAMI_RULES = [null,
    { name: '真・合体の間', line: '3つの どれでも われる 数を つくる', questions: 7, lives: 2, forms: { lcm: { three: { from: 12, to: 84, prime: 13, cap: 8000 } } } },
    { name: '真・わかちあいの間', line: '3つの どれも わりきる 数を つくる', questions: 7, lives: 2, forms: { gcd: { three: { from: 100, to: 720, prime: 17, least: 12 } } } },
    { name: '真・平方の間', line: 'かけると 平方数か 立方数に なる 数を つくる', questions: 7, lives: 2,
      forms: { square: { square: { from: 200, to: 3000, prime: 17, min: 2 }, cube: { from: 24, to: 1000, prime: 11, min: 2 } } } },
    { name: '真・約数の間', line: '3つの 素数で、約数の こ数が ぴったりの 数を つくる', questions: 7, lives: 1, forms: { divisors: { set: { size: 3, prime: 13, k: [12, 36], cap: 100000 } } } },
    { name: '真・ふたつの素数の間', line: 'たすと ぴったりに なる 素数を えらぶ', questions: 8, lives: 1,
      order: [['pair', 'triple'], ['pair', 'max'], ['pair', 'min'], ['pair', 'max'], ['pair', 'triple'], ['pair', 'min'], ['pair', 'max'], ['pair', 'triple']],
      forms: { pair: { max: { from: 16, to: 94, ways: 2 }, min: { from: 16, to: 94, ways: 2 }, triple: { from: 61, to: 137, ways: 1 } } } },   // 141 は 47＋47＋47 だけなので入れない（問いの文は「2回まで」）
    { name: '真・二乗の差の間', line: 'ヒントなしで、大きな数を 2つの 素数に わける', questions: 8, lives: 1, forms: { fermat: { plain: { to: 499, gap: 40, ways: 4, near: true } } } },
    { name: '真・まぜまぜの間', line: '6つの ひでんを ぜんぶ つかう', questions: 8, lives: 1,
      forms: {
        lcm: { three: { from: 24, to: 100, prime: 13, cap: 20000 } }, gcd: { three: { from: 100, to: 720, prime: 17, least: 16 } },
        square: { square: { from: 500, to: 5000, prime: 19, min: 2 }, cube: { from: 60, to: 1500, prime: 11, min: 2 } },
        divisors: { set: { size: 3, prime: 11, k: [12, 36], cap: 100000 } }, pair: { max: { from: 30, to: 94, ways: 3 }, min: { from: 20, to: 94, ways: 3 } }, fermat: { plain: { to: 499, gap: 40, ways: 4, near: true } }
      } },
    { name: '絶対神の間', line: '6つの ひでんの、神も なやむ 問題', questions: 9, lives: 1,
      forms: {
        lcm: { three: { from: 30, to: 126, prime: 17, cap: 60000 } }, gcd: { three: { from: 150, to: 990, prime: 19, least: 18 } },
        square: { cube: { from: 100, to: 3000, prime: 13, min: 3 } }, divisors: { set: { size: 3, prime: 17, k: [16, 48], cap: 100000 } },
        pair: { max: { from: 40, to: 94, ways: 2 }, min: { from: 20, to: 94, ways: 2 } }, fermat: { plain: { to: 699, gap: 40, ways: 4, near: true } }
      } }
  ];
  // かけ算の峠の、神と絶対神の表（tests/land-rates.mjs の表を見て決めた）。ボスは、手数の多い種類を多めに出す
  const MUL_KAMI_RULES = [null,
    { name: 'かけ算合体の間', line: '2つの 数の かけ算を、素数で 組みなおす', questions: 6, lives: 3,
      forms: { times: { two: { from: 16, to: 60, prime: 7, size: [6, 9] } } } },
    { name: 'つりあいの間', line: '＝ の 左と 右が 同じに なる 数を つくる', questions: 6, lives: 3,
      forms: { fill: { one: { left: [12, 45], right: [12, 60], prime: 11, size: [3, 8] } } } },
    { name: '平方の間', line: 'かけると 平方数に なる 数を つくる', questions: 6, lives: 2,
      forms: { square: { square: { from: 300, to: 3000, prime: 13, min: 2 } } } },
    { name: '三つかけ算の間', line: '3つの 数の かけ算を、素数で 組みなおす', questions: 7, lives: 2,
      forms: { times: { three: { from: 16, to: 48, prime: 7, size: [8, 12] } } } },
    { name: '大つりあいの間', line: '長い 式の 左と 右を そろえる', questions: 7, lives: 2,
      forms: { fill: { two: { left: [6, 28], right: [20, 80], prime: 11, size: [3, 8] } } } },
    { name: '二乗の差の間', line: '大きな数を 2つの 素数に わける', questions: 7, lives: 1,
      forms: { fermat: { help: { to: 199, gap: 40, ways: 4 } } } },
    { name: 'まぜまぜの間', line: '4つの ひでんを ぜんぶ つかう', questions: 8, lives: 1,
      forms: { times: { three: { from: 24, to: 60, prime: 7, size: [9, 12] } }, fill: { two: { left: [6, 28], right: [24, 80], prime: 11, size: [3, 8] } }, square: { square: { from: 500, to: 5000, prime: 19, min: 2 } }, fermat: { help: { to: 299, gap: 40, ways: 4 } } } },
    { name: 'かけ算の神の間', line: '4つの ひでんの いちばん むずかしい 問題', questions: 9, lives: 1,
      order: [['fill', 'two'], ['times', 'three'], ['fermat', 'plain'], ['fill', 'two'], ['times', 'three'], ['square', 'cube'], ['fill', 'two'], ['times', 'three'], ['fermat', 'plain']],
      forms: { times: { three: { from: 30, to: 96, prime: 7, size: [11, 12] } }, fill: { two: { left: [8, 40], right: [40, 120], prime: 7, size: [3, 8] } }, square: { cube: { from: 300, to: 4000, prime: 13, min: 3 } }, fermat: { plain: { to: 499, gap: 40, ways: 4, near: true } } } }
  ];
  const MUL_ZKAMI_RULES = [null,
    { name: '真・かけ算合体の間', line: '3つの 数の かけ算を、素数で 組みなおす', questions: 7, lives: 2,
      forms: { times: { three: { from: 12, to: 40, prime: 11, size: [7, 11] } } } },
    { name: '真・つりあいの間', line: '長い 式の 左と 右を そろえる', questions: 7, lives: 2,
      forms: { fill: { two: { left: [6, 28], right: [20, 80], prime: 11, size: [3, 8] } } } },
    { name: '真・平方の間', line: 'かけると 平方数か 立方数に なる 数を つくる', questions: 7, lives: 2,
      forms: { square: { square: { from: 500, to: 5000, prime: 17, min: 2 }, cube: { from: 60, to: 1500, prime: 11, min: 2 } } } },
    { name: '真・三つかけ算の間', line: '大きい 3つの 数の かけ算を、素数で 組みなおす', questions: 7, lives: 1,
      forms: { times: { three: { from: 24, to: 72, prime: 7, size: [9, 12] } } } },
    { name: '真・大つりあいの間', line: '大きい 数の 長い 式を そろえる', questions: 7, lives: 1,
      forms: { fill: { two: { left: [6, 32], right: [24, 90], prime: 11, size: [3, 8] } } } },
    { name: '真・二乗の差の間', line: 'ヒントなしで、大きな数を 2つの 素数に わける', questions: 8, lives: 1,
      forms: { fermat: { plain: { to: 499, gap: 40, ways: 4, near: true } } } },
    { name: '真・まぜまぜの間', line: '4つの ひでんを ぜんぶ つかう', questions: 8, lives: 1,
      forms: { times: { three: { from: 30, to: 80, prime: 7, size: [10, 12] } }, fill: { two: { left: [8, 36], right: [36, 99], prime: 7, size: [3, 8] } }, square: { cube: { from: 200, to: 3000, prime: 13, min: 3 } }, fermat: { plain: { to: 499, gap: 40, ways: 4, near: true } } } },
    { name: 'かけ算の絶対神の間', line: '4つの ひでんの、神も なやむ 問題', questions: 9, lives: 1,
      order: [['fill', 'two'], ['times', 'three'], ['fermat', 'plain'], ['fill', 'two'], ['times', 'three'], ['square', 'cube'], ['fill', 'two'], ['times', 'three'], ['fermat', 'plain']],
      forms: { times: { three: { from: 36, to: 120, prime: 7, size: [11, 12] } }, fill: { two: { left: [12, 50], right: [48, 150], prime: 7, size: [3, 8] } }, square: { cube: { from: 500, to: 6000, prime: 13, min: 4 } }, fermat: { plain: { to: 699, gap: 40, ways: 4, near: true } } } }
  ];
  // 分配の塔の、神と絶対神の表（同上）
  const DL_KAMI_RULES = [null,
    { name: 'くくり出しの間', line: '2つの 項から、いちばん大きい 数を くくり出す', questions: 6, lives: 3,
      forms: { gcd: { two: { from: 24, to: 150, prime: 13, least: 6, out: true, apart: true } } } },
    { name: 'まとめの間', line: '同じ 数で まとめて、素数で 組みなおす', questions: 6, lives: 2,
      forms: { bundle: { round: { a: [12, 39], p: [11, 69], sum: [30, 100], step: 10, prime: 47, size: [4, 9] } } } },
    { name: '三つくくりの間', line: '3つの 項から、いちばん大きい 数を くくり出す', questions: 6, lives: 3,
      forms: { gcd: { three: { from: 40, to: 300, prime: 13, least: 8, out: true, apart: true } } } },
    { name: '大まとめの間', line: 'きりの よくない 数も、まとめて 組みなおす', questions: 7, lives: 2,
      forms: { bundle: { plain: { a: [16, 48], p: [11, 49], sum: [40, 90], step: 1, prime: 13, size: [6, 10] } } } },
    { name: '合体の間', line: '3つの どれでも われる 数を つくる', questions: 6, lives: 2,
      forms: { lcm: { three: { from: 12, to: 72, prime: 11, cap: 5000 } } } },
    { name: '大くくりの間', line: '大きい 3つの 項から くくり出す', questions: 6, lives: 3,
      forms: { gcd: { three: { from: 60, to: 480, prime: 13, least: 12, out: true, apart: true } } } },
    { name: 'まぜまぜの間', line: '3つの ひでんを ぜんぶ つかう', questions: 6, lives: 1,
      forms: { gcd: { three: { from: 40, to: 300, prime: 13, least: 8, out: true, apart: true } }, bundle: { plain: { a: [16, 48], p: [11, 49], sum: [40, 90], step: 1, prime: 13, size: [6, 10] } }, lcm: { three: { from: 12, to: 72, prime: 11, cap: 5000 } } } },
    { name: '分配の神の間', line: '3つの ひでんの いちばん むずかしい 問題', questions: 7, lives: 1,
      forms: { gcd: { three: { from: 60, to: 480, prime: 13, least: 12, out: true, apart: true } }, bundle: { plain: { a: [24, 72], p: [21, 79], sum: [60, 144], step: 1, prime: 11, size: [8, 12] } }, lcm: { three: { from: 24, to: 100, prime: 13, cap: 20000 } } } }
  ];
  const DL_ZKAMI_RULES = [null,
    { name: '真・くくり出しの間', line: '3つの 項から、いちばん大きい 数を くくり出す', questions: 7, lives: 2,
      forms: { gcd: { three: { from: 40, to: 300, prime: 13, least: 8, out: true, apart: true } } } },
    { name: '真・まとめの間', line: 'きりの よくない 数も、まとめて 組みなおす', questions: 7, lives: 2,
      forms: { bundle: { plain: { a: [16, 48], p: [11, 49], sum: [40, 90], step: 1, prime: 13, size: [6, 10] } } } },
    { name: '真・三つくくりの間', line: '大きい 3つの 項から くくり出す', questions: 7, lives: 2,
      forms: { gcd: { three: { from: 60, to: 480, prime: 13, least: 12, out: true, apart: true } } } },
    { name: '真・大まとめの間', line: '大きい 数を まとめて 組みなおす', questions: 7, lives: 1,
      forms: { bundle: { plain: { a: [24, 72], p: [21, 79], sum: [60, 144], step: 1, prime: 11, size: [8, 12] } } } },
    { name: '真・合体の間', line: '3つの どれでも われる、大きい 数を つくる', questions: 8, lives: 1,
      forms: { lcm: { three: { from: 24, to: 100, prime: 13, cap: 20000 } } } },
    { name: '真・大くくりの間', line: 'もっと 大きい 3つの 項から くくり出す', questions: 7, lives: 2,
      forms: { gcd: { three: { from: 100, to: 720, prime: 17, least: 16, out: true, apart: true } } } },
    { name: '真・まぜまぜの間', line: '3つの ひでんを ぜんぶ つかう', questions: 8, lives: 1,
      forms: { gcd: { three: { from: 60, to: 480, prime: 13, least: 12, out: true, apart: true } }, bundle: { plain: { a: [24, 72], p: [21, 79], sum: [60, 144], step: 1, prime: 11, size: [8, 12] } }, lcm: { three: { from: 24, to: 100, prime: 13, cap: 20000 } } } },
    { name: '分配の絶対神の間', line: '3つの ひでんの、神も なやむ 問題', questions: 9, lives: 1,
      forms: { gcd: { three: { from: 100, to: 720, prime: 17, least: 16, out: true, apart: true } }, bundle: { plain: { a: [36, 96], p: [31, 99], sum: [90, 198], step: 1, prime: 11, size: [9, 12] } }, lcm: { three: { from: 40, to: 120, prime: 13, cap: 60000 } } } }
  ];
  // 国 → 段 → 面。まだ無い国は、行ごと書かない
  const LAND_RULES = {
    pf: { kami: KAMI_RULES, zkami: ZKAMI_RULES },
    // かけ算の峠（mul）
    mul: { kami: MUL_KAMI_RULES, zkami: MUL_ZKAMI_RULES },
    // 分配の塔（dl）
    dl: { kami: DL_KAMI_RULES, zkami: DL_ZKAMI_RULES },
    // ことわざの里（kj）
  };
  const MAKE_RULES = LAND_RULES.pf;   // 森の分の別名

  /* ---------- 数の道具 ---------- */
  // 読み込む順番に縛られないよう、呼ばれた時に探す（core も、ここを呼ばれた時に探す）
  function core() {
    if (root && root.ADV_CORE) return root.ADV_CORE;
    if (typeof require === 'function') return require('./adventure-core.js');
    throw new Error('adventure-core.js が読み込まれていません');
  }
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const pick = (rng, list) => list[Math.floor(rng() * list.length)];
  const product = list => list.reduce((a, b) => a * b, 1);
  const sum = list => list.reduce((a, b) => a + b, 0);
  const sorted = list => list.slice().sort((a, b) => a - b);
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const unique = list => list.filter((v, i) => list.indexOf(v) === i);
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const lcm = (a, b) => a / gcd(a, b) * b;
  const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const plainKeys = () => core().pfKeysFor(D);
  // 小さい順の素因数（1 は空）
  function factorsOf(n) {
    const out = [];
    for (let p = 2; p * p <= n; p++) while (n % p === 0) { out.push(p); n /= p; }
    return n > 1 ? out.concat(n) : out;
  }
  const countIn = (list, p) => list.filter(v => v === p).length;
  const repeats = list => unique(list).length < list.length;
  const repeat = (p, n) => new Array(n).fill(p);

  /* ---------- 答えの求め方（材料だけから決まる） ---------- */
  // かけると平方数（power 2）・立方数（3）になる、足りない素数
  const lacking = (n, power) => {
    const list = factorsOf(n);
    return unique(list).flatMap(p => repeat(p, (power - countIn(list, p) % power) % power));
  };
  // 約数がちょうど k こで、いちばん小さい数の素因数。primes があれば、その素数を全部使い、ほかは使わない物の中で。無ければ null
  function leastWith(k, primes) {
    let best = null;
    const take = (i, left, list, n) => {
      if (n > KAMI_MAX_VALUE || (best && n >= best.n)) return;
      const keys = primes || plainKeys(), done = left === 1;
      if (done && (!primes || i === primes.length)) { best = { n, list }; return; }
      if (done || i >= keys.length) return;
      for (let e = 1; e < left; e++) if (left % (e + 1) === 0) take(i + 1, left / (e + 1), list.concat(repeat(keys[i], e)), n * keys[i] ** e);
    };
    take(0, k, [], 1);
    return best && best.list;
  }
  // たすと n になる素数の組。only はキーの素数だけで
  function pairsOf(n, only) {
    const { isPrime } = core();
    return (only || range(2, n)).filter(a => 2 * a <= n && isPrime(a) && (only ? only.includes(n - a) : isPrime(n - a))).map(a => [a, n - a]);
  }
  const triplesOf = (n, keys) => keys.flatMap(a => keys.filter(b => b >= a && n - a - b >= b && keys.includes(n - a - b)).map(b => [a, b, n - a - b]));
  // かけた数は、2つが近いほど大きい（小さい順に並んでいるので、max は最後・min は最初）
  const endPair = (pairs, form) => pairs[form === 'max' ? pairs.length - 1 : 0];
  // k を、2 以上の数の かけ算に分ける分け方の全部（大きい順に並べる）。count があれば、その こ数に分ける物だけ
  function splitsOf(k, count, most = k) {
    if (k === 1) return count ? [] : [[]];
    if (count === 0) return [];
    return range(2, most).reverse().filter(d => k % d === 0).flatMap(d => splitsOf(k / d, count === undefined ? undefined : count - 1, d).map(rest => [d, ...rest]));
  }
  // 約数が k この数を、分け方ごとに1つずつ（大きい こ数を、小さい素数に）。できた数の小さい順
  function madeBySplits(k, primes) {
    return splitsOf(k, primes ? primes.length : undefined).map(split => {
      const list = split.flatMap((d, i) => repeat((primes || plainKeys())[i], d - 1));
      return { split, list, n: product(list) };
    }).sort((a, b) => a.n - b.n);
  }
  // キーの中で、a を はさんで 同じだけ離れた 素数の組の数
  const mirrored = (keys, a) => keys.filter(p => p < a && keys.includes(2 * a - p)).length;
  // 2つの素数 p・q が入る、続いた15個の素数の並び。まん中を はさむ組が ways 個から
  function windowsFor([p, q], ways) {
    const { PRIMES } = core(), first = PRIMES.indexOf(p), last = PRIMES.indexOf(q);
    return range(Math.max(KEY_COUNT, last - KEY_COUNT + 1), Math.min(first, PRIMES.length - KEY_COUNT)).map(from => PRIMES.slice(from, from + KEY_COUNT)).filter(keys => mirrored(keys, (p + q) / 2) >= ways);
  }

  /* ---------- 文 ---------- */
  const times = list => list.join('×');
  const and = list => list.join(' と ');
  const countText = list => unique(list).map(p => `${p} が ${countIn(list, p)}こ`).join('、');
  const splitText = n => `${n} ＝ ${times(factorsOf(n))}`;
  const madeText = list => (list.length > 1 ? `${times(list)} ＝ ${product(list)}` : String(list[0]));

  /* ---------- 問題の種類 ---------- */
  // pool(範囲, form) → 材料の一覧を答えごとなどに分けた物 ／ key(材料) → 印の後ろ ／ answer(材料, form) → 札か null（答えが1つでない）
  // look(q, 札) → { ok, fits } ／ text(材料, form) → 問いの行 ／ explain(材料, form, 答え) → 解き方の行 ／ more(q) → 「条件には合う」の一言
  // blind は、「できた！」の前に できた値を見せない種類（kamiShown）。絶対神ハードでは、どの種類でも見せない（問題 q の印 blind）
  const grouped = (list, by) => {
    const map = new Map();
    for (const m of list) { const k = by(m); if (map.has(k)) map.get(k).push(m); else map.set(k, [m]); }
    return Array.from(map.values());
  };
  const smooth = ({ from, to, prime }) => range(from, to).filter(n => { const f = factorsOf(n); return f.length > 1 && f[f.length - 1] <= prime; });
  // list から count 個の組（小さい順）。どの2つも ok を満たす物だけ
  const groupsOf = (list, count, ok) => (count === 0 ? [[]] : list.flatMap((a, i) => groupsOf(list.slice(i + 1).filter(b => ok(a, b)), count - 1, ok).map(rest => [a, ...rest])));
  const pairsIn = ([a, b, c]) => (c === undefined ? [] : [[a, b], [a, c], [b, c]]);
  const sizeOf = form => (form === 'three' ? 3 : 2);
  // from〜to のうち、素因数が prime までの数（smooth と違い、素数そのものも入る）
  const within = ([from, to], prime) => range(from, to).filter(n => factorsOf(n).every(p => p <= prime));
  const inSize = (list, [least, most]) => list.length >= least && list.length <= most && repeats(list);   // 答えの札の数。同じ素数が1つも重ならない答えは、出た素数を1枚ずつ置くだけで当たるので出さない
  const noMultiple = (a, b) => b % a !== 0 && gcd(a, b) > 1;
  const smaller = n => `じょうけんには あうけど、もっと ${n} 数が あるよ`;

  // つくり方（問題の op）ごとの、値・札の並びの そろえ方（order。同じ中身かを比べる形で、結果に残る札と 答えの式も この並び）・記号・値の上限
  const BASE_OP = { order: sorted };   // 行に書かなければ これ。並べる順番に意味が無い つくり方は、小さい順
  const OPS = {
    mul: { ...BASE_OP, value: product, sign: '×', max: KAMI_MAX_VALUE },
    add: { ...BASE_OP, value: sum, sign: '＋', max: Infinity }
  };
  const kamiOrder = (q, built) => OPS[q.op].order(built);

  const KINDS = {
    lcm: {
      op: 'mul', key: m => m.nums.join(','),
      // 3つの時は、どの数が欠けても答えが変わる物だけ
      pool: (r, form) => grouped(groupsOf(smooth(r), sizeOf(form), noMultiple).map(nums => ({ nums })).filter(({ nums }) => {
        const v = nums.reduce(lcm);
        return v <= r.cap && repeats(factorsOf(v)) && pairsIn(nums).every(two => two.reduce(lcm) !== v);
      }), m => m.nums.reduce(lcm)),
      answer: m => factorsOf(m.nums.reduce(lcm)),
      look: (q, built) => { const v = product(built); return { ok: v === q.nums.reduce(lcm), fits: q.nums.every(n => v % n === 0) }; },
      text: m => [`${and(m.nums)} の ${m.nums.length > 2 ? 'どれでも' : 'どちらでも'} われる、`, 'いちばん小さい数を つくろう'],
      explain: (m, form, answer) => [...m.nums.map(splitText), `素数ごとに、多い方の こ数だけ えらぶ。${countText(answer)}`, madeText(answer)],
      more: () => smaller('小さい')
    },
    gcd: {
      op: 'mul', key: m => m.nums.join(','),
      pool: (r, form) => grouped(groupsOf(smooth(r), sizeOf(form), (a, b) => b % a !== 0 && gcd(a, b) >= r.least && repeats(factorsOf(gcd(a, b)))).map(nums => ({ nums })).filter(({ nums }) => {
        const v = nums.reduce(gcd);
        return v >= r.least && repeats(factorsOf(v)) && nums.some(n => factorsOf(n).some(p => v % p !== 0)) && pairsIn(nums).every(two => two.reduce(gcd) !== v)
          && !(r.apart && nums.some((n, i) => nums.slice(i + 1).some(x => x - n === v)));
      }), m => m.nums.reduce(gcd)),
      answer: m => factorsOf(m.nums.reduce(gcd)),
      look: (q, built) => { const v = product(built); return { ok: v === q.nums.reduce(gcd), fits: q.nums.every(n => n % v === 0) }; },
      text: (m, form, r) => (r.out ? [`${termsText(m.nums)} を □(…) の形に くくる。`, '□に はいる いちばん大きい数を つくろう'] : [`${and(m.nums)} を ${m.nums.length > 2 ? 'どれも' : 'どちらも'} わりきる、`, 'いちばん大きい数を つくろう']),
      explain: (m, form, answer, r) => [...m.nums.map(splitText), `素数ごとに、少ない方の こ数だけ えらぶ。${countText(answer)}`, madeText(answer),
        ...(r.out ? [`${termsText(m.nums)} ＝ ${product(answer)}(${termsText(m.nums.map(n => n / product(answer)))})`] : [])],
      more: () => smaller('大きい')
    },
    square: {
      op: 'mul', key: m => `${m.power}:${m.n}`,
      // 「n の素数を1枚ずつ」が答えにならない物だけ
      pool: (r, form) => {
        const power = form === 'cube' ? 3 : 2;
        return grouped(smooth(r).map(n => ({ n, power })).filter(({ n }) => {
          const list = lacking(n, power), had = factorsOf(n);
          return list.length >= r.min && list.length <= KAMI_MAX_CARDS && !same(list, unique(had)) && n * product(list) <= KAMI_MAX_VALUE
            && (form === 'cube' || unique(had).some(p => countIn(had, p) % 2 === 0));
        }), m => product(lacking(m.n, m.power)));
      },
      answer: m => lacking(m.n, m.power),
      look: (q, built) => {
        const all = factorsOf(q.n).concat(built);
        return { ok: same(sorted(built), lacking(q.n, q.power)), fits: unique(all).every(p => countIn(all, p) % q.power === 0) };
      },
      text: m => [`${m.n} に かけると ${m.power === 3 ? '立方数' : '平方数'}（同じ数を ${m.power}回 かけた数）に なる、`, 'いちばん小さい数を つくろう'],
      explain: (m, form, answer) => {
        const all = sorted(factorsOf(m.n).concat(answer)), base = product(unique(all).flatMap(p => repeat(p, countIn(all, p) / m.power)));
        return [splitText(m.n), `どの素数も ${m.power === 3 ? '3の倍数こ' : 'ぐう数こ'}に したい。たりないのは ${countText(answer)}`, madeText(answer),
          `${m.n}×${product(answer)} ＝ ${product(all)} ＝ ${times(repeat(base, m.power))}`];
      },
      more: () => smaller('小さい')
    },
    divisors: {
      op: 'mul', key: m => `${m.k}:${m.primes ? m.primes.join(',') : ''}`,
      // 出た素数を1枚ずつ・2 を k−1 枚 が答えにならないよう、答えに同じ素数が2つ以上あり、素数が2種類以上の物だけ。set は、決まりが無い時と答えがちがう物だけ
      pool: (r, form) => {
        const sets = form === 'set' ? groupsOf(plainKeys().filter(p => p <= r.prime), r.size, () => true) : [null];
        return grouped(range(r.k[0], r.k[1]).flatMap(k => sets.map(primes => ({ k, primes }))).filter(({ k, primes }) => {
          const list = leastWith(k, primes), free = primes && leastWith(k, null);
          return list && list.length <= KAMI_MAX_CARDS && product(list) <= r.cap && repeats(list) && unique(list).length > 1 && !(free && same(free, list));
        }), m => m.k);
      },
      answer: m => leastWith(m.k, m.primes),
      look: (q, built) => {
        const v = sorted(built), kinds = unique(v), fits = product(kinds.map(p => countIn(v, p) + 1)) === q.k && (!q.primes || same(kinds, q.primes));
        return { ok: fits && product(v) === product(leastWith(q.k, q.primes)), fits };
      },
      text: m => (m.primes
        ? [`${and(m.primes)} を ${m.primes.length > 2 ? 'ぜんぶ' : 'どちらも'} つかい、ほかの素数は つかわない数のうち、`, `約数が ちょうど ${m.k}こ で いちばん小さい数を つくろう`]
        : [`約数が ちょうど ${m.k}こ ある数のうち、`, 'いちばん小さい数を つくろう']),
      // 書のやり方（分け方を ならべて くらべる）を、その問題の数で見せる。ほかの分け方は、できた数の小さい順に2つまで
      explain: (m, form, answer) => {
        const ways = madeBySplits(m.k, m.primes), [best] = ways, top = [madeText(answer), `約数の こ数は ${unique(answer).map(p => `(${countIn(answer, p)}＋1)`).join('×')} ＝ ${m.k}こ`];
        if (ways.length > 1) {
          return [...top, ...ways.slice(1, 3).map(({ split, list, n }) => `${split.length > 1 ? `${m.k} ＝ ${times(split)} だと` : `${m.k} を 分けないと`} ${countText(list)} で ${n}`), `くらべると ${best.n} が いちばん小さい`];
        }
        return [...top, `素数が ${m.primes.length}つ だから、${m.k} の 分け方は ${times(best.split)} だけ`, ...(unique(best.split).length > 1 ? ['大きい こ数から じゅんに、小さい 素数に あてるよ'] : [])];
      },
      more: () => smaller('小さい')
    },
    pair: {
      op: 'add', need: form => (form === 'triple' ? 3 : 2), key: m => `${m.form}:${m.n}`,
      // max・min は、キーに無い素数の組まで入れて比べても答えが変わらない n だけ
      pool: (r, form) => [range(r.from, r.to).filter(n => n % 2 === (form === 'triple' ? 1 : 0)).filter(n => {
        const keys = plainKeys(), ways = form === 'triple' ? triplesOf(n, keys) : pairsOf(n, keys);
        return ways.length >= r.ways && (!['max', 'min'].includes(form) || same(endPair(ways, form), endPair(pairsOf(n), form)));
      }).map(n => ({ n, form }))],
      answer: (m, form) => (['max', 'min'].includes(form) ? endPair(pairsOf(m.n), form) : null),
      look: (q, built) => {
        const fits = built.length === q.need && sum(built) === q.n;
        return { ok: fits && (!['max', 'min'].includes(q.form) || same(sorted(built), endPair(pairsOf(q.n), q.form))), fits };
      },
      text: (m, form) => [`たすと ${m.n} に なる ${form === 'triple' ? 3 : 2}つの素数${form === 'max' ? 'のうち、かけた数が いちばん大きい 組' : form === 'min' ? 'のうち、かけた数が いちばん小さい 組' : ''}を えらぼう`,
        '同じ素数を 2回 つかっても いい'],
      explain: (m, form, answer) => {
        const line = list => `${list.join('＋')} ＝ ${m.n}`, ways = pairsOf(m.n, plainKeys());
        if (!answer) return [`たとえば ${line(exampleOf(m.n, form))}`];
        const other = endPair(ways, form === 'max' ? 'min' : 'max');
        return [line(answer), `かけた数は ${times(answer)} ＝ ${product(answer)}。${times(other)} ＝ ${product(other)} より ${form === 'max' ? '大きい' : '小さい'}`,
          form === 'max' ? 'まん中に 近い 2つほど、かけた数は 大きく なるよ' : 'はなれた 2つほど、かけた数は 小さく なるよ'];
      },
      more: q => `たすと ${q.n} には なるけど、かけた数が もっと ${q.form === 'max' ? '大きい' : '小さい'} 組が あるよ`
    },
    fermat: {
      op: 'mul', blind: true, need: () => 2, key: m => String(m.n),
      // 助けの行がある時は、答えが「まん中に何番目に近い組か」で分ける（3番目から先は1つにまとめる）。いつも いちばん近い組が答えだと、ヒントの両どなりを押すだけで当たる
      pool: (r, form) => {
        const { PRIMES } = core(), list = PRIMES.filter(p => p > plainKeys()[KEY_COUNT - 1] && p <= r.to);
        const pairs = list.flatMap(p => list.filter(q => q > p && q - p <= r.gap && windowsFor([p, q], r.ways).length).map(q => [p, q]));
        const near = ([p, q]) => Math.min(3, mirrored(PRIMES.filter(x => x >= p && x <= q), (p + q) / 2));
        return grouped(pairs, form === 'help' || r.near ? near : () => 1).map(group => group.map(([p, q]) => ({ n: p * q })));
      },
      answer: m => factorsOf(m.n),
      look: (q, built) => { const ok = built.length === 2 && product(built) === q.n; return { ok, fits: ok }; },
      text: m => [`かけると ${m.n} に なる 2つの素数を えらぼう`],
      explain: (m, form, answer) => {
        const a = (answer[0] + answer[1]) / 2, b = a - answer[0];
        return [`${a}×${a} ＝ ${a * a}`, `${a * a} − ${m.n} ＝ ${b * b} ＝ ${b}×${b}`, `${m.n} ＝ (${a}−${b})×(${a}＋${b}) ＝ ${times(answer)}`];
      },
      help: (m, answer) => { const a = sum(answer) / 2; return `${a} × ${a} ＝ ${a * a}`; },
      // √n の近くの素数15個。答えがいつも並びのまん中だと数を見ずに当たるので、ずらして並べる
      keys: (answer, rng, r) => pick(rng, windowsFor(answer, r.ways)),
      more: () => ''
    },
    // ここから下の3つは、条件に合う数が1つだけ（「条件には合うが答えでない」が無い）
    times: {
      op: 'mul', key: m => m.nums.join(','),
      // どの数にも同じ素数が重ならないと、数ごとに素数を1枚ずつ置くだけで当たるので出さない
      pool: (r, form) => grouped(groupsOf(within([r.from, r.to], r.prime).filter(n => factorsOf(n).length > 1), sizeOf(form), () => true).map(nums => ({ nums })).filter(({ nums }) => {
        const lists = nums.map(factorsOf);
        return inSize(lists.flat(), r.size) && lists.some(repeats) && product(nums) <= KAMI_MAX_VALUE;
      }), m => product(m.nums)),
      answer: m => sorted(m.nums.flatMap(factorsOf)),
      look: (q, built) => { const ok = product(built) === product(q.nums); return { ok, fits: ok }; },
      text: m => [`${m.nums.join(' × ')} と`, '同じ数を つくろう'],
      explain: (m, form, answer) => [...m.nums.map(splitText), 'この素数を ぜんぶ ならべると、同じ数に なる', madeText(answer)],
      more: () => ''
    },
    fill: {
      op: 'mul', key: m => `${m.left.join(',')}:${m.right.join(',')}`,
      // 左の数が右の数を わりきる物・□が式の数と同じになる物は、約分が見えてしまうので出さない。左の数は、右の積の約数から さがす
      pool: (r, form) => {
        const list = ends => within(ends, r.prime).filter(n => factorsOf(n).length > 1), lefts = list(r.left);
        const ways = groupsOf(list(r.right), 2, () => true).flatMap(right => {
          const all = product(right), fits = lefts.filter(a => all % a === 0 && right.every(n => n % a !== 0));
          return (form === 'two' ? groupsOf(fits, 2, (a, b) => all % (a * b) === 0) : fits.map(a => [a])).map(left => ({ left, right }));
        });
        return grouped(ways.filter(m => { const v = boxOf(m); return inSize(factorsOf(v), r.size) && ![...m.left, ...m.right].includes(v); }), boxOf);
      },
      answer: m => factorsOf(boxOf(m)),
      look: (q, built) => { const ok = product(built) * product(q.left) === product(q.right); return { ok, fits: ok }; },
      text: m => [`${m.left.join(' × ')} × □ ＝ ${m.right.join(' × ')}`, '□に はいる 数を つくろう'],
      explain: (m, form, answer) => {
        const side = list => `${times(list)} ＝ ${times(sorted(list.flatMap(factorsOf)))}`;
        return [`左は ${side(m.left)}`, `右は ${side(m.right)}`, `両がわを そろえる。左に たりないのは ${countText(answer)}`, madeText(answer)];
      },
      more: () => ''
    },
    bundle: {
      op: 'mul', key: m => `${m.a}:${m.parts.join(',')}`,
      pool: r => grouped(within(r.a, r.prime).flatMap(a => groupsOf(within(r.p, r.prime), 2, (p, q) => p + q >= r.sum[0] && p + q <= r.sum[1] && (p + q) % r.step === 0).map(parts => ({ a, parts })))
        .filter(m => { const list = factorsOf(bundled(m)); return inSize(list, r.size) && list[list.length - 1] <= plainKeys()[KEY_COUNT - 1] && bundled(m) <= KAMI_MAX_VALUE; }), bundled),
      answer: m => factorsOf(bundled(m)),
      look: (q, built) => { const ok = product(built) === bundled(q); return { ok, fits: ok }; },
      text: m => [`${m.parts.map(p => `${m.a} × ${p}`).join(' ＋ ')} と`, '同じ数を つくろう'],
      explain: (m, form, answer) => {
        const all = sum(m.parts), own = factorsOf(m.a);
        return [`${m.a} が どちらにも あるから、${m.a}×(${m.parts.join('＋')}) ＝ ${m.a}×${all}`, ...(own.length > 1 ? [splitText(m.a)] : []), ...(factorsOf(all).length > 1 ? [splitText(all)] : []), madeText(answer)];
      },
      more: () => ''
    }
  };
  const boxOf = m => product(m.right) / product(m.left);   // □に はいる数
  const bundled = m => m.a * sum(m.parts);
  // 項の式（84x ＋ 60）。さいごの項には文字が付かない。1x は x と書く
  const termsText = nums => nums.map((n, i) => (i === nums.length - 1 ? String(n) : `${n === 1 ? '' : n}${'xy'[i]}`)).join(' ＋ ');
  // 答えが1つでない問題の例（まん中あたりの組）
  function exampleOf(n, form) {
    const ways = form === 'triple' ? triplesOf(n, plainKeys()) : pairsOf(n, plainKeys());
    return ways[Math.floor(ways.length / 2)];
  }
  const kindOf = q => KINDS[q.kind];

  /* ---------- 出題 ---------- */
  const keyOf = (kind, m) => `kami:${kind}:${KINDS[kind].key(m)}`;
  const kamiKey = q => keyOf(q.kind, q);
  // 書は解いている間も読めるので、書の例と同じ問題は、どの間でも出さない
  // 抜くのは、その国の頁の例だけ（ほかの国の頁に例を足しても、この国の問題の列は変わらない）
  const examplesOf = (kind, land) => bookOf(kind, land).examples.map(m => keyOf(kind, m));
  const ruleOf = (tier, stage, land = 'pf') => (own(own(LAND_RULES, land) || {}, tier) || [])[stage];
  // 表と書だけで決まるので、1度作ったら使い回す（段・国・面で範囲がちがうので、控えの鍵には全部を入れる）
  const pools = {};
  function poolOf(tier, land, stage, kind, form) {
    const at = [tier, land, stage, kind, form].join();
    if (!pools[at]) {
      const shown = examplesOf(kind, land);
      pools[at] = KINDS[kind].pool(ruleOf(tier, stage, land).forms[kind][form], form).map(g => g.filter(m => !shown.includes(keyOf(kind, m)))).filter(g => g.length);
    }
    return pools[at];
  }
  const fewest = (names, past, field) => {
    const seen = names.map(name => past.filter(q => q[field] === name).length), least = Math.min(...seen);
    return names.filter((_, i) => seen[i] === least);
  };
  function nextForm(rule, rng, past) {
    if (rule.order) return rule.order[past.length % rule.order.length];
    const kind = pick(rng, fewest(Object.keys(rule.forms), past, 'kind'));
    return [kind, pick(rng, fewest(Object.keys(rule.forms[kind]), past.filter(q => q.kind === kind), 'form'))];
  }
  // recent に無い物から選ぶ。全部出ていた時だけ、いちばん前に出た物をもう一度出す
  function drawFrom(groups, kind, rng, recent) {
    const at = m => recent.lastIndexOf(keyOf(kind, m)), left = recent.length ? groups.map(g => g.filter(m => at(m) < 0)).filter(g => g.length) : groups;
    return left.length ? pick(rng, pick(rng, left)) : groups.flat().reduce((a, b) => (at(b) < at(a) ? b : a));
  }
  function makeQuestion(land, range, kind, form, m, rng) {
    const { op, need, answer, text, explain, help, keys } = KINDS[kind], list = answer(m, form);
    return {
      land, d: D, kami: true, kind, form, op, need: need ? need(form) : null, ...m,
      prompt: text(m, form, range), help: help && form === 'help' ? help(m, list) : null, keys: keys ? keys(list, rng, range) : plainKeys(),
      answer: list, explain: explain(m, form, list, range), hints: false
    };
  }
  function kamiQuestion(stage, rng, ctx) {
    const { recent = [], past = [], tier = 'kami', land = 'pf', binds } = ctx || {}, rule = ruleOf(tier, stage, land);
    if (!rule) throw new Error(`「つくる」問題に無いステージです: ${tier} ${land} ${stage}`);
    const [kind, form] = nextForm(rule, rng, past);
    return { ...makeQuestion(land, rule.forms[kind][form], kind, form, drawFrom(poolOf(tier, land, stage, kind, form), kind, rng, recent), rng), ...binds };   // しばりの印は、ここでだけ付ける（神には無い）
  }
  function kamiStage(stage, tier = 'kami', land) {
    const rule = ruleOf(tier, stage, land);
    return rule ? { stage, name: rule.name, line: rule.line, questions: rule.questions, lives: rule.lives, kinds: Object.keys(rule.forms) } : null;
  }

  /* ---------- 手と判定 ---------- */
  function kamiCheck(q, built) {
    const usable = own(KINDS, q.kind) && Array.isArray(built) && built.length > 0 && built.every(p => q.keys.includes(p));
    return usable ? kindOf(q).look(q, built) : { ok: false, fits: false };
  }
  const kamiStart = () => ({ built: [], mistakes: 0, judged: null });
  const sameCards = (q, play) => play.judged !== null && same(kamiOrder(q, play.built), play.judged);
  const isSolved = (q, play) => sameCards(q, play) && kamiCheck(q, play.built).ok;
  const cardsMax = q => q.need || KAMI_MAX_CARDS;
  function kamiCan(q, play) {
    if (isSolved(q, play)) return { put: false, back: false, clear: false, send: false };
    const n = play.built.length;
    return { put: n < cardsMax(q), back: n > 0, clear: n > 0, send: n > 0 && (!q.need || n === q.need) && !sameCards(q, play) };
  }
  const TEXT_FULL = 'これいじょうは つめないよ', TEXT_WRONG = 'じょうけんに あっていないよ。もういちど かんがえよう', TEXT_BLIND = 'ちがうよ。もういちど かんがえよう';
  function kamiAct(q, play, action) {
    const no = (result, text) => ({ play, result, text: text || '' });
    if (isSolved(q, play)) return no('ignored');
    const { built } = play, can = kamiCan(q, play), cards = (result, list) => ({ play: { ...play, built: list }, result, text: '' });
    if (action.type === 'put') {
      if (!q.keys.includes(action.p)) return no('blocked');
      if (!can.put || OPS[q.op].value(built.concat(action.p)) > OPS[q.op].max) return no('blocked', q.need && !can.put ? `ふだは ${q.need}まいまでだよ` : TEXT_FULL);
      return cards('put', built.concat(action.p));
    }
    if (action.type === 'back') return can.back ? cards('back', built.slice(0, -1)) : no('blocked');
    if (action.type === 'clear') return can.clear ? cards('clear', []) : no('blocked');
    if (action.type !== 'send' || !can.send) return no('blocked');
    const { ok, fits } = kamiCheck(q, built), judged = kamiOrder(q, built);
    if (ok) return { play: { ...play, judged }, result: 'solved', text: '' };
    return { play: { ...play, mistakes: play.mistakes + 1, judged }, result: 'miss', text: q.blind ? TEXT_BLIND : fits ? kindOf(q).more(q) : TEXT_WRONG };   // 値を見せない段では、おしいかどうかも言わない（文のちがいが手がかりになる）
  }

  /* ---------- 見せる行 ---------- */
  const kamiValue = (q, built) => (built.length ? OPS[q.op].value(built) : null);
  const kamiSign = q => OPS[q.op].sign;
  const lineOf = (q, built, value) => (built.length ? `${built.join(` ${kamiSign(q)} `)} ＝ ${value === null ? '？' : value}` : '');
  const kamiLine = (q, built) => lineOf(q, built, kamiValue(q, built));
  const kamiShown = (q, play) => ((kindOf(q).blind || q.blind) && !sameCards(q, play) ? null : kamiValue(q, play.built));
  const kamiShownLine = (q, play) => lineOf(q, play.built, kamiShown(q, play));
  function kamiAnswer(q, built) {
    const list = q.answer || (built && kamiCheck(q, built).ok ? kamiOrder(q, built) : exampleOf(q.n, q.form));
    return list.length > 1 ? kamiLine(q, list) : String(list[0]);
  }
  const kamiSolution = q => q.explain.slice();

  /* ---------- ひでんの書（文の正本。数字は tests/kami.test.js が検算する） ---------- */
  // examples は、行に載せた例の材料（KINDS の key が読む形）。poolOf が出題から除くので、行の例を変えたら ここも変える（食い違うと試験が落ちる）
  const BOOKS = {
    lcm: { title: '合体の ひでん', examples: [{ nums: [12, 18] }], lines: ['それぞれを 素因数分解する。12 ＝ 2×2×3、18 ＝ 2×3×3', '素数ごとに、多い方の こ数だけ えらぶ。2 は 2こ、3 は 2こ', 'かけ合わせる。2×2×3×3 ＝ 36'] },
    gcd: { title: 'わかちあいの ひでん', examples: [{ nums: [72, 120] }], lines: ['素数ごとに、少ない方の こ数だけ えらぶ', '72 ＝ 2×2×2×3×3、120 ＝ 2×2×2×3×5', '2 が 3こ、3 が 1こ → 2×2×2×3 ＝ 24'] },
    square: {
      title: '平方の ひでん', examples: [{ n: 60, power: 2 }], lines: ['同じ数を 2回 かけた数（4、9、16、25…）を 平方数という', '平方数を 素因数分解すると、どの素数も ぐう数こ', '60 ＝ 2×2×3×5。3 と 5 が 1こずつ あまっている', '3×5 ＝ 15 を かけると 900 ＝ 30×30'],
      cube: ['3回 かけた数は、どの素数も 3の倍数こ']
    },
    divisors: {
      title: '約数の ひでん', examples: [{ k: 6, primes: null }, { k: 16, primes: [2, 3] }],
      lines: ['約数の こ数は、それぞれの素数が 何こ あるかに 1を たして、かけ合わせた数',
        '12 ＝ 2×2×3 → (2＋1)×(1＋1) ＝ 6こ（1、2、3、4、6、12）',
        'つくる時は、約数の こ数を かけ算に 分ける。つかう素数が 2つなら 2つの数、3つなら 3つの数に',
        '分けた数の 大きい方から、小さい素数に あてる。素数は、分けた数より 1こ 少なく つかう',
        '分け方を ぜんぶ ためして くらべる。2 と 3 で 約数が 16こ なら、8×2 は 2 が 7こ、3 が 1こ で 384。4×4 は 2 が 3こ、3 が 3こ で 216。小さいのは 216']
    },
    pair: { title: 'ふたつの素数の ひでん', examples: [], lines: ['2 より 大きい ぐう数は、2つの素数の たし算で 書けると いわれている（ゴールドバッハの よそう）', '280年いじょう、まだ だれも しょうめい できていない', 'かけた数を 大きく したい時は、まん中に 近い 2つ。小さく したい時は、はなれた 2つ'] },
    fermat: {
      title: '二乗の差の ひでん', examples: [{ n: 8633 }], lines: ['(a＋b)×(a−b) ＝ a×a − b×b', '8633 を 見たら、少し 大きい 平方数を さがす。93×93 ＝ 8649', '8649 − 8633 ＝ 16 ＝ 4×4', 'だから 8633 ＝ (93−4)×(93＋4) ＝ 89×97'],
      near: ['ひいた 答えが 平方数に ならない時は、つぎの 数の 平方数で もういちど ためす']
    }
  };
  // 国 → 種類 → 頁。その国の頁が無い種類は、森の頁を使う（同じ種類を国の言い方で見せる時だけ、その国の行に書く）
  const LAND_BOOKS = {
    pf: BOOKS,
    // かけ算の峠（mul）
    mul: {
      times: { title: '組みかえの ひでん', examples: [{ nums: [12, 18] }], lines: ['かける 数を、それぞれ 素因数分解する。12 ＝ 2×2×3、18 ＝ 2×3×3', 'かけ算は、じゅんばんを かえても 答えが 同じ', 'だから、出てきた 素数を ぜんぶ ならべれば いい', '12×18 ＝ 2×2×2×3×3×3 ＝ 216'] },
      fill: { title: 'つりあいの ひでん', examples: [{ left: [15], right: [12, 35] }], lines: ['＝ の 左と 右は、同じ 素数で できている', '15 × □ ＝ 12 × 35 なら、左は 3×5 と □、右は 2×2×3×5×7', '右に あって、左に たりない 素数が □に なる。2 が 2こ、7 が 1こ', '2×2×7 ＝ 28'] }
    },
    // 分配の塔（dl）
    dl: {
      gcd: { title: 'くくり出しの ひでん', examples: [{ nums: [24, 84] }], lines: ['ぜんぶの 項を わりきる いちばん大きい数を、かっこの 外に 出す', '24x ＋ 84 なら、24 ＝ 2×2×2×3、84 ＝ 2×2×3×7', '素数ごとに、少ない方の こ数だけ えらぶ。2×2×3 ＝ 12', '24x ＋ 84 ＝ 12(2x ＋ 7)'] },
      bundle: { title: 'まとめの ひでん', examples: [{ a: 12, parts: [13, 17] }], lines: ['どちらにも ある 数で まとめる。12×13 ＋ 12×17 ＝ 12×(13＋17)', 'かっこの 中を たすと 30', '12 ＝ 2×2×3、30 ＝ 2×3×5', 'ぜんぶ ならべる。2×2×2×3×3×5 ＝ 360'] }
    },
    // ことわざの里（kj）
  };
  const bookOf = (kind, land) => own(own(LAND_BOOKS, land) || {}, kind) || own(BOOKS, kind);
  function kamiBook(kind, cube, near, land = 'pf') {
    const book = bookOf(kind, land);
    return book ? { kind, title: book.title, lines: book.lines.concat((cube && book.cube) || [], (near && book.near) || []), examples: examplesOf(kind, land) } : null;
  }
  const formsOf = (tier, stage, land) => (ruleOf(tier, stage, land) || { forms: {} }).forms;
  // 二乗の差が、いちばん近い平方数では当たらない事もある間か
  function kamiNear(kind, stage, tier = 'kami', land = 'pf') {
    return Object.values(own(formsOf(tier, stage, land), kind) || {}).some(range => Boolean(range.near));
  }
  function kamiPages(stage, tier = 'kami', land = 'pf') {
    const forms = formsOf(tier, stage, land);
    return Object.keys(forms).map(kind => kamiBook(kind, Boolean(forms[kind].cube), kamiNear(kind, stage, tier, land), land));   // cube は、立方数も出る間か
  }

  const api = {
    KAMI_RULES, MAKE_RULES, LAND_RULES, KAMI_MAX_CARDS, KAMI_MAX_VALUE, KAMI_HOW, KAMI_KINDS: Object.keys(KINDS),
    kamiStage, kamiQuestion, kamiStart, kamiAct, kamiCan, kamiCheck, kamiOrder, kamiShown, kamiShownLine, kamiSign, kamiValue, kamiLine, kamiAnswer, kamiSolution, kamiKey, kamiBook, kamiNear, kamiPages
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_KAMI = api;
})(typeof window !== 'undefined' ? window : null);
