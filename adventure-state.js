// 冒険モードの「記録の形」と「出来事」。画面・保存・時計・Math.random には触らない（now は引数の ms）。
// 渡された state は書き換えず、新しい物を返す。
// 最後の引数 deps は試験で差し替えるための口 {core, speed, tz}。ふだんは省く
// （core・speed は window.ADV_CORE・ADV_SPEED か require。tz は UTC からの進みを分で。日本は 540。省くと端末の土地の時刻）。
//
// ■ 公開する物
// newState(now, saveId, deps?) → state（形は下の newState のとおり。ステージの数と段の上限は core の RULES から読む）
//   項目を足す・変える時は、adventure-sync.js の SHAPE（記録の形の番号）を1つ上げる（古い版の端末が、新しい項目の無い記録でクラウドを上書きしないように）
// validateState(obj, deps?) → {ok, state, fatal, newer, fixed}
//   ok     使える。state は形を直した新しい物（形の合わない項目は既定へ戻し、その場所の名前を fixed に並べる）
//   fatal  全体が壊れている（オブジェクトでない・v が無い・xp が数でない）。newer は v>1。どちらも state は null
// dayKey(now, tz?) → 'YYYY-MM-DD'      addDays(day, n) → day      dayDiff(a, b) → a−b の日数
//
// applyEvent(state, ev, now, deps?) → {state, rewards, applied}
//   同じ eid の2度目・知らない type・形の合わない出来事は、何も変えず applied:false。
//   {type:'answer', eid:'<runId>:<seq>', mode:'stage'|'trial'|'tower'|'review'|'chest', land, d:1..12,
//    solvedBy:'first'|'retry'|'shown', q, primes:[…], kira, marks:{horn,tail,spot}, card}
//     経験値は入らない（渡しても見ない）。入るのは、クリアした回の runEnd・chest だけ
//     q      core の問題か questionRef(問題)。1回目で正解でない時と mode:'review' では要る。
//            残すのは questionRef の形、同じ問題かどうかは questionKey で決める（ことわざは型が違っても見出しが同じなら1件）
//            review では、出した問題でなく reviewDue で受け取った q を返す（core が作り直せず別の問題を出しても、元の1件が進むように）
//     primes その数の素因数（同じ素数が2つなら2つ並べる＝core の q.factors）
//     mode は 'ura'（ハード）・'oni'（鬼ハード。遊べる国は core の MODE_TABLE の lands）もある。どちらも ちから（rating）は動かさない（ハードでまちがえた問題は、リベンジで答えた時も動かさない）。鬼は、苦手な段（stats）とリベンジにも入れない
//     mode 'kami'（神ハード。land は 'pf' だけ・d は 12）は、日の問題数だけに数える。段の成績・ちから・リベンジ・図鑑・印には入れない。鬼と神は q を見ない（省いてよい）
//     mode 'zkami'（絶対神ハード。land は 'pf' だけ・d は 12）と 'lap2'・'lapPlain'（裏（ハード）・裏（ふつう）。4つの国）も、神と同じ所にだけ入れる（ことわざの札にも入れない）
//     primes・kira・marks は、解き方を見せた時（shown）は数えない。marks は「その印を持つ生き物だったか」の真偽
//     card   ことわざの見出し。正解した時（first・retry）だけ札に数える
//   {type:'runEnd', eid:'<runId>:end', mode:'stage'|'trial'|'tower'|'review', land, stage, floor, cleared, stars, climb, xp, firstCount, comboMax, ms}
//     cleared・stars・climb・xp・firstCount・comboMax は core の runSummary(run) の値をそのまま渡す。とちゅうでやめた時は送らない（終えた回数に数えるため）
//     xp は {first, retry, bonus, total}。足すのは total だけで、cleared が true でない時は、数を渡されても足さない。相棒のちからの倍率は core で済み
//     リベンジで経験値が入るのは、REVIEW_QUESTIONS 問以上を全部いっぱつで解いた回だけで、1日 REVIEW_XP_RUNS_PER_DAY 回まで（あと何回かは summary の reviewXpLeft）
//     クエストの「いっぱつ」「コンボ」「リベンジ」が進むのは、クリアした回（リベンジは経験値の入った回）の分だけ。firstCount・comboMax で数える。answer では進まない
//     stage・trial は land と stage が要る（trial の stage は「受けた先」）。tower は floor が要る
//     climb は塔でのぼる階（1〜相棒のちからの towerSkip。クリアしたのに合わない時は1階）
//     stage・trial でクリアに届かなければ lands[land].fails を1つ増やし（ボスのほかの、どのステージでも）、その国で何かをクリアしたら 0 に戻す
//     ボスに届かなければ lands[land].bossFails を1つ増やし、ボスをクリアしたら 0 に戻す（練習のクリアでは戻さない）。
//     lands[land].practiced は、ボスに届かなかった後に、練習のステージ（ボスの1〜3つ手前）を1度でもクリアしたか（ボスをクリアしたら false に戻す）
//   {type:'runEnd', …, mode:'ura'|'oni'|'kami'|'zkami'|'lap2'|'lapPlain', land, stage}   ハード・鬼・神・絶対神・裏の終わり。tiers に残し、経験値・日の数・連続日数・クエストはふつうの回と同じに進める。
//     lands・last・tower・rating・speed は動かさない（次の行き先の勧め・たからばこ・塔のはじめの階は、ふつうの回だけで決まる。経験値で塔が開いた時だけは、はじめの階を合わせる）
//   {type:'speedEnd', eid, mode:'vs', rival:0..7, strength, shards, won, stars, ms} ／ {…, mode:'solo', level:1..8, shards, ms}
//     経験値はここで決める（vs は勝った時だけ）。solo も1日の回数と連続日数に数える（クエストの「1回 かとう」は vs だけ）
//     strength（'easy'|'normal'|'hard'）は、勝った中でいちばん強い物を speed.rivals[i].beat に残す（ADV_SPEED.suggestStrength が読む。省いてもよい）
//     strength 'oni'（鬼）の勝ち負けは tiers.speedOni にだけ残し、speed.rivals（wins・losses・stars・beat）は動かさない。初勝利のおまけも、鬼の初勝利で決める。
//       その相手に鬼で ONI_HALF_WINS（3）回勝った後の対戦は、経験値が半分（ふつうの強さの「★3の相手は半分」と同じ）
//     strength 'kami'（神）・'zettai'（絶対神）は、鬼と同じ終わり方で、tiers.speedKami・tiers.speedZettai にだけ残す。鬼・神・絶対神のちがいは、下の SPEED_TIERS の表だけで決まる
//     表に無い強さ・強さの無い出来事は、ふつうの記録（speed.rivals）へ入れる
//   {type:'chest', eid, land, stage, solved, xp}  ready のたからばこだけ開く。solved・xp は runSummary の cleared・xp（いっぱつの時だけ入り、クエストの「いっぱつ」も1つ進む）。chest では runEnd を送らない
//   runEnd・speedEnd の後（塔が開いた出来事でも）、塔が開いていれば tower.floor を core の towerStartFloor(4つの国のちからの平均) まで引き上げる（下げない・rewards には出ない）
//   経験値のうち、対戦・クエストの分には、相棒のちから（xpMul）をここで掛ける
//   {type:'settings', eid, patch}                 決まった値だけ通す。cpu（あいての強さ）は今は使っていない: 強さは対戦の前に相手ごとに選ぶ。
//     前の記録をそのまま読めるように、形だけ残してある
//   {type:'profile', eid, name, onboarded}        どちらか片方でもよい。name は NAME_MAX（12）文字まで（前の上限の20文字までの名前は、切らずに読む）
//
// rewards（起きた順。1つの出来事で増えた経験値 ＝ xp.n ＋ quest.xp の合計 ＋ questAll.xp）
//   {type:'xp',n} {type:'zukan',kind:'prime'|'card',key} {type:'kira',p} {type:'secret',mark} {type:'graduate',id}
//   {type:'stars',land,stage,stars,best} {type:'chestReady',land,stage} {type:'towerUp',floor,best}
//   {type:'streak',count,milestone,ticketUsed,ticketGained,restart}   milestone は節目の日数か 0、ticketUsed は使った枚数
//   {type:'quest',id,xp} {type:'questAll',xp}
//   {type:'levelup',from,to} {type:'title',no} {type:'evolve',from,to}   いつもこの後。1つの出来事で1度だけ
//     no は core の titleFor(level).no（1〜11・1始まり）、evolve の from・to は core の companionFormFor（1〜6・1始まり）
//     rival は記録・出来事・rewards のどれも 0〜7（0始まり・ADV_SPEED.RIVALS と同じ）
//   {type:'unlock',what:'speed'|'trial'|'tower'|'solo'|'rival'|'stage',land,stage,rival}
//   ハード・鬼: {type:'stars',tier:'ura'|'oni',land,stage,stars,best}
//     {type:'unlock',what:'ura',land}（ふつうのステージのクリアで、ハードが開いた時）{…,what:'uraStage'|'oniStage'|'kamiStage'|'lap2Stage',land,stage}（つぎのステージ）{…,what:'oni',land}（その国の鬼が開いた時）{…,what:'speedOni',rival}（その相手への初勝利で）
//     鬼の初勝利の {…,what:'speedKami',rival} と、神の初勝利の {…,what:'speedZettai',rival} は、画面が名前を知るまで出さない（SPEED_TOLD に足すと出る）。その強さが もう開いていた時（自分の勝ち負けの記録がある時）は、知らせは出ない
//     神: {type:'stars',tier:'kami',…} {type:'unlock',what:'kami',land:'pf'}（鬼ハードのクリアで、神が開いた時）{…,what:'kamiStage',land,stage}。神を足す前に鬼をもうクリアしていた記録では、開いていても知らせは出ない
//     絶対神: 神と同じ形で tier と what が 'zkami'・'zkamiStage'（神ハードのクリアで開く）
//     裏（ハード）: {type:'stars',tier:'lap2',…} {…,what:'lap2',land}（その国のハードのボスの初めてのクリアで、全部の面が開いた時。1面ずつ進んでいた国でも、開いている面が増えれば出す）。もう全部開いていた国と、条件を足す前にボスをクリアしていた記録では出ない
//     裏（ふつう）: 同じ形で tier が 'lapPlain'。裏（ハード）と同じボスで開くので、知らせは国ごとに1件だけ（tellOpened）。ふだんは what:'lap2'。裏（ハード）が もう全部開いていた国でだけ what:'lapPlain'
//     ちからだめしで飛びこしてハードが開いた時は、開いていても知らせは出さない
//
// summary(state, now, deps?) → ホームが描く値
//   {day, xp, level, into, need, title, form, unlocks:{speed,trial,tower,solo}, rivalsOpen:[8], reviewDue:n, reviewXpLeft:n,
//    quests:[{id,text,progress,goal,done}], questAll, streak:{count,best,tickets,today,broken},
//    today:{xp,solved,first,plays,ms}, next, limitReached, rank, weak, tiers}
//   tiers は {ura:{pf,mul,dl,kj}, oni:{pf}, speedOni:[8], kami:{pf}, speedKami:[8], speedZettai:[8], lap2:{4つの国}, zkami:{pf}, lapPlain:{4つの国}}。国ごとは {open（どのステージまで開いたか・0 は閉じている）, stars・starsMax（★の合計と満点）, cleared（クリアした所の数）, clears・plays（クリアと終えた回数の合計）}、
//     speedOni・speedKami・speedZettai は speedTierOf と同じ形
//   title・form は core の titleFor・companionFormFor の答えのまま。streak.today は今日の分が済んだか、broken は切れて 0 に見える時
//   reviewXpLeft は、今日あと何回リベンジで経験値が入るか
// ハード・鬼の記録 state.tiers は {ura:{国:{stages:{1..8:{stars,clears,plays}}}}, oni:{pf:…}, speedOni:{相手:{wins,losses}}}。plays は終えた回数（やめた回は数えない）。
//   最初のハード・鬼の出来事で作り、それまでは項目そのものが無い（newState にも無い）。画面は直に読まず、次の口か summary の tiers を使う
//   神の記録は tiers.kami ＝ {pf:{stages:…}}（中の形は鬼と同じ）。最初の神の runEnd で作り、それまでは tiers があっても kami の項目そのものが無い。次の口は、無くても「まだ何もしていない」値を返す
//   対戦の神・絶対神の記録は tiers.speedKami・tiers.speedZettai（中の形は speedOni と同じ）。kami と同じく、最初の1戦で作るまでは項目そのものが無い
//   裏（ハード）の記録は tiers.lap2 ＝ {国:{stages:…}}（4つの国。中の形はハードと同じ）。これも、最初の裏の runEnd で作るまでは項目そのものが無い
//   絶対神ハードの記録は tiers.zkami ＝ {国:{stages:…}}（置き場は4つの国・遊べる国は core の MODE_TABLE の lands。中の形は神と同じ）。これも、最初の絶対神の runEnd で作るまでは項目そのものが無い
//   裏（ふつう）の記録は tiers.lapPlain（形も、作る時も、裏（ハード）と同じ）
//   鬼ハードの、森のほかの3つの国の記録は tiers.oniRest、裏（鬼ハード）の記録は tiers.lapOni（4つの国）。形も、作る時も、裏（ハード）と同じ。遊べる国（core の MODE_TABLE の lands）でない国の分は、置き場だけ
//   神ハードの、森のほかの3つの国の記録は tiers.kamiRest。形も、作る時も、tiers.kami と同じ
//   lapKami・lapZkami（裏の 神・絶対神。4つの国）は、置き場だけ。まだ遊べないので、この版が作る事は無く、ある時は中身を変えずに持ち続ける
//   tiers.akuma・uchu・ijigen（絶対神の上の段の 悪魔ハード・宇宙ハード・異次元ハード）と、lapAkuma・lapUchu・lapIjigen（その裏）も、置き場だけ（どれも4つの国。中の形は神と同じ）。遊び方の表（core の MODE_TABLE）にも、まだ行が無い
//   こういう「ある時だけの項目」は、下の TIER_EXTRAS の表に1行ずつ書く。作る・読む・控える・戻す・クラウドから取り込む所は、全部この表を読む（store・sync も）
// slotOf(mode, land) → その遊び方の、その国の記録を置く鍵（tiers の中の名前）か null。鍵があっても、遊べるとは限らない（遊べる国は core の MODE_TABLE の lands）
// tierStage(state, tier, land, stage) → {stars, clears, plays} ／ speedTierOf(state, 'oni'|'kami'|'zettai', i) → {open, wins, losses}（表 SPEED_TIERS に無い強さは、開いていない・0勝0敗。speedOniOf(state, i) は鬼の分）
// tierOpen(state, tier, land) → どのステージまで開いているか（0 は閉じている）。記録に持たず、そのつど上から順に決める:
//   裏（ハード）・裏（ふつう）は、その国のハードのボスをクリアしていれば 全部の面（裏のクリアの数は見ない）
//   裏（鬼ハード）は、その国のハードのボスをクリアしていれば、鬼ハードでクリアした最大の番号まで（自分のクリアの数は見ない）
//   その遊び方でクリアした面があれば、最大の番号＋1（ボスの条件を足す前から裏を遊んでいた国も、これで続きが開く）
//   まだ1面もクリアしていなければ、ハードは その国の lands[land].open が URA_OPEN_AT（3）から、鬼は その国のハードの ONI_OPEN_AT（2）から先を、神は 鬼ハードの KAMI_OPEN_AT（2）から先を、絶対神は 神ハードの ZKAMI_OPEN_AT（2）から先をクリアしていれば 1。裏は、1回でも終えていれば 1（条件を足す前から遊んでいた国の、開いていた面を閉じない）。スピードの鬼は、その相手に1度勝っていれば開く。神は鬼で1度、絶対神は神で1度勝っていれば開く。神・絶対神は、自分の勝ち負けの記録があれば、それだけでも開いている
// heldStages(state, key) → 置き場 key（TIER_EXTRAS の鍵）にある、全部の国のステージ [{stars, clears, plays}…]。遊べるかに関係なく読む。無い・形の合わない所があっても落ちない
// openRule(tier) → はじめて開く条件 {after 前の遊び方（null は はじめから開いている）, at そこの このステージをクリアしたら, all 開いたら全部の面が開く遊び方にだけ付く true, upto この遊び方でクリアした面まで開く物にだけ付く、その名前} か null（条件の無い遊び方＝閉じている）。地図の立つ所が使う
// openNeed(state, tier, land, stage?) → その面（省くと1面）を開けるために、次にクリアする所 {mode, stage} か null（もう開いている・条件の無い遊び方）。画面の鍵の文は、どれもここから作る
// keepTiers(incoming, mine) → 前の版の窓が tiers を捨てて保存した物（incoming）に、同じ記録で経験値が同じか多い時だけ mine の tiers を写して返す。tiers はあって「ある時だけの項目」が無い時は、同じ条件で、無い項目だけを写す。ほかは incoming のまま
// restoreTiers(state, [記録か null…]) → 残っている物から、tiers ごと → 「ある時だけの項目」を1つずつ、の順で戻した物。戻す物が無ければ state のまま（store が使う）
// carryTiers(state, mine, shape, deps?) → 形の番号 shape の版が書いたクラウドの記録に、その版が知らない「ある時だけの項目」だけを、この端末の mine から載せた物。載せる物が無ければ state のまま（sync が、聞かずに取り込む時だけ使う）
// keeps(mode, 'record'|'zukan') → その遊び方の答えを、段の成績・ちから・リベンジ（record）、図鑑・札・印（zukan）に残すか（core の表 MODE_TABLE）
// TIER_EXTRAS → 「ある時だけの項目」の表 [{key, mode, since, copy, shape, lands}]   SPEED_TIERS → 対戦の上の強さの表（記録の側）
// nextTarget(state, deps?) → {kind:'stage',land,stage} ／ {kind:'tower',floor}
//   続けて2回クリアに届かなかった国では、いちばん先のステージを「やさしい回」で {…,assist:true}（startRun へそのまま渡す）。
//   ボスに2回から届かなくて、まだ練習していない時は {kind:'stage',land,stage:5〜7,practice:true,reason:'boss'}（練習でも続けて2回届かなければ assist:true も付く）。
//   練習を1度クリアしたら、その後はずっとボスで、4回から {…,stage:8,assist:true}。ふだんは practice・reason・assist・detour の項目が無い
//   ヒントつきでも続けて届かず（その国の fails が DETOUR_AT、ボスは bossFails が BOSS_DETOUR_AT から）、直前に終えた回もそのステージの届かなかった回なら、
//   回り道 {kind:'stage',land,stage,detour:true,reason}（ふつうの回なので assist・practice は付かない）。回り道をクリアしたら元の行き先へ戻り、また届かなければ回り道（交互）。
//     reason 'detour' まだ全部クリアしていない別の国の今のステージ（いちばん進んでいない国。その国も行き止まりなら選ばない）
//     reason 'stars'  無ければ、同じ国の1つ手前（★3なら、もっと手前の★3でない所）。塔に続けて STUCK_AT 回届かなかった時も、★のいちばん少ないステージ
//   行ける所が無ければ、元の行き先のまま。deps.without に国の名前の配列を渡すと、その国を行き先に選ばない（データの読めない国）
// 回り道の材料は state.last が持つ: {land: 次に勧める国, run: 直前に終えた回 {mode,land,stage,cleared} か null, back: 回り道から戻る国 か '', towerFails: 塔に続けて届かなかった回数}
// ONI_HALF_WINS → 鬼の対戦の経験値が半分になる、その相手に勝った回数（speedOniOf(state, i).wins がこの数から）
// secrets(state) → {horn,tail,spot,eyes}（各 {open,count,need}。eyes の count は開いた数で、need は3） ／ NAME_MAX ／ SECRET_AT
// STUCK_AT（続けて届かない時に「やさしい回」・ボスの練習を勧める回数）／ BOSS_ASSIST_AT（ボスの「やさしい回」を勧める回数）
// DETOUR_AT・BOSS_DETOUR_AT（やさしい回でも続けて届かない時に、回り道を勧める回数。ふつうのステージ・ボス）
// reviewDue(state, now, deps?) → 期限の来たリベンジ [{id,land,d,q,due,step}]
//   ハードでまちがえた物には tier:'ura' が付く（ほかには項目が無い）。森の問題は q にも付けて渡す（core が hints:false を付けるため）
//   q は core の questionRef の形。startRun へは questions: 一覧.map(r => r.q) で渡す
// cardRank(card) → 0 まだ・1 銅・2 銀・3 金     rankName(state) → 腕前の呼び名
// weakList(state) → {levels:[{land,d,n,first,rate}], reviews:[…]}（苦手な段は、いっぱつの割合の低い順）
// isRivalOpen(state, i, deps?) → 真偽
(function (root) {
  'use strict';

  /* ---------- 決まりの値 ---------- */
  const LANDS = ['pf', 'mul', 'dl', 'kj'];
  const RIVAL_COUNT = 8, SOLO_LEVELS = 8;   // ステージの数と段の上限は core の RULES（STAGES・D_MAX）
  const PRIME_MAX = 997;
  const EVENT_XP_MAX = 2000, COUNT_MAX = 1e9, FLOOR_MAX = 99999;
  const APPLIED_MAX = 300, REVIEW_MAX = 60, DAYS_KEEP = 400;
  const RUN_MS_MAX = 30 * 60 * 1000, DAY_MS = 86400000;
  const REVIEW_GAPS = [1, 3, 7];        // 段 0・1・2 の次に戻って来るまでの日数
  const TICKET_MAX = 2, TICKET_EVERY = 7;
  const MILESTONES = [3, 7, 14, 30, 50, 100];
  const SECRET_AT = 5, QUEST_XP = 30, QUEST_ALL_XP = 50, QUESTS_A_DAY = 3;
  const NAME_MAX = 12;
  const NAME_READ_MAX = 20;   // 前の上限で付けた名前は、切らずに読む
  const KEY_MAX = 60, EID_MAX = 200, QUESTION_CHARS_MAX = 4000;
  const MARKS = ['horn', 'tail', 'spot'];
  const SOLVED = ['first', 'retry', 'shown'];
  const STRENGTHS = ['easy', 'normal', 'hard'];   // 弱い順
  const STUCK_AT = 2, BOSS_ASSIST_AT = 4;   // 続けてこの回数クリアできなかったら、やさしい回（ボスは練習を1度はさみ、BOSS_ASSIST_AT からやさしい回）を勧める
  const DETOUR_AT = 4, BOSS_DETOUR_AT = 6;  // やさしい回を2回しても届かない回数。ここから回り道と交互に勧める
  const PRACTICE_BACK = [1, 2, 3];          // ボスの練習先は、ボスの1〜3つ手前。★が同じなら近い方
  const CHEST = ['none', 'ready', 'done'];
  const ANSWER_MODES = ['stage', 'trial', 'tower', 'review', 'chest'];
  const RUN_MODES = ['stage', 'trial', 'tower', 'review'];
  const TIER_LANDS = { ura: LANDS, oni: ['pf'] };   // ハード・鬼ハードの記録を置く国（遊べる国は core の MODE_TABLE）
  const KAMI = 'kami';         // 神ハード。記録は「ある時だけの項目」なので、国は TIER_EXTRAS に書く（一律に埋める TIER_LANDS には入れない）
  const ZKAMI = 'zkami';       // 絶対神ハード（神の上の段。対戦の「絶対神」は 'zettai' で、別の物）。神ハードと同じく「ある時だけの項目」
  const LAP2 = 'lap2';         // 裏（ハード）（2周目。'ura' はハードの事で、別の物）。神ハードと同じく「ある時だけの項目」
  const URA_OPEN_AT = 3, ONI_OPEN_AT = 2, KAMI_OPEN_AT = 2, ZKAMI_OPEN_AT = 2, LAP2_OPEN_AT = 8;   // ハードは、その国のふつうがこのステージまで開いたら。鬼は その国のハードの、神は鬼ハードの、絶対神は神ハードの、裏は その国のハードの、このステージ（裏は ボス）をクリアしたら
  const ONI_HALF_WINS = 3;   // 鬼・神・絶対神のそれぞれで、この回数勝った相手は、次から経験値が半分（弱い相手をくり返して稼げないように）
  // tiers の中の「ある時だけの項目」。最初の出来事で作り、それまでは項目そのものが無い
  // ★ 公開を戻す時は、SHAPE を下げず、この表の行も消さない。画面と遊び方だけを戻す。戻してよいのは、この行を足した版までで、それより前へは戻さない。
  //   番号が足りていて項目が無いクラウドの記録には、載せ直し（carryTiers の shape < since）が効かず、その項目の記録が消えるため
  //   key    tiers の中の名前。公開した後は変えない ／ mode この置き場を使う遊び方（省くと key と同じ）。公開した後の行は国を足せないので、残りの国は別の鍵にして、同じ遊び方に つなぐ
  //   since  この項目を知っている最初の、記録の形の番号（adventure-sync.js の SHAPE）
  //   copy   端末の控えの鍵（adventure-store.js）。同じ鍵の項目は、必ず同じ公開で出す。公開した後の鍵は、書く条件も変えない（前の版の窓が、壊れた控えと見なして片づける）
  //   shape  中の形。stages は国ごとのステージ（鬼と同じ）、duels は相手ごとの勝ち負け（speedOni と同じ）
  //   lands  stages の形の時の、記録を置く国。公開した後は広げられない（前の版の端末が、知らない国の分を捨てて保存する）ので、先に置いておく
  //          いま遊べる国は core の MODE_TABLE の lands。そこに無い国の置き場は、閉じていて、地図・まとめにも出ず、出来事も受けない
  //   公開した後は、置き場の面・国・置き場の下にも項目を足せない（この版が読む時に stars・clears・plays だけで作り直すため）。足す時は別の鍵と新しい番号
  const TIER_EXTRAS = Object.freeze([
    { key: KAMI, since: 2, copy: 'adv_tiers_v2', shape: 'stages', lands: ['pf'] },
    { key: 'speedKami', since: 3, copy: 'adv_tiers_v3', shape: 'duels' },
    { key: 'speedZettai', since: 3, copy: 'adv_tiers_v3', shape: 'duels' },
    { key: LAP2, since: 4, copy: 'adv_tiers_v4', shape: 'stages', lands: LANDS },
    { key: ZKAMI, since: 5, copy: 'adv_tiers_v5', shape: 'stages', lands: LANDS },
    // ここから下は、裏（ふつう）の lapPlain・裏（鬼ハード）の lapOni・鬼ハードと神ハードの森のほかの国の oniRest と kamiRest のほかは、置き場だけ（まだ遊べない）
    { key: 'oniRest', mode: 'oni', since: 6, copy: 'adv_tiers_v6', shape: 'stages', lands: ['mul', 'dl', 'kj'] },
    { key: 'kamiRest', mode: KAMI, since: 6, copy: 'adv_tiers_v6', shape: 'stages', lands: ['mul', 'dl', 'kj'] },
    { key: 'lapPlain', since: 6, copy: 'adv_tiers_v6', shape: 'stages', lands: LANDS },
    { key: 'lapOni', since: 6, copy: 'adv_tiers_v6', shape: 'stages', lands: LANDS },
    { key: 'lapKami', since: 6, copy: 'adv_tiers_v6', shape: 'stages', lands: LANDS },
    { key: 'lapZkami', since: 6, copy: 'adv_tiers_v6', shape: 'stages', lands: LANDS },
    // 悪魔・宇宙・異次元と、その裏。6つとも置き場だけ（まだ遊べない。core の MODE_TABLE にも行が無い）
    { key: 'akuma', since: 7, copy: 'adv_tiers_v7', shape: 'stages', lands: LANDS },
    { key: 'uchu', since: 7, copy: 'adv_tiers_v7', shape: 'stages', lands: LANDS },
    { key: 'ijigen', since: 7, copy: 'adv_tiers_v7', shape: 'stages', lands: LANDS },
    { key: 'lapAkuma', since: 7, copy: 'adv_tiers_v7', shape: 'stages', lands: LANDS },
    { key: 'lapUchu', since: 7, copy: 'adv_tiers_v7', shape: 'stages', lands: LANDS },
    { key: 'lapIjigen', since: 7, copy: 'adv_tiers_v7', shape: 'stages', lands: LANDS }
  ].map(Object.freeze));
  const TIER_ORDER = ['ura', 'oni', 'speedOni', ...TIER_EXTRAS.map(x => x.key)];   // tiers の鍵の並び
  // 地図の遊び方が、その国で はじめて開く条件（画面の鍵の文も、ここから作る）。開いた後は、クリアした次のステージまで（tierOpen）。行の無い遊び方は、閉じている
  //   after 前の遊び方（null は はじめから開いている） ／ at そこの、このステージをクリアしたら
  //   reach クリアでなく「その次の面が開いたか」で見る（ちからだめしで飛びこえた分も入る）
  //   upto 条件を満たしたら、この遊び方でクリアした いちばん大きい面まで開く（満たすまでは、記録があっても閉じている） ／ all 条件を満たしたら、1面ずつでなく全部の面を開く ／ played 条件の前でも、1回でも終えた国は1面を開けておく（条件を足す前から遊んでいた国の面を閉じないため）
  const OPEN_RULES = {
    ura: { after: 'stage', at: URA_OPEN_AT - 1, reach: true },
    oni: { after: 'ura', at: ONI_OPEN_AT },
    [KAMI]: { after: 'oni', at: KAMI_OPEN_AT },
    [ZKAMI]: { after: KAMI, at: ZKAMI_OPEN_AT },
    [LAP2]: { after: 'ura', at: LAP2_OPEN_AT, all: true, played: true },
    lapPlain: { after: 'ura', at: LAP2_OPEN_AT, all: true },
    lapOni: { after: 'ura', at: LAP2_OPEN_AT, upto: 'oni' }   // 前の2つの後ろに置く（ハードのボスの回の知らせは、先の1件だけ）
  };
  // 対戦の上の強さ（記録の側。経験値の倍率・相手の速さ・見せ方は adventure-speed.js の UPPER）
  //   key 記録の場所 ／ after 開く条件の元（その強さで1回勝つと開く。null は、ふつうの記録 speed.rivals。null でない強さは、自分の勝ち負けの記録があれば、それだけでも開いている） ／ halfWins 経験値が半分になる、勝った回数
  const SPEED_TIERS = Object.freeze({
    oni: Object.freeze({ key: 'speedOni', after: null, halfWins: ONI_HALF_WINS }),
    kami: Object.freeze({ key: 'speedKami', after: 'oni', halfWins: ONI_HALF_WINS }),
    zettai: Object.freeze({ key: 'speedZettai', after: 'kami', halfWins: ONI_HALF_WINS })
  });
  // 開いた知らせ（rewards の unlock）を出す強さ。画面（adventure-app.js の UNLOCKS）が名前を知らない知らせを出すと、その回の演出が全部消える。
  // 強さを足す時は、画面に名前を足すのと同じコミットで、ここに足す
  const SPEED_TOLD = ['speedOni', 'speedKami', 'speedZettai'];
  const newLast = () => ({ land: 'pf', run: null, back: '', towerFails: 0 });
  // 並びの先頭が既定ではない。既定は newState にある
  const SETTINGS = {
    sound: ['off', 'low', 'mid'], motion: ['full', 'reduced'], sky: ['auto', 'day', 'night'],
    cpu: ['easy', 'normal', 'hard'], dailyLimit: [0, 3, 5, 10], breakMin: [0, 15, 20, 30],
    furigana: [true, false]
  };

  // クエストの定義はこの表だけ。
  //   cost は、終えるのに要る回数（1日の回数の上限と比べる。種類の違う遊びは足し、同じ遊びは大きい方で数える）
  //   can は、その日に達成できるか（x は {state, due, unlocks}）
  const QUESTS = [
    { id: 'stage2', text: 'ステージを 2つ クリアしよう', goal: 2, cost: { stage: 2 } },
    { id: 'first10', text: 'クリアした ぼうけんで いっぱつを 10回', goal: 10, cost: { stage: 3 } },
    { id: 'combo5', text: 'クリアした ぼうけんで いっぱつを 5回 つづけよう', goal: 5, cost: { stage: 1 } },
    { id: 'lands2', text: 'ちがう国を 2つ ぼうけんしよう', goal: 2, cost: { stage: 2 } },
    { id: 'star3', text: 'あたらしく ★3を 1つ とろう', goal: 1, cost: { stage: 1 }, can: x => hasStarToWin(x.state) },
    { id: 'review3', text: 'リベンジを 1回 せいこうさせよう', goal: 1, cost: { review: 1 }, can: x => x.due >= 3 },
    { id: 'speed1', text: '素数スピードで 1回 かとう', goal: 1, cost: { vs: 1 }, can: x => x.unlocks.speed },
    { id: 'tower1', text: 'むげんの塔を 1階 のぼろう', goal: 1, cost: { tower: 1 }, can: x => x.unlocks.tower }
  ];
  const questOf = id => QUESTS.find(q => q.id === id);

  /* ---------- ほかの部品 ---------- */
  // 読み込む順番に縛られないよう、呼ばれた時に探す（speed は state より後に読まれる）
  function part(given, globalName, file) {
    if (given) return given;
    if (root && root[globalName]) return root[globalName];
    if (typeof require === 'function') return require(file);
    throw new Error(file + ' が読み込まれていません');
  }
  const coreOf = deps => part(deps && deps.core, 'ADV_CORE', './adventure-core.js');
  const speedOf = deps => part(deps && deps.speed, 'ADV_SPEED', './adventure-speed.js');

  /* ---------- 小さな道具 ---------- */
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const extraOf = key => TIER_EXTRAS.find(x => x.key === key);
  // その遊び方の、その国の記録を置く鍵（tiers の中の名前）。置き場が無ければ null
  function slotOf(mode, land) {
    if ((own(TIER_LANDS, mode) || []).includes(land)) return mode;
    const row = TIER_EXTRAS.find(({ key, mode: user = key, shape, lands }) => shape === 'stages' && user === mode && lands.includes(land));
    return row ? row.key : null;
  }
  // 遊び方の表は core が持つ。呼ばれた時に、deps を通さずに読む（tierOpen・keeps などは deps を受けない口で、試験が渡す core には表が無い事がある）
  const modeRow = mode => own(coreOf().MODE_TABLE, mode);
  // その遊び方を遊べる国（「ふつう」と対戦の強さには無い）。置き場があり、core の表の lands にもある国だけ
  const tierLands = mode => (modeRow(mode) ? modeRow(mode).lands.filter(land => slotOf(mode, land) !== null) : []);
  const isTier = (mode, land) => tierLands(mode).includes(land);
  const keeps = (mode, what) => !modeRow(mode) || modeRow(mode)[what];   // 表に無い遊び方（塔・リベンジなど）は、どちらにも入れる
  // '__proto__' は代入すると項目でなく型の親が変わるので、名前として受けない
  const isKey = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && v !== '__proto__';
  const clone = v => JSON.parse(JSON.stringify(v));
  const amount = (v, max) => (typeof v === 'number' && v > 0 ? Math.min(Math.floor(v), max) : 0);

  /* ---------- 日付（その土地の YYYY-MM-DD。文字のまま前後を比べられる） ---------- */
  const pad = (n, w) => String(n).padStart(w, '0');
  const utcKey = ms => {
    const d = new Date(ms);
    return pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  };
  function dayKey(now, tz) {
    const ahead = typeof tz === 'number' ? tz : -new Date(now).getTimezoneOffset();
    return utcKey(now + ahead * 60000);
  }
  const dayMs = day => Date.parse(day + 'T00:00:00Z');
  const addDays = (day, n) => utcKey(dayMs(day) + n * DAY_MS);
  const dayDiff = (a, b) => Math.round((dayMs(a) - dayMs(b)) / DAY_MS);
  const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(dayMs(v)) && utcKey(dayMs(v)) === v;

  /* ---------- 形 ---------- */
  const newDay = () => ({ xp: 0, solved: 0, first: 0, plays: 0, ms: 0, reviewXp: 0, lands: [], quests: { ids: [], prog: {}, done: [], all: false } });

  function newState(now, saveId, deps) {
    const { STAGES } = coreOf(deps).RULES;
    const lands = {};
    for (const land of LANDS) {
      const stages = {};
      for (let s = 1; s <= STAGES; s++) stages[s] = { stars: 0, clears: 0, chest: 'none' };
      lands[land] = { open: 1, fails: 0, bossFails: 0, practiced: false, stages };
    }
    return {
      v: 1, saveId, createdAt: now, name: '', onboarded: false, xp: 0,
      lands,
      last: newLast(),
      tower: { floor: 1, best: 0 },
      rating: { pf: 1, mul: 1, dl: 1, kj: 1 },
      primes: {}, cards: {},
      marks: { horn: 0, tail: 0, spot: 0 },
      review: [], days: {},
      streak: { count: 0, last: '', tickets: 1, best: 0 },
      speed: { rivals: {}, soloBest: {} },
      stats: { pf: {}, mul: {}, dl: {}, kj: {} },
      settings: { sound: 'mid', motion: 'full', sky: 'auto', cpu: 'normal', dailyLimit: 0, breakMin: 20, furigana: true },
      applied: []
    };
  }

  // ハード・鬼の記録。newState には入れない: 最初のハード・鬼の出来事で作り、それまでは項目そのものが無い（読む時は tierStage などの口を通す）
  function newTiers(stageCount) {
    const out = { ura: {}, oni: {}, speedOni: {} };
    for (const tier of Object.keys(TIER_LANDS)) for (const land of TIER_LANDS[tier]) out[tier][land] = newStages(stageCount);
    return out;
  }
  function newStages(stageCount) {
    const stages = {};
    for (let s = 1; s <= stageCount; s++) stages[s] = { stars: 0, clears: 0, plays: 0 };
    return { stages };
  }
  // 「ある時だけの項目」の、空の作り方と遊んだ回数（row は TIER_EXTRAS の行）
  const EXTRA_SHAPES = {
    stages: {
      make: (row, stageCount) => Object.fromEntries(row.lands.map(land => [land, newStages(stageCount)])),
      plays: (row, mine) => row.lands.reduce((n, land) => n + Object.values(mine[land].stages).reduce((m, st) => m + st.plays, 0), 0)
    },
    duels: { make: () => ({}), plays: (row, list) => Object.values(list).reduce((n, r) => n + r.wins + r.losses, 0) }
  };
  const makeExtra = (row, stageCount) => EXTRA_SHAPES[row.shape].make(row, stageCount);
  // tiers に項目を足す所は、全部ここを通す。遊んだ順で並びが変わると、クラウド保存の指紋が変わる
  function withTier(tiers, key, value) {
    const all = { ...tiers, [key]: value };
    return Object.fromEntries(TIER_ORDER.filter(k => own(all, k) !== undefined).map(k => [k, all[k]]));
  }

  function validateState(obj, deps) {
    const bad = newer => ({ ok: false, state: null, fatal: !newer, newer, fixed: [] });
    if (!isObj(obj)) return bad(false);
    const v = own(obj, 'v');
    if (typeof v !== 'number' || !(v >= 1)) return bad(false);
    if (v > 1) return bad(true);
    const xp = own(obj, 'xp');
    if (typeof xp !== 'number' || Number.isNaN(xp)) return bad(false);

    const core = coreOf(deps);
    const { STAGES, D_MAX } = core.RULES;
    const fixed = [];
    // 合えばそのまま、合わなければ既定にして場所を控える
    const pick = (o, key, ok, dflt, where) => {
      const x = own(o, key);
      if (ok(x)) return x;
      fixed.push(where + key);
      return dflt;
    };
    const count = (o, key, dflt, where, max) => pick(o, key, x => isInt(x, 0, max || COUNT_MAX), dflt, where);
    const flag = (o, key, dflt, where) => pick(o, key, x => typeof x === 'boolean', dflt, where);
    const oneOf = (o, key, list, dflt, where) => pick(o, key, x => list.includes(x), dflt, where);
    // 後から足した項目。無いのは前の形の記録なので、直した物に数えず既定で埋める
    const added = (o, key, dflt, read) => (own(o, key) === undefined ? dflt : read());
    const child = (o, key, where) => pick(o, key, isObj, {}, where);
    // 名前つきの集まり。名前か中身の合わない物だけを外す（read が null を返したら外す）
    const table = (o, key, where, keyOk, read) => {
      const out = {};
      const src = child(o, key, where);
      for (const k of Object.keys(src)) {
        const at = where + key + '.' + k;
        const item = keyOk(k) && isObj(src[k]) ? read(src[k], at + '.') : null;
        if (item) out[k] = item; else fixed.push(at);
      }
      return out;
    };
    const rows = (o, key, where, read) => {
      const src = pick(o, key, Array.isArray, [], where);
      const out = src.map(read).filter(x => x !== null);
      if (out.length !== src.length) fixed.push(where + key);
      return out;
    };

    const base = newState(0, '', deps);
    const s = newState(count(obj, 'createdAt', 0, '', Number.MAX_SAFE_INTEGER), pick(obj, 'saveId', x => isKey(x, KEY_MAX), 'fixed', ''), deps);
    s.name = pick(obj, 'name', x => typeof x === 'string' && Array.from(x).length <= NAME_READ_MAX, '', '');
    s.onboarded = flag(obj, 'onboarded', false, '');
    s.xp = Math.floor(Math.min(Math.max(xp, 0), COUNT_MAX));
    if (s.xp !== xp) fixed.push('xp');

    const lands = child(obj, 'lands', '');
    for (const land of LANDS) {
      const at = 'lands.' + land + '.';
      const l = child(lands, land, 'lands.');
      const stages = child(l, 'stages', at);
      let reached = 1;
      for (let i = 1; i <= STAGES; i++) {
        const w = at + i + '.';
        const st = child(stages, String(i), at);
        s.lands[land].stages[i] = {
          stars: count(st, 'stars', 0, w, 3), clears: count(st, 'clears', 0, w), chest: oneOf(st, 'chest', CHEST, 'none', w)
        };
        if (s.lands[land].stages[i].clears > 0) reached = Math.min(STAGES, i + 1);
      }
      // open だけが壊れた時に、クリアした先が閉まらないようにする
      s.lands[land].open = Math.max(reached, pick(l, 'open', x => isInt(x, 1, STAGES), 1, at));
      for (const k of ['fails', 'bossFails']) s.lands[land][k] = added(l, k, 0, () => count(l, k, 0, at));
      s.lands[land].practiced = added(l, 'practiced', false, () => flag(l, 'practiced', false, at));
    }
    const last = child(obj, 'last', '');
    s.last.land = oneOf(last, 'land', LANDS, 'pf', 'last.');
    s.last.run = added(last, 'run', null, () => pick(last, 'run', x => x === null || isLastRun(x, STAGES), null, 'last.'));
    if (s.last.run) s.last.run = lastRun(s.last.run);
    s.last.back = added(last, 'back', '', () => oneOf(last, 'back', ['', ...LANDS], '', 'last.'));
    s.last.towerFails = added(last, 'towerFails', 0, () => count(last, 'towerFails', 0, 'last.'));
    const tower = child(obj, 'tower', '');
    s.tower = { floor: pick(tower, 'floor', x => isInt(x, 1, FLOOR_MAX), 1, 'tower.'), best: count(tower, 'best', 0, 'tower.', FLOOR_MAX) };
    s.tower.floor = Math.max(s.tower.floor, Math.min(s.tower.best + 1, FLOOR_MAX));
    const rating = child(obj, 'rating', '');
    for (const land of LANDS) s.rating[land] = pick(rating, land, x => typeof x === 'number' && x >= 1 && x <= D_MAX, 1, 'rating.');

    s.primes = table(obj, 'primes', '', k => isPrimeKey(k, core.isPrime), (p, w) => ({
      first: pick(p, 'first', isDay, '', w), count: count(p, 'count', 1, w), kira: flag(p, 'kira', false, w)
    }));
    // 知らない見出しの札は残す（ことわざのデータが後で変わっても記録を失わない）
    s.cards = table(obj, 'cards', '', k => isKey(k, KEY_MAX), (c, w) => ({
      seen: count(c, 'seen', 1, w), first: count(c, 'first', 0, w), lastDay: pick(c, 'lastDay', x => x === '' || isDay(x), '', w)
    }));
    const marks = child(obj, 'marks', '');
    for (const m of MARKS) s.marks[m] = count(marks, m, 0, 'marks.');

    const seenIds = new Set();
    s.review = rows(obj, 'review', '', r => {
      if (!isObj(r) || !LANDS.includes(r.land) || !isDay(r.due) || !isInt(r.step, 0, REVIEW_GAPS.length - 1)) return null;
      const q = readQuestion(core, r.land, r.q);
      if (!q || q.id !== r.id || seenIds.has(q.id)) return null;
      seenIds.add(q.id);
      return { id: q.id, land: r.land, d: q.q.d, q: q.q, due: r.due, step: r.step, ...hardMark(own(r, 'tier') === 'ura') };   // 知らない印は、印なしと同じ
    }).slice(-REVIEW_MAX);

    s.days = table(obj, 'days', '', isDay, (d, w) => {
      const qs = child(d, 'quests', w), qw = w + 'quests.';
      const words = (o, key, where) => rows(o, key, where, x => (isKey(x, KEY_MAX) ? x : null));
      const prog = {};
      const src = child(qs, 'prog', qw);
      for (const k of Object.keys(src)) if (isKey(k, KEY_MAX)) prog[k] = count(src, k, 0, qw + 'prog.');
      return {
        xp: count(d, 'xp', 0, w), solved: count(d, 'solved', 0, w), first: count(d, 'first', 0, w), plays: count(d, 'plays', 0, w), ms: count(d, 'ms', 0, w),
        reviewXp: added(d, 'reviewXp', 0, () => count(d, 'reviewXp', 0, w)),
        lands: rows(d, 'lands', w, x => (LANDS.includes(x) ? x : null)),
        quests: { ids: words(qs, 'ids', qw), prog, done: words(qs, 'done', qw), all: flag(qs, 'all', false, qw) }
      };
    });

    const streak = child(obj, 'streak', '');
    s.streak = {
      count: count(streak, 'count', 0, 'streak.'), last: pick(streak, 'last', x => x === '' || isDay(x), '', 'streak.'),
      tickets: count(streak, 'tickets', 1, 'streak.', TICKET_MAX), best: count(streak, 'best', 0, 'streak.')
    };
    const speed = child(obj, 'speed', '');
    s.speed.rivals = table(speed, 'rivals', 'speed.', k => isIndexKey(k, 0, RIVAL_COUNT - 1), (r, w) => {
      const beat = added(r, 'beat', null, () => oneOf(r, 'beat', STRENGTHS, null, w));
      return { wins: count(r, 'wins', 0, w), losses: count(r, 'losses', 0, w), stars: count(r, 'stars', 0, w, 3), ...(beat && { beat }) };
    });
    const solo = child(speed, 'soloBest', 'speed.');
    for (const k of Object.keys(solo)) {
      if (isIndexKey(k, 1, SOLO_LEVELS)) s.speed.soloBest[k] = count(solo, k, 0, 'speed.soloBest.');
      else fixed.push('speed.soloBest.' + k);
    }
    const stats = child(obj, 'stats', '');
    for (const land of LANDS) {
      s.stats[land] = table(stats, land, 'stats.', k => isIndexKey(k, 1, D_MAX), (c, w) => {
        const n = count(c, 'n', 0, w);
        return { n, first: Math.min(n, count(c, 'first', 0, w)) };
      });
    }
    const settings = child(obj, 'settings', '');
    for (const k of Object.keys(SETTINGS)) {
      const read = () => oneOf(settings, k, SETTINGS[k], base.settings[k], 'settings.');
      s.settings[k] = k === 'furigana' ? added(settings, k, base.settings[k], read) : read();
    }
    s.applied = rows(obj, 'applied', '', x => (isKey(x, EID_MAX) ? x : null)).slice(-APPLIED_MAX);
    // ある時だけ読む。中の足りない項目は、直した物に数えず既定で埋める
    if (isObj(own(obj, 'tiers'))) {
      s.tiers = newTiers(STAGES);
      const inner = (o, key, where) => added(o, key, {}, () => child(o, key, where));
      const readTier = (tier, landList) => {
        const lands = inner(obj.tiers, tier, 'tiers.');
        for (const land of landList) {
          const at = `tiers.${tier}.${land}.`, stages = inner(inner(lands, land, `tiers.${tier}.`), 'stages', at);
          for (let i = 1; i <= STAGES; i++) {
            const st = inner(stages, String(i), at), w = at + i + '.', num = (k, max) => added(st, k, 0, () => count(st, k, 0, w, max));
            s.tiers[tier][land].stages[i] = { stars: num('stars', 3), clears: num('clears'), plays: num('plays') };
          }
        }
      };
      for (const tier of Object.keys(TIER_LANDS)) readTier(tier, TIER_LANDS[tier]);
      const readDuels = key => table(obj.tiers, key, 'tiers.', k => isIndexKey(k, 0, RIVAL_COUNT - 1), (r, w) => {
        const num = k => added(r, k, 0, () => count(r, k, 0, w));
        return { wins: num('wins'), losses: num('losses') };
      });
      if (own(obj.tiers, 'speedOni') !== undefined) s.tiers.speedOni = readDuels('speedOni');
      // 形がまるごと合わない時は、項目を作らない（空で埋めると、控えから戻せなくなる）
      for (const row of TIER_EXTRAS) {
        const { key, shape, lands } = row, src = own(obj.tiers, key);
        if (src === undefined) continue;
        if (!isObj(src)) fixed.push('tiers.' + key);
        else if (shape === 'stages') {
          s.tiers = withTier(s.tiers, key, makeExtra(row, STAGES));
          readTier(key, lands);
        } else {
          const list = readDuels(key);
          if (Object.keys(list).length) s.tiers = withTier(s.tiers, key, list);
        }
      }
    } else if (own(obj, 'tiers') !== undefined) fixed.push('tiers');
    return { ok: true, state: s, fatal: false, newer: false, fixed };
  }

  // 前の版の窓は、知らない tiers を捨てて保存する。自分の持つ tiers を、同じ記録の続きにだけ戻す（混ぜない。やり直し・入れかえの後は saveId か経験値で外れる）
  // tiers はあって「ある時だけの項目」が無い物（その項目を知らない版が保存した物）には、同じ条件で、無い項目だけを戻す
  function keepTiers(incoming, mine) {
    if (!isObj(incoming) || !isObj(mine) || !isObj(own(mine, 'tiers')) || incoming.saveId !== mine.saveId || !(incoming.xp >= mine.xp)) return incoming;
    return own(incoming, 'tiers') === undefined ? { ...incoming, tiers: clone(mine.tiers) } : fillExtras(incoming, mine, TIER_EXTRAS);
  }
  const hasExtra = (s, key) => isObj(own(s, 'tiers')) && own(s.tiers, key) !== undefined;
  // rows の項目のうち、s に無くて from にある物を写す。写す物が無ければ s のまま
  function fillExtras(s, from, rows) {
    const lost = rows.filter(({ key }) => isObj(own(s, 'tiers')) && !hasExtra(s, key) && hasExtra(from, key));
    return lost.length ? { ...s, tiers: lost.reduce((tiers, { key }) => withTier(tiers, key, clone(from.tiers[key])), s.tiers) } : s;
  }
  // 残っている物 list から戻す。1段目は、tiers ごと無い時に、keepTiers で戻せる物のうち経験値がいちばん多い物（同じなら前にある物）
  // 2段目は「ある時だけの項目」を1つずつ見て、無い物だけを戻す。経験値が同じ時は、その項目を多く遊んだ物（勝てなかった回は、経験値が増えないため）
  function restoreTiers(state, list) {
    const best = (s, fits, tie) => list.filter(o => o && keepTiers(s, o) !== s && fits(o)).sort((a, b) => b.xp - a.xp || tie(b) - tie(a))[0];
    const whole = own(state, 'tiers') === undefined && best(state, () => true, () => 0);
    return TIER_EXTRAS.reduce((s, row) => {
      if (own(s, 'tiers') === undefined || hasExtra(s, row.key)) return s;
      const from = best(s, o => hasExtra(o, row.key), o => EXTRA_SHAPES[row.shape].plays(row, o.tiers[row.key]));
      return from ? fillExtras(s, from, [row]) : s;
    }, whole ? keepTiers(state, whole) : state);
  }
  // 番号 shape の版が書いたクラウドの記録 state に、その版が知らない項目を mine から載せる（無いのは「やっていない」でなく「知らない」ため）
  // その版が知っている項目が無いのは、保護者が選んだ結果などなので、載せない
  function carryTiers(state, mine, shape, deps) {
    const rows = TIER_EXTRAS.filter(({ key, since }) => shape < since && hasExtra(mine, key) && !hasExtra(state, key));
    if (!rows.length) return state;
    return fillExtras(isObj(own(state, 'tiers')) ? state : { ...state, tiers: newTiers(coreOf(deps).RULES.STAGES) }, mine, rows);
  }

  // 直前に終えた回。国とステージは、地図の上の遊びだけにある
  const lastRun = ({ mode, land, stage, cleared }) => (['stage', 'trial'].includes(mode) ? { mode, land, stage, cleared } : { mode, cleared });
  const isLastRun = (r, stages) => isObj(r) && RUN_MODES.includes(r.mode) && typeof r.cleared === 'boolean'
    && (!['stage', 'trial'].includes(r.mode) || (LANDS.includes(r.land) && isInt(r.stage, 1, stages)));

  const isIndexKey = (k, lo, hi) => /^\d{1,2}$/.test(k) && String(Number(k)) === k && isInt(Number(k), lo, hi);
  const isPrimeKey = (k, isPrime) => /^[1-9]\d{0,2}$/.test(k) && Number(k) <= PRIME_MAX && isPrime(Number(k));

  /* ---------- リベンジ ---------- */
  // 問題の形を確かめ、残す中身と番号にする。合わなければ null
  function readQuestion(core, land, q) {
    if (!isObj(q) || q.land !== land || !isInt(q.d, 1, core.RULES.D_MAX)) return null;
    const usable = {
      pf: () => isInt(q.n, 2, COUNT_MAX),
      kj: () => isKey(q.t, KEY_MAX) && isKey(q.form, KEY_MAX),
      mul: () => isWhole(q), dl: () => isWhole(q)
    }[land];
    if (!usable()) return null;
    const ref = core.questionRef(q);
    return JSON.stringify(ref).length > QUESTION_CHARS_MAX ? null : { id: core.questionKey(ref), q: clone(ref) };
  }
  // かけ算・分配法則は作り直さずそのまま出すので、画面が使う項目がそろっている物だけ残す
  const isWhole = q => isKey(q.prompt, QUESTION_CHARS_MAX) && Number.isInteger(q.answer) && typeof q.hint === 'string'
    && Array.isArray(q.explain) && q.explain.every(x => typeof x === 'string');

  // ハードでまちがえた印。リベンジで答えても ちから を動かさない
  const hardMark = on => (on ? { tier: 'ura' } : {});
  function putReview(s, land, question, today, hard) {
    s.review = s.review.filter(r => r.id !== question.id);
    s.review.push({ id: question.id, land, d: question.q.d, q: question.q, due: addDays(today, REVIEW_GAPS[0]), step: 0, ...hardMark(hard) });
    if (s.review.length > REVIEW_MAX) s.review = s.review.slice(-REVIEW_MAX);   // 前にある物ほど古い
  }

  function stepReview(s, id, today, rewards) {
    const item = s.review.find(r => r.id === id);
    if (!item || item.due > today) return;   // ほかのタブで先に進めた分を、同じ日に2段進めない
    if (item.step === REVIEW_GAPS.length - 1) {
      s.review = s.review.filter(r => r !== item);
      rewards.push({ type: 'graduate', id });
      return;
    }
    item.step += 1;
    item.due = addDays(today, REVIEW_GAPS[item.step]);
  }

  /* ---------- 日の切り替え（applyEvent と summary の両方がこれを通る＝画面と記録のクエストがずれない） ---------- */
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }
  const hasStarToWin = s => LANDS.some(land => Object.values(s.lands[land].stages).some(st => st.stars < 3));

  function playsNeeded(quests) {
    const most = {};
    for (const q of quests) for (const k of Object.keys(q.cost)) most[k] = Math.max(most[k] || 0, q.cost[k]);
    return Object.values(most).reduce((a, b) => a + b, 0);
  }
  function pickQuests(s, today, core) {
    const x = { state: s, due: dueOn(s, today).length, unlocks: unlocksOf(core, s.xp) };
    const limit = s.settings.dailyLimit || Infinity;
    const order = QUESTS.filter(q => !q.can || q.can(x))
      .map(q => ({ q, at: hash(today + ':' + q.id) })).sort((a, b) => a.at - b.at || (a.q.id < b.q.id ? -1 : 1));
    const chosen = [];
    for (const { q } of order) if (chosen.length < QUESTS_A_DAY && playsNeeded([...chosen, q]) <= limit) chosen.push(q);
    return chosen.map(q => q.id);
  }

  function rollDay(s, today, core) {
    if (!own(s.days, today)) s.days[today] = newDay();
    // 時計がずれている時に消しすぎないよう、日付の遠さでなく件数で片づける
    const others = Object.keys(s.days).filter(k => k !== today).sort();
    for (const k of others.slice(0, Math.max(0, others.length + 1 - DAYS_KEEP))) delete s.days[k];
    const quests = s.days[today].quests;
    if (quests.ids.length !== QUESTS_A_DAY || !quests.ids.every(questOf)) s.days[today].quests = { ids: pickQuests(s, today, core), prog: {}, done: [], all: false };
  }

  /* ---------- レベルで決まる物（core の答えの形に触るのは、この区画だけ） ---------- */
  const LEVEL_UNLOCKS = ['speed', 'trial', 'tower', 'solo'];
  const levelOf = (core, xp) => core.levelFromXp(xp).level;
  function unlocksOf(core, xp) {
    const open = { speed: false, trial: false, tower: false, solo: false };
    for (let l = levelOf(core, xp); l >= 1; l--) for (const what of core.unlocksAt(l)) if (LEVEL_UNLOCKS.includes(what)) open[what] = true;
    return open;
  }
  function levelRewards(core, before, after) {
    const from = levelOf(core, before), to = levelOf(core, after);
    if (to <= from) return [];
    const out = [{ type: 'levelup', from, to }];
    const title = core.titleFor(to), form = core.companionFormFor(to), oldForm = core.companionFormFor(from);
    if (title.no !== core.titleFor(from).no) out.push({ type: 'title', no: title.no });
    if (form !== oldForm) out.push({ type: 'evolve', from: oldForm, to: form });
    for (let l = from + 1; l <= to; l++) for (const what of core.unlocksAt(l)) if (LEVEL_UNLOCKS.includes(what)) out.push({ type: 'unlock', what });
    return out;
  }

  /* ---------- 出来事の中で使う共通の動き（c は {s, day, today, rewards, core, deps, perks, ended}） ---------- */
  function gainXp(c, n) {
    c.s.xp = Math.min(c.s.xp + n, COUNT_MAX);
    c.day.xp += n;
  }
  // 相棒のちから（xpMul）を掛ける。クリアした回の経験値は core で済んでいるので通さない
  const boosted = (c, n) => c.core.withPerk(n, c.perks.xpMul);
  function giveXp(c, n) {
    if (n <= 0) return;
    gainXp(c, n);
    c.rewards.push({ type: 'xp', n });
  }
  // クエストの進み。達成は1度だけ
  function quest(c, id, value) {
    const qs = c.day.quests;
    if (value <= 0 || !qs.ids.includes(id) || qs.done.includes(id)) return;
    const { goal } = questOf(id);
    qs.prog[id] = Math.min(goal, Math.max(qs.prog[id] || 0, value));
    if (qs.prog[id] < goal) return;
    qs.done.push(id);
    const xp = boosted(c, QUEST_XP);
    gainXp(c, xp);
    c.rewards.push({ type: 'quest', id, xp });
    if (!qs.all && qs.ids.every(x => qs.done.includes(x))) {
      qs.all = true;
      const all = boosted(c, QUEST_ALL_XP);
      gainXp(c, all);
      c.rewards.push({ type: 'questAll', xp: all });
    }
  }
  const questAdd = (c, id, n = 1) => quest(c, id, (c.day.quests.prog[id] || 0) + n);
  // 解けた中身で進むクエスト。クリアした回の終わりだけが呼ぶ（クリアしなくても進むと、経験値の抜け道になる）
  function questRun(c, { first, comboMax, review }) {
    questAdd(c, 'first10', first);
    quest(c, 'combo5', comboMax);
    if (review) questAdd(c, 'review3');
  }

  // 今日の分を数えたらどうなるか。今日の分が済んでいれば null
  function streakPlan(st, today) {
    if (!st.last) return { count: 1, ticketUsed: 0, restart: false };
    const gap = dayDiff(today, st.last);
    if (gap <= 0) return null;
    const missed = gap - 1;
    if (missed <= st.tickets) return { count: st.count + 1, ticketUsed: missed, restart: false };
    return { count: 1, ticketUsed: 0, restart: st.count > 0 };   // 足りない時は券を減らさない
  }
  function countStreak(c) {
    const st = c.s.streak;
    // 先へ進んでいた時計が戻された後、連続日数が先の日付に縛られないようにする。直すのは遊びを終えた時だけ
    // （時計がずれている間に設定を変えただけで last が動くと、時計を直した時に連続が切れる）
    if (st.last && dayDiff(st.last, c.today) >= 2) st.last = c.today;
    const plan = streakPlan(st, c.today);
    if (!plan) return;
    st.tickets -= plan.ticketUsed;
    st.count = plan.count;
    st.last = c.today;
    st.best = Math.max(st.best, st.count);
    const ticketGained = st.count % TICKET_EVERY === 0 && st.tickets < TICKET_MAX;
    if (ticketGained) st.tickets += 1;
    c.rewards.push({
      type: 'streak', count: st.count, milestone: MILESTONES.includes(st.count) ? st.count : 0,
      ticketUsed: plan.ticketUsed, ticketGained, restart: plan.restart
    });
  }
  // ハード・鬼の回は、塔のはじめの階を動かさない（ended を立てない）
  function endPlay(c, ev, tier) {
    c.ended = !tier;
    c.day.plays += 1;
    c.day.ms += amount(ev.ms, RUN_MS_MAX);
    // 時計が大きく進んだ後に戻された時、リベンジが先の日付に縛られないようにする。直すのは遊びを終えた時だけ（countStreak と同じ理由）
    const latest = addDays(c.today, REVIEW_GAPS[REVIEW_GAPS.length - 1]);
    for (const r of c.s.review) if (r.due > latest) r.due = latest;
  }
  // 塔のはじめの階を、ちからに合う階まで引き上げる
  function liftTower(s, core) {
    const mean = LANDS.reduce((sum, land) => sum + s.rating[land], 0) / LANDS.length;
    s.tower.floor = Math.max(s.tower.floor, core.towerStartFloor(mean));
  }

  /* ---------- 出来事（形が合わなければ false を返し、何も変えない） ---------- */
  const HANDLERS = {
    answer(c, ev) {
      const { s, day, rewards } = c;
      const land = ev.land, first = ev.solvedBy === 'first', shown = ev.solvedBy === 'shown', review = ev.mode === 'review';
      const tier = isTier(ev.mode, land), record = keeps(ev.mode, 'record');
      if (!(tier || ANSWER_MODES.includes(ev.mode)) || !LANDS.includes(land) || !isInt(ev.d, 1, c.core.RULES.D_MAX) || !SOLVED.includes(ev.solvedBy)) return false;
      const question = record ? readQuestion(c.core, land, ev.q) : null;   // 記録に入れない遊び方は、問題の形を見ない
      if (record && !question && (review || !first)) return false;

      const hard = ev.mode === 'ura' || (review && s.review.some(r => r.id === question.id && r.tier === 'ura'));
      day.solved += 1;
      if (first) day.first += 1;
      if (record) {   // 鬼と神は、いちばん上の段よりむずかしい。段の成績に混ぜない
        const stat = own(s.stats[land], ev.d) || (s.stats[land][ev.d] = { n: 0, first: 0 });
        stat.n += 1;
        if (first) stat.first += 1;
      }
      if (ev.mode !== 'chest' && !tier && !hard) s.rating[land] = c.core.updateRating(s.rating[land], first, ev.d);

      if (!first && record) putReview(s, land, question, c.today, hard);
      else if (first && review) stepReview(s, question.id, c.today, rewards);
      if (!shown && keeps(ev.mode, 'zukan')) {   // 解き方を見せて次へ進んだ問題では、図鑑も印も進めない
        takePrimes(c, ev);
        const marks = isObj(ev.marks) ? ev.marks : {};
        for (const m of MARKS) if (marks[m]) {
          s.marks[m] += 1;
          if (s.marks[m] === SECRET_AT) rewards.push({ type: 'secret', mark: m });
        }
        if (isKey(ev.card, KEY_MAX)) takeCard(c, ev.card, first);
      }
      return true;
    },

    runEnd(c, ev) {
      const { s, day, rewards } = c;
      const mode = ev.mode, onMap = mode === 'stage' || mode === 'trial', cleared = ev.cleared === true;
      if (isTier(mode, ev.land)) return endTier(c, ev, cleared);
      if (!RUN_MODES.includes(mode)) return false;
      if (onMap && !(LANDS.includes(ev.land) && isInt(ev.stage, 1, c.core.RULES.STAGES))) return false;
      if (mode === 'tower' && !isInt(ev.floor, 1, FLOOR_MAX)) return false;

      endPlay(c, ev);
      const { BOSS_STAGE, REVIEW_QUESTIONS, REVIEW_XP_RUNS_PER_DAY } = c.core.RULES;
      const xp = xpTotal(ev), first = amount(ev.firstCount, COUNT_MAX), review = mode === 'review';
      const counts = cleared && (!review || (xp > 0 && first >= REVIEW_QUESTIONS && day.reviewXp < REVIEW_XP_RUNS_PER_DAY));
      if (counts) giveXp(c, xp);
      if (counts && review) day.reviewXp += 1;
      if (onMap) {
        s.last.land = ev.land;
        // 全部まちがえても経験値が入らないよう、クリアした国だけを数える
        if (cleared && !day.lands.includes(ev.land)) day.lands.push(ev.land);
        countFails(s.lands[ev.land], mode === 'stage' ? BOSS_STAGE - ev.stage : null, cleared, isStepBack(s, ev, c.core.RULES));
      }
      if (mode === 'tower') s.last.towerFails = cleared ? 0 : Math.min(s.last.towerFails + 1, COUNT_MAX);
      s.last.run = lastRun({ mode, land: ev.land, stage: ev.stage, cleared });
      if (onMap) keepBack(s, ev.land, cleared, c.core.RULES);
      if (mode === 'stage' && cleared) clearStage(c, ev);
      if (mode === 'trial' && cleared) openStage(c, ev.land, ev.stage);
      if (mode === 'tower' && cleared) {
        const reached = Math.min(ev.floor + (isInt(ev.climb, 1, c.perks.towerSkip) ? ev.climb : 1), FLOOR_MAX);
        const floor = Math.max(s.tower.floor, reached);
        s.tower.best = Math.max(s.tower.best, reached - 1);   // とびのぼりで通りこした階も、のぼった階に数える
        if (floor > s.tower.floor) rewards.push({ type: 'towerUp', floor, best: s.tower.best });
        s.tower.floor = floor;
        questAdd(c, 'tower1');
      }
      countStreak(c);
      if (onMap && cleared) quest(c, 'lands2', day.lands.length);
      if (counts) questRun(c, { first, comboMax: amount(ev.comboMax, COUNT_MAX), review });
      return true;
    },

    speedEnd(c, ev) {
      const { s, rewards } = c;
      if (!isInt(ev.shards, 0, EVENT_XP_MAX)) return false;
      const xpOf = more => amount(speedOf(c.deps).speedXp({ mode: ev.mode, shards: ev.shards, ...more }), EVENT_XP_MAX);
      if (ev.mode === 'solo') {
        if (!isInt(ev.level, 1, SOLO_LEVELS)) return false;
        giveXp(c, boosted(c, xpOf({})));
        s.speed.soloBest[ev.level] = Math.max(own(s.speed.soloBest, ev.level) || 0, ev.shards);
        endPlay(c, ev);
        countStreak(c);
        return true;
      }
      if (ev.mode !== 'vs' || !isInt(ev.rival, 0, RIVAL_COUNT - 1)) return false;
      const won = ev.won === true;
      if (own(SPEED_TIERS, ev.strength)) return endSpeedTier(c, ev, won, xpOf);
      const rival = own(s.speed.rivals, ev.rival) || (s.speed.rivals[ev.rival] = { wins: 0, losses: 0, stars: 0 });
      const firstWin = won && rival.wins === 0, locked = lockedAfter(s, null, ev.rival);
      endPlay(c, ev);
      giveXp(c, boosted(c, xpOf({ rival: ev.rival, won, firstWin, replayHalf: rival.stars === 3 })));
      if (won) {
        rival.wins += 1;
        rival.stars = Math.max(rival.stars, amount(ev.stars, 3));
        if (STRENGTHS.indexOf(ev.strength) > STRENGTHS.indexOf(rival.beat)) rival.beat = ev.strength;
      } else rival.losses += 1;
      if (firstWin && ev.rival + 1 < RIVAL_COUNT) rewards.push({ type: 'unlock', what: 'rival', rival: ev.rival + 1 });
      tellSpeedTier(c, locked, ev.rival);
      countStreak(c);
      if (won) questAdd(c, 'speed1');
      return true;
    },

    chest(c, ev) {
      if (!LANDS.includes(ev.land) || !isInt(ev.stage, 1, c.core.RULES.STAGES)) return false;
      const stage = c.s.lands[ev.land].stages[ev.stage];
      if (stage.chest !== 'ready') return false;
      stage.chest = 'done';
      if (ev.solved === true) {
        giveXp(c, xpTotal(ev));
        questRun(c, { first: 1, comboMax: 1 });
      }
      return true;
    },

    settings(c, ev) {
      if (!isObj(ev.patch)) return false;
      const keys = Object.keys(SETTINGS).filter(k => SETTINGS[k].includes(own(ev.patch, k)));
      for (const k of keys) c.s.settings[k] = ev.patch[k];
      return keys.length > 0;
    },

    profile(c, ev) {
      const hasName = typeof ev.name === 'string', hasFlag = typeof ev.onboarded === 'boolean';
      if (hasName) c.s.name = Array.from(ev.name.trim()).slice(0, NAME_MAX).join('');
      if (hasFlag) c.s.onboarded = ev.onboarded;
      return hasName || hasFlag;
    }
  };

  const xpTotal = ev => amount(isObj(ev.xp) ? ev.xp.total : 0, EVENT_XP_MAX);
  function takePrimes(c, ev) {
    const { s, today, rewards } = c;
    const list = (Array.isArray(ev.primes) ? ev.primes : []).filter(p => isInt(p, 2, PRIME_MAX) && c.core.isPrime(p));
    for (const p of list) {
      if (!own(s.primes, p)) {
        s.primes[p] = { first: today, count: 0, kira: false };
        rewards.push({ type: 'zukan', kind: 'prime', key: p });
      }
      s.primes[p].count += 1;
      if (ev.kira === true && !s.primes[p].kira) {
        s.primes[p].kira = true;
        rewards.push({ type: 'kira', p });
      }
    }
  }
  function takeCard(c, t, first) {
    const { s, today, rewards } = c;
    if (!own(s.cards, t)) {
      s.cards[t] = { seen: 0, first: 0, lastDay: '' };
      rewards.push({ type: 'zukan', kind: 'card', key: t });
    }
    const card = s.cards[t];
    card.seen += 1;
    if (card.lastDay > today) card.lastDay = today;   // 時計を進めて遊んだ分。上げずに今日へ直す
    if (first && card.lastDay < today) {
      card.first += 1;
      card.lastDay = today;
    }
  }
  // 同じ国の手前のステージへの回り道か。クリアしても、行き止まりのステージに届いた事にはならないので、つまずきの数を残す
  const isStepBack = (s, { mode, land, stage }, rules) => mode === 'stage' && s.last.back === land && stage < targetIn(s.lands[land], land, rules).stage;
  // 行き止まりになった国を覚え、どこかを1つクリアしたら、そこへ戻る
  function keepBack(s, land, cleared, rules) {
    if (isDeadEnd(s, land, rules) && missedLast(s, targetIn(s.lands[land], land, rules))) s.last.back = land;
    if (!cleared || !s.last.back) return;
    s.last.land = s.last.back;
    s.last.back = '';
  }
  // back はボスの何手前か（ボスは 0・ちからだめしは null）
  function countFails(l, back, cleared, stepBack) {
    if (cleared) {
      if (!stepBack) l.fails = 0;
      if (back === 0) Object.assign(l, { bossFails: 0, practiced: false });
      else if (l.bossFails > 0 && PRACTICE_BACK.includes(back)) l.practiced = true;
      return;
    }
    if (back === 0) l.bossFails = Math.min(l.bossFails + 1, COUNT_MAX);
    else l.fails = Math.min(l.fails + 1, COUNT_MAX);
  }
  function openStage(c, land, stage) {
    const l = c.s.lands[land];
    if (stage <= l.open) return;
    l.open = stage;
    c.rewards.push({ type: 'unlock', what: 'stage', land, stage });
  }
  function clearStage(c, ev) {
    const { land, stage } = ev;
    const st = c.s.lands[land].stages[stage];
    const stars = Math.max(1, amount(ev.stars, 3));   // クリアは必ず★1から
    const newThree = stars === 3 && st.stars < 3;
    st.clears += 1;
    st.stars = Math.max(st.stars, stars);
    c.rewards.push({ type: 'stars', land, stage, stars, best: st.stars });
    if (newThree && st.chest === 'none') {
      st.chest = 'ready';
      c.rewards.push({ type: 'chestReady', land, stage });
    }
    const before = opensAfter(c.s, 'stage', land);
    openStage(c, land, Math.min(stage + 1, c.core.RULES.STAGES));
    tellOpened(c, before, land);   // ちからだめしで開いた時は、知らせを出さない（地図では開いている）
    questAdd(c, 'stage2');
    if (newThree) questAdd(c, 'star3');
  }

  /* ---------- ハード・鬼ハード（ふつうの進み・次の行き先・塔・ちから・相手の札には触らない） ---------- */
  function tiersOf(c) {
    return c.s.tiers || (c.s.tiers = newTiers(c.core.RULES.STAGES));
  }
  function tierIn(c, key) {
    const tiers = tiersOf(c), extra = extraOf(key);
    if (extra && !hasExtra(c.s, key)) c.s.tiers = withTier(tiers, key, makeExtra(extra, c.core.RULES.STAGES));
    return c.s.tiers[key];
  }
  function endTier(c, ev, cleared) {
    const { s, day, rewards } = c, { mode: tier, land, stage } = ev;
    if (!isInt(stage, 1, c.core.RULES.STAGES)) return false;
    endPlay(c, ev, true);
    const st = tierIn(c, slotOf(tier, land))[land].stages[stage];
    st.plays += 1;
    if (cleared) {
      giveXp(c, xpTotal(ev));
      if (!day.lands.includes(land)) day.lands.push(land);
      const stars = Math.max(1, amount(ev.stars, 3)), newThree = stars === 3 && st.stars < 3;
      const open = tierOpen(s, tier, land), before = opensAfter(s, tier, land);
      st.clears += 1;
      st.stars = Math.max(st.stars, stars);
      rewards.push({ type: 'stars', tier, land, stage, stars, best: st.stars });
      const next = tierOpen(s, tier, land);
      if (next > open) rewards.push({ type: 'unlock', what: `${tier}Stage`, land, stage: next });
      tellOpened(c, before, land);
      questAdd(c, 'stage2');
      if (newThree) questAdd(c, 'star3');
    }
    countStreak(c);
    if (cleared) {
      quest(c, 'lands2', day.lands.length);
      questRun(c, { first: amount(ev.firstCount, COUNT_MAX), comboMax: amount(ev.comboMax, COUNT_MAX) });
    }
    return true;
  }
  // 対戦の上の強さ（鬼・神・絶対神）の終わり
  function endSpeedTier(c, ev, won, xpOf) {
    const { rival, strength } = ev, { key, halfWins } = SPEED_TIERS[strength];
    const list = tierIn(c, key), rec = own(list, rival) || (list[rival] = { wins: 0, losses: 0 }), firstWin = won && rec.wins === 0, locked = lockedAfter(c.s, strength, rival);
    endPlay(c, ev, true);
    giveXp(c, boosted(c, xpOf({ rival, won, firstWin, replayHalf: rec.wins >= halfWins, strength })));
    if (won) rec.wins += 1; else rec.losses += 1;
    tellSpeedTier(c, locked, rival);
    countStreak(c);
    if (won) questAdd(c, 'speed1');
    return true;
  }

  // 強さ from（null はふつう）の次の強さのうち、その相手では まだ閉じている物。勝ち負けを足す前に取っておき、足した後に開いていれば知らせる
  const lockedAfter = (state, from, rival) => Object.keys(SPEED_TIERS).filter(k => SPEED_TIERS[k].after === from && !speedTierOf(state, k, rival).open);
  function tellSpeedTier(c, locked, rival) {
    for (const k of locked) if (speedTierOf(c.s, k, rival).open && SPEED_TOLD.includes(SPEED_TIERS[k].key)) c.rewards.push({ type: 'unlock', what: SPEED_TIERS[k].key, rival });
  }

  // ハード・鬼・神の記録を読む口。tiers や kami の無い記録では、まだ何もしていない値を返す
  function stagesIn(state, tier, land) {
    const slot = isTier(tier, land) ? slotOf(tier, land) : null;
    return slot && state.tiers && state.tiers[slot] ? state.tiers[slot][land].stages : {};
  }
  function tierStage(state, tier, land, stage) {
    const st = own(stagesIn(state, tier, land), stage);
    return st ? { ...st } : { stars: 0, clears: 0, plays: 0 };
  }
  // 置き場 key（TIER_EXTRAS の鍵）の、全部の国の全部のステージ。まだ遊べない遊び方の分も読む（tierStage は、遊べない所では 0 を返す）。食い違いの窓が使う
  // クラウドの記録を、形を直す前に渡される事がある。欠けた国・合わない中身は、まだ何もしていない値で読む
  function heldStages(state, key) {
    const row = extraOf(key), obj = v => (isObj(v) ? v : {}), num = v => (isInt(v, 0, COUNT_MAX) ? v : 0);
    if (!row || row.shape !== 'stages') return [];
    const held = obj(own(obj(own(obj(state), 'tiers')), key));
    return row.lands.flatMap(land => Object.values(obj(obj(own(held, land)).stages))).map(obj).map(({ stars, clears, plays }) => ({ stars: num(stars), clears: num(clears), plays: num(plays) }));
  }
  // クリアしたいちばん大きい番号（まだなら 0）
  function tierTop(state, tier, land) {
    const stages = stagesIn(state, tier, land);
    return Math.max(0, ...Object.keys(stages).filter(i => stages[i].clears > 0).map(Number));
  }
  function firstOpen(state, tier, land) {
    const rule = own(OPEN_RULES, tier);
    if (!rule || rule.after === null) return Boolean(rule);
    return rule.reach ? state.lands[land].open > rule.at : tierTop(state, rule.after, land) >= rule.at;
  }
  // 開く条件を、画面の文のために渡す
  function openRule(tier) {
    const rule = own(OPEN_RULES, tier);
    return rule ? { after: rule.after, at: rule.at, ...(rule.all ? { all: true } : {}), ...(rule.upto ? { upto: rule.upto } : {}) } : null;
  }
  // 閉じている面を開けるために、次にクリアする所 {mode 遊び方, stage 面}（もう開いていれば null）。鍵の文は、どれもここから作る
  function openNeed(state, tier, land, stage = 1) {
    const rule = own(OPEN_RULES, tier), open = tierOpen(state, tier, land);
    if (!rule || stage <= open) return null;
    if (rule.upto && firstOpen(state, tier, land)) return { mode: rule.upto, stage };   // 門は開いていて、そろえる遊び方の その面が まだ
    return open > 0 ? { mode: tier, stage: open } : { mode: rule.after, stage: rule.at };
  }
  // どのステージまで開いているか（0 は閉じている）。記録に持たず、いつもここで決める
  function tierOpen(state, tier, land) {
    if (!isTier(tier, land)) return 0;
    const { all, played, upto } = own(OPEN_RULES, tier) || {}, last = Object.keys(state.lands[land].stages).length, met = firstOpen(state, tier, land), top = tierTop(state, tier, land);
    if (upto) return met ? tierTop(state, upto, land) : 0;
    if (met && all) return last;
    if (top > 0) return Math.min(top + 1, last);
    return met || (played && Object.values(stagesIn(state, tier, land)).some(st => st.plays > 0)) ? 1 : 0;
  }
  // 遊び方 tier のクリアで開く物（OPEN_RULES の after）の、その国でいま開いている面の数。クリアを記録に足す前に取っておき、足した後に増えていれば知らせる
  const opensAfter = (state, tier, land) => Object.keys(OPEN_RULES).filter(k => OPEN_RULES[k].after === tier).map(what => ({ what, open: tierOpen(state, what, land) }));
  // 同じ条件で開く裏は、まとめて1件（OPEN_RULES の並びで、この回に面が増えた最初の物）
  function tellOpened(c, before, land) {
    const told = [];
    for (const { what, open } of before) {
      const { lap } = modeRow(what), { at } = OPEN_RULES[what];
      if (tierOpen(c.s, what, land) <= open || (lap && told.includes(at))) continue;
      if (lap) told.push(at);
      c.rewards.push({ type: 'unlock', what, land });   // 名前は、画面の UNLOCKS にも要る
    }
  }
  // 対戦の、強さ strength（null はふつう）の相手 i の記録。まだ無ければ undefined
  function duelsOf(state, strength, i) {
    const list = strength === null ? state.speed.rivals : state.tiers && own(state.tiers, SPEED_TIERS[strength].key);
    return list ? own(list, i) : undefined;
  }
  function speedTierOf(state, strength, i) {
    if (!own(SPEED_TIERS, strength)) return { open: false, wins: 0, losses: 0 };
    const { after } = SPEED_TIERS[strength], before = duelsOf(state, after, i), rec = duelsOf(state, strength, i);
    // 神・絶対神は、もう対戦した記録があれば開いたまま。古い版が書いたクラウドの記録を聞かずに取り込むと（carryTiers）、1つ前の強さの勝ちだけが無い記録になる
    const played = after !== null && Boolean(rec) && rec.wins + rec.losses > 0;
    return { open: played || Boolean(before && before.wins > 0), wins: rec ? rec.wins : 0, losses: rec ? rec.losses : 0 };
  }
  const speedOniOf = (state, i) => speedTierOf(state, 'oni', i);
  function tiersView(state) {
    const view = tier => Object.fromEntries(tierLands(tier).map(land => {
      const list = Object.keys(state.lands[land].stages).map(i => tierStage(state, tier, land, i)), sum = k => list.reduce((n, st) => n + st[k], 0);
      return [land, { open: tierOpen(state, tier, land), stars: sum('stars'), starsMax: list.length * 3, cleared: list.filter(st => st.clears > 0).length, clears: sum('clears'), plays: sum('plays') }];
    }));
    const duels = Object.fromEntries(Object.entries(SPEED_TIERS).map(([strength, { key }]) => [key, Array.from({ length: RIVAL_COUNT }, (_, i) => speedTierOf(state, strength, i))]));
    return Object.fromEntries(TIER_ORDER.filter(key => own(duels, key) || tierLands(key).length).map(key => [key, own(duels, key) || view(key)]));   // 置き場だけの鍵は出さない
  }

  function applyEvent(state, ev, now, deps) {
    const nothing = { state, rewards: [], applied: false };
    if (!isObj(ev) || !isKey(ev.eid, EID_MAX) || !own(HANDLERS, ev.type) || state.applied.includes(ev.eid)) return nothing;
    const core = coreOf(deps);
    const s = clone(state);
    const today = dayKey(now, deps && deps.tz);
    rollDay(s, today, core);   // 出来事の中身より先に。クエストは、朝のホームに出ていた3つと同じになる
    const c = { s, day: s.days[today], today, rewards: [], core, deps, perks: core.perks(levelOf(core, state.xp)), ended: false };
    if (!HANDLERS[ev.type](c, ev)) return nothing;
    s.applied = [...s.applied, ev.eid].slice(-APPLIED_MAX);
    const levels = levelRewards(core, state.xp, s.xp);
    const towerOpened = levels.some(r => r.type === 'unlock' && r.what === 'tower');
    if (towerOpened || (c.ended && unlocksOf(core, s.xp).tower)) liftTower(s, core);
    return { state: s, rewards: [...c.rewards, ...levels], applied: true };
  }

  /* ---------- 導く値 ---------- */
  const dueOn = (s, today) => s.review.filter(r => r.due <= today);
  // 日の切り替えまで済ませた写し
  function rolled(state, now, deps) {
    const s = clone(state);
    const today = dayKey(now, deps && deps.tz);
    rollDay(s, today, coreOf(deps));
    return { s, today };
  }
  function reviewDue(state, now, deps) {
    const { s, today } = rolled(state, now, deps);
    return dueOn(s, today).map(r => (r.tier && r.land === 'pf' ? { ...r, q: { ...r.q, tier: r.tier } } : r));
  }

  // その国の次の行き先。つまずいている時は、やさしい回か練習先になる
  function targetIn({ open, fails, bossFails, practiced, stages }, land, { BOSS_STAGE }) {
    const easy = (target, on) => (on ? { ...target, assist: true } : target);
    const target = { kind: 'stage', land, stage: open }, stuck = fails >= STUCK_AT;
    if (open !== BOSS_STAGE) return easy(target, stuck);
    if (bossFails < STUCK_AT || practiced) return easy(target, bossFails >= BOSS_ASSIST_AT);
    const stage = PRACTICE_BACK.map(back => BOSS_STAGE - back).reduce((a, b) => (stages[b].stars < stages[a].stars ? b : a));
    return easy({ ...target, stage, practice: true, reason: 'boss' }, stuck);   // 練習でもつまずいた子が、ここから出られなくならないように
  }
  // やさしい回でも続けて届かない国か
  function isDeadEnd(state, land, rules) {
    const l = state.lands[land];
    return targetIn(l, land, rules).stage === rules.BOSS_STAGE ? l.bossFails >= BOSS_DETOUR_AT : l.fails >= DETOUR_AT;
  }
  // 直前に終えた回が、その行き先の届かなかった回か
  function missedLast({ last: { run } }, { kind, land, stage }) {
    return Boolean(run) && !run.cleared && run.mode === kind && (kind === 'tower' || (run.land === land && run.stage === stage));
  }
  const detourTo = (land, stage, reason) => ({ kind: 'stage', land, stage, detour: true, reason });
  // ★3でないステージの中で、★のいちばん少ない所（同じなら番号の大きい所）。いま続けて届いていない所は後まわし
  function starsToWin(state, lands, { BOSS_STAGE }) {
    const spots = lands.flatMap(land => Object.entries(state.lands[land].stages).map(([i, { stars }]) => {
      const stage = Number(i), l = state.lands[land];
      return { land, stage, stars, stuck: (stage === BOSS_STAGE ? l.bossFails : l.fails) >= STUCK_AT ? 1 : 0 };
    })).filter(x => x.stars < 3);
    const [best] = spots.sort((a, b) => a.stuck - b.stuck || a.stars - b.stars || b.stage - a.stage);
    return best ? detourTo(best.land, best.stage, 'stars') : null;
  }
  // 行き止まりの国からの回り道。無ければ null
  function detourFrom(state, target, rest, rules) {
    const other = rest.find(land => land !== target.land && !isDeadEnd(state, land, rules));
    if (other) return detourTo(other, targetIn(state.lands[other], other, rules).stage, 'detour');
    const { stages } = state.lands[target.land];
    for (let stage = target.stage - 1; stage >= 1; stage--) if (stages[stage].stars < 3) return detourTo(target.land, stage, 'stars');
    return null;
  }
  function nextTarget(state, deps) {
    const { RULES } = coreOf(deps), without = (deps && deps.without) || [], lands = LANDS.filter(land => !without.includes(land));
    const left = land => lands.includes(land) && state.lands[land].stages[state.lands[land].open].clears === 0;
    const rest = lands.filter(left).sort((a, b) => state.lands[a].open - state.lands[b].open);   // 同じなら LANDS の順のまま
    if (!rest.length) {
      const tower = { kind: 'tower', floor: state.tower.floor };
      return (state.last.towerFails >= STUCK_AT && missedLast(state, tower) && starsToWin(state, lands, RULES)) || tower;
    }
    const land = left(state.last.land) ? state.last.land : rest[0], target = targetIn(state.lands[land], land, RULES);
    return (isDeadEnd(state, land, RULES) && missedLast(state, target) && detourFrom(state, target, rest, RULES)) || target;
  }

  // 「数の体のひみつ」の開き具合。目のひみつは、ほかの3つが開いたら開く
  function secrets(state) {
    const out = {};
    for (const m of MARKS) out[m] = { open: state.marks[m] >= SECRET_AT, count: state.marks[m], need: SECRET_AT };
    const count = MARKS.filter(m => out[m].open).length;
    out.eyes = { open: count === MARKS.length, count, need: MARKS.length };
    return out;
  }

  const cardRank = card => (!card || card.seen < 1 ? 0 : Math.min(3, Math.max(1, card.first)));

  const KANJI = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function kanji(n) {   // 1〜9999
    let out = '';
    for (const [unit, name] of [[1000, '千'], [100, '百'], [10, '十']]) {
      const k = Math.floor(n / unit) % 10;
      if (k) out += (k === 1 ? '' : KANJI[k]) + name;
    }
    return out + KANJI[n % 10];
  }
  function rankName(state) {
    const dan = Math.min(9999, Math.floor(state.tower.best / 10));
    if (dan >= 1) return dan === 1 ? '初段' : kanji(dan) + '段';
    const cleared = LANDS.flatMap(land => Object.entries(state.lands[land].stages)).filter(([, st]) => st.clears > 0).map(([i]) => Number(i));
    // いちばん上のステージをクリアすると 1級
    return cleared.length ? (Object.keys(state.lands.pf.stages).length + 1 - Math.max(...cleared)) + '級' : 'みならい';
  }

  function weakList(state) {
    const levels = [];
    for (const land of LANDS) for (const d of Object.keys(state.stats[land])) {
      const { n, first } = state.stats[land][d];
      if (n >= 5 && first / n < 0.6) levels.push({ land, d: Number(d), n, first, rate: first / n });
    }
    levels.sort((a, b) => a.rate - b.rate || b.n - a.n);
    return { levels, reviews: clone(state.review) };
  }

  function rivalOpenWith(state, i, unlocks) {
    if (!unlocks.speed || !isInt(i, 0, RIVAL_COUNT - 1)) return false;
    const before = i > 0 && own(state.speed.rivals, i - 1);
    return i === 0 || Boolean(before && before.wins > 0);
  }
  const isRivalOpen = (state, i, deps) => rivalOpenWith(state, i, unlocksOf(coreOf(deps), state.xp));

  function summary(state, now, deps) {
    const core = coreOf(deps);
    const { s, today } = rolled(state, now, deps);
    const day = s.days[today];
    const { level, into, need } = core.levelFromXp(s.xp);
    const unlocks = unlocksOf(core, s.xp);
    const plan = streakPlan(s.streak, today);
    const broken = Boolean(plan && plan.restart);
    return {
      day: today, xp: s.xp, level, into, need, title: core.titleFor(level), form: core.companionFormFor(level),
      unlocks, rivalsOpen: Array.from({ length: RIVAL_COUNT }, (_, i) => rivalOpenWith(s, i, unlocks)),
      reviewDue: dueOn(s, today).length,
      reviewXpLeft: Math.max(0, core.RULES.REVIEW_XP_RUNS_PER_DAY - day.reviewXp),
      quests: day.quests.ids.map(id => {
        const { text, goal } = questOf(id);
        return { id, text, progress: day.quests.prog[id] || 0, goal, done: day.quests.done.includes(id) };
      }),
      questAll: day.quests.all,
      streak: { count: broken ? 0 : s.streak.count, best: s.streak.best, tickets: s.streak.tickets, today: plan === null, broken },
      today: { xp: day.xp, solved: day.solved, first: day.first, plays: day.plays, ms: day.ms },
      next: nextTarget(s, deps),
      limitReached: s.settings.dailyLimit > 0 && day.plays >= s.settings.dailyLimit,
      rank: rankName(s), weak: weakList(s), tiers: tiersView(s)
    };
  }

  const api = {
    newState, validateState, dayKey, addDays, dayDiff, applyEvent,
    summary, nextTarget, reviewDue, cardRank, rankName, weakList, isRivalOpen, secrets, keepTiers, restoreTiers, carryTiers, slotOf, tierStage, heldStages, tierOpen, openRule, openNeed, speedTierOf, speedOniOf, TIER_EXTRAS, SPEED_TIERS, keeps, QUESTS, NAME_MAX, SECRET_AT, STUCK_AT, BOSS_ASSIST_AT, DETOUR_AT, BOSS_DETOUR_AT, URA_OPEN_AT, ONI_OPEN_AT, KAMI_OPEN_AT, ZKAMI_OPEN_AT, ONI_HALF_WINS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_STATE = api;
})(typeof window !== 'undefined' ? window : null);
