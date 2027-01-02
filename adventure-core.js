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
//     kj      { land, d, form:'m2t'|'t2m'|'blank'|'sim'|'opp', prompt, choices:[4つ。里の裏（鬼ハード）は6つ], answerIndex, t, explain:{t,y,m,e}, hint }
//             t は問いの見出し（カードに数える物）、explain は正解の見出しの説明（sim・opp だけ t と違う）
//   genOniQuestion(stage, rng, ctx, land) → q  鬼ハードの問題（stage は 1〜8。land は省くと 'pf'。決まりの表に無い国・面は投げる）。里の物は、形は kj と同じで d は 12・nohint:true（まちがえてもヒントを出さない）。森の物は、形は pf と同じで d は 12。キーは 47 までの15個のまま、どの数もキーと「素数だ！」で解ける
//             印が2つ付く: hints:false（下）と quiet:true（鬼の問題。pfAct が、割れる素数を教えず、連打を数えない）。hint はどの数でも同じ文
//   q.hints が false の物は、目の数などで答えが分からない描き方にする（ADV_ART.creature の hints:false へそのまま渡す）。ハードの森（そこからリベンジに入った物も）と鬼だけに付き、ほかには項目が無い
//   questionKey(q) → 文字列                   同じ問題かどうかの印
//   questionRef(q) → ref                      リベンジに残す形（pf {land,d,n}／kj {land,d,t,form}／mul・dl は問題そのもの）
//   questionFromRef(ref, rng, ctx) → q か null（作り直せない時）。ref に tier:'ura'（ハードでまちがえた森の問題の印。state の reviewDue が付ける）があれば hints:false を付ける
//
// ■ 判定
//   pfStart(q) → st ／ pfAct(q, st, {type:'tap',p}|{type:'declare'}) → { st, result, hint }
//     st は { rem, taken, mistakes }。result は 'divided' 'finished' 'miss'。
//     完成した後の手・キーに無い数は 'ignored'（st はそのまま・ミスに数えない）
//     鬼の問題（q.quiet）だけの決まり: まちがった「素数だ！」の hint は「まだ われるよ」だけ。
//       action に押した時刻 t（ms・進むだけの時計）を付けると、直前と同じキーを 300ms 以内に押して おてつきになる時は 'ignored'（連打よけ。正しい2度押しは通る）。残りを見せない問題（q.blind）では、割れる時も同じに 'ignored' で、st も変わらない（返事の違いで「まだ割れるか」が分かるため）。
//       この時の st は、押した時刻（st.last）だけが新しい。画面は 'ignored' でも st を入れ替える（入れ替えないと、押しっぱなしが 300ms ごとに おてつきになる）
//     残りを見せない問題（q.blind）は、残りが素数1つの時に その素数をたたくと、割れずに おてつき（hint は LAST_PRIME_HINT）。終わるのは「素数だ！」だけ。ほかの hint は「その 数では われないよ」「まだ われるよ」の2つだけ（残り・商・あまりを言わない）。チャンスが1回の問題（q.once）にも、上の連打よけが効く
//   pfSolution(q) → { rows:[{n,p,quotient,remainder,text}…], formula }   はしご算の行
//   dlWeight(q) → 数                          分配の問題（dl）の、答えを出す計算の重さ（けた数から決める。段が上がるほど大きい）
//   checkNumber(q, input) → { ok, empty }     空・数字以外は empty:true（まちがいに数えない）
//   MISS_LIMIT[land]                          この回数まちがえたら解き方を全部見せる（pf 3・ほか 2）。遊んでいる回では missLimit(run) を読む（鬼は、残りの いのち）
//
// ■ 素数に会える所
//   firstMeet(prime) → {land:'pf', stage} | {tower:true, floor} | null   その素数に はじめて会える所（乱数を使わない）。
//     ステージ（ボスは8）で出る物はステージ、出ない物は塔のいちばん下の階。どこにも出ない数は null
//
// ■ 経験値・レベル・ちから　solvedBy は 'first'（いっぱつ）'retry'（もう1回で）'shown'（解き方を見た）
//   xpForAnswer({ d, attempt: solvedBy の3つのどれか, combo, comboMul, review, replayHalf, kira }) → 整数（'shown' は 0） ／ clearBonus({ d, boss })
//   totalForLevel(L) ／ levelFromXp(xp) → { level, into, need }（上限99では need が 0）
//   titleFor(level) → { no:1〜11, name, level }（文字列ではない） ／ companionFormFor(level) → 1〜6 ／ COMPANION_LEVELS（姿ごとのレベル）
//   unlocksAt(level) → そのレベルちょうどで開く物の配列（'speed' 'trial' 'tower' 'solo'） ／ UNLOCK_LEVEL ／ TITLES
//   PERKS → [{ form, level, id, name, text }…]   相棒が進化で覚える「ちから」（姿2〜6の5つ）
//   perks(level) → { comboMul, bossShields, towerSkip, clearMul, xpMul }   そのレベルで効いている倍率と数
//   withPerk(xp, mul) → 整数                  経験値に倍率を掛けて切り捨てる（小数の端数でずれない）
//   nextMilestone(level) → { level, kind:'unlock'|'evolve'|'title', label, … } か null（もう無い）　つぎに開く・進化する・称号が変わる、いちばん近い物
//     unlock は what、evolve は form と perk（PERKS の1件）、title は no を持つ。同じレベルなら unlock → evolve → title の順で1つ
//   CHEST_BONUS                               たからばこの正解のおまけ（50）
//   RATING_START ／ updateRating(r, firstTry, d) → r
//
// ■ ステージの進行
//   RULES（問題数・クリアの線・塔の決まりの値。凍結） ／ LAND_NAMES（国の名前）
//     STAGES はステージの数、D_MAX は段の上限（どちらも、持ち主はここだけ）。BOSS_NEED_FIRST はボスで要るいっぱつの数、
//     REVIEW_QUESTIONS はリベンジ1回の問題数、REVIEW_XP_RUNS_PER_DAY は経験値が入るリベンジの1日の回数（数えるのは state）、
//     TOWER_D_MAX は塔でいちばん上の段。
//     BOSS_SHIELDS・TOWER_SKIP・TOWER_PASS・TOWER_GUARD_PASS は、いちばん下の数（レベルや階で増える）。画面に出す数は perks(level)・towerPass(floor)・runSummary を読む
//   towerD(floor) → 塔の段（階だけで決まる） ／ isGuardFloor(floor) → 番人の階か（段は towerD+1）
//   towerPass(floor) → その階の通過に要る、いっぱつの数（番人の階はその分こみ）
//   towerStartFloor(r) → ちからに合う階（r は4つの国のちからの平均）。state が、塔が開いた時と回が終わるたびに、ここまで引き上げる
//   MODE_TABLE → 国の地図の遊び方の表 {遊び方: {base, lands, lives, make, needsKami, lap, record, zukan}}（凍結。意味は表の上）。遊べる国・いのちで戦うか・記録に入れるか などの持ち主は、ここだけ（state と画面も読む）
//     lapKami・lapZkami は、記録の置き場だけがあって、まだ遊べない（lands が空。stageRule は null、startRun は投げる）
//   makeName(mode) → 神の部品（adventure-kami.js の kamiStage・kamiPages など）へ渡す遊び方の名前。裏は元の遊び方の名前、ほかは そのまま。画面もこれを通す
//   kamiRoom(mode, land, stage) → 神・絶対神の、その国の その面の間 { name 間の名前, line 一言, questions, lives } か null（神の段でない・遊べない国・無い面）。画面は、間の名前と一言をここからだけ読む（神の部品の kamiStage を じかに読むのは、種類を見分ける所だけ。書の頁は kamiPages）
//   遊び方ごとの決まり（問題の数・クリアの線・段・いのち・まもり・おまけ・★）は、中の表 PLANS に1つにまとめてある。鬼の数の種類と いのちは ONI_RULES
//     裏（MODE_TABLE に base がある遊び方）は PLANS に無い。元の遊び方の決まりに、表 LAP_RULES の裏の決まりを重ねて作る（lapPlan。元の遊び方の しばりは残して、裏の しばりを足す）。今 LAP_RULES にあるのは、元がハードの裏（lap2）・元がふつうの裏（lapPlain）・元が鬼の裏（lapOni）
//   mode 'ura' はハード（4つの国・stage 1〜8）、'oni' は鬼ハード（遊べる国は MODE_TABLE の lands・stage 1〜8）。ふつうの 'stage' とは別の遊び方で、記録も別（state の tiers）
//     ハード: 段は 5〜11・ボスは 10〜12。要る いっぱつは 森8・峠5・分配5・里9・ボス9 で、解き方を見たら届かない。ボスの まもりは 相棒のちからの数−2。
//       ヒントを先に出さない・続けてまちがえても やさしくしない・assist は効かない
//     鬼: いのち（おてつきできる回数の上限）が 0 になったら、その場で終わり（届かない）。最後の問題まで行けばクリア。おてつき0で★3、あれば★2。まもりは無い。
//       まちがえた数はリベンジに残さない（items.missed は空）。経験値は1問がその問題の d の式（森は いつも12）、おまけは その面のいちばん上の段の式の2倍（ボスは さらに2倍）
//     神（mode 'kami'・遊べる国は MODE_TABLE の lands）: 数をつくる問題。問題と手の口・数の範囲・問題数・いのちは adventure-kami.js（この部品が無いと、神だけ始められない）。
//       いのち・★・届かない時の決まりは鬼と同じ。おまけは鬼の1.5倍。リベンジにも図鑑（items.primes）にも残さず、キラは出ない。
//       run.q は kamiQuestion の q、run.play は kamiStart の様子。結果の1問は built（置いた札・小さい順）も持つ
//     絶対神（mode 'zkami'・遊べる国は MODE_TABLE の lands）: 神と同じ「つくる」問題の、上の段（表は adventure-kami.js の LAND_RULES の zkami）。できた値を「できた！」まで見せず（blind）、解いている間は書を読めない（nobook）。しばりは問題 q の印としても付く。いのち・★・おまけ・残さない物は神と同じ
//     裏（mode 'lap2'・裏モード。4つの国。'ura' はハードの事で、別の物）: ハードの決まりに、表 LAP_RULES.ura を重ねた物。森の段・問題数・要る いっぱつ（1〜6面）はハードと同じ（数の幅は、1・2・7面とボスだけ裏の表 LAP2_WIDTH）。ほかの国は、2つ上の面の段の問題（LAP2_DS_REST）で、1〜3面は問題がハードより2問多く、落としてよいのは1問（LAP2_MORE）。4面からは問題数がハードと同じで、全部いっぱつが要る。面ごとの しばり（表 LAP2_BINDS）を重ねる。しばりは今の問題 q の印としても付く。
//       blind 割った後の数を見せない（同じ素数を2回以上使う数だけを出す。genRepeat） ／ nolist 選んだ素数も見せない ／ nohint まちがえてもヒントを出さない ／ once チャンスは1回（1回まちがえたら、その問は解き方を見た事になる）
//       once の面（7・8面）は、しばりの表に書いた数まで落としてよく、こえたら その場で終わる（needFirst は 問題数 − その数）。ボスのまもりも その数で決まり、相棒のちからでは変わらない。リベンジにも図鑑・札にも残さない
//     裏（ふつう）（mode 'lapPlain'。4つの国）: ふつうの決まりに、表 LAP_RULES.stage を重ねた物。しばり・問題数は裏（ハード）と同じで、落としてよい数と 見てよい解き方が 1問ずつ多い。森の段は ふつうと同じ（数の幅は、どの面も裏の表 PLAIN_WIDTH）、ほかの国は ふつうの2つ上の面の段（PLAIN_DS_REST）。やさしくする事・ヒントは無い
//     裏（鬼ハード）（mode 'lapOni'・遊べる国は MODE_TABLE の lands）: 鬼の決まり（問題の数・いのち・★・おまけ・ヒントの文）はそのままで、国ごとの しばり（表 LAP_ONI_BINDS）を重ねた物。森は 1〜3面が blind、4面からは nolist も。たくさん掛けた数は、同じ素数を2回以上使う数だけ。峠・分配は nohint で、鬼より上の段（ONI_RULES の lap）の問題が出る。里は six（選ぶ数が6つ。ほかの しばりと同じく、問題 q の印にもなる）で、意味の文を選ぶ型（t2m）は出ない。リベンジにも図鑑・札にも残さない
//   stageRule({ mode:'stage'|'ura'|'oni'|'kami'|'zkami'|'lap2'|'lapPlain'|'lapOni', land, stage, level }) → { total, needFirst, maxShown, ds:[出す段…], boss, shields, lives } か null（無いステージ）　始める前に画面へ出す数。しばりのある面だけ binds（{blind:true, …}）も持つ
//   longestRun(only) → 1回で答える問題の、いちばん多い数（全部の遊び方の中で。今は 裏（ハード）の里と、里の鬼・その裏の12問。only(mode) で遊び方をしぼれる） ／ lapWidth(元の遊び方, stage, d) → 裏の森の数の幅 {cap 上限, count:[少, 多] 素数の個数, wide 裏だけの幅か}（使う素数は段 d の物。lap2Width(stage, d) は元がハードの分） ／ lap2Line(land, stage, ハードの決まり＋once) → 裏のクリアの線（試験も使う）
//   missLimit(run) → 今の問題で、この回数まちがえたら解き方を見せる ／ missesLeft(run) → あと何回まちがえられるか ／ solvedByOf(run) → 今の問題の solvedBy
//     どれも run.play.mistakes から毎回数える。今の問題が無い時は null
//   startRun({ mode:'stage'|'ura'|'oni'|'kami'|'zkami'|'lap2'|'lapPlain'|'trial'|'tower'|'review'|'chest', land, stage, floor, level, assist, replayHalf, questions:[ref…] }) → run
//     level は今のレベル（相棒のちからを決める。省くと 1）。assist は「やさしい回」（ステージだけ。全部の問題でヒントを先に出し、★は1まで）
//     replayHalf（経験値を半分にする）は、その遊び方（ふつう・ハード・鬼・神・裏）の★が もう3の時に true を渡す
//     questions はリベンジの問題（前から REVIEW_QUESTIONS 問だけを使う）
//   runNextQuestion(run, rng, ctx) → run      今の問題 run.q・途中の様子 run.play・run.kira・run.eased（ヒントを先に出す）を入れる。
//                                             答えていない問題があればそのまま（再読み込みの後に呼んでも同じ問題）
//     run.play は pf が pfStart の st、ほかは { mistakes }。画面が手のたびに { ...run, play } で入れ替えて保存する
//   runAnswer(run, { solvedBy }) → run        今の問題の結果を足す（今の問題が無ければそのまま＝二度押しでも増えない）。
//     足した1問は run.results の最後: { q, d, solvedBy, combo（今のコンボ）, xp, held:true, kira, eased, lowered（1段やさしくした） }
//     鬼と神の時だけ mistakes（その問題の おてつきの数）も持つ。残りの いのちは保存せず、いつもここから数える。いのちが 0 なら、何を渡しても 'shown' になる
//     xp は、クリアした時に入る分（コンボ・キラ・リベンジ・半分まで済み）。答えただけでは入らない
//   runSummary(run) → { done, cleared, escaped, stars, firstCount, shownCount, needFirst, maxShown, answered, total, climb, combo, comboMax, xp, shields, shieldsLeft, items, lives, livesLeft, toGo }
//     lives・livesLeft は いのちの上限と残り（鬼と神のほかは null。答える前の おてつきも引いてある） ／ needFirst は鬼と神では null
//     toGo はクリアまで あとどれだけか。ハードと裏 { first: 足りない いっぱつ, shown: 見すぎた解き方, questions: null }・鬼と神 { first: null, shown: null, questions: まだ解いていない問題 }・ほかは null
//     xp ＝ { first, retry, bonus, total }（いっぱつの分・2回目の分・クリアのおまけ・合計）。クリアしていない回と途中は全部 0。このまま runEnd・chest の xp に渡す
//       リベンジは REVIEW_QUESTIONS 問に足りない回も 0（遊べるが、4択のまぐれで通りやすいので経験値は入らない）
//     stars は 全部いっぱつ＝3・8割以上＝2・それ未満のクリア＝1（やさしい回は1まで）
//     needFirst はクリアに要るいっぱつの数、maxShown は解き方を見てよい数（決まりの無い時は null）。
//       ステージ＝かけ算・分配 3・2、森 5・3、里 7・3 ／ ボス＝BOSS_NEED_FIRST・まもりの数−1 ／ ちからだめし・リベンジ・たからばこ＝全部 ／ 塔＝towerPass
//     climb は塔でのぼる階（0・1〜perks の towerSkip。番人の階は飛びこせない）
//     途中でも呼べる。escaped はボスがにげた（まもりが全部割れた。割れるのは 'shown' の問題ごとに1枚）。shields（はじめの数）・shieldsLeft はボス以外 null
//     塔の5問は4つの国を順に出す（里は1つの階に1問まで）。kotowaza のデータが無い時は、里の番を飛ばしてほかの3つの国を順に出す
//     items は { primes:{素数:個数}, kiraPrimes, cards, missed:[ref…] }
//     前の版で始めた回（results に held が無い）の続きも読める。その分の経験値はもう入っているので、xp に数えない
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

  // 鬼ハードの出題。国 → 面ごとの決まり。難しさは この表だけで決まる（tests/hard-rates.mjs の表を見て決めた）。国を足す時は、自分の国の行（null は、まだ無い国）だけを書き換える。下の ONI_HANDS・LAP_ONI_BINDS、MODE_TABLE の lands、画面の ONI_LINE も同じ。間の注は動かさない（別の国を足す変更と、行がぶつからないように）
  //   どの国も: questions 問題の数 ／ lives いのち（この回数目の おてつきで終わり）
  //   森: mix 数の種類の割合
  //   峠・分配: ds 出す段 ／ lap 裏（鬼ハード）で出す段。13 は「いちばん上の段の、上」（MUL_DL_OVER）
  //   里: 問題は どの面も段12の物で、面の差は 問題の数と いのちだけ。里のハードは「おてつき合計1回まで」と同じなので、いのち3では上限の12問でもハードより易しい（いのち2も、11問から）
  //   森の裏（鬼ハード）も同じ表を使い、many だけを「同じ素数を2回以上・違う素数を2つ以上 使う数」に しぼる（oniPool）
  //   three 3×（13以上） ／ pair 素数2つの積 ／ many 素数を count こ掛けた数 ／ prime 47 より大きい素数の生き物（どれも cap まで）
  const ONI_RULES = {
    pf: [null,
      { questions: 7, lives: 3, mix: { three: 0.2, pair: 0.36, many: 0.34, prime: 0.1 }, pair: { from: 7, cap: 1000 }, many: { count: [3, 3], from: 7, cap: 20000 }, prime: { cap: 400 } },
      { questions: 7, lives: 3, mix: { three: 0.15, pair: 0.36, many: 0.39, prime: 0.1 }, pair: { from: 7, cap: 2500 }, many: { count: [3, 3], from: 7, cap: 50000 }, prime: { cap: 600 } },
      { questions: 7, lives: 3, mix: { three: 0.1, pair: 0.36, many: 0.44, prime: 0.1 }, pair: { from: 7, cap: 2500 }, many: { count: [3, 4], from: 7, cap: 100000 }, prime: { cap: 800 } },
      { questions: 6, lives: 2, mix: { three: 0.1, pair: 0.35, many: 0.45, prime: 0.1 }, pair: { from: 11, cap: 2500 }, many: { count: [3, 3], from: 7, cap: 100000 }, prime: { cap: 997 } },
      { questions: 6, lives: 2, mix: { three: 0.1, pair: 0.35, many: 0.45, prime: 0.1 }, pair: { from: 13, cap: 2500 }, many: { count: [3, 4], from: 7, cap: 200000 }, prime: { cap: 997 } },
      { questions: 6, lives: 2, mix: { three: 0.05, pair: 0.35, many: 0.5, prime: 0.1 }, pair: { from: 13, cap: 2500 }, many: { count: [3, 4], from: 11, cap: 500000 }, prime: { cap: 997 } },
      { questions: 5, lives: 1, mix: { three: 0.05, pair: 0.35, many: 0.5, prime: 0.1 }, pair: { from: 13, cap: 2500 }, many: { count: [3, 4], from: 7, cap: 1000000 }, prime: { cap: 997 } },
      { questions: 7, lives: 1, mix: { three: 0.05, pair: 0.35, many: 0.5, prime: 0.1 }, pair: { from: 13, cap: 2500 }, many: { count: [3, 5], from: 7, cap: 5000000 }, prime: { cap: 997 } }
    ],
    // かけ算の峠（mul）
    mul: [null,
      { questions: 7, lives: 3, ds: [9], lap: [10] },
      { questions: 7, lives: 3, ds: [9, 10], lap: [10, 11] },
      { questions: 7, lives: 3, ds: [10], lap: [11] },
      { questions: 6, lives: 2, ds: [10, 11], lap: [11, 12] },
      { questions: 6, lives: 2, ds: [11], lap: [12] },
      { questions: 6, lives: 2, ds: [11, 12], lap: [12, 13] },
      { questions: 5, lives: 1, ds: [12], lap: [13] },
      { questions: 7, lives: 1, ds: [12], lap: [13] }
    ],
    // 分配の塔（dl）
    dl: [null,
      { questions: 7, lives: 3, ds: [9, 10, 11], lap: [11, 12] },
      { questions: 7, lives: 3, ds: [10, 11, 12], lap: [11, 12, 13] },
      { questions: 7, lives: 3, ds: [11, 12], lap: [12, 13] },
      { questions: 6, lives: 2, ds: [10, 11, 12], lap: [11, 12, 13] },
      { questions: 6, lives: 2, ds: [11, 12], lap: [12, 13] },
      { questions: 6, lives: 2, ds: [11, 12, 13], lap: [13] },
      { questions: 5, lives: 1, ds: [11, 12], lap: [12, 13] },
      { questions: 7, lives: 1, ds: [12, 13], lap: [13] }
    ],
    // ことわざの里（kj）
    kj: [null,
      { questions: 11, lives: 2 }, { questions: 12, lives: 2 }, { questions: 7, lives: 1 }, { questions: 8, lives: 1 },
      { questions: 9, lives: 1 }, { questions: 10, lives: 1 }, { questions: 11, lives: 1 }, { questions: 12, lives: 1 }
    ]
  };
  const THREE_FROM = 13;
  // 素数 list から count こ（同じ物もよい）掛けて cap までに収まる組を全部。小さい順の並び
  function productsOf(list, count, cap) {
    if (count === 0) return [[]];
    return list.flatMap((p, i) => (p ** count > cap ? [] : productsOf(list.slice(i), count - 1, cap / p).map(rest => [p, ...rest])));
  }
  // 森の鬼の、ステージごとの、種類 → 因数の組の一覧（many は個数ごとに分けて並べる）。表だけで決まるので、1度作ったら使い回す
  // 控えの鍵は「遊び方:国:面」。ほかの遊び方や国の数が、先に作った方に混ざらないように
  const oniPools = {};
  function oniPool(mode, stage) {
    const key = `${mode}:pf:${stage}`;
    if (oniPools[key]) return oniPools[key];
    const { pair, many, prime } = ONI_RULES.pf[stage], keys = pfKeysFor(MAX_D), from = p => keys.filter(k => k >= p), counts = [];
    // 裏では、割った後の数を覚えないと解けない数だけにする（どの素数も1回だけの数は、割れる素数を1回ずつ押すだけで解ける）
    const { lap } = modeOf(mode), fits = f => { const kinds = new Set(f).size; return !lap || (kinds > 1 && kinds < f.length); };
    for (let n = many.count[0]; n <= many.count[1]; n++) counts.push(productsOf(from(many.from), n, many.cap).filter(fits));
    return (oniPools[key] = {
      three: [from(THREE_FROM).map(p => [3, p])], pair: [productsOf(from(pair.from), 2, pair.cap)], many: counts,
      prime: [creaturePrimes(keys[keys.length - 1]).filter(p => p <= prime.cap).map(p => [p])]
    });
  }
  // 裏の森の出題: その面の幅（lapWidth の上限と個数）の数のうち、同じ素数を2回以上使い、違う素数が2つ以上ある数だけ。
  //   どの素数も1回だけの数は、割れる素数を1回ずつ押すだけで、素数1つだけの数（8・27）は、同じ素数を押し続けるだけで、割った後の数を覚えなくても解ける
  // 数の形（小さい順の素数ごとの、使う回数。2×2×3×7 は 2・1・1）を先に引き、その形の数を同じ割合で引く。形がかたよると、決まった押し方でよく当たってしまう（tests/hard-rates.mjs の guessRate）
  //   数の種類が少ない形も LAP2_SHAPE_MAX 種までは重みをそろえる（それより多い形ばかりにならず、1つの数ばかりも出ない）
  const LAP2_SHAPE_MAX = 3;
  // 元がハードの裏の森だけの、数の幅。無い面は、段の幅（PF_RULES）のまま。使う素数とキーは、どの面も段の物。面が進んでも、上限も個数も下がらないようにする
  //   1・2面: 段の幅だと数が106・162種類しか無く、形が少ないので、決まった押し方で当たる
  //   7面・ボス: 段の幅だと、鬼と同じくらいのクリア率になる（tests/hard-rates.mjs の表で決めた）
  const LAP2_WIDTH = { 1: { cap: 1700, count: [2, 6] }, 2: { cap: 2000, count: [2, 6] }, 7: { cap: 100000, count: [5, 8] }, 8: { cap: 100000, count: [5, 8] } };
  // 元がふつうの裏の森だけの、数の幅。使う素数とキーは段の物。値は、作れる数が問題数の10倍以上になり、割れる素数の顔ぶれだけで使い方が分からない所（tests/hard-rates.mjs の表で決めた）
  //   1面: 使う素数が 2・3・5 だけなので、10倍まで広げると2面より手数が多くなる。ここだけ5倍以上で決めた（個数の上限は、裏（ハード）の1面と同じ）
  const PLAIN_WIDTH = {
    1: { cap: 1500, count: [2, 6] }, 2: { cap: 1000, count: [2, 7] }, 3: { cap: 1000, count: [3, 7] }, 4: { cap: 2000, count: [3, 7] },
    5: { cap: 3500, count: [3, 7] }, 6: { cap: 5000, count: [3, 7] }, 7: { cap: 10000, count: [4, 7] }, 8: { cap: 10000, count: [4, 7] }
  };
  // base は元の遊び方。裏だけの幅の表は、元の遊び方ごとに LAP_RULES の width が持つ
  const lapWidth = (base, stage, d) => { const { width } = LAP_RULES[base], { cap, count } = width[stage] || PF_RULES[d]; return { cap, count, wide: stage in width }; };
  const lap2Width = (stage, d) => lapWidth('ura', stage, d);
  const repeatPools = {};
  function repeatPool(base, stage, d) {
    const key = `${base}:${stage}:${d}`;
    if (repeatPools[key]) return repeatPools[key];
    const { use } = PF_RULES[d], { cap, count: [low, high] } = lapWidth(base, stage, d), shapes = new Map();
    for (let n = low; n <= high; n++) for (const factors of productsOf(primesUpTo(use), n, cap)) {
      const primes = [...new Set(factors)], shape = primes.map(p => factors.filter(f => f === p).length).join();
      if (primes.length === n || primes.length === 1) continue;
      shapes.set(shape, (shapes.get(shape) || []).concat([factors]));
    }
    return (repeatPools[key] = [...shapes.values()].map(list => [Math.min(list.length, LAP2_SHAPE_MAX), list]));
  }
  const genRepeat = (base, stage, d, rng) => makePf(d, pick(rng, pickWeighted(rng, repeatPool(base, stage, d))));
  // 森の鬼の1問。quiet は鬼の問題の印。割れる素数を教えず、同じキーの連打を おてつきに数えない（pfAct）
  function genOniPf(stage, rng, ctx, mode) {
    const kind = pickWeighted(rng, Object.entries(ONI_RULES.pf[stage].mix).map(([name, rate]) => [rate, name]));
    return Object.assign(makePf(MAX_D, pick(rng, pick(rng, oniPool(mode, stage)[kind]))), { hints: false, quiet: true });
  }

  // その段の問題の因数に、素数 p が出ることがあるか（genPf・drawFactors と同じ表から決める）
  function canMeet(p, d) {
    const rule = PF_RULES[clampD(d)];
    if (rule.prime > 0 && creaturePrimes(rule.key).includes(p)) return true;
    if (p > rule.use) return false;
    return p * 2 ** (rule.count[0] - 1) <= rule.cap || (rule.bigPair > 0 && p >= 7);
  }
  function firstMeet(prime) {
    if (!PRIMES.includes(prime)) return null;
    for (let stage = 1; stage <= STAGES; stage++) {
      if (stage < BOSS_STAGE ? canMeet(prime, stage) : BOSS_DS.some(d => canMeet(prime, d))) return { land: 'pf', stage };
    }
    // 森の問題は、どの階にも1問は出る
    for (let floor = 1; floor <= TOWER_TOP_FROM; floor++) if (canMeet(prime, towerQuestionD(floor))) return { tower: true, floor };
    return null;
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
  const REPEAT_MS = 300, LAST_PRIME_HINT = 'さいごの 素数は おさずに「素数だ！」で こたえよう';
  function pfAct(q, st, action) {
    const declared = action.type === 'declare';
    const p = declared ? st.rem : action.p;
    if (st.rem === 1 || (!declared && !q.keys.includes(p))) return { st, result: 'ignored', hint: '' };
    const right = declared ? isPrime(st.rem) : st.rem % p === 0;
    // 鬼と裏・チャンスが1回の問題だけ、押したキーと時刻を控える（連打よけ）。時計が戻った時（再読み込みの後など）は連打と見ない
    const last = (q.quiet || q.blind || q.once) && Number.isFinite(action.t) ? { key: declared ? 'declare' : p, t: action.t } : null, before = st.last, pressed = last ? { last } : {};
    const since = last && before && before.key === last.key ? last.t - before.t : -1, again = since >= 0 && since <= REPEAT_MS;
    // 裏は、残りを見せない。連打の返事で「まだ割れるか」が分からないよう、割れる時も同じに捨てる
    if (again && q.blind) return { st, result: 'ignored', hint: '' };
    if (!right) {
      if (again) return { st: { ...st, last }, result: 'ignored', hint: '' };
      const hint = !declared ? (q.blind ? 'その 数では われないよ' : divideHint(p, st.rem)) : q.quiet || q.blind ? 'まだ われるよ' : `まだ われるよ。${divideHint(smallestFactor(st.rem), st.rem)}`;
      return { st: { rem: st.rem, taken: st.taken, mistakes: st.mistakes + 1, ...pressed }, result: 'miss', hint };
    }
    // 裏は、最後の素数をたたいて終わりにしない。押し続けるだけで、残りを計算せずに当たるため
    if (q.blind && !declared && st.rem === p) return { st: { rem: st.rem, taken: st.taken, mistakes: st.mistakes + 1, ...pressed }, result: 'miss', hint: LAST_PRIME_HINT };
    const rem = st.rem / p;
    return { st: { rem, taken: st.taken.concat(p), mistakes: st.mistakes, ...pressed }, result: rem === 1 ? 'finished' : 'divided', hint: '' };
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
      { a: [2, 9], b: [2, 9], c: [11, 49] },                                  // a×(b+c)＝a×b+a×□（写す段。答えは2けた）
      { a: [2, 9], b: { only: [20, 30, 40, 50, 60, 70, 80, 90] }, c: [2, 9] }, // a×(b+c)
      { a: [2, 9], b: { only: [100] }, c: [2, 12] },                          // (100+c)×a
      { a: [2, 9], b: { only: [100] }, c: [2, 12] },                          // (100−c)×a
      { a: [12, 98], b: [2, 89], c: [2, 89], sum: [20, 40, 50, 60, 80, 90, 25, 75] },   // a×b+a×c（b+c が sum のどれか）
      { a: [12, 49], b: [22, 89], c: [2, 59], diff: [20, 30, 40, 50, 60, 70, 12, 15] }, // a×b−a×c（b−c が diff のどれか）
      { a: [12, 199], b: { only: [99, 101, 999] }, aFor999: [12, 98] },       // 99×a・101×a・999×a
      { a: [12, 49], b: [11, 69], c: [11, 69], e: [11, 69], sum: [80, 90, 100, 120, 150] },   // a×b+a×c+a×e（b+c+e が sum のどれか）
      { a: [12, 19], b: [7, 19] },                                            // a(x+b)＝ax+□
      { a: [12, 19], b: [4, 12], c: [2, 9], e: [2, 9] },                      // a(x+b)+c(x+e)＝(a+c)x+□
      { a: [13, 19], b: [2, 9], c: [12, 29] },                                // a(bx+c)＝abx+□
      { a: [12, 24], b: [12, 39] }                                            // ax+ab＝a(x+□)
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
  // rule は数の範囲の行（NUMBER_RULES.mul の1行と同じ形）
  function makeMul(d, rule, rng) {
    const [a, b] = drawMulPair(rng, rule);
    const [explain, hint] = mulWay(d, a, b);
    return { land: 'mul', d, prompt: `${a}×${b}＝□`, answer: a * b, explain, hint };
  }
  const genMul = (d, rng) => makeMul(d, NUMBER_RULES.mul[d], rng);
  // 峠・分配の鬼の、いちばん上の段の上（段13）の数の範囲。問題の d は いちばん上の段のまま（形・経験値・残す形が、今までと同じになる）
  const MUL_DL_OVER = {
    mul: { a: [301, 999], b: [301, 999] },   // 3けた×3けた の、大きい方
    dl: { a: [52, 99], b: [21, 49] }         // ax+ab＝a(x+□) の、ab が4けた
  };
  // 面の行（ONI_RULES）から段を1つ引く（裏は lap の段）。返すのは [問題の d, 数の範囲の行]
  function mulDlLevel(land, stage, rng, mode) {
    const row = ONI_RULES[land][stage], level = pick(rng, modeOf(mode).lap ? row.lap : row.ds);
    return level > MAX_D ? [MAX_D, MUL_DL_OVER[land]] : [level, NUMBER_RULES[land][level]];
  }
  const mulDlDs = land => stage => [...new Set(ONI_RULES[land][stage].ds.map(d => Math.min(d, MAX_D)))];   // 外へ見せる段（段13 は いちばん上の段に数える）
  const genOniMul = (stage, rng, ctx, mode) => makeMul(...mulDlLevel('mul', stage, rng, mode), rng);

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
      const a = draw(rng, r.a), cs = candidates(r.c), diff = pick(rng, r.diff);
      const b = pick(rng, candidates(r.b).filter(v => cs.includes(v - diff))), c = b - diff;
      return [`${a}×${b}−${a}×${c}＝□`, a * diff,
        [`たてが 同じ ${a} だから、よこの 長さだけ ひけば いいよ`, `${a}×${b}−${a}×${c}＝${a}×(${b}−${c})`, `＝${a}×${diff}`, `＝${a * diff}`],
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
      return [`${a}(${b}x＋${c})＝${a * b}x＋□`, a * c,
        [`たて ${a} の 長方形を、よこ ${b}x と よこ ${c} に わけるよ`, `${a}(${b}x＋${c})＝${a}×${b}x＋${a}×${c}`, `＝${a * b}x＋${a * c}`, boxIs(a * c)],
        `${a} は、${b}x と ${c} の 両方に かかるよ。${a}×${c} は いくつかな`];
    },
    (rng, r) => {
      const a = draw(rng, r.a), b = draw(rng, r.b);
      return [`${a}x＋${a * b}＝${a}(x＋□)`, b,
        [`たてが 同じ ${a} の 長方形が 2つ。右の 長方形の よこを さがすよ`, `${a}x＋${a * b}＝${a}×x＋${a}×${b}`, `＝${a}(x＋${b})`, boxIs(b)],
        `${a} に いくつを かけると ${a * b} に なるかな。${a * b}÷${a} を しよう`];
    }
  ];
  const numbersIn = prompt => prompt.match(/[0-9]+/g).map(Number);
  // 段2から上は、答えの数が式の中にそのまま書いてある問題を出さない（段1だけは、形を覚えるために写す）
  // rule は数の範囲の行（NUMBER_RULES.dl の同じ段の行と同じ形）
  function makeDl(d, rule, rng) {
    for (;;) {
      const [prompt, answer, explain, hint] = DL_MAKERS[d](rng, rule);
      if (d === 1 || !numbersIn(prompt).includes(answer)) return { land: 'dl', d, prompt, answer, explain, hint };
    }
  }
  const genDl = (d, rng) => makeDl(d, NUMBER_RULES.dl[d], rng);
  const genOniDl = (stage, rng, ctx, mode) => makeDl(...mulDlLevel('dl', stage, rng, mode), rng);
  // 答えを出す計算の重さ。かけ算・わり算は、けた数どうしの積（後ろの0は数えない）。たし算・ひき算は、1けたにつき 0.1（ひく時は1けた分たす）
  const plainDigits = n => String(n).replace(/0+$/, '').length;
  const times = (a, b) => plainDigits(a) * plainDigits(b);
  const plus = n => String(n).length / 10;
  const minus = n => plus(n) + 0.1;
  // 段ごとの、いちばん楽な道の計算（引数は式に出てくる順の数）
  const DL_WEIGHTS = [null,
    () => 0,
    (a, b, c) => times(a, b) + times(a, c) + plus(a * (b + c)),
    (b, c, a) => times(b, a) + times(c, a) + plus((b + c) * a),
    (b, c, a) => times(b, a) + times(c, a) + minus(b * a),
    (a, b, _a, c) => plus(b + c) + times(a, b + c),
    (a, b, _a, c) => minus(b) + times(a, b - c),
    (b, a) => (b === 101 ? times(100, a) + plus(b * a) : times(b + 1, a) + minus((b + 1) * a)),
    (a, b, _a, c, _a2, e) => plus(b + c) + plus(b + c + e) + times(a, b + c + e),
    (a, b) => times(a, b),
    (a, b, c, e) => times(a, b) + times(c, e) + plus(a * b + c * e),
    (a, _b, c) => times(a, c),
    (a, ab) => String(ab).length * String(a).length
  ];
  function dlWeight(q) {
    return Math.round(DL_WEIGHTS[q.d](...numbersIn(q.prompt)) * 10) / 10;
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
  function drawWrongItems(rng, data, asked, answer, rule, count) {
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
        if (chosen.length === count) return chosen;
        const repeated = chosen.some(y => y === x || (meaning && y.m === x.m));
        if (!repeated && fits(x) && allowed(x)) chosen.push(x);
      }
    }
    return chosen;
  }
  // wrongs は誤答の数
  function makeKj(d, asked, rule, rng, data, wrongs = 3) {
    const isRelated = rule.form === 'sim' || rule.form === 'opp';
    const answerHead = isRelated ? pick(rng, asked[rule.form]) : asked.t;
    const answer = data.find(x => x.t === answerHead);
    const items = shuffle(rng, [answer, ...drawWrongItems(rng, data, asked, answer, rule, wrongs)]);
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
  // 里の鬼の1問。段12の問題で、ヒントは出さない。裏の six の面は、選ぶ数が6つで、長い意味の文が並ぶ型（t2m）は出さない
  //   その回に もう問いになった見出しが答えになる問題は、作り直す（「A のはんたいは B」の後の「B のはんたいは A」は、さっきの問いが答えになる）。KJ_ONI_REDRAW 回で避けられなければ、そのまま出す
  const KJ_ONI_REDRAW = 20;
  function genOniKj(stage, rng, ctx, mode) {
    const data = kotowazaOf(ctx), recent = ctx.recent || [], six = Boolean(modeOf(mode).lap && LAP_ONI_BINDS.kj[stage].six);
    const rows = six ? KJ_RULES[MAX_D].filter(([, { form }]) => form !== 't2m') : KJ_RULES[MAX_D];
    let q;
    for (let i = 0; i < KJ_ONI_REDRAW && (!q || recent.includes(`kj:${q.explain.t}`)); i++) {
      const rule = pickWeighted(rng, rows);
      q = makeKj(MAX_D, pick(rng, data.filter(x => canAsk(x, rule.form))), rule, rng, data, six ? 5 : 3);
    }
    return Object.assign(q, { nohint: true });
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
  // 神ハードの問題（「つくる」型）の部品。使う時に探す（ほかの遊び方だけなら無くても動く）
  function kamiPart() {
    if (root && root.ADV_KAMI) return root.ADV_KAMI;
    if (typeof require === 'function') return require('./adventure-kami.js');
    throw new Error('adventure-kami.js が読み込まれていません');
  }
  // 問題の型ごとの口: key 同じ問題かの印 ／ start はじめの様子 ／ result 結果の1問に足す物 ／ kira キラが出るか。「つくる」型（神）かどうかで分けるのは、ここだけ
  const PLAIN_HAND = { key: plainKey, start: q => (q.land === 'pf' ? pfStart(q) : { mistakes: 0 }), result: () => ({}), kira: q => q.land === 'pf' };
  const MAKE_HAND = {
    key: q => kamiPart().kamiKey(q), start: q => kamiPart().kamiStart(q),
    result: (play, q) => ({ built: kamiPart().kamiOrder(q, play.built) }), kira: () => false
  };
  const handOf = q => (q.kami ? MAKE_HAND : PLAIN_HAND);
  const questionKey = q => handOf(q).key(q);
  function plainKey(q) {
    if (q.land === 'pf') return `pf:${q.n}`;
    if (q.land === 'kj') return `kj:${q.t}`;
    return `${q.land}:${q.prompt}`;
  }
  // recent に無い問題を出す。作れる種類が足りない時だけ、いちばん前に出た物をもう一度出す
  function genQuestion(land, d, rng, ctx) {
    if (!LANDS.includes(land)) throw new Error(`知らない国です: ${land}`);
    return drawFresh(() => MAKERS[land](clampD(d), rng, ctx), ctx);
  }
  const genRepeatQuestion = (base, stage, d, rng, ctx) => drawFresh(() => genRepeat(base, stage, clampD(d), rng), ctx);
  // 鬼の問題の作り方。国 → make(stage, rng, ctx, mode) その国の1問 ／ ds(stage) 段（クリアのおまけも、この段で決まる） ／ hint いつも同じヒントの文（省くと、問題が持つ文のまま）
  const ONI_HANDS = {
    pf: { make: genOniPf, ds: () => [MAX_D], hint: '小さい 素数から じゅんに たしかめよう' },   // hint は、どの数でも同じ文（数の種類が分からないように）
    // かけ算の峠（mul）
    mul: { make: genOniMul, ds: mulDlDs('mul') },
    // 分配の塔（dl）
    dl: { make: genOniDl, ds: mulDlDs('dl') },
    // ことわざの里（kj）
    kj: { make: genOniKj, ds: () => [MAX_D] }
  };
  // その国の鬼の、面の決まりと作り方。ONI_RULES と ONI_HANDS の両方に行がある時だけ（片方でも無ければ null。その国は始められない）
  const oniRow = (land, stage) => (ONI_HANDS[land] && ONI_RULES[land] && ONI_RULES[land][stage] ? { ...ONI_RULES[land][stage], ...ONI_HANDS[land] } : null);
  // mode は、鬼の問題を出す遊び方（鬼か、その裏）
  function genOniQuestion(stage, rng, ctx, land = 'pf', mode = 'oni') {
    const row = oniRow(land, stage);
    if (!row) throw new Error(`鬼ハードに無いステージです: ${land} ${stage}`);
    const { make, hint } = row;
    return drawFresh(() => Object.assign(make(stage, rng, ctx, mode), hint ? { hint } : null), ctx);
  }
  function drawFresh(make, ctx) {
    const recent = (ctx && ctx.recent) || [];
    let oldest = null, oldestAt = Infinity;
    for (let i = 0; i < MAX_REDRAW; i++) {
      const q = make();
      const at = recent.lastIndexOf(questionKey(q));
      if (at < 0) return q;
      if (at < oldestAt) { oldest = q; oldestAt = at; }
    }
    return oldest;
  }
  function questionRef(q) {
    if (q.kami) return q;   // リベンジには残らない。作り直さずそのまま渡す
    if (q.land === 'pf') return { land: 'pf', d: q.d, n: q.n };
    if (q.land === 'kj') return { land: 'kj', d: q.d, t: q.t, form: q.form };
    return q;
  }
  // 保存から来る物なので、形の合わない物は null にする（段の無い問題を通すと経験値が数でなくなる）
  function questionFromRef(ref, rng, ctx) {
    if (ref.land === 'pf') {
      const q = pfFromRef(ref);
      return q && ref.tier === 'ura' ? Object.assign(q, { hints: false }) : q;
    }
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
    const base = { first: 8 + 4 * o.d + comboBonus(o.combo || 0) * (o.comboMul || 1), retry: 4 + 2 * o.d, shown: 0 }[o.attempt];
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
  const COMPANION_LEVELS = Object.freeze([1, 4, 10, 18, 28, 40]);   // 姿1〜6になるレベル（持ち主はここだけ）
  const UNLOCK_LEVEL = { speed: 2, trial: 3, tower: 5, solo: 7 };
  const UNLOCK_NAMES = { speed: '素数スピード', trial: 'ちからだめし', tower: 'むげんの塔', solo: 'ひとりで タイムアタック' };
  const titleFor = level => TITLES.filter(t => t.level <= Math.max(1, level)).pop();
  const companionFormFor = level => Math.max(1, COMPANION_LEVELS.filter(v => v <= level).length);
  const unlocksAt = level => Object.keys(UNLOCK_LEVEL).filter(k => UNLOCK_LEVEL[k] === level);

  const PLAIN = Object.freeze({ comboMul: 1, bossShields: 3, towerSkip: 2, clearMul: 1, xpMul: 1 });
  // 進化するたびに1つ覚える。gives は PLAIN のどれをいくつにするか
  const PERK_ROWS = [
    { form: 2, id: 'combo', name: 'ほのおの コンボ', text: 'コンボの おまけ けいけんちが 2倍', gives: { comboMul: 2 } },
    { form: 3, id: 'shield', name: 'まもりの たて', text: 'ボスの まもりが 4つに なる', gives: { bossShields: 4 } },
    { form: 4, id: 'jump', name: '大ジャンプ', text: '塔で 5問とも いっぱつなら 3階 のぼる', gives: { towerSkip: 3 } },
    { form: 5, id: 'flower', name: 'たからの はな', text: 'クリアの おまけが 1.5倍', gives: { clearMul: 1.5 } },
    { form: 6, id: 'bond', name: 'でんせつの きずな', text: 'もらえる けいけんちが ぜんぶ 1.1倍', gives: { xpMul: 1.1 } }
  ];
  const PERKS = Object.freeze(PERK_ROWS.map(({ form, id, name, text }) => Object.freeze({ form, level: COMPANION_LEVELS[form - 1], id, name, text })));
  const perks = level => Object.assign({}, PLAIN, ...PERK_ROWS.filter((_, i) => PERKS[i].level <= level).map(p => p.gives));
  // 1.1倍を小数のまま掛けると 1 ずれる数があるので、10倍の整数で掛ける
  const withPerk = (xp, mul) => Math.floor(xp * Math.round(mul * 10) / 10);

  function nextMilestone(level) {
    const ahead = [
      ...Object.keys(UNLOCK_LEVEL).map(what => ({ level: UNLOCK_LEVEL[what], kind: 'unlock', label: UNLOCK_NAMES[what], what })),
      ...PERKS.map(perk => ({ level: perk.level, kind: 'evolve', label: `相棒の しんか（${perk.name}）`, form: perk.form, perk })),
      ...TITLES.map(t => ({ level: t.level, kind: 'title', label: `しょうごう「${t.name}」`, no: t.no }))
    ].filter(m => m.level > level);
    return ahead.reduce((a, b) => (a && a.level <= b.level ? a : b), null);
  }

  const RATING_START = 1;
  // ちからに合わない問題（1以上やさしい問題の正解・1以上むずかしい問題のまちがい）では動かさない
  function updateRating(r, firstTry, d) {
    if (firstTry ? d <= r - 1 : d >= r + 1) return r;
    const next = clamp(r + (firstTry ? 0.10 : -0.55), 1, MAX_D);
    return Math.round(next * 100) / 100; // 0.1 を足し続けた時の端数をためない
  }

  /* ---------- ステージの進行 ---------- */
  const LAND_NAMES = Object.freeze({ pf: '素因数の森', mul: 'かけ算の峠', dl: '分配の塔', kj: 'ことわざの里' });
  const STAGES = 8;
  const STAGE_QUESTIONS = Object.freeze({ pf: 10, mul: 6, dl: 6, kj: 10 });
  const STAGE_NEED_FIRST = Object.freeze({ pf: 5, mul: 3, dl: 3, kj: 7 });   // 里は4択でまぐれが多いので高い。森の小さい数もまぐれで解けるので、問題を増やして同じ割合にする
  const STAGE_MAX_SHOWN = Object.freeze({ pf: 3, mul: 2, dl: 2, kj: 3 });
  const BOSS_STAGE = STAGES;
  const BOSS_QUESTIONS = 10;
  const BOSS_NEED_FIRST = Object.freeze({ pf: 6, mul: 6, dl: 6, kj: 7 });
  const BOSS_DS = [6, 7, 8];
  const TRIAL_QUESTIONS = 3;
  const REVIEW_QUESTIONS = 3;
  const REVIEW_XP_RUNS_PER_DAY = 3;
  const TOWER_QUESTIONS = 5;
  const TOWER_PASS = 3;
  const TOWER_GUARD_PASS = 4;
  const TOWER_GUARD_EVERY = 5;
  const TOWER_D_MAX = MAX_D;
  // 通過に要る いっぱつの数 [この階から, 数]。大きい階から見る
  const TOWER_PASS_FROM = [[65, 5], [45, 4], [1, TOWER_PASS]];
  const TOWER_GUARD_PASS_FROM = [[45, 5], [1, TOWER_GUARD_PASS]];
  const RULES = Object.freeze({
    STAGES, D_MAX: MAX_D, STAGE_QUESTIONS, BOSS_STAGE, BOSS_QUESTIONS, BOSS_NEED_FIRST, BOSS_SHIELDS: PLAIN.bossShields,
    TRIAL_QUESTIONS, REVIEW_QUESTIONS, REVIEW_XP_RUNS_PER_DAY,
    TOWER_QUESTIONS, TOWER_PASS, TOWER_GUARD_PASS, TOWER_GUARD_EVERY, TOWER_D_MAX, TOWER_SKIP: PLAIN.towerSkip
  });
  const KIRA_RATE = 1 / 20;
  // 国の地図の8つのステージを遊ぶ遊び方の表（塔・ちからだめし・リベンジ・たからばこは入れない）。遊び方で変わる性質は、名前で分けずに、ここから引く
  //   base 裏の時の、元の遊び方（裏でなければ null。lap は base がある物だけ true） ／ lands いま遊べる国。空の遊び方は、記録の置き場だけがあって、まだ遊べない（閉じておく仕組みは、これ1つだけ）
  //   lives いのちで戦うか ／ make 「つくる」問題か ／ needsKami adventure-kami.js が要るか（この2つは遊び方ごとの印で、国では変わらない） ／ record 段の成績・ちから・リベンジに入れるか ／ zukan 図鑑（素数・ことわざの札・印）に入れるか
  const modeRow = (base, lands, on) => Object.freeze({ base, lands: Object.freeze([...lands]), lives: false, make: false, needsKami: false, lap: base !== null, record: false, zukan: false, ...on });
  const openLands = rows => Object.keys(rows).filter(land => rows[land]);   // 国 → 遊べるか、の行から、遊べる国だけ
  const MAKING = { lives: true, make: true, needsKami: true };
  const MODE_TABLE = Object.freeze({
    stage: modeRow(null, LANDS, { record: true, zukan: true }),
    ura: modeRow(null, LANDS, { record: true, zukan: true }),
    oni: modeRow(null, openLands({
      pf: true,
      // かけ算の峠（mul）の鬼
      mul: true,
      // 分配の塔（dl）の鬼
      dl: true,
      // ことわざの里（kj）の鬼
      kj: true
    }), { lives: true, zukan: true }),
    kami: modeRow(null, openLands({
      pf: true,
      // かけ算の峠（mul）の神
      mul: true,
      // 分配の塔（dl）の神
      dl: true,
      // ことわざの里（kj）の神
      kj: false
    }), MAKING),
    zkami: modeRow(null, openLands({
      pf: true,
      // かけ算の峠（mul）の絶対神
      mul: true,
      // 分配の塔（dl）の絶対神
      dl: true,
      // ことわざの里（kj）の絶対神
      kj: false
    }), MAKING),
    lap2: modeRow('ura', LANDS),
    lapPlain: modeRow('stage', LANDS),
    lapOni: modeRow('oni', openLands({
      pf: true,
      // かけ算の峠（mul）の裏の鬼
      mul: true,
      // 分配の塔（dl）の裏の鬼
      dl: true,
      // ことわざの里（kj）の裏の鬼
      kj: true
    }), { lives: true }),
    lapKami: modeRow('kami', [], MAKING),
    lapZkami: modeRow('zkami', [], MAKING)
  });
  const STAGE_MODES = Object.keys(MODE_TABLE);
  const modeOf = mode => (Object.prototype.hasOwnProperty.call(MODE_TABLE, mode) ? MODE_TABLE[mode] : null);   // 表に無い遊び方は null
  // 「つくる」問題の表（MAKE_TIERS と adventure-kami.js）を引く時の名前。裏は、元の遊び方の名前。表に無い遊び方は そのまま。遊び方の名前を、じかに渡さない
  const makeName = mode => (modeOf(mode) || {}).base || mode;

  // ハード（mode は 'ura'）。問題の数は、ふつうと同じ
  const URA_DS = [null, [5], [6], [7], [8], [9], [10], [11], [10, 11, 12]];
  const URA_NEED_FIRST = Object.freeze({ pf: 8, mul: 5, dl: 5, kj: 9 });
  const URA_BOSS_NEED_FIRST = 9;
  const URA_SHIELDS_LESS = 2;    // まもりは、ふつうのボスよりこれだけ少ない
  const ONI_BONUS_MUL = 2;       // 鬼のクリアのおまけは、いちばん上の段の おまけの何倍か
  // 「つくる」問題の遊び方（問題・いのちは adventure-kami.js の表）。bonusMul クリアのおまけは鬼の おまけの何倍か（絶対神は、これより上げると8面で1回の上限 2000 をこえる） ／ binds 問題に付ける しばりの印
  const MAKE_TIERS = {
    kami: { bonusMul: 1.5, binds: {} },
    zkami: { bonusMul: 1.5, binds: { blind: true, nobook: true } }
  };
  const isMake = mode => Boolean(modeOf(mode)) && modeOf(mode).make;
  const needsKami = mode => Boolean(modeOf(mode)) && modeOf(mode).needsKami;

  // 元がハードの裏（mode は 'lap2'）の決まり。使うのは、下の LAP_RULES.ura だけ
  // 面ごとの しばり。割った後の数を画面が見せるのは森だけなので、ほかの国はヒントを無くす
  //   once はチャンス1回。数は、落としてよい問題の数（こえたら、そこで終わる）。森のほかは 1 でもハードより易しくなるので 0（tests/hard-rates.mjs の表で決めた）
  const LAP2_BINDS = [null, ...Array(3).fill({ blind: true }), ...Array(3).fill({ blind: true, nolist: true }), { blind: true, nolist: true, once: 2 }, { blind: true, nolist: true, once: 1 }];
  const LAP2_BINDS_REST = [null, ...Array(6).fill({ nohint: true }), ...Array(2).fill({ nohint: true, once: 0 })];
  // 森のほかの、出す段。ハードの2つ上の面の段で、いちばん上の段に着いたら そのまま（面が進んでも易しくならず、ハードの同じ面の段はまざらない）
  const LAP2_DS_REST = [null, [7], [8], [9], [10], [11], [11, 12], [12], [12]];
  // 森のほかの、クリアの線。段を上げるだけでは、ハードと同じ いっぱつ率の子の クリア率が変わらない（tests/hard-rates.mjs の表で決めた）
  //   はじめの LAP2_EARLY 面は、問題を LAP2_MORE 問ふやす（落としてよいのは、ハードと同じ1問のまま）。その後の面は、問題数はハードと同じで、全部いっぱつが要る
  const LAP2_EARLY = 3, LAP2_MORE = 2;
  // 裏のクリアの線。hard はハードの決まり、once は上の表の数（無ければ undefined）
  function lap2Line(land, stage, { total, needFirst, maxShown, shields, once }) {
    const early = land !== 'pf' && stage <= LAP2_EARLY, all = early ? total + LAP2_MORE : total;
    if (once !== undefined) return { total: all, needFirst: all - once, maxShown: once, shields: stage === BOSS_STAGE ? once + 1 : null };
    return { total: all, needFirst: land === 'pf' ? needFirst : early ? needFirst + LAP2_MORE : all, maxShown, shields };
  }

  // 元がふつうの裏（mode は 'lapPlain'）の決まり。使うのは、下の LAP_RULES.stage だけ。裏（ハード）との差は、落としてよい数と 見てよい解き方が 1問ずつ多い事と、問題の段・数の幅だけ
  const oneMore = binds => binds.map(b => (b && b.once !== undefined ? { ...b, once: b.once + 1 } : b));
  const PLAIN_BINDS = oneMore(LAP2_BINDS), PLAIN_BINDS_REST = oneMore(LAP2_BINDS_REST);
  // 森のほかの、出す段。LAP2_DS_REST と同じ決め方で、ふつうの2つ上の面の段（いちばん上は、ふつうのボスの段）
  const PLAIN_DS_REST = [null, [3], [4], [5], [6], [7], [7, 8], [8], [8]];
  function plainLine(land, stage, from) {
    const line = lap2Line(land, stage, { ...from, needFirst: URA_NEED_FIRST[land], maxShown: 0 });
    return from.once === undefined ? { ...line, needFirst: line.needFirst - 1, maxShown: 1 } : line;
  }

  // 元が鬼の裏（mode は 'lapOni'）の、面ごとの しばり。国 → 表。使うのは、下の LAP_RULES.oni だけ（null は、まだ無い国）
  //   いのちで戦うので、チャンス1回（once）は付けない
  const LAP_ONI_BINDS = {
    pf: [null, ...Array(3).fill({ blind: true }), ...Array(5).fill({ blind: true, nolist: true })],
    // かけ算の峠（mul）
    mul: [null, ...Array(8).fill({ nohint: true })],
    // 分配の塔（dl）
    dl: [null, ...Array(8).fill({ nohint: true })],
    // ことわざの里（kj）
    kj: [null, ...Array(8).fill({ six: true })]
  };

  const lifeStars = (firstCount, total) => (firstCount === total ? 3 : 2);   // いのちの遊び方と、裏の★
  // 裏の決まりの表。鍵は元の遊び方（MODE_TABLE の base）。元の決まりに重ねる物だけを書く（重ね方は lapPlan）。行の無い遊び方の裏は、始められない
  //   binds(国) 面ごとの しばり（値が true でない once は、落としてよい問題の数） ／ ds(国) 面ごとの出す段（null は、元の遊び方と同じ段）
  //   line クリアの線（問題の数・要る いっぱつ・見てよい解き方・まもり。省くと、線も おまけも元の遊び方のまま） ／ width 森の、裏だけの数の幅（無い面は段の幅） ／ stars ★の数え方
  const LAP_RULES = {
    ura: {
      binds: land => (land === 'pf' ? LAP2_BINDS : LAP2_BINDS_REST), ds: land => (land === 'pf' ? null : LAP2_DS_REST),
      line: lap2Line, width: LAP2_WIDTH, stars: lifeStars
    },
    stage: {
      binds: land => (land === 'pf' ? PLAIN_BINDS : PLAIN_BINDS_REST), ds: land => (land === 'pf' ? null : PLAIN_DS_REST),
      line: plainLine, width: PLAIN_WIDTH, stars: lifeStars
    },
    oni: { binds: land => LAP_ONI_BINDS[land], ds: () => null, stars: lifeStars }   // 問題の数・いのち・おまけは、表の鬼と同じ
  };

  // 塔の段は階だけで決まる（ちからでは決めない。下がると、のぼるほど難しいと言えなくなる）
  const TOWER_TOP_FROM = 4 * (TOWER_D_MAX - 1) + 1;   // ここから上は、ずっといちばん上の段
  const towerD = floor => Math.min(TOWER_D_MAX, 1 + Math.floor((floor - 1) / 4));
  const isGuardFloor = floor => floor % TOWER_GUARD_EVERY === 0;
  const towerQuestionD = floor => Math.min(TOWER_D_MAX, towerD(floor) + (isGuardFloor(floor) ? 1 : 0));
  const towerPass = floor => (isGuardFloor(floor) ? TOWER_GUARD_PASS_FROM : TOWER_PASS_FROM).find(([from]) => floor >= from)[1];
  // ちからに合う階。r は4つの国のちからの平均
  const towerStartFloor = r => clamp(4 * (Math.round(r) - 2) + 1, 1, 29);

  function startRun(params) {
    const run = {
      mode: params.mode, land: params.land || null, stage: params.stage || null, floor: params.floor || null,
      assist: params.mode === 'stage' && !!params.assist,
      replayHalf: STAGE_MODES.includes(params.mode) && !!params.replayHalf,
      perks: perks(params.level || 1), // 始めた時のちからで最後まで行く（途中で上がっても、まもりの数などを変えない）
      questions: params.mode === 'review' ? params.questions.slice(0, REVIEW_QUESTIONS) : null,
      q: null, play: null, kira: false, eased: false, lowered: false, results: []
    };
    if (!runTotal(run)) throw new Error(`始められない遊び方です: ${params.mode} ${params.land}`);
    return run;
  }
  const perksOf = run => run.perks || PLAIN; // 前の版で始めた回には無い

  // 遊び方ごとの決まり。遊び方で変わる所は、全部ここから読む（mode の名前で分けるのは、この表と、国と段を順に回す塔・鬼の出題だけ。裏は、下の lapPlan）
  //   total 問題の数（0 は始められない） ／ needFirst・maxShown クリアの線（null は決まり無し） ／ ds 出す段（2つ以上なら、その中から引く）
  //   boss ボスか ／ shields まもり ／ lives いのち（どちらも null は無し） ／ bonus クリアのおまけの元（相棒のちからを掛ける前）
  //   stars ★の数え方（null は★なし） ／ toGo 届かなかった時に、足りない いっぱつと 見すぎた解き方の数を渡すか ／ easier 2問続けてまちがえたら1段やさしくするか ／ plainArt 絵で答えが分からない描き方にするか ／ review まちがいをリベンジへ残すか ／ zukan 解いた物を図鑑（素数・ことわざの札）に数えるか（この2つは、地図の遊び方では MODE_TABLE の record・zukan。PLANS には書かない）
  //   binds しばり {blind, nolist, nohint, once, nobook, six}（意味はファイルの頭）。問題 q の印にもなる
  const PLAN = { total: 0, needFirst: null, maxShown: null, ds: null, boss: false, shields: null, lives: null, bonus: 0, stars: null, toGo: false, easier: false, plainArt: false, review: true, zukan: true, binds: {} };
  const isStageNo = stage => Number.isInteger(stage) && stage >= 1 && stage <= STAGES;
  // 神・絶対神の、その国の その面の間。遊べない国は、神の部品を呼ぶ前に null
  function kamiRoom(mode, land, stage) {
    if (!isMake(mode) || !modeOf(mode).lands.includes(land) || !isStageNo(stage)) return null;
    const room = kamiPart().kamiStage(stage, makeName(mode), land);
    return room ? { name: room.name, line: room.line, questions: room.questions, lives: room.lives } : null;
  }
  // 「つくる」問題の遊び方の決まり。段のちがいは MAKE_TIERS と、間の表（kamiRoom）だけ。間の無い面は {}（始められない）
  function makePlan({ mode, land, stage }) {
    const { questions, lives } = kamiRoom(mode, land, stage) || {}, boss = stage === BOSS_STAGE, { bonusMul, binds } = MAKE_TIERS[makeName(mode)];
    return !questions ? {} : {
      total: questions, maxShown: 0, ds: [MAX_D], boss, lives, bonus: clearBonus({ d: MAX_D, boss }) * ONI_BONUS_MUL * bonusMul,
      stars: lifeStars, plainArt: true, binds
    };
  }
  const PLANS = {
    stage(run, perk) {
      const { land, stage } = run, boss = stage === BOSS_STAGE, bonus = clearBonus({ d: stage, boss });
      return boss
        ? { total: BOSS_QUESTIONS, needFirst: BOSS_NEED_FIRST[land], maxShown: perk.bossShields - 1, ds: BOSS_DS, boss, shields: perk.bossShields, bonus, stars: starsOf, easier: true }
        : { total: STAGE_QUESTIONS[land], needFirst: STAGE_NEED_FIRST[land], maxShown: STAGE_MAX_SHOWN[land], ds: [stage], bonus, stars: starsOf, easier: true };
    },
    ura({ land, stage }, perk) {
      if (!isStageNo(stage) || !LANDS.includes(land)) return {};
      const boss = stage === BOSS_STAGE, ds = URA_DS[stage], shields = boss ? perk.bossShields - URA_SHIELDS_LESS : null;
      return {
        total: boss ? BOSS_QUESTIONS : STAGE_QUESTIONS[land], needFirst: boss ? URA_BOSS_NEED_FIRST : URA_NEED_FIRST[land], maxShown: boss ? shields - 1 : 0,
        ds, boss, shields, bonus: clearBonus({ d: Math.max(...ds), boss }), stars: starsOf, toGo: true, plainArt: true
      };
    },
    oni({ land, stage }) {
      const row = isStageNo(stage) ? oniRow(land, stage) : null, boss = stage === BOSS_STAGE;
      if (!row) return {};
      const { questions, lives } = row, ds = row.ds(stage);
      return {
        total: questions, maxShown: 0, ds, boss, lives, bonus: clearBonus({ d: Math.max(...ds), boss }) * ONI_BONUS_MUL,
        stars: lifeStars, plainArt: true
      };
    },
    ...Object.fromEntries(STAGE_MODES.filter(mode => isMake(mode) && !MODE_TABLE[mode].lap).map(mode => [mode, makePlan])),   // 「つくる」遊び方の全部（裏は lapPlan）
    trial: ({ stage }) => ({ total: TRIAL_QUESTIONS, needFirst: TRIAL_QUESTIONS, ds: [stage] }),
    tower: ({ floor }) => ({ total: TOWER_QUESTIONS, needFirst: towerPass(floor) }),
    chest: ({ stage }) => ({ total: 1, needFirst: 1, ds: [stage + 2] }),
    review: ({ questions }) => ({ total: questions.length, needFirst: questions.length })
  };
  // 裏の決まり。元の遊び方の決まりは planOf から取り（遊べる国・相棒のちからも、元の遊び方と同じに効く）、そこへ重ねる
  //   元のまま boss・lives ／ どの裏でも同じ easier（やさしくしない）・toGo（あと何問を渡す）・plainArt（絵で答えを見せない） ／ 表から total・needFirst・maxShown・shields（line）、ds、stars ／ binds は、元の しばりに表の しばりを足す ／ bonus は、線のある裏だけ、重ねた段で計算し直す（鬼の倍率を落とさないように）
  //   面の番号の外は、元の遊び方が決まりを返しても（'stage' は返す）、ここで止める
  //   review・zukan は、外側の planOf が裏の行（MODE_TABLE）の値にする
  function lapPlan(run) {
    const { land, stage } = run, { base } = modeOf(run.mode), rule = LAP_RULES[base], from = rule ? planOf({ ...run, mode: base }) : PLAN;
    const limits = isStageNo(stage) && from.total ? (rule.binds(land) || [])[stage] : null;
    if (!limits) return {};   // しばりの行が無い国も、始められない
    const ds = (rule.ds(land) || [])[stage] || from.ds, line = rule.line ? { ...rule.line(land, stage, { ...from, once: limits.once }), bonus: clearBonus({ d: Math.max(...ds), boss: from.boss }) } : null;
    return {
      ...from, ...line, ds,
      binds: { ...from.binds, ...Object.fromEntries(Object.keys(limits).map(name => [name, true])) }, stars: rule.stars,
      toGo: true, easier: false, plainArt: true
    };
  }
  // 遊べない国は、ここで閉じる（中の表も神の部品も呼ばない）。'stage' だけは、前から国を見ていないので そのまま
  function planOf(run) {
    const row = modeOf(run.mode);
    if (row && run.mode !== 'stage' && !row.lands.includes(run.land)) return PLAN;
    const plan = row && row.lap ? lapPlan(run) : Object.prototype.hasOwnProperty.call(PLANS, run.mode) ? PLANS[run.mode](run, perksOf(run)) : null;
    return { ...PLAN, ...plan, ...(row ? { review: row.record, zukan: row.zukan } : null) };   // 記録に入れるかは、いつも表が決める（裏は、元の遊び方の決まりを借りる）
  }
  function stageRule({ mode, land, stage, level }) {
    if (!STAGE_MODES.includes(mode) || !LANDS.includes(land) || !isStageNo(stage)) return null;
    const { total, needFirst, maxShown, ds, boss, shields, lives, binds } = planOf({ mode, land, stage, perks: perks(level || 1) });
    return total ? { total, needFirst, maxShown, ds: ds.slice(), boss, shields, lives, ...(Object.keys(binds).length ? { binds } : {}) } : null;
  }

  // 1回で答える問題の、いちばん多い数（全部の遊び方・国・面）。only(mode) で、数える面の遊び方をしぼれる。同期が「途中でやめた1回分まで」を見分ける
  function longestRun(only = () => true) {
    const hasKami = Boolean(root && root.ADV_KAMI) || typeof require === 'function', stages = Array.from({ length: STAGES }, (_, i) => i + 1);
    const totals = STAGE_MODES.filter(mode => only(mode) && (!needsKami(mode) || hasKami)).flatMap(mode => LANDS.flatMap(land => stages.map(stage => stageRule({ mode, land, stage })))).map(rule => (rule ? rule.total : 0));
    return Math.max(...totals, TRIAL_QUESTIONS, TOWER_QUESTIONS, REVIEW_QUESTIONS);
  }

  const runTotal = run => planOf(run).total;
  const missedFirst = result => result.solvedBy !== 'first';
  // 割れるのは、解き方を見た問題ごとに1枚。ヒントを見て自分で解けた問題では割れない
  function shieldsLeft(run) {
    const { shields } = planOf(run);
    return shields === null ? null : shields - run.results.filter(r => r.solvedBy === 'shown').length;
  }
  // 今の問題を始めた時の いのち。残りは保存せず、いつも おてつきの数から数える（再読み込みや二度押しでずれないように）
  const livesBefore = (run, lives) => Math.max(0, lives - run.results.reduce((sum, r) => sum + r.mistakes, 0));
  function livesLeft(run) {
    const { lives } = planOf(run);
    return lives === null ? null : Math.max(0, livesBefore(run, lives) - (run.play ? run.play.mistakes : 0));
  }
  const isEscaped = run => shieldsLeft(run) === 0;
  const isOut = run => livesLeft(run) === 0;
  // チャンスが1回の回で、落とした問題が多すぎて、もう届かない
  function isLost(run) {
    const { binds, maxShown } = planOf(run);
    return Boolean(binds.once) && run.results.filter(r => r.solvedBy === 'shown').length > maxShown;
  }
  const isDone = run => run.results.length >= runTotal(run) || isEscaped(run) || isOut(run) || isLost(run);

  // 今の問題で、何回まちがえたら解き方を見せるか（今の問題が無ければ null）。鬼は、残りの いのち。チャンスが1回の回は 1
  function missLimit(run) {
    if (!run.q) return null;
    const { lives, binds } = planOf(run);
    if (binds.once) return 1;
    return lives === null ? MISS_LIMIT[run.q.land] : livesBefore(run, lives);
  }
  const missesLeft = run => run.q ? Math.max(0, missLimit(run) - run.play.mistakes) : null;
  function solvedByOf(run) {
    if (!run.q) return null;
    if (missesLeft(run) === 0) return 'shown';
    return run.play.mistakes === 0 ? 'first' : 'retry';
  }

  // 2問続けて1回目をまちがえた後の、次の1問だけ。やさしくした1問の次は、またふつうに戻す
  function needsEasier(run) {
    const last2 = run.results.slice(-2);
    return planOf(run).easier && last2.length === 2 && last2.every(missedFirst) && !last2[1].lowered;
  }
  // 次の問題の国と段
  function nextLandAndD(run, rng, ctx) {
    if (run.mode === 'tower') {
      const lands = hasKotowaza(ctx) ? LANDS : LANDS.filter(land => land !== 'kj');
      const at = (run.floor - 1) * TOWER_QUESTIONS + run.results.length;
      // 4択の里が1つの階に2問あると、でたらめで通りやすくなる。2回目の番は、ほかの国に代える
      const again = lands[at % lands.length] === 'kj' && run.results.some(r => r.q.land === 'kj');
      const land = again ? lands[Math.floor(at / lands.length) % (lands.length - 1)] : lands[at % lands.length];
      return [land, towerQuestionD(run.floor)];
    }
    const { ds } = planOf(run), d = ds.length > 1 ? pick(rng, ds) : ds[0];
    return [run.land, needsEasier(run) ? d - 1 : d];
  }
  function drawRunQuestion(run, rng, ctx) {
    if (run.mode === 'review') {
      const ref = run.questions[run.results.length];
      return questionFromRef(ref, rng, ctx) || genQuestion(LANDS.includes(ref.land) ? ref.land : LANDS[0], ref.d, rng, ctx);
    }
    const recent = ((ctx && ctx.recent) || []).concat(run.results.map(r => questionKey(r.q)));
    const more = Object.assign({}, ctx, { recent });
    if (makeName(run.mode) === 'oni') return Object.assign(genOniQuestion(run.stage, rng, more, run.land, run.mode), planOf(run).binds);
    if (isMake(run.mode)) return kamiPart().kamiQuestion(run.stage, rng, { recent, past: run.results.map(r => r.q), tier: makeName(run.mode), land: run.land, binds: planOf(run).binds });
    const [land, d] = nextLandAndD(run, rng, ctx), { plainArt, binds } = planOf(run);
    return Object.assign({}, binds.blind ? genRepeatQuestion(modeOf(run.mode).base, run.stage, d, rng, more) : genQuestion(land, d, rng, more), land === 'pf' && plainArt ? { hints: false } : null, binds);
  }
  function runNextQuestion(run, rng, ctx) {
    if (run.q || isDone(run)) return run;
    const q = drawRunQuestion(run, rng, ctx);
    const hand = handOf(q), lowered = needsEasier(run);
    return Object.assign({}, run, {
      q, play: hand.start(q), kira: hand.kira(q) && rng() < KIRA_RATE && planOf(run).zukan, eased: lowered || !!run.assist, lowered
    });
  }
  const lastCombo = run => run.results.length ? run.results[run.results.length - 1].combo : 0;
  function runAnswer(run, outcome) {
    if (!run.q) return run;
    const { q, kira, eased, lowered } = run;
    const withLives = planOf(run).lives !== null;
    const solvedBy = isOut(run) ? 'shown' : outcome.solvedBy;   // いのちが無くなった問題は、何を渡されても解けた事にしない
    const combo = solvedBy === 'first' ? lastCombo(run) + 1 : 0;
    const xp = xpForAnswer({ d: q.d, attempt: solvedBy, combo, comboMul: perksOf(run).comboMul, review: run.mode === 'review', replayHalf: run.replayHalf, kira });
    return Object.assign({}, run, {
      q: null, play: null, kira: false, eased: false, lowered: false,
      results: run.results.concat({ q, d: q.d, solvedBy, combo, xp, held: true, kira, eased, lowered: !!lowered, ...(withLives ? { mistakes: run.play.mistakes } : {}), ...handOf(q).result(run.play, q) })
    });
  }

  function isCleared(run, firstCount, shownCount) {
    const { needFirst, maxShown } = planOf(run);
    return isDone(run) && !isOut(run) && (needFirst === null || firstCount >= needFirst) && (maxShown === null || shownCount <= maxShown);
  }
  // クリアまで あとどれだけか。ハードは { first: 足りない いっぱつ, shown: 見すぎた解き方 }、鬼は { questions: まだ解いていない問題 }。ほかは null
  function toGoOf(run, firstCount, shownCount) {
    const { total, needFirst, maxShown, lives, toGo } = planOf(run), none = { first: null, shown: null, questions: null };
    if (lives !== null) return { ...none, questions: total - run.results.filter(r => r.solvedBy !== 'shown').length };
    return toGo ? { ...none, first: Math.max(0, needFirst - firstCount), shown: Math.max(0, shownCount - maxShown) } : null;
  }
  // 塔でのぼる階の数。全部いっぱつなら とびのぼり（番人の階は飛びこせない）
  function climbOf(run, cleared, firstCount) {
    if (run.mode !== 'tower' || !cleared) return 0;
    if (firstCount < TOWER_QUESTIONS || isGuardFloor(run.floor)) return 1;
    return Math.min(perksOf(run).towerSkip, TOWER_GUARD_EVERY - run.floor % TOWER_GUARD_EVERY);
  }
  function starsOf(firstCount, total) {
    if (firstCount === total) return 3;
    return firstCount * 10 >= total * 8 ? 2 : 1;
  }
  // クリアのおまけはステージだけ（たからばこは決まった数）
  function bonusOf(run) {
    if (run.mode === 'chest') return CHEST_BONUS;
    return Math.floor(withPerk(planOf(run).bonus, perksOf(run).clearMul) * (run.replayHalf ? 0.5 : 1));
  }
  // クリアした時に入る経験値。held の無い1問は、前の版が答えた時に入れ終えている
  function xpOf(run, cleared) {
    const tooShort = run.mode === 'review' && runTotal(run) < REVIEW_QUESTIONS;   // 1〜2問の回は、4択のまぐれで通りやすい
    if (!cleared || tooShort) return { first: 0, retry: 0, bonus: 0, total: 0 };
    const { xpMul } = perksOf(run);
    const sumOf = by => withPerk(run.results.filter(r => r.held && r.solvedBy === by).reduce((sum, r) => sum + r.xp, 0), xpMul);
    const first = sumOf('first'), retry = sumOf('retry'), bonus = withPerk(bonusOf(run), xpMul);
    return { first, retry, bonus, total: first + retry + bonus };
  }
  function itemsOf(run) {
    const { review, zukan } = planOf(run);
    const items = { primes: {}, kiraPrimes: [], cards: [], missed: review ? run.results.filter(missedFirst).map(r => questionRef(r.q)) : [] };
    for (const { q, solvedBy, kira } of run.results) {
      if (solvedBy === 'shown' || !zukan) continue;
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
    const { total, needFirst, maxShown, stars, shields, lives } = planOf(run);
    const firstCount = run.results.filter(r => !missedFirst(r)).length;
    const shownCount = run.results.filter(r => r.solvedBy === 'shown').length;
    const cleared = isCleared(run, firstCount, shownCount);
    return {
      done: isDone(run), cleared, escaped: isEscaped(run), stars: !cleared || !stars ? 0 : run.assist ? 1 : stars(firstCount, total),
      firstCount, shownCount, needFirst, maxShown, answered: run.results.length, total, climb: climbOf(run, cleared, firstCount),
      combo: lastCombo(run), comboMax: Math.max(0, ...run.results.map(r => r.combo)),
      xp: xpOf(run, cleared), shields, shieldsLeft: shieldsLeft(run), items: itemsOf(run),
      lives, livesLeft: livesLeft(run), toGo: toGoOf(run, firstCount, shownCount)
    };
  }

  const api = {
    LANDS, PRIMES, NUMBER_RULES, MISS_LIMIT, TITLES, COMPANION_LEVELS, PERKS, UNLOCK_LEVEL, RATING_START, CHEST_BONUS, RULES, LAND_NAMES, MODE_TABLE, makeName, kamiRoom,
    makeRng, isPrime, smallestFactor, pfKeysFor,
    genQuestion, genOniQuestion, questionKey, questionRef, questionFromRef,
    pfStart, pfAct, LAST_PRIME_HINT, pfSolution, checkNumber, dlWeight, firstMeet,
    xpForAnswer, clearBonus, totalForLevel, levelFromXp, titleFor, companionFormFor, unlocksAt, updateRating, perks, withPerk, nextMilestone,
    startRun, runNextQuestion, runAnswer, runSummary, stageRule, lap2Line, lapWidth, lap2Width, longestRun, missLimit, missesLeft, solvedByOf, towerD, isGuardFloor, towerPass, towerStartFloor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_CORE = api;
})(typeof window !== 'undefined' ? window : null);
