// 冒険モードの殻（ADV_APP）。起動・画面の切り替え・共通の部品・見本と、ホーム・地図・はじめての案内・
// 記録を読めない時の画面・ごほうびの演出。ほかの画面のファイルは、この頭のコメントだけを読んで作れる。
//
// ■ 画面を1つ足す最小の例（adventure-extra.js などに書く。このファイルの後に読まれる）
//   (function () {
//     'use strict';
//     const A = window.ADV_APP, h = A.h;
//     A.view('zukan', {
//       enter(root, params) {                       // root は空の <section class="adv-view" data-view="zukan">。ここへ足す
//         root.append(
//           A.h('header', { class: 'adv-head' },
//             h('button', { class: 'adv-btn adv-btn--back', onclick: () => A.go('home') }, 'ホームへ'),
//             h('h1', {}, 'ずかん')),               // h1 を必ず1つ置く（画面を開いた時にフォーカスが移り、名前が読まれる）
//           h('p', { class: 'adv-note' }, `素数 ${Object.keys(A.state().primes).length} こ`));
//         A.after(600, () => A.fx.burst('sparkle', innerWidth / 2, 200));
//         A.keys({ Escape: () => A.go('home') });
//       },
//       leave() {}                                  // 無くてもよい。after・every・keys・粒は殻が止める
//     });
//     A.demoScene('zukan', () => A.go('zukan'));    // 見本 adventure.html#demo=zukan
//   })();
//
// ■ 口の一覧
// view(name, {enter(root, params), leave()})   画面の登録。name は home map play zukan tower speed settings parent onboard だけ
// go(name, params) → 開けたら true             params は JSON にできる物だけ。知らない名前はホームへ。まだ登録の無い画面は
//     「じゅんび中」と知らせて false（今の画面のまま）。
//     play は、1日の回数の上限に達していると始めず「きょうは ここまで」を出して false（宝箱 mode:'chest' は止めない）。
//     speed は開ける（ずかんのように見るだけはできる）。対戦を始める前に speed の画面が summary().limitReached を見て止める。
//     play から次へ移ると、履歴の play は次の画面に置き換わる（ブラウザの「戻る」で終わった戦いを始め直さない）。
//     play のパラメータ: {mode:'stage'|'trial'|'chest', land, stage} ／ {mode:'ura'（ハード）|'oni'（鬼ハード。遊べる国は core の MODE_TABLE）, land, stage} ／ {mode:'tower', floor} ／ {mode:'review'}
//     再読み込みで戻った時は {...session の params, mode, resume:true}。続きは session.get() から読む
// state() ／ summary()                         今の記録 ／ ADV_STATE.summary の値（どちらも書き換えない）
// nextStop() → {kind, land, stage, floor, practice, assist, detour, reason, params, text, how}   次の行き先。ことわざのデータが無い時は、別の開いている国を選ぶ。
//     params はそのまま play へ渡せる（practice・assist が true の時は params にも入る）。text は「素因数の森 ステージ3」のような名前だけの文字。
//     how は遊び方の一言: やさしい回「ヒントつきで ちょうせん」、ボスの前の練習「ステージ5で れんしゅう」、回り道（detour）「さきに 分配の塔 ステージ3で ちからを ためよう」
//     （reason が 'stars' なら「分配の塔 ステージ3で ★を ふやそう」）、ふつうは ''
// tiers                                        国の地図の遊び方の名前 {stage: 'ふつう', ura: 'ハード', oni: '鬼ハード'}。鍵は play の mode と同じ
// paceLine                                     裏の森で、同じ素数を続けて押す時の間の事（文） ／ endLine 裏の森の終わり方（文）
// bindLines(しばり, 1問も落とせないか, 短い形か) → 文の配列   しばり（core の stageRule の binds・問題 q の印）を子どもの言葉で言う
// tierOf(mode) → 遊び方の決まり か null       その遊び方の空・相手の絵・いのちで戦うか など（TIER_TABLE の1行）。mode が国の地図の遊び方でない時は null
// bookPage(page, more) → 要素                    神ハードの「ひでんの書」の1枚。page は神の部品の kamiBook・kamiPages の1枚。more は下に足す行の配列（無くてよい）
// showTier(mode)                               次に国の地図を開いた時に見せる遊び方。この端末にも覚える（tiers に無い名前は ふつう）
// milestone(level) → 要素 か null              道しるべの1行（印と「つぎは レベルnで 〇〇」）。レベル99では null。言葉だけなら milestoneText(level)（無い時は ''）
// leave(name, params) → Promise<bool>          「ホームへ」「やめる」のボタン用。guardLeave に聞いてから go する（離れなかった時は false）
// guardLeave(fn)                               今の画面が「離れてよいか」を答える口。fn() は true（離れる）・false（離れない）か、その Promise を返す。
//     ブラウザの「戻る」と leave() の前に聞く。go() を直に呼んだ時と、殻が記録の都合でホームへ移す時は聞かない。画面が変わると外れる。
//     play は、何も登録しなくても「ぼうけんを ここで やめる？」が入っている（やりかけがある間だけ聞き、「やめる」なら clear もする）。
//     その窓の文は quitFor(mode) → {title, body, ok, cancel}（ask へそのまま渡す）。戦いの画面も同じ物を使う。図鑑に入れない遊び方では「ずかんに のこるよ」を言わない（ふつうの文は quitText）
//     対戦を止めて見せるなら、fn の中で「とめる」の画面を出して false を返す
// enterPlay(params, from) → Promise<bool>      押した所から国の色の円が広がり、おおい終わった所で play を開いて、円を開く。from は押した要素か {x, y}
//     （省くと、いまフォーカスのある所）。1日の上限なら円を出さずに「きょうは ここまで」を出す。動きを控える時は円を出さない。円が出ている間の2度目は false
// showLimit()                                  「きょうは ここまで。また あした」の窓。「ずかんを 見る」なら図鑑へ移る
// limitText → {title, body}                    その窓の文。同じ事を画面の中で知らせる時に使う
// commit(ev) → rewards の配列 か null          保存へ渡す。eid を省くと殻が付ける（answer・runEnd など2度入っては困る物は自分で付ける）。
//     null が返ったら、記録は当たっていない。その場で return して、session.set も次の画面も出さない（殻が知らせを出してホームへ移す）。
//     null になるのは3つ: ほかのまどで記録が入れかわった（conflict）／ほかのまどが同じ eid を先に入れていた（同じやりかけを
//     先に進めた。このまどが自分で2度送った時は、増えないだけで空の配列）／その2つの後、ホームへ移り終えるまで。書けない時（full）は null でなく、帯を出して配列を返す（遊び続けてよい）。
//     settings の出来事なら、テーマ・動き・音へすぐ反映する。
//     ADV_STORE の replace・restoreFrom で記録を入れかえた後は、go するだけでよい（画面を開くたびに殻が設定を当て直す）
// session.get()・set(obj)・clear()             戦いの やりかけ。{runId, mode, params, run, seq, tally}。素数スピードの対戦は置かない（対戦をしても、戦いの続きは残る）。
//     再読み込みで play へ戻すのは mode が stage・ura・oni・trial・tower・review・chest の時だけ。
//     play を開く時、このやりかけの次の答えか終わりがもう記録に入っていれば（ほかのまどが先に進めた）、殻が捨てて resume を外し、新しく始める
// hasKotowaza() → 真偽                         ことわざのデータが読めているか。後から届く事があるので、値を取っておかず、そのつど呼ぶ
// h(tag, attrs, …子) → 要素                    子の文字は textContent で入る。attrs は class・id・aria-…・data-…・disabled など。
//     onclick など on… は関数だけ。vars:{'--adv-x': 1} で CSS の変数。true は属性だけ付ける、false・null は付けない
// art(svg文字列) → 要素                        ADV_ART が返した絵だけを入れる（外から来た文字を渡さない）。大きさは class で決める
// rivalArt(i, mood, label) → svg文字列         ライバルの番号は 0〜7（中で +1 する）。art(rivalArt(0)) と使う
// fx                                           ADV_FX（無い時は何もしない代わり）。粒の色は burst(kind, x, y, {colors})
// sfx(name, arg)                               音を1つ
// say(文)                                      画面に出さずに読み上げだけ（正誤など）
// toast(文)                                    下に数秒出る知らせ（読み上げもされる）
// ask({title, body, ok, cancel, danger}) → Promise<bool>   確かめの窓。画面が変わると false で終わる。cancel:null なら ok だけの1ボタン。
//     body は文字か、h() で作った要素（p の中に入る）。danger:true は、記録が入れかわる・消える操作の最後の確かめ（主ボタンが赤くなる）
// prompt({title, body, label, ok, cancel, check, danger}) → Promise<文字|null>   入力欄つきの窓。前後の空白を取った文字を返す。やめた時は null。
//     check(文字) が文を返すと、それを欄の下に出して閉じない（よい時は '' か null を返す）
// rt(文, 折らない語の配列?) → 要素              決まった語（素数・分配・峠 など）にふりがなを付けた span。設定 furigana が false なら付けない。
//     国の名前・見出し・主なボタンに使う。読みは CSS が描くので、textContent と読み上げの名前は元の文のまま
// lands.pf・mul・dl・kj → {name, about, place, color}   国の名前・ひとこと・景色の絵（art に渡す svg）・色（粒の colors 用）。
//     画面の色は今までどおり data-land を付けて CSS の変数で
// stageName(stage) → 'ステージ3' ／ 'ボス'     ステージの名前（国の名前は付かない）
// secrets → [{mark, p, n, name, line, why}…]    「数の体の ひみつ」4つの文と印の持ち主。並びは変えない（図鑑が番号で覚えている）。
//     mark は ADV_STATE.secrets の名前（horn・tail・spot・eyes）、p は印が表す素数（目の数だけ null）、n は見本に出す生き物の数。
//     line は1文で、終わりの「。」は付けていない。開いているかどうかは ADV_STATE.secrets(state()) が答える
// whenText(at, {week, unknown}) → '12月25日 9時05分'   控えの日時の文。week:true なら「12月25日（金） 9時05分」。日時が無い時は unknown の文
// guardSize(floor) → 1|2|3                    塔の番人の絵の大きさ（ART.guard の size）。全問いっぱつが要る階からは3・段が上限の半分をこえたら2・ほかは1
// onStartOver(fn)                              記録を最初からにした時に呼ぶ物の登録（画面のファイルが読まれた時に1回だけ）。画面が変わっても外れない。
//     記録の外に置いた「もう見た」の印（あそびかた など）を、持ち主が自分で消すために使う
// startOver()                                  登録した物を全部呼ぶ。記録を最初からにできた後に呼ぶ（見本では何もしない）
// cloud                                        クラウド保存の窓口（中身は adventure-sync.js）。画面はこれだけを使い、ADV_SYNC を直に触らない。見本では通信も保存もしない
//     ready() 部品が使えるか ／ configured() 設定があるか ／ status() ADV_SYNC の status と同じ形 ／ syncNow()・choose(which)・repair()・stop() も同じ
//     link(文字) → 真偽    専用リンクを受けて、結果を toast で知らせる。受けられたら、すぐ1回合わせる
//     watch(fn)            状態が変わった時に fn() を呼ぶ。画面が変わると外れる
//     show(status)         見本だけ。決まった状態を見せる（例 {kind:'ok', at, conflict:null}）
// onAdopt(fn)                                  クラウドの記録を取り込んだ後に呼ぶ物の登録（画面のファイルが読まれた時に1回だけ）。ことわざのデータが後から届いた時は、もう1度呼ぶ
// clock()                                      今の時刻（ms）。見本では決まった日時から進む。Date.now() の代わりに使う（経過の時間は performance.now()）
// onCover(fn)                                  「たてに してね」の案内が画面をおおった時に fn(true)、消えた時に fn(false) を呼ぶ。画面が変わると外れる。
//     登録した時には呼ばないので、始める前に covered() も見る（はじめから横向きの時）
// covered() → 真偽                             今、その案内が画面をおおっているか
// html[data-keys]                              キーの割り当ての小さい印を出してよい時に付く（マウスのある端末か、キーを1回押した後）。CSS で出し分ける
// after(ms, fn)・every(ms, fn) → 止める関数    今の画面に結び付き、離れると止まる。画面の中で setTimeout・setInterval を直接使わない
// keys({Enter: fn, a: fn, '1': fn}) → 外す関数  英字は大小を区別しない・全角の英数字も受ける。押しっぱなし・入力欄の中・窓や
//     ごほうびが出ている間は呼ばれない。ボタンにフォーカスがある時の Enter と空白は、そのボタンを押す方が優先
// motion() → 'full'|'reduced'                  設定・端末・見本の still をまとめた答え。粒は fx が自分で控える
// celebrate(rewards) → Promise                 commit が返した物をそのまま渡す。画面いっぱいの札になるのは、レベルアップ・進化・遊びが開いた時だけで、
//     多くても3枚。ほかの物は、札がある時は最後の「まとめて ひらいたよ」に入り、無い時は上の小さい帯に1つずつ出て自分で消える（帯は待たせない）。
//     経験値・図鑑・キラ・ほし・宝箱・そつぎょうは出さない（それぞれの画面が自分で見せる）
//     画面を離れても、とばされても必ず終わる（celebrate の後に await せず go すると、見せる前に終わる。先に go するか、await してから go する）
// demo                                         見本の時 {scene, still}、ふだんは null
// demoScene(name, fn)                          見本の場面の登録。fn(use) が呼ばれる前に「rich」の記録が入っている。
//     use(記録) で入れ替えられる（例 use(A.demoState('new'))）。fn の中で go して、その場面を出す
// demoState('new'|'rich') → 記録               見本の記録
//
// ■ 気をつける事
// ・await（celebrate・ask）の後は、画面が変わっているかもしれない。root.isConnected を見てから続ける
// ・ホームの粒は中身の後ろに出る。ほかの画面では前に出る
// ・使える見た目の部品: adv-head（見出しの行）adv-btn・adv-btn--main（塗り・1画面に1つ）adv-btn--back・adv-note・adv-page（中央の列）・
//   adv-hide（読み上げだけ）。国の色は data-land を付けた所の --adv-land（地）・--adv-land-ink（字）
(function (root) {
  'use strict';

  const doc = root.document;
  const CORE = root.ADV_CORE, STATE = root.ADV_STATE, STORE = root.ADV_STORE, ART = root.ADV_ART;
  const hasKotowaza = () => typeof KOTOWAZA !== 'undefined';   // const なので window には付かない。後から届く事がある

  const VIEW_LABELS = {
    home: 'ホーム', map: '国の地図', play: 'ぼうけん', zukan: 'ずかん', tower: 'むげんの塔', speed: '素数スピード',
    settings: 'せってい', parent: 'おうちの方へ', onboard: 'はじめての案内'
  };
  // 国の地図の遊び方。遊び方で変わる所は、全部この表から読む（戦いの画面も tierOf で読む）。並びは「あそびかた」の窓の順・鍵は play の mode と同じ
  //   lands・lives・make（遊べる国・いのちで戦うか・「つくる」問題か）は、持ち主の core の MODE_TABLE から、下で足す ／ who いのちで戦う相手の名前
  //   late 前の遊び方が開くまで、地図の1行（つぎに開く物の鍵の文）に数えない。窓には、はじめから鍵つきで出る（前の遊び方は state の openRule、鍵の文は、どの遊び方も lockLine・lockTap が state の openNeed から作る） ／ about 地図の上の1行（国で変わる物は 国を渡すと文を返す関数） ／ sky 空（省くと時刻の空） ／ step 「つくる」遊び方の段（base 神・over その上の段。見た目の印 data-make になる）
  //   fresh 初めて開くまで「あたらしい」の印を国ごとに出す物の、端末の鍵 ／ freshSkip その印を出さない国（印を足す前から遊べた国。省くと無し） ／ freshFrom 国ごとの印になる前の版で遊べた国（前の版の鍵の 'seen' を「見た」と読むのは、この国だけ。省くと全部。あとから足す遊び方は、写した行から受け継がないように undefined へ戻す） ／ mark() ボタンの印 ／ cry 開いた時の音 ／ beast(気持ち) 相手の絵（省くと国のボス） ／ beatenMood クリアした後のボスの気持ち ／ lookTitle 結果の、解き方の見出し（省くと「とき方を 見た 問題」）
  const TIER_TABLE = {
    stage: { name: 'ふつう' },
    ura: {
      name: 'ハード', about: 'とき方を 見ずに、いっぱつで とこう', sky: 'yuu'
    },
    oni: {
      name: '鬼ハード', who: '鬼', about: 'いのちが なくなる前に ときぬこう', sky: 'oni', mark: () => ART.oniMark(), cry: 'boss', beast: mood => ART.oni({ mood }), beatenMood: 'sad',
      fresh: 'advcfg_oni_new', freshSkip: ['pf']
    }
  };
  // 神ハード。問題の部品（adventure-kami.js）が読めない時は、行ごと無い（ほかの遊び方は そのまま遊べる）
  // MAKE_NAMES は、その部品を使う遊び方（「つくる」問題）の全部の名前。部品が読めない回の知らせも、ここから読む
  const KAMI = root.ADV_KAMI, MAKE_NAMES = Object.freeze({ kami: '神ハード', zkami: '絶対神ハード' });
  // 「つくる」問題の、国ごとの言い方。国を足す時は、ここに1行。ほかの画面は A.makeText から読む（行の無い国は undefined）
  //   about 地図の上の1行と、神が開いた知らせ ／ of ボスに かった時の「きみは 〇〇 神だ！」 ／ what おうちの方へ の説明の「〇〇では…をつくります」
  const MAKE_TEXTS = {
    pf: { about: '素数を おいて、ぴったりの 数を つくろう', of: '数を つくる', what: '最小公倍数・最大公約数・平方数・約数の個数などの条件に合う数' },
    // かけ算の峠
    mul: { about: '素数を おいて、かけ算を 組みなおそう', of: 'かけ算の', what: 'かけ算と同じ数や、式の左右がつり合う数' },
    // 分配の塔
    dl: { about: '素数を おいて、くくった 数を つくろう', of: '分配の', what: 'くくり出せるいちばん大きい数や、まとめて計算した数' }
  };
  const makeText = (land, key) => (own(MAKE_TEXTS, land) ? MAKE_TEXTS[land][key] : undefined);
  if (KAMI) {
    TIER_TABLE.kami = {
      name: MAKE_NAMES.kami, who: '神', late: true, about: land => makeText(land, 'about'), step: 'base', sky: 'kami', mark: () => ART.kamiMark(), cry: 'kira', beast: mood => ART.kami({ mood }), beatenMood: 'happy',
      fresh: 'advcfg_kami_new', freshFrom: ['pf'], lookTitle: 'さいごの 問題の つくり方'
    };
    // 絶対神ハード。神と同じ問題・同じ絵の、上の段。見分けは 夜の空（CSS の data-tier）と 金の輪（data-make）
    TIER_TABLE.zkami = {
      ...TIER_TABLE.kami, name: MAKE_NAMES.zkami, who: '絶対神', about: 'できあがるまで、つくった 数は 見えないよ', step: 'over', sky: 'zkami',
      fresh: 'advcfg_zkami_new'
    };
  }
  // 裏（2周目）。しばりの文は bindLines。空と色は、どの裏も同じ（CSS は data-tier の頭の lap で見る）
  const lapAbout = mode => land => bindLines(CORE.stageRule({ mode, land, stage: 1 }).binds)[0];
  TIER_TABLE.lap2 = { name: '裏（ハード）', about: lapAbout('lap2'), sky: 'lap2' };
  TIER_TABLE.lapPlain = { name: '裏（ふつう）', about: lapAbout('lapPlain'), sky: 'lap2', fresh: 'advcfg_lapplain_new' };
  // 裏（鬼ハード）。相手・開いた時の音・いのちの見せ方は鬼の物、空と色は裏の物
  TIER_TABLE.lapOni = { ...TIER_TABLE.oni, name: '裏（鬼ハード）', about: lapAbout('lapOni'), sky: 'lap2', fresh: 'advcfg_laponi_new', freshSkip: [] };
  const tierOf = mode => (own(TIER_TABLE, mode) ? TIER_TABLE[mode] : null);
  // 見た目の印。data-tier は遊び方ごとの色、data-make は「つくる」遊び方に共通の形（base・over。段を足しても、形の CSS は書き足さない）。「ふつう」と地図に無い遊び方には、どちらも付けない
  const tierMarks = mode => ({ 'data-tier': mode !== 'stage' && tierOf(mode) ? mode : null, 'data-make': (tierOf(mode) || {}).step || null });
  const markTier = (node, mode) => { for (const [name, value] of Object.entries(tierMarks(mode))) if (value === null) node.removeAttribute(name); else node.setAttribute(name, value); };
  // 遊べる国・いのちで戦うか・「つくる」問題かを、core の表から写す。足すのは今ある行だけ（表にあっても、まだ遊べない遊び方や部品の無い遊び方の行は作らない）
  if (CORE) for (const mode of Object.keys(TIER_TABLE)) { const { lands, lives, make } = CORE.MODE_TABLE[mode]; Object.assign(TIER_TABLE[mode], { lands, lives, make }); }
  const modeOf = mode => (own(CORE.MODE_TABLE, mode) ? CORE.MODE_TABLE[mode] : {});   // core の表の行（無ければ空）。画面の行と違い、部品が読めない回でも同じ
  const TIERS = Object.freeze(Object.fromEntries(Object.entries(TIER_TABLE).map(([mode, t]) => [mode, t.name])));
  // しばり（core の binds。問題 q の印も同じ名前）を、子どもの言葉で。無い物は出さない
  // brief は、始める前の窓の短い形（下のボタンに かくれる行をへらす）
  // しばりの名前 → 文（並びが、出す順）。nolist は、blind の文が いっしょに言う
  const BIND_LINES = {
    blind: ({ nolist }, noSpare, brief) => `${nolist ? 'わった あとの 数も、えらんだ 素数も' : 'わった あとの 数は'} 見えないよ${brief ? '' : '。あたまの 中で おぼえて とこう'}`,
    nohint: (_, noSpare, brief) => `まちがえても ヒントは 出ないよ${brief ? '' : '。じぶんの 力だけで とこう'}`,
    // ことわざの里の裏（鬼ハード）
    six: () => '6つの 中から えらぶよ',
    once: (_, noSpare) => `チャンスは 1回。${noSpare ? '1問でも まちがえたら、そこで おしまい' : 'まちがえたら、つぎの 問題へ すすむよ'}`
  };
  const bindLines = (binds, noSpare = false, brief = false) => Object.keys(BIND_LINES).filter(name => binds[name]).map(name => BIND_LINES[name](binds, noSpare, brief));
  // 「つくる」問題の しばり（絶対神ハード）を、始める前の窓の言葉で。無い物は出さない。hinted は、二乗の差が ほかの種類に まざる面（二乗の差だけの面は、面の一言が言う）
  const MAKE_BLIND = 'つくった 数は、「できた！」を おすまで 見えないよ';
  const MAKE_BIND_LINES = {   // しばりの名前 → 文の並び（BIND_LINES と同じく、並びが出す順）
    blind: hinted => [MAKE_BLIND, `まちがえても、おしいかどうかは ひみつ${hinted ? '。ヒントも 出ないよ' : ''}`],
    nobook: () => ['ひでんの書は、はじめる まえだけ よめるよ']
  };
  const makeLines = (binds, hinted) => Object.keys(MAKE_BIND_LINES).filter(name => binds[name]).flatMap(name => MAKE_BIND_LINES[name](hinted));
  // 裏の森は、同じ素数の2度目を 0.3秒の間 受け取らない（音も出ない）。それを先に言う（BRIEF は、始める前の窓の短い形。下のボタンに かくれる行をへらす）
  const PACE_LINE = 'おなじ 素数を つづけて おすときは、すこし まを あけてね', PACE_BRIEF = 'おなじ 素数は まを あけて おそう';
  // 裏の森は、「素数だ！」でだけ終わる（core の pfAct）
  const END_LINE = 'のこりが 素数に なったら「素数だ！」を おそう。さいごの 素数は おしても われないよ', END_BRIEF = 'さいごの 素数は おさずに「素数だ！」';
  // やりかけを続きから開ける遊び方。神ハードは、部品が読めない回でも入れておく（やりかけを残したまま、戦いの画面が知らせを出す）
  const RUN_MODES = [...new Set([...Object.keys(TIERS), ...Object.keys(MAKE_NAMES), 'trial', 'tower', 'review', 'chest'])];
  // 決まりの数と名前の持ち主は core と state。部品が欠けた時も、起動の知らせを出す所までは進めるようにする
  const RULES = (CORE && CORE.RULES) || {};
  const LAND_KEYS = CORE ? CORE.LANDS : [];
  const BOSS = RULES.BOSS_STAGE;
  const STAGES = Array.from({ length: BOSS || 0 }, (_, i) => i + 1);
  const NAME_MAX = STATE ? STATE.NAME_MAX : 0;
  const NO_NAME = 'ななしの たびびと';
  const VOLUME = { off: 0, low: 0.4, mid: 1 };

  const el = id => doc.getElementById(id);
  const main = el('adv-main'), over = el('adv-over');
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const own = (obj, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);

  /* ---------- 部品 ---------- */
  function h(tag, attrs, ...children) {
    const node = doc.createElement(tag);
    if (tag === 'button') node.type = 'button';
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith('on')) {
        if (typeof v !== 'function') throw new TypeError(`${k} には関数を渡す`);
        node.addEventListener(k.slice(2), v);
      } else if (k === 'vars') {
        for (const [name, value] of Object.entries(v)) node.style.setProperty(name, value);
      } else if (v === true) node.setAttribute(k, '');
      else if (v !== false && v !== null && v !== undefined) node.setAttribute(k, v);
    }
    node.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
    return node;
  }
  function art(svg, cls) {
    const box = h('span', { class: 'adv-art' + (cls ? ' ' + cls : '') });
    box.innerHTML = svg;   // ADV_ART と、このファイルの景色の絵だけ
    return box;
  }
  const rivalArt = (i, mood, label) => ART.rival(i + 1, mood, label);
  const centerOf = node => {
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, width: r.width };
  };

  /* ---------- ふりがな ---------- */
  const READINGS = {
    素因数: 'そいんすう', 素数: 'そすう', 分配法則: 'ぶんぱいほうそく', 分配: 'ぶんぱい', 分解: 'ぶんかい', 約数: 'やくすう', 平方数: 'へいほうすう', 平方: 'へいほう', 立方数: 'りっぽうすう', 二乗の差: 'にじょうのさ', 倍数: 'ばいすう',
    合体の間: 'がったいのま', 合体: 'がったい', わかちあいの間: 'わかちあいのま', 平方の間: 'へいほうのま', 約数の間: 'やくすうのま', ふたつの素数の間: 'ふたつのそすうのま', 二乗の差の間: 'にじょうのさのま', まぜまぜの間: 'まぜまぜのま', つりあいの間: 'つりあいのま', かけ算の間: 'かけざんのま', くくり出しの間: 'くくりだしのま', くくりの間: 'くくりのま', まとめの間: 'まとめのま', 項: 'こう', 絶対神の間: 'ぜったいしんのま', 神の間: 'かみのま', '真・': 'しん', 絶対神: 'ぜったいしん', 神: 'かみ', 峠: 'とうげ', 塔: 'とう', 里: 'さと', 森: 'もり',
    番人: 'ばんにん', 鬼: 'おに', 裏: 'うら', 相棒: 'あいぼう', 称号: 'しょうごう', 控え: 'ひかえ'
  };
  const HARD_WORDS = new RegExp(Object.keys(READINGS).sort((a, b) => b.length - a.length).join('|'), 'g');   // 長い語から当てる
  function rt(text, keep = []) {
    const box = h('span', { class: 'adv-rt' }), word = keep.filter(w => text.includes(w))[0];
    if (word) {   // 折らない語を1つ包み、残りの語は前と後ろで同じに
      const at = text.indexOf(word), parts = [rt(text.slice(0, at), keep), h('span', { class: 'adv-keep' }, ...rt(word).childNodes), rt(text.slice(at + word.length), keep)];
      box.append(...parts.flatMap(x => (x.className === 'adv-rt' ? [...x.childNodes] : [x])));
      return box;
    }
    if (settings().furigana === false) { box.textContent = text; return box; }
    let from = 0;
    for (const m of text.matchAll(HARD_WORDS)) {
      box.append(text.slice(from, m.index), h('ruby', {}, m[0], h('rt', { 'aria-hidden': 'true', 'data-yomi': READINGS[m[0]] })));
      from = m.index + m[0].length;
    }
    box.append(text.slice(from));
    return box;
  }

  /* ---------- 演出と音の代わり ---------- */
  const nothing = () => {};
  const fx = root.ADV_FX || {
    init: nothing, configure: nothing, pause: nothing, resume: nothing, destroy: nothing, burst: nothing, ambient: nothing,
    ambientForDate: () => null, sfx: nothing, unlockAudio: nothing, status: () => ({ particles: 0, running: false }),
    SFX_NAMES: [], BURST_KINDS: [], AMBIENT_KINDS: []
  };
  const sfx = (name, arg) => fx.sfx(name, arg);

  /* ---------- 見本 ---------- */
  const DEMO_DAY = [2026, 11, 25];
  function readDemo() {
    const q = new URLSearchParams(root.location.hash.slice(1));
    if (!q.get('demo')) return null;
    return { scene: q.get('demo'), still: q.get('still') === '1', theme: q.get('theme') === 'night' ? 'night' : null };
  }
  const demoSpec = readDemo();
  const demo = demoSpec && { scene: demoSpec.scene, still: demoSpec.still };
  const demoScenes = new Map();
  const demoScene = (name, fn) => { demoScenes.set(name, fn); };
  const openedAt = Date.now();
  const darkQuery = root.matchMedia('(prefers-color-scheme: dark)');
  const calmQuery = root.matchMedia('(prefers-reduced-motion: reduce)');

  // 見本は、いつ撮っても同じ絵になるよう日付と時刻を決めておく（ひるは昼・よるは夜）
  function clock() {
    if (!demo) return Date.now();
    return new Date(...DEMO_DAY, theme() === 'night' ? 19 : 11, 0).getTime() + (Date.now() - openedAt);
  }

  // 見本の記録も、遊んだ時と同じ出来事を当てて作る（ありえない形の記録で絵を確かめない）
  function demoState(kind) {
    const now = clock(), day = 86400000;
    let s = STATE.newState(now - 40 * day, 'demo'), no = 0;
    const put = (daysAgo, ev) => { s = STATE.applyEvent(s, { eid: 'demo:' + (no += 1), ...ev }, now - daysAgo * day).state; };
    if (kind === 'new') {
      put(0, { type: 'profile', name: 'ハル', onboarded: true });
      return s;
    }
    const rng = CORE.makeRng(20261225), ctx = { kotowaza: hasKotowaza() ? KOTOWAZA : [], recent: [] };
    const answer = (daysAgo, mode, { q, d, solvedBy }) => {
      const seen = q.land === 'pf' && !q.shadow;   // 印は、姿が見えている生き物だけ数える
      put(daysAgo, {
        type: 'answer', mode, land: q.land, d, solvedBy, q: CORE.questionRef(q), primes: q.factors || [], kira: false, card: q.t,
        marks: { horn: seen && q.n % 2 === 0, tail: seen && q.n % 3 === 0, spot: seen && q.n % 5 === 0 }
      });
    };
    // 1回の戦いを core に進めさせて、答えと終わりを当てる。hows はいっぱつの数から、解き方を見た1問までの順
    const play = (daysAgo, params, hows, dice) => {
      const mode = params.mode || 'stage';
      let run = CORE.startRun({ mode, ...params, level: STATE.summary(s, now).level });
      for (const solvedBy of hows(CORE.runSummary(run))) {
        run = CORE.runAnswer(CORE.runNextQuestion(run, dice, ctx), { solvedBy });
        answer(daysAgo, mode, run.results[run.results.length - 1]);
      }
      const sum = CORE.runSummary(run);
      if (sum.done) put(daysAgo, { type: 'runEnd', mode, land: params.land, stage: params.stage, cleared: sum.cleared, stars: sum.stars, xp: sum.xp, firstCount: sum.firstCount, comboMax: sum.comboMax, ms: 190000 });
    };
    // ★の数になる、いちばん少ない いっぱつの数。残りは2回目で解き、最後の1問は解き方を見た
    const forStars = stars => ({ total, needFirst }) => {
      const first = stars === 3 ? total : stars === 2 ? Math.ceil(total * 0.8) : needFirst;
      return Array.from({ length: total }, (_, i) => (i < first ? 'first' : i < total - 1 ? 'retry' : 'shown'));
    };
    put(39, { type: 'profile', name: 'ほしぞらをあるくたびびと', onboarded: true });
    const trip = [
      [13, 'pf', 1, 3], [12, 'pf', 2, 3], [11, 'mul', 1, 2], [10, 'pf', 3, 1], [9, 'mul', 2, 3], [7, 'dl', 1, 2], [6, 'pf', 4, 2],
      [5, 'mul', 3, 1], [4, 'dl', 2, 3], [3, 'pf', 5, 3], [2, 'mul', 4, 2], [1, 'pf', 6, 1]
    ];
    for (const [daysAgo, land, stage, stars] of trip) play(daysAgo, { land, stage }, forStars(stars), rng);
    if (hasKotowaza()) {
      play(2, { land: 'kj', stage: 1 }, () => ['shown', 'first', 'first', 'first', 'first'], rng);   // とちゅうで やめた回
      play(1, { mode: 'trial', land: 'kj', stage: 3 }, ({ total }) => Array(total).fill('first'), rng);
    }
    put(1, { type: 'speedEnd', mode: 'vs', rival: 0, shards: 10, won: true, stars: 2, ms: 52000 });
    const today = () => {
      const dice = CORE.makeRng(20261226);
      play(0, { land: 'pf', stage: 6 }, () => ['retry', 'first', 'first', 'first'], dice);
      play(0, { land: 'mul', stage: 5 }, forStars(2), dice);
    };
    // きのうまでに、同じステージを何度も遊んだ分
    const fill = goal => { for (let i = 0; i < 20 && s.xp < goal; i++) put(1, { type: 'runEnd', mode: 'stage', land: 'mul', stage: 4, cleared: true, stars: 2, xp: { first: 0, retry: 0, bonus: 0, total: Math.min(1500, goal - s.xp) }, firstCount: 5, comboMax: 5, ms: 190000 }); };
    // きょうの分を足して、ちょうどレベル20のとちゅうになるように合わせる
    const base = CORE.totalForLevel(20), before = s;
    fill(base);
    today();
    const gain = s.xp - base;
    s = before;
    fill(base + 268 - gain);
    today();
    return s;
  }
  function useDemo(state) {
    STORE.replace(state, clock(), 'import');
    applySettings();
  }

  /* ---------- 設定をこの画面へ当てる ---------- */
  const state = () => STORE.get();
  const summary = () => STATE.summary(state(), clock());
  const settings = () => (STORE && STORE.get() ? STORE.get().settings : { sound: 'mid', motion: 'full', sky: 'auto', breakMin: 0, furigana: true });

  function theme() {
    if (demoSpec && demoSpec.theme) return demoSpec.theme;
    const { sky } = settings();
    return sky === 'auto' ? (darkQuery.matches ? 'night' : 'day') : sky;
  }
  const motion = () => ((demo && demo.still) || calmQuery.matches || settings().motion === 'reduced' ? 'reduced' : 'full');
  function applySettings() {
    const html = doc.documentElement;
    html.dataset.theme = theme();
    html.dataset.motion = motion();
    html.toggleAttribute('data-still', Boolean(demo && demo.still));
    fx.configure({ motion: motion(), volume: VOLUME[settings().sound] });
  }

  /* ---------- 読み上げ・知らせ・帯 ---------- */
  function say(text) {
    const box = el('adv-say');
    box.textContent = '';
    root.setTimeout(() => { box.textContent = text; }, 60);   // 同じ文を続けても読まれるよう、いちど空にする
  }
  function toast(text) {
    const box = h('p', { class: 'adv-toast' }, text);
    el('adv-toasts').replaceChildren(box);
    root.setTimeout(() => box.remove(), 4200);
  }

  const bands = new Map();
  const ASK_GROWNUP = 'おうちの人に この画面を 見せてね';
  // 上の帯。key が同じ物は1つだけ。actions は [{text, run}]、more は次にする事の1行
  function band(key, text, actions, more) {
    if (bands.has(key)) return;
    const box = h('div', { class: 'adv-band', role: 'status' },
      h('div', { class: 'adv-band-text' }, h('p', {}, text), more ? h('p', {}, more) : null),
      h('div', { class: 'adv-band-acts' },
        (actions || []).map(a => h('button', { class: 'adv-btn', onclick: a.run }, a.text)),
        h('button', { class: 'adv-btn', onclick: () => unband(key) }, 'とじる')));
    bands.set(key, box);
    el('adv-bands').append(box);
  }
  function unband(key) {
    const box = bands.get(key);
    if (box) box.remove();
    bands.delete(key);
  }
  const reopen = () => root.location.reload();

  function reportError(error) {
    // 実際の原因は開発者の道具で見られるようにし、画面には次にできる事だけを出す
    if (typeof root.reportError === 'function') root.reportError(error);
    else root.setTimeout(() => { throw error; }, 0);
  }
  function onUnexpected() {
    band('error', 'うまく うごかなかったよ。ここまでの きろくは のこっているよ', [{ text: 'もういちど ひらく', run: reopen }]);
  }
  root.addEventListener('error', e => {
    // 大きさの見張りが1コマおくれた時の知らせは、こわれた事を表さない
    if (/ResizeObserver loop/.test(e.message || '')) return;
    onUnexpected();
  });
  root.addEventListener('unhandledrejection', onUnexpected);

  /* ---------- 確かめの窓 ---------- */
  let closeDialog = null;   // 開いている窓を閉じる関数
  function openDialog(cls, build) {
    if (closeDialog) closeDialog(null);
    return new Promise(done => {
      const before = doc.activeElement;
      const box = h('dialog', { class: 'adv-dialog ' + cls, 'aria-labelledby': 'adv-dialog-title' });
      const close = value => {
        if (closeDialog !== close) return;
        closeDialog = null;
        box.close();
        box.remove();
        if (before && before.isConnected) before.focus({ preventScroll: true });
        done(value);
      };
      closeDialog = close;
      box.append(...build(close, box));
      box.addEventListener('cancel', e => { e.preventDefault(); close(null); });
      box.addEventListener('click', e => { if (e.target === box) close(null); });   // 窓の外を押したら閉じる
      doc.body.append(box);
      box.showModal();
    });
  }
  const dialogActs = ({ cancel, ok, danger }, onCancel, onOk) => h('div', { class: 'adv-dialog-acts' },
    cancel === null ? null : h('button', { class: 'adv-btn', onclick: onCancel }, cancel || 'やめる'),
    h('button', { class: `adv-btn adv-btn--main${danger ? ' adv-btn--alert' : ''}`, onclick: onOk }, ok || 'はい'));
  function ask({ title, body, ok, cancel, danger }) {
    return openDialog('adv-dialog--ask', close => [
      h('h2', { id: 'adv-dialog-title' }, title),
      body ? h('p', {}, body) : null,
      dialogActs({ cancel, ok, danger }, () => close(false), () => close(true))
    ].filter(Boolean)).then(Boolean);
  }
  function prompt({ title, body, label, ok, cancel, check, danger }) {
    return openDialog('adv-dialog--ask', close => {
      const wrong = h('p', { class: 'adv-dialog-wrong', id: 'adv-dialog-wrong', 'data-land': 'mul', role: 'alert', hidden: true });
      const field = h('input', {
        id: 'adv-dialog-input', type: 'text', autocomplete: 'off', 'aria-describedby': 'adv-dialog-wrong',
        onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && !e.repeat) { e.preventDefault(); finish(); } }
      });
      function finish() {
        const text = field.value.trim(), problem = check ? check(text) : '';
        if (!problem) { close(text); return; }
        wrong.textContent = problem;
        wrong.hidden = false;
        field.setAttribute('aria-invalid', 'true');
        field.focus();
      }
      return [
        h('h2', { id: 'adv-dialog-title' }, title),
        body ? h('p', {}, body) : null,
        h('div', { class: 'adv-field' }, h('label', { for: 'adv-dialog-input' }, label), field, wrong),
        dialogActs({ cancel, ok, danger }, () => close(null), finish)
      ].filter(Boolean);
    });
  }

  /* ---------- 画面に結び付くタイマーとキー ---------- */
  // {timers: 止める関数の集まり, keys: [Map…], guard: 離れてよいかを答える関数, covers: [横向きの案内の出入りを聞く関数…], clouds: [クラウド保存の状態を聞く関数…]}
  const newScope = () => ({ timers: new Set(), keys: [], guard: null, covers: [], clouds: [] });
  let scope = newScope();   // 最初の画面を出す前（クラウドの返事を待つ間）に、キーや横向きが来る事もある
  function endScope() {
    for (const stop of [...scope.timers]) stop();
    scope = newScope();
  }
  function timer(start, stop, ms, fn, once) {
    const mine = scope;
    const cancel = () => { stop(id); mine.timers.delete(cancel); };
    const id = start(() => { if (once) mine.timers.delete(cancel); fn(); }, ms);
    mine.timers.add(cancel);
    return cancel;
  }
  const after = (ms, fn) => timer(root.setTimeout.bind(root), root.clearTimeout.bind(root), ms, fn, true);
  const every = (ms, fn) => timer(root.setInterval.bind(root), root.clearInterval.bind(root), ms, fn, false);

  const keyName = k => (k.length === 1 ? k.normalize('NFKC').toLowerCase() : k);
  function keys(map) {
    const mine = scope, table = new Map(Object.entries(map).map(([k, fn]) => [keyName(k), fn]));
    mine.keys.push(table);
    return () => { mine.keys = mine.keys.filter(t => t !== table); };
  }
  const mouseQuery = root.matchMedia('(hover: hover) and (pointer: fine)');
  let keyUsed = false;
  const markKeys = () => doc.documentElement.toggleAttribute('data-keys', keyUsed || mouseQuery.matches);
  function onKey(e) {
    // 名前を打つ画面の中のキーボードは、キーで遊べる端末のしるしにならない
    if (!keyUsed && !(e.target instanceof Element && e.target.closest('input, textarea'))) { keyUsed = true; markKeys(); }
    if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || closeDialog || celebration) return;
    const at = e.target instanceof Element ? e.target : null;
    if (at && at.closest('input, textarea, select')) return;
    if ((e.key === 'Enter' || e.key === ' ') && at && at.closest('button, a[href], summary')) return;
    const table = [...scope.keys].reverse().find(t => t.has(keyName(e.key)));
    if (!table) return;
    e.preventDefault();
    table.get(keyName(e.key))(e);
  }

  /* ---------- 画面の切り替え ---------- */
  const views = new Map();
  let current = null;       // {name, params, root}
  let passing = false;      // 「離れてよい」と答えた後の「戻る」は、もう聞かない

  function view(name, spec) {
    if (!VIEW_LABELS[name]) throw new Error(`知らない画面の名前です: ${name}`);
    views.set(name, spec);
  }
  function stopParticles() {
    fx.ambient(null);
    // 粒を今すぐ消す口は無いので、いちど「ひかえめ」にして消す
    fx.configure({ motion: 'reduced' });
    fx.configure({ motion: motion() });
  }
  function leaveCurrent() {
    if (closeDialog) closeDialog(null);
    endCelebration();
    const old = current && views.get(current.name);
    current = null;
    endScope();
    stopParticles();
    if (!old || !old.leave) return;
    try {
      old.leave();
    } catch (e) {
      reportError(e);   // 前の画面の後始末が落ちても、次の画面は開く
    }
  }
  function focusView(box, label) {
    const head = box.querySelector('h1') || box;
    head.tabIndex = -1;
    head.focus({ preventScroll: true });
    say(label);
    doc.title = `${label} — ぼうけんモード`;
  }
  // 名前の無い画面（きろくを読めない時など）も、これで出す
  function mount(name, params, draw, label) {
    leaveCurrent();
    applySettings();   // 記録が入れかわった後も、今の記録の設定で開く
    if (name === 'play') scope.guard = quitPlay;
    const box = h('section', { class: 'adv-view', 'data-view': name });
    doc.documentElement.dataset.view = name;
    current = { name, params, root: box };
    main.replaceChildren(box);
    root.scrollTo(0, 0);
    draw(box, params);
    focusView(box, label);
  }
  // やりかけの次の答えか終わりが、もう記録に入っている（ほかのまどが先に進めた・書いた直後に閉じた）なら、続きからは答えが入らない。
  // 捨てて新しく始める。終わりまで済んだやりかけ（tally.ended）は、結果を見せるための物なので残す。
  // ただし問題の数が今の決まりに足りない物（前の版で終わった回）は、続きから問題が出てしまうので捨てる
  function freshPlay(params) {
    const run = STORE.session.get();
    if (!run || !run.runId || !RUN_MODES.includes(run.mode)) return params;
    const { applied } = state(), ended = Boolean(run.tally && run.tally.ended);
    if (ended ? isDone(run.run) : !(applied.includes(`${run.runId}:${(run.seq || 0) + 1}`) || applied.includes(`${run.runId}:end`))) return params;
    STORE.session.clear();
    const { resume, ...fresh } = params;
    if (resume) toast(RESTART);
    return fresh;
  }
  function isDone(run) {
    try {
      return CORE.runSummary(run).done;
    } catch (e) {
      return true;   // 形が読めない回は、ここでは決めない。戦いの画面が開けるかで見分ける（開けなければ、殻が捨てて始め直す）
    }
  }
  const RESTART = 'つづきから できなかったから、さいしょから はじめるね';
  function show(name, wanted) {
    const params = name === 'play' ? freshPlay(wanted) : wanted;
    try {
      mount(name, params, views.get(name).enter, VIEW_LABELS[name]);
    } catch (e) {
      if (name === 'play' && STORE.session.get()) {
        // 続きの形が今の版と合わない。残しておくと同じ行き先が開かないままなので、消して新しく始める
        STORE.session.clear();
        toast(RESTART);
        const { resume, ...fresh } = params;
        show('play', fresh);
        return;
      }
      reportError(e);
      if (name !== 'home') { show('home', {}); return; }
    }
    if (current && VIEW_LABELS[current.name]) STORE.viewName.set(current.name);
    if (name === 'play' || name === 'speed') { clearRibbon(); unband('adopt'); }   // 帯が、次の問題や秒読みに かぶらないように
    tellApart();
    touchCloud();
  }

  const entry = (name, params) => ({ adv: true, name, params });
  function keepScroll() {
    if (root.history.state && root.history.state.adv) root.history.replaceState({ ...root.history.state, scroll: root.scrollY }, '');
  }
  function go(name, params) {
    const to = VIEW_LABELS[name] ? name : 'home';
    let p = params || {};
    if (!views.has(to)) {
      toast(`「${VIEW_LABELS[to]}」は じゅんび中だよ。もうすこし まってね`);
      return false;
    }
    if (to === 'play') p = freshPlay(p);
    if (to === 'play' && p.mode !== 'chest' && !p.resume && summary().limitReached) {
      showLimit();
      return false;
    }
    const from = current && current.name;
    // 終わった戦い・案内と、同じ画面の中の切り替えは、履歴に重ねない
    const replace = !from || from === 'play' || from === 'onboard' || from === to;
    keepScroll();
    root.history[replace ? 'replaceState' : 'pushState'](entry(to, p), '');
    show(to, p);
    return true;
  }
  const LIMIT_TEXT = Object.freeze({ title: 'きょうは ここまで。また あした', body: 'きょうの ぼうけんは おしまい。あつめた物は ずかんで 見られるよ。' });
  async function showLimit() {
    const see = await ask({ ...LIMIT_TEXT, ok: 'ずかんを 見る', cancel: 'とじる' });
    if (see) go('zukan');
  }
  const QUIT_TEXT = Object.freeze({ title: 'ぼうけんを ここで やめる？', body: 'この回の けいけんちは 入らないよ。見つけた 物は ずかんに のこるよ。', ok: 'やめる', cancel: 'つづける' });
  const quitFor = mode => (STATE.keeps(mode, 'zukan') ? QUIT_TEXT : { ...QUIT_TEXT, body: 'この回の けいけんちは 入らないよ。' });
  // play の、はじめから入っている確かめ。やりかけが無ければ聞かない
  function quitPlay() {
    const run = STORE.session.get();
    if (!run || !RUN_MODES.includes(run.mode)) return true;
    return ask(quitFor(run.mode))
      .then(yes => { if (yes) STORE.session.clear(); return yes; });
  }
  const guardLeave = fn => { scope.guard = fn; };
  function askGuard() {
    if (!scope.guard) return true;
    try {
      return scope.guard();
    } catch (e) {
      reportError(e);   // 答えられない画面に閉じこめない
      return true;
    }
  }
  async function leave(name, params) {
    const here = current;
    if (!await askGuard() || current !== here) return false;
    return go(name, params);
  }
  async function onBack(e) {
    const to = e.state;
    if (!to || !to.adv || !current) return;
    const answer = passing || askGuard();
    if (answer !== true) {
      const here = current;
      root.history.pushState(entry(here.name, here.params), '');   // 答えが出るまで、今の画面にとどまる
      if (!await answer || current !== here) return;
      passing = true;
      root.history.back();
      return;
    }
    passing = false;
    show(views.has(to.name) ? to.name : 'home', to.params || {});
    if (to.scroll) root.scrollTo(0, to.scroll);
  }

  /* ---------- 円が閉じて開く ---------- */
  let iris = null;
  function closeIris(x, y, land) {
    if (motion() === 'reduced') return Promise.resolve();
    iris = h('div', { class: 'adv-iris', 'data-land': land, vars: { '--adv-x': x + 'px', '--adv-y': y + 'px' } });
    doc.body.append(iris);
    return iris.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.6,0,.9,.5)', fill: 'both' }).finished;
  }
  function openIris() {
    const box = iris;
    iris = null;
    if (!box) return;
    box.style.setProperty('--adv-x', '50vw');
    box.style.setProperty('--adv-y', '42vh');
    box.animate([{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: 460, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' }).finished.then(() => box.remove());
  }
  function pointOf(from) {
    if (from && Number.isFinite(from.x)) return from;
    const node = from || doc.activeElement;
    return node && node !== doc.body ? centerOf(node) : { x: innerWidth / 2, y: innerHeight / 2 };
  }
  async function depart(fn, options) {
    if (iris) return false;   // 二度押し
    const { from, land } = options || {}, { x, y } = pointOf(from), here = current;
    sfx('go');
    await closeIris(x, y, land || 'dl');
    const still = current === here;
    try {
      if (still) fn();
    } finally {
      openIris();
    }
    return still;
  }
  function enterPlay(params, from) {
    const start = () => go('play', params);
    if (!views.has('play') || (params.mode !== 'chest' && summary().limitReached)) return Promise.resolve(start());
    return depart(start, { from, land: params.land });
  }

  /* ---------- 保存 ---------- */
  let eidNo = 0;
  const newEid = type => `${type}:${clock().toString(36)}:${Math.random().toString(36).slice(2, 8)}:${(eidNo += 1)}`;
  const sent = new Set();   // このまどが入れた eid。2度送っても、ほかのまどと取り違えない
  let goingHome = false;   // 記録が食い違った後、ホーム（やり直した記録なら、はじめての案内）へ移り終えるまで。前の記録の答えを、新しい記録に入れない
  function toHomeSoon(dropSession) {
    if (goingHome) return;
    goingHome = true;
    // 呼んだ画面の処理が終わってから移る（その画面のタイマーも、移る時にまとめて止まる）
    root.setTimeout(() => {
      try {
        go(state() && !state().onboarded ? 'onboard' : 'home');
        if (dropSession) STORE.session.clear();   // 離れる時に画面が書いた分も消えるよう、移った後で
      } finally {
        goingHome = false;
      }
    }, 0);
  }
  const PROBLEMS = {
    full: () => band('save', 'いま きろくを ほぞん できないみたい。このまま あそべるけれど、とじると きょうの分が 消えるかも', null, ASK_GROWNUP),
    newer: () => band('save', 'あたらしい 版の きろくが あるよ。このアプリを 新しく してください', [{ text: 'もういちど ひらく', run: reopen }]),
    gone: () => band('save', 'ほぞんしてあった きろくが 見つからないよ。いまの きろくを もういちど 書けるよ', [{ text: 'いまの きろくを 書く', run: writeAgain }]),
    conflict: () => {
      band('conflict', 'ほかの まどで きろくが 入れかわったから、読み直したよ');
      toHomeSoon(true);
    }
  };
  function writeAgain() {
    unband('save');
    if (STORE.replace(state(), clock(), 'restore').ok) { toast('きろくを 書いたよ'); touchCloud(); }
    else PROBLEMS.full();
  }
  function commit(ev) {
    if (goingHome) return null;
    const r = STORE.commit({ ...ev, eid: ev.eid || newEid(ev.type) }, clock());
    if (r.problem) PROBLEMS[r.problem]();
    else { unband('save'); touchCloud(); }
    if (ev.type === 'settings') applySettings();
    if (r.problem === 'conflict') return null;
    if (r.applied && ev.eid) sent.add(ev.eid);
    if (!r.applied && ev.eid && !sent.has(ev.eid) && state() && state().applied.includes(ev.eid)) {
      // やりかけは、先に進めたまどが使っているので消さない
      toast('ほかの まどで すすんでいるよ');
      toHomeSoon(false);
      return null;
    }
    return r.rewards;
  }
  function onOtherTab(e) {
    if (demo || !state()) return;
    const r = STORE.externalChange(e.key);
    if (!current) return;   // 画面を始める前。読み直した記録で始まる
    if (r.problem) PROBLEMS[r.problem]();
    if (r.changed && !r.problem) { applySettings(); redraw(); }
  }
  // 見ている物だけの画面を、今の記録で描き直す（フォーカスと読み上げは動かさない）
  const calm = () => Boolean(current && ['home', 'map'].includes(current.name) && !closeDialog && !celebration);
  function redraw() {
    if (!calm()) return;
    const { name, params, root: box } = current;
    endScope();
    box.replaceChildren();
    views.get(name).enter(box, params);
  }
  // ことわざのデータが、始めた後に届いた。見ている画面が「おやすみ」のままにならないよう、描き直す
  function wordsArrived() {
    if (adoptedEarly && hasKotowaza()) runAll(adopters);
    if (!hasKotowaza() || !current || closeDialog || celebration) return;
    const { name, params, root: box } = current;
    if (name === 'play' && box.querySelector('.adv-trouble') && STORE.session.get()) show('play', { ...params, resume: true });
    else if (name === 'zukan' || name === 'tower') show(name, params);
    else redraw();
  }

  /* ---------- クラウド保存（いつ動かすかと、画面での見せ方。中身は adventure-sync.js） ---------- */
  let sync = null;        // 見本の時・部品が読めない時・保存が使えない端末では null のまま
  let demoCloud = null;   // 見本で見せる、決まった状態
  let toldApart = false;  // 食い違いの帯は、1回の起動に1度
  let adoptedEarly = false;   // ことわざのデータが届く前に取り込んだ
  const adopters = [];
  const onAdopt = fn => { adopters.push(fn); };
  const linked = () => Boolean(sync && sync.configured());
  const touchCloud = () => { if (linked()) sync.touch(); };
  function runAll(list) {
    for (const fn of [...list]) {
      try {
        fn();
      } catch (e) {
        reportError(e);   // 1つが落ちても、残りは呼ぶ
      }
    }
  }
  function startCloud() {
    const storage = localStore();
    if (!root.ADV_SYNC || !storage) return;
    sync = root.ADV_SYNC.init({
      store: STORE, state: STATE, core: CORE, storage, now: clock,
      quiet: () => calm() && !iris && !goingHome && !doc.hidden,   // 自動で送ってよい時。取り込みは、これを待たない
      onAdopt: adopted, onStatus: cloudChanged
    });
  }
  function adopted(kind) {
    if (kind === 'tab') {   // ほかの窓の入れかえを、storage の出来事より先に見つけた
      if (current) PROBLEMS.conflict();
      return;
    }
    adoptedEarly = !hasKotowaza();
    runAll(adopters);
    if (kind !== 'boot' && kind !== 'auto') return;   // 保護者が選んだ時は、押した画面が知らせて移る
    band('adopt', 'ほかの スマホや タブレットの つづきから はじめるよ');
    if (kind !== 'auto') return;
    // 保護者の画面は、その場で描き直す。開いていた確かめの窓も閉じる（窓が指す控えの並びが変わっている）
    if (current && current.name === 'parent') {
      const y = root.scrollY;
      go('parent');
      root.scrollTo(0, y);
      return;
    }
    if (keepTyped) keepTyped();   // ホームへ移り始めると、もう書けない
    toHomeSoon(true);
  }
  function cloudChanged() {
    if (!sync) return;
    tellApart();
    runAll(scope.clouds);
  }
  // 子どもへの知らせは、ホームか地図で落ち着いている時だけ。解けたら消す
  function tellApart() {
    if (!linked()) { unband('apart'); return; }
    const { kind } = sync.status();
    if (kind !== 'conflict') { if (kind !== 'busy') unband('apart'); return; }
    if (toldApart || !calm()) return;
    toldApart = true;
    band('apart', 'ほかの スマホや タブレットと きろくが ちがうみたい。おうちの人に 見せてね');
  }
  // 専用リンクの # を受け取って、すぐ URL から消す（合言葉を残さない）。無ければ ''
  function takeHash() {
    const { hash, pathname, search } = root.location;
    if (!/^#sync=/.test(hash)) return '';
    const here = current && views.has(current.name) ? entry(current.name, current.params) : root.history.state;
    root.history.replaceState(here, '', pathname + search);
    return hash;
  }
  const LINK_PROBLEMS = { bad: 'このリンクは使えません。クラウド保存の設定は変えていません', full: 'クラウド保存の設定を保存できませんでした' };
  function takeLink(text) {
    const r = demo ? { ok: false, problem: 'bad' } : sync ? sync.takeLink(text) : { ok: false, problem: 'full' };
    toast(r.ok ? 'クラウド保存をはじめました' : LINK_PROBLEMS[r.problem]);
    return r.ok;
  }
  function link(text) {
    const ok = takeLink(text);
    if (ok) sync.syncNow();
    return ok;
  }
  let hiddenAt = 0;
  const AWAY_MS = 15000;   // これより長く隠れていたら、戻った時に読み直す
  function watchCloud() {
    const on = fn => () => { if (linked() && state()) fn(); };
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) hiddenAt = Date.now();
      if (!linked() || !state()) return;
      if (doc.hidden) sync.flush();
      else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) sync.syncNow();
    });
    root.addEventListener('pagehide', on(() => sync.flush()));
    root.addEventListener('online', on(() => sync.syncNow()));
  }
  const cloud = {
    ready: () => Boolean(demo || sync),
    configured: () => (demoCloud ? demoCloud.kind !== 'off' : linked()),
    status: () => demoCloud || (sync ? sync.status() : { kind: 'off', at: null, conflict: null }),
    link,
    watch: fn => { scope.clouds.push(fn); },
    show(status) { if (demo) { demoCloud = status; runAll(scope.clouds); } },
    stop() { if (demo) cloud.show({ kind: 'off', at: null, conflict: null }); else if (sync) sync.stop(); },
    syncNow: () => (demo ? Promise.resolve(cloud.status()) : sync.syncNow()),
    // 選べなかった時は、読み直して、選ぶ所をまた出す
    choose: which => (demo ? answerDemo() : sync.choose(which).then(r => { if (!r.ok) sync.syncNow(); return r; })),
    repair: () => (demo ? answerDemo() : sync.repair())
  };
  function answerDemo() {
    cloud.show({ kind: 'ok', at: clock(), conflict: null });
    return Promise.resolve({ ok: true, problem: null });
  }

  /* ---------- 景色の絵（時刻と国の色は CSS が class に当てる） ---------- */
  const scene = (w, h2, inner) => `<svg viewBox="0 0 ${w} ${h2}" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false">${inner}</svg>`;
  const tree = (x, y, s, cls) => `<g class="sc-line"><path class="sc-trunk" d="M${x - 5 * s} ${y}V${y - 34 * s}H${x + 5 * s}V${y}Z"/>` +
    `<path class="${cls}" d="M${x} ${y - 112 * s}C${x + 30 * s} ${y - 112 * s} ${x + 46 * s} ${y - 82 * s} ${x + 38 * s} ${y - 56 * s}C${x + 50 * s} ${y - 28 * s} ${x + 18 * s} ${y - 18 * s} ${x} ${y - 24 * s}C${x - 18 * s} ${y - 18 * s} ${x - 50 * s} ${y - 28 * s} ${x - 38 * s} ${y - 56 * s}C${x - 46 * s} ${y - 82 * s} ${x - 30 * s} ${y - 112 * s} ${x} ${y - 112 * s}Z"/></g>`;
  const house = (x, y, s) => `<g class="sc-line"><path class="sc-wall" d="M${x - 30 * s} ${y}V${y - 34 * s}H${x + 30 * s}V${y}Z"/>` +
    `<path class="sc-roof" d="M${x - 46 * s} ${y - 32 * s}Q${x - 22 * s} ${y - 40 * s} ${x - 14 * s} ${y - 64 * s}H${x + 14 * s}Q${x + 22 * s} ${y - 40 * s} ${x + 46 * s} ${y - 32 * s}Z"/>` +
    `<path class="sc-lit" d="M${x - 16 * s} ${y - 24 * s}h${13 * s}v${13 * s}h${-13 * s}ZM${x + 5 * s} ${y - 24 * s}h${12 * s}v${24 * s}h${-12 * s}Z"/></g>`;
  const PLACE = {
    pf: scene(200, 170, tree(52, 162, 0.95, 'sc-leaf2') + tree(150, 162, 1.05, 'sc-leaf2') + tree(102, 166, 1.35, 'sc-leaf')),
    mul: scene(200, 170, '<g class="sc-line"><path class="sc-rock2" d="M84 166L138 58L196 166Z"/><path class="sc-snow" d="M138 58L120 94L132 88L140 98L150 86L157 94Z"/>' +
      '<path class="sc-rock" d="M4 166L76 18L148 166Z"/><path class="sc-snow" d="M76 18L52 67L66 60L76 74L88 58L101 69Z"/></g><path class="sc-road" d="M60 166Q92 148 66 132T84 100" stroke-width="7" stroke-dasharray="2 13"/>'),
    dl: scene(200, 170, '<g class="sc-line"><path class="sc-stone2" d="M38 166V92H64V166ZM136 166V92H162V166Z"/><path class="sc-roof" d="M32 94L51 62L70 94ZM130 94L149 62L168 94Z"/>' +
      '<path class="sc-stone" d="M64 166V58H56V38H72V48H84V38H116V48H128V38H144V58H136V166Z"/><path d="M100 38V8"/><path class="sc-lit" d="M86 166V136Q100 118 114 136V166ZM80 76h14v18H80ZM106 76h14v18h-14Z"/></g>' +
      '<path class="sc-flag sc-lit" d="M100 8L132 17L100 27Z" stroke="#1b2440" stroke-width="3"/>'),
    kj: scene(200, 170, house(48, 164, 0.95) + house(156, 164, 0.9) + house(102, 168, 1.35))
  };
  const ABOUT = { pf: '数の生き物を 素数で わろう', mul: '2けたの かけ算を のぼろう', dl: 'まとめて かける わざを みがこう', kj: 'むかしからの ことばを あつめよう' };
  const LANDS = Object.fromEntries(LAND_KEYS.map(land => [land, {
    name: CORE.LAND_NAMES[land], about: ABOUT[land], place: PLACE[land],
    // 色の持ち主は CSS。粒の色のように、値そのものが要る時だけ読む
    get color() {
      const probe = h('i', { 'data-land': land, hidden: true });
      doc.body.append(probe);
      const value = root.getComputedStyle(probe).getPropertyValue('--adv-land').trim();
      probe.remove();
      return value;
    }
  }]));
  const OPENS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 9l7 7 7-7"/></svg>';   // 押すと窓が開く印
  const HILLS = '<svg viewBox="0 0 1200 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">' +
    '<path class="sc-hill3" d="M0 70Q160 20 330 62T660 50T960 66T1200 40V220H0Z"/><path class="sc-hill2" d="M0 112Q220 62 470 104T900 92T1200 108V220H0Z"/>' +
    '<path class="sc-hill1" d="M0 176Q300 104 600 112T1200 172V220H0Z"/>' +
    '<path class="sc-path" d="M520 220C560 180 690 176 640 148C600 128 520 124 574 104C610 92 640 90 622 78L632 78C660 92 636 100 606 110C570 122 668 126 716 150C764 180 660 190 690 220Z"/></svg>';
  const CLOUD = scene(160, 70, '<path class="sc-cloud" d="M28 62C6 62 4 38 26 36C26 14 58 8 68 24C80 4 118 8 116 32C144 28 152 62 128 62Z"/>');

  function skyPhase() {
    if (theme() === 'night' && (demo || settings().sky === 'night')) return 'yoru';
    if (settings().sky === 'day') return 'hiru';
    const hour = new Date(clock()).getHours();
    return hour < 5 || hour >= 19 ? 'yoru' : hour < 8 ? 'asa' : hour < 16 ? 'hiru' : 'yuu';
  }

  /* ---------- 相棒 ---------- */
  const TRICKS = [
    { line: 'くるりん！', burst: 'sparkle', frames: [{ transform: 'none' }, { transform: 'translateY(6%) scale(1.12,.84)', offset: 0.18 }, { transform: 'translateY(-46%) rotate(180deg)', offset: 0.5 }, { transform: 'translateY(0) rotate(360deg) scale(1.1,.86)', offset: 0.82 }, { transform: 'rotate(360deg)' }], ms: 950 },
    { line: 'ぴょん ぴょん！', burst: 'star', frames: [{ transform: 'none' }, { transform: 'translateY(-26%) rotate(-10deg)', offset: 0.22 }, { transform: 'scale(1.12,.86)', offset: 0.42 }, { transform: 'translateY(-38%) rotate(12deg)', offset: 0.66 }, { transform: 'scale(1.1,.88)', offset: 0.86 }, { transform: 'none' }], ms: 1000 },
    { line: 'ごろごろ〜', burst: 'sparkle', frames: [{ transform: 'none' }, { transform: 'translateX(-52%) rotate(-360deg)', offset: 0.42 }, { transform: 'translateX(44%) rotate(0deg)', offset: 0.8 }, { transform: 'none' }], ms: 1300 },
    { line: 'せのび〜〜', burst: 'star', frames: [{ transform: 'none' }, { transform: 'scale(1.22,.62)', offset: 0.28 }, { transform: 'scale(.8,1.34)', offset: 0.56 }, { transform: 'scale(1.08,.92)', offset: 0.78 }, { transform: 'none' }], ms: 1050 }
  ];
  const HIDE_AND_SEEK = { line: 'ばあ！ びっくりした？', burst: 'confetti', frames: [{ transform: 'none' }, { transform: 'translateY(8%) scale(1.2,.7)', offset: 0.12 }, { transform: 'translateY(110%) scale(.7)', offset: 0.26 }, { transform: 'translateY(110%) scale(.7)', offset: 0.62 }, { transform: 'translateY(-50%) scale(1.25)', offset: 0.78 }, { transform: 'scale(1.1,.86)', offset: 0.92 }, { transform: 'none' }], ms: 1900 };

  function buddy(form, idleMood) {
    const body = h('span', { class: 'adv-buddy-body' }, art(ART.companion(form, idleMood)));
    const bubble = h('span', { class: 'adv-bubble', hidden: true });
    let pokes = 0, busy = false;
    const button = h('button', { class: 'adv-buddy', 'aria-label': `相棒の ${ART.COMPANION_FORMS[form - 1].name}を つつく`, onclick: poke }, body);
    function poke() {
      if (busy) return;
      busy = true;
      pokes += 1;
      const act = pokes % 5 === 0 ? HIDE_AND_SEEK : TRICKS[(pokes - 1) % TRICKS.length];
      const quiet = motion() === 'reduced', ms = quiet ? 0 : act.ms;
      body.firstChild.replaceWith(art(ART.companion(form, 'trick')));
      sfx('combo', pokes);
      if (!quiet) body.animate(act.frames, { duration: ms, easing: 'ease-in-out' });
      after(ms * 0.8, () => {
        const c = centerOf(button);
        fx.burst(act.burst, c.x, c.top + 30, act.burst === 'confetti' ? { count: 90 } : undefined);
        sfx(act.burst === 'confetti' ? 'win' : 'star');
        bubble.textContent = act.line;
        bubble.hidden = false;
        say(act.line);
      });
      after(ms + 1500, () => {
        body.firstChild.replaceWith(art(ART.companion(form, 'happy')));
        bubble.hidden = true;
        busy = false;
      });
      after(ms + 3600, () => { if (!busy) body.firstChild.replaceWith(art(ART.companion(form, 'idle'))); });
    }
    return h('div', { class: 'adv-buddy-spot' }, bubble, button);
  }

  /* ---------- ホーム ---------- */
  let shownXp = null;   // 前にホームで見せた経験値。戻って来た時に、そこから帯を伸ばす

  const stageName = stage => (stage === BOSS ? 'ボス' : `ステージ${stage}`);
  // ことわざのデータが読めない時は里を飛ばす。ほかの選び方は ADV_STATE の答えのまま
  function nextStop() {
    const next = STATE.nextTarget(state(), hasKotowaza() ? undefined : { without: ['kj'] });
    return next.kind === 'tower'
      ? { ...next, params: { mode: 'tower', floor: next.floor }, text: `むげんの塔 ${next.floor}階`, how: '' }
      : { ...next, params: stageParams(next), text: `${LANDS[next.land].name} ${stageName(next.stage)}`, how: howText(next) };
  }
  const stageParams = ({ land, stage, practice, assist }) => ({ mode: 'stage', land, stage, ...(practice ? { practice } : {}), ...(assist ? { assist } : {}) });
  const detourWords = ({ land, stage, reason }) => (reason === 'stars' ? [`${LANDS[land].name} ${stageName(stage)}で`, '★を ふやそう'] : [`さきに ${LANDS[land].name} ${stageName(stage)}で`, 'ちからを ためよう']);
  const howText = ({ land, stage, practice, assist, detour, reason }) => (detour ? detourWords({ land, stage, reason }).join(' ') : practice ? `${stageName(stage)}で れんしゅう${assist ? '（ヒントつき）' : ''}` : assist ? 'ヒントつきで ちょうせん' : '');
  // その国の中で、次に押すマス。全部クリアした国では null（回り道の行き先になっている時を除く）
  function landTarget(land) {
    const next = nextStop();
    if (next.detour && next.land === land) return next;
    const target = STATE.nextTarget({ ...state(), last: { land } });
    return target.land === land ? target : null;
  }
  const nextText = next => (next.detour ? detourWords(next).flatMap((t, i) => [i ? ' ' : null, h('span', {}, rt(t))]) : next.practice
    ? [h('span', {}, rt(`${LANDS[next.land].name}の ボスに そなえて`)), ' ', h('span', {}, next.how)]
    : next.assist ? [h('span', {}, rt(next.text)), ' ', h('span', {}, next.how)] : [h('span', {}, rt(`${next.text}へ`))]);

  const guardSize = floor => (CORE.towerPass(floor) === CORE.RULES.TOWER_QUESTIONS ? 3 : CORE.towerD(floor) > CORE.RULES.TOWER_D_MAX / 2 ? 2 : 1);

  /* 道しるべ。印は、開く遊び・進化・称号で変わる */
  const MILE_ICON = { unlock: m => UNLOCKS[m.what](m).picture, evolve: m => ART.companion(m.form, 'idle'), title: m => ART.titleBadge(m.no) };
  function milestoneText(level) {
    const m = CORE.nextMilestone(level);
    return m ? `つぎは レベル${m.level}で ${m.label}` : '';
  }
  function milestone(level) {
    const m = CORE.nextMilestone(level);
    return m && h('p', { class: 'adv-milestone', 'data-kind': m.kind }, art(MILE_ICON[m.kind](m)), h('span', {}, h('span', {}, `つぎは レベル${m.level}で`), ' ', rt(m.label)));
  }

  function xpBar(sum) {
    const last = shownXp && shownXp.level === sum.level ? shownXp.into / sum.need : 0;
    const now = sum.need ? sum.into / sum.need : 1;
    shownXp = { level: sum.level, into: sum.into };
    const text = sum.need ? `次の レベルまで あと ${sum.need - sum.into}` : 'さいこう レベル！';
    const fill = h('span', { class: 'adv-xp-fill', vars: { '--adv-v': now } });
    if (motion() === 'full') fill.animate([{ transform: `scaleX(${last})` }, { transform: `scaleX(${now})` }], { duration: 1100, delay: 350, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    return [
      h('span', { class: 'adv-xp', role: 'progressbar', 'aria-label': 'けいけんち', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.floor(now * 100), 'aria-valuetext': text }, fill),
      h('span', { class: 'adv-xp-text' }, text)
    ];
  }

  const scenery = phase => [
    h('div', { class: 'adv-light', 'aria-hidden': 'true' }),
    phase === 'yoru' ? h('div', { class: 'adv-stars', 'aria-hidden': 'true' }) : null,
    [1, 2, 3].map(i => art(CLOUD, 'adv-cloud adv-cloud' + i)),
    art(HILLS, 'adv-hills')
  ];
  function world(sum) {
    const phase = skyPhase();
    const hour = new Date(clock()).getHours();
    const sleepy = phase === 'yoru' && (hour >= 21 || hour < 5);
    return h('div', { class: 'adv-world', 'data-sky': phase },
      scenery(phase),
      LAND_KEYS.map(l => art(PLACE[l], 'adv-place adv-place--' + l)),
      buddy(sum.form, sleepy ? 'sleepy' : 'idle'));
  }
  function playHomeAir() {
    const season = fx.ambientForDate(new Date(clock()));
    fx.ambient((skyPhase() === 'yoru' ? ['stars', 'shooting', season] : [season]).filter(Boolean));
  }

  // 遊び方ごとの★の数。ホーム・地図の頭・「あそびかた」の窓で使う。tiers は summary の物
  const starsOf = (tiers, tier, land) => (tier === 'stage' ? STAGES.reduce((n, i) => n + state().lands[land].stages[i].stars, 0) : tiers[tier][land].stars);
  function landRow(s, land, tiers) {
    const stages = STAGES.map(i => s.lands[land].stages[i]);
    const cleared = stages.filter(x => x.clears > 0).length, stars = starsOf(tiers, 'stage', land);
    const closed = land === 'kj' && !hasKotowaza();
    return h('li', { 'data-land': land }, h('button', {
      class: 'adv-land', 'aria-disabled': closed ? 'true' : null,
      onclick: () => { sfx('tap'); if (closed) toast('ことわざの データが 読みこめなかったよ。ひらき直すと 入れるかも'); else go('map', { land }); }
    },
      h('span', { class: 'adv-land-mark' }, art(ART.landView(land), 'adv-land-view'), art(ART.landEmblem(land), 'adv-land-emblem')),
      h('span', { class: 'adv-land-name' }, rt(LANDS[land].name)),
      h('span', { class: 'adv-land-road', 'aria-hidden': 'true' }, stages.map((x, i) => h('i', { 'data-on': x.clears > 0 ? '1' : null, 'data-boss': i === BOSS - 1 ? '1' : null }))),
      h('span', { class: 'adv-land-line' },
        h('span', { class: 'adv-land-count' }, closed ? 'いまは おやすみ' : `${cleared}/${STAGES.length} クリア`),
        h('span', { class: 'adv-land-stars' }, art(ART.star(stars > 0, 'ほし'), 'adv-inline'), `${stars}`)),
      closed ? null : tierStars(tiers, land)));
  }
  // ふつうの ほかの遊び方の★。1回でも終えた国だけ、国の行の下に小さく出す
  function tierStars(tiers, land) {
    const list = Object.keys(TIERS).filter(tier => tier !== 'stage' && tierOf(tier).lands.includes(land) && tiers[tier][land].plays > 0);
    return list.length ? h('span', { class: 'adv-land-tiers' }, list.map(tier => h('span', tierMarks(tier), h('b', {}, rt(TIERS[tier])), h('span', {}, art(ART.star(starsOf(tiers, tier, land) > 0, 'ほし'), 'adv-inline'), `${starsOf(tiers, tier, land)}`)))) : null;
  }

  // クエストの中身ができる画面へ。どの遊びかは、ADV_STATE のクエストの表（cost）から読む
  function openQuest(id, sum, from) {
    const { cost } = STATE.QUESTS.find(q => q.id === id), next = nextStop();
    if (cost.vs) { go('speed'); return; }
    if (cost.tower) { go('tower'); return; }
    if (cost.review) {
      if (sum.reviewDue) enterPlay({ mode: 'review' }, from); else toast('いま できる リベンジは ないよ。まよった 問題は あしたから もどってくるよ');
      return;
    }
    const today = (state().days[sum.day] || { lands: [] }).lands;
    const fresh = LAND_KEYS.find(l => !today.includes(l) && (l !== 'kj' || hasKotowaza()));
    go('map', { land: (id === 'lands2' && today.length ? fresh : null) || next.land || state().last.land });
  }
  function questNote(sum) {
    return h('section', { class: 'adv-quests', 'aria-labelledby': 'adv-quests-title' },
      h('h2', { id: 'adv-quests-title' }, sum.questAll ? 'きょうの クエスト ぜんぶ できた！' : 'きょうの クエスト'),
      h('ul', {}, sum.quests.map(q => h('li', { 'data-done': q.done ? '1' : null },
        h('button', { class: 'adv-quest', onclick: e => { sfx('tap'); openQuest(q.id, sum, e.currentTarget); } },
          h('span', { class: 'adv-quest-text' }, q.text),
          h('span', { class: 'adv-quest-count' }, q.done ? 'できた！' : `${q.progress}/${q.goal}`),
          h('span', { class: 'adv-quest-bar', 'aria-hidden': 'true' }, h('span', { vars: { '--adv-v': q.done ? 1 : q.progress / q.goal } })))))));
  }
  function streakLine(sum) {
    const { count, tickets, today, broken } = sum.streak;
    const text = broken ? 'また きょうから かぞえよう' : count === 0 ? '1つ あそぶと 1日め！' : today ? 'きょうの ぶんは できたよ' : 'きょう 1つ あそぶと つづくよ';
    return h('section', { class: 'adv-streak', 'aria-labelledby': 'adv-streak-title' },
      h('h2', { id: 'adv-streak-title' }, h('b', {}, String(count)), '日 つづいているよ'),
      h('p', {}, text),
      h('div', { class: 'adv-tickets' },
        [0, 1].map(i => h('span', { class: 'adv-ticket', 'data-on': i < tickets ? '1' : null }, art(ART.ticket()))),
        h('span', {}, `お休み券 ${tickets}まい`)));
  }

  function placeRow({ name, sub, lock, badge, picture, run }) {
    return h('li', {}, h('button', {
      class: 'adv-row', 'aria-disabled': lock ? 'true' : null,
      onclick: e => { sfx('tap'); if (lock) toast(`「${name}」は Lv${lock}で ひらくよ`); else run(e.currentTarget); }
    },
      art(lock ? ART.lockIcon() : picture, 'adv-row-mark'),
      h('span', { class: 'adv-row-body' },
        h('span', { class: 'adv-row-words' }, h('span', { class: 'adv-row-name' }, rt(name)), h('span', { class: 'adv-row-sub' }, lock ? `Lv${lock}で ひらくよ` : sub)),
        badge ? h('span', { class: 'adv-row-badge' }, badge) : null)));
  }

  // 主ボタンのすぐ下の副ボタン。相手は、いま挑める中でいちばん先のライバル
  function speedButton(sum) {
    const lock = sum.unlocks.speed ? 0 : CORE.UNLOCK_LEVEL.speed, rival = Math.max(0, sum.rivalsOpen.lastIndexOf(true));
    return h('button', {
      class: 'adv-btn adv-btn--speed', 'aria-disabled': lock ? 'true' : null,
      onclick: () => { sfx('tap'); if (lock) toast(`素数スピードは レベル${lock}で ひらくよ`); else go('speed'); }
    },
      art(lock ? ART.lockIcon() : rivalArt(rival, 'happy'), 'adv-speed-face'),
      h('span', { class: 'adv-speed-words' }, lock ? [h('span', {}, rt('素数スピード')), ' ', h('small', {}, `レベル${lock}で ひらくよ`)] : [h('span', {}, rt('素数スピードで')), ' ', h('span', {}, 'きょうそう')]));
  }

  view('home', {
    enter(box) {
      const s = state(), sum = summary(), next = nextStop();
      const lockOf = what => (sum.unlocks[what] ? 0 : CORE.UNLOCK_LEVEL[what]);
      box.append(
        world(sum),
        h('div', { class: 'adv-page adv-home' },
          h('div', { class: 'adv-status' },
            art(ART.titleBadge(sum.title.no), 'adv-status-badge'),
            h('div', { class: 'adv-status-who' },
              h('h1', {}, s.name || NO_NAME),
              h('p', { class: 'adv-status-title' }, h('span', {}, rt(`${sum.title.name}・`)), h('span', {}, sum.rank))),
            h('p', { class: 'adv-status-level' }, 'Lv', h('b', {}, String(sum.level))),
            h('div', { class: 'adv-status-xp' }, xpBar(sum), milestone(sum.level))),
          h('div', { class: 'adv-start', 'data-land': next.land || 'dl' },
            h('button', { class: 'adv-btn adv-btn--main adv-btn--start', 'aria-describedby': 'adv-next', onclick: e => enterPlay(next.params, e.currentTarget) }, 'ぼうけんに出る'),
            h('p', { id: 'adv-next' }, nextText(next)),
            speedButton(sum)),
          h('div', { class: 'adv-home-cols' },
            h('div', { class: 'adv-home-main' },
              h('h2', { class: 'adv-h2' }, '4つの 国'),
              h('ul', { class: 'adv-lands' }, LAND_KEYS.map(l => landRow(s, l, sum.tiers)))),
            h('div', { class: 'adv-home-side' }, questNote(sum), streakLine(sum))),
          h('h2', { class: 'adv-h2' }, 'うでだめし'),
          h('ul', { class: 'adv-rows' },
            sum.reviewDue ? placeRow({ name: 'リベンジ', sub: 'まえに まよった 問題に もういちど', badge: `${sum.reviewDue}問`, picture: ART.medal('gold'), run: from => enterPlay({ mode: 'review' }, from) }) : null,
            placeRow({ name: 'ちからだめし', sub: 'とじている マスへ とびこそう', lock: lockOf('trial'), picture: ART.star(true), run: () => go('map', { land: next.land || s.last.land, trial: true }) }),
            placeRow({ name: 'むげんの塔', sub: sum.unlocks.tower ? `いま ${s.tower.floor}階` : '', lock: lockOf('tower'), picture: PLACE.dl, run: () => go('tower') })),
          h('nav', { class: 'adv-shelf', 'aria-label': 'ずかんと せってい' },
            h('button', { class: 'adv-btn', onclick: () => { sfx('tap'); go('zukan'); } }, 'ずかん'),
            h('button', { class: 'adv-btn', onclick: () => { sfx('tap'); go('settings'); } }, 'せってい')),
          h('p', { class: 'adv-exit' }, h('a', { href: './index.html' }, '学習ツールの 入口へ'))));
      playHomeAir();
    }
  });

  /* ---------- 国の地図 ---------- */
  // 見ていた遊び方（ハード・鬼ハード）。覚えるのはこの端末だけで、ふつうの時は置かない。見本では読み書きしない
  const TIER_KEY = 'advcfg_tier';
  let tierNow = null;   // 開いている間の値。端末に書けない時も、これで続く
  function wantedTier() {
    if (tierNow) return tierNow;
    let kept = null;
    try {
      kept = demo ? null : root.localStorage.getItem(TIER_KEY);
    } catch (e) {
      kept = null;   // 読めない端末では「ふつう」から始まるだけ
    }
    return own(TIERS, kept) ? kept : 'stage';
  }
  // 「あたらしい」の印。遊び方 × 国で1回、その国の その遊び方の地図を開くまで出す（開いていて、まだ1度も遊んでいない時だけ）。見本では読み書きしない
  // 端末に置く物は2つ: NEW_LANDS_KEY の {遊び方: [見た国…]} と、遊び方ごとの fresh の鍵の 'seen'（国ごとにする前の版の物。その版へ戻しても同じに動くように、今も書く。ほかの値は「まだ」と同じ）
  const NEW_LANDS_KEY = 'advcfg_new_lands';
  let seenLands = null;   // 開いている間の値。端末に書けない時も、これで2度出さない
  function keepSeen() {
    try {
      root.localStorage.setItem(NEW_LANDS_KEY, JSON.stringify(seenLands));
    } catch (e) {
      // 書けない端末では、次に開いた時にもう一度 印が出るだけ
    }
  }
  // 1回だけ読む。国ごとの項目がまだ無い遊び方は、前の版の鍵が 'seen' なら、いま開いている国を「見た」にする（見た子に、もう1度出さない。その鍵の時代に無かった国は除く＝freshFrom）
  function loadSeen() {
    if (seenLands) return;
    seenLands = {};
    try {
      const kept = JSON.parse(root.localStorage.getItem(NEW_LANDS_KEY));
      if (kept && typeof kept === 'object') seenLands = Object.fromEntries(Object.entries(kept).filter(([, lands]) => Array.isArray(lands)).map(([tier, lands]) => [tier, LAND_KEYS.filter(land => lands.includes(land))]));
    } catch (e) {
      // 読めない・壊れた値は、まだ何も見ていないのと同じ
    }
    let copied = false;
    for (const [tier, { fresh, lands, freshFrom = lands }] of Object.entries(TIER_TABLE)) {
      if (!fresh || own(seenLands, tier)) continue;
      try {
        if (root.localStorage.getItem(fresh) !== 'seen') continue;
      } catch (e) {
        continue;   // 読めない端末では、開くまで印が出るだけ
      }
      seenLands[tier] = freshFrom.filter(land => STATE.tierOpen(state(), tier, land) > 0);
      copied = true;
    }
    if (copied) keepSeen();
  }
  const hasMark = (tier, land) => { const { fresh, freshSkip = [] } = tierOf(tier); return Boolean(fresh) && !freshSkip.includes(land); };   // その国で、印を出す事がある遊び方か
  function isFresh(tier, land) {
    if (demo || !hasMark(tier, land)) return false;
    loadSeen();   // 開いているかを見る前に読む（前の版の鍵の読み替えは、後から開く国を「見た」にしないように、最初の地図で済ませる）
    if (STATE.tierOpen(state(), tier, land) === 0 || summary().tiers[tier][land].plays > 0) return false;
    return !own(seenLands, tier) || !seenLands[tier].includes(land);
  }
  function markSeen(tier, land) {
    if (demo || !hasMark(tier, land)) return;
    loadSeen();
    const lands = own(seenLands, tier) ? seenLands[tier] : [];
    if (lands.includes(land)) return;
    seenLands[tier] = [...lands, land];
    keepSeen();
  }
  function showTier(tier) {
    tierNow = own(TIERS, tier) ? tier : 'stage';
    if (!isBack(tierNow)) frontBefore = null;   // 表を見た後は、古い戻り先を残さない
    if (demo) return;
    const { fresh } = tierOf(tierNow);
    if (fresh) {
      loadSeen();
      // 空の項目を先に置く。無いまま下の 'seen' を書くと、次に読んだ時、まだ見ていない国まで「見た」になる
      if (!own(seenLands, tierNow)) { seenLands[tierNow] = []; keepSeen(); }
      try {
        root.localStorage.setItem(fresh, 'seen');
      } catch (e) {
        // 書けない端末では、次に開いた時にもう一度 印が出るだけ
      }
    }
    try {
      if (tierNow === 'stage') root.localStorage.removeItem(TIER_KEY); else root.localStorage.setItem(TIER_KEY, tierNow);
    } catch (e) {
      // 書けない端末では、次に開いた時に「ふつう」から始まるだけ
    }
  }
  // 閉じている物・その国に無い遊び方は、ふつうに戻して見せる（覚えた値は残すので、ある国へ戻れば また同じ遊び方）
  const mapTier = land => { const tier = wantedTier(); return tier === 'stage' || STATE.tierOpen(state(), tier, land) > 0 ? tier : 'stage'; };
  // 閉じている遊び方の、開く条件の文。lockTap は押した時（どの国の話かも言う）、lockLine は地図の1行と 窓の行、lockSquare は閉じたマスの窓。文を作るのは、この3つだけで、次にクリアする所は どれも state の openNeed から
  function lockTap(tier, land) {
    const { mode, stage } = STATE.openNeed(state(), tier, land);
    return `${TIERS[tier]}は ${mode === 'stage' ? LANDS[land].name : TIERS[mode]}の ${stageName(stage)}を クリアすると ひらくよ`;
  }
  function lockLine(tier, land) {
    if (tierOf(tier).late) return lockTap(tier, land);
    const { mode, stage } = STATE.openNeed(state(), tier, land);
    return `${mode === 'stage' ? '' : `${TIERS[mode]}の `}${stageName(stage)}を クリアすると ${TIERS[tier]}が ひらくよ`;
  }
  function lockSquare(tier, land, stage) {
    const need = STATE.openNeed(state(), tier, land, stage);
    return `${need.mode === tier ? 'まえの マス' : `${TIERS[need.mode]}の ${stageName(need.stage)}`}を クリアすると ひらくよ。`;
  }
  // 遊び方の切り替え。「あそびかた」のボタン（押すと えらぶ窓）と「おもて｜うら」の2つだけなので、遊び方が増えても地図の高さは変わらない
  // 裏かどうかと、裏の元の遊び方は、core の表の base から。窓に並べる順は TIERS の順（裏は、元の遊び方の順）
  const isBack = tier => Boolean(modeOf(tier).base);
  const isShut = (tier, land) => tier !== 'stage' && STATE.tierOpen(state(), tier, land) === 0;
  function tiersIn(land, back) {
    const all = Object.keys(TIERS), place = tier => all.indexOf(modeOf(tier).base || tier);
    return all.filter(tier => isBack(tier) === back && tierOf(tier).lands.includes(land)).sort((a, b) => place(a) - place(b));
  }
  let frontBefore = null;   // 「うら」へ移る前に見ていた表の遊び方。「おもて」で戻る。開いている間だけ覚える
  // 元の遊び方が同じ裏。まだ遊べない（神など）か閉じていれば、元がハードの裏。それも閉じていれば、開いている裏の先頭
  const backOf = (land, now) => { const open = tiersIn(land, true).filter(tier => !isShut(tier, land)), from = base => open.find(tier => modeOf(tier).base === base); return from(now) || from('ura') || open[0]; };
  const frontOf = (land, now) => [frontBefore, modeOf(now).base].find(tier => tiersIn(land, false).includes(tier) && !isShut(tier, land)) || 'stage';
  // focus は、描き直した後にフォーカスを置く所
  function moveTier(tier, land, focus) {
    showTier(tier);
    go('map', { land });
    const spot = doc.querySelector(focus);
    if (spot) spot.focus({ preventScroll: true });
    if (tierOf(tier).cry) sfx(tierOf(tier).cry);
    say(`${TIERS[tier]}の 地図`);
  }
  const newMark = () => h('span', { class: 'adv-tier-new' }, 'あたらしい');
  const tierMark = (tier, shut) => (shut ? art(ART.lockIcon(), 'adv-tier-mark') : tierOf(tier).mark ? art(tierOf(tier).mark(), 'adv-tier-mark') : null);
  const tierColor = (tier, land) => ({ ...tierMarks(tier), 'data-land': tier === 'stage' ? land : null });
  // えらぶ窓。今の側（表か裏）の、その国にある遊び方の全部。閉じている物は、開く条件を行の中に出し、押した時の文も窓の中に出す（知らせは窓の幕の下に かくれる）
  function pickSheet(land, now) {
    const { tiers } = summary();
    return openDialog('adv-dialog--stage adv-dialog--way', (close, box) => {
      moreBelow(box);
      const said = h('p', { class: 'adv-way-said', role: 'status' });
      const row = tier => {
        const shut = isShut(tier, land);
        return h('button', {
          class: 'adv-tier adv-way-row', ...tierColor(tier, land), 'aria-current': tier === now ? 'true' : null, autofocus: tier === now, 'aria-disabled': shut ? 'true' : null,
          onclick: e => {
            sfx('tap');
            if (shut && isShut(tier, land)) {   // 窓を開いている間に別の窓で開いた時は、鍵の行でも、そこへ移る（地図も描き直る）
              said.replaceChildren(rt(lockTap(tier, land), [TIERS[tier]]));
              // 文が出ると下の段が高くなる。押した行がその下に かくれたら、見える所まで送る
              box.style.scrollPaddingBottom = `${said.parentNode.offsetHeight + 24}px`;
              e.currentTarget.scrollIntoView({ block: 'nearest' });
              return;
            }
            close(null);
            if (tier !== now) moveTier(tier, land, '.adv-way');
          }
        },
          tierMark(tier, shut) || h('span', { class: 'adv-tier-mark' }),
          h('span', { class: 'adv-way-words' },
            h('span', { class: 'adv-way-name' }, rt(TIERS[tier])), tier === now ? h('span', { class: 'adv-way-now' }, 'いま') : null, isFresh(tier, land) ? newMark() : null,
            shut ? h('span', { class: 'adv-way-lock' }, rt(lockLine(tier, land), [TIERS[tier]])) : null),
          shut ? null : h('span', { class: 'adv-way-stars' }, art(ART.star(true, 'ほし'), 'adv-inline'), `${starsOf(tiers, tier, land)}/${STAGES.length * 3}`));
      };
      return [
        h('h2', { id: 'adv-dialog-title' }, 'どの あそびかたに する？'),
        h('ul', { class: 'adv-ways' }, tiersIn(land, isBack(now)).map(tier => h('li', {}, row(tier)))),
        h('div', { class: 'adv-dialog-acts' }, said, h('button', { class: 'adv-btn', onclick: () => close(null) }, 'とじる'))
      ];
    });
  }
  function tierSwitch(land, now) {
    // 地図の1行に出すのは、閉じている最初の1つ。late の物は、前の遊び方が開くまで数えない
    const first = Object.keys(TIERS).filter(tier => { const { lands, late } = tierOf(tier); return lands.includes(land) && (!late || !isShut(STATE.openRule(tier).after, land)); }).find(tier => isShut(tier, land));
    // 前の遊び方の同じ面で開く物（裏の鬼）の、その条件の文。細い画面では出さない（adventure.css）
    const { upto } = (first && STATE.openRule(first)) || {}, follows = Boolean(upto) && STATE.openNeed(state(), first, land).mode === upto;
    const back = isBack(now), backs = tiersIn(land, true), hasNew = side => tiersIn(land, side).some(tier => isFresh(tier, land));
    const side = (text, toBack) => {
      const shut = toBack && !back && backs.every(tier => isShut(tier, land));
      return h('button', {
        class: 'adv-side', 'aria-pressed': String(toBack === back), 'aria-disabled': shut ? 'true' : null,
        onclick: () => {
          sfx('tap');
          if (shut && backs.every(tier => isShut(tier, land))) { toast(lockTap(Object.keys(TIERS).find(isBack), land)); return; }   // 名前は、地図の1行と同じ TIERS の順の先頭
          if (toBack === back) return;
          if (toBack) frontBefore = now;
          moveTier(toBack ? backOf(land, now) : frontOf(land, now), land, '.adv-side[aria-pressed="true"]');
        }
      }, shut ? art(ART.lockIcon(), 'adv-tier-mark') : null, text, toBack !== back && hasNew(toBack) ? newMark() : null);
    };
    return h('div', { class: 'adv-tiers' },
      first ? h('p', { class: 'adv-tiers-lock', 'data-follow': follows }, rt(lockLine(first, land), [TIERS[first]])) : null,
      h('div', { class: 'adv-tiers-row' },
        h('button', { class: 'adv-tier adv-way', ...tierColor(now, land), 'aria-haspopup': 'dialog', onclick: () => { sfx('tap'); pickSheet(land, now); } },
          h('span', { class: 'adv-way-tag' }, 'あそびかた'), tierMark(now, false), h('span', { class: 'adv-way-name' }, rt(TIERS[now])), art(OPENS, 'adv-way-more'), hasNew(back) ? newMark() : null),
        h('div', { class: 'adv-sides', role: 'group', 'aria-label': 'おもてと うら' }, side('おもて', false), side('うら', true))));
  }
  const FORMS = { m2t: 'いみ → ことわざ', t2m: 'ことわざ → いみ', blank: 'れい文の 穴うめ', sim: 'にた いみ', opp: 'はんたいの いみ' };
  // どんな問題かは、core に作らせた1問から言う（段の決まりをここに写さない）
  const stageAbout = (land, stage) => ({ boss: stage === BOSS, line: stageLine(land, stage === BOSS ? BOSS - 1 : stage) });
  function stageLine(land, d) {
    const ctx = { kotowaza: hasKotowaza() ? KOTOWAZA : [], recent: [] };
    const samples = Array.from({ length: land === 'kj' ? 24 : 1 }, (_, i) => CORE.genQuestion(land, d, CORE.makeRng(100 * d + i), ctx));
    const lines = {
      pf: () => `${CORE.pfKeysFor(d).join('・')} の 素数を つかうよ`,
      mul: () => `れい  ${samples[0].prompt}`,
      dl: () => `れい  ${samples[0].prompt}`,
      kj: () => [...new Set(samples.map(q => FORMS[q.form]))].join('・')
    };
    return lines[land]();
  }
  // ハード・鬼ハードの、どんな問題か（段は core の stageRule の物）と、クリアの決まり
  const NO_HINT_ART = '見た目の ヒントは ないよ';
  // 峠・分配の鬼の「れい」。その面の作り手の12問のうち、weight がいちばん大きい式
  const mulDlLine = (land, stage, tier, weight) => `れい  ${Array.from({ length: 12 }, (_, i) => CORE.genOniQuestion(stage, CORE.makeRng(100 * stage + i), { recent: [] }, land, tier)).reduce((a, b) => (weight(b) > weight(a) ? b : a)).prompt}`;
  // 鬼ハードと、その裏の分。国 → 文を作る口（鬼を遊べる国には、ここに行が要る。null は、まだ無い国）。れいの数は、その遊び方の作り手から
  const ONI_LINE = {
    pf: (stage, tier) => `れい  ${Math.max(...Array.from({ length: 12 }, (_, i) => CORE.genOniQuestion(stage, CORE.makeRng(100 * stage + i), { recent: [] }, 'pf', tier).n))}。${NO_HINT_ART}`,
    // かけ算の峠（mul）
    mul: (stage, tier) => mulDlLine('mul', stage, tier, q => q.answer),
    // 分配の塔（dl）。答えの大きさと難しさが逆なので、計算の重さで選ぶ
    dl: (stage, tier) => mulDlLine('dl', stage, tier, CORE.dlWeight),
    // ことわざの里（kj）。出る型の名前を、FORMS の並びで
    kj: (stage, tier) => {
      const ctx = { kotowaza: hasKotowaza() ? KOTOWAZA : [], recent: [] }, rng = CORE.makeRng(100 * stage), noHint = 'ヒントは 出ないよ';
      if (!ctx.kotowaza.length) return noHint;   // データがまだ届いていない時は、型を言えない
      const seen = new Set(Array.from({ length: 200 }, () => CORE.genOniQuestion(stage, rng, ctx, 'kj', tier).form));
      return `${Object.keys(FORMS).filter(form => seen.has(form)).map(form => FORMS[form]).join('・')}。${noHint}`;
    }
  };
  function tierLine(tier, land, stage, { ds }) {
    if (CORE.makeName(tier) === 'oni') return ONI_LINE[land](stage, tier);
    if (tierOf(tier).make) return CORE.kamiRoom(tier, land, stage).line;
    return `${stageLine(land, Math.max(...ds))}${land === 'pf' ? `。${NO_HINT_ART}` : ''}`;
  }
  function tierRule(tier, { total, needFirst, maxShown, shields, lives, binds }) {
    const all = binds && !binds.once && needFirst === total ? ['ぜんぶ 1回で 正解すると クリア'] : [];
    const more = binds && !tierOf(tier).make ? [...bindLines(binds, maxShown === 0, true), ...(binds.blind ? [END_BRIEF, PACE_BRIEF] : []), `${tierOf(tier).name}は ずかんに 入らないよ`] : [], { once } = binds || {};
    if (tierOf(tier).lives) return [`${total}問 ぜんぶ ときぬくと クリア`, lives === 1 ? 'いのちは 1こ。おてつき 1回で おしまい' : `いのちは ${lives}こ。おてつき 1回で 1こ われるよ`, ...more];   // 「つくる」問題の しばりは、窓の側で足す（makeLines）
    if (shields) return [`ボスは ${total}問中 ${needFirst}問 いっぱつ ＋ まもりで クリア`, `まもりは ${shields}まい。${once ? '1回 まちがえると' : 'とき方を 見ると'} 1まい われるよ`, ...(once && maxShown ? ['まもりが なくなったら おしまい'] : []), ...more];
    if (once) return [`${total}問中 ${needFirst}問 いっぱつで クリア`, ...(maxShown ? [`まちがえて いいのは ${maxShown}問まで`] : []), ...more];
    return [`${total}問中 ${needFirst}問 いっぱつで クリア`, ...all, ...more, maxShown ? `とき方を 見て いいのは ${maxShown}問まで` : 'とき方を 見たら、クリアには ならないよ'];
  }
  // クリアに要る数。相棒のちからで変わるので、今のレベルで始めた1回から読む
  function clearRule(land, stage, level) {
    const { total, needFirst, maxShown, shields } = CORE.runSummary(CORE.startRun({ mode: 'stage', land, stage, level }));
    return shields
      ? [`ボスは ${total}問中 ${needFirst}問 いっぱつ ＋ まもりで クリア`, `まもりは ${shields}まい。とき方を 見ると 1まい われるよ`]
      : [`${total}問中 ${needFirst}問 いっぱつで クリア`, `とき方を 見て いいのは ${maxShown}問まで`];
  }
  const starRow = n => h('span', { class: 'adv-stars3', role: 'img', 'aria-label': `ほし ${n}こ` }, [1, 2, 3].map(i => art(ART.star(i <= n), i <= n ? null : 'adv-star-off')));

  function stageSheet(land, stage) {
    const info = state().lands[land], mine = info.stages[stage], sum = summary();
    const { boss, line } = stageAbout(land, stage);
    const locked = stage > info.open, canTry = sum.unlocks.trial;
    const target = landTarget(land), here = target && target.stage === stage ? target : null, special = here && !here.detour && howText(here) ? here : null;
    return openDialog('adv-dialog--stage', close => {
      // 窓はいちばん前の層に出るので、先に閉じてから円を広げる
      const begin = (e, params) => { const from = centerOf(e.currentTarget); close(null); enterPlay(params, from); };
      const title = boss ? `${LANDS[land].name}の ボス` : stageName(stage);
      const parts = [h('h2', { id: 'adv-dialog-title' }, rt(title))];
      if (locked) {
        parts.push(h('p', {}, line), h('p', {}, canTry
          ? `ちからだめしは ${RULES.TRIAL_QUESTIONS}問。ぜんぶ いっぱつで とけたら、ここへ とびこせるよ。`
          : `まえの マスを クリアすると ひらくよ。Lv${CORE.UNLOCK_LEVEL.trial}に なると、ちからだめしで とびこせるように なるよ。`));
      } else {
        parts.push(starRow(mine.stars), h('p', { class: 'adv-sheet-rule' }, clearRule(land, stage, sum.level).map((t, i) => h(i ? 'span' : 'b', {}, t))),
          h('p', { class: 'adv-sheet-line' }, line));
        if (here && here.detour) parts.push(h('p', { class: 'adv-note' }, here.how));
        if (special && special.assist) parts.push(h('p', { class: 'adv-note' }, 'ヒントが はじめから 出るよ。クリアすると ★1こ'));
        if (mine.stars === 3) parts.push(h('p', { class: 'adv-note' }, '★3を 取った 後は、けいけんちは はんぶん'));
      }
      parts.push(h('div', { class: 'adv-dialog-acts' },
        h('button', { class: 'adv-btn', onclick: () => close(null) }, 'とじる'),
        !locked && mine.chest === 'ready' ? h('button', { class: 'adv-btn', onclick: e => begin(e, { mode: 'chest', land, stage }) }, 'たからばこ') : null,
        locked ? (canTry ? h('button', { class: 'adv-btn adv-btn--main', onclick: e => begin(e, { mode: 'trial', land, stage }) }, 'ちからだめし') : null)
          : special ? [
            special.assist && !special.practice ? h('button', { class: 'adv-btn', onclick: e => begin(e, { mode: 'stage', land, stage }) }, 'ヒントなしで') : null,
            h('button', { class: 'adv-btn adv-btn--main', onclick: e => begin(e, stageParams(special)) }, howText(special))
          ] : h('button', { class: 'adv-btn adv-btn--main', onclick: e => begin(e, { mode: 'stage', land, stage }) }, 'はじめる')));
      return parts;
    });
  }

  /* ---- ひでんの書（神ハード） ---- */
  const keepSum = text => text.replace(/ ＝ /g, '\u00a0＝\u00a0');   // 「12 ＝ 2×2×3」を、＝ の前後で折らない
  // 式の1行。「(2＋1)」と1つの数は途中で折らず、かっこに続く × の前で折れるようにする
  const sumLine = text => keepSum(text).split(/(\([^()]*\)|\d+)/).map((t, i, list) => (i % 2 ? h('span', { class: 'adv-keep' }, t) : t ? [i && t[0] === '×' && list[i - 1][0] === '(' ? h('wbr') : null, rt(t)] : null));
  // 書の1枚。page は部品の kamiBook・kamiPages の1枚。more は下に足す行（手の説明など）
  function bookPage(page, more) {
    return h('div', { class: 'adv-book' },
      h('ol', { class: 'adv-book-lines' }, page.lines.map(t => h('li', {}, sumLine(t)))),
      more && more.length ? h('ul', { class: 'adv-book-more' }, more.map(t => h('li', {}, rt(t)))) : null);
  }
  // 始める前の窓の中身を、書と入れ替える。閉じると（「もどる」・Esc・窓の外）、元の中身に戻る
  function openBook(box, tier, land, stage, opener) {
    const pages = KAMI.kamiPages(stage, CORE.makeName(tier), land), sheet = [...box.childNodes];
    const show = (title, ...nodes) => {
      const head = h('h2', { id: 'adv-dialog-title', tabindex: -1 }, rt(title));
      box.replaceChildren(head, ...nodes);
      box.scrollTop = 0;
      head.focus({ preventScroll: true });
    };
    const acts = (text, fn) => h('div', { class: 'adv-dialog-acts' }, h('button', { class: 'adv-btn adv-btn--main', onclick: () => { sfx('tap'); fn(); } }, text));
    const back = () => {
      box.onBack = null;
      box.replaceChildren(...sheet);
      opener.focus({ preventScroll: true });
    };
    const list = () => {
      box.onBack = back;
      show('ひでんの書', h('p', {}, 'どの ひでんを よむ？'),
        h('div', { class: 'adv-book-list' }, pages.map(one => h('button', { class: 'adv-btn', 'aria-label': one.title, onclick: () => { sfx('tap'); page(one, list); } }, rt(one.title)))), acts('もどる', back));
    };
    const page = (one, leave) => {
      box.onBack = leave;
      show(one.title, bookPage(one), acts('もどる', leave));
    };
    if (pages.length > 1) list(); else page(pages[0], back);
  }
  // 書を見ている間の Esc と窓の外は、窓を閉じずに1つ前へ戻す
  function bookBack(box) {
    const stop = e => { if (!box.onBack || (e.type === 'click' && e.target !== box)) return; e.preventDefault(); e.stopImmediatePropagation(); box.onBack(); };
    box.addEventListener('cancel', stop);
    box.addEventListener('click', stop);
  }

  // 決まりの行が下のボタンに かくれている間だけ、続きがある印を出す（形は CSS の data-more）
  function moreBelow(box) {
    const look = () => box.toggleAttribute('data-more', box.scrollHeight - box.scrollTop - box.clientHeight > 8);
    box.addEventListener('scroll', look, { passive: true });
    new ResizeObserver(look).observe(box);
  }

  // ふつうの ほかの遊び方の、始める前の窓。「ちからだめし」「ヒントつき」は無い
  function tierSheet(tier, land, stage) {
    const locked = stage > STATE.tierOpen(state(), tier, land), mine = STATE.tierStage(state(), tier, land, stage);
    const rule = CORE.stageRule({ mode: tier, land, stage, level: summary().level });
    const room = tierOf(tier).make ? CORE.kamiRoom(tier, land, stage).name : '', limits = room && rule.binds ? makeLines(rule.binds, (({ kinds }) => kinds.length > 1 && kinds.includes('fermat'))(KAMI.kamiStage(stage, CORE.makeName(tier), land))) : [];
    return openDialog(`adv-dialog--stage adv-dialog--${tier}${tierOf(tier).step === 'over' ? ' adv-dialog--over' : ''}`, (close, box) => {
      if (room) bookBack(box);
      if (rule.binds && !locked) moreBelow(box);
      const begin = e => { const from = centerOf(e.currentTarget); close(null); enterPlay({ mode: tier, land, stage }, from); };
      const book = room ? h('button', { class: 'adv-btn adv-book-open', onclick: e => { sfx('tap'); openBook(box, tier, land, stage, e.currentTarget); } }, 'ひでんの書を よむ') : null;
      const line = h('p', { class: 'adv-sheet-line' }, room ? rt(tierLine(tier, land, stage, rule)) : tierLine(tier, land, stage, rule));
      return [
        h('h2', { id: 'adv-dialog-title' }, rt(`${TIERS[tier]} ${stageName(stage)}`)), ...(room ? [h('p', { class: 'adv-sheet-room' }, rt(room))] : []),
        ...(locked ? [line, h('p', {}, rt(lockSquare(tier, land, stage), [TIERS[tier]]))] : [
          starRow(mine.stars), limits.length ? book : null, h('p', { class: 'adv-sheet-rule' }, tierRule(tier, rule).concat(limits).map((t, i) => h(i ? 'span' : 'b', {}, t))), line,
          mine.stars === 3 ? h('p', { class: 'adv-note' }, '★3を 取った 後は、けいけんちは はんぶん') : null,
          limits.length ? null : book].filter(Boolean)),   // 書を ここでしか読めない段は、下のボタンに かくれない上の方に置く
        h('div', { class: 'adv-dialog-acts' }, h('button', { class: 'adv-btn', onclick: () => close(null) }, 'とじる'),
          locked ? null : h('button', { class: 'adv-btn adv-btn--main', onclick: begin }, 'はじめる'))];
    });
  }

  // 次に押すマス（next）は金色で大きく。相棒もそこに立つ
  function mapSquare(land, stage, { here, next, target, form, tier }) {
    const normal = state().lands[land], boss = stage === BOSS;
    const mine = tier === 'stage' ? normal.stages[stage] : STATE.tierStage(state(), tier, land, stage), locked = stage > (tier === 'stage' ? normal.open : STATE.tierOpen(state(), tier, land));
    const how = target ? howText(target) : '', hereText = !how ? 'いまここ' : target.detour ? 'まわりみち' : target.practice ? 'れんしゅう' : 'ヒントつき';
    const { beast, beatenMood } = tierOf(tier);
    const words = [here ? how || `いまここ ${boss ? 'ボス' : stage}` : '', stageName(stage), locked ? 'まだ とじている' : mine.clears ? `クリア ほし${mine.stars}こ` : 'まだ クリアしていない',
      mine.chest === 'ready' ? 'たからばこ あり' : ''].filter(Boolean);
    return h('li', { class: 'adv-square', 'data-stage': stage }, h('button', {
      class: 'adv-square-btn', 'aria-label': words.join('、'), 'data-state': locked ? 'locked' : mine.clears ? 'done' : 'open', 'data-boss': boss ? '1' : null, 'data-next': next ? '1' : null,
      onclick: () => { sfx('tap'); if (tier === 'stage') stageSheet(land, stage); else tierSheet(tier, land, stage); }
    },
      here ? h('span', { class: 'adv-here' }, h('span', { class: 'adv-here-text' }, hereText), h('span', { class: 'adv-here-buddy' }, art(ART.companion(form, 'happy')))) : null,
      boss ? art(beast ? beast(mine.clears ? beatenMood : 'idle') : ART.boss(land, mine.clears ? 'happy' : 'idle'), 'adv-square-boss') : null,
      h('span', { class: 'adv-disc' }, locked ? art(ART.lockIcon()) : boss ? 'ボス' : String(stage)),
      mine.chest === 'ready' ? art(ART.chest(false), 'adv-square-chest') : null,
      locked ? h('span', { class: 'adv-square-no' }, boss ? 'ボス' : String(stage)) : starRow(mine.stars)));
  }

  view('map', {
    enter(box, params) {
      const s = state(), sum = summary();
      const wanted = LANDS[params.land] ? params.land : s.last.land;
      const land = wanted === 'kj' && !hasKotowaza() ? 'pf' : wanted;
      const tier = params.trial ? 'stage' : mapTier(land), normal = tier === 'stage';
      if (!normal) markSeen(tier, land);   // 国を移って着いた時・読み直した後も、ここで印が消える
      const stars = starsOf(sum.tiers, tier, land);
      // この国の中で次に押すマス。全部クリアした国では、いちばん先のマスに相棒が立つだけにする
      const target = normal ? landTarget(land) : null, open = normal ? s.lands[land].open : STATE.tierOpen(s, tier, land);
      // 面がまとめて開く遊び方（裏）では、いちばん先でなく、開いている中の、まだクリアしていない いちばん小さい面
      const isLeft = i => !STATE.tierStage(s, tier, land, i).clears, rule = normal ? {} : STATE.openRule(tier), wide = (open === BOSS && rule.all) || rule.upto;
      const nextStage = target ? target.stage : normal ? 0 : (wide && STAGES.find(i => i <= open && isLeft(i))) || (isLeft(open) ? open : 0);
      const standing = nextStage || open;
      box.dataset.land = land;
      if (!normal) markTier(box, tier);
      box.append(
        h('header', { class: 'adv-head' },
          h('button', { class: 'adv-btn adv-btn--back', onclick: () => { sfx('tap'); go('home'); } }, 'ホーム'),
          h('h1', {}, rt(LANDS[land].name)),
          h('p', { class: 'adv-head-stars' }, art(ART.star(true, 'ほし'), 'adv-inline'), `${stars}/${STAGES.length * 3}`),
          h('p', { class: 'adv-map-about' }, params.trial ? 'とじている マスを おすと、ちからだめしが できるよ' : normal ? LANDS[land].about : typeof tierOf(tier).about === 'function' ? tierOf(tier).about(land) : tierOf(tier).about)),
        h('div', { class: 'adv-map-top' },
          h('div', { class: 'adv-vista', 'data-sky': normal ? skyPhase() : tierOf(tier).sky, 'aria-hidden': 'true' },
            art(CLOUD, 'adv-cloud adv-cloud1'), art(CLOUD, 'adv-cloud adv-cloud2'),
            [1, 2, 3, 4, 5].map(i => art(PLACE[land], 'adv-vista-place adv-vista' + i))),
          tierSwitch(land, tier)),
        h('div', { class: 'adv-ground' },
          h('div', { class: 'adv-board' },
            art('<svg viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="adv-road-edge" d="M50 250H250C292 250 292 150 250 150H50C8 150 8 50 50 50H200"/><path class="adv-road" d="M50 250H250C292 250 292 150 250 150H50C8 150 8 50 50 50H200"/><path class="adv-road-dash" d="M50 250H250C292 250 292 150 250 150H50C8 150 8 50 50 50H200"/></svg>', 'adv-board-road'),
            h('ol', {}, STAGES.map(i => mapSquare(land, i, { here: i === standing, next: i === nextStage, target, form: sum.form, tier })))),
          h('nav', { class: 'adv-others', 'aria-label': 'ほかの 国' },
            LAND_KEYS.filter(l => l !== land && (l !== 'kj' || hasKotowaza())).map(l => h('button', { class: 'adv-other', 'aria-label': `${LANDS[l].name}へ`, onclick: () => { sfx('tap'); go('map', { land: l }); } }, art(ART.landEmblem(l)), h('span', {}, rt(LANDS[l].name.slice(-1))))))));
      if (motion() === 'full') box.querySelectorAll('.adv-square').forEach((sq, i) =>
        sq.animate([{ transform: 'translateY(-26px) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 60 * i, easing: 'cubic-bezier(.2,1.5,.4,1)', fill: 'backwards' }));
    }
  });

  /* ---------- はじめての案内 ---------- */
  // 1枚の絵は空の下（stage）、文は下の紙（words）に置く
  // からの中から高くとび出し、空で一回転して、からの前に下りる
  const LEAP = [
    { transform: 'translateY(6%) scale(.62,.46)' }, { transform: 'translateY(4%) scale(.78,.4)', offset: 0.12 }, { transform: 'translateY(-66%) scale(.86,1.12) rotate(-14deg)', offset: 0.38 }, { transform: 'translateY(-74%) scale(.96) rotate(200deg)', offset: 0.54 },
    { transform: 'translateY(0) scale(1.24,.72) rotate(360deg)', offset: 0.76 }, { transform: 'translateY(-14%) scale(.95,1.06) rotate(360deg)', offset: 0.89 }, { transform: 'rotate(360deg)' }
  ];
  // からは、中に相棒がいる間は まん中。とび出した後で、左の後ろへ ころがる（CSS の置き場所が、ころがった後）
  const CUP_ROLL = [{ transform: 'none' }, { transform: 'none', offset: 0.3 }, { transform: 'translate(-14%,-7%) rotate(-20deg)', offset: 0.62 }, { transform: 'translate(-22%,0)' }];
  function cardEgg() {
    let step = 0;   // 0 まだ・1〜2 ひび・3 とび出した
    const body = h('span', { class: 'adv-buddy-body' }, art(ART.egg(0)));
    const egg = h('button', { class: 'adv-buddy adv-buddy--egg', 'aria-label': 'たまごを つつく', onclick: () => { if (step < 3) crack(); else trick(); } }, body);
    const stage = h('div', { class: 'adv-onb-stage adv-onb-stage--egg' }, egg);
    const hint = h('p', { class: 'adv-card-hint', role: 'status' }, 'つついてみよう');
    // 相棒だと分かるのは、生まれてから。場所は先に取っておく（出た時に紙の高さが変わらない）
    const hello = h('p', { class: 'adv-card-hello', 'data-wait': '1' }, 'きみの ', rt('相棒'), 'だよ。', h('span', {}, 'いっしょに 4つの国を ぼうけんしよう。'));
    const show = svg => body.firstChild.replaceWith(art(svg));
    function crack() {
      step += 1;
      if (step === 3) { hatch(); return; }
      const c = centerOf(egg), side = step % 2 ? 1 : -1;
      show(ART.egg(step));
      sfx('hit');
      fx.burst('shards', c.x, c.y, { count: 8 * step, power: 0.7, colors: ['#fff6df', '#ecd9ae', '#ffc36b'] });
      if (motion() === 'full') body.animate([0, -13, 11, -9, 6, 0].map(d => ({ transform: `rotate(${d * side * (0.7 + step * 0.3)}deg)` })), { duration: 560 });
      hint.textContent = step === 1 ? 'あれ？ なにか いるみたい' : 'もう すこし！';
    }
    // 光がふくらみ、からの上半分がかけらになって飛び、相棒が からの外へとび出す。ここから先は、もう たまごに戻らない
    function hatch() {
      const c = centerOf(egg), cup = ['back', 'front'].map(part => art(ART.eggCup(part), 'adv-onb-cup adv-onb-cup--' + part));
      show(ART.hatchling('trick'));
      egg.prepend(cup[0]);
      egg.append(cup[1]);
      egg.classList.remove('adv-buddy--egg');
      egg.setAttribute('aria-label', '相棒を つつく');
      hint.textContent = 'こんにちは！ ふだんは からに かくれているよ';
      hello.removeAttribute('data-wait');
      sfx('chest');
      fx.burst('shards', c.x, c.y, { count: 44, power: 1.7, colors: ['#fff6df', '#ecd9ae', '#ffc36b', '#ffffff'] });
      fx.burst('star', c.x, c.y, { count: 26, power: 1.7 });
      if (motion() === 'full') {
        const glow = h('i', { class: 'adv-onb-glow' });
        stage.prepend(glow);
        glow.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(2.6)', opacity: 0 }], { duration: 900, easing: 'ease-out', fill: 'both' }).onfinish = () => glow.remove();
        egg.classList.add('adv-leap');
        for (const node of cup) node.animate(CUP_ROLL, { duration: 1500, easing: 'ease-in-out' });
        body.animate(LEAP, { duration: 1500, easing: 'cubic-bezier(.3,.6,.5,1)' }).onfinish = () => egg.classList.remove('adv-leap');
        after(560, () => cup[1].classList.add('adv-onb-cup--left'));   // 空にいる間に、からを相棒の後ろへ回す
      } else {
        cup[1].classList.add('adv-onb-cup--left');
      }
      after(motion() === 'full' ? 1140 : 0, () => {
        const d = centerOf(egg);
        sfx('levelup');
        fx.burst('confetti', d.x, d.top + 40, { count: 80 });
        fx.burst('firework', innerWidth * 0.2, innerHeight * 0.18);
        fx.burst('firework', innerWidth * 0.8, innerHeight * 0.14);
      });
      after(2600, () => show(ART.hatchling('happy')));
    }
    function trick() {
      const c = centerOf(egg);
      show(ART.hatchling('trick'));
      sfx('star');
      fx.burst('star', c.x, c.top + 20);
      if (motion() === 'full') body.animate(TRICKS[1].frames, { duration: TRICKS[1].ms, easing: 'ease-in-out' });
      after(1200, () => show(ART.hatchling('happy')));
    }
    // さわらなくても、少しずつひびが入って生まれる。動きを控える時は、つついた時だけ
    if (motion() === 'full') [1500, 2900, 4100].forEach((ms, i) => after(ms, () => { if (step === i && egg.isConnected) crack(); }));
    return { stage, words: [h('h1', {}, 'ふしぎな たまごを 見つけた'), hint, hello] };
  }
  function cardPrime() {
    const q = { n: 12, keys: [2, 3] };
    let st = CORE.pfStart(q);
    const picture = h('div', { class: 'adv-buddy-body adv-card-creature' });
    const first = () => ['素数の かけらで ', '12を わってみよう'];
    const hint = h('p', { class: 'adv-card-hint', role: 'status' });
    const tell = (...parts) => hint.replaceChildren(h('span', {}, parts.map(t => h('span', {}, rt(t)))));
    const draw = mood => picture.replaceChildren(art(ART.creature({ n: st.rem, seed: 12, land: 'pf', mood, showNumber: true, label: `${st.rem} の 生き物` })));
    const keysRow = h('div', { class: 'adv-card-keys' }, q.keys.map(p => h('button', { class: 'adv-btn adv-key', 'aria-label': `${p}で わる`, onclick: () => hit(p) }, art(ART.shard(p)))));
    function hit(p) {
      if (st.rem === 1) { st = CORE.pfStart(q); draw('idle'); tell(...first()); return; }
      const before = st.rem, r = CORE.pfAct(q, st, { type: 'tap', p });
      st = r.st;
      if (r.result === 'miss') { sfx('miss'); tell(`${before}は ${p}では われないね。`, 'もう1つの かけらで どうかな'); return; }
      const done = st.rem === 1, c = centerOf(picture);
      draw(done ? 'happy' : 'hit');
      sfx(done ? 'win' : 'shard');
      fx.burst(done ? 'firework' : 'shards', c.x, c.y);
      if (done) fx.burst('confetti', c.x, c.y, { count: 60 });
      if (motion() === 'full') picture.animate([{ transform: 'scale(1.25,.7)' }, { transform: 'scale(.9,1.12)', offset: 0.5 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
      if (done) tell('やった！ 12＝2×2×3。', '素数だけに わけられたね'); else tell(`${before}÷${p}＝${st.rem}。`, '小さく なったよ');
      if (!done) after(520, () => { if (st.rem > 1) draw('idle'); });
    }
    draw('idle');
    tell(...first());
    return {
      stage: h('div', { class: 'adv-onb-stage' }, picture),
      words: [
        h('h1', {}, rt('素数って どんな数？')),
        h('p', { class: 'adv-prime-what' }, h('span', {}, '2いじょうで、'), h('span', {}, '1と じぶんでしか'), ' ', h('span', {}, 'われない数。'), h('span', {}, rt('1は 素数じゃないよ'))),
        h('p', { class: 'adv-prime-list' }, '2・3・5・7・11…'),
        hint, keysRow
      ]
    };
  }
  function cardGrow(nameField) {
    return {
      stage: h('div', { class: 'adv-onb-stage adv-grow', role: 'img', 'aria-label': `相棒が たまごから ${ART.COMPANION_FORMS.length}つの すがたに そだつ` },
        ART.COMPANION_FORMS.slice(0, 5).map((f, i) => h('span', { vars: { '--adv-i': i } }, art(ART.companion(f.form, i === 4 ? 'happy' : 'idle'))))),
      words: [
        h('h1', {}, 'つづけると ', rt('相棒が'), ' そだつよ'),
        h('p', {}, '1日 1つでも だいじょうぶ。', h('span', {}, 'お休みしても、お休み券が まもってくれるよ。')),
        h('div', { class: 'adv-field' },
          h('label', { for: 'adv-name' }, h('span', {}, 'きみの 名前'), h('span', {}, '（書かなくても いいよ）')), nameField,
          h('p', { class: 'adv-note' }, `${NAME_MAX}文字まで。この 端末の 中だけに のこるよ。`))
      ]
    };
  }
  let keepTyped = null;   // はじめての案内で打ちかけの名前を、記録に入れる
  view('onboard', {
    leave() { keepTyped = null; },
    enter(box) {
      const nameField = h('input', { id: 'adv-name', type: 'text', maxlength: NAME_MAX, autocomplete: 'off', placeholder: 'れい  ハル', value: state().name });
      const cards = [cardEgg, cardPrime, () => cardGrow(nameField)];
      const phase = skyPhase(), sky = h('div', { class: 'adv-world adv-onb-sky', 'data-sky': phase }, scenery(phase));
      let at = 0, picture = null;
      const body = h('div', { class: 'adv-card' });
      const dots = h('p', { class: 'adv-dots', role: 'img' });
      const next = h('button', { class: 'adv-btn adv-btn--main', onclick: () => { sfx('tap'); if (at < cards.length - 1) turn(at + 1); else finish(); } });
      const back = h('button', { class: 'adv-btn', onclick: () => { sfx('tap'); turn(at - 1); } }, 'もどる');
      const skip = h('button', { class: 'adv-btn', onclick: () => finish() }, 'とばす');
      const typedName = () => Array.from(nameField.value.trim()).slice(0, NAME_MAX).join('');
      keepTyped = () => { if (typedName()) commit({ type: 'profile', name: typedName() }); };
      function finish() {
        commit({ type: 'profile', name: typedName(), onboarded: true });
        sfx('go');
        go('home');
      }
      function turn(to, first) {
        at = to;
        const card = cards[at]();
        if (picture) picture.remove();
        picture = card.stage;
        sky.append(picture);
        body.replaceChildren(...card.words);
        dots.setAttribute('aria-label', `${cards.length}まいの うち ${at + 1}まいめ`);
        dots.replaceChildren(...cards.map((_, i) => h('i', { 'data-on': i === at ? '1' : null })));
        next.textContent = at === cards.length - 1 ? 'ぼうけんを はじめる' : 'つぎへ';
        back.hidden = at === 0;
        skip.hidden = at === cards.length - 1;
        if (first) return;
        if (motion() === 'full') for (const node of [body, picture]) node.animate([{ transform: 'translateX(48px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
        focusView(box, VIEW_LABELS.onboard);
      }
      nameField.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !e.repeat) finish(); });
      box.append(h('div', { class: 'adv-onboard' }, sky, h('div', { class: 'adv-onb-panel' }, h('div', { class: 'adv-onb-page' }, body, dots, h('div', { class: 'adv-onboard-acts' }, back, skip, next)))));
      turn(0, true);
      playHomeAir();
    }
  });

  /* ---------- 記録を読めない時 ---------- */
  function openRecord(r) {
    if (r.ok) { toast('きろくを もどしたよ'); start(); return true; }
    toast({ none: 'つかえる 控えが 見つからなかったよ', newer: 'もっと 新しい 版の きろくだよ', full: 'ほぞんする 場所が いっぱいみたい' }[r.problem] || 'この きろくは つかえなかったよ');
    return false;
  }
  function whenText(at, options) {
    const d = new Date(at), { week, unknown } = options || {};
    if (!at || Number.isNaN(d.getTime())) return unknown || 'いつの分か わからない きろく';
    return `${d.getMonth() + 1}月${d.getDate()}日${week ? `（${'日月火水木金土'[d.getDay()]}）` : ''} ${d.getHours()}時${String(d.getMinutes()).padStart(2, '0')}分`;
  }
  /* ---------- 記録を最初からにした時 ---------- */
  const starters = [];
  const onStartOver = fn => { starters.push(fn); };
  onStartOver(() => {
    showTier('stage');
    seenLands = {};
    root.localStorage.removeItem(NEW_LANDS_KEY);
    for (const { fresh } of Object.values(TIER_TABLE)) if (fresh) root.localStorage.removeItem(fresh);
  });
  function startOver() {
    if (demo) return;   // 見本の「やり直し」で、本物の印を消さない
    for (const fn of starters) {
      try {
        fn();
      } catch (e) {
        reportError(e);   // 1つが落ちても、残りは呼ぶ
      }
    }
  }
  const CLOUD_PROBLEMS = {
    none: 'クラウドには まだ きろくが ないみたい', err: 'つながらなかったよ。すこし まってから もういちど ためしてね', newer: 'もっと 新しい 版の きろくだよ',
    full: 'ほぞんする 場所が いっぱいみたい', token: '合言葉が合いません。専用リンクを開き直してください',
    broken: 'クラウドの きろくも 読めなかったよ', bad: 'クラウドの きろくも 読めなかったよ'
  };
  const CORRUPT = {};   // 今の画面がこれかどうかを、params で見分ける
  const showCorrupt = () => mount('trouble', CORRUPT, drawCorrupt, 'きろくを読めませんでした');
  function drawCorrupt(box) {
    // 残っている控えを新しい順に全部見せて、選んだ物へ戻す
    const fromCopy = async () => {
      const list = STORE.backups();
      if (!list.length) { openRecord({ ok: false, problem: 'none' }); return; }
      const source = await openDialog('adv-dialog--ask', close => [
        h('h2', { id: 'adv-dialog-title' }, 'どの きろくに もどす？'),
        h('p', {}, '上に ある物ほど 新しい きろくだよ。'),
        h('div', { class: 'adv-copies' }, list.map(b => h('button', { class: 'adv-btn adv-copy', onclick: () => close(b.source) },
          h('b', {}, whenText(b.at)), h('span', {}, `${b.name || NO_NAME}・レベル${b.level}・けいけんち ${b.xp}`)))),
        h('div', { class: 'adv-dialog-acts' }, h('button', { class: 'adv-btn', onclick: () => close(null) }, 'やめる'))
      ]);
      if (source) openRecord(STORE.restoreFrom(source, clock()));
    };
    const picker = h('input', {
      id: 'adv-file', type: 'file', accept: '.json,application/json,text/plain', hidden: true,
      onchange: async () => {
        const file = picker.files[0];
        if (!file) return;
        let text = '';
        try {
          text = await file.text();
        } catch (e) {
          toast('ファイルを ひらけなかったよ。もういちど えらんでみてね');
          return;
        }
        picker.value = '';
        const check = STORE.importCheck(text);
        if (!check.ok) { toast(check.error === 'newer' ? 'もっと 新しい 版の きろくだよ' : 'ぼうけんの きろくの ファイルでは ないみたい'); return; }
        openRecord(STORE.replace(check.state, clock(), 'import'));
      }
    });
    // 返事を待つ間は、ほかの道（控えから・新しく など）も止める。2つの記録が後先になって入れかわらないように
    const fromCloud = async e => {
      const pressed = e.currentTarget, buttons = [...box.querySelectorAll('button')];
      for (const b of buttons) b.disabled = true;
      toast('クラウドの きろくを 読んでいるよ');
      const { ok, problem } = await sync.restoreFromCloud();
      if (ok) {
        toast('きろくを もどしたよ');
        start();
        afterStart('ok', []);
        band('check', 'なまえと せっていを たしかめてね');   // どちらもクラウドには無い
        return;
      }
      if (!box.isConnected) return;
      for (const b of buttons) b.disabled = false;
      pressed.focus();
      toast(CLOUD_PROBLEMS[problem] || 'クラウドの きろくは つかえなかったよ');
    };
    const fresh = async () => {
      if (!await ask({ title: 'あたらしく はじめる？', body: 'レベルや ずかんは さいしょからに なるよ。', ok: 'つぎへ', cancel: 'やめる' })) return;
      if (!await ask({ title: 'ほんとうに いい？', body: '読めなかった きろくの 写しは、この端末に のこしておくよ。写しが ふえると、古い物から 消えるよ。', ok: 'さいしょから はじめる', cancel: 'やめる' })) return;
      const now = clock(), r = STORE.replace(STATE.newState(now, 'new'), now, 'reset');
      if (r.ok) start(); else openRecord(r);
    };
    box.append(h('div', { class: 'adv-trouble' },
      art(ART.companion(3, 'sleepy'), 'adv-trouble-art'),
      h('h1', {}, h('span', {}, 'きろくを'), h('span', {}, '読めませんでした')),
      h('p', {}, 'いまの きろくには まだ 何も 書いていないよ。おうちの人と いっしょに えらんでね。'),
      h('ul', {},
        h('li', {}, h('button', { class: 'adv-btn adv-btn--main', 'aria-label': '控えから もどす', onclick: fromCopy }, rt('控えから もどす')), h('p', {}, 'この端末に のこしてある、まえの きろくを さがすよ。')),
        linked() ? h('li', {}, h('button', { class: 'adv-btn', onclick: fromCloud }, 'クラウドの記録から戻す'), h('p', {}, 'クラウドに ほぞんしてある きろくを 読むよ。')) : null,
        h('li', {}, h('button', { class: 'adv-btn', onclick: () => picker.click() }, '書き出した ファイルを 読む'), picker, h('p', {}, '「おうちの方へ」で 書き出した ファイルが ある時。')),
        h('li', {}, h('button', { class: 'adv-btn', onclick: fresh }, 'あたらしく はじめる'), h('p', {}, '2回 たしかめてから、さいしょから はじめるよ。')))));
  }
  function drawNewer(box) {
    box.append(h('div', { class: 'adv-trouble' },
      art(ART.companion(3, 'idle'), 'adv-trouble-art'),
      h('h1', {}, h('span', {}, 'このアプリを'), h('span', {}, '新しく'), h('span', {}, 'してください')),
      h('p', {}, 'きろくは もっと 新しい版の アプリで 書かれているよ。こわさないように、ここでは 何も 書いていないよ。'),
      h('button', { class: 'adv-btn adv-btn--main', onclick: reopen }, 'もういちど ひらく')));
  }

  /* ---------- ごほうびの演出 ---------- */
  let celebration = null;   // 今見せている札 {next(), skip()}
  let celebrateLine = Promise.resolve(), celebrateRound = 0;

  // 時刻つきの筋書き。とばした時は、残りをその場で全部終わった形にする
  function timeline() {
    const waiting = new Set(), moves = [];
    let quiet = motion() === 'reduced';
    const tl = {
      get done() { return quiet || (waiting.size === 0 && moves.every(m => m.playState === 'finished')); },
      at(ms, fn) {
        if (quiet) { fn(); return; }
        const item = { ms, fn };
        item.id = root.setTimeout(() => { waiting.delete(item); fn(); }, ms);
        waiting.add(item);
      },
      move(node, frames, options) {
        const m = node.animate(frames, { duration: 600, fill: 'both', easing: 'cubic-bezier(.2,.8,.2,1)', ...options });
        moves.push(m);
        if (quiet) m.finish();
        return m;
      },
      sound(name, arg) { if (!quiet) sfx(name, arg); },
      burst(kind, x, y, options) { if (!quiet) fx.burst(kind, x, y, options); },
      finish() {
        quiet = true;
        const rest = [...waiting].sort((a, b) => a.ms - b.ms);
        waiting.clear();
        for (const item of rest) { root.clearTimeout(item.id); item.fn(); }
        for (const m of moves) m.finish();
      }
    };
    return tl;
  }

  // 1字ずつ動かす見出し。折り返しは言葉の切れ目（空白）だけにする
  const letters = text => h('span', { class: 'adv-letters', 'aria-hidden': 'true' },
    text.split(' ').map(word => h('span', {}, Array.from(word).map(c => h('i', {}, c)))));
  function dropLetters(tl, node, gap) {
    node.querySelectorAll('i').forEach((c, i) => {
      c.style.opacity = '0';
      tl.at(i * (gap || 55), () => {
        c.style.opacity = '';
        tl.move(c, [{ transform: 'translateY(-70px) rotate(-24deg)', opacity: 0 }, { transform: 'translateY(8px) rotate(5deg)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 460 });
      });
    });
  }
  // 桁ごとに回って止まる数字
  function reel(from, to) {
    const digits = String(to), old = String(from).padStart(digits.length, ' ');
    const strips = Array.from(digits).map((d, i) => {
      const steps = 10 + i * 6, list = [old[i]];
      for (let k = steps - 1; k > 0; k--) list.push(String((Number(d) - k + 10 * steps) % 10));
      list.push(d);
      return h('span', { class: 'adv-reel-strip', vars: { '--adv-n': list.length - 1 } }, list.map(x => h('span', {}, x)));
    });
    return {
      node: h('span', { class: 'adv-reel', 'aria-hidden': 'true' }, strips.map(s => h('span', { class: 'adv-reel-window' }, s))),
      spin(tl) {
        strips.forEach((s, i) => {
          const end = `translateY(calc(${s.childElementCount - 1} * -1.15em))`;
          tl.move(s, [{ transform: 'none' }, { transform: end }], { duration: 760 + i * 260, easing: 'cubic-bezier(.15,.7,.2,1.02)' });
        });
      }
    };
  }
  const buddySay = (form, mood) => art(ART.companion(form, mood), 'adv-cel-buddy');
  const swap = (node, svg) => { node.innerHTML = svg; };
  const at = node => { const c = centerOf(node); return [c.x, c.y]; };
  const rays = () => h('div', { class: 'adv-rays', 'aria-hidden': 'true' });
  function fireworks(tl, times) {
    times.forEach((ms, i) => tl.at(ms, () => {
      tl.burst('firework', innerWidth * [0.2, 0.8, 0.5, 0.32, 0.7][i % 5], innerHeight * [0.26, 0.2, 0.14, 0.4, 0.38][i % 5], { count: 34 });
      tl.sound('shard');
    }));
  }

  const UNLOCKS = {
    speed: () => ({ name: '素数スピード', line: 'コンピュータと かけらを 取り合う きょうそうだよ', picture: rivalArt(0, 'happy') }),
    trial: () => ({ name: 'ちからだめし', line: 'とじている マスへ とびこせるように なったよ', picture: ART.star(true) }),
    tower: () => ({ name: 'むげんの塔', line: '4つの国の 問題が まざった、おわりの ない塔だよ', picture: ART.boss('dl', 'happy') }),
    solo: () => ({ name: 'ひとりで タイムアタック', line: '時間の 中で かけらを いくつ 取れるかな', picture: ART.stopwatch() }),
    rival: r => ({ name: ART.RIVALS[r.rival].name, line: `${ART.RIVALS[r.rival].tagline}と きょうそう できるよ`, picture: rivalArt(r.rival, 'happy') }),
    ura: r => ({ name: `${LANDS[r.land].name}の ハード`, line: '地図の「あそびかた」から えらべるよ', picture: ART.boss(r.land, 'idle') }),
    oni: r => ({ name: `${LANDS[r.land].name}の 鬼ハード`, line: 'いのちが なくなったら おしまい。きみに ときぬけるかな？', picture: ART.oni({ mood: 'happy' }) }),
    kami: r => ({ name: `${LANDS[r.land].name}の ${MAKE_NAMES.kami}`, line: [makeText(r.land, 'about'), 'きみに できるかな？'].filter(Boolean).join('。'), picture: ART.kami({ mood: 'happy' }) }),
    zkami: r => ({ name: `${LANDS[r.land].name}の ${MAKE_NAMES.zkami}`, line: '数を つくっても、できあがるまで 見えないよ。きみに できるかな？', picture: ART.kami({ mood: 'happy' }) }),
    lap2: r => ({ name: TIERS.lap2, line: 'うらの 地図が ひらいた！', picture: ART.landEmblem(r.land) }),
    lapPlain: r => ({ name: TIERS.lapPlain, line: 'うらの 地図が ひらいた！', picture: ART.landEmblem(r.land) }),
    lapOni: r => ({ name: TIERS.lapOni, line: 'うらの 地図が ひらいた！', picture: ART.landEmblem(r.land) }),
    speedOni: r => ({ name: `${ART.RIVALS[r.rival].name}の「鬼」`, line: 'ほんきの はやさで きょうそう できるよ', picture: ART.oniMark() }),
    speedKami: r => ({ name: `${ART.RIVALS[r.rival].name}の 「神」`, line: '数が 式で 出る きょうそうだよ', picture: ART.kami({ mood: 'happy' }) }),
    speedZettai: r => ({ name: `${ART.RIVALS[r.rival].name}の 「絶対神」`, line: 'のこりの 数が さいごまで 見えない きょうそうだよ', picture: ART.kami({ mood: 'happy' }) })
  };
  // 地図の遊び方の、つぎのステージが開いた知らせ（what は「<遊び方>Stage」）。名前と印は TIER_TABLE から
  for (const tier of Object.keys(TIERS)) {
    if (tier !== 'stage') UNLOCKS[`${tier}Stage`] = r => ({ name: `${TIERS[tier]} ${stageName(r.stage)}`, line: 'つぎの マスへ すすもう', picture: tierOf(tier).mark ? tierOf(tier).mark() : ART.landEmblem(r.land) });
  }
  const SECRETS = Object.freeze([
    { mark: 'horn', p: 2, n: 2, name: 'つの', line: 'つのの ある 生き物は、2で われる', why: 'いちの位が 0・2・4・6・8 の 数だよ。' },
    { mark: 'tail', p: 3, n: 3, name: 'しっぽ', line: 'しっぽの ある 生き物は、3で われる', why: 'ぜんぶの 位を たした数も、3で われるよ。' },
    { mark: 'spot', p: 5, n: 5, name: '星の もよう', line: '星の もようの ある 生き物は、5で われる', why: 'いちの位が 0か 5の 数だよ。' },
    { mark: 'eyes', p: null, n: 30, name: '目の数', line: '目の数は、ちがう 素数が いくつ かくれているか', why: '30＝2×3×5 だから 目は 3つ。わると 目も へっていくよ。' }
  ].map(Object.freeze));

  const newPerks = (from, to) => CORE.PERKS.filter(p => p.form > from && p.form <= to);

  // 画面いっぱいの札。答えは {words: 読み上げる文, nodes: 並べる物, play(tl): 動き}
  const BIG = {
    // 相棒が空へとび上がり、数字の上に落ちて来る。ふまれた数字が回って、新しいレベルで止まる
    levelup({ from, to }) {
      const sum = summary(), form = CORE.companionFormFor(from);
      const title = letters('レベルアップ！'), number = reel(from, to), pal = buddySay(form, 'idle'), glow = rays();
      const plate = h('div', { class: 'adv-lv' }, h('span', {}, 'Lv'), number.node);
      const line = h('p', { class: 'adv-cel-line' }, sum.level === to && sum.need ? `つぎの レベルまで あと ${sum.need - sum.into}` : 'ここまで よく つづけたね');
      const mile = milestone(to), tail = [line, mile].filter(Boolean);
      return {
        words: ['レベルアップ！ レベル' + to + 'に なったよ', milestoneText(to)].filter(Boolean).join('。'),
        nodes: [glow, h('h2', {}, title), h('div', { class: 'adv-lv-tower' }, pal, plate), h('div', { class: 'adv-cel-tail' }, tail)],
        play(tl) {
          [glow, ...tail].forEach(x => { x.style.opacity = '0'; });
          dropLetters(tl, title);
          const far = innerHeight;
          tl.move(pal, [{ transform: `translateY(${far}px)` }, { transform: `translateY(${far}px)` }], { duration: 1 });
          tl.at(350, () => {
            tl.sound('tap');
            tl.move(pal, [{ transform: `translate(-90px,${far * 0.75}px) scale(1.5) rotate(-14deg)` }, { transform: `translate(-40px,${-far}px) scale(1.5) rotate(10deg)` }], { duration: 620, easing: 'cubic-bezier(.2,.6,.6,1)' });
          });
          tl.at(1080, () => tl.move(pal, [{ transform: `translateY(${-far}px) scale(.9,1.2)` }, { transform: 'translateY(0) scale(.9,1.2)' }], { duration: 300, easing: 'cubic-bezier(.6,0,1,.7)' }));
          tl.at(1380, () => {
            const [x, y] = at(plate);
            swap(pal, ART.companion(form, 'happy'));
            tl.sound('hit');
            tl.burst('shards', x, y, { count: 34, power: 1.3 });
            tl.move(pal, [{ transform: 'scale(1.3,.62)' }, { transform: 'translateY(-34px) scale(.92,1.12)', offset: 0.4 }, { transform: 'scale(1.1,.9)', offset: 0.75 }, { transform: 'none' }], { duration: 620 });
            tl.move(plate, [{ transform: 'scale(1.35,.42)' }, { transform: 'scale(.86,1.2)', offset: 0.3 }, { transform: 'scale(1.06,.94)', offset: 0.6 }, { transform: 'none' }], { duration: 640 });
            number.spin(tl);
          });
          [1500, 1680, 1860, 2040].forEach((ms, i) => tl.at(ms, () => tl.sound('combo', i * 2)));
          const stop = 1380 + 760 + 260 * (String(to).length - 1);
          tl.at(stop, () => {
            const [x, y] = at(plate);
            [glow, ...tail].forEach(x => { x.style.opacity = ''; });
            tl.move(glow, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 700 });
            tail.forEach((x, i) => tl.move(x, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: i * 380, fill: 'backwards' }));
            swap(pal, ART.companion(form, 'trick'));
            tl.move(pal, [{ transform: 'none' }, { transform: 'translateY(-64px) rotate(180deg)', offset: 0.4 }, { transform: 'rotate(360deg) scale(1.12,.86)', offset: 0.85 }, { transform: 'rotate(360deg)' }], { duration: 780 });
            tl.sound('levelup');
            tl.burst('star', x, y, { count: 26, power: 1.5 });
            tl.burst('confetti', x, y, { count: 60 });
          });
          fireworks(tl, [stop + 380, stop + 820, stop + 1260, stop + 1700]);
        }
      };
    },

    // 影になって星のかけらを吸いこみ、いちど小さな光まで縮む。間を置いて、新しい姿がはじけて出る
    evolve({ from, to }) {
      const forms = ART.COMPANION_FORMS;
      const before = art(ART.companion(from, 'idle')), after2 = art(ART.companion(to, 'happy'));
      const shadeOld = art(ART.companion(from, 'idle'), 'adv-shade'), shadeNew = art(ART.companion(to, 'happy'), 'adv-shade');
      const oldOne = h('div', { class: 'adv-evo-body' }, before, shadeOld), newOne = h('div', { class: 'adv-evo-body' }, after2, shadeNew);
      const seed = h('div', { class: 'adv-evo-seed' }), wave = h('div', { class: 'adv-evo-wave' }), glow = rays();
      const ring = h('div', { class: 'adv-evo-ring' }, [2, 3, 5, 7, 11, 13, 17, 19].map((p, i) => h('span', { vars: { '--adv-i': i } }, art(ART.shard(p)))));
      const first = letters('相棒が ひかりはじめた'), last = letters(forms[to - 1].name);
      const firstLine = h('p', { class: 'adv-evo-first' }, first), name = h('h2', { class: 'adv-evo-name' }, last);
      const line = h('p', { class: 'adv-cel-line' }, `${forms[from - 1].name}から そだったよ`);
      const learned = newPerks(from, to);
      const perk = h('div', { class: 'adv-perk' }, h('h3', {}, 'あたらしい ちから'), learned.map(p => h('p', {}, h('b', {}, p.name), h('span', {}, p.text))));
      return {
        words: [`相棒が ${forms[to - 1].name}に そだったよ`, ...learned.map(p => `あたらしい ちから「${p.name}」。${p.text}`)].join('。'),
        nodes: [glow, h('div', { class: 'adv-evo-head' }, firstLine, name), h('div', { class: 'adv-evo' }, ring, seed, wave, oldOne, newOne), h('div', { class: 'adv-cel-tail' }, line, perk)],
        play(tl) {
          const hide = (...list) => list.forEach(x => { x.style.opacity = '0'; });
          const reveal = (...list) => list.forEach(x => { x.style.opacity = ''; });
          hide(glow, name, newOne, seed, wave, line, perk, ring, shadeOld);
          dropLetters(tl, first, 60);
          tl.at(700, () => {
            reveal(shadeOld, ring);
            tl.sound('kira');
            tl.move(shadeOld, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-in' });
            tl.move(ring, [{ transform: 'rotate(0) scale(2.2)', opacity: 0 }, { transform: 'rotate(140deg) scale(1.1)', opacity: 1, offset: 0.4 }, { transform: 'rotate(560deg) scale(0)', opacity: 1 }], { duration: 2000, easing: 'cubic-bezier(.5,0,.9,.6)' });
          });
          // 鼓動。だんだん速く（1秒に3回まで）
          [1000, 1560, 2040, 2420].forEach((ms, i) => tl.at(ms, () => {
            tl.sound('count');
            tl.move(oldOne, [{ transform: 'none' }, { transform: `scale(${1.08 + i * 0.05},${0.94 - i * 0.03})`, offset: 0.4 }, { transform: 'none' }], { duration: 340 });
          }));
          tl.at(2100, () => tl.sound('evolve'));
          tl.at(2760, () => {
            reveal(seed);
            tl.move(oldOne, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.16,.8)', opacity: 1, offset: 0.3 }, { transform: 'scale(0)', opacity: 1 }], { duration: 420, easing: 'ease-in' });
            tl.move(seed, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 420 });
            tl.move(firstLine, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
          });
          tl.at(3480, () => {
            const [x, y] = at(newOne);
            reveal(newOne, wave, glow);
            tl.move(seed, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(3)', opacity: 0 }], { duration: 260 });
            tl.move(wave, [{ transform: 'scale(.1)', opacity: 1 }, { transform: 'scale(9)', opacity: 0 }], { duration: 900 });
            tl.move(glow, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 800 });
            tl.move(newOne, [{ transform: 'scale(0) rotate(-30deg)' }, { transform: 'scale(1.32) rotate(6deg)', offset: 0.45 }, { transform: 'scale(.93)', offset: 0.72 }, { transform: 'none' }], { duration: 760 });
            tl.move(shadeNew, [{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 1100 });
            tl.burst('shards', x, y, { count: 40, power: 1.6 });
            tl.burst('star', x, y, { count: 24, power: 1.7 });
          });
          tl.at(4300, () => {
            reveal(name, line);
            dropLetters(tl, last, 70);
            tl.move(line, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
            swap(after2, ART.companion(to, 'trick'));
            tl.move(newOne, [{ transform: 'none' }, { transform: 'translateY(-40px) rotate(-8deg)', offset: 0.35 }, { transform: 'scale(1.1,.88)', offset: 0.7 }, { transform: 'none' }], { duration: 640 });
            tl.sound('win');
          });
          fireworks(tl, [4400, 4900, 5400, 5900]);
          tl.at(5300, () => {
            reveal(perk);
            tl.sound('kira');
            tl.burst('sparkle', ...at(perk), { count: 16 });
            tl.move(perk, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 560 });
          });
          tl.at(6000, () => swap(after2, ART.companion(to, 'happy')));
        }
      };
    },

    // かぎがふるえて外れ、とびらが左右に開く
    unlock(r) {
      const { name, line, picture } = UNLOCKS[r.what](r);
      const inside = art(picture, 'adv-door-inside'), left = h('i', { class: 'adv-door-l' }), right = h('i', { class: 'adv-door-r' }), lock = art(ART.lockIcon(), 'adv-door-lock');
      const label = letters(name), glow = rays(), words = h('p', { class: 'adv-cel-line' }, line);
      return {
        words: `「${name}」が ひらいたよ。${line}`,
        nodes: [glow, h('p', { class: 'adv-cel-kicker' }, '新しく ひらいたよ'), h('div', { class: 'adv-door', 'aria-hidden': 'true' }, inside, left, right, lock), h('h2', {}, label), words],
        play(tl) {
          [glow, label, words].forEach(x => { x.style.opacity = '0'; });
          tl.at(300, () => {
            tl.sound('tap');
            tl.move(lock, [{ transform: 'none' }, { transform: 'rotate(-16deg)', offset: 0.2 }, { transform: 'rotate(14deg)', offset: 0.4 }, { transform: 'rotate(-12deg)', offset: 0.6 }, { transform: 'rotate(9deg)', offset: 0.8 }, { transform: 'none' }], { duration: 700, easing: 'linear' });
          });
          tl.at(1150, () => {
            tl.sound('chest');
            tl.burst('sparkle', ...at(lock));
            tl.move(lock, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-30px) rotate(30deg)', opacity: 1, offset: 0.3 }, { transform: 'translate(60px,46vh) rotate(260deg)', opacity: 0 }], { duration: 800, easing: 'ease-in' });
          });
          tl.at(1500, () => {
            tl.move(left, [{ transform: 'none' }, { transform: 'perspective(600px) rotateY(-112deg)' }], { duration: 900 });
            tl.move(right, [{ transform: 'none' }, { transform: 'perspective(600px) rotateY(112deg)' }], { duration: 900 });
            tl.move(inside, [{ transform: 'scale(.3)' }, { transform: 'scale(1.18)', offset: 0.7 }, { transform: 'none' }], { duration: 1000 });
          });
          tl.at(1900, () => {
            [glow, label, words].forEach(x => { x.style.opacity = ''; });
            tl.move(glow, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 700 });
            dropLetters(tl, label, 60);
            tl.move(words, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
            tl.sound('levelup');
            tl.burst('confetti', ...at(inside));
          });
        }
      };
    },

    // 残りを1枚に並べる。1つずつ飛びこむ
    rest({ list }) {
      const items = list.map(r => NOTES[r.type](r)), title = letters('まとめて ひらいたよ'), glow = rays();
      const rows = items.map(i => h('li', {}, art(i.picture), h('span', {}, i.text)));
      return {
        long: true,
        words: `まとめて ひらいたよ。${items.map(i => i.text).join('。')}`,
        nodes: [glow, h('h2', { class: 'adv-cel-rest' }, title), h('ul', { class: 'adv-chips' }, rows)],
        play(tl) {
          dropLetters(tl, title, 40);
          rows.forEach((row, i) => {
            row.style.opacity = '0';
            tl.at(420 + i * 220, () => {
              row.style.opacity = '';
              tl.sound('combo', i);
              tl.move(row, [{ transform: `translate(${i % 2 ? 60 : -60}px,-70px) rotate(${i % 2 ? 14 : -14}deg) scale(.5)`, opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.65 }, { transform: 'none', opacity: 1 }], { duration: 440 });
              tl.burst('sparkle', ...at(row.firstChild), { count: 7 });
            });
          });
          tl.at(500 + rows.length * 220, () => { tl.sound('win'); tl.burst('confetti', innerWidth / 2, innerHeight * 0.3, { count: 70 }); });
        }
      };
    }
  };

  // 小さい帯と「まとめて ひらいたよ」に出す1行。ここに無い種類（経験値・図鑑・ほし など）は、結果の画面が自分で見せるので出さない
  const NOTES = {
    levelup: r => ({ picture: ART.star(true), text: `レベル${r.to}に なったよ` }),
    evolve: r => ({ picture: ART.companion(r.to, 'happy'), text: [`相棒が ${ART.COMPANION_FORMS[r.to - 1].name}に そだったよ`, ...newPerks(r.from, r.to).map(p => `ちから「${p.name}」`)].join('・') }),
    title: r => ({ picture: ART.titleBadge(r.no), text: `新しい 称号「${CORE.TITLES[r.no - 1].name}」` }),
    quest: r => ({ picture: ART.medal('silver'), text: `クエスト できた！ 「${STATE.QUESTS.find(q => q.id === r.id).text}」` }),
    questAll: () => ({ picture: ART.medal('gold'), text: 'きょうの クエスト ぜんぶ できた！' }),
    towerUp: r => ({ picture: PLACE.dl, text: `むげんの塔 ${r.floor}階へ` }),
    unlock: r => {
      if (r.what === 'stage') return { picture: ART.landEmblem(r.land), text: `${LANDS[r.land].name} ${stageName(r.stage)}が ひらいたよ` };
      const { name, picture } = UNLOCKS[r.what](r);
      return { picture, text: r.what === 'rival' ? `${name}と きょうそう できるよ` : `${name}が ひらいたよ` };
    },
    streak: r => ({
      picture: r.ticketUsed || r.ticketGained ? ART.ticket() : ART.star(true),
      text: [r.restart ? 'おかえり！ また きょうから かぞえよう' : `${r.count}日 つづいているよ`,
        r.ticketUsed ? `お休み券を ${r.ticketUsed}まい つかったよ` : '', r.ticketGained ? 'お休み券を 1まい もらったよ' : ''].filter(Boolean).join('・')
    })
  };
  // いのちで戦う遊び方（鬼・神・絶対神）が開いた知らせは、大きい札
  const isBig = r => ['levelup', 'evolve'].includes(r.type) || (r.type === 'unlock' && (['speed', 'trial', 'tower', 'solo', 'speedKami', 'speedZettai'].includes(r.what) || Boolean(modeOf(r.what).lives)));
  const MOST_CARDS = 3;

  // 札を1枚見せて、「つぎへ」か「とばす」まで待つ
  function present(card, more) {
    const label = card.words;
    return new Promise(done => {
      const tl = timeline(), before = doc.activeElement;
      const nextButton = h('button', { class: 'adv-btn adv-btn--main', onclick: e => { e.stopPropagation(); mine.next(); } }, more ? 'つぎへ' : 'とじる');
      const skipButton = more ? h('button', { class: 'adv-btn adv-cel-skip', onclick: e => { e.stopPropagation(); mine.skip(); } }, 'とばす') : null;
      const box = h('div', { class: `adv-cel adv-cel--big${more ? '' : ' adv-cel--last'}${card.long ? ' adv-cel--rest' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label, onclick: () => mine.next() },
        card.nodes, h('div', { class: 'adv-cel-acts' }, skipButton, nextButton));
      const end = how => {
        if (celebration !== mine) return;
        celebration = null;
        tl.finish();
        root.removeEventListener('keydown', onKeys);
        main.inert = false;
        el('adv-bands').inert = false;
        box.remove();
        if (before && before.isConnected) before.focus({ preventScroll: true });
        done(how);
      };
      const mine = {
        next() { if (tl.done) end('next'); else tl.finish(); },   // 1回目は動きを終わらせ、2回目で次へ
        skip: () => end('skip')
      };
      const onKeys = e => {
        // 答えの Enter を押したままだと、出たばかりの札が次々に閉じてしまう
        if (e.repeat) { if (e.key !== 'Tab') e.preventDefault(); return; }
        if (e.key === 'Escape') { e.preventDefault(); mine.skip(); }
        if (e.key === 'Tab') {   // 札の中のボタンだけを回る
          const list = [skipButton, nextButton].filter(Boolean);
          e.preventDefault();
          list[(list.indexOf(doc.activeElement) + (e.shiftKey ? list.length - 1 : 1)) % list.length].focus();
        }
      };
      celebration = mine;
      main.inert = true;
      el('adv-bands').inert = true;
      over.append(box);
      root.addEventListener('keydown', onKeys);
      nextButton.focus({ preventScroll: true });
      say(label);
      card.play(tl);
    });
  }

  /* 小さい帯。画面の上に1つずつ出て、自分で消える。押す物は無く、下の画面はそのまま押せる */
  let ribbon = null;   // {items: 残り, stop()}
  const RIBBON_MS = 2400;
  function clearRibbon() {
    if (ribbon) ribbon.stop();
  }
  function showRibbon(items) {
    if (!items.length) return;
    if (ribbon) { ribbon.add(items); return; }
    const all = [...items], label = () => all.map(i => i.text).join('。');
    const box = h('div', { class: 'adv-cel adv-cel--band', role: 'group', 'aria-label': label() });
    let timerId = 0, no = 0;
    const mine = {
      add(more) { all.push(...more); box.setAttribute('aria-label', label()); say(more.map(i => i.text).join('。')); },
      stop() { root.clearTimeout(timerId); box.remove(); if (ribbon === mine) ribbon = null; }
    };
    function step() {
      const item = all[no];
      if (!item) { mine.stop(); return; }
      no += 1;
      const row = h('p', { class: 'adv-chip' }, art(item.picture), h('span', {}, item.text));
      box.style.setProperty('--adv-y', `${Math.max(0, el('adv-bands').getBoundingClientRect().bottom)}px`);
      box.replaceChildren(row);
      sfx('star');
      if (motion() === 'full') row.animate([{ transform: 'translateY(-140%) scale(.8)', opacity: 0 }, { transform: 'translateY(8%) scale(1.03)', opacity: 1, offset: 0.12 }, { transform: 'none', opacity: 1, offset: 0.18 }, { transform: 'none', opacity: 1, offset: 0.92 }, { transform: 'translateY(-60%)', opacity: 0 }], { duration: RIBBON_MS, fill: 'both' });
      timerId = root.setTimeout(step, RIBBON_MS);
    }
    ribbon = mine;
    over.append(box);
    say(label());
    step();
  }

  // 札は多くて3枚。入りきらない札と小さい物は、最後の1枚にまとめる。レベルアップと進化は、開いた物より先に選ぶ
  function planCards(list) {
    const cards = list.filter(isBig), small = list.filter(r => !isBig(r) && NOTES[r.type]);
    if (!cards.length) return { cards: [], small };
    const keep = cards.length + (small.length ? 1 : 0) > MOST_CARDS ? MOST_CARDS - 1 : cards.length;
    const first = [...cards.filter(r => r.type !== 'unlock'), ...cards.filter(r => r.type === 'unlock')].slice(0, keep);
    const shown = cards.filter(r => first.includes(r)), rest = [...cards.filter(r => !first.includes(r)), ...small];
    return { cards: rest.length ? [...shown, { type: 'rest', list: rest }] : shown, small: [] };
  }
  async function playRewards(list, round) {
    if (round !== celebrateRound) return;
    const { cards, small } = planCards(list);
    showRibbon(small.map(r => NOTES[r.type](r)));
    for (let i = 0; i < cards.length; i++) {
      if (round !== celebrateRound) return;
      if (await present(BIG[cards[i].type](cards[i]), i < cards.length - 1) === 'skip') return;
    }
  }
  const makeTold = what => Object.keys(CORE.MODE_TABLE).find(tier => modeOf(tier).needsKami && (what === tier || what === `${tier}Stage`));   // 神ハードの部品が要る遊び方の知らせなら、その遊び方
  // 神ハードの部品が読めない回は、地図にボタンが無いので「ひらいたよ」も出さない（次に読めた時は、ボタンの「あたらしい」で分かる）
  const canShow = r => r.type !== 'unlock' || !makeTold(r.what) || Boolean(tierOf(makeTold(r.what)));
  function celebrate(rewards) {
    const round = celebrateRound, list = (Array.isArray(rewards) ? rewards : []).filter(canShow);
    // 演出の中で何か起きても、呼んだ画面の流れは止めない
    celebrateLine = celebrateLine.then(() => playRewards(list, round)).catch(e => { endCelebration(); reportError(e); });
    return celebrateLine;
  }
  function endCelebration() {
    celebrateRound += 1;
    if (celebration) celebration.skip();
  }

  /* ---------- 休けい ---------- */
  let activeMs = 0, drawnMoment = '';
  const momentKey = () => STATE.dayKey(clock()) + skyPhase();
  function watchBreak() {
    drawnMoment = momentKey();
    const STEP = 15000, LONG_REST = 5 * 60000;
    let hiddenAt = 0;
    root.setInterval(() => {
      const minutes = settings().breakMin;
      if (doc.hidden || !minutes || !state()) return;
      activeMs += STEP;
      if (activeMs < minutes * 60000) return;
      activeMs = 0;
      band('rest', `${minutes}分 つづけて あそんだよ。すこし きゅうけい しよう`);
    }, STEP);
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > LONG_REST) activeMs = 0;
      // 開いたまま日や時刻が変わっていたら、空とクエストを今に合わせる
      if (state() && momentKey() !== drawnMoment) { drawnMoment = momentKey(); redraw(); }
    });
  }

  /* ---------- 起動 ---------- */
  function start(atHome) {
    applySettings();
    if (!state().onboarded) { go('onboard'); return; }
    if (atHome) { go('home'); return; }
    const saved = STORE.viewName.get(), run = STORE.session.get();
    const kept = root.history.state && root.history.state.adv ? root.history.state : null;
    if (saved === 'play') {
      if (run && RUN_MODES.includes(run.mode) && views.has('play') && go('play', { ...run.params, mode: run.mode, resume: true })) return;
      go('home');
      return;
    }
    if (saved === 'onboard' || !views.has(saved)) { go('home'); return; }
    go(saved, kept && kept.name === saved ? kept.params : {});
  }
  function startDemo() {
    const run = demoScenes.get(demo.scene);
    if (run) { useDemo(demoState('rich')); run(useDemo); return; }
    applySettings();
    mount('demo', {}, box => box.append(h('div', { class: 'adv-trouble' },
      h('h1', {}, 'この見本は まだ ありません'),
      h('p', {}, '見られる 場面'),
      h('ul', { class: 'adv-demo-list' }, [...demoScenes.keys()].map(name => h('li', {}, h('a', { class: 'adv-btn', href: `#demo=${name}` }, name)))))), '見本');
  }
  function localStore() {
    try {
      return root.localStorage;
    } catch (e) {
      return null;   // 触るだけで断る端末がある。null を渡すと、STORE は「使えない」として開く
    }
  }
  function openStore(hash) {
    const { status, state: s, fixed } = STORE.open({ storage: demo ? STORE.memoryStorage() : localStore(), now: clock() });
    applySettings();
    if (demo) { startDemo(); return; }
    startCloud();
    if (hash) takeLink(hash);
    if (status === 'newer') { mount('trouble', {}, drawNewer, 'このアプリを新しくしてください'); return; }
    // 'corrupt' と 'backup'（本体が無く、控えだけ残っている）。どちらも、選んでもらうまで何も書かない
    if (!s) { showCorrupt(); return; }
    const begin = r => {
      start(Boolean(r && r.adopted));   // ほかの端末の続きになった時は、前に見ていた画面でなくホームから
      afterStart(status, fixed);
    };
    // 端末の記録が直された・1つ前の控えに戻った。進みと取り違えて、クラウドの記録を黙って上書きしないように知らせておく
    if (linked() && (status === 'restored' || (fixed && fixed.length))) sync.localRepaired();
    // クラウド保存をしている端末だけ、ほかの端末の続きを待ってから始める（長くて4秒）
    if (linked()) sync.boot().catch(reportError).then(begin);
    else begin();
  }
  function afterStart(status, fixed) {
    if (status === 'restored') toast('ひとつ前の きろくから もどしたよ');
    if (fixed && fixed.length) showRibbon([{ picture: ART.medal('silver'), text: 'きろくの 一部を なおしたよ' }]);
    if (status === 'unavailable') band('save', 'この端末では きろくを ほぞん できないみたい。このまま あそべるけれど、とじると 消えるよ', null, ASK_GROWNUP);
    if (root.navigator.storage && root.navigator.storage.persist) {
      // 断られても遊べる。消えにくくなるだけなので、画面には出さない
      root.navigator.storage.persist().then(nothing, nothing);
    }
  }
  // スマホを横にした時の案内。低いだけのパソコンのまどでは出さない。出すかどうかは CSS が決める。下の条件は adventure.css の .adv-turn と同じにする
  const turnQuery = root.matchMedia('(orientation: landscape) and (max-height: 480px) and (hover: none) and (pointer: coarse)');
  const covered = () => turnQuery.matches;
  const onCover = fn => { scope.covers.push(fn); };
  function tellCover() {
    for (const fn of [...scope.covers]) {
      try {
        fn(covered());
      } catch (e) {
        reportError(e);   // 1つが落ちても、残りには知らせる
      }
    }
  }
  const turnPhone = () => h('div', { class: 'adv-turn' },
    art(scene(150, 150, '<g class="adv-turn-phone"><rect x="44" y="16" width="62" height="118" rx="12" fill="#1b2440"/><rect x="50" y="28" width="50" height="90" rx="4" fill="#cdeeff"/>' +
      '<path d="M50 92Q75 74 100 92V114Q100 118 96 118H54Q50 118 50 114Z" fill="#8fd07a"/><circle cx="86" cy="44" r="7" fill="#ffd95e"/><path d="M68 126h14" stroke="#fff6df" stroke-width="3"/></g>'), 'adv-turn-art'),
    h('p', { role: 'status' }, 'たてに してね'));
  const WORDS_WAIT = 800, WORDS_WAIT_DEMO = 9000;
  function boot() {
    let hash = '', opened = false;
    root.addEventListener('hashchange', () => {
      if (demo || readDemo()) { reopen(); return; }
      const text = takeHash();
      if (!text || !CORE || !STATE || !STORE || !ART) return;
      if (!opened) { hash = text; return; }
      if (link(text) && current && current.params === CORRUPT) showCorrupt();   // 「クラウドの記録から戻す」を足す
    });
    hash = takeHash();   // 始められない時も、合言葉を URL に残さない
    if (!CORE || !STATE || !STORE || !ART) { root.ADV_BOOT.failed(); return; }
    root.ADV_BOOT.started();
    root.history.scrollRestoration = 'manual';
    doc.body.append(turnPhone());
    markKeys();
    if (mouseQuery.addEventListener) mouseQuery.addEventListener('change', markKeys);
    if (turnQuery.addEventListener) turnQuery.addEventListener('change', tellCover);
    fx.init(el('adv-fx'));
    // 音は、押した時に起こさないと鳴らない端末がある
    for (const type of ['pointerdown', 'click', 'keydown']) doc.addEventListener(type, () => fx.unlockAudio(), true);
    doc.addEventListener('keydown', onKey);
    doc.addEventListener('visibilitychange', () => doc.documentElement.toggleAttribute('data-hidden', doc.hidden));
    root.addEventListener('popstate', onBack);
    root.addEventListener('storage', onOtherTab);
    for (const q of [darkQuery, calmQuery]) if (q.addEventListener) q.addEventListener('change', () => { applySettings(); redraw(); });
    const waitWords = root.ADV_BOOT.words || (fn => fn());   // 前の版の頁が残っていても始められるように
    const begin = () => {
      if (opened) return;
      opened = true;
      root.clearTimeout(late);
      openStore(hash);
      watchBreak();
      if (!demo) watchCloud();
    };
    // ことわざのデータは大きいので、少しだけ待って先に始める。見本は、毎回同じ絵にするため届くまで待つ
    const late = root.setTimeout(begin, demo ? WORDS_WAIT_DEMO : WORDS_WAIT);
    waitWords(() => { if (opened) wordsArrived(); else begin(); });
  }

  /* ---------- 見本の場面 ---------- */
  demoScene('home-new', use => { use(demoState('new')); go('home'); });
  demoScene('home-rich', () => go('home'));
  demoScene('map', () => go('map', { land: 'pf' }));
  demoScene('onboard', use => { const s = demoState('new'); use({ ...s, name: '', onboarded: false }); go('onboard'); });
  demoScene('levelup', () => { go('home'); celebrate([{ type: 'levelup', from: 19, to: 20 }, { type: 'title', no: 5 }]); });
  demoScene('evolve', () => { go('home'); celebrate([{ type: 'evolve', from: 3, to: 4 }]); });
  const demoRun = (land, stage, cleared, xp) => commit({ type: 'runEnd', mode: 'stage', land, stage, cleared, stars: cleared ? 2 : 0, xp: { first: xp, retry: 0, bonus: 0, total: xp }, firstCount: 0, comboMax: 0, ms: 190000 });
  demoScene('assist', () => { demoRun('mul', 6, false, 0); demoRun('mul', 6, false, 0); go('home'); });
  demoScene('detour', () => { for (let i = 0; i < STATE.DETOUR_AT; i++) demoRun('mul', 6, false, 0); go('home'); });
  demoScene('milestone', use => { use(demoState('new')); demoRun('pf', 1, true, CORE.totalForLevel(CORE.UNLOCK_LEVEL.solo - 1) + 60); go('home'); });
  demoScene('perk', () => { go('home'); celebrate([{ type: 'evolve', from: 2, to: 3 }]); });
  demoScene('guard', () => mount('demo', {}, box => box.append(h('div', { class: 'adv-guards' }, h('h1', {}, 'むげんの塔の 番人'),
    [1, 2, 3].map(size => art(ART.guard({ size }))), ['hit', 'happy', 'sad'].map(mood => art(ART.guard({ mood }))), LAND_KEYS.map(land => art(ART.boss(land))))), '見本'));
  demoScene('save-error', () => {
    // 読めるけれど書けない保存で開き直し、本物の道で帯を出す
    const full = STORE.memoryStorage(), text = STORE.exportText();
    full.setItem('adv_state_v1', text);
    STORE.open({ storage: { ...full, get length() { return full.length; }, setItem() { throw new Error('いっぱい'); } }, now: clock() });
    go('home');
    commit({ type: 'settings', patch: { breakMin: 15 } });
  });
  demoScene('corrupt', () => {
    const broken = STORE.memoryStorage();
    broken.setItem('adv_state_v1', '{こわれた きろく');
    STORE.open({ storage: broken, now: clock() });
    applySettings();
    showCorrupt();
  });

  root.ADV_APP = {
    view, go, state, summary, hasKotowaza, commit, session: STORE ? STORE.session : null, h, art, rivalArt, rt, fx, sfx, say, toast, ask, prompt, after, every, keys, onCover, covered,
    nextStop, tiers: TIERS, tierOf, tierMarks, markTier, makeNames: MAKE_NAMES, makeText, bindLines, makeBlind: MAKE_BLIND, paceLine: PACE_LINE, endLine: END_LINE, bookPage, sumLine, showTier, milestone, milestoneText, guardSize, guardLeave, leave, enterPlay, showLimit, limitText: LIMIT_TEXT, quitText: QUIT_TEXT, quitFor, lands: LANDS, stageName, secrets: SECRETS, whenText, onStartOver, startOver, cloud, onAdopt, clock, demo, demoScene, demoState, motion, celebrate
  };
  // ほかの画面のファイルが全部読まれてから始める
  if (doc.readyState === 'complete') boot();
  else doc.addEventListener('DOMContentLoaded', boot);
})(window);
