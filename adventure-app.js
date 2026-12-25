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
//     play のパラメータ: {mode:'stage'|'trial'|'chest', land, stage} ／ {mode:'tower', floor} ／ {mode:'review'}
//     再読み込みで戻った時は {...session の params, mode, resume:true}。続きは session.get() から読む
// state() ／ summary()                         今の記録 ／ ADV_STATE.summary の値（どちらも書き換えない）
// commit(ev) → rewards の配列                  保存へ渡す。eid を省くと殻が付ける（answer・runEnd など2度入っては困る物は自分で付ける）。
//     書けない時の帯も殻が出す。ほかのまどで記録が入れ替わっていた時（conflict）は [] を返し、すぐ後にホームへ移る。
//     settings の出来事なら、テーマ・動き・音へすぐ反映する
// session.get()・set(obj)・clear()             やりかけ。戦いは {runId, mode, params, run, seq}、素数スピードの対戦中は {mode:'speed', rival}。
//     再読み込みで play へ戻すのは mode が stage・trial・tower・review・chest の時だけ。speed の時は speed の画面へ戻す
//     （「ちゅうだん しました」を出して clear するのは speed の画面）
// h(tag, attrs, …子) → 要素                    子の文字は textContent で入る。attrs は class・id・aria-…・data-…・disabled など。
//     onclick など on… は関数だけ。vars:{'--adv-x': 1} で CSS の変数。true は属性だけ付ける、false・null は付けない
// art(svg文字列) → 要素                        ADV_ART が返した絵だけを入れる（外から来た文字を渡さない）。大きさは class で決める
// rivalArt(i, mood, label) → svg文字列         ライバルの番号は 0〜7（中で +1 する）。art(rivalArt(0)) と使う
// fx                                           ADV_FX（無い時は何もしない代わり）。粒の色は burst(kind, x, y, {colors})
// sfx(name, arg)                               音を1つ
// say(文)                                      画面に出さずに読み上げだけ（正誤など）
// toast(文)                                    下に数秒出る知らせ（読み上げもされる）
// ask({title, body, ok, cancel}) → Promise<bool>   確かめの窓。画面が変わると false で終わる
// after(ms, fn)・every(ms, fn) → 止める関数    今の画面に結び付き、離れると止まる。画面の中で setTimeout・setInterval を直接使わない
// keys({Enter: fn, a: fn, '1': fn}) → 外す関数  英字は大小を区別しない・全角の英数字も受ける。押しっぱなし・入力欄の中・窓や
//     ごほうびが出ている間は呼ばれない。ボタンにフォーカスがある時の Enter と空白は、そのボタンを押す方が優先
// motion() → 'full'|'reduced'                  設定・端末・見本の still をまとめた答え。粒は fx が自分で控える
// celebrate(rewards) → Promise                 commit が返した物をそのまま渡す。小さい物は下の帯、大きい物は画面いっぱいで順に見せる。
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
  const hasKotowaza = () => typeof KOTOWAZA !== 'undefined';   // const なので window には付かない

  const VIEW_LABELS = {
    home: 'ホーム', map: '国の地図', play: 'ぼうけん', zukan: 'ずかん', tower: 'むげんの塔', speed: '素数スピード',
    settings: 'せってい', parent: 'おうちの方へ', onboard: 'はじめての案内'
  };
  const RUN_MODES = ['stage', 'trial', 'tower', 'review', 'chest'];
  const LANDS = {
    pf: { name: '素因数の森', about: '数の生き物を 素数で わろう' },
    mul: { name: 'かけ算の峠', about: '2けたの かけ算を のぼろう' },
    dl: { name: '分配の塔', about: 'まとめて かける わざを みがこう' },
    kj: { name: 'ことわざの里', about: 'むかしからの ことばを あつめよう' }
  };
  const LAND_KEYS = Object.keys(LANDS);
  const STAGES = [1, 2, 3, 4, 5, 6, 7, 8];
  const BOSS = 8;
  const NAME_MAX = 12;
  const NO_NAME = 'ななしの たびびと';
  const VOLUME = { off: 0, low: 0.4, mid: 1 };

  const el = id => doc.getElementById(id);
  const main = el('adv-main'), over = el('adv-over');
  const pick = list => list[Math.floor(Math.random() * list.length)];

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
    const answer = (daysAgo, land, d, solvedBy, xp, combo) => {
      const q = CORE.genQuestion(land, d, rng, ctx);
      put(daysAgo, {
        type: 'answer', mode: 'stage', land, d, solvedBy, xp, combo, q: CORE.questionRef(q),
        primes: q.factors || [], kira: false, card: q.t,
        marks: { horn: q.n % 2 === 0, tail: q.n % 3 === 0, spot: q.n % 5 === 0 }
      });
    };
    const clear = (daysAgo, land, stage, stars) => put(daysAgo, {
      type: 'runEnd', mode: 'stage', land, stage, cleared: true, stars, bonusXp: 20 + 10 * stage, comboMax: stars * 2, ms: 190000
    });
    put(39, { type: 'profile', name: 'ほしぞらをあるくたびびと', onboarded: true });
    const trip = [
      [13, 'pf', 1, 3], [12, 'pf', 2, 3], [11, 'mul', 1, 2], [10, 'pf', 3, 1], [9, 'mul', 2, 3], [7, 'dl', 1, 2], [6, 'pf', 4, 2],
      [5, 'mul', 3, 1], [4, 'dl', 2, 3], [3, 'pf', 5, 3], [2, 'mul', 4, 2], [1, 'pf', 6, 1]
    ];
    for (const [daysAgo, land, stage, stars] of trip) {
      for (let i = 0; i < 6; i++) answer(daysAgo, land, stage, i < stars * 2 ? 'first' : i % 2 ? 'retry' : 'shown', 45, i);
      clear(daysAgo, land, stage, stars);
    }
    if (hasKotowaza()) for (let i = 0; i < 5; i++) answer(2, 'kj', 1, i ? 'first' : 'shown', 20, i);
    put(1, { type: 'runEnd', mode: 'trial', land: 'kj', stage: 3, cleared: true, stars: 0, bonusXp: 0, comboMax: 3, ms: 60000 });
    put(1, { type: 'speedEnd', mode: 'vs', rival: 0, shards: 10, won: true, stars: 2, ms: 52000 });
    for (let i = 0; i < 4; i++) answer(0, 'pf', 6, i ? 'first' : 'retry', 32, i);
    clear(0, 'mul', 5, 2);
    // レベル20のとちゅうになるまで足す
    const goal = CORE.totalForLevel(20) + 268;
    while (s.xp < goal) answer(1, 'mul', 4, 'first', Math.min(1500, goal - s.xp), 1);
    return s;
  }
  function useDemo(state) {
    STORE.replace(state, clock(), 'import');
    applySettings();
  }

  /* ---------- 設定をこの画面へ当てる ---------- */
  const state = () => STORE.get();
  const summary = () => STATE.summary(state(), clock());
  const settings = () => (STORE && STORE.get() ? STORE.get().settings : { sound: 'mid', motion: 'full', sky: 'auto', breakMin: 0 });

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
  // 上の帯。key が同じ物は1つだけ。actions は [{text, run}]
  function band(key, text, actions) {
    if (bands.has(key)) return;
    const box = h('div', { class: 'adv-band', role: 'status' },
      h('p', {}, text),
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
      box.append(...build(close));
      box.addEventListener('cancel', e => { e.preventDefault(); close(null); });
      box.addEventListener('click', e => { if (e.target === box) close(null); });   // 窓の外を押したら閉じる
      doc.body.append(box);
      box.showModal();
    });
  }
  function ask({ title, body, ok, cancel }) {
    return openDialog('adv-dialog--ask', close => [
      h('h2', { id: 'adv-dialog-title' }, title),
      body ? h('p', {}, body) : null,
      h('div', { class: 'adv-dialog-acts' },
        h('button', { class: 'adv-btn', onclick: () => close(false) }, cancel || 'やめる'),
        h('button', { class: 'adv-btn adv-btn--main', onclick: () => close(true) }, ok || 'はい'))
    ].filter(Boolean)).then(Boolean);
  }

  /* ---------- 画面に結び付くタイマーとキー ---------- */
  let scope = null;   // {timers: 止める関数の集まり, keys: [Map…]}
  const newScope = () => ({ timers: new Set(), keys: [] });
  function endScope() {
    if (scope) for (const stop of [...scope.timers]) stop();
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
  function onKey(e) {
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
  let leavingPlay = false;  // 「やめる」と答えた後の「戻る」は、もう確かめない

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
    const box = h('section', { class: 'adv-view', 'data-view': name });
    doc.documentElement.dataset.view = name;
    current = { name, params, root: box };
    main.replaceChildren(box);
    root.scrollTo(0, 0);
    draw(box, params);
    focusView(box, label);
  }
  function show(name, params) {
    try {
      mount(name, params, views.get(name).enter, VIEW_LABELS[name]);
    } catch (e) {
      reportError(e);
      if (name !== 'home') { show('home', {}); return; }
    }
    if (current && VIEW_LABELS[current.name]) STORE.viewName.set(current.name);
  }

  const entry = (name, params) => ({ adv: true, name, params });
  function keepScroll() {
    if (root.history.state && root.history.state.adv) root.history.replaceState({ ...root.history.state, scroll: root.scrollY }, '');
  }
  function go(name, params) {
    const to = VIEW_LABELS[name] ? name : 'home';
    const p = params || {};
    if (!views.has(to)) {
      toast(`「${VIEW_LABELS[to]}」は じゅんび中だよ。もうすこし まってね`);
      return false;
    }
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
    if (to === 'play') openIris();
    return true;
  }
  async function showLimit() {
    const see = await ask({
      title: 'きょうは ここまで。また あした', body: 'きょうの ぼうけんは おしまい。あつめた物は ずかんで 見られるよ。',
      ok: 'ずかんを 見る', cancel: 'とじる'
    });
    if (see) go('zukan');
  }
  async function onBack(e) {
    const to = e.state;
    if (!to || !to.adv || !current) return;
    const run = STORE.session.get();
    if (current.name === 'play' && run && RUN_MODES.includes(run.mode) && !leavingPlay) {
      root.history.pushState(entry('play', current.params), '');   // 答えが出るまで、戦いの画面にとどまる
      const quit = await ask({
        title: 'ぼうけんを ここで やめる？', body: 'ここまでの けいけんちは のこるよ。', ok: 'やめる', cancel: 'つづける'
      });
      if (!quit || !current || current.name !== 'play') return;
      STORE.session.clear();
      leavingPlay = true;
      root.history.back();
      return;
    }
    leavingPlay = false;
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
  // 押した所から円が広がって、戦いへ入る
  async function depart({ x, y }, params) {
    if (iris) return;   // 二度押し
    if (!views.has('play') || (params.mode !== 'chest' && summary().limitReached)) { go('play', params); return; }
    const before = current;
    sfx('go');
    await closeIris(x, y, params.land || 'dl');
    if (current === before) go('play', params);
    openIris();
  }

  /* ---------- 保存 ---------- */
  let eidNo = 0;
  const newEid = type => `${type}:${clock().toString(36)}:${Math.random().toString(36).slice(2, 8)}:${(eidNo += 1)}`;
  function toHomeSoon() {
    // 呼んだ画面の処理が終わってから移る（その画面のタイマーも、移る時にまとめて止まる）
    root.setTimeout(() => { STORE.session.clear(); go('home'); }, 0);
  }
  const PROBLEMS = {
    full: () => band('save', 'いま きろくを ほぞん できないみたい。このまま あそべるけれど、とじると きょうの分が 消えるかも'),
    newer: () => band('save', 'あたらしい 版の きろくが あるよ。このアプリを 新しく してください', [{ text: 'もういちど ひらく', run: reopen }]),
    gone: () => band('save', 'ほぞんしてあった きろくが 見つからないよ。いまの きろくを もういちど 書けるよ', [{ text: 'いまの きろくを 書く', run: writeAgain }]),
    conflict: () => {
      band('conflict', 'ほかの まどで きろくが 入れかわったから、読み直したよ');
      toHomeSoon();
    }
  };
  function writeAgain() {
    unband('save');
    if (STORE.replace(state(), clock(), 'restore').ok) toast('きろくを 書いたよ');
    else PROBLEMS.full();
  }
  function commit(ev) {
    const r = STORE.commit({ ...ev, eid: ev.eid || newEid(ev.type) }, clock());
    if (r.problem) PROBLEMS[r.problem]();
    else unband('save');
    if (ev.type === 'settings') applySettings();
    return r.problem === 'conflict' ? [] : r.rewards;
  }
  function onOtherTab(e) {
    if (demo || !current || !state()) return;
    const r = STORE.externalChange(e.key);
    if (r.problem) PROBLEMS[r.problem]();
    if (r.changed && !r.problem) { applySettings(); redraw(); }
  }
  // 見ている物だけの画面を、今の記録で描き直す（フォーカスと読み上げは動かさない）
  function redraw() {
    if (!current || !['home', 'map'].includes(current.name) || closeDialog || celebration) return;
    const { name, params, root: box } = current;
    endScope();
    box.replaceChildren();
    views.get(name).enter(box, params);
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

  // ことわざのデータが読めない時は里を飛ばす。ほかの選び方は ADV_STATE の答えのまま
  function nextStop(s, sum) {
    if (sum.next.land !== 'kj' || hasKotowaza()) return sum.next;
    const left = LAND_KEYS.filter(l => l !== 'kj' && s.lands[l].stages[s.lands[l].open].clears === 0).sort((a, b) => s.lands[a].open - s.lands[b].open);
    return left.length ? { kind: 'stage', land: left[0], stage: s.lands[left[0]].open } : { kind: 'tower', floor: s.tower.floor };
  }
  const stageName = stage => (stage === BOSS ? 'ボス' : `ステージ${stage}`);
  const nextText = next => (next.kind === 'tower' ? `むげんの塔 ${next.floor}階へ` : `${LANDS[next.land].name} ${stageName(next.stage)}へ`);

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

  function world(sum) {
    const phase = skyPhase();
    const hour = new Date(clock()).getHours();
    const sleepy = phase === 'yoru' && (hour >= 21 || hour < 5);
    return h('div', { class: 'adv-world', 'data-sky': phase },
      h('div', { class: 'adv-light', 'aria-hidden': 'true' }),
      phase === 'yoru' ? h('div', { class: 'adv-stars', 'aria-hidden': 'true' }) : null,
      [1, 2, 3].map(i => art(CLOUD, 'adv-cloud adv-cloud' + i)),
      art(HILLS, 'adv-hills'),
      LAND_KEYS.map(l => art(PLACE[l], 'adv-place adv-place--' + l)),
      buddy(sum.form, sleepy ? 'sleepy' : 'idle'));
  }
  function playHomeAir() {
    const season = fx.ambientForDate(new Date(clock()));
    fx.ambient((skyPhase() === 'yoru' ? ['stars', 'shooting', season] : [season]).filter(Boolean));
  }

  function landRow(s, land) {
    const stages = STAGES.map(i => s.lands[land].stages[i]);
    const cleared = stages.filter(x => x.clears > 0).length, stars = stages.reduce((n, x) => n + x.stars, 0);
    const closed = land === 'kj' && !hasKotowaza();
    return h('li', { 'data-land': land }, h('button', {
      class: 'adv-land', 'aria-disabled': closed ? 'true' : null,
      onclick: () => { sfx('tap'); if (closed) toast('ことわざの データが 読みこめなかったよ。ひらき直すと 入れるかも'); else go('map', { land }); }
    },
      art(ART.landEmblem(land), 'adv-land-mark'),
      h('span', { class: 'adv-land-name' }, LANDS[land].name),
      h('span', { class: 'adv-land-count' }, closed ? 'いまは おやすみ' : `${cleared}/8 クリア`),
      h('span', { class: 'adv-land-road', 'aria-hidden': 'true' }, stages.map((x, i) => h('i', { 'data-on': x.clears > 0 ? '1' : null, 'data-boss': i === BOSS - 1 ? '1' : null }))),
      h('span', { class: 'adv-land-stars' }, art(ART.star(stars > 0, 'ほし'), 'adv-inline'), `${stars}`)));
  }

  function questNote(sum) {
    return h('section', { class: 'adv-quests', 'aria-labelledby': 'adv-quests-title' },
      h('h2', { id: 'adv-quests-title' }, sum.questAll ? 'きょうの クエスト ぜんぶ できた！' : 'きょうの クエスト'),
      h('ul', {}, sum.quests.map(q => h('li', { 'data-done': q.done ? '1' : null },
        h('span', { class: 'adv-quest-text' }, q.text),
        h('span', { class: 'adv-quest-count' }, q.done ? 'できた！' : `${q.progress}/${q.goal}`),
        h('span', { class: 'adv-quest-bar', 'aria-hidden': 'true' }, h('span', { vars: { '--adv-v': q.done ? 1 : q.progress / q.goal } }))))));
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
      onclick: () => { sfx('tap'); if (lock) toast(`「${name}」は Lv${lock}で ひらくよ`); else run(); }
    },
      art(lock ? ART.lockIcon() : picture, 'adv-row-mark'),
      h('span', { class: 'adv-row-name' }, name),
      h('span', { class: 'adv-row-sub' }, lock ? `Lv${lock}で ひらくよ` : sub),
      badge ? h('span', { class: 'adv-row-badge' }, badge) : null));
  }

  view('home', {
    enter(box) {
      const s = state(), sum = summary(), next = nextStop(s, sum);
      const lockOf = what => (sum.unlocks[what] ? 0 : CORE.UNLOCK_LEVEL[what]);
      const beaten = sum.rivalsOpen.lastIndexOf(true);
      const start = next.kind === 'tower' ? { mode: 'tower', floor: next.floor } : { mode: 'stage', land: next.land, stage: next.stage };
      box.append(
        world(sum),
        h('div', { class: 'adv-page adv-home' },
          h('div', { class: 'adv-status' },
            art(ART.titleBadge(sum.title.no), 'adv-status-badge'),
            h('div', { class: 'adv-status-who' },
              h('h1', {}, s.name || NO_NAME),
              h('p', { class: 'adv-status-title' }, `${sum.title.name}・${sum.rank}`)),
            h('p', { class: 'adv-status-level' }, 'Lv', h('b', {}, String(sum.level))),
            h('div', { class: 'adv-status-xp' }, xpBar(sum))),
          h('div', { class: 'adv-start', 'data-land': next.land || 'dl' },
            h('button', { class: 'adv-btn adv-btn--main adv-btn--start', 'aria-describedby': 'adv-next', onclick: e => depart(centerOf(e.currentTarget), start) }, 'ぼうけんに出る'),
            h('p', { id: 'adv-next' }, nextText(next))),
          h('div', { class: 'adv-home-cols' },
            h('div', { class: 'adv-home-main' },
              h('h2', { class: 'adv-h2' }, '4つの 国'),
              h('ul', { class: 'adv-lands' }, LAND_KEYS.map(l => landRow(s, l)))),
            h('div', { class: 'adv-home-side' }, questNote(sum), streakLine(sum))),
          h('h2', { class: 'adv-h2' }, 'うでだめし'),
          h('ul', { class: 'adv-rows' },
            sum.reviewDue ? placeRow({ name: 'リベンジ', sub: 'まえに まよった 問題に もういちど', badge: `${sum.reviewDue}問`, picture: ART.medal('gold'), run: () => go('play', { mode: 'review' }) }) : null,
            placeRow({ name: '素数スピード', sub: `${ART.RIVALS[Math.max(0, beaten)].name}と きょうそう`, lock: lockOf('speed'), picture: rivalArt(Math.max(0, beaten)), run: () => go('speed') }),
            placeRow({ name: 'ちからだめし', sub: 'とじている マスへ とびこそう', lock: lockOf('trial'), picture: ART.star(true), run: () => go('map', { land: next.land || s.last.land, trial: true }) }),
            placeRow({ name: 'むげんの塔', sub: sum.unlocks.tower ? `いま ${s.tower.floor}階` : '', lock: lockOf('tower'), picture: PLACE.dl, run: () => go('tower') })),
          h('nav', { class: 'adv-shelf', 'aria-label': 'ずかんと せってい' },
            h('button', { class: 'adv-btn', onclick: () => { sfx('tap'); go('zukan'); } }, 'ずかん'),
            h('button', { class: 'adv-btn', onclick: () => { sfx('tap'); go('settings'); } }, 'せってい'))));
      playHomeAir();
    }
  });

  /* ---------- 国の地図 ---------- */
  const FORMS = { m2t: 'いみ → ことわざ', t2m: 'ことわざ → いみ', blank: 'れい文の 穴うめ', sim: 'にた いみ', opp: 'はんたいの いみ' };
  // どんな問題かは、core に作らせた1問から言う（段の決まりをここに写さない）
  function stageAbout(land, stage) {
    const boss = stage === BOSS;
    const d = boss ? BOSS - 1 : stage;
    const ctx = { kotowaza: hasKotowaza() ? KOTOWAZA : [], recent: [] };
    const samples = Array.from({ length: land === 'kj' ? 24 : 1 }, (_, i) => CORE.genQuestion(land, d, CORE.makeRng(100 * d + i), ctx));
    const lines = {
      pf: () => `${CORE.pfKeysFor(d).join('・')} の 素数を つかうよ`,
      mul: () => `れい  ${samples[0].prompt}`,
      dl: () => `れい  ${samples[0].prompt}`,
      kj: () => [...new Set(samples.map(q => FORMS[q.form]))].join('・')
    };
    return { boss, line: lines[land]() };
  }
  const stageTotal = (land, stage) => CORE.runSummary(CORE.startRun({ mode: 'stage', land, stage, rating: state().rating })).total;
  const starRow = n => h('span', { class: 'adv-stars3', role: 'img', 'aria-label': `ほし ${n}こ` }, [1, 2, 3].map(i => art(ART.star(i <= n))));

  function stageSheet(land, stage) {
    const info = state().lands[land], mine = info.stages[stage], sum = summary();
    const { boss, line } = stageAbout(land, stage);
    const locked = stage > info.open, canTry = sum.unlocks.trial;
    return openDialog('adv-dialog--stage', close => {
      // 窓はいちばん前の層に出るので、先に閉じてから円を広げる
      const begin = (e, params) => { const from = centerOf(e.currentTarget); close(null); depart(from, params); };
      const title = boss ? `${LANDS[land].name}の ボス` : `ステージ${stage}`;
      const parts = [h('h2', { id: 'adv-dialog-title' }, title)];
      if (locked) {
        parts.push(h('p', {}, line), h('p', {}, canTry
          ? 'ちからだめしは 3問。ぜんぶ いっぱつで とけたら、ここへ とびこせるよ。'
          : `まえの マスを クリアすると ひらくよ。Lv${CORE.UNLOCK_LEVEL.trial}に なると、ちからだめしで とびこせるように なるよ。`));
      } else {
        parts.push(starRow(mine.stars), h('p', { class: 'adv-sheet-line' }, line),
          h('p', {}, `ぜんぶで ${stageTotal(land, stage)}問${boss ? '・まもり 3まい' : ''}`));
        if (mine.stars === 3) parts.push(h('p', { class: 'adv-note' }, '★3を 取った 後は、けいけんちは はんぶん'));
      }
      parts.push(h('div', { class: 'adv-dialog-acts' },
        h('button', { class: 'adv-btn', onclick: () => close(null) }, 'とじる'),
        !locked && mine.chest === 'ready' ? h('button', { class: 'adv-btn', onclick: e => begin(e, { mode: 'chest', land, stage }) }, 'たからばこ') : null,
        locked ? (canTry ? h('button', { class: 'adv-btn adv-btn--main', onclick: e => begin(e, { mode: 'trial', land, stage }) }, 'ちからだめし') : null)
          : h('button', { class: 'adv-btn adv-btn--main', onclick: e => begin(e, { mode: 'stage', land, stage }) }, 'はじめる')));
      return parts;
    });
  }

  function mapSquare(land, stage, here, form) {
    const info = state().lands[land], mine = info.stages[stage], locked = stage > info.open, boss = stage === BOSS;
    const words = [here ? `いまここ ${boss ? 'ボス' : stage}` : '', boss ? 'ボス' : `ステージ${stage}`, locked ? 'まだ とじている' : mine.clears ? `クリア ほし${mine.stars}こ` : 'まだ クリアしていない',
      mine.chest === 'ready' ? 'たからばこ あり' : ''].filter(Boolean);
    return h('li', { class: 'adv-square', 'data-stage': stage }, h('button', {
      class: 'adv-square-btn', 'aria-label': words.join('、'), 'data-state': locked ? 'locked' : mine.clears ? 'done' : 'open', 'data-boss': boss ? '1' : null,
      onclick: () => { sfx('tap'); stageSheet(land, stage); }
    },
      here ? h('span', { class: 'adv-here' }, h('span', { class: 'adv-here-text' }, 'いまここ'), h('span', { class: 'adv-here-buddy' }, art(ART.companion(form, 'happy')))) : null,
      boss ? art(ART.boss(land, mine.clears ? 'happy' : 'idle'), 'adv-square-boss') : null,
      h('span', { class: 'adv-disc' }, locked ? art(ART.lockIcon()) : boss ? 'ボス' : String(stage)),
      mine.chest === 'ready' ? art(ART.chest(false), 'adv-square-chest') : null,
      locked ? h('span', { class: 'adv-square-no' }, boss ? 'ボス' : String(stage)) : starRow(mine.stars)));
  }

  view('map', {
    enter(box, params) {
      const s = state(), sum = summary();
      const wanted = LANDS[params.land] ? params.land : s.last.land;
      const land = wanted === 'kj' && !hasKotowaza() ? 'pf' : wanted;
      const stars = STAGES.reduce((n, i) => n + s.lands[land].stages[i].stars, 0);
      box.dataset.land = land;
      box.append(
        h('header', { class: 'adv-head' },
          h('button', { class: 'adv-btn adv-btn--back', onclick: () => { sfx('tap'); go('home'); } }, 'ホーム'),
          h('h1', {}, LANDS[land].name),
          h('p', { class: 'adv-head-stars' }, art(ART.star(true, 'ほし'), 'adv-inline'), `${stars}/24`),
          h('p', { class: 'adv-map-about' }, params.trial ? 'とじている マスを おすと、ちからだめしが できるよ' : LANDS[land].about)),
        h('div', { class: 'adv-vista', 'data-sky': skyPhase(), 'aria-hidden': 'true' },
          art(CLOUD, 'adv-cloud adv-cloud1'), art(CLOUD, 'adv-cloud adv-cloud2'),
          [1, 2, 3, 4, 5].map(i => art(PLACE[land], 'adv-vista-place adv-vista' + i))),
        h('div', { class: 'adv-ground' },
          h('div', { class: 'adv-board' },
            art('<svg viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="adv-road-edge" d="M50 250H250C292 250 292 150 250 150H50C8 150 8 50 50 50H200"/><path class="adv-road" d="M50 250H250C292 250 292 150 250 150H50C8 150 8 50 50 50H200"/><path class="adv-road-dash" d="M50 250H250C292 250 292 150 250 150H50C8 150 8 50 50 50H200"/></svg>', 'adv-board-road'),
            h('ol', {}, STAGES.map(i => mapSquare(land, i, i === s.lands[land].open, sum.form)))),
          h('nav', { class: 'adv-others', 'aria-label': 'ほかの 国' },
            LAND_KEYS.filter(l => l !== land && (l !== 'kj' || hasKotowaza())).map(l => h('button', { class: 'adv-other', 'aria-label': `${LANDS[l].name}へ`, onclick: () => { sfx('tap'); go('map', { land: l }); } }, art(ART.landEmblem(l)), h('span', {}, LANDS[l].name.slice(-1)))))));
      if (motion() === 'full') box.querySelectorAll('.adv-square').forEach((sq, i) =>
        sq.animate([{ transform: 'translateY(-26px) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 60 * i, easing: 'cubic-bezier(.2,1.5,.4,1)', fill: 'backwards' }));
    }
  });

  /* ---------- はじめての案内 ---------- */
  function cardEgg() {
    let taps = 0;
    const egg = h('button', { class: 'adv-buddy adv-buddy--egg', 'aria-label': 'たまごを つつく', onclick: knock }, h('span', { class: 'adv-buddy-body' }, art(ART.companion(1, 'idle'))));
    const words = h('p', { class: 'adv-card-hint', role: 'status' }, 'つついてみよう');
    function knock() {
      taps += 1;
      sfx(taps < 3 ? 'hit' : 'levelup');
      const body = egg.firstChild, c = centerOf(egg);
      if (motion() === 'full') body.animate([{ transform: 'none' }, { transform: `rotate(${taps % 2 ? -14 : 14}deg)`, offset: 0.25 }, { transform: `rotate(${taps % 2 ? 10 : -10}deg)`, offset: 0.55 }, { transform: 'none' }], { duration: 480 });
      if (taps < 3) { fx.burst('sparkle', c.x, c.y, { count: 8 }); words.textContent = taps === 1 ? 'あれ？ なにか いるみたい' : 'もう すこし！'; return; }
      body.firstChild.replaceWith(art(ART.companion(1, taps % 2 ? 'trick' : 'happy')));
      fx.burst(taps === 3 ? 'confetti' : 'star', c.x, c.top + 20);
      words.textContent = 'こんにちは！ これから いっしょに そだつよ';
    }
    return [h('div', { class: 'adv-card-stage' }, egg), words, h('h1', {}, 'ふしぎな たまごを 見つけた'), h('p', {}, 'きみの 相棒だよ。いっしょに 4つの国を ぼうけんしよう。')];
  }
  function cardSplit() {
    const q = { n: 12, keys: [2, 3] };
    let st = CORE.pfStart(q);
    const picture = h('div', { class: 'adv-card-stage' });
    const words = h('p', { class: 'adv-card-hint', role: 'status' }, '12 を わってみよう');
    const draw = mood => picture.replaceChildren(h('span', { class: 'adv-buddy-body adv-card-creature' }, art(ART.creature({ n: st.rem, seed: 12, land: 'pf', mood, showNumber: true, label: `${st.rem} の 生き物` }))));
    const keysRow = h('div', { class: 'adv-card-keys' }, q.keys.map(p => h('button', { class: 'adv-btn adv-key', 'aria-label': `${p}で わる`, onclick: () => hit(p) }, art(ART.shard(p)))));
    function hit(p) {
      if (st.rem === 1) { st = CORE.pfStart(q); draw('idle'); words.textContent = '12 を わってみよう'; return; }
      const before = st.rem, r = CORE.pfAct(q, st, { type: 'tap', p });
      st = r.st;
      if (r.result === 'miss') { sfx('miss'); words.textContent = `${before} は ${p}では ぴったり われないね。もう1つの かけらで どうかな`; return; }
      draw(st.rem === 1 ? 'happy' : 'hit');
      const c = centerOf(picture);
      sfx(st.rem === 1 ? 'win' : 'shard');
      fx.burst(st.rem === 1 ? 'firework' : 'shards', c.x, c.y);
      if (motion() === 'full') picture.firstChild.animate([{ transform: 'scale(1.25,.7)' }, { transform: 'scale(.9,1.12)', offset: 0.5 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
      words.textContent = st.rem === 1 ? 'やった！ 12＝2×2×3 だったんだ' : `${before}÷${p}＝${st.rem}。小さく なったよ`;
      if (st.rem > 1) after(520, () => { if (st.rem > 1) draw('idle'); });
    }
    draw('idle');
    return [picture, words, keysRow, h('h1', {}, '数の 生き物は わって たおす'), h('p', {}, 'つのの ある子は 2で、しっぽの ある子は 3で われるよ。')];
  }
  function cardGrow(nameField) {
    return [
      h('div', { class: 'adv-card-stage adv-grow', role: 'img', 'aria-label': '相棒が たまごから 6つの すがたに そだつ' },
        ART.COMPANION_FORMS.slice(0, 5).map((f, i) => h('span', { vars: { '--adv-i': i } }, art(ART.companion(f.form, i === 4 ? 'happy' : 'idle'))))),
      h('h1', {}, 'つづけると 相棒が そだつよ'),
      h('p', {}, '1日 1つでも だいじょうぶ。お休みしても、お休み券が まもってくれるよ。'),
      h('div', { class: 'adv-field' },
        h('label', { for: 'adv-name' }, 'きみの 名前（書かなくても いいよ）'), nameField,
        h('p', { class: 'adv-note' }, `${NAME_MAX}文字まで。この 端末の 中だけに のこるよ。`))
    ];
  }
  view('onboard', {
    enter(box) {
      const nameField = h('input', { id: 'adv-name', type: 'text', maxlength: NAME_MAX, autocomplete: 'off', placeholder: 'れい  ハル', value: state().name });
      const cards = [cardEgg, cardSplit, () => cardGrow(nameField)];
      let at = 0;
      const body = h('div', { class: 'adv-card' });
      const dots = h('p', { class: 'adv-dots', role: 'img' });
      const next = h('button', { class: 'adv-btn adv-btn--main', onclick: () => { sfx('tap'); if (at < cards.length - 1) turn(at + 1); else finish(); } });
      const back = h('button', { class: 'adv-btn', onclick: () => { sfx('tap'); turn(at - 1); } }, 'もどる');
      const skip = h('button', { class: 'adv-btn', onclick: () => finish() }, 'とばす');
      function finish() {
        const name = Array.from(nameField.value.trim()).slice(0, NAME_MAX).join('');
        commit({ type: 'profile', name, onboarded: true });
        sfx('go');
        go('home');
      }
      function turn(to, first) {
        at = to;
        body.replaceChildren(...cards[at]());
        dots.setAttribute('aria-label', `${cards.length}まいの うち ${at + 1}まいめ`);
        dots.replaceChildren(...cards.map((_, i) => h('i', { 'data-on': i === at ? '1' : null })));
        next.textContent = at === cards.length - 1 ? 'ぼうけんを はじめる' : 'つぎへ';
        back.hidden = at === 0;
        skip.hidden = at === cards.length - 1;
        if (first) return;
        if (motion() === 'full') body.animate([{ transform: 'translateX(48px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
        focusView(box, VIEW_LABELS.onboard);
      }
      nameField.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !e.repeat) finish(); });
      box.append(h('div', { class: 'adv-onboard' }, body, dots, h('div', { class: 'adv-onboard-acts' }, back, skip, next)));
      turn(0, true);
    }
  });

  /* ---------- 記録を読めない時 ---------- */
  function openRecord(r) {
    if (r.ok) { toast('きろくを もどしたよ'); start(); return true; }
    toast({ none: 'つかえる 控えが 見つからなかったよ', newer: 'もっと 新しい 版の きろくだよ', full: 'ほぞんする 場所が いっぱいみたい' }[r.problem] || 'この きろくは つかえなかったよ');
    return false;
  }
  function drawCorrupt(box) {
    const fromCopy = () => {
      for (const source of ['bak', 'day', 'prev']) {
        const r = STORE.restoreFrom(source, clock());
        if (r.ok || r.problem !== 'none') return openRecord(r);
      }
      return openRecord({ ok: false, problem: 'none' });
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
    const fresh = async () => {
      if (!await ask({ title: 'あたらしく はじめる？', body: 'レベルや ずかんは さいしょからに なるよ。', ok: 'つぎへ', cancel: 'やめる' })) return;
      if (!await ask({ title: 'ほんとうに いい？', body: '読めなかった きろくは、この端末に 控えとして のこしておくよ。', ok: 'さいしょから はじめる', cancel: 'やめる' })) return;
      const now = clock(), r = STORE.replace(STATE.newState(now, 'new'), now, 'reset');
      if (r.ok) start(); else openRecord(r);
    };
    box.append(h('div', { class: 'adv-trouble' },
      art(ART.companion(3, 'sleepy'), 'adv-trouble-art'),
      h('h1', {}, 'きろくを読めませんでした'),
      h('p', {}, 'いまの きろくには まだ 何も 書いていないよ。おうちの人と いっしょに えらんでね。'),
      h('ul', {},
        h('li', {}, h('button', { class: 'adv-btn adv-btn--main', onclick: fromCopy }, '控えから もどす'), h('p', {}, 'この端末に のこしてある、まえの きろくを さがすよ。')),
        h('li', {}, h('button', { class: 'adv-btn', onclick: () => picker.click() }, '書き出した ファイルを 読む'), picker, h('p', {}, '「おうちの方へ」で 書き出した ファイルが ある時。')),
        h('li', {}, h('button', { class: 'adv-btn', onclick: fresh }, 'あたらしく はじめる'), h('p', {}, '2回 たしかめてから、さいしょから はじめるよ。')))));
  }
  function drawNewer(box) {
    box.append(h('div', { class: 'adv-trouble' },
      art(ART.companion(3, 'idle'), 'adv-trouble-art'),
      h('h1', {}, 'このアプリを新しくしてください'),
      h('p', {}, 'きろくは もっと 新しい版の アプリで 書かれているよ。こわさないように、ここでは 何も 書いていないよ。'),
      h('button', { class: 'adv-btn adv-btn--main', onclick: reopen }, 'もういちど ひらく')));
  }

  /* ---------- ごほうびの演出 ---------- */
  let celebration = null;   // 今見せている物 {next(), skip()}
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
    rival: r => ({ name: ART.RIVALS[r.rival].name, line: `${ART.RIVALS[r.rival].tagline}と きょうそう できるよ`, picture: rivalArt(r.rival, 'happy') }),
    stage: r => ({ name: `${LANDS[r.land].name} ${stageName(r.stage)}`, line: 'つぎの マスが ひらいたよ', picture: ART.landEmblem(r.land) })
  };
  const SECRETS = {
    horn: { n: 2, line: 'つのの ある 生き物は、2で われる' },
    tail: { n: 3, line: 'しっぽの ある 生き物は、3で われる' },
    spot: { n: 5, line: '星の もようの ある 生き物は、5で われる' }
  };

  // 画面いっぱいの札。答えは {words: 読み上げる文, nodes: 並べる物, play(tl): 動き}
  const BIG = {
    // 相棒が空へとび上がり、数字の上に落ちて来る。ふまれた数字が回って、新しいレベルで止まる
    levelup({ from, to }) {
      const sum = summary(), form = CORE.companionFormFor(from);
      const title = letters('レベルアップ！'), number = reel(from, to), pal = buddySay(form, 'idle'), glow = rays();
      const plate = h('div', { class: 'adv-lv' }, h('span', {}, 'Lv'), number.node);
      const line = h('p', { class: 'adv-cel-line' }, sum.level === to && sum.need ? `つぎの レベルまで あと ${sum.need - sum.into}` : 'ここまで よく つづけたね');
      return {
        words: `レベルアップ！ レベル${to}に なったよ`,
        nodes: [glow, h('h2', {}, title), h('div', { class: 'adv-lv-tower' }, pal, plate), line],
        play(tl) {
          glow.style.opacity = '0'; line.style.opacity = '0';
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
            glow.style.opacity = ''; line.style.opacity = '';
            tl.move(glow, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 700 });
            tl.move(line, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420 });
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
      return {
        words: `相棒が ${forms[to - 1].name}に そだったよ`,
        nodes: [glow, h('div', { class: 'adv-evo-head' }, firstLine, name), h('div', { class: 'adv-evo' }, ring, seed, wave, oldOne, newOne), line],
        play(tl) {
          const hide = (...list) => list.forEach(x => { x.style.opacity = '0'; });
          const reveal = (...list) => list.forEach(x => { x.style.opacity = ''; });
          hide(glow, name, newOne, seed, wave, line, ring, shadeOld);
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
          tl.at(6000, () => swap(after2, ART.companion(to, 'happy')));
        }
      };
    },

    // 盾が何回も回りながら近づき、名前の上に「どん」と押される
    title({ no }) {
      const t = CORE.TITLES[no - 1], badge = art(ART.titleBadge(no), 'adv-cel-badge'), name = letters(t.name), glow = rays();
      return {
        words: `新しい 称号「${t.name}」`,
        nodes: [glow, h('p', { class: 'adv-cel-kicker' }, '新しい 称号'), badge, h('h2', {}, name)],
        play(tl) {
          glow.style.opacity = '0'; name.style.opacity = '0';
          tl.move(badge, [{ transform: 'perspective(700px) translateY(-40vh) rotateY(-1080deg) scale(.3)', opacity: 0 }, { transform: 'perspective(700px) translateY(-24px) rotateY(0) scale(1.5)', opacity: 1, offset: 0.78 }, { transform: 'perspective(700px) rotateY(0) scale(1)', opacity: 1 }], { duration: 1300, easing: 'cubic-bezier(.3,.5,.4,1)' });
          [0, 260, 520, 780].forEach((ms, i) => tl.at(ms, () => tl.sound('combo', i)));
          tl.at(1300, () => {
            const [x, y] = at(badge);
            glow.style.opacity = ''; name.style.opacity = '';
            tl.sound('boss'); tl.sound('kira');
            tl.burst('star', x, y, { count: 28, power: 1.6 });
            tl.move(badge, [{ transform: 'scale(1.2,.8)' }, { transform: 'scale(.94,1.06)', offset: 0.5 }, { transform: 'none' }], { duration: 420 });
            tl.move(glow, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 600 });
            dropLetters(tl, name, 60);
          });
          tl.at(1900, () => tl.burst('confetti', innerWidth / 2, innerHeight * 0.35, { count: 70 }));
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

    // クエストの紙に、はなまるを押す
    quest(r) { return stamp(STATE.QUESTS.find(q => q.id === r.id).text, 'クエスト できた！', r.xp); },
    questAll(r) { return stamp('きょうの 3つ ぜんぶ', 'クエスト コンプリート！', r.xp, true); },

    // あしあとが1つずつ ともって、今日の分に とどく
    streak({ count, milestone, ticketUsed, ticketGained, restart }) {
      const shown = Math.min(count, 7), marks = Array.from({ length: shown }, (_, i) => h('i', { vars: { '--adv-i': i } }, art(ART.star(true))));
      const notes = [
        restart ? 'また きょうから かぞえよう。おかえり！' : null,
        ticketUsed ? `お休み券を ${ticketUsed}まい つかって、つづきを まもったよ` : null,
        ticketGained ? 'お休み券を 1まい もらったよ' : null
      ].filter(Boolean);
      const number = h('b', { class: 'adv-streak-number' }, String(count)), title = h('h2', {}, number, '日 つづいたよ'), glow = rays();
      const pass = ticketUsed || ticketGained ? art(ART.ticket(), 'adv-cel-ticket') : null;
      return {
        words: `${count}日 つづいたよ。${notes.join('。')}`,
        nodes: [glow, h('div', { class: 'adv-steps', 'aria-hidden': 'true' }, marks), title, pass, notes.map(n => h('p', { class: 'adv-cel-line' }, n))],
        play(tl) {
          glow.style.opacity = '0';
          marks.forEach(m => { m.style.opacity = '0'; });
          marks.forEach((m, i) => tl.at(200 + i * 200, () => {
            m.style.opacity = '';
            tl.sound('combo', i);
            tl.burst('sparkle', ...at(m), { count: 6 });
            tl.move(m, [{ transform: 'translateY(-60px) scale(2) rotate(-90deg)', opacity: 0 }, { transform: 'scale(.86)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 420 });
          }));
          const end = 300 + shown * 200;
          tl.at(end, () => {
            glow.style.opacity = '';
            tl.move(glow, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 600 });
            tl.move(number, [{ transform: 'scale(2.4)' }, { transform: 'scale(.9)', offset: 0.6 }, { transform: 'none' }], { duration: 520 });
            tl.sound('win');
            tl.burst('star', ...at(number), { count: 22 });
          });
          if (pass) tl.move(pass, [{ transform: 'translateX(80vw) rotate(40deg)' }, { transform: 'translateX(80vw) rotate(40deg)', offset: 0.6 }, { transform: 'rotate(-6deg)' }], { duration: end + 900 });
          if (milestone) fireworks(tl, [end + 300, end + 750, end + 1200, end + 1650, end + 2100]);
        }
      };
    },

    secret({ mark }) {
      const { n, line } = SECRETS[mark], who = art(ART.creature({ n, land: 'pf', mood: 'happy', showNumber: true }), 'adv-cel-buddy'), text = letters('ひみつを 見つけた！'), words = h('p', { class: 'adv-cel-line' }, line), glow = rays();
      return {
        words: `ひみつを 見つけた！ ${line}`,
        nodes: [glow, h('h2', {}, text), who, words],
        play(tl) {
          words.style.opacity = '0';
          dropLetters(tl, text);
          tl.sound('kira');
          tl.move(who, [{ transform: 'translateY(60vh) scale(.6)' }, { transform: 'translateY(-26px) scale(1.1,.96)', offset: 0.6 }, { transform: 'scale(1.12,.88)', offset: 0.8 }, { transform: 'none' }], { duration: 1000 });
          tl.at(1000, () => { words.style.opacity = ''; tl.burst('sparkle', ...at(who), { count: 28, power: 2 }); tl.sound('star'); tl.move(words, [{ opacity: 0 }, { opacity: 1 }], { duration: 400 }); });
        }
      };
    },

    towerUp({ floor, best }) {
      const number = reel(floor - 1, floor), place = art(PLACE.dl, 'adv-cel-tower'), glow = rays();
      return {
        words: `むげんの塔 ${floor}階へ。いちばん 高く のぼったのは ${best}階`,
        nodes: [glow, place, h('h2', { class: 'adv-cel-floor' }, number.node, '階へ！'), h('p', { class: 'adv-cel-line' }, `いちばん 高く のぼったのは ${best}階`)],
        play(tl) {
          tl.move(place, [{ transform: 'translateY(50vh)' }, { transform: 'none' }], { duration: 900 });
          tl.at(700, () => { number.spin(tl); tl.sound('levelup'); });
          tl.at(1500, () => { tl.burst('firework', innerWidth / 2, innerHeight * 0.25); tl.sound('shard'); });
        }
      };
    }
  };
  function stamp(text, head, xp, all) {
    const mark = art(scene(120, 120, '<path class="sc-maru" d="M61 63q-11 -2 -9 -12q4 -12 17 -7q15 7 8 24q-10 19 -32 12q-25 -11 -17 -39q12 -29 45 -22q33 10 28 45q-3 12 -11 20"/><path class="sc-maru" d="M60 8q12 -10 20 4q16 -6 19 10q17 2 13 18q12 9 1 21q9 15 -6 22q2 17 -15 16q-6 15 -20 7q-12 11 -22 -1q-16 5 -20 -10q-17 -2 -14 -18q-14 -8 -5 -21q-9 -14 6 -21q-2 -17 15 -17q7 -15 28 -10Z"/>'), 'adv-maru');
    const paper = h('div', { class: 'adv-paper' }, h('p', {}, text), mark), title = letters(head), gain = h('p', { class: 'adv-cel-line' }, `けいけんち ＋${xp}`);
    return {
      words: `${head} ${text}。けいけんち ${xp}`,
      nodes: [all ? rays() : null, h('h2', {}, title), paper, gain],
      play(tl) {
        mark.style.opacity = '0'; gain.style.opacity = '0';
        dropLetters(tl, title, 45);
        tl.move(paper, [{ transform: 'translateY(50vh) rotate(16deg)' }, { transform: 'rotate(-2deg)' }], { duration: 560 });
        tl.at(780, () => {
          mark.style.opacity = '';
          tl.move(mark, [{ transform: 'scale(2.8) rotate(-40deg)', opacity: 0 }, { transform: 'scale(.92) rotate(-8deg)', opacity: 1, offset: 0.7 }, { transform: 'rotate(-8deg)', opacity: 1 }], { duration: 300, easing: 'ease-in' });
        });
        tl.at(1080, () => {
          gain.style.opacity = '';
          tl.sound('hit'); tl.sound('correct');
          tl.move(paper, [{ transform: 'rotate(-2deg) scale(1.05,.93)' }, { transform: 'rotate(-2deg)' }], { duration: 260 });
          tl.burst(all ? 'confetti' : 'sparkle', ...at(mark), { count: all ? 110 : 26, power: 1.4 });
          tl.move(gain, [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360 });
        });
        if (all) fireworks(tl, [1500, 1950, 2400]);
      }
    };
  }

  // 小さい物は、下の帯に1つずつ飛びこんで並ぶ
  const SMALL = {
    xp: r => ({ picture: ART.shard(2), text: `けいけんち ＋${r.n}`, tone: 'shard' }),
    zukan: r => ({ picture: r.kind === 'prime' ? ART.shard(Number(r.key)) : ART.medal('bronze'), text: r.kind === 'prime' ? `ずかんに 素数 ${r.key}` : `ずかんに「${r.key}」`, tone: 'star' }),
    kira: r => ({ picture: ART.creature({ n: r.p, land: 'pf', kira: true }), text: `キラの ${r.p}を 見つけた`, tone: 'kira' }),
    stars: r => ({ picture: ART.star(true), text: `${LANDS[r.land].name} ${stageName(r.stage)} ほし${r.stars}`, tone: 'star' }),
    chestReady: r => ({ picture: ART.chest(false), text: `${stageName(r.stage)}に たからばこ！`, tone: 'chest' }),
    graduate: () => ({ picture: ART.medal('gold'), text: 'リベンジ そつぎょう！', tone: 'win' }),
    streak: r => ({ picture: ART.star(true), text: `${r.count}日 つづいているよ`, tone: 'star' })
  };
  const isSmall = r => (r.type === 'streak' ? !(r.milestone || r.ticketUsed || r.ticketGained || r.restart) : Boolean(SMALL[r.type]));

  // 帯か札を1つ見せて、「つぎへ」か「とばす」まで待つ
  function present({ cls, label, build, more, auto }) {
    return new Promise(done => {
      const tl = timeline(), before = doc.activeElement;
      const nextButton = h('button', { class: 'adv-btn adv-btn--main', onclick: e => { e.stopPropagation(); mine.next(); } }, more ? 'つぎへ' : 'とじる');
      const skipButton = more ? h('button', { class: 'adv-btn', onclick: e => { e.stopPropagation(); mine.skip(); } }, 'とばす') : null;
      const content = build(tl);
      const box = h('div', { class: 'adv-cel ' + cls, role: 'dialog', 'aria-modal': 'true', 'aria-label': label, onclick: () => mine.next() },
        content.nodes, h('div', { class: 'adv-cel-acts' }, skipButton, nextButton));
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
      content.play(tl);
      if (auto && motion() === 'full') tl.at(auto, () => end('next'));
    });
  }

  function presentSmall(list, more) {
    const items = list.map(r => SMALL[r.type](r));
    const words = items.map(i => i.text).join('。');
    return present({
      cls: 'adv-cel--small', label: words, more, auto: 1500 + items.length * 380,
      build: () => {
        const chips = items.map(i => h('li', {}, art(i.picture), h('span', {}, i.text)));
        return {
          nodes: [h('ul', { class: 'adv-chips' }, chips)],
          play(tl) {
            chips.forEach((c, i) => {
              c.style.opacity = '0';
              tl.at(120 + i * 260, () => {
                c.style.opacity = '';
                tl.sound(items[i].tone);
                tl.move(c, [{ transform: `translate(${i % 2 ? 60 : -60}px,-90px) rotate(${i % 2 ? 20 : -20}deg) scale(.4)`, opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.65 }, { transform: 'none', opacity: 1 }], { duration: 460 });
                tl.burst('sparkle', ...at(c.firstChild), { count: 7 });
              });
            });
          }
        };
      }
    });
  }

  async function playRewards(list, round) {
    const small = list.filter(isSmall), big = list.filter(r => !isSmall(r) && BIG[r.type]);
    if (round !== celebrateRound) return;
    if (small.length && await presentSmall(small, big.length > 0) === 'skip') return;
    for (let i = 0; i < big.length; i++) {
      if (round !== celebrateRound) return;
      let words = '';
      const card = BIG[big[i].type](big[i]);
      words = card.words;
      if (await present({ cls: 'adv-cel--big', label: words, more: i < big.length - 1, build: () => card }) === 'skip') return;
    }
  }
  function celebrate(rewards) {
    const round = celebrateRound, list = Array.isArray(rewards) ? rewards : [];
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
  function start() {
    applySettings();
    if (!state().onboarded) { go('onboard'); return; }
    const saved = STORE.viewName.get(), run = STORE.session.get();
    const kept = root.history.state && root.history.state.adv ? root.history.state : null;
    if (run && run.mode === 'speed' && ['play', 'speed'].includes(saved) && views.has('speed')) { go('speed'); return; }
    if (saved === 'play') {
      if (run && RUN_MODES.includes(run.mode) && views.has('play')) go('play', { ...run.params, mode: run.mode, resume: true });
      else go('home');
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
  function openStore() {
    const { status, state: s } = STORE.open({ storage: demo ? STORE.memoryStorage() : localStore(), now: clock() });
    applySettings();
    if (demo) { startDemo(); return; }
    if (status === 'corrupt') { mount('trouble', {}, drawCorrupt, 'きろくを読めませんでした'); return; }
    if (status === 'newer') { mount('trouble', {}, drawNewer, 'このアプリを新しくしてください'); return; }
    if (!s) return;
    start();
    if (status === 'restored') toast('ひとつ前の きろくから もどしたよ');
    if (status === 'unavailable') band('save', 'この端末では きろくを ほぞん できないみたい。このまま あそべるけれど、とじると 消えるよ');
    if (root.navigator.storage && root.navigator.storage.persist) {
      // 断られても遊べる。消えにくくなるだけなので、画面には出さない
      root.navigator.storage.persist().then(nothing, nothing);
    }
  }
  function boot() {
    root.addEventListener('hashchange', () => { if (demo || readDemo()) reopen(); });
    if (!CORE || !STATE || !STORE || !ART) return;   // 初めの「読みこめませんでした」のままにする
    root.history.scrollRestoration = 'manual';
    fx.init(el('adv-fx'));
    // 音は、押した時に起こさないと鳴らない端末がある
    for (const type of ['pointerdown', 'click', 'keydown']) doc.addEventListener(type, () => fx.unlockAudio(), true);
    doc.addEventListener('keydown', onKey);
    doc.addEventListener('visibilitychange', () => doc.documentElement.toggleAttribute('data-hidden', doc.hidden));
    root.addEventListener('popstate', onBack);
    root.addEventListener('storage', onOtherTab);
    for (const q of [darkQuery, calmQuery]) if (q.addEventListener) q.addEventListener('change', () => { applySettings(); redraw(); });
    openStore();
    watchBreak();
  }

  /* ---------- 見本の場面 ---------- */
  demoScene('home-new', use => { use(demoState('new')); go('home'); });
  demoScene('home-rich', () => go('home'));
  demoScene('map', () => go('map', { land: 'pf' }));
  demoScene('onboard', use => { const s = demoState('new'); use({ ...s, name: '', onboarded: false }); go('onboard'); });
  demoScene('levelup', () => { go('home'); celebrate([{ type: 'levelup', from: 19, to: 20 }, { type: 'title', no: 5 }]); });
  demoScene('evolve', () => { go('home'); celebrate([{ type: 'evolve', from: 3, to: 4 }]); });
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
    mount('trouble', {}, drawCorrupt, 'きろくを読めませんでした');
  });

  root.ADV_APP = {
    view, go, state, summary, commit, session: STORE ? STORE.session : null, h, art, rivalArt, fx, sfx, say, toast, ask, after, every, keys,
    demo, demoScene, demoState, motion, celebrate
  };
  // ほかの画面のファイルが全部読まれてから始める
  if (doc.readyState === 'complete') boot();
  else doc.addEventListener('DOMContentLoaded', boot);
})(window);
