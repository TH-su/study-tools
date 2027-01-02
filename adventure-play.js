// 冒険モードの、問題を解く画面 play（4つの国・ボス・解説・結果・たからばこ・ちからだめし・塔・リベンジ）。
// 出題・判定・★・経験値は ADV_CORE、記録は ADV_APP.commit に任せ、ここは見せ方と入力だけを受け持つ。
//
// やりかけ（ADV_APP.session）は {runId, mode, params, run, seq, tally}。
//   tally  結果の画面までためる物 {held: 大きいごほうび, xp: 増えた経験値の合計, gain: そのうち この回の分, quest: そのうち 課題の分,
//          quests: この回で進んだ課題の id, ms: 遊んだ時間, ended: 終わりの記録が済んだか,
//          late: ほかのまどが先に開けた たからばこだった（記録には入っていない）}
//   params.assist は「やさしい回」（全部の問題でヒントが先に出る）。経験値は、クリアした回の終わりに1度だけ入る
// ハード（mode 'ura'）と鬼ハード（'oni'）も同じ流れ。鬼ハードは「チャンス」の代わりに、その回ぜんぶで使う いのち を出す。
// 神ハード（'kami'）は、素数の札を置いて数を「つくる」。いのちの出し方は鬼ハードと同じ。問題の n や factors は無い事があるので、
//   種類で分ける所は全部 kindOf(q) を見る（神の問題は 'kami'）。文・判定・手は ADV_KAMI の口に任せる。
// 流れ: enter → battle（ask 問題を出す → settle 答えが決まる → next）→ showResult。
//   最後の答えが決まった時に終わりの記録まで済ませるので、結果を見る前に閉じてもクリアは消えない。
//   A.commit が null を返したら、そこで終える（やりかけも書かない。殻がホームへ移す）。
// 端末に置くのは advcfg_howto だけ: 「あそびかた」を見た国の名前（pf など。裏で見た時は、裏の遊び方の名前を付けて lap2:pf）の配列。記録を最初からにした時（A.onStartOver）に消す。
(function () {
  'use strict';

  const A = window.ADV_APP, C = window.ADV_CORE, S = window.ADV_STATE, ART = window.ADV_ART, K = window.ADV_KAMI;   // K（神ハードの問題）が無い時は、神ハードだけが無い
  if (!A || !C || !S || !ART) return;   // 足りない時は、殻が「読みこめませんでした」を出している
  const { h, art, rt } = A;

  // 国の名前と色は A.lands、決まりの数は C.RULES が持つ。ここは戦いの中だけの言葉（out は、鬼ハードで いのちが尽きた問題の、解き方の前の一言。鬼を遊べる国には要る）
  const LANDS = {
    pf: { boss: '森の ぬし', ask: 'どの 素数で われる？ もう われなければ「素数だ！」', out: 'さいごの 数は こう わけるよ' },
    mul: { boss: '峠の ぬし', ask: '□に 入る 数は いくつかな？', out: 'さいごの 問題は こう とくよ' },
    dl: { boss: '塔の ぬし', ask: '□に 入る 数は いくつかな？', out: 'さいごの 問題は こう とくよ' },
    kj: { boss: '里の ぬし', ask: '4つの 中から えらんでね', out: 'こたえは これだよ' }
  };
  const kindOf = q => (q.kami ? 'kami' : q.land);   // 問題の型。見せ方と入力は、これで引く（「つくる」問題は、どの国でも 'kami'）
  const KJ_ASK = {
    m2t: 'この いみの ことばは どれ？', t2m: 'この ことばの いみは どれ？', blank: '〔　〕に 入る ことばは どれ？',
    sim: 'これと にた いみの ことばは どれ？', opp: 'これと はんたいの いみの ことばは どれ？'
  };
  const MODES = [...Object.keys(A.tiers), 'trial', 'tower', 'review', 'chest'];   // 神ハードの部品が読めない回は、A.tiers に神ハードが無い
  const isTier = mode => mode !== 'stage' && Boolean(A.tierOf(mode));   // ハード・鬼ハード・神ハード・裏（ハード）。名前は A.tiers、遊び方ごとの違いは A.tierOf
  const isMake = mode => isTier(mode) && Boolean(A.tierOf(mode).make);   // 「つくる」問題の遊び方（神ハード）
  // 登場と結果の見せ方: 'make'（つくる）・'lives'（いのちで戦う）・'hard'（いっぱつの数で決まる、ふつうの ほか）。地図の遊び方でない物と ふつうは、mode のまま
  const styleOf = mode => (!isTier(mode) ? mode : isMake(mode) ? 'make' : A.tierOf(mode).lives ? 'lives' : 'hard');
  const { BOSS_STAGE, REVIEW_QUESTIONS } = C.RULES, { stageName } = A;
  const DIGITS_MAX = 7;
  const PF_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'q', 'w', 'e', 'r', 't'];
  const MARKS = Object.fromEntries(A.secrets.filter(s => s.p).map(s => [s.mark, s.p]));   // つの・しっぽ・星のもようが表す素数
  const STEP_MS_MAX = 2 * 60000;                 // 1手の間がこれより長い時は、席を外していたとみなす
  const TAP_GUARD_MS = 350;                      // 出たばかりの「つぎへ」を、前の手の続きで押させない
  const LIGHT = ['xp', 'zukan', 'kira', 'secret', 'graduate'];   // その場で見せるごほうび
  const ON_RESULT = ['stars', 'chestReady'];                     // 結果の画面そのものが見せる物

  const hasKotowaza = () => typeof KOTOWAZA !== 'undefined';
  const questionCtx = () => ({ kotowaza: hasKotowaza() ? KOTOWAZA : [], recent });
  const calm = () => A.motion() === 'reduced';
  const landName = land => A.lands[land].name;
  const last = list => list[list.length - 1];
  const isBoss = run => (run.mode === 'stage' || (isTier(run.mode) && !A.tierOf(run.mode).lives)) && run.stage === BOSS_STAGE;   // まもりのある相手。鬼ハードのボスは いのち で戦うので入れない
  const filled = (q, value) => q.prompt.replace('□', value);
  let recent = [];   // 続けて遊んだ時に、さっきの問題がすぐ出ないように

  /* ---------- 動きの部品 ---------- */
  function move(node, frames, options) {
    if (calm()) return null;
    return node.animate(frames, { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards', ...options });
  }
  const RISE = [{ transform: 'translateY(14px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }];   // 横に長い札用（ふくらむと画面からはみ出す）
  const POP = [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1.18)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }];
  const SQUASH = [{ transform: 'none' }, { transform: 'scale(1.24,.68)', offset: 0.25 }, { transform: 'scale(.9,1.14)', offset: 0.6 }, { transform: 'none' }];
  const SHAKE = [0, -7, 6, -4, 3, 0].map(x => ({ transform: `translateX(${x}px)` }));
  const QUAKE = [[0, 0], [-5, 3], [5, -3], [-4, -2], [3, 2], [0, 0]].map(([x, y]) => ({ transform: `translate(${x}px,${y}px)` }));
  const LIFE_COLORS = ['#ff5a4d', '#ffc93c', '#fff6df'];
  const CHEER = [{ transform: 'none' }, { transform: 'scale(1.12,.84)', offset: 0.15 }, { transform: 'translateY(-22%) scale(.94,1.08)', offset: 0.4 }, { transform: 'scale(1.1,.88)', offset: 0.65 }, { transform: 'translateY(-10%)', offset: 0.82 }, { transform: 'none' }];
  function center(node) {
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, width: r.width };
  }
  function burstAt(node, kind, options) {
    const c = center(node);
    A.fx.burst(kind, c.x, c.y, options);
  }
  // 粒は画面いっぱいの canvas に出るので、戦いの間は絵の枠（札の下から）だけが見えるように切る。box が null なら切らない
  const sparks = document.getElementById('adv-fx');
  function clipSparks(box) {
    if (sparks) sparks.style.clipPath = box ? `inset(${Math.max(0, box.top)}px ${Math.max(0, innerWidth - box.right)}px ${Math.max(0, innerHeight - box.bottom)}px ${Math.max(0, box.left)}px)` : '';
  }
  let unwatch = () => {};   // 戦いの間だけ見ている、画面の大きさと流し

  /* ---------- 始められるか・新しい挑戦 ---------- */
  const closed = (title, body) => ({ closed: { title, body } });
  function dueRefs() {
    return S.reviewDue(A.state(), A.clock()).map(r => r.q).filter(q => q.land !== 'kj' || hasKotowaza()).slice(0, REVIEW_QUESTIONS);
  }
  function whyClosed({ mode, land, stage }) {
    if (!MODES.includes(mode)) return closed('この ぼうけんは 見つからなかったよ', 'ホームから えらびなおしてね。');
    if (mode !== 'chest' && A.summary().limitReached) return closed(A.limitText.title, A.limitText.body);
    if (mode === 'review') return dueRefs().length ? null : closed('いま できる リベンジは ないよ', 'まよった 問題は、つぎの日に もどって くるよ。');
    if (mode === 'tower') return null;
    if (!LANDS[land] || !A.state().lands[land].stages[stage]) return closed('この ぼうけんは 見つからなかったよ', 'ホームから えらびなおしてね。');
    if (isTier(mode) && !C.stageRule({ mode, land, stage })) return closed('この ぼうけんは 見つからなかったよ', 'ホームから えらびなおしてね。');
    if (land === 'kj' && !hasKotowaza()) return KJ_CLOSED;
    if (isTier(mode) && stage > S.tierOpen(A.state(), mode, land)) return closed('この マスは まだ とじているよ', '地図で ひらいている マスから すすもう。');
    if (mode === 'stage' && stage > A.state().lands[land].open) return closed('この マスは まだ とじているよ', '地図で ひらいている マスから すすもう。');
    if (mode === 'chest' && A.state().lands[land].stages[stage].chest !== 'ready') return CHEST_OPENED;
    return null;
  }
  function newBox({ mode, land, stage, floor, assist }) {
    const s = A.state(), onMap = !['tower', 'review'].includes(mode);
    const params = onMap ? { mode, land, stage, ...(assist ? { assist: true } : {}) } : mode === 'tower' ? { mode, floor: Math.min(floor || s.tower.floor, s.tower.floor) } : { mode };
    const run = C.startRun({
      ...params, level: A.summary().level, replayHalf: onMap && (isTier(mode) ? S.tierStage(s, mode, land, stage) : s.lands[land].stages[stage]).stars === 3, questions: mode === 'review' ? dueRefs() : null
    });
    return { runId: `${A.clock().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, mode, params, run, tally: newTally() };
  }
  const newTally = () => ({ held: [], xp: 0, gain: 0, quest: 0, quests: [], ms: 0, ended: false });
  // 再読み込みで戻った時は params がやりかけの物そのもの。ちがう場所を選んで来た時は、新しく始める
  function resumable(params) {
    const box = A.session.get();
    if (!box || !box.run || !box.tally || !box.params || box.mode !== params.mode) return null;
    // 次の答えか終わりがもう記録に入っている時は、ほかのまどが先に進めた残り。続けても同じ所で止まるので使わない
    const { applied } = A.state();
    if (Array.isArray(box.run.results) && !box.tally.ended && [box.run.results.length + 1, 'end'].some(x => applied.includes(`${box.runId}:${x}`))) return null;
    const same = ['land', 'stage', 'floor'].every(k => box.params[k] === params[k]) && Boolean(box.params.assist) === Boolean(params.assist);
    return params.resume || same ? box : null;
  }
  // 国の地図の面のやりかけで、その遊び方・国・面の決まりが、この版に無い（後の版が作った物など）。続けると0問で終わってしまう
  const noRule = ({ mode, run }) => (mode === 'stage' || isTier(mode)) && !C.stageRule(run);
  // 続きに ことわざのデータが要るか（もう全部答えた物は、結果を見せるだけなので要らない）
  const needsKotowaza = ({ mode, params, run }) => !C.runSummary(run).done &&
    (params.land === 'kj' || (mode === 'review' && run.questions.slice(run.results.length).some(q => q.land === 'kj')));
  const CHEST_OPENED = closed('この たからばこは もう あけたよ', 'ほかの ステージで ★3を とると、また 出てくるよ。');
  const MODE_CLOSED = name => closed(`${name}は いまは あそべません`, 'ページを ひらき直すと、あそべるように なるかも しれないよ。');
  const KJ_CLOSED = closed('ことわざの里は いまは あそべません', 'ページを ひらき直すと、入れるように なるかも しれないよ。');

  /* ---------- 共通の絵 ---------- */
  const sky = () => (document.documentElement.dataset.theme === 'night' ? 'yoru' : 'hiru');
  const backdrop = () => h('div', { class: 'adv-play-back', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  // 相棒のちからで増えた まもりは、色を変える
  const shieldRow = ({ shields, shieldsLeft: left }) => {
    const plain = C.perks(1).bossShields, more = shields - plain;
    return h('span', { class: 'adv-play-shields', role: 'img', 'aria-label': `まもり のこり ${left}まい${more > 0 && left > plain ? `。${left - plain}まいは ${perkName('shield')}` : ''}` },
      Array.from({ length: shields }, (_, i) => h('i', { 'data-broken': i >= left ? '1' : null, 'data-more': i >= plain ? '1' : null })));
  };
  // 相棒のちからの名前。id は core の PERKS の物
  const perkName = id => `相棒の ちから「${C.PERKS.find(p => p.id === id).name}」`;
  // ちからの小さい印。花は「たからの はな」、つながった輪は「でんせつの きずな」
  const PERK_MARK = {
    flower: '<svg viewBox="0 0 24 24"><g fill="#f28bb0" stroke="#1b2440" stroke-width="1.6"><circle cx="12" cy="6.4" r="4"/><circle cx="17.4" cy="10.3" r="4"/><circle cx="15.3" cy="16.6" r="4"/><circle cx="8.7" cy="16.6" r="4"/><circle cx="6.6" cy="10.3" r="4"/></g><circle cx="12" cy="12" r="3.4" fill="#ffd95e" stroke="#1b2440" stroke-width="1.6"/></svg>',
    bond: '<svg viewBox="0 0 24 24" fill="none"><g stroke="#1b2440" stroke-width="6"><circle cx="8.6" cy="12" r="4.8"/><circle cx="15.4" cy="12" r="4.8"/></g><circle cx="8.6" cy="12" r="4.8" stroke="#ffb13d" stroke-width="3"/><circle cx="15.4" cy="12" r="4.8" stroke="#7fd0f0" stroke-width="3"/></svg>'
  };
  const perkMark = id => h('span', { class: 'adv-play-perk', role: 'img', 'aria-label': perkName(id) }, art(PERK_MARK[id]));

  /* ---------- ハード・鬼ハード ---------- */
  const skyOf = mode => (isTier(mode) && A.tierOf(mode).sky) || sky();
  // 鬼ハードの いのち。われた物は、まん中から2つに割れて色がぬける
  const HEART = '<svg viewBox="0 0 24 22" aria-hidden="true" focusable="false"><path class="adv-life-l" d="M12 20C2 13 1 8 2 5.4C4 1 9.6 1 12 5.4L10 9.4L13.4 12.4L10.6 15.4Z"/><path class="adv-life-r" d="M12 20L10.6 15.4L13.4 12.4L10 9.4L12 5.4C14.4 1 20 1 22 5.4C23 8 22 13 12 20Z"/></svg>';
  const WHOLE = '<svg viewBox="0 0 24 22" aria-hidden="true" focusable="false"><path d="M12 20C2 13 1 8 2 5.4C4 1 9.6 1 12 5.4C14.4 1 20 1 22 5.4C23 8 22 13 12 20Z"/></svg>';
  const lifeRow = ({ lives, livesLeft: left }) => h('span', { class: 'adv-play-lives', role: 'img', 'aria-label': `いのち のこり ${left}こ` },
    Array.from({ length: lives }, (_, i) => h('i', { 'data-broken': i >= left ? '1' : null }, art(i >= left ? HEART : WHOLE))));

  /* ---------- 塔 ---------- */
  // 番人でない階でも全問いっぱつが要る高さは「さいごの うでだめし」
  const isLastTower = floor => C.towerPass(C.isGuardFloor(floor) ? floor + 1 : floor) === C.RULES.TOWER_QUESTIONS;
  const formula = q => `${q.n}＝${q.factors.join('×')}`;
  // built は、神ハードで置いた札（答えが1つでない問題は、その子の答えを出す）
  const ANSWER = { pf: q => (q.isPrimeCreature ? `${q.n} は 素数` : formula(q)), kj: q => q.explain.t, mul: q => filled(q, q.answer), dl: q => filled(q, q.answer), kami: (q, built) => K.kamiAnswer(q, built) };
  const answerLine = (q, built) => ANSWER[kindOf(q)](q, built);
  // 式は ＝・＋・− の前でだけ折り返す（かっこの中では折らない）。素数がたくさん並ぶ時だけ × の前でも折る
  // （古い iPad は正規表現の後読みを読めないので、折る所に印を入れてから分ける）
  function formulaParts(text) {
    const marked = text.split('×').length > 6 ? text.replace(/[＝×]/g, '\n$&') : text.replace(/([)\d])(?=[＋−](?![^(]*\)))/g, '$1\n').replace(/＝/g, '\n＝');
    return marked.split('\n').filter(Boolean).map(t => h('span', {}, t));
  }
  // 神ハードの式は、× と ＋ と ＝ の前で折る
  const answerParts = (q, built) => (kindOf(q) === 'kami' ? answerLine(q, built).replace(/ (?=[×＋＝])/g, '\n').split('\n').map(t => h('span', { class: 'adv-kami-part' }, t)) : formulaParts(answerLine(q)));
  const formulaSize = text => (text.length > 15 ? 'long' : text.length > 9 ? 'mid' : 'short');

  /* ---------- ことわざの読みと、折る所 ---------- */
  let yomiOf = null;   // ことわざ → 読み
  // 読みは殻の rt と同じに CSS が描く（文字の比べ・読み上げの名前には入らない）
  function yomiLine(text) {
    if (A.state().settings.furigana === false || !hasKotowaza()) return null;
    yomiOf = yomiOf || new Map(KOTOWAZA.map(k => [k.t, k.y]));
    const y = yomiOf.get(text);
    return y ? h('span', { class: 'adv-play-yomi', 'aria-hidden': 'true', 'data-yomi': y }) : null;
  }
  // 日本語の文を、折ってよい所で分ける: ひらがなから漢字・カタカナ・かっこへ移る所と、「、」「。」の後。
  // それでも長い所は、語の切れ目で 長さがそろうように分ける（前の語に付く字は離さない）
  const PIECE_MAX = 8;   // 文字200%・幅320 の答えの1行に入る字数
  const splitWords = typeof Intl !== 'undefined' && Intl.Segmenter ? (seg => text => Array.from(seg.segment(text), x => x.segment))(new Intl.Segmenter('ja', { granularity: 'word' })) : text => [text];
  const CLINGS = /^[をはがにでとものへやかばてただれずるなえ]$|^[、。」〕っゃゅょーん]|^(?:ない|なく|なけ|なか|にし|にす|にな|られ|れる|れて|せる|せて|たら|まし|ます|です|でし)/;
  const clings = (before, w) => before.length === 1 || (CLINGS.test(w) && !(/[をに]$/.test(before) && /^[のへやかたな]$/.test(w)));
  const GOOD_END = /[をにはがへとでもて、。]$/;   // ここで終わる切れ目を先に選ぶ（助詞の後）
  function phrases(text) {
    const out = [];
    for (const rough of text.replace(/[ぁ-ん」〕](?=[一-龠々ァ-ヶ「〔])|[、。](?![、。」])/g, '$&\n').split('\n').filter(Boolean)) {
      if (rough.length <= PIECE_MAX) { out.push(rough); continue; }
      const words = [];
      for (const w of splitWords(rough)) if (words.length && clings(last(words), w)) words[words.length - 1] += w; else words.push(w);
      const best = Array(words.length + 1).fill(Infinity), cut = [];   // best[i]: i 番目の語から後ろの、余りの2乗の和がいちばん小さい分け方
      best[words.length] = 0;
      for (let i = words.length - 1; i >= 0; i--) for (let j = i, len = 0; j < words.length; j++) {
        len += words[j].length;
        const cost = (len > PIECE_MAX ? 100 * (len - PIECE_MAX) : (PIECE_MAX - len) ** 2) + (j + 1 < words.length && !GOOD_END.test(words[j]) ? 12 : 0) + best[j + 1];
        if (cost < best[i]) { best[i] = cost; cut[i] = j + 1; }
      }
      for (let i = 0; i < words.length; i = cut[i]) out.push(words.slice(i, cut[i]).join(''));
    }
    // 1字だけの切れはし（「お」「影」）は、隣につなぐ
    return out.reduce((list, t) => {
      if (list.length && (last(list).length === 1 || (t.length === 1 && last(list).length < PIECE_MAX))) list[list.length - 1] += t; else list.push(t);
      return list;
    }, []);
  }
  const breakable = text => phrases(text).flatMap((t, i) => (i ? [h('wbr'), t] : [t]));

  function praise(q, solvedBy) {
    if (solvedBy === 'shown') return ['いっしょに 見てみよう', 'とき方が わかれば、つぎは きっと できるよ'];
    const what = {
      pf: () => (q.isPrimeCreature ? `${q.n} が 素数だと 見ぬけたね` : last(q.factors) >= 7 ? `${last(q.factors)}で われることに 気づけたね` : `${q.factors.length}つの 素数に わけられたね`),
      mul: () => '大きな かけ算を 自分の 力で けいさん できたね',
      dl: () => 'まとめて かける わざが つかえたね',
      kj: () => 'ことばと いみが つながったね',
      kami: () => 'ぴったりの 数を つくれたね'
    }[kindOf(q)]();
    return [solvedBy === 'first' ? 'いっぱつ せいかい！' : 'せいかい！ よく 考えたね', what];
  }

  function kotowazaCard(e) {
    return h('article', { class: 'adv-play-card' },
      h('h2', {}, e.t), h('p', { class: 'adv-play-card-y' }, e.y), h('p', {}, e.m), h('p', { class: 'adv-play-card-e' }, `れい  ${e.e}`));
  }
  // 神ハードの問い。数は大きく（「2回」「2つ」は決まり文句なので、そのまま）。いのち切れの後の解き方の上にも、同じ物を出す
  function kamiAsk(q) {
    const big = text => text.split(/(\d+)(?![\d回つ])/).map((t, i) => (i % 2 ? h('b', {}, t) : t ? rt(t) : null));
    return h('div', { class: 'adv-kami-ask' }, q.prompt.map((line, i) => h('p', { 'data-sub': i && q.kind === 'pair' ? '1' : null }, big(line))), q.help ? h('p', { class: 'adv-kami-help' }, h('span', {}, 'ヒント'), q.help) : null);
  }
  function solutionRows(q) {
    if (kindOf(q) === 'kami') return K.kamiSolution(q).map(line => h('li', {}, A.sumLine(line)));
    if (q.land !== 'pf') return q.explain.map(line => h('li', {}, line));
    return C.pfSolution(q).rows.map(r => h('li', { class: 'adv-play-rung' },
      r.p ? art(ART.shard(r.p), 'adv-play-rung-p') : h('span', { class: 'adv-play-rung-p' }),
      h('b', { class: 'adv-play-rung-n', 'data-last': r.p ? null : '1' }, String(r.n)),
      h('span', {}, r.text)));
  }

  function lightReward(r, q) {
    return {
      zukan: () => (r.kind === 'prime' ? { picture: ART.shard(Number(r.key)), text: `ずかんに 素数 ${r.key}`, tone: 'star' } : { picture: ART.medal('bronze'), text: `「${r.key}」が ずかんに 入ったよ`, tone: 'star' }),
      kira: () => ({ picture: ART.creature({ n: r.p, land: 'pf', kira: true }), text: `キラの ${r.p} を 見つけた！`, tone: 'kira' }),
      secret: () => ({ picture: ART.creature({ n: MARKS[r.mark], land: 'pf', mood: 'happy' }), text: `ひみつを 見つけた！ ${A.secrets.find(s => s.mark === r.mark).line}`, tone: 'kira' }),
      graduate: () => ({ picture: ART.medal('gold'), text: `「${answerLine(q)}」は リベンジ そつぎょう！`, tone: 'win' })
    }[r.type]();
  }

  // クリアに要る いっぱつの数だけ丸を並べ、できた分をぬる
  function needPips({ firstCount, needFirst }, label) {
    return h('span', { class: 'adv-play-need', role: 'img', 'aria-label': label || `いっぱつ ${firstCount}問。${needFirst}問 いる` },
      Array.from({ length: needFirst }, (_, i) => h('i', { 'data-is': i < firstCount ? 'on' : i === firstCount ? 'next' : null })));
  }

  const FOE_MIN = 50;   // 答えを画面に入れるために絵を小さくする時、これより低くなるなら出さない（px）
  const BIG_TEXT = 22;   // 端末の文字の大きさがこれ以上（px）の時は、たたんでも文節の所でだけ折る
  const PAD_END = { pf: '.adv-play-declare', mul: '.adv-play-numbers', dl: '.adv-play-numbers', kj: '.adv-play-choices', kami: '.adv-kami-acts' };   // いちばん下の、答える物
  const TIGHT = [null, 'small', 'fold', 'fold-bare', 'fold-none'];   // 絵のたたみ方。後ろほど小さい（形は CSS の data-tight）

  /* ---------- あそびかた ---------- */
  const HOW_KEY = 'advcfg_howto';
  let howNow = [];   // 端末に書けなかった分。開いている間は2度出さない
  // 裏の説明は ふつうと違うので、見た印を、裏の遊び方ごとに分ける（裏（ハード）は lap2:pf）
  const LAPS = Object.keys(C.MODE_TABLE).filter(mode => C.MODE_TABLE[mode].lap), howMark = (mode, land) => (LAPS.includes(mode) ? `${mode}:${land}` : land);
  const HOW_MARKS = C.LANDS.flatMap(land => [land, ...LAPS.map(mode => howMark(mode, land))]);
  function seenHow() {
    let kept = [];
    try {
      kept = JSON.parse(localStorage.getItem(HOW_KEY));
    } catch (e) {
      kept = [];   // 読めない時は「まだ見ていない」と同じ。もういちど出るだけ
    }
    return (Array.isArray(kept) ? kept : []).filter(mark => HOW_MARKS.includes(mark)).concat(howNow);
  }
  function markHow(mark) {
    const list = [...new Set(seenHow().concat(mark))];
    try {
      localStorage.setItem(HOW_KEY, JSON.stringify(list));
      howNow = [];   // 書けたら端末の物だけを見る（ほかのまどが最初からにした後に、前の印を書きもどさない）
    } catch (e) {
      howNow = list;   // 書けない端末では、次に開いた時にもういちど出る
    }
  }
  // 次の子にも、はじめての国でもういちど見せる
  A.onStartOver(() => {
    howNow = [];
    localStorage.removeItem(HOW_KEY);
  });
  // 1つの長方形を2つに分けた絵（かけ算を分ける・まとめて かける わざ）
  const splitBox = (a, b, c, right) => h('div', { class: 'adv-play-how-box' },
    h('div', { class: 'adv-play-how-area', 'aria-hidden': 'true' }, h('b', {}, String(a)), h('span', {}, String(b)), h('span', {}, String(c)), h('i', {}, `${a}×${b}`), h('i', {}, `${a}×${c}`)),
    h('p', { class: 'adv-play-how-line' }, right));
  // 12 ÷2 → 6 ÷2 → 3。数は体の絵の中だと小さいので、下に字で書く
  function pfPicture() {
    const steps = [], foe = (n, mood) => h('span', { class: 'adv-play-how-foe' }, art(ART.creature({ n, seed: 12, land: 'pf', mood })), h('b', {}, String(n)));
    let n = 12;
    for (; !C.isPrime(n); n /= C.smallestFactor(n)) steps.push(foe(n, 'idle'), h('span', { class: 'adv-play-how-cut' }, h('b', {}, '÷', art(ART.shard(C.smallestFactor(n)))), h('i')));
    steps.push(foe(n, 'happy'));
    steps.forEach((x, i) => x.style.setProperty('--adv-i', i));
    return [
      h('div', { class: 'adv-play-how-what' },
        h('p', {}, [['素数＝', '2いじょうで、', '1と', ' ', 'じぶんでしか', ' ', 'われない数。'], ['1は', ' ', '素数じゃないよ']].map(line => h('span', { class: 'adv-play-how-say' }, line.map(t => (t === ' ' ? t : h('span', {}, rt(t))))))),
        h('div', { class: 'adv-play-how-primes', 'aria-hidden': 'true' }, C.PRIMES.slice(0, 5).map(p => art(ART.shard(p))), '…')),
      h('div', { class: 'adv-play-how-row', 'aria-hidden': 'true' }, steps, h('span', { class: 'adv-play-how-done', vars: { '--adv-i': steps.length } }, rt('素数だ！')))
    ];
  }
  function kjPicture() {
    const card = KOTOWAZA.find(x => x.t.length <= 7 && x.m.length <= 20) || KOTOWAZA[0];
    return h('div', { class: 'adv-play-how-pair' }, h('b', {}, card.t), h('span', { 'aria-hidden': 'true' }, '↕'), h('p', {}, card.m));
  }
  const HOW = {
    pf: { picture: pfPicture, lines: ['われる 素数を おして、数を 小さくしよう', 'もう われなければ「素数だ！」'] },
    mul: { picture: () => splitBox(13, 10, 2, '13×12＝130＋26＝156'), lines: ['□に 入る 数を けいさんして「こたえる」', '大きい 数は、10と のこりに わけると かんたん'] },
    dl: { picture: () => splitBox(3, 10, 2, '3×(10＋2)＝3×10＋3×2'), lines: ['□に 入る 数を けいさんして「こたえる」', 'かっこの 外の 数は、中の 両方に かかるよ'] },
    kj: { picture: kjPicture, lines: ['ことばと いみを つなげよう', '中から 1つ えらんでね'] }
  };
  // 割った後の数を見せない問題では、「数を 小さくしよう」と言わない
  const howLines = q => (q.blind ? ['われる 素数を おそう', ...A.bindLines({ blind: q.blind, nolist: q.nolist }), A.paceLine, A.endLine] : HOW[q.land].lines);
  const howBody = (q, chance, goal) => h('div', { class: 'adv-play-how', 'data-land': q.land },
    HOW[q.land].picture(),
    h('ul', {}, howLines(q).concat(chance, goal || []).map(t => h('li', {}, rt(t)))));

  // 神ハードの「？」は、その問題の ひでんの書と、手の説明
  function kamiHow(q, chance, goal, name, stage, mode) {
    const near = K.kamiNear(q.kind, stage, C.makeName(mode), q.land), page = K.kamiBook(q.kind, q.form === 'cube', near, q.land);
    return { title: rt(page.title), body: A.bookPage(page, [K.KAMI_HOW, chance, goal]) };
  }
  // 解いている間は書を読めない段（絶対神ハード）では、書の行だけを抜いた窓
  const makeHow = (q, chance, goal, name) => ({ title: rt(`${name}の あそびかた`), body: h('div', { class: 'adv-book' }, h('ul', { class: 'adv-book-lines' }, [K.KAMI_HOW, A.makeBlind, chance, goal].map(t => h('li', {}, rt(t))))) });
  const landHow = (q, chance, goal) => ({ title: rt(`${landName(q.land)}の あそびかた`), body: howBody(q, chance, goal) });

  /* ---------- 戦い ---------- */
  const HOLD_MS = 400, HOLD_MS_ONI = 600;   // 問題が出てから（その間に押されたら、最後の手から）この長さ 静かになるまで、答えの手を受け取らない。鬼ハードと、チャンスが1回の問題は、1手で終わるので長め
  const FADE_MS = 300;   // 捨てた手のキーを薄く見せる長さ
  function battle(root, box, fresh) {
    const { runId, mode, params } = box, tally = box.tally = { ...newTally(), ...box.tally };   // 前の版のやりかけには、足した項目が無い
    let { run } = box;
    if (run.q && run.q.blind && run.play.last) run = { ...run, play: { ...run.play, last: undefined } };   // 押した時刻は、続きから開いた後の時計とは比べられない
    let phase = 'ask';           // 'intro' ボスの登場中 ／ 'ask' 考え中 ／ 'after' 答えが決まった後
    let tick = performance.now(), readyAt = 0, offKeys = () => {};
    let ui = {};                 // 今の問題の部品
    const buddyForm = A.summary().form;
    const guard = mode === 'tower' && C.isGuardFloor(params.floor), power = run.perks || C.perks(1), drill = isDrill(run, tally);
    const { lives: withLives, beast } = (isTier(mode) && A.tierOf(mode)) || {};   // いのちで戦うか・その遊び方だけの相手
    // 道をふさぐ相手（ボス・塔の番人）。番人は、どの国の物でもない専用の絵と色
    const stands = () => isBoss(run) || guard;
    const chiefName = () => (guard ? '番人' : LANDS[run.land].boss);
    const chiefArt = (mood, label) => art(guard ? ART.guard({ size: A.guardSize(params.floor), mood, label }) : ART.boss(run.land, mood, label));
    // 今の問題が同じ段のまま続いている時だけ動く。早く「つぎへ」を押しても、前の問題の札が次の問題に出ない
    function later(ms, fn) {
      const mine = ui, was = phase;
      A.after(ms, () => { if (ui === mine && phase === was) fn(); });
    }

    const lastTower = mode === 'tower' && isLastTower(params.floor);
    const title = isTier(mode) ? [A.tiers[mode], stageName(params.stage)] : { stage: () => [landName(params.land), stageName(params.stage)], trial: () => ['ちからだめし', stageName(params.stage)], tower: () => [...(lastTower ? ['さいごの', 'うでだめし'] : ['むげんの塔']), `${params.floor}階`], review: () => ['リベンジ', ...(drill ? ['れんしゅう'] : [])], chest: () => ['たからばこ'] }[mode]();
    const h1 = h('h1', { 'data-long': lastTower }, title.flatMap((t, i) => [i ? ' ' : null, h('span', {}, rt(t))]));
    const steps = h('p', { class: 'adv-play-steps' });
    const scene = h('div', { class: 'adv-play-scene', 'data-sky': skyOf(mode) });
    if (isTier(mode)) root.dataset.tier = mode; else delete root.dataset.tier;
    const panel = h('div', { class: 'adv-play-panel' });
    root.append(
      h('header', { class: 'adv-play-head' }, h('button', { class: 'adv-btn adv-btn--back', onclick: quit }, 'やめる'), h1,
        h('button', { class: 'adv-btn adv-play-help', 'aria-label': 'あそびかた', onclick: () => { A.sfx('tap'); howTo(); } }, h('b', {}, '？'), h('span', {}, 'あそびかた')), steps),
      h('div', { class: 'adv-play-body' }, scene, panel));
    root.toggleAttribute('data-assist', Boolean(run.assist));
    A.keys({ Escape: quit });

    /* ---- やりかけ ---- */
    function countTime() {
      const now = performance.now();
      tally.ms += Math.min(now - tick, STEP_MS_MAX);
      tick = now;
    }
    let wrote = false;   // やりかけを書ける端末か（1度でも書けたか・ほかのまどが先へ進めた物があったか）
    // 書けない時の知らせは commit が出す。やりかけだけが残らなくても、答えた分の記録は残る
    function save() {
      countTime();
      const kept = A.session.get();
      if (kept && kept.runId === runId && kept.seq > run.results.length) { wrote = true; return; }   // ほかのまどが先へ進めた物を、前の番号へもどさない
      if (A.session.set({ runId, mode, params, run, seq: run.results.length, tally }).ok) wrote = true;
    }
    // 「やめる」とブラウザの戻るの前に聞く。もう終わっている回（最後の答えの後）は、やめる前に結果を見せる
    A.guardLeave(() => {
      if (phase === 'done') return true;
      if (tally.ended) {
        A.after(0, () => { if (phase !== 'done') finishUp(); });   // 殻が「戻る」を取り消し終えてから
        return false;
      }
      if (wrote && !A.session.get()) return true;   // ほかのまどが終わらせた回。書けない端末では、やりかけが無くても遊んでいる途中
      return A.ask(A.quitFor(mode))
        .then(yes => { if (yes) A.session.clear(); else holdAgain(); return yes; });
    });
    function quit() {
      if (tally.ended) { finishUp(); return; }
      if (params.land) A.leave('map', { land: params.land }); else A.leave('home');
    }
    function finishUp() {
      phase = 'done';
      unwatch();
      if (tally.late) tooLate(); else showResult(root, box, run);
    }
    function tooLate() {
      A.session.clear();
      delete root.dataset.phase;
      release();
      root.replaceChildren();
      notice(root, CHEST_OPENED.closed);
      const h1 = root.querySelector('h1');
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      A.say(h1.textContent);
    }

    /* ---- あそびかた ---- */
    const goal = () => {
      const { total, needFirst, shields } = C.runSummary(run);
      if (withLives) return `${total}問 ぜんぶ ときぬくと クリア`;
      if (isBoss(run)) return `まもり ${shields}まいを のこして、${total}問中 ${needFirst}問 いっぱつで かてる`;
      if (mode === 'chest' || drill) return '';
      if (mode === 'review') return `${total}問とも いっぱつで リベンジ せいこう`;
      return mode === 'trial' ? `${total}問とも いっぱつで ごうかく` : `${total}問中 ${needFirst}問 いっぱつで ${mode === 'tower' ? 'とおれる' : 'クリア'}`;
    };
    const chance = () => {
      const { lives, livesLeft, maxShown } = C.runSummary(run);
      if (withLives) return `いのちは あと ${livesLeft}こ（はじめは ${lives}こ）。おてつき 1回で 1こ われて、なくなると おしまい`;
      if (ui.q.once) return A.bindLines({ once: true }, maxShown === 0)[0];
      return `チャンスは ${C.MISS_LIMIT[ui.q.land]}回。 ${ui.q.nohint || ui.q.blind ? 'まちがえても ヒントは 出ないよ' : 'まちがえると ヒントが 出るよ'}`;
    };
    const howTo = () => A.ask({ ...(ui.q.nobook ? makeHow : kindOf(ui.q) === 'kami' ? kamiHow : landHow)(ui.q, chance(), goal(), A.tiers[mode], params.stage, mode), ok: 'わかった', cancel: null }).then(holdAgain);
    // 「つぎへ」「はじめる」や登場の絵の二度押しが、次に出た問題の1手目に入らないよう、少しの間 答えの手を捨てる（いのち1つの鬼ハードでは、その1手で終わってしまう）
    // data-hold は受け取らない物: 'all' 答えのボタンの全部 ／ 'send' 数を打つ国の「こたえる」・神ハードの「できた！」だけ。data-dropped は、手を捨てた後（CSS が薄く見せる）
    let holdNo = 0;
    function hold(what) {
      root.dataset.hold = what;
      delete root.dataset.dropped;
      waitQuiet();
    }
    function waitQuiet() {
      const mine = ++holdNo;
      A.after(withLives || run.q.once ? HOLD_MS_ONI : HOLD_MS, () => { if (mine === holdNo) release(); });
    }
    function release() {
      holdNo += 1;
      delete root.dataset.hold;
      delete root.dataset.dropped;
    }
    function drop() {
      root.dataset.dropped = '1';
      waitQuiet();
    }
    // 「あそびかた」「やめる」の窓を閉じた後。数を打つ国は、打ってあった数の続きをすぐ打てるように、「こたえる」だけをよける
    function holdAgain() {
      if (phase === 'ask') hold(['mul', 'dl', 'kami'].includes(kindOf(run.q)) ? 'send' : 'all');
    }
    // 問題が出た直後。神ハードは札を置くだけでは終わらないので、「できた！」だけをよける
    const holdFirst = () => hold(kindOf(run.q) === 'kami' ? 'send' : 'all');
    function canAnswer() {
      if (phase !== 'ask') return false;
      if (!root.dataset.hold) return true;
      drop();
      return false;
    }
    // よけの間のボタンは CSS で押せなくしてあるので、押した場所で見分ける
    panel.addEventListener('pointerdown', e => {
      if (phase !== 'ask' || !root.dataset.hold) return;
      const hit = [...panel.querySelectorAll(root.dataset.hold === 'send' ? '.adv-play-send' : 'button')].some(b => {
        const r = b.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      });
      if (hit) drop();
    });
    // はじめての国は、1問目の前に1回だけ出す
    function teachOnce() {
      const { land } = ui.q;
      if (kindOf(ui.q) === 'kami') {   // はじめての間では、1問目の前に「？」の窓を出す（神は ひでんの書、絶対神は 書の無い窓。遊んだ事があるかは記録で決まるので、端末には何も置かない）
        const { built, mistakes } = run.play;
        if (!A.demo && !run.results.length && !built.length && !mistakes && !S.tierStage(A.state(), mode, land, params.stage).plays) later(calm() ? 0 : 480, howTo);
        return;
      }
      const mark = howMark(mode, land);
      if (A.demo || seenHow().includes(mark)) return;
      later(calm() ? 0 : 480, () => howTo().then(() => markHow(mark)));
    }

    /* ---- 上の進み具合と、絵の中の札 ---- */
    function drawSteps() {
      const { total, answered } = C.runSummary(run), now = Math.min(answered + (run.q ? 1 : 0), total);
      steps.replaceChildren(h('span', {}, h('b', {}, String(now)), `/${total}問`),
        h('span', { class: 'adv-play-dots', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, i) => h('i', { 'data-is': run.results[i] ? run.results[i].solvedBy : i === answered && run.q ? 'now' : null }))),
        ...(run.assist ? [h('span', { class: 'adv-play-assist' }, 'ヒントつき')] : []));
    }
    function drawPips(broke) {
      if (withLives) {   // いのちは回ぜんぶの物なので、答えが決まった後も出しておく
        const sum = C.runSummary(run), row = lifeRow(sum), lost = row.children[sum.livesLeft];
        ui.pips.classList.add('adv-play-chip--lives');
        ui.pips.dataset.last = sum.livesLeft === 1 ? '1' : '0';
        ui.pips.replaceChildren(h('span', {}, 'いのち'), row);
        if (!broke || !lost) return;
        move(ui.pips, [{ transform: 'none' }, { transform: 'scale(1.3) rotate(-4deg)', offset: 0.2 }, { transform: 'scale(1.14) rotate(4deg)', offset: 0.5 }, { transform: 'none' }], { duration: 620 });
        [['.adv-life-l', -1], ['.adv-life-r', 1]].forEach(([css, side]) => move(lost.querySelector(css), [{ transform: 'none' }, { transform: `translate(${side * 5}px,-4px) rotate(${side * 16}deg)`, offset: 0.5 }, { transform: 'none' }], { duration: 700 }));
        burstAt(lost, 'shards', { count: 14, colors: LIFE_COLORS });
        return;
      }
      if (!run.q) { ui.pips.replaceChildren(); return; }
      const limit = C.missLimit(run), left = C.missesLeft(run);
      ui.pips.replaceChildren(h('span', {}, 'チャンス'), h('span', { class: 'adv-play-pips', role: 'img', 'aria-label': `あと ${left}回` }, Array.from({ length: limit }, (_, i) => h('i', { 'data-on': i < left ? '1' : null }))));
    }
    function drawCombo(born) {
      const { combo } = C.runSummary(run);
      ui.combo.hidden = combo < 2;
      if (combo < 2) return;
      ui.combo.dataset.hot = combo >= 3 ? '1' : '0';
      const strong = power.comboMul > 1;   // 相棒のちから「ほのおの コンボ」
      ui.combo.dataset.strong = strong ? '1' : '0';
      ui.combo.replaceChildren(h('i', { class: 'adv-play-flame', ...(strong && combo >= 3 ? { role: 'img', 'aria-label': perkName('combo') } : { 'aria-hidden': 'true' }) }), h('b', {}, String(combo)), 'コンボ');
      if (!born) return;
      move(ui.combo, POP);
      if (combo >= 3) later(0, () => {   // 絵の枠の下の両わきから上がる
        clipScene();
        const r = scene.getBoundingClientRect();
        for (const x of [0.16, 0.84]) A.fx.burst('flame', r.left + r.width * x, r.bottom - 14, { count: (8 + combo) * (strong ? 2 : 1), power: strong ? 2 : 1.3 });
      });
      if (combo % 5 !== 0) return;
      const pop = h('b', { class: 'adv-play-times', 'aria-hidden': 'true' }, `×${combo}`);
      const flight = move(pop, [{ transform: 'scale(.2) rotate(-24deg)', opacity: 0 }, { transform: 'scale(1.25) rotate(6deg)', opacity: 1, offset: 0.3 }, { transform: 'scale(1) rotate(-4deg)', opacity: 1, offset: 0.75 }, { transform: 'scale(1.5) translateY(-50px)', opacity: 0 }], { duration: 1300 });
      if (!flight) return;   // 動きを控える時は、上のコンボの札だけで伝わる
      scene.append(pop);
      flight.onfinish = () => pop.remove();
      burstIn(scene, 'star', { count: 26, power: 1.6 });
    }
    // 丸の説明。せまい画面では「いっぱつ」だけ残す（CSS）
    const goalWords = more => h('span', {}, 'いっぱつ', h('span', { class: 'adv-play-more' }, more));
    function drawBossBar(hurt) {
      const sum = C.runSummary(run), left = sum.total - sum.answered, { shieldsLeft } = sum;
      const popPip = () => { if (hurt === 'first' && sum.firstCount <= sum.needFirst) move(ui.boss.querySelectorAll('.adv-play-need i')[sum.firstCount - 1], POP, { duration: 520 }); };
      const name = h('span', { class: 'adv-play-boss-name' }, rt(chiefName()));
      if (guard) {
        ui.boss.replaceChildren(name, h('span', { class: 'adv-play-boss-line' }, needPips(sum), goalWords('で とおれる')));
        popPip();
        return;
      }
      const fill = h('span', { vars: { '--adv-v': left / sum.total } });
      ui.boss.replaceChildren(name, h('span', { class: 'adv-play-boss-line' },
        h('span', { class: 'adv-play-hp', role: 'img', 'aria-label': `ボスの たいりょく のこり ${left}` }, fill),
        shieldRow(sum)),
      h('span', { class: 'adv-play-boss-goal' }, needPips(sum), goalWords('で かてる')));
      popPip();
      if (hurt) move(fill, [{ transform: `scaleX(${(left + 1) / sum.total})` }, { transform: `scaleX(${left / sum.total})` }], { duration: 700, delay: 200 });
      if (hurt === 'shown') move(ui.boss.querySelectorAll('.adv-play-shields i')[shieldsLeft], [{ transform: 'scale(1.7) rotate(-14deg)' }, { transform: 'scale(1.2) rotate(12deg)', offset: 0.4 }, { transform: 'none' }], { duration: 700 });
    }

    /* ---- 相手の絵 ---- */
    const bossIsFoe = q => stands() && !['pf', 'kami'].includes(kindOf(q));
    const seedOf = q => run.results.length + Array.from(C.questionKey(q)).reduce((n, c) => (n * 31 + c.codePointAt(0)) % 99991, 7);
    function foeArt(q, play, mood) {
      if (bossIsFoe(q)) return chiefArt(mood, chiefName());
      if (kindOf(q) === 'kami') return art(ART.kami({ mood, label: A.tierOf(mode).who }));
      if (kindOf(q) !== 'pf') return art(ART.creature({ land: q.land, n: 1, seed: ui.seed, mood, label: `${landName(q.land)}の 生き物` }));
      const n = q.blind ? q.n : play.rem;
      return art(ART.creature({ n, seed: q.n, land: 'pf', hints: q.hints, flat: q.hints === false, shadow: q.shadow, kira: run.kira, showNumber: true, mood, label: `${n} の 生き物` }));
    }
    function setMood(mood, ms) {
      const { q, foe } = ui;
      foe.firstChild.replaceChildren(foeArt(q, ui.play, mood));
      if (ms) later(ms, () => foe.firstChild.replaceChildren(foeArt(q, ui.play, 'idle')));
    }
    // 鬼ハードで、横に立って見ている鬼の気持ち
    function setBeast(mood, ms) {
      if (!ui.beast) return;
      ui.beast.replaceChildren(...art(beast(mood)).childNodes);
      if (mood === 'happy') move(ui.beast, CHEER, { duration: 620 });
      if (ms) later(ms, () => ui.beast.replaceChildren(...art(beast('idle')).childNodes));
    }
    // 割るほど小さくなる（いちばん小さくても、体の数が読める大きさまで）。残りを見せない問題では変えない（大きさで分かってしまう）
    const bodySize = (q, rem) => (kindOf(q) === 'pf' && !q.blind ? 0.66 + 0.34 * Math.log(Math.max(2, rem)) / Math.log(q.n) : 1);
    function dropMarks(before) {
      const now = ui.foe.querySelector('svg');
      for (const mark of Object.keys(MARKS)) {
        const cls = `adv-${mark}`;
        if (!before.querySelector(`.${cls}`) || now.querySelector(`.${cls}`)) continue;
        const ghost = before.cloneNode(true);
        for (const part of [...ghost.children]) if (!part.classList.contains(cls)) part.remove();
        const box2 = h('span', { class: 'adv-play-part', 'aria-hidden': 'true' }, ghost), side = mark === 'tail' ? 1 : -1;
        const fall = move(box2, [{ transform: 'none', opacity: 1 }, { transform: `translate(${side * 26}px,-46px) rotate(${side * 24}deg)`, opacity: 1, offset: 0.3 }, { transform: `translate(${side * 84}px,120px) rotate(${side * 130}deg)`, opacity: 0 }], { duration: 950, easing: 'ease-in' });
        if (!fall) continue;
        ui.foe.append(box2);
        fall.onfinish = () => box2.remove();
      }
    }
    // 袋の かけら。選んだ素数を見せない問題では、どれも同じ丸
    const pieceArt = p => (ui.q.nolist ? ART.bead() : ART.shard(p));
    function flyShard(p, slot) {
      if (calm()) return;
      const from = center(ui.foe), to = center(slot), dx = to.x - from.x, dy = to.y - from.y;
      const node = h('span', { class: 'adv-play-fly', 'aria-hidden': 'true', vars: { '--adv-x': `${from.x}px`, '--adv-y': `${from.y}px` } }, art(pieceArt(p)));
      root.append(node);
      move(node, [{ transform: 'scale(.4)' }, { transform: `translate(${dx * 0.2 - 40}px,-70px) scale(1.5) rotate(-120deg)`, offset: 0.4 }, { transform: `translate(${dx}px,${dy}px) scale(1) rotate(0deg)` }], { duration: 560, easing: 'cubic-bezier(.4,0,.6,1)' }).onfinish = () => node.remove();
      move(slot, [{ transform: 'scale(0)' }, { transform: 'scale(0)', offset: 0.7 }, { transform: 'scale(1.3)', offset: 0.85 }, { transform: 'none' }], { duration: 760 });
    }

    /* ---- 相棒のふきだし（問いかけ・ヒント・ほめ言葉） ---- */
    // 里のヒントは ことばの一部（「千里」など）に ちがう読みが付くので、ふりがなを付けない
    // mood の 'cheer' は「がんばれ」。はげます表情の絵がまだ無いので、うでを上げる絵で はねる
    function speak(title, text, mood) {
      const buddy = art(ART.companion(buddyForm, mood === 'cheer' ? 'trick' : mood || 'idle'), 'adv-play-buddy');
      if (mood === 'cheer') move(buddy, CHEER, { duration: 700 });
      ui.talk.replaceChildren(buddy,
        h('div', { class: 'adv-play-words', 'data-tone': mood === 'happy' || mood === 'trick' ? 'good' : null }, title ? h('b', {}, rt(title)) : null, text ? h('p', {}, kindOf(ui.q) === 'kj' ? breakable(text) : rt(text)) : null));
      move(ui.talk.lastChild, [{ transform: 'translateY(10px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260 });
    }

    /* ---- 問題を出す ---- */
    // 飛んでいる とちゅうの かけら・玉を片づける（次の画面の上に残さない）
    const dropFlying = () => root.querySelectorAll('.adv-play-fly').forEach(x => x.remove());
    function ask(entering) {
      dropFlying();
      run = C.runNextQuestion(run, Math.random, questionCtx());
      const q = run.q;
      phase = 'ask';
      root.dataset.land = guard ? 'guard' : q.land;
      root.dataset.kind = kindOf(q);
      root.dataset.phase = 'ask';
      holdFirst();
      ui = { q, play: run.play, seed: seedOf(q), foe: h('div', { class: 'adv-play-foe' }, h('span', { class: 'adv-play-size' })), combo: h('p', { class: 'adv-play-chip adv-play-combo' }), pips: h('p', { class: 'adv-play-chip' }), boss: h('div', { class: 'adv-play-boss' }), talk: h('div', { class: 'adv-play-talk' }) };
      ui.foe.firstChild.append(foeArt(q, run.play, 'idle'));
      ui.foe.style.setProperty('--adv-size', bodySize(q, run.play.rem));
      const behind = stands() && !bossIsFoe(q) ? chiefArt('idle') : mode === 'chest' ? art(ART.chest(false), 'adv-play-behind adv-play-behind--chest')
        : beast && kindOf(q) !== 'kami' ? art(beast('idle'), 'adv-play-behind adv-play-behind--oni') : null;   // 神は、横でなく まん中に立つ
      ui.beast = beast && kindOf(q) !== 'kami' ? behind : null;
      if (behind && stands()) behind.classList.add('adv-play-behind');
      scene.replaceChildren(...[backdrop(), behind,
        h('div', { class: 'adv-play-chips' }, ui.combo, run.kira ? h('p', { class: 'adv-play-chip' }, 'キラの 生き物！') : null, run.eased && !run.assist ? h('p', { class: 'adv-play-chip' }, 'ヒントつき') : null, ui.pips),
        stands() ? ui.boss : null, ui.foe].filter(Boolean));
      delete scene.dataset.foot;
      delete scene.dataset.whole;
      scene.dataset.behind = !behind ? '' : stands() ? 'boss' : beast ? mode : 'chest';
      barSize.disconnect();
      if (stands()) { scene.dataset.bar = guard ? 'guard' : 'boss'; barSize.observe(ui.boss); }
      if (bossIsFoe(q)) ui.foe.dataset.size = 'big'; else if (behind && !beast) ui.foe.dataset.size = 'small';
      drawSteps();
      drawPips();
      drawCombo(false);
      if (stands()) drawBossBar();

      const pad = { pf: padPf, mul: padNumber, dl: padNumber, kj: padChoice, kami: padKami }[kindOf(q)](q);
      panel.replaceChildren(...(pad.top || []), ui.talk, ...pad.nodes);
      const known = !['pf', 'kami'].includes(kindOf(q)) && !q.nohint && run.play.mistakes > 0;   // 再読み込みの前に出ていたヒントを、もういちど出す
      if (run.eased || known) speak('ヒント', q.hint); else speak(null, kindOf(q) === 'kj' ? KJ_ASK[q.form] : kindOf(q) === 'kami' ? K.KAMI_HOW : LANDS[q.land].ask);
      foldScene(true);
      clipScene();
      offKeys = A.keys(pad.keys);
      save();
      keepFocus(pad.head);
      A.say(`${steps.firstChild.textContent}。${pad.words}${run.eased ? `。ヒント。${q.hint}` : ''}`);
      if (!entering) return;
      window.scrollTo(0, 0);
      move(ui.foe, [{ transform: 'translateX(70vw) rotate(14deg)' }, { transform: 'translateX(-5%) scale(1.06,.94)', offset: 0.6 }, { transform: 'translateX(0) scale(.96,1.05)', offset: 0.8 }, { transform: 'none' }], { duration: 560 });
      if (run.kira) { A.sfx('kira'); A.after(420, () => burstIn(ui.foe, 'sparkle', { count: 30, power: 1.8 })); }
    }
    // 答える物が画面の下へ出る時だけ、絵を小さくし、足りなければ たたむ。1問の間は、たたんだ絵を戻さない（割るたびに大きさが変わると目が迷う）。
    // それでも入らない時（文字200%など）は、どのみち流して読むので元のまま
    function foldScene(fresh) {
      if (phase === 'after') return;
      foldTo(fresh);
      fitBehind();
    }
    function fitBehind() {
      // 後ろに立つ相手は、上の札の下に頭まで入る大きさにする（絵の縦と横は 262:300・足もとは枠の下から11%）
      if (scene.dataset.behind !== 'boss' || !ui.boss.offsetHeight) return;
      const over = ui.boss.offsetTop + ui.boss.offsetHeight + 1;
      scene.style.setProperty('--adv-over', `${over}px`);
      scene.style.setProperty('--adv-room', `${Math.round((scene.clientHeight * 0.89 - over) * 300 / 262)}px`);
    }
    function foldTo(fresh) {
      const big = parseFloat(getComputedStyle(document.documentElement).fontSize) >= BIG_TEXT;
      root.toggleAttribute('data-big', big);
      const pad = panel.querySelector(PAD_END[kindOf(run.q)]), foe = () => ui.foe.clientHeight * (kindOf(run.q) === 'pf' ? bodySize(run.q, run.play.rem) : 1);
      const from = fresh || !root.dataset.tight ? 0 : TIGHT.indexOf(root.dataset.tight);
      for (const way of TIGHT.slice(from, big ? -1 : undefined)) {   // 大きい字では、見出しの所にチャンスの丸が入らない
        if (way) root.dataset.tight = way; else delete root.dataset.tight;
        if (pad.getBoundingClientRect().bottom + window.scrollY > window.innerHeight) continue;
        if (!way && kindOf(run.q) === 'kami' && panel.getBoundingClientRect().bottom + window.scrollY > window.innerHeight + 1) continue;   // 神は札で段が増えるので、下の余白まで入らない時から絵を縮める（後から縮めると、キーが少し動く）
        if (way === 'fold' && foe() < FOE_MIN) continue;
        return;
      }
      delete root.dataset.tight;
    }
    /* ---- 粒の枠 ---- */
    function clipScene() {
      const r = scene.getBoundingClientRect(), bars = [...scene.querySelectorAll('.adv-play-chips, .adv-play-boss')].map(x => x.getBoundingClientRect().bottom);
      clipSparks({ top: Math.max(r.top, ...bars), right: r.right, bottom: Math.max(r.top, r.bottom), left: r.left });
    }
    function burstIn(node, kind, options) {
      clipScene();
      burstAt(node, kind, options);
    }
    const barSize = new ResizeObserver(fitBehind);   // 開いた後で文字の大きさを変えても、札の下に合わせ直す
    // 画面の高さは、Safari の帯が出たり消えたりするだけでも変わる
    function watch() {
      const onSize = () => { if (phase === 'done') return; foldScene(true); layFoot(); if (phase !== 'intro') clipScene(); }, onScroll = () => { if (phase === 'ask' || phase === 'after') clipScene(); };
      window.addEventListener('resize', onSize);
      window.addEventListener('scroll', onScroll, { passive: true });
      unwatch = () => { window.removeEventListener('resize', onSize); window.removeEventListener('scroll', onScroll); barSize.disconnect(); clipSparks(null); unwatch = () => {}; };
    }
    // 押していたボタンが消えた時だけ、新しい中身の頭へ移す（h1 にいる時は動かさない）
    function keepFocus(head) {
      const now = document.activeElement;
      if (now && now !== document.body && now.isConnected) return;
      head.tabIndex = -1;
      head.focus({ preventScroll: true });
    }

    /* ---- 素因数の森 ---- */
    function padPf(q) {
      const bag = h('div', { class: 'adv-play-bag' });
      const drawBag = () => {
        const { rem, taken } = run.play;
        if (q.blind) bag.setAttribute('aria-label', `かけらの ふくろ。${q.n}＝${q.nolist ? (taken.length ? `かけら ${taken.length}こ×` : '') : taken.map(p => `${p}×`).join('')}？`);
        else bag.setAttribute('aria-label', `かけらの ふくろ。${q.n}＝${taken.concat(rem > 1 ? rem : []).join('×')}`);
        bag.replaceChildren(h('b', {}, String(q.n)), h('span', {}, '＝'),
          ...taken.flatMap((p, i) => [i ? h('span', {}, '×') : null, art(pieceArt(p), 'adv-play-shard')]),
          ...(rem > 1 ? [taken.length ? h('span', {}, '×') : null, h('span', { class: 'adv-play-rem' }, q.blind ? '？' : String(rem))] : []).filter(Boolean));
        for (const x of [...bag.childNodes]) if (x.nodeType === Node.TEXT_NODE) x.remove();
      };
      bag.setAttribute('role', 'img');
      drawBag();
      // 裏の連打よけで捨てた手の合図。残りが割れても割れなくても同じ（ちがうと、まだ割れるかが分かってしまう）
      function fade(button) {
        if (button.dataset.dropped) return;
        button.dataset.dropped = '1';
        A.after(FADE_MS, () => { delete button.dataset.dropped; });
      }
      function act(action, button) {
        if (!canAnswer()) return;
        const before = ui.foe.querySelector('svg'), rem = run.play.rem;
        const r = C.pfAct(q, run.play, { ...action, t: performance.now() });
        run = { ...run, play: r.st };   // 数えない手でも入れかえる（鬼ハードは、続けて押した時刻をここに持つ）
        if (r.result === 'ignored') { if (q.blind) fade(button); return; }
        if (r.result === 'miss') { miss(r.hint, button); return; }
        const p = last(r.st.taken);
        ui.play = r.st;
        drawBag();
        setMood('hit', 480);
        setBeast('hit', 700);
        ui.foe.style.setProperty('--adv-size', bodySize(q, r.st.rem));
        dropMarks(before);
        move(ui.foe, SQUASH, { duration: 460 });
        burstIn(ui.foe, 'shards', { count: 16 });
        A.sfx('hit');
        if (r.result === 'finished') { settle(); return; }   // 袋は片づき、かけらは絵の中に全部ならぶ
        flyShard(p, last([...bag.querySelectorAll('.adv-play-shard')]));
        save();
        A.after(140, () => A.sfx('shard'));
        const [title, text, said] = q.blind ? [q.nolist ? 'われた！' : `${p}で われた！`, run.results.length ? 'のこりの 数は まだ われるかな？' : '？の 数を おぼえてね。まだ われるかな？', q.nolist ? 'われた！' : `${p} で われた！`]
          : [`${rem}÷${p}＝${r.st.rem}`, `小さく なったよ。${r.st.rem}は まだ われるかな？`, `${rem} わる ${p} は ${r.st.rem}`];
        speak(title, text);
        foldScene();
        A.say(said);
      }
      const cols = q.keys.length <= 5 ? q.keys.length : q.keys.length <= 8 ? 4 : 5;
      const buttons = q.keys.map((p, i) => h('button', { class: 'adv-btn adv-play-key', 'aria-label': `${p}で わる`, 'aria-keyshortcuts': PF_KEYS[i], 'data-key': PF_KEYS[i].toUpperCase(), onclick: e => act({ type: 'tap', p }, e.currentTarget), onmousedown: stay },
        art(ART.shard(p))));
      const declare = h('button', { class: 'adv-btn adv-btn--main adv-play-declare', 'aria-label': '素数だ！', onclick: e => act({ type: 'declare' }, e.currentTarget), onmousedown: stay }, rt('素数だ！'));
      // 裏は、同じキーの2度目を 300ms の間しか捨てない。ボタンの上で Enter を押し続けた時に、手が入り続けないようにする
      if (q.blind) for (const b of [...buttons, declare]) b.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); });
      const byKey = (action, button) => () => act(action, button);
      const keys = { Enter: byKey({ type: 'declare' }, declare), p: byKey({ type: 'declare' }, declare) };
      q.keys.forEach((p, i) => { keys[PF_KEYS[i]] = byKey({ type: 'tap', p }, buttons[i]); });
      return { nodes: [bag, h('div', { class: 'adv-play-keys', vars: { '--adv-cols': cols } }, buttons), declare], keys, head: bag, words: `${q.blind ? q.n : run.play.rem} を 素数で わろう` };
    }

    /* ---- 神ハードの「つくる」 ---- */
    function padKami(q) {
      const row = h('div', { class: 'adv-kami-cards', role: 'img' }), sum = h('span', { class: 'adv-kami-sum' });
      const sign = K.kamiSign(q);
      const draw = () => {   // 値は kamiShown だけから読む（見せない種類がある）
        const { built } = run.play, value = K.kamiShown(q, run.play), can = K.kamiCan(q, run.play);
        row.setAttribute('aria-label', built.length ? `つくる所。${K.kamiShownLine(q, run.play)}` : 'つくる所。まだ からっぽ');
        // 札の数が決まっている問題は、空いている場所も見せる
        const slots = Array.from({ length: Math.max(0, (q.need || 1) - built.length) }, () => h('i', { class: 'adv-kami-slot' }));
        row.replaceChildren(...[...built.map(p => art(ART.orb(p), 'adv-kami-card')), ...slots].map((x, i) => h('span', { class: 'adv-kami-seat' }, i ? h('i', {}, sign) : null, x)), sum);   // 「×」は、次の札と離さない
        row.dataset.many = built.length > 8 ? '2' : built.length > 5 ? '1' : '0';
        sum.replaceChildren('＝ ', h('b', {}, value === null ? '？' : String(value)));
        for (const [name, button] of Object.entries(buttons)) button.setAttribute('aria-disabled', String(!can[name]));
        for (const key of keyButtons) key.setAttribute('aria-disabled', String(!can.put));
      };
      function act(action, from) {
        if (phase !== 'ask' || root.dataset.hold === 'all') return;
        const before = run.play.built, cards = () => [...row.querySelectorAll('.adv-kami-card')];
        if (action.type === 'send' && K.kamiCan(q, run.play).send && !canAnswer()) return;   // 空の「できた！」は、よけの間でも何も起きない
        const seats = cards().map(center);
        const r = K.kamiAct(q, run.play, action);
        run = { ...run, play: r.play };
        ui.play = r.play;
        if (r.result === 'ignored') return;
        if (r.result === 'blocked') {
          const text = r.text || (action.type !== 'send' || !before.length ? '' : before.length < q.need ? `ふだを ${q.need}まい おいてから おしてね` : 'ふだを かえてから、もういちど おしてね');
          if (!text) return;
          A.sfx('miss');
          move(row, SHAKE, { duration: 380 });
          speak(null, text);
          ui.told = true;
          delete ui.talk.dataset.idle;
          foldScene();
          A.say(text);
          return;
        }
        if (r.result === 'solved') {
          ui.seats = seats.map((s, i) => ({ ...s, p: before[i] }));   // 玉が1つに合わさる動きの、出発の場所
          settle();
          return;
        }
        draw();
        if (r.result === 'miss') { miss(K.kamiCan(q, r.play).put ? r.text : `${r.text}。ひとつ もどすで かえてね`, row); return; }   // 札が いっぱいの時は、キーが全部 押せない
        A.sfx('tap');
        if (r.result === 'put') flyOrb(action.p, from, last(cards()));
        if (ui.told) sayHow();
        move(sum.lastChild, [{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 240 });
        save();
        foldScene();
        A.say(r.play.built.length ? K.kamiShownLine(q, r.play) : 'からっぽに なったよ');
      }
      // ふだんの一言。場所が足りない時は、これだけ隠す（data-idle）
      function sayHow() {
        speak(null, K.KAMI_HOW);
        ui.talk.dataset.idle = '1';
        ui.told = false;
      }
      ui.talk.dataset.idle = '1';
      const keyButtons = q.keys.map((p, i) => h('button', { class: 'adv-btn adv-play-key', 'aria-label': `${p}を おく`, 'aria-keyshortcuts': PF_KEYS[i], 'data-key': PF_KEYS[i].toUpperCase(), onclick: e => act({ type: 'put', p }, e.currentTarget), onmousedown: stay }, art(ART.shard(p))));
      const button = (type, text, cls) => h('button', { class: `adv-btn ${cls}`, onclick: () => act({ type }), onmousedown: stay }, text.split(' ').flatMap((t, i) => [i ? ' ' : null, h('span', {}, t)]));
      const buttons = { back: button('back', 'ひとつ もどす', 'adv-kami-undo'), clear: button('clear', 'ぜんぶ けす', 'adv-kami-undo'), send: button('send', 'できた！', 'adv-btn--main adv-play-send') };
      const keys = { Enter: () => act({ type: 'send' }), Backspace: () => act({ type: 'back' }) };
      q.keys.forEach((p, i) => { keys[PF_KEYS[i]] = () => act({ type: 'put', p }, keyButtons[i]); });
      const ask2 = kamiAsk(q);
      draw();
      return { top: [ask2], nodes: [h('div', { class: 'adv-kami-make' }, row), h('div', { class: 'adv-play-keys', vars: { '--adv-cols': 5 } }, keyButtons), h('div', { class: 'adv-kami-acts' }, buttons.back, buttons.clear, buttons.send)], keys, head: ask2, words: [...q.prompt, q.help ? `ヒント ${q.help}` : ''].join(' ') };
    }
    // 押した素数が光の玉になって、つくる所へ飛ぶ。通った後に小さな光がのこる
    function flyOrb(p, from, card) {
      if (calm() || !from || !card) return;
      const a = center(from), b = center(card), dx = b.x - a.x, dy = b.y - a.y, high = Math.min(-46, dy - 34);
      for (const lag of [90, 45, 0]) {
        const node = h('span', { class: 'adv-play-fly', 'aria-hidden': 'true', vars: { '--adv-x': `${a.x}px`, '--adv-y': `${a.y}px` } }, art(ART.orb(p)));
        root.append(node);
        const dim = lag ? 0.4 - lag / 400 : 1, k = b.width / 44, small = lag ? 0.7 : 1;
        move(node, [{ transform: 'scale(.6)', opacity: dim }, { transform: `translate(${dx * 0.45}px,${high}px) scale(${1.45 * small}) rotate(-20deg)`, opacity: dim, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px) scale(${k * small})`, opacity: dim }], { duration: 340, delay: lag, easing: 'cubic-bezier(.35,0,.5,1)' }).onfinish = () => node.remove();
      }
      move(card, [{ transform: 'scale(0)' }, { transform: 'scale(0)', offset: 0.62 }, { transform: 'scale(1.4)', offset: 0.78 }, { transform: 'none' }], { duration: 540 });
      later(330, () => { clipSparks(null); burstAt(card, 'sparkle', { count: 8, power: 0.7 }); A.sfx('shard'); });
    }
    // 正解。置いた玉が絵の中へ飛んで うずをまき、1つの大きな玉（できた数）になる
    function merge(q, built) {
      const value = K.kamiValue(q, built), orb = art(ART.orb(value), 'adv-kami-whole');
      ui.foot = h('div', { class: 'adv-play-foot adv-kami-foot' }, orb, h('p', { class: 'adv-play-trophy', 'data-size': 'long' }, h('b', {}, answerParts(q, built))));
      scene.append(ui.foot);
      // できた玉は神の頭の上に。上に場所が無い時（背の低い画面・大きい字）は、神を左へ寄せて横に置く
      const room = ui.foe.getBoundingClientRect().top - scene.querySelector('.adv-play-chips').getBoundingClientRect().bottom;
      scene.dataset.whole = room < orb.offsetHeight + 10 ? 'side' : 'top';
      setMood('happy');
      if (calm()) return;
      const to = center(orb), seats = ui.seats || [];
      seats.forEach((s, i) => {
        const node = h('span', { class: 'adv-play-fly', 'aria-hidden': 'true', vars: { '--adv-x': `${s.x}px`, '--adv-y': `${s.y}px` } }, art(ART.orb(s.p)));
        root.append(node);
        const turn = i / seats.length * Math.PI * 2, ring = r => [0, 1, 2].map(n => { const t = turn + n * 1.5, far = r * (1 - n * 0.24); return `translate(${to.x - s.x + far * Math.cos(t)}px,${to.y - s.y + far * Math.sin(t)}px) scale(${1.1 - n * 0.12})`; });
        const [r1, r2, r3] = ring(Math.min(110, innerWidth * 0.26));
        move(node, [{ transform: `scale(${s.width / 44})` }, { transform: r1, offset: 0.42 }, { transform: r2, offset: 0.62 }, { transform: r3, offset: 0.8 }, { transform: `translate(${to.x - s.x}px,${to.y - s.y}px) scale(.5)` }], { duration: 760, delay: i * 24, easing: 'ease-in-out' }).onfinish = () => node.remove();
      });
      const wait = 760 + seats.length * 24;
      move(orb, [{ transform: 'scale(0)' }, { transform: 'scale(1.7)', offset: 0.45 }, { transform: 'scale(.88)', offset: 0.72 }, { transform: 'none' }], { duration: 620, delay: wait - 60 });
      move(ui.foot.lastChild, RISE, { duration: 360, delay: wait + 260 });
      move(ui.foe, CHEER, { duration: 640, delay: wait });
      later(wait, () => {
        A.sfx('kira');
        burstIn(orb, 'star', { count: 30, power: 1.7 });
        burstIn(orb, C.runSummary(run).done ? 'firework' : 'sparkle', { count: 36, power: 1.5 });
        move(scene, QUAKE, { duration: 320, fill: 'none' });
      });
    }

    /* ---- かけ算の峠・分配の塔 ---- */
    function padNumber(q) {
      let typed = '';
      const out = h('output', { class: 'adv-play-blank', 'aria-live': 'polite', 'aria-label': '入れた 数' });
      const eq = h('p', { class: 'adv-play-eq', 'data-size': formulaSize(q.prompt) }, formulaParts(q.prompt));
      for (const part of eq.children) {
        const [left, right] = part.textContent.split('□');
        if (right !== undefined) part.replaceChildren(left, out, right);
      }
      const draw = () => { out.textContent = typed || '？'; out.dataset.empty = typed ? '0' : '1'; };
      draw();
      // 数字は、とちゅうの けただけが入ると まちがいになる。キーボードの数字は いつも受け取り（「つぎへ」の二度押しは数字のキーにならない）、
      // 画面のボタンは、1つ捨てたら静かになるまで全部捨てる。1字でも入ったら、もう捨てない
      const canType = byKey => phase === 'ask' && (byKey || root.dataset.hold !== 'all' || canAnswer());
      const press = (d, byKey) => {
        if (!canType(byKey) || typed.length >= DIGITS_MAX) return;
        release();
        typed = typed === '0' ? d : typed + d;
        A.sfx('tap');
        draw();
        foldScene();   // けたが増えると、式が2段になる事がある
      };
      const erase = byKey => { if (canType(byKey)) { typed = typed.slice(0, -1); A.sfx('tap'); draw(); } };
      const send = byKey => {
        if (byKey && !typed && root.dataset.hold) return;   // 「つぎへ」の Enter の二度押し
        if (!canAnswer()) return;
        const r = C.checkNumber(q, typed);
        if (r.empty) { speak(null, '数を 入れてから「こたえる」を おしてね'); foldScene(); A.say('数を 入れてから こたえてね'); move(out, SHAKE); return; }
        if (r.ok) { settle(); return; }
        const tried = typed;
        typed = '';
        draw();
        run = { ...run, play: { ...run.play, mistakes: run.play.mistakes + 1 } };
        miss(q.hint, eq, `${tried} では ないみたい`);
      };
      const digit = d => h('button', { class: 'adv-btn adv-play-digit', onclick: () => press(d), onmousedown: stay }, d);
      const keys = { Enter: () => send(true), Backspace: () => erase(true), Delete: () => erase(true) };
      for (const d of '0123456789') keys[d] = () => press(d, true);
      return {
        nodes: [eq, h('div', { class: 'adv-play-numbers' }, [...'123456789'].map(digit),
          h('button', { class: 'adv-btn adv-play-digit', onclick: () => erase(), onmousedown: stay }, 'けす'), digit('0'),
          h('button', { class: 'adv-btn adv-btn--main adv-play-send', onclick: () => send(), onmousedown: stay }, 'こたえる'))],
        keys, head: eq, words: filled(q, ' しかく ')
      };
    }

    /* ---- ことわざの里 ---- */
    function padChoice(q) {
      const wrong = run.play.wrong || [];
      const ask2 = h('p', { class: 'adv-play-word', 'data-long': q.prompt.length > 16 ? '1' : null }, breakable(q.prompt), yomiLine(q.prompt));
      const choose = i => {
        if (!canAnswer() || wrong.includes(i)) return;
        if (i === q.answerIndex) { settle(); return; }
        wrong.push(i);
        buttons[i].setAttribute('aria-disabled', 'true');
        run = { ...run, play: { mistakes: run.play.mistakes + 1, wrong } };
        miss(q.hint, buttons[i]);
      };
      const buttons = q.choices.map((text, i) => h('button', { class: 'adv-btn adv-play-choice', 'aria-disabled': wrong.includes(i) ? 'true' : null, onclick: () => choose(i), onmousedown: stay },
        h('span', { class: 'adv-play-choice-no' }, String(i + 1)), h('span', {}, breakable(text), yomiLine(text))));
      const keys = {};
      buttons.forEach((_, i) => { keys[String(i + 1)] = () => choose(i); });
      return { nodes: [ask2, h('div', { class: 'adv-play-choices' }, buttons)], keys, head: ask2, words: `${KJ_ASK[q.form]} ${q.prompt}` };
    }

    /* ---- まちがい・答えが決まった時 ---- */
    function miss(hint, node, first) {
      A.sfx('miss');
      move(node, SHAKE, { duration: 380 });
      if (withLives) {   // 後ろの鬼が大きく笑い、絵がゆれて、いのちが1つ割れる
        drawPips(true);
        A.sfx('shard');
        move(scene, QUAKE, { duration: 460, fill: 'none' });
        setBeast('happy', 1100);
      }
      delete ui.talk.dataset.idle;
      ui.told = true;   // 神ハードの一言は、つぎの札を置いたら片づける
      if (C.missesLeft(run) === 0) { settle(hint === C.LAST_PRIME_HINT ? hint : null); return; }
      save();
      setMood('sad', 900);
      move(ui.foe, [{ transform: 'none' }, { transform: 'rotate(-4deg)', offset: 0.2 }, { transform: 'rotate(4deg)', offset: 0.45 }, { transform: 'rotate(-2deg)', offset: 0.7 }, { transform: 'none' }], { duration: 520 });
      if (withLives) {
        const { livesLeft } = C.runSummary(run), { nohint } = ui.q;
        speak(`いのち あと ${livesLeft}こ！`, nohint ? null : hint, 'cheer');
        foldScene();
        A.say(`おてつき。いのちは あと ${livesLeft}こ。${nohint ? '' : hint}`);
        return;
      }
      drawPips();
      const { nohint, blind } = ui.q, { needFirst, total } = C.runSummary(run);
      // ヒントの無い面で、全部いっぱつが要る時の、はじめての まちがい。もうクリアには届かない
      const over = nohint && needFirst === total && run.play.mistakes === 1 && run.results.every(r => r.solvedBy === 'first') ? 'この回の クリアは つぎの ちょうせんで。さいごまで やってみよう' : null;
      speak(first ? `おしい！ ${first}` : 'おしい！ もういちど', nohint ? over : hint, 'cheer');
      foldScene();
      A.say(nohint ? `おしい！ もういちど。${over || ''}` : `おしい！ もういちど。${blind ? '' : 'ヒント。'}${hint}`);
    }
    function answerEvent(r) {
      const { q } = r;
      const visible = kindOf(q) === 'pf' && !q.shadow && q.hints !== false;   // かげの生き物と、ハード・鬼ハードの生き物は印が見えないので、「ひみつ」に気づく数には入れない
      return {
        type: 'answer', eid: `${runId}:${run.results.length}`, mode, land: q.land, d: r.d, solvedBy: r.solvedBy,
        q: mode === 'review' ? run.questions[run.results.length - 1] : C.questionRef(q),
        primes: q.factors || [], kira: r.kira, card: kindOf(q) === 'kj' ? q.t : null,
        marks: Object.fromEntries(Object.entries(MARKS).map(([k, p]) => [k, visible && q.n % p === 0]))
      };
    }
    // その場で見せる物を返し、大きい物は結果までためる
    function take(rewards) {
      for (const r of rewards) {
        const n = r.type === 'xp' ? r.n : r.type === 'quest' || r.type === 'questAll' ? r.xp : 0;
        tally.xp += n;
        if (r.type === 'xp') tally.gain += n; else tally.quest += n;
        if (!LIGHT.includes(r.type) && !ON_RESULT.includes(r.type)) tally.held.push(r);
      }
      return rewards.filter(r => r.type !== 'xp' && LIGHT.includes(r.type));
    }
    // 終わりの記録。入らなかった時（ほかのまどで記録が変わった）は false
    function endRun() {
      const sum = C.runSummary(run), eid = `${runId}:end`;
      countTime();
      const before = A.summary().quests;
      const rewards = A.commit(mode === 'chest'
        ? { type: 'chest', eid, land: params.land, stage: params.stage, solved: sum.cleared, xp: sum.xp }
        : {
            type: 'runEnd', eid, mode, land: params.land, stage: params.stage, floor: params.floor, cleared: sum.cleared, stars: sum.stars, climb: sum.climb,
            xp: sum.xp, firstCount: sum.firstCount, comboMax: sum.comboMax, ms: tally.ms
          });
      if (!rewards) return false;
      take(rewards);
      tally.quests = A.summary().quests.filter(q => before.some(b => b.id === q.id && b.progress < q.progress)).map(q => q.id);
      if (mode === 'chest' && !A.state().applied.includes(eid)) tally.late = true;
      tally.ended = true;
      return true;
    }
    // why は、答えが決まったまちがいの理由（裏の森で、最後の素数をたたいた時だけ）
    function settle(why) {
      const { q } = run, solvedBy = C.solvedByOf(run);
      phase = 'after';
      root.dataset.phase = 'after';
      delete root.dataset.tight;
      dropFlying();
      offKeys();
      readyAt = performance.now() + TAP_GUARD_MS;
      recent = recent.concat(C.questionKey(q)).slice(-12);
      run = C.runAnswer(run, { solvedBy });
      const rewards = A.commit(answerEvent(last(run.results)));
      if (!rewards) return;
      const light = take(rewards);
      if (C.runSummary(run).done && !endRun()) return;
      save();

      const solved = solvedBy !== 'shown', { combo } = last(run.results);
      delete ui.talk.dataset.idle;
      ui.pips.hidden = !withLives;
      drawSteps();
      drawCombo(solved);
      if (stands()) drawBossBar(solvedBy);
      drawAfter(q, solvedBy, light, why);
      if (solved) {
        if (combo > 1) A.sfx('combo', combo); else A.sfx('correct');
        if (kindOf(q) === 'kami') merge(q, last(run.results).built); else defeat(q);
      } else {
        setMood('idle');
        setBeast('happy');
      }
    }
    // つぶれてから、はじける。ボスだけは最後の1問まで残る
    function defeat(q) {
      const sum = C.runSummary(run), gone = !bossIsFoe(q) || (guard ? sum.cleared : sum.done), { foe } = ui;
      if (kindOf(q) !== 'pf') setMood('hit');
      if (kindOf(q) !== 'pf') { move(foe, SQUASH, { duration: 460 }); burstIn(foe, 'star', { count: 14 }); }
      const rank = kindOf(q) === 'kj' ? S.cardRank(A.state().cards[q.t]) || (S.keeps(mode, 'zukan') ? 1 : 0) : 0;   // 札が手に入らない遊び方で、持っていない札は 0（メダルを見せない）
      const trophy = !gone ? null : h('p', { class: 'adv-play-trophy', 'data-size': kindOf(q) === 'kj' && !rank ? 'words' : formulaSize(answerLine(q)) }, rank ? art(ART.medal(rank), 'adv-play-medal')
        : h('b', {}, kindOf(q) === 'pf' && !q.isPrimeCreature ? [h('span', {}, `${q.n}＝`), q.factors.map((p, i) => h('span', {}, i ? '×' : null, art(ART.shard(p), 'adv-play-shard')))] : kindOf(q) === 'kj' ? phrases(answerLine(q)).map(t => h('span', {}, t)) : formulaParts(answerLine(q))));
      if (trophy) {
        ui.foot = h('div', { class: 'adv-play-foot', 'data-wait': true }, trophy);   // 場所だけ先にとり、はじけた時に見せる
        scene.append(ui.foot);
        layFoot(true);
      }
      later(calm() ? 0 : 380, () => {
        burstIn(foe, 'shards', { count: 34, power: 1.5 });
        burstIn(foe, gone && (stands() || beast) && sum.done ? 'firework' : 'confetti', { count: 40 });
        if (sum.done) setBeast('sad');
        if (gone) foe.hidden = true; else setMood('idle');
        if (!trophy) return;
        ui.foot.removeAttribute('data-wait');
        move(trophy, POP, { duration: 460 });
      });
    }
    // 式の札が出る時、後ろに立つボスは 札の上へ よける（札が2段でも、ボスの絵に重ならない）
    function layFoot(hop) {
      const boss = scene.querySelector('.adv-play-behind');
      if (scene.dataset.behind !== 'boss' || !ui.foot) return;
      const r = scene.getBoundingClientRect(), was = boss.getBoundingClientRect();
      const top = ui.boss.getBoundingClientRect().bottom - r.top + 4, bottom = r.bottom - ui.foot.getBoundingClientRect().top + 4;
      scene.style.setProperty('--adv-top', `${top}px`);
      scene.style.setProperty('--adv-foot', `${bottom}px`);
      scene.dataset.foot = r.height - top - bottom < FOE_MIN ? 'bare' : '1';
      const now = boss.getBoundingClientRect();
      if (hop && now.height) move(boss, [{ transform: `translateY(${was.bottom - now.bottom}px) scale(${Math.min(was.width, was.height) / Math.min(now.width, now.height)})` }, { transform: 'none' }], { duration: 380 });
    }
    function drawAfter(q, solvedBy, light, why) {
      const shown = solvedBy === 'shown', { built } = last(run.results), { done, answered, total } = C.runSummary(run);
      const stopped = shown && q.once && done && answered < total;   // チャンス1回の面で、もう届かないので途中で終わる
      const usual = praise(q, solvedBy), title = stopped ? 'まちがえたので、この回は ここまで' : usual[0], text = why || usual[1];
      const steps2 = h('ol', { class: 'adv-play-solution', hidden: true });
      const openSolution = lead => {
        steps2.replaceChildren(...solutionRows(q));
        steps2.hidden = false;
        explain.hidden = true;
        [...steps2.children].forEach((li, i) => move(li, [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, delay: 200 + i * 520 }));
        A.say(`${lead ? `${lead}。` : ''}${steps2.textContent}`);
      };
      const explain = h('button', { class: 'adv-btn', onclick: () => { A.sfx('tap'); openSolution(); keepFocus(steps2); } }, 'かいせつ');
      const nextButton = h('button', { class: 'adv-btn adv-btn--main', onclick: next }, done ? 'けっかを 見る' : 'つぎへ');
      const lights = light.map(r => lightReward(r, q));
      const line = h('p', { class: 'adv-play-answer', 'data-size': formulaSize(answerLine(q)) }, kindOf(q) === 'kj' ? answerLine(q) : answerParts(q));
      panel.replaceChildren(...[ui.talk, shown && kindOf(q) === 'kami' ? kamiAsk(q) : null,
        kindOf(q) === 'kj' ? kotowazaCard(q.explain) : shown ? line : null,
        steps2,
        lights.length ? h('ul', { class: 'adv-chips adv-play-lights' }, lights.map(l => h('li', {}, art(l.picture), h('span', {}, l.text)))) : null,
        shown && S.keeps(mode, 'record') ? h('p', { class: 'adv-note' }, 'この問題は リベンジに 入れておくね。') : null,
        h('div', { class: 'adv-play-acts' }, kindOf(q) === 'kj' ? null : explain, nextButton)].filter(Boolean));
      if (shown && withLives) speak('いのちが なくなった！', why || (kindOf(q) === 'kami' ? 'さいごの 数は こう つくるよ' : LANDS[q.land].out), 'idle');
      else speak(title, text, shown ? 'idle' : last(run.results).combo >= 3 ? 'trick' : 'happy');
      A.say([title, answerLine(q, shown ? null : built), text, kindOf(q) === 'kj' ? q.explain.m : '', ...lights.map(l => l.text)].filter(Boolean).join('。'));
      if (shown && kindOf(q) !== 'kj') openSolution([stopped ? title : null, why].filter(Boolean).join('。'));
      lights.forEach((l, i) => later(500 + i * 260, () => A.sfx(l.tone)));
      panel.querySelectorAll('.adv-play-lights li').forEach((li, i) => move(li, RISE, { delay: 500 + i * 260 }));
      offKeys = A.keys({ Enter: next, ' ': next });
      window.scrollTo(0, 0);
      clipScene();
      keepFocus(ui.talk);
    }
    function next() {
      if (phase !== 'after' || performance.now() < readyAt) return;
      offKeys();
      A.sfx('tap');
      if (tally.ended) finishUp(); else { ask(true); teachOnce(); }
    }

    // その面の、いちばん新しい しばりの1行（裏だけ）。「つぎの ステージ」で進むと、始める前の窓を通らない
    function newBind() {
      const { binds, maxShown } = C.stageRule({ mode, land: params.land, stage: params.stage });
      return binds ? last(A.bindLines(binds, maxShown === 0)) : null;
    }

    /* ---- ボスと番人・ハードと鬼ハードの登場 ---- */
    function entranceWords() {
      const { total, needFirst, shields, lives } = C.runSummary(run), stage = stageName(params.stage);
      if (guard) return { kicker: `むげんの塔 ${params.floor}階`, name: '塔の 番人', line: `${total}問中 ${needFirst}問 いっぱつで とおれる` };
      if (isMake(mode)) return { kicker: `${A.tiers[mode]} ${stage}`, name: C.kamiRoom(mode, params.land, params.stage).name, line: `いのちは ${lives}こ。${total}問 ぜんぶ つくりきれ！` };
      if (styleOf(mode) === 'lives') return { kicker: `${A.tiers[mode]} ${stage}`, name: A.tierOf(mode).who, line: `いのちは ${lives}こ。${total}問 ぜんぶ ときぬけ！`, bind: newBind() };
      const boss = `まもりは ${shields}まい。${total}問中 ${needFirst}問 いっぱつで かてる`;
      if (isTier(mode)) return { kicker: `${landName(run.land)} ${A.tiers[mode]}`, name: isBoss(run) ? chiefName() : stage, line: isBoss(run) ? boss : `${total}問中 ${needFirst}問 いっぱつで クリア`, bind: newBind() };
      return { kicker: `${landName(run.land)}の ボス`, name: chiefName(), line: boss };
    }
    function entrance() {
      const land = guard ? 'guard' : run.land, { kicker, name, line, bind } = entranceWords();
      A.say(`${kicker}、${name}が あらわれた！ ${line}`);
      if (bind) A.after(200, () => A.say(`${kicker}、${name}が あらわれた！ ${line}。${bind}`));   // 画面を開いた直後の読み上げは、殻が言う画面の名前に替わるので、その後に言う
      if (calm()) { teachOnce(); return; }
      phase = 'intro';
      clipSparks(null);
      const band = h('div', { class: 'adv-play-intro-band' }, h('span', {}, rt(kicker)), h('b', { vars: { '--adv-chars': [...name].length } }, rt(name)));
      const comer = beast ? art(beast('idle')) : chiefArt('idle'), rule = h('p', {}, rt(line)), extra = bind ? h('p', { class: 'adv-play-intro-bind' }, rt(bind)) : null;
      comer.classList.add('adv-play-intro-boss');
      const box2 = h('div', { class: 'adv-play-intro', 'data-land': land, 'data-tier': isTier(mode) ? mode : null, onclick: () => finish() }, comer, band, rule, extra);
      let over = false;
      const finish = () => {
        if (over) return;
        over = true;
        phase = 'ask';
        off();
        box2.remove();
        holdFirst();
        clipScene();
        teachOnce();
      };
      const off = A.keys({ Enter: finish, ' ': finish });
      root.append(box2);
      // 番人は門番なので下からせり上がる。ボスは空から降ってくる
      move(comer, guard
        ? [{ transform: 'translateY(90vh) scale(.8,1.3)' }, { transform: 'translateY(-9%) scale(.94,1.1)', offset: 0.6 }, { transform: 'translateY(0) scale(1.12,.86)', offset: 0.82 }, { transform: 'none' }]
        : [{ transform: 'translateY(-90vh) scale(1.2)' }, { transform: 'translateY(0) scale(1.24,.72)', offset: 0.6 }, { transform: 'scale(.94,1.08)', offset: 0.8 }, { transform: 'none' }], { duration: 760, delay: 420 });
      move(band, [{ transform: 'translateX(-110vw) skewX(-8deg)' }, { transform: 'translateX(12px) skewX(-8deg)', offset: 0.8 }, { transform: 'skewX(-8deg)' }], { duration: 480, delay: 950 });
      move(rule, RISE, { delay: 1350 });
      if (extra) move(extra, RISE, { delay: 1500 });
      A.after(880, () => {
        if (over) return;
        A.sfx('boss');
        burstAt(comer, 'shards', { count: 30, power: 1.6 });
        move(box2, QUAKE, { duration: 420, fill: 'none' });
      });
      if (styleOf(mode) === 'lives') roar(box2, comer, extra || rule, () => over);
      if (isMake(mode)) halo(box2, comer, () => over);
      if (isTier(mode) && !withLives) A.after(1450, () => { if (!over) { A.sfx('kira'); burstAt(band, 'star', { count: 26, power: 1.5 }); } });
      A.after(bind ? 5200 : 3400, finish);   // しばりの1行を読む分、長く見せる
    }
    // 神は、下りた後に 後光が広がり、素数の玉が まわりを ひとまわりして 空へ のぼる
    function halo(stage, comer, over) {
      A.after(1350, () => {
        if (over()) return;
        comer.replaceChildren(...art(beast('happy')).childNodes);
        A.sfx('kira');
        burstAt(comer, 'star', { count: 40, power: 2 });
        const c = center(comer), far = Math.min(innerWidth * 0.42, c.width * 0.62);
        [2, 3, 5, 7, 11, 13].forEach((p, i) => {
          const node = h('span', { class: 'adv-play-fly', 'aria-hidden': 'true', vars: { '--adv-x': `${c.x}px`, '--adv-y': `${c.y}px` } }, art(ART.orb(p)));
          stage.append(node);
          const at = n => { const t = i / 6 * Math.PI * 2 + n * 1.15; return `translate(${far * Math.cos(t)}px,${far * 0.7 * Math.sin(t)}px) scale(1.2)`; };
          move(node, [{ transform: 'scale(0)' }, ...[0, 1, 2, 3, 4].map(n => ({ transform: at(n) })), { transform: `translate(${(i - 2.5) * 50}px,${-c.y - 60}px) scale(.8)` }], { duration: 1700, easing: 'linear' }).onfinish = () => node.remove();
        });
      });
    }
    // 鬼は、下りた後に もう一度ほえる: 大きくのび上がって笑い、下から炎が上がり、画面が強くゆれる。炎は決まりの文より下だけ
    function roar(stage, comer, rule, over) {
      A.after(1500, () => {
        if (over()) return;
        comer.replaceChildren(...art(beast('happy')).childNodes);
        A.sfx('boss');
        move(comer, [{ transform: 'none' }, { transform: 'scale(1.1,.82)', offset: 0.2 }, { transform: 'translateY(-7%) scale(1.22,1.26)', offset: 0.5 }, { transform: 'none' }], { duration: 760 });
        move(stage, [...QUAKE, ...QUAKE, ...QUAKE], { duration: 900, fill: 'none' });
        const floor = innerHeight, power = Math.min(2.6, (floor - rule.getBoundingClientRect().bottom - 12) / 165);   // 炎は power 1 で 165px まで上がる
        for (const [i, x] of [0.06, 0.94, 0.28, 0.72, 0.5, 0.17, 0.83, 0.39, 0.61].entries()) A.after(i * 80, () => { if (!over()) A.fx.burst('flame', innerWidth * x, floor, { count: 26, power }); });
      });
    }

    live = { get run() { return run; }, panel };
    if (C.runSummary(run).done) {   // 最後の答えの後で閉じて、ひらき直した時
      if (tally.ended || endRun()) finishUp();
      return;
    }
    unwatch();
    watch();
    ask(fresh);
    if (fresh && (stands() || isTier(mode))) entrance(); else teachOnce();
  }
  let live = null;   // 見本の場面だけが使う、今の戦い
  // 押した所へフォーカスを移さない（画面のキーを押した後の Enter が、同じキーをもう一度押してしまうため）
  const stay = e => e.preventDefault();

  /* ---------- 結果 ---------- */
  // リベンジで経験値の入らない回（3問に足りない・きょうの分を もらい終えた）は「れんしゅう」。終わった後は、入ったかどうかで決まる
  function isDrill(run, tally) {
    if (run.mode !== 'review') return false;
    if (run.questions.length < REVIEW_QUESTIONS) return true;
    return tally.ended && C.runSummary(run).cleared ? !tally.gain : A.summary().reviewXpLeft === 0;
  }
  // 「つくる」問題の ボスに かった時の、国ごとの言い方
  const MAKE_OF = {
    pf: '数を つくる',
    // かけ算の峠
    mul: 'かけ算の',
    // 分配の塔
    dl: '分配の'
  };
  function headline(mode, params, sum, drill, away) {
    const lack = sum.needFirst - sum.firstCount;
    const name = params.stage ? stageName(params.stage) : '', boss = params.stage === BOSS_STAGE;
    const words = {
      // ハードと裏（ハード）・裏（ふつう）
      hard: () => {
        if (sum.escaped) return ['ボスは にげていった', 'とき方は 見たね。もう一度 ちょうせんしよう'];
        const { first, shown } = sum.toGo, tier = A.tiers[mode], { binds } = C.stageRule({ mode, land: params.land, stage: params.stage });
        if (sum.cleared) return [boss ? `${tier}の ${LANDS[params.land].boss}に かった！` : `${tier} ${name} クリア！`, sum.stars === 3 ? `ぜんぶ いっぱつ！ ${tier}でも かんぺきだね` : 'むずかしい 問題を よく ときぬいたね'];
        if (binds && binds.once) return ['もうすこし！', `${sum.maxShown ? `まちがえて いいのは ${sum.maxShown}問まで` : '1問も まちがえなければ クリア'}。もういちど いこう！`];
        return ['もうすこし！', first > 0 ? `あと いっぱつ ${first}こで クリア！${shown ? ' とき方を 見ずに いこう' : ''}` : 'いっぱつは たりたよ！ とき方を 見ずに とけたら クリア'];
      },
      lives: () => {
        const left = sum.toGo.questions, { who } = A.tierOf(mode);
        if (sum.cleared) return [boss ? `${who}に かった！！` : `${A.tiers[mode]} ${name} クリア！`, sum.stars === 3 ? `おてつき 0！ ${who}も びっくり！` : `いのちを ${sum.livesLeft}こ のこして ときぬいた！ すごい！`];
        return [`あと ${left}問だった！`, left === sum.total ? 'ここからが しょうぶ。もういちど いこう！' : `${sum.total}問中 ${sum.total - left}問 ときぬいたよ。${who}も ドキドキしていたよ`];
      },
      make: () => {
        const left = sum.toGo.questions, { who } = A.tierOf(mode);
        if (sum.cleared) return boss ? [`${C.kamiRoom(mode, params.land, params.stage).name}を クリア！！`, sum.stars === 3 ? `いのちを まもりきった！ きみは ${MAKE_OF[params.land]} ${who}だ！` : `${who}も おどろく 力だ！ きみは ${MAKE_OF[params.land]} ${who}だ！`] : [`${A.tiers[mode]} ${name} クリア！`, sum.stars === 3 ? `おてつき 0！ ${who}も にっこり！` : `いのちを ${sum.livesLeft}こ のこして つくりきった！ すごい！`];
        return [`あと ${left}問だった！`, left === sum.total ? (C.stageRule({ mode, land: params.land, stage: params.stage }).binds ? 'ちずに もどって、ひでんの書を よもう' : 'ひでんの書を よんで、もういちど いこう！') : `${sum.total}問中 ${sum.total - left}問 つくれたよ。${who}も 見ていたよ`];
      },
      stage: () => (sum.escaped ? ['ボスは にげていった', 'とき方は 見たね。もう一度 ちょうせんしよう']
        : !sum.cleared ? ['もうすこし！', lack > 0 ? `いっぱつ あと ${lack}問で クリア` : `とき方を 見る 問題が あと ${sum.shownCount - sum.maxShown}問 へると クリア`]
        : [params.stage === BOSS_STAGE ? `${LANDS[params.land].boss}に かった！` : `${name} クリア！`,
          params.assist ? 'ヒントつきで クリア！ つぎは ヒントなしで ★を ふやそう' : sum.stars === 3 ? 'ぜんぶ いっぱつ！ かんぺきだね' : 'さいごまで ときぬいたね']),
      trial: () => (sum.cleared ? ['ちからだめし ごうかく！', `${name}へ とびこせるように なったよ`] : ['もうすこしで とびこせるよ', `${sum.total}問とも いっぱつで とけると、${name}が ひらくよ`]),
      tower: () => (sum.climb > 1 ? [`${sum.climb}階 とびこえた！`, sum.climb > C.perks(1).towerSkip ? `相棒の 大ジャンプ！ いっきに ${params.floor + sum.climb}階へ` : `ぜんぶ いっぱつ！ いっきに ${params.floor + sum.climb}階へ`]
        : sum.cleared ? [C.isGuardFloor(params.floor) ? '番人に かった！' : `${params.floor}階 クリア！`, 'つぎの 階へ のぼれるよ']
        : [away ? 'もうすこし！' : 'この階に もういちど のぼろう', `いっぱつ あと ${lack}問で、つぎの 階へ 行けるよ`]),
      review: () => [drill ? 'れんしゅう おわり！' : sum.cleared ? 'リベンジ せいこう！' : 'リベンジ おわり！',
        sum.cleared ? `${sum.total === 1 ? 'まよった 問題を' : `${sum.total}問とも`} いっぱつで といたね` : sum.answered > sum.shownCount ? `まよった 問題を ${sum.answered - sum.shownCount}問、自分の 力で といたね` : 'とき方を もういちど 見たね。つぎは きっと できるよ'],
      chest: () => (sum.cleared ? ['たからばこが ひらいた！', 'むずかしい 問題を よく といたね'] : ['むずかしい 問題に ちょうせんしたね', 'とき方が 1つ わかったよ'])
    };
    return words[styleOf(mode)]();
  }
  // 行き先。先頭が主ボタン
  function exits(mode, params, sum) {
    if (isTier(mode)) return tierExits(mode, params, sum);
    const next = A.nextStop(), plain = { ...params, assist: false };   // 「もういちど」は、ヒントなしで
    const again = { text: 'もういちど', params: plain }, map = { text: 'ちずへ', view: 'map', land: params.land }, home = { text: 'ホームへ', view: 'home' };
    const retry = { text: 'もういちど ちょうせん', params: plain }, to = { ...next.params, assist: next.assist };
    const onward = { text: 'つぎへ', sub: next.detour ? next.how : `つぎは ${next.text}${next.assist ? ' ヒントつき' : ''}${next.practice ? 'で れんしゅう' : ''}`, params: to };
    // 続けて届かなかった時の助け。ちがうマスを遊びなおしていた時は、そのマスの「もういちど」のまま
    // 回り道は、終えた所と行き先の国が ちがう事がある。文は殻の how と同じ
    const help = next.detour ? { text: `${next.land === params.land ? stageName(next.stage) : landName(next.land)}へ`, sub: next.how, params: to }
      : next.land !== params.land ? null
      : next.practice ? { text: `${stageName(next.stage)}で れんしゅう`, sub: next.assist ? 'ヒントつきで いってみよう' : 'ボスに そなえよう', params: to }
      : next.assist && next.stage === params.stage ? { text: 'ヒントつきで ちょうせん', sub: 'さいしょから ヒントが 出るよ', params: to } : null;
    const { floor } = A.state().tower;
    return {
      stage: () => (sum.cleared ? [onward, again, map] : [...(help ? [help] : []), sum.escaped ? retry : again, map]),
      trial: () => (sum.cleared ? [onward, map] : [retry, map]),
      tower: () => (sum.cleared ? [{ text: 'つぎの かいへ', params: { mode: 'tower', floor } }, home] : [...(next.detour ? [help] : []), retry, home]),
      review: () => [onward, home],
      chest: () => [onward, map]
    }[mode]();
  }
  // ハード・鬼ハードは、同じ むずかしさの中で行き来する（「つぎへ」「まわりみち」は ふつうの物なので出さない）
  function tierExits(mode, params, sum) {
    const { land, stage } = params, again = { text: 'もういちど', params }, map = { text: 'ちずへ', view: 'map', land };
    if (!sum.cleared) return [again, map];
    const next = stage + 1;
    return stage < BOSS_STAGE && next <= S.tierOpen(A.state(), mode, land)
      ? [{ text: 'つぎの ステージ', sub: `つぎは ${A.tiers[mode]} ${stageName(next)}`, params: { mode, land, stage: next } }, again, map] : [map, again];
  }
  // 1回の挑戦で何度も上がったレベルと進化は、1つの演出にまとめる
  function tidy(held) {
    const out = [];
    for (const r of held) {
      const same = ['levelup', 'evolve'].includes(r.type) && out.find(x => x.type === r.type);
      if (same) same.to = r.to; else out.push({ ...r });
    }
    return out;
  }

  // 「いっぱつ n問 ＋a／2回目 n問 ＋b／クリアの おまけ ＋c」を1つずつ数え上げて合計にし、その後で帯が伸びる。
  // はじめは遊ぶ前のレベルを見せ、いっぱいになった所でレベルが上がる
  function xpBlock(tally, sum, run) {
    const gained = tally.xp, power = run.perks || C.perks(1);
    const now = C.levelFromXp(A.state().xp), before = C.levelFromXp(A.state().xp - gained);
    const rate = v => (v.need ? v.into / v.need : 1), count = by => run.results.filter(r => r.held && r.solvedBy === by).length;
    const rows = [
      ...(tally.gain > 0 ? [[`いっぱつ ${count('first')}問`, sum.xp.first], [`2回目 ${count('retry')}問`, sum.xp.retry], ['クリアの おまけ', sum.xp.bonus, power.clearMul > 1 ? 'flower' : null]] : []),
      ['クエスト', tally.quest]
    ].filter(([, n]) => n > 0).map(([text, n, mark]) => {
      const number = h('b', {}, `＋${n}`);
      return { n, number, node: h('li', {}, mark ? perkMark(mark) : null, h('span', {}, text), number) };
    });
    const number = h('b', {}, `＋${gained}`), level = h('b', {}), rest = h('p', { class: 'adv-xp-text' }), fill = h('span', { class: 'adv-xp-fill', vars: { '--adv-v': rate(now) } });
    const show = v => {
      level.textContent = String(v.level);
      rest.textContent = v.need ? `次の レベルまで あと ${v.need - v.into}` : 'さいこう レベル！';
    };
    show(calm() ? now : before);
    const TICK = 45, TICKS = 10, ROW = 560, MS = 1000, FULL = 0.55;
    return {
      node: h('div', { class: 'adv-play-xp' },
        h('ul', { class: 'adv-play-sum' }, rows.map(r => r.node)),
        h('p', {}, h('span', {}, 'けいけんち'), ' ', number, power.xpMul > 1 && tally.gain > 0 ? perkMark('bond') : null), h('p', { class: 'adv-play-lv' }, 'Lv', level),
        h('span', { class: 'adv-xp', 'aria-hidden': 'true' }, fill), rest),
      // 帯が伸び終わるまでの時間を返す
      start(delay) {
        if (calm()) return 0;
        const up = now.level > before.level, bar = delay + rows.length * ROW;
        number.textContent = '＋0';
        let sumSoFar = 0;
        rows.forEach((row, i) => {
          const from = sumSoFar;
          sumSoFar += row.n;
          row.number.textContent = '＋0';
          move(row.node, RISE, { delay: delay + i * ROW, duration: 300 });
          A.after(delay + i * ROW, () => {
            let at = 0;
            const stop = A.every(TICK, () => {
              at += 1;
              const n = Math.round(row.n * at / TICKS);
              row.number.textContent = `＋${n}`;
              number.textContent = `＋${from + n}`;
              if (at % 3 === 0) A.sfx('tap');
              if (at < TICKS) return;
              stop();
              move(number, [{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 260 });
            });
          });
        });
        move(fill, up ? [{ transform: `scaleX(${rate(before)})` }, { transform: 'scaleX(1)', offset: FULL }, { transform: 'scaleX(0)', offset: FULL + 0.01 }, { transform: `scaleX(${rate(now)})` }]
          : [{ transform: `scaleX(${rate(before)})` }, { transform: `scaleX(${rate(now)})` }], { duration: MS, delay: bar });
        A.after(bar + (up ? MS * FULL : MS), () => {
          show(now);
          if (!up) return;
          move(level, [{ transform: 'translateY(40%) scale(.4)' }, { transform: 'translateY(-14%) scale(1.7)', offset: 0.5 }, { transform: 'none' }], { duration: 520 });
          burstAt(level, 'star', { count: 18 });
          A.sfx('star');
        });
        return rows.length * ROW + MS + 350;
      }
    };
  }
  // この回で進んだ課題。できた物の知らせ（帯）は殻が出す
  function questList(ids) {
    const list = A.summary().quests.filter(q => ids.includes(q.id));
    if (!list.length) return null;
    return h('section', { class: 'adv-play-quests' }, h('h2', {}, 'すすんだ クエスト'), h('ul', {}, list.map(q => h('li', { 'data-done': q.done ? '1' : null },
      h('span', {}, rt(q.text)), h('b', {}, q.done ? 'できた！' : `${q.progress}/${q.goal}`)))));
  }
  function itemList(run, items) {
    const primes = Object.entries(items.primes).map(([p, n]) => h('li', {}, art(ART.shard(Number(p), `素数 ${p}`)), h('span', {}, `×${n}`)));
    const kira = items.kiraPrimes.map(p => {
      const count = run.results.filter(r => r.kira && r.solvedBy !== 'shown' && r.q.factors.includes(p)).length;
      return h('li', {}, art(ART.creature({ n: p, land: 'pf', kira: true })), h('span', {}, `${p}の キラ ×${count}`));
    });
    const cards = items.cards.map(t => h('li', {}, art(ART.medal('bronze')), h('span', {}, t)));
    const all = [...kira, ...primes, ...cards];
    return all.length ? h('section', { class: 'adv-play-got' }, h('h2', {}, '手に 入れた 物'), h('ul', { class: 'adv-play-items' }, all)) : null;
  }
  // 解き方を見た問題を、答えと並べてもう一度見られるようにする
  function lookBack(run, title) {
    const shown = run.results.filter(r => r.solvedBy === 'shown').map(r => r.q);   // 神ハードは その1問で終わったので、開いて見せる
    if (!shown.length) return null;
    return h('section', { class: 'adv-play-look' }, h('h2', {}, title || 'とき方を 見た 問題'), h('ul', {}, shown.map(q => h('li', {}, h('details', { open: kindOf(q) === 'kami' },
      h('summary', {}, h('b', { class: 'adv-play-look-q' }, kindOf(q) === 'kj' ? q.explain.t : answerParts(q))),
      kindOf(q) === 'kami' ? kamiAsk(q) : null, kindOf(q) === 'kj' ? h('p', {}, q.explain.m) : h('ol', { class: 'adv-play-solution' }, solutionRows(q)))))));
  }
  // 塔の階だん。クリアすると、相棒が今の階から着いた階まで とびのぼる
  function towerStairs(floor, climb, form) {
    const steps = Array.from({ length: climb + 1 }, (_, i) => h('span', { class: 'adv-play-stair', 'data-is': i === climb ? 'goal' : i ? 'over' : null, vars: { '--adv-i': i } }, `${floor + i}階`));
    const hero = art(ART.companion(form, 'happy'), 'adv-play-hero');
    return {
      hero, node: h('div', { class: 'adv-play-stairs', vars: { '--adv-n': climb } }, steps, hero),
      leap(delay) {
        const from = center(steps[0]), to = center(last(steps)), dx = from.x - to.x, dy = from.top - to.top, high = -70 - 40 * climb, flight = 620 + 260 * climb;
        move(hero, [
          { transform: `translate(${dx}px,${dy}px)` }, { transform: `translate(${dx}px,${dy}px) scale(1.25,.66)`, offset: 0.2 },
          { transform: `translate(${dx / 2}px,${high}px) scale(.88,1.14) rotate(${180 * (climb - 1)}deg)`, offset: 0.55 }, { transform: `translate(0,0) scale(1.2,.74) rotate(${360 * (climb - 1)}deg)`, offset: 0.86 }, { transform: `rotate(${360 * (climb - 1)}deg)` }
        ], { duration: flight, delay, easing: 'ease-in-out' });
        A.after(delay + flight * 0.2, () => A.sfx('go'));
        steps.slice(1).forEach((step, i) => A.after(delay + flight * (i + 1 === climb ? 0.86 : 0.55), () => {
          move(step, [{ transform: 'scale(1,.8)' }, { transform: 'scale(1,1.1)', offset: 0.5 }, { transform: 'none' }], { duration: 360 });
          burstAt(i + 1 === climb ? hero : step, i + 1 === climb ? 'confetti' : 'sparkle', { count: i + 1 === climb ? 60 : 20 });
          A.sfx('star');
        }));
        return delay + flight;
      }
    };
  }

  // ハードは花火3つ。鬼ハードは、鬼がひっくり返り、花火が続けて上がり、相棒のまわりに星がふる
  function bigParty(root, beaten, from, oni) {
    if (calm()) return from;
    const SPOTS = [[0.22, 0.2], [0.78, 0.16], [0.5, 0.1], [0.32, 0.34], [0.7, 0.36], [0.14, 0.42], [0.86, 0.44], [0.5, 0.26]];
    (oni ? SPOTS : SPOTS.slice(0, 3)).forEach(([x, y], i) => A.after(from + 200 + i * 190, () => {
      A.fx.burst('firework', innerWidth * x, innerHeight * y, { count: oni ? 42 : 30, power: oni ? 1.3 : 1 });
      A.sfx('shard');
    }));
    if (!oni) return from + 500;
    if (beaten) move(beaten, [{ transform: 'translate(40vw,-30vh) rotate(220deg) scale(1.6)' }, { transform: 'translate(0,0) rotate(-12deg) scale(1.1,.8)', offset: 0.6 }, { transform: 'translateY(-16%) rotate(6deg)', offset: 0.78 }, { transform: 'none' }], { duration: 1000, delay: from });
    A.after(from + 600, () => { A.sfx('levelup'); move(root, QUAKE, { duration: 420, fill: 'none' }); });
    A.after(from + 1500, () => { A.fx.burst('confetti', innerWidth / 2, innerHeight * 0.3, { count: 140, power: 1.6 }); A.sfx('evolve'); });
    return from + 1700;
  }

  // 神の間を クリアした時だけの終わり方: 後光の中に神が立ち、10この素数の玉が輪になって祝う（輪の下は、一言の札の場所）。動きを減らす時も、同じ絵が止まって出る
  const RING = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29];
  function finale(who) {
    const orbs = RING.map((p, i) => { const t = (150 + i * 240 / (RING.length - 1)) * Math.PI / 180; return h('span', { class: 'adv-kami-orb', vars: { '--adv-x': `${50 + 41 * Math.cos(t)}%`, '--adv-y': `${50 + 41 * Math.sin(t)}%` } }, art(ART.orb(p))); });
    const node = h('div', { class: 'adv-kami-finale' }, h('i', { class: 'adv-kami-rays', 'aria-hidden': 'true' }), h('div', { class: 'adv-kami-ring', 'aria-hidden': 'true' }, orbs), art(ART.kami({ mood: 'happy', label: who }), 'adv-kami-host'), h('p', { class: 'adv-kami-ribbon' }, rt(`${who}に みとめられた！`)));
    return {
      node,
      play(from) {
        if (calm()) return from;
        const [rays, ring, host, ribbon] = node.children, c = center(ring);
        move(rays, [{ transform: 'scale(0) rotate(-120deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 1100, delay: from });
        move(host, [{ transform: 'translateY(-70vh) scale(.6)' }, { transform: 'translateY(0) scale(1.16,.84)', offset: 0.6 }, { transform: 'translateY(-10%) scale(.96,1.05)', offset: 0.8 }, { transform: 'none' }], { duration: 900, delay: from });
        orbs.forEach((orb, i) => {
          const o = center(orb), dx = c.x - o.x, dy = c.y - o.y;
          move(orb, [{ transform: `translate(${dx}px,${dy}px) scale(0)` }, { transform: `translate(${dx * 0.4 - dy * 1.1}px,${dy * 0.4 + dx * 1.1}px) scale(1.7)`, offset: 0.55 }, { transform: 'none' }], { duration: 900, delay: from + 700 + i * 110 });
          A.after(from + 1400 + i * 110, () => { A.sfx('shard'); burstAt(orb, 'star', { count: 9 }); });
        });
        move(ribbon, [{ transform: 'scale(0) rotate(-14deg)' }, { transform: 'scale(1.25) rotate(4deg)', offset: 0.6 }, { transform: 'none' }], { duration: 560, delay: from + 2500 });
        A.after(from + 550, () => { A.sfx('boss'); move(root(), QUAKE, { duration: 420, fill: 'none' }); });
        A.after(from + 2600, () => {
          A.sfx('evolve');
          for (const [x, y] of [[0.2, 0.18], [0.8, 0.18], [0.5, 0.12], [0.34, 0.36], [0.66, 0.36]]) A.fx.burst('firework', innerWidth * x, innerHeight * y, { count: 44, power: 1.4 });
          A.fx.burst('confetti', innerWidth / 2, innerHeight * 0.3, { count: 150, power: 1.7 });
        });
        return from + 3300;
      }
    };
    function root() { return node.closest('.adv-view'); }
  }

  function showResult(root, box, run) {
    const { mode, params, tally } = box, sum = C.runSummary(run), drill = isDrill(run, tally);
    A.session.clear();
    const tier = isTier(mode), { lives: withLives, beast, beatenMood, lookTitle } = (tier && A.tierOf(mode)) || {};
    const away = !tier && !sum.cleared && Boolean(A.nextStop().detour);
    const [title, text] = headline(mode, params, sum, drill, away), bright = sum.cleared || mode === 'review';
    const land = params.land || (mode === 'tower' && C.isGuardFloor(params.floor) ? 'guard' : 'dl');
    root.dataset.land = land;
    root.dataset.phase = 'result';
    const h1 = h('h1', { tabindex: -1 }, rt(title));
    if (tier) root.dataset.tier = mode;
    const slots = (mode === 'stage' || tier) && sum.cleared ? [1, 2, 3].map(() => art(ART.star(false))) : [];
    const stars = slots.length ? h('div', { class: 'adv-play-stars', role: 'img', 'aria-label': `ほし ${sum.stars}こ` }, slots) : null;
    // 進化はごほうびの演出で見せるので、それまでは遊ぶ前の姿で立つ
    const oldForm = C.companionFormFor(C.levelFromXp(A.state().xp - tally.xp).level), form = A.summary().form;
    const stairs = sum.climb ? towerStairs(params.floor, sum.climb, oldForm) : null;
    const almost = !sum.cleared && !['review', 'chest'].includes(mode);   // もうすこしの時は、あと何問かを丸で見せて、相棒がはげます（ボスに逃げられた時は、ボスの絵のまま）
    const mood = almost ? 'trick' : 'happy';
    const hero = stairs ? stairs.hero : mode === 'chest' ? art(ART.chest(false), 'adv-play-hero adv-play-hero--chest')
      : sum.escaped ? art(ART.boss(land, 'happy'), 'adv-play-hero') : art(ART.companion(oldForm, mood), 'adv-play-hero');
    const cheer = almost && !sum.escaped ? h('p', { class: 'adv-play-cheer' }, withLives ? 'つよい 相手だったね。つぎは もっと いけるよ！' : away ? 'がんばったね。まわりみちで 力を つけよう！' : sum.shownCount ? 'とき方は もう 見たね。つぎは きっと できるよ！' : 'よく 考えたね。もういちど いってみよう！') : null;
    const solved = withLives ? sum.total - sum.toGo.questions : 0;
    const meter = !almost ? null : withLives ? needPips({ firstCount: solved, needFirst: sum.total }, `${sum.total}問中 ${solved}問 といた`) : needPips(sum);
    const crown = isMake(mode) && sum.cleared && params.stage === BOSS_STAGE ? finale(A.tierOf(mode).who) : null;
    const beaten = !crown && beast && sum.cleared ? art(beast(beatenMood), 'adv-play-beaten') : null;   // まけた鬼。すみで しょんぼりする
    const xp = tally.xp > 0 ? xpBlock(tally, sum, run) : null;
    const chestReady = mode === 'stage' && A.state().lands[land].stages[params.stage].chest === 'ready';

    let party = null;   // 大きいごほうび。先にボタンを押されても、見せてから移る
    const celebrate = () => party || (party = A.demo ? Promise.resolve() : A.celebrate(tidy(tally.held)).then(() => {
      if (form !== oldForm && root.isConnected) hero.replaceChildren(...art(ART.companion(form, mood)).childNodes);
    }));
    const leave = async (button, to) => {
      A.sfx('tap');
      await celebrate();
      if (!root.isConnected) return;
      if (to.params) A.enterPlay(to.params, button); else A.go(to.view, to.land ? { land: to.land } : {});
    };
    const list = exits(mode, params, sum);
    const buttons = list.map((e, i) => h('button', { class: `adv-btn${i === 0 ? ' adv-btn--main' : ''}`, onclick: ev => leave(ev.currentTarget, e) }, e.text));
    const chestButton = chestReady ? h('button', { class: 'adv-btn adv-play-chest', onclick: e => leave(e.currentTarget, { params: { mode: 'chest', land, stage: params.stage } }) }, art(ART.chest(false)), h('span', {}, 'たからばこが 出たよ！ あけてみる')) : null;
    const missed = sum.items.missed.length;

    root.replaceChildren(
      h('div', { class: 'adv-play-finish' },
        h('div', { class: 'adv-play-scene', 'data-sky': skyOf(mode), 'data-cheer': Boolean(cheer), 'data-ribbon': Boolean(stars || stairs), 'data-finale': crown ? '1' : null }, backdrop(), beaten, crown && crown.node, stars, stairs ? stairs.node : hero, cheer),
        h('div', { class: 'adv-play-report' },
          h1, h('p', { class: 'adv-play-lead' }, rt(text, ['かんぺきだね', ...(tier ? [A.tiers[mode]] : [])])), meter,
          meter ? null : h('p', { class: 'adv-play-first' }, 'いっぱつ ', h('b', {}, String(sum.firstCount)), `/${sum.total}問`, sum.comboMax >= 3 ? h('span', {}, `さいこう ${sum.comboMax}コンボ`) : null),
          xp && xp.node,
          chestButton,
          sum.cleared || mode === 'review' ? null : lookBack(run, lookTitle),
          itemList(run, sum.items),
          questList(tally.quests || []),
          drill ? h('p', { class: 'adv-note' }, run.questions.length < REVIEW_QUESTIONS ? `${REVIEW_QUESTIONS}問 そろった リベンジを ぜんぶ いっぱつで とくと、けいけんちが もらえるよ。` : 'きょうの リベンジの けいけんちは、もう ぜんぶ もらったよ。') : null,
          missed && mode !== 'review' ? h('p', { class: 'adv-note' }, `まよった ${missed}問は、あした リベンジ できるよ。`) : null,
          h('div', { class: 'adv-play-go' }, list[0].sub ? h('p', { class: 'adv-play-next' }, rt(list[0].sub)) : null, buttons[0]),
          buttons.length > 1 ? h('div', { class: 'adv-play-exits' }, buttons.slice(1)) : null)));
    A.keys({ Enter: () => leave(buttons[0], list[0]) });
    window.scrollTo(0, 0);
    h1.focus({ preventScroll: true });
    A.say(`${title}。${text}。${stars ? `ほし ${sum.stars}こ。` : ''}いっぱつ ${sum.firstCount}問。${xp ? `けいけんち ${tally.xp}` : ''}`);

    /* 出す順: ★を1つずつ → 経験値の帯 → ごほうび */
    const at = (ms, fn) => { if (calm()) fn(); else A.after(ms, fn); };
    move(h1, RISE, { duration: 420 });
    if (!stairs) move(hero, [{ transform: 'translateY(60%) scale(.8)', opacity: 0 }, { transform: 'translateY(-8%) scale(1.05)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 600 });
    if (bright) A.sfx('win');
    let end = 700;
    if (stairs) end = stairs.leap(500) + 200;
    if (almost) {
      // はげましの ふきだし → できた分の丸が1つずつ入る → つぎの1つが さそう（CSS の動き）
      if (cheer) move(cheer, [{ transform: 'scale(.2) rotate(-12deg)', opacity: 0 }, { transform: 'scale(1.1) rotate(3deg)', opacity: 1, offset: 0.65 }, { transform: 'none' }], { duration: 480, delay: 420 });
      if (cheer) move(hero, [{ transform: 'none' }, { transform: 'scale(1.12,.84)', offset: 0.2 }, { transform: 'translateY(-26%) scale(.94,1.08)', offset: 0.5 }, { transform: 'scale(1.1,.88)', offset: 0.8 }, { transform: 'none' }], { duration: 620, delay: 900, fill: 'none' });
      for (const [i, pip] of [...meter.querySelectorAll('[data-is="on"]')].entries()) {
        move(pip, POP, { duration: 420, delay: end + i * 260 });
        at(end + i * 260 + 200, () => { A.sfx('star'); burstAt(pip, 'star', { count: 10 }); });
      }
      end += meter.children.length * 260;
    }
    for (let i = 0; i < sum.stars; i++) {
      at(end, () => {
        slots[i].replaceChildren(...art(ART.star(true)).childNodes);
        move(slots[i], [{ transform: 'scale(3.4) rotate(-50deg)', opacity: 0 }, { transform: 'scale(.8)', opacity: 1, offset: 0.6 }, { transform: 'scale(1.12)', offset: 0.8 }, { transform: 'none' }], { duration: 440 });
        A.sfx('star');
        A.after(calm() ? 0 : 240, () => burstAt(slots[i], 'star', { count: 14 + i * 8, power: 1 + i * 0.3 }));
      });
      end += 460;
    }
    if (mode === 'chest' && sum.cleared) {
      move(hero, [...SHAKE, ...SHAKE], { duration: 700, delay: 500, fill: 'none' });
      at(1250, () => {
        hero.replaceChildren(...art(ART.chest(true, 'ひらいた たからばこ')).childNodes);
        move(hero, SQUASH, { duration: 520 });
        A.sfx('chest');
        burstAt(hero, 'star', { count: 30, power: 1.8 });
        burstAt(hero, 'confetti', { count: 90 });
      });
      end = 1700;
    } else if (sum.cleared && !stairs) {
      at(end + 80, () => burstAt(hero, 'confetti', { count: sum.stars === 3 ? 110 : 60 }));
      if (crown) end = crown.play(end + 200); else if (tier) end = bigParty(root, beaten, end, styleOf(mode) === 'lives');
    }
    at(end + (xp ? xp.start(end) : 0), celebrate);
  }

  /* ---------- 始められない時 ---------- */
  function notice(root, { title, body }) {
    root.append(h('div', { class: 'adv-trouble' },
      art(ART.companion(A.summary().form, 'sleepy'), 'adv-trouble-art'), h('h1', {}, rt(title)), h('p', {}, body),
      h('button', { class: 'adv-btn adv-btn--main', onclick: () => A.go('home') }, 'ホームへ')));
  }

  A.view('play', {
    enter(root, params) {
      if (params.mode === 'trial' || A.tierOf(params.mode)) A.showTier(params.mode);   // 「ちずへ」「やめる」で、遊んでいた むずかしさの地図へ戻る
      let saved = resumable(params);
      if (saved && noRule(saved)) { A.session.clear(); saved = null; }   // 下の whyClosed が、新しく始める時と同じ知らせを出す
      if (params.resume && !saved) A.session.clear();   // 開けないやりかけは残さない（残すと、同じ行き先が開かないままになる）
      if (saved && !MODES.includes(saved.mode)) { notice(root, MODE_CLOSED(A.makeNames[saved.mode] || 'この あそび方').closed); return; }   // 神ハードの部品が読めない回など。やりかけは残し、読めた時に続きから
      if (saved && !hasKotowaza() && needsKotowaza(saved)) {
        // 再読み込みで戻った時は、やりかけを残して知らせる（データが読めたら続きから）。選び直して来た時は、できる物で新しく始める
        if (params.resume) { notice(root, KJ_CLOSED.closed); return; }
        saved = null;
      }
      const no = saved ? null : whyClosed(params);
      if (no) { notice(root, no.closed); return; }
      battle(root, saved || newBox(params), !saved);
    },
    leave() { live = null; unwatch(); }
  });

  /* ---------- 見本の場面 ---------- */
  // 本物と同じ「やりかけから続ける」道で出す。answers は、もう終わった問題の結果
  // cut は、今の問題を小さい素数から何回 割っておくか
  function demoPlay({ mode, land, stage, answers, ref, play, kira, ended, out, cut }) {
    const rng = C.makeRng(20261225), ctx = questionCtx(), params = { mode, land, stage };
    let run = C.startRun({ ...params, level: A.summary().level });
    for (const solvedBy of answers) run = C.runAnswer(C.runNextQuestion(run, rng, ctx), { solvedBy });
    if (ref) {
      const q = C.questionFromRef(ref, rng, ctx);
      run = { ...run, q, play: { ...(land === 'pf' ? C.pfStart(q) : { mistakes: 0 }), ...play }, kira: Boolean(kira), eased: false };
    } else {
      run = C.runNextQuestion(run, rng, ctx);
      for (let i = 0; i < cut; i++) run = { ...run, play: C.pfAct(run.q, run.play, { type: 'tap', p: C.smallestFactor(run.play.rem) }).st };
      if (play && run.q) run = { ...run, play: { ...run.play, ...play } };
      if (out) run = C.runAnswer({ ...run, play: { ...run.play, mistakes: C.missLimit(run) } }, { solvedBy: 'shown' });   // いのちが なくなった所
    }
    const gain = C.runSummary(run).xp.total;
    A.session.set({ runId: 'mihon', mode, params, run, seq: run.results.length, tally: { ...newTally(), ...(ended ? { xp: gain, gain, ended } : {}) } });
    A.go('play', { ...params, resume: true });
  }
  const F = 'first';
  // 上の遊び方が開いた記録。その国（省くと森）の それぞれを、その面まで クリアした形
  function openTiers(uraTop, oniTop, kamiTop = 0, lapTop = 0, zkamiTop = 0, land = 'pf') {
    for (const [mode, top] of [['ura', uraTop], ['oni', oniTop], ['kami', kamiTop], ['zkami', zkamiTop], ['lap2', lapTop]]) for (let stage = 1; stage <= top; stage++) A.commit({ type: 'runEnd', eid: `mihon:${mode}:${stage}`, mode, land, stage, cleared: true, stars: 3 - stage % 2, xp: { first: 0, retry: 0, bonus: 0, total: 0 }, firstCount: 0, comboMax: 0, ms: 60000 });
  }
  A.demoScene('map-ura', () => { openTiers(3, 1); A.showTier('ura'); A.go('map', { land: 'pf' }); });
  A.demoScene('map-oni', () => { openTiers(3, 1); A.showTier('oni'); A.go('map', { land: 'pf' }); });
  A.demoScene('battle-ura', () => demoPlay({ mode: 'ura', land: 'pf', stage: 3, answers: [F, F] }));
  A.demoScene('battle-oni', () => demoPlay({ mode: 'oni', land: 'pf', stage: 2, answers: [F, F], play: { mistakes: 1 } }));
  A.demoScene('boss-oni', () => demoPlay({ mode: 'oni', land: 'pf', stage: 8, answers: [F, F, F] }));
  const allFirst = rule => Array(C.stageRule(rule).total).fill(F);
  A.demoScene('result-ura', () => { openTiers(3, 0); demoPlay({ mode: 'ura', land: 'pf', stage: 3, answers: allFirst({ mode: 'ura', land: 'pf', stage: 3 }), ended: true }); });
  A.demoScene('result-oni', () => { openTiers(3, 2); demoPlay({ mode: 'oni', land: 'pf', stage: 2, answers: allFirst({ mode: 'oni', land: 'pf', stage: 2 }), ended: true }); });
  A.demoScene('result-oni-out', () => { openTiers(3, 1); demoPlay({ mode: 'oni', land: 'pf', stage: 2, answers: allFirst({ mode: 'oni', land: 'pf', stage: 2 }).slice(2), out: true, ended: true }); });
  /* 神ハードと 絶対神ハード。森の場面は そのままの名前、ほかの国は 後ろに国の鍵（例 battle-kami-mul） */
  for (const land of C.MODE_TABLE.kami.lands) {
    const scene = (name, fn) => A.demoScene(land === 'pf' ? name : `${name}-${land}`, fn), open = (...tops) => openTiers(...tops, land), toMap = tier => { A.showTier(tier); A.go('map', { land }); };
    const kamiRoom = stage => ({ mode: 'kami', land, stage });
    scene('map-kami', () => { open(3, 2, 3, 0, 0); toMap('kami'); });
    scene('intro-kami', () => { open(3, 2, 3, 0, 0); toMap('kami'); document.querySelector('.adv-square[data-stage="4"] button').click(); });
    scene('battle-kami', () => demoPlay({ ...kamiRoom(3), answers: [F, F], play: { built: [2, 5, 7] } }));
    scene('battle-kami-miss', () => {
      demoPlay({ ...kamiRoom(1), answers: [F], play: { built: [2, 2, 3, 13] } });
      delete live.panel.closest('.adv-view').dataset.hold;   // 見本は待たずに押す
      live.panel.querySelector('.adv-play-send').click();
    });
    scene('result-kami', () => { open(3, 2, 3, 0, 0); demoPlay({ ...kamiRoom(3), answers: allFirst(kamiRoom(3)), ended: true }); });
    scene('result-kami-out', () => { open(3, 2, 3, 0, 0); demoPlay({ ...kamiRoom(4), answers: allFirst(kamiRoom(4)).slice(2), out: true, ended: true }); });
    scene('clear-kami-8', () => { open(3, 2, 8, 0, 0); demoPlay({ ...kamiRoom(8), answers: allFirst(kamiRoom(8)), ended: true }); });
    /* 絶対神ハード */
    const zkamiRoom = stage => ({ mode: 'zkami', land, stage }), openTop = top => open(3, 2, 2, 0, top);
    const zkamiMap = top => { openTop(top); toMap('zkami'); };
    scene('map-zkami', () => zkamiMap(3));
    scene('intro-zkami', () => { zkamiMap(5); document.querySelector('.adv-square[data-stage="6"] button').click(); });
    scene('battle-zkami', () => demoPlay({ ...zkamiRoom(3), answers: [F, F], play: { built: [2, 5, 7] } }));
    scene('battle-zkami-how', () => { demoPlay({ ...zkamiRoom(3), answers: [F, F], play: { built: [2, 5, 7] } }); live.panel.closest('.adv-view').querySelector('.adv-play-help').click(); });
    scene('result-zkami', () => { openTop(3); demoPlay({ ...zkamiRoom(3), answers: allFirst(zkamiRoom(3)), ended: true }); });
    scene('result-zkami-out', () => { openTop(3); demoPlay({ ...zkamiRoom(4), answers: allFirst(zkamiRoom(4)).slice(2), out: true, ended: true }); });
    scene('clear-zkami-8', () => { openTop(8); demoPlay({ ...zkamiRoom(8), answers: allFirst(zkamiRoom(8)), ended: true }); });
  }
  /* 裏（ハード） */
  const lapRoom = (stage, land = 'pf') => ({ mode: 'lap2', land, stage });
  const lapMap = top => { openTiers(3, 2, 1, top); A.showTier('lap2'); A.go('map', { land: 'pf' }); };
  A.demoScene('map-lap2', () => lapMap(1));
  A.demoScene('intro-lap2', () => { lapMap(6); document.querySelector('.adv-square[data-stage="7"] button').click(); });
  A.demoScene('battle-lap2', () => demoPlay({ ...lapRoom(2), answers: [F, F], cut: 2 }));
  A.demoScene('battle-lap2-nolist', () => demoPlay({ ...lapRoom(5), answers: [F, F, F], cut: 2 }));
  A.demoScene('battle-lap2-mul', () => demoPlay({ ...lapRoom(3, 'mul'), answers: [F], play: { mistakes: 1 } }));
  A.demoScene('boss-lap2', () => demoPlay({ ...lapRoom(8), answers: [F, 'shown', F], cut: 1 }));
  A.demoScene('result-lap2', () => demoPlay({ ...lapRoom(5), answers: allFirst(lapRoom(5)), ended: true }));
  A.demoScene('result-lap2-out', () => demoPlay({ ...lapRoom(7), answers: [F, F, 'shown', F, 'shown', 'shown'], ended: true }));
  A.demoScene('battle-pf', () => demoPlay({ mode: 'stage', land: 'pf', stage: 2, answers: [F, F, F], ref: { land: 'pf', d: 2, n: 60 } }));
  A.demoScene('battle-mul', () => demoPlay({ mode: 'stage', land: 'mul', stage: 3, answers: [F, 'retry'] }));
  A.demoScene('battle-dl', () => demoPlay({ mode: 'stage', land: 'dl', stage: 3, answers: [F, F] }));
  A.demoScene('battle-kj', () => demoPlay({ mode: 'stage', land: 'kj', stage: 2, answers: [F, F, 'retry'] }));
  A.demoScene('boss', () => demoPlay({ mode: 'stage', land: 'pf', stage: 8, answers: [F, 'shown', F, F, F], ref: { land: 'pf', d: 8, n: 2310 } }));
  A.demoScene('explain', () => {
    demoPlay({ mode: 'stage', land: 'pf', stage: 3, answers: [F, F], ref: { land: 'pf', d: 3, n: 84 }, play: { mistakes: 2 } });
    delete live.panel.closest('.adv-view').dataset.hold;   // 見本は待たずに押す
    live.panel.querySelector('[aria-label="11で わる"]').click();   // 3回目のまちがいから、本物の道で解き方を出す
  });
  A.demoScene('result', use => {
    use({ ...A.state(), xp: C.totalForLevel(21) - 9 });
    demoPlay({ mode: 'stage', land: 'pf', stage: 6, answers: Array(C.RULES.STAGE_QUESTIONS.pf).fill(F), ended: true });
  });
  A.demoScene('chest', () => demoPlay({ mode: 'chest', land: 'pf', stage: 1, answers: [F], ended: true }));
})();
