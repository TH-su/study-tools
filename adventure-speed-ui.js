// 素数スピードの画面（相手えらび・対戦・結果）。対戦の決まりは adventure-speed.js、画面の土台は adventure-app.js の頭のコメントが正。
// 対戦は、出来事を send() 1本に通す → 返った状態から paint() で描く、の一方通行。表情・知らせの文も「いつまで出すか」を持たせて paint が消す。
(function (root) {
  'use strict';

  const A = root.ADV_APP, S = root.ADV_SPEED, ART = root.ADV_ART;
  if (!A || !S || !ART) return;   // 対戦の中身が読めない時は、殻が「じゅんび中」と知らせる
  const h = A.h, doc = root.document;

  const TICK_MS = 50;
  const FLY_MS = 380;              // かけらが飛んで枠に入るまで
  const GIFT_MS = 760;             // おてつきの罰のかけらが、相手の枠へ渡るまで
  const STAGGER_MS = 160;          // 続けて何こも動く時の、1こごとのずれ
  const FACE_MS = 900, WORDS_MS = 1700, FLINCH_MS = 260;
  const FINISH_MS = 1900;          // 決まってから結果の画面まで
  const HURRY_SECONDS = 5;
  const ROPE_FULL = 6;             // 綱の結び目が はしまで届く点差
  const KEY_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Q', 'W', 'E', 'R', 'T'];
  const MISS_RULE = `おてつきすると かけらが ${S.MISS_GIFT}こ あいてに わたる`;
  const STRENGTH = { easy: 'やさしめ', normal: 'ふつう', hard: 'つよめ' };   // 勧めるのは この3つだけ。「鬼」は いつも自分で選ぶ
  const LEVELS = { ...STRENGTH, oni: '鬼' };
  const isOni = setup => setup.mode === 'vs' && setup.strength === 'oni';
  const RIVALS = ART.RIVALS;
  const openLevel = () => root.ADV_CORE.UNLOCK_LEVEL.speed, soloLevel = () => root.ADV_CORE.UNLOCK_LEVEL.solo;
  // 対戦の途中で閉じた印。このまどだけの物で、戦いのやりかけ（A.session）とは別に置く
  const MATCH_KEY = 'advcfg_speed_match';
  const mark = {
    set(on) {
      if (A.demo) return;
      try {
        if (on) root.sessionStorage.setItem(MATCH_KEY, '1'); else root.sessionStorage.removeItem(MATCH_KEY);
      } catch (e) {
        // 置けない端末では「ちゅうだん しました」が出ないだけ。対戦はそのまま続ける
      }
    },
    get() {
      if (A.demo) return false;
      try {
        return root.sessionStorage.getItem(MATCH_KEY) === '1';
      } catch (e) {
        return false;   // 読めない端末では、途中だった事は分からない
      }
    }
  };
  A.onStartOver(() => mark.set(false));
  const POP = 'cubic-bezier(.2,1.5,.4,1)', OUT = 'cubic-bezier(.2,.8,.2,1)';

  const suggestFor = i => S.suggestStrength(A.state().speed.rivals[i]);
  // 負けた時の言葉は、点の差で決める（大差で「おしい」と言わない）
  function loseWords(margin) {
    if (margin >= -2) return { shout: 'おしい！', head: `おしい！ あと ${-margin}こ` };
    if (margin >= -5) return { shout: 'いい しょうぶ！', head: 'いい しょうぶ！' };
    return { shout: 'ここから！', head: 'ここから つよく なろう！' };
  }

  const rivalOf = setup => (setup.mode === 'vs' ? setup.rival : setup.level - 1);
  const moving = () => A.motion() === 'full';
  function move(node, frames, options) {
    return moving() ? node.animate(frames, { duration: 400, easing: OUT, ...options }) : null;
  }
  const spotOf = node => {
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  function burst(kind, node, options) {
    const { x, y } = spotOf(node);
    A.fx.burst(kind, x, y, options);
  }
  const starRow = n => h('span', { class: 'adv-sp-stars', role: 'img', 'aria-label': `ほし ${n}こ` }, [1, 2, 3].map(i => A.art(ART.star(i <= n))));

  /* ---------- 3つの場面の切り替え ---------- */
  // どの場面も画面の名前は speed のまま。対戦の途中を履歴の値に持たせると、「戻る」や再読み込みで勝手に対戦が始まってしまう
  let pending = null, cleanUp = null, lastPick = null;
  function open(draw, data) {
    pending = { draw, data };
    A.go('speed');
  }
  A.view('speed', {
    enter(box) {
      const next = pending || { draw: drawSelect, data: {} };
      pending = null;
      box.dataset.land = 'dl';
      next.draw(box, next.data);
    },
    leave() {
      const run = cleanUp;
      cleanUp = null;
      if (run) run();
    }
  });
  const openSelect = pick => open(drawSelect, { pick });

  // 対戦を始める道は、ここ1つだけ。setup は {mode:'vs', rival, strength（LEVELS の鍵）} か {mode:'solo', level}
  function begin(setup) {
    if (A.summary().limitReached) { A.showLimit(); return; }
    A.sfx('go');
    const seed = Math.floor(Math.random() * 2 ** 31);
    open(drawMatch, { setup, state: S.speedInit({ ...setup, seed }), now: () => root.performance.now() });
  }

  /* ---------- あそびかた ---------- */
  function howTo() {
    A.sfx('tap');
    const rows = [
      ['かちかた', `われる 素数を 先に おして、かけらを ${S.GOAL}こ あつめる。もう われなければ「素数だ！」`],
      ['おてつき', `${S.FREEZE_MS / 1000}びょう お休み。かけらも ${S.MISS_GIFT}こ あいてへ（ひとりなら ${S.MISS_GIFT}こ くだける）`],
      ['とめる', `${S.PAUSE_FREE}回までは ただ。つぎからは ${S.PAUSE_COST}こ あいてへ（ひとりなら ${S.PAUSE_COST}こ へる）`],
      ['けいけんち', 'たいけつは、かった時だけ もらえるよ']
    ];
    A.ask({
      title: A.rt('素数スピードの あそびかた'), ok: 'わかった', cancel: null,
      body: h('div', { class: 'adv-sp-how' }, rows.map(([head, text]) => h('div', {}, h('b', {}, head), ' ', h('p', {}, A.rt(text)))))
    });
  }

  /* ---------- 相手えらび ---------- */
  function drawSelect(box, { pick }) {
    const s = A.state(), sum = A.summary(), openTo = sum.rivalsOpen.lastIndexOf(true);
    const usable = i => Number.isInteger(i) && sum.rivalsOpen[i];
    const oniOf = i => sum.tiers.speedOni[i];   // {open: 1ど かった相手か, wins, losses}
    let at = [pick, lastPick, openTo].find(usable) || 0, strength = 'easy';
    const recordOf = i => s.speed.rivals[i] || { wins: 0, losses: 0, stars: 0 };
    const lockText = i => (i === 0 || !sum.unlocks.speed ? `Lv${openLevel()} で ひらくよ` : `${RIVALS[i - 1].name}に かつと ひらくよ`);

    const stopped = mark.get();
    if (stopped) mark.set(false);

    const face = h('div', { class: 'adv-sp-hero-art' });
    const words = h('div', { class: 'adv-sp-hero-words' });
    const acts = h('div', { class: 'adv-sp-hero-acts' });
    const tiles = RIVALS.map((r, i) => {
      const locked = !usable(i), stars = recordOf(i).stars, beat = oniOf(i).wins > 0;
      return h('button', {
        class: 'adv-sp-tile', 'data-locked': locked, 'aria-pressed': 'false',
        'aria-label': `${i + 1}人め ${r.name}、${locked ? 'まだ とじている。' + lockText(i) : `ほし ${stars}こ${beat ? '、鬼にも かった' : ''}`}`,
        onclick: () => { A.sfx('tap'); choose(i, true); }
      },
        h('span', { class: 'adv-sp-tile-face' }, A.art(A.rivalArt(i)), locked ? A.art(ART.lockIcon(), 'adv-sp-tile-lock') : beat ? A.art(ART.oniMark(), 'adv-sp-tile-lock') : null),
        h('span', { class: 'adv-sp-tile-name' }, r.name),
        locked ? null : starRow(stars));
    });

    const record = h('p', { class: 'adv-sp-record' });
    function recordLine(i, oni) {
      const mine = oni ? oniOf(i) : recordOf(i);
      return [oni ? A.art(ART.oniMark('鬼'), 'adv-sp-record-oni') : starRow(mine.stars), mine.wins + mine.losses ? `かち ${mine.wins}・まけ ${mine.losses}` : oni ? 'ほんきの はやさだよ' : 'はじめての あいて'];
    }
    function heroWords(i) {
      const { name, tagline } = RIVALS[i];
      if (!usable(i)) return [h('h2', {}, name), h('p', { class: 'adv-sp-lockline' }, lockText(i))];
      return [
        h('h2', {}, name),
        h('p', {}, tagline),
        record
      ];
    }
    // 相手をえらび直すたびに、その相手に勧める強さから始める
    // 経験値が はんぶんになる時の1行。ふつうの3つの強さは★3の相手、鬼は ONI_HALF_WINS 回 勝った相手
    const HALF_WINS = root.ADV_STATE.ONI_HALF_WINS;
    const halfLine = (i, oni) => (oni ? (HALF_WINS && oniOf(i).wins >= HALF_WINS ? `鬼に ${HALF_WINS}かい かった あいては けいけんち はんぶん` : null) : recordOf(i).stars === 3 ? '★3の あいては けいけんち はんぶん' : null);
    function strengthPicker(i, half) {
      const best = suggestFor(i), oni = oniOf(i), lockLine = '「鬼」は、1ど かつと ひらくよ';
      const buttons = Object.entries(LEVELS).map(([key, text]) => {
        const locked = key === 'oni' && !oni.open;
        return h('button', {
          class: 'adv-sp-level', 'data-level': key, 'aria-disabled': locked ? 'true' : null,
          onclick: () => { A.sfx('tap'); if (locked) A.toast(lockLine); else { set(key); if (key === 'oni') roar(); } }
        }, text, locked ? A.art(ART.lockIcon(), 'adv-sp-level-lock') : null);
      });
      function set(key) {
        strength = key;
        buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(Object.keys(LEVELS)[k] === key)));
        const line = halfLine(i, key === 'oni');
        if (half) { half.textContent = line || ''; half.hidden = !line; }
        face.toggleAttribute('data-oni', key === 'oni');
        record.replaceChildren(...recordLine(i, key === 'oni'));
      }
      // 鬼を選んだ時は、相手が大きく のび上がり、炎が上がる
      function roar() {
        A.sfx('boss');
        move(face.firstChild, [{ transform: 'none' }, { transform: 'scale(1.1,.84)', offset: 0.2 }, { transform: 'translateY(-8%) scale(1.16,1.22) rotate(-4deg)', offset: 0.5 }, { transform: 'none' }], { duration: 640 });
        burst('flame', face, { count: 26, power: 1.6 });
        A.say(`鬼。${oni.wins + oni.losses ? `かち ${oni.wins}・まけ ${oni.losses}` : 'ほんきの はやさ'}`);
      }
      set(best);
      return h('div', { class: 'adv-sp-strength', role: 'group', 'aria-label': 'あいての つよさ' },
        h('p', {}, h('b', {}, 'あいての つよさ'), ' ', h('span', {}, `おすすめは ${STRENGTH[best]}`)), h('div', { class: 'adv-sp-levels' }, buttons),
        oni.open ? null : h('p', { class: 'adv-sp-level-note' }, lockLine));
    }
    function soloButton(i, about) {
      const open = sum.unlocks.solo, lockLine = `レベル${soloLevel()}で ひらくよ`;
      function press() {
        if (open) { begin({ mode: 'solo', level: i + 1 }); return; }
        A.sfx('tap');
        A.toast(`ひとりで タイムアタックは ${lockLine}`);
      }
      return h('button', { class: 'adv-btn adv-sp-solo', 'aria-disabled': open ? null : 'true', onclick: press },
        open ? null : A.art(ART.lockIcon()),
        h('span', { class: 'adv-sp-solo-words' }, h('span', {}, 'ひとりで タイムアタック'), h('span', { class: 'adv-sp-solo-sub' }, open ? about : lockLine)));
    }
    function heroActs(i) {
      if (!sum.unlocks.speed) return [h('button', { class: 'adv-btn adv-btn--main', onclick: () => { A.sfx('tap'); A.go('home'); } }, `ぼうけんで Lv${openLevel()}に なろう`)];
      if (!usable(i)) return [h('button', { class: 'adv-btn', onclick: () => { A.sfx('tap'); choose(openTo, true); } }, `${RIVALS[openTo].name}に いどむ`)];
      const best = s.speed.soloBest[i + 1], half = halfLine(i, false) || halfLine(i, true) ? h('p', { class: 'adv-sp-half' }) : null;
      return [
        half,
        strengthPicker(i, half),
        h('button', { class: 'adv-btn adv-btn--main', onclick: () => begin({ mode: 'vs', rival: i, strength }) }, `${RIVALS[i].name}と たいけつ`),
        soloButton(i, `${i + 1}の だん・${S.LIMIT_MS.solo / 1000}びょう・${best ? `じこベスト ${best}こ` : 'まだ きろくなし'}`)
      ].filter(Boolean);
    }
    function choose(i, byHand) {
      at = i;
      if (usable(i)) lastPick = i;
      tiles.forEach((t, k) => t.setAttribute('aria-pressed', String(k === at)));
      const picture = A.art(A.rivalArt(i));
      face.replaceChildren(picture);
      face.toggleAttribute('data-locked', !usable(i));
      face.removeAttribute('data-oni');
      words.replaceChildren(...heroWords(i));
      acts.replaceChildren(...heroActs(i));
      if (!byHand) return;
      move(picture, [{ transform: 'translateY(30%) scale(.7,1.2)' }, { transform: 'translateY(-6%) scale(1.06,.96)', offset: 0.55 }, { transform: 'none' }], { duration: 420 });
      A.say(`${RIVALS[i].name}。${usable(i) ? RIVALS[i].tagline : lockText(i)}`);
    }

    box.append(...[
      h('header', { class: 'adv-head' },
        h('button', { class: 'adv-btn adv-btn--back', onclick: () => { A.sfx('tap'); A.go('home'); } }, 'ホーム'),
        h('h1', {}, A.rt('素数スピード')),
        h('div', { class: 'adv-sp-about' },
          h('button', { class: 'adv-btn adv-sp-help', 'aria-label': 'あそびかた', onclick: howTo }, h('b', {}, '？'), h('span', {}, 'あそびかた')),
          h('div', {}, h('p', {}, A.rt(`われる 素数を 先に おして、かけらを ${S.GOAL}こ あつめた方が かち`)), h('p', {}, MISS_RULE)))),
      stopped ? h('p', { class: 'adv-sp-stopped', role: 'status' }, 'さっきの たいけつは ちゅうだん しました') : null,
      h('div', { class: 'adv-sp-night adv-sp-select' },
        h('section', { class: 'adv-sp-hero', 'aria-label': 'えらんだ あいて' }, face, words, acts),
        h('ol', { class: 'adv-sp-cast', 'aria-label': 'あいて。右へ いくほど つよい' }, tiles.map(t => h('li', {}, t))))
    ].filter(Boolean));
    choose(at, false);
    tiles.forEach((t, i) => move(t, [{ transform: 'translateY(24px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, delay: 45 * i, easing: POP, fill: 'backwards' }));
    A.keys({ Escape: () => A.go('home') });
  }

  /* ---------- 対戦 ---------- */
  function factorsOf(n, keys) {
    const out = [];
    let rest = n;
    for (const p of keys) while (rest % p === 0) { out.push(p); rest /= p; }
    return rest > 1 ? [...out, rest] : out;
  }
  // 押した瞬間（pointerdown）に効かせる。click は、キーボードや読み上げの操作から来た時だけ受ける
  function onPress(button, fn) {
    let touchedAt = -Infinity;
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      touchedAt = root.performance.now();
      fn();
    });
    // フォーカスが数字のキーに移ると、次の Enter（素数だ！）がそのキーを押したことになってしまう
    button.addEventListener('mousedown', e => e.preventDefault());
    button.addEventListener('click', e => { if (e.detail === 0 && root.performance.now() - touchedAt > 700) fn(); });
    button.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); });
    return button;
  }

  // now は進むだけの時計。still（見本の止め絵）の時は、時計も相手も動かさない。
  // covered（見本）は、開いてすぐ「とめる」を押した形にする
  function drawMatch(box, { setup, state: first, now, still, covered }) {
    const vs = setup.mode === 'vs', no = rivalOf(setup), name = RIVALS[no].name;
    const form = A.summary().form, best = vs ? 0 : A.state().speed.soloBest[setup.level] || 0;
    const eid = `speed:${A.clock().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
    let state = first, step = first.step;
    let stopTick = () => {}, stopCpu = null, turn = 0, lean = null;
    let mood = { me: null, cpu: null, creature: null }, words = null, change = { me: null, cpu: null };   // それぞれ {value, until}
    let paid = 0;           // 今の「とめる」で動いた こ数。つづけるまで持つ
    let counted = false;    // 秒読みが終わって、はじめに出る数か
    const shown = {};   // 今 画面に出ている値。変わった所だけ書き直す

    /* 部品（対戦の間ずっと同じ物を使う。作り直すと、押している指やフォーカスが外れる） */
    const slots = who => h('span', { class: 'adv-sp-slots', 'aria-hidden': 'true' }, Array.from({ length: S.GOAL }, () => h('i', {})));
    const side = (who, label) => {
      const parts = { face: h('span', { class: 'adv-sp-face' }), score: h('b', { class: 'adv-sp-score' }, '0'), slots: vs ? slots(who) : null, change: h('b', { class: 'adv-sp-change', 'aria-hidden': 'true', hidden: true }) };
      parts.box = h('div', { class: 'adv-sp-side', 'data-who': who, 'data-land': who === 'cpu' ? 'mul' : null },
        parts.face, h('p', { class: 'adv-sp-name' }, h('span', {}, label), h('span', {}, parts.score, 'こ')), parts.slots, parts.change);
      return parts;
    };
    const sides = { me: side('me', 'きみ'), cpu: side('cpu', vs ? name : 'じこベスト') };
    const time = h('b', {}), timeBar = h('span', { class: 'adv-sp-timebar', 'aria-hidden': 'true' }, h('i', {}));
    const timeText = h('p', { class: 'adv-sp-time' }, h('span', { class: 'adv-sp-time-words' }, 'のこり '), time);
    const stopButton = h('button', { class: 'adv-btn adv-sp-stop', onclick: () => pause() }, 'とめる');
    const rope = vs ? h('div', { class: 'adv-sp-rope', 'data-land': 'mul', 'aria-hidden': 'true' }, h('i', { class: 'adv-sp-rope-pull' }), h('i', { class: 'adv-sp-rope-knot' }, h('i', {}))) : null;
    const creature = h('div', { class: 'adv-sp-creature', 'aria-hidden': 'true' });
    const number = h('p', { class: 'adv-sp-number' }), count = h('p', { class: 'adv-sp-count' });
    const stage = h('div', { class: 'adv-sp-stage' }, creature, number, count);
    const line = h('p', { class: 'adv-sp-line' });
    const keyButtons = state.keys.map((p, i) => onPress(h('button', { class: 'adv-sp-key', 'aria-label': `${p}で わる`, 'aria-keyshortcuts': KEY_NAMES[i], 'data-key': KEY_NAMES[i] },
      A.art(ART.shard(p))), () => tap(i)));
    const declareButton = onPress(h('button', { class: 'adv-btn adv-btn--main adv-sp-declare', 'aria-keyshortcuts': 'Enter P' }, A.rt('素数だ！'), h('kbd', { 'aria-hidden': 'true' }, 'Enter')), () => declare());
    const iceSub = h('span', { class: 'adv-sp-ice-sub' });
    const ice = h('div', { class: 'adv-sp-ice', hidden: true }, h('span', { class: 'adv-sp-ring' }), h('span', {}, 'おてつき', iceSub));
    const pad = h('div', { class: 'adv-sp-pad' }, h('div', { class: 'adv-sp-keys', vars: { '--adv-per-row': state.keys.length > 6 ? Math.ceil(state.keys.length / 2) : 6 } }, keyButtons), declareButton, ice);
    const field = h('div', { class: 'adv-sp-field' },
      h('div', { class: 'adv-sp-night adv-sp-arena' }, h('i', { class: 'adv-sp-air', 'data-land': 'mul' }), h('div', { class: 'adv-sp-bar' }, stopButton, timeText, timeBar), sides.me.box, sides.cpu.box, rope, stage, line), pad);
    const goOn = h('button', { class: 'adv-btn adv-btn--main', 'aria-describedby': 'adv-sp-cover-words', onclick: () => resume() }, 'つづける');
    const sleeper = A.art(ART.companion(form, 'sleepy'), 'adv-sp-cover-art'), taker = h('span', { class: 'adv-sp-cover-rival', hidden: true });
    const paidLine = h('p', { class: 'adv-sp-cover-paid', hidden: true }), nextLine = h('p', { class: 'adv-sp-cover-next', hidden: true });
    const cover = h('div', { class: 'adv-sp-night adv-sp-cover', hidden: true },
      h('div', { class: 'adv-sp-cover-stage', 'aria-hidden': 'true' }, sleeper, taker),
      h('h2', {}, 'とめているよ'),
      h('div', { class: 'adv-sp-cover-words', id: 'adv-sp-cover-words' }, paidLine, h('p', {}, 'つづけると、新しい 数が 出るよ'), nextLine),
      h('div', { class: 'adv-sp-cover-acts' }, goOn, h('button', { class: 'adv-btn', onclick: () => quit() }, 'やめる')));
    box.classList.add('adv-sp-match');
    if (isOni(setup)) box.dataset.tier = 'oni';
    box.append(h('h1', { class: 'adv-hide' }, vs ? `${name}と たいけつ` : 'ひとりで タイムアタック'), field, cover);

    /* 出来事を1つ進める。時計・自分の手・相手の手・止める・つづける が、全部ここを通る */
    function send(event) {
      const r = S.speedStep(state, { t: now(), ...event });
      state = r.state;
      if (r.cpu === 'replan') planCpu();
      for (const f of r.fx) if (PLAY[f.type]) PLAY[f.type](f, r.fx);   // 見せ方を知らない出来事でも止まらない。数は下の paint が描く
      paint();
    }
    const startTick = () => { stopTick = A.every(TICK_MS, () => send({ type: 'tick' })); };
    function dropCpu() {
      turn += 1;
      if (stopCpu) stopCpu();
      if (lean) lean.cancel();
      stopCpu = lean = null;
    }
    function planCpu() {
      dropCpu();
      const plan = S.speedCpuPlan(state), mine = turn;
      if (!plan) return;
      stopCpu = A.after(plan.delay, () => { if (mine === turn) send({ ...plan.action, who: 'cpu', step: plan.step }); });
      // 手が近づくほど、相手が前へ のり出す
      lean = move(sides.cpu.face, [{ transform: 'none' }, { transform: 'translate(-10%,12%) scale(1.2) rotate(-7deg)' }], { duration: plan.delay, easing: 'cubic-bezier(.85,0,1,.7)' });
    }
    function hand(button, event) {
      move(button, [{ transform: 'translateY(5px) scale(.93)' }, { transform: 'none' }], { duration: 170 });
      send({ ...event, who: 'me', step });
    }
    const tap = i => hand(keyButtons[i], { type: 'tap', p: state.keys[i] });
    const declare = () => hand(declareButton, { type: 'declare' });

    /* 起きた事の演出 */
    const nameOf = who => (who === 'me' ? 'きみ' : name);
    const tell = (value, who) => { words = { value, who, until: now() + WORDS_MS }; };
    const feel = (who, value, ms) => { mood[who] = { value, until: now() + ms }; };
    function flyShard(who, p, point) {
      const goal = vs ? sides[who].slots.children[point - 1] : sides[who].score;
      if (!moving()) return;
      const from = spotOf(creature), to = spotOf(goal), gem = A.art(ART.shard(p), 'adv-sp-fly');
      gem.style.setProperty('--adv-x', from.x + 'px');
      gem.style.setProperty('--adv-y', from.y + 'px');
      box.append(gem);
      const dx = to.x - from.x, dy = to.y - from.y;
      gem.animate([
        { transform: 'scale(.4)', easing: 'cubic-bezier(.2,.8,.4,1)' },
        { transform: `translate(${dx * 0.2}px,${dy * 0.12 - 34}px) scale(1.5) rotate(-24deg)`, offset: 0.4, easing: 'cubic-bezier(.6,0,.9,.6)' },
        { transform: `translate(${dx}px,${dy}px) scale(.42) rotate(200deg)` }
      ], { duration: FLY_MS, fill: 'forwards' }).onfinish = () => gem.remove();
      goal.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.9)', offset: 0.45 }, { transform: 'none' }], { duration: 340, delay: FLY_MS - 30, fill: 'backwards' });
      A.after(FLY_MS, () => A.fx.burst('sparkle', to.x, to.y, { count: 7, power: 0.5 }));
    }
    const showChange = (who, text) => { change[who] = { value: text, until: now() + FACE_MS + 300 }; };
    function lootAt(spot, attrs) {
      const gem = h('i', { class: 'adv-sp-loot', 'data-land': 'mul', vars: { '--adv-x': spot.x + 'px', '--adv-y': spot.y + 'px' }, ...attrs });
      box.append(gem);
      return gem;
    }
    // かけら1こが a から b へ渡る。who は飛んでいる間の色（もとの持ち主）、face は受け取って よろこぶ顔
    function carry(a, b, who, face, delay) {
      const gem = lootAt(a, { 'data-who': who }), dx = b.x - a.x, dy = b.y - a.y;
      gem.animate([
        { transform: 'scale(.4)', easing: 'cubic-bezier(.2,1.4,.4,1)' },
        { transform: 'translateY(34px) scale(1.25) rotate(-16deg)', offset: 0.34, easing: 'cubic-bezier(.6,0,.8,.5)' },
        { transform: `translate(${dx * 0.55}px,${dy * 0.55 + 46}px) scale(1.1) rotate(${dx < 0 ? -150 : 150}deg)`, offset: 0.7, easing: 'cubic-bezier(.3,.5,.6,1)' },
        { transform: `translate(${dx}px,${dy}px) scale(.4) rotate(${dx < 0 ? -360 : 360}deg)` }
      ], { duration: GIFT_MS, delay, fill: 'both' }).onfinish = () => gem.remove();
      A.after(delay + GIFT_MS, () => {
        A.fx.burst('sparkle', b.x, b.y, { count: 12, power: 0.7 });
        move(face, [{ transform: 'none' }, { transform: 'translateY(-18%) scale(1.1)', offset: 0.35 }, { transform: 'none' }], { duration: 380 });
      });
    }
    const slotPop = (slot, delay) => slot.animate([{ transform: 'scale(0)' }, { transform: 'scale(2.1)', offset: 0.45 }, { transform: 'none' }], { duration: 360, delay: delay + GIFT_MS - 30, fill: 'backwards' });
    // おてつきの罰。持ち主の枠から1こ はがれて、相手の枠へ渡る。0こだった時（taken が false）は、相手の枠の近くに あらわれて入る
    function flyLoot(from, to, taken) {
      if (!moving()) return;
      const lost = sides[from].slots.children[state.points[from]], goal = sides[to].slots.children[state.points[to] - 1], b = spotOf(goal);
      carry(taken ? spotOf(lost) : { x: b.x, y: b.y + 90 }, b, taken ? from : to, sides[to].face, 0);
      slotPop(goal, 0);
      if (taken) lost.animate([{ transform: 'scale(1.9)' }, { transform: 'scale(.5)', offset: 0.5 }, { transform: 'none' }], { duration: 320 });
    }
    // ひとりの時。かけらが1こ ふるえて、2つに われて落ちる。fall は落ちる深さ、grains は粒の種類
    function shatter({ x, y }, delay, fall = 64, grains = 'shards') {
      const gem = lootAt({ x, y }, { 'data-who': 'me' }), up = 'translateY(-20px) scale(1.3)';
      gem.animate([{ transform: 'scale(.4)' }, { transform: up, offset: 0.4 }, { transform: `${up} translateX(-5px) rotate(-7deg)`, offset: 0.6 }, { transform: `${up} translateX(5px) rotate(7deg)`, offset: 0.8 }, { transform: up }],
        { duration: 460, delay, fill: 'both' }).onfinish = () => {
        gem.remove();
        if (!box.isConnected) return;
        A.fx.burst(grains, x, y - 20, { count: 10, power: 0.6 });
        for (const dir of [-1, 1]) {
          const half = lootAt({ x, y }, { 'data-who': 'me', 'data-half': dir < 0 ? 'left' : 'right' });
          half.animate([{ transform: up, opacity: 1 }, { transform: `translate(${dir * 22}px,-26px) scale(1.2) rotate(${dir * 24}deg)`, opacity: 1, offset: 0.35 }, { transform: `translate(${dir * 40}px,${fall}px) scale(.8) rotate(${dir * 110}deg)`, opacity: 0 }],
            { duration: 560, easing: 'ease-in', fill: 'forwards' }).onfinish = () => half.remove();
        }
      };
    }
    // 「とめる」で動いた分。対戦は「とめる」のボタンから、止めた画面の相手の顔へ（そのまま決着した時は、相手の枠へ）。ひとりは、相棒の前で くだける
    function flyPaid(over) {
      if (!moving()) return;
      for (let i = 0; i < paid; i++) {
        const delay = i * STAGGER_MS;
        if (!vs) {
          // すぐ下の見出しと文にかぶらないよう、相棒の絵の中で落ちきらせ、粒も下へ落ちない物にする
          const { x, y } = spotOf(sleeper), fall = Math.max(0, sleeper.getBoundingClientRect().height / 2 - 28);
          shatter({ x: x + (i - (paid - 1) / 2) * 64, y }, delay, fall, 'sparkle');
          continue;
        }
        const goal = over ? sides.cpu.slots.children[state.points.cpu - paid + i] : taker;
        carry(spotOf(stopButton), spotOf(goal), 'cpu', over ? sides.cpu.face : taker, delay);
        if (over) slotPop(goal, delay);
      }
    }
    // 割って消えた印（つの・しっぽ・星）が、体から ぽろっと取れて落ちる
    function dropMarks(before, after) {
      const picture = creature.querySelector('svg');
      if (!moving() || !picture) return;
      for (const [d, mark] of [[2, 'adv-horn'], [3, 'adv-tail'], [5, 'adv-spot']]) {
        if (before % d !== 0 || after % d === 0) continue;
        const ghost = picture.cloneNode(false), part = picture.querySelector('.' + mark);
        if (!part) continue;
        ghost.append(part.cloneNode(true));
        const piece = h('span', { class: 'adv-sp-mark' }, ghost);
        creature.append(piece);
        piece.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${d === 3 ? 22 : -14}%,-16%) rotate(${d === 3 ? 14 : -10}deg)`, opacity: 1, offset: 0.3 }, { transform: `translate(${d === 3 ? 34 : -22}%,46%) rotate(${d === 3 ? 50 : -34}deg)`, opacity: 0 }],
          { duration: 620, easing: 'ease-in', fill: 'forwards' }).onfinish = () => piece.remove();
      }
    }
    // 止めた画面の文。いま動いた分と、つぎに止めた時の事
    function coverWords() {
      const { me, cpu, overtime, pauseCosts } = S.speedView(state, now());
      const ends = overtime || cpu + S.PAUSE_COST >= S.GOAL;   // つぎに止めると、その場で決まる
      const lines = [
        [paidLine, !paid ? '' : vs ? `かけらが ${paid}こ ${name}に わたったよ。いま ${me}たい${cpu}` : `かけらが ${paid}こ くだけたよ。いま ${me}こ`],
        [nextLine, !pauseCosts ? '' : !vs ? `つぎに とめると、${S.PAUSE_COST}こ へるよ` : ends ? `つぎに とめると、${name}の かちに なるよ` : `つぎに とめると、あいてに ${S.PAUSE_COST}こ わたるよ`]
      ];
      for (const [node, text] of lines) {
        node.textContent = text;
        node.hidden = !text;
      }
      taker.hidden = !vs || !paid;
      if (!taker.hidden) taker.replaceChildren(A.art(A.rivalArt(no, 'happy')));
    }
    const PLAY = {
      count({ n }) {
        counted = true;
        A.sfx('count');
        count.textContent = n;
        move(count, [{ transform: 'scale(1.7)', opacity: 1, easing: OUT }, { transform: 'scale(.92)', opacity: 1, offset: 0.24 }, { transform: 'none', opacity: 1, offset: 0.36 }, { transform: 'none', opacity: 1, offset: 0.84 }, { transform: 'scale(.7)', opacity: 0.2 }], { duration: 960, easing: 'linear', fill: 'backwards' });
      },
      number({ n }) {
        A.sfx(counted ? 'go' : 'tap');
        if (counted) keyButtons.forEach((b, i) => move(b, [{ transform: 'scale(.88)' }, { transform: 'scale(1.07)', offset: 0.5 }, { transform: 'none' }], { duration: 300, delay: 18 * i }));
        counted = false;
        mood.creature = null;
        drawCreature();
        const inn = [{ transform: 'translateY(-70%) scale(.7,1.25)', opacity: 0 }, { transform: 'translateY(4%) scale(1.14,.84)', opacity: 1, offset: 0.55 }, { transform: 'translateY(-3%) scale(.97,1.05)', offset: 0.78 }, { transform: 'none', opacity: 1 }];
        move(creature.firstChild, inn, { duration: 380 });
        move(number, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 260 });
        A.say(String(n));
      },
      take({ who, by, p, rem, point }) {
        dropMarks(rem * p, rem);
        flyShard(who, p, point);
        feel(who, 'happy', FACE_MS);
        if (vs) feel(who === 'me' ? 'cpu' : 'me', who === 'me' ? 'sad' : 'idle', FACE_MS);
        feel('creature', 'hit', FLINCH_MS);
        tell(by === 'declare' ? `${nameOf(who)}が 素数 ${p}を みぬいた！` : `${nameOf(who)}が ${p}！ ${rem * p}÷${p}＝${rem}`, who);
        A.sfx(who === 'me' ? 'combo' : 'hit', point);
        burst('shards', creature, { count: who === 'me' ? 14 : 8, power: who === 'me' ? 0.9 : 0.6 });
        drawCreature();
        move(creature.firstChild, [{ transform: 'scale(1.32,.62)' }, { transform: 'scale(.86,1.16)', offset: 0.45 }, { transform: 'none' }], { duration: 340 });
        move(number, [{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 240, easing: POP });
        move(sides[who].face, [{ transform: 'none' }, { transform: 'translateY(-22%) scale(1.12)', offset: 0.35 }, { transform: 'none' }], { duration: 420 });
        const { me, cpu } = state.points;
        A.say(`${vs ? `${me}たい${cpu}` : `${me}こ`}${rem > 1 ? `。のこり ${rem}` : ''}`);
      },
      clear({ who, n }) {
        const list = factorsOf(n, state.keys);
        if (list.length > 1) tell(`${n}＝${list.join('×')}`, who);
        A.sfx('shard');
        feel('creature', 'happy', S.GAP_MS);
        drawCreature();
        move(creature.firstChild, [{ transform: 'scale(1.3,.6)' }, { transform: 'translateY(-14%) scale(1.08)', offset: 0.35 }, { transform: 'translateY(-14%) scale(1.1)', offset: 0.55 }, { transform: 'translateY(-60%) scale(0) rotate(40deg)' }], { duration: 640, fill: 'forwards' });
        if (moving()) A.after(420, () => burst('star', creature, { count: 12, power: 0.8 }));
      },
      // 罰のかけらが動く時は、すぐ後に gift が来る（延長の間は来ない）。読み上げは、続けて出すと前の文が消えるので1回にまとめる
      miss({ who, by, rem, p }, all) {
        const gift = all.find(f => f.type === 'gift');
        if (who === 'cpu') {
          A.sfx('star');
          burst('frost', sides.cpu.face);
          tell(gift ? `${name}が おてつき！ ${S.MISS_GIFT}こ もらった！` : `${name}が おてつき！ いまの うち！`, 'me');
          return;
        }
        A.sfx('miss');
        // 氷の結晶は、盤の四すみから。まん中の「おてつき」の字に かからないように
        const r = pad.getBoundingClientRect();
        for (const [x, y] of [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]]) A.fx.burst('frost', x, y, { count: 6, power: 0.45 });
        move(pad, [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 320 });
        move(sides.me.face, [0, -9, 8, -6, 3, 0].map(x => ({ transform: `translateX(${x}%) rotate(${x / 2}deg)` })), { duration: 420 });
        iceSub.textContent = !gift ? '' : gift.to !== 'none' ? `${S.MISS_GIFT}こ ${name}へ` : gift.taken ? `${S.MISS_GIFT}こ くだけた` : '';
        tell(by === 'declare' ? `${rem}は まだ われるよ` : `${rem}は ${p}で われないよ`, 'cpu');
        if (!gift) A.say(`おてつき。${words.value}`);
      },
      gift({ to, taken }) {
        if (to === 'none') {
          if (taken) {
            if (moving()) shatter(spotOf(sides.me.score), 0);
            showChange('me', `−${S.MISS_GIFT}`);
          }
          A.say(`おてつき。${words.value}${taken ? `。かけらが ${S.MISS_GIFT}こ くだけた。${state.points.me}こ` : ''}`);
          return;
        }
        const gets = to === 'you' ? 'me' : 'cpu', gives = gets === 'me' ? 'cpu' : 'me', { me, cpu } = state.points;
        flyLoot(gives, gets, taken);
        showChange(gets, `＋${S.MISS_GIFT}`);
        if (taken) showChange(gives, `−${S.MISS_GIFT}`);
        feel(gets, 'happy', FACE_MS + 300);
        if (gives === 'cpu') feel('cpu', 'sad', S.FREEZE_MS + FACE_MS);   // 氷がとけた後の顔
        A.say(gives === 'me' ? `おてつき。${words.value}。かけらが ${S.MISS_GIFT}こ ${name}に わたった。${me}たい${cpu}` : `${words.value} ${me}たい${cpu}`);
      },
      overtime() { A.sfx('boss'); A.say('えんちょう。つぎの 1こで きまる'); },
      // ふつうは、すぐ後に pause が来て、止めた画面で見せる。来ない時は、これで決着（done が来る）
      pauseCost({ n }, all) {
        paid = n;
        if (n === 0) return;
        A.sfx('shard');
        if (all.some(f => f.type === 'pause')) return;
        flyPaid(true);
        showChange('cpu', `＋${n}`);
      },
      pause() {
        dropCpu();
        stopTick();
        coverWords();
        cover.hidden = false;
        field.inert = true;
        goOn.focus({ preventScroll: true });
        flyPaid(false);
      },
      resume() {
        cover.hidden = true;
        field.inert = false;
        words = null;   // 止める前の数の話を、新しい数の上に残さない
        if (paid) showChange(vs ? 'cpu' : 'me', vs ? `＋${paid}` : `−${paid}`);
        paid = 0;
        startTick();
      },
      done: finish
    };

    /* 状態から描く */
    function put(key, value, write) {
      if (shown[key] === value) return;
      shown[key] = value;
      write(value);
    }
    const current = (box1, t) => (box1 && t < box1.until ? box1 : null);
    function drawCreature() {
      if (state.n === null) return;
      const now1 = current(mood.creature, now()), feeling = now1 ? now1.value : 'idle';
      put('creature', `${state.questionNo}:${state.rem}:${feeling}`, () => {
        const picture = A.art(ART.creature({ n: state.rem, seed: state.n, land: 'pf', mood: feeling, hints: S.RIVALS[no].hints, flat: isOni(setup) })), old = creature.querySelector('.adv-art');
        if (old) old.replaceWith(picture); else creature.prepend(picture);
      });
    }
    function lastOf(v) {
      if (!vs || v.phase === 'done') return '';
      const mine = v.me === S.GOAL - 1, its = v.cpu === S.GOAL - 1;
      if (v.overtime || (mine && its)) return 'both';
      return mine ? 'me' : its ? 'cpu' : '';
    }
    const LAST_WORDS = { me: 'あと 1こで かち！', cpu: `${name}が あと 1こ！ とめよう`, both: 'つぎの 1こで きまる！', '': 'われる 素数を 先に おそう' };
    // 何も起きていない時の顔。あと1こに なると、追う方・追われる方の気持ちが出る
    const CALM = { me: { me: 'trick' }, cpu: { me: 'sad', cpu: 'happy' } };
    function paint() {
      const t = now(), v = S.speedView(state, t), limit = S.LIMIT_MS[setup.mode];
      step = v.step;
      const seconds = Math.ceil(v.timeLeft / 1000);
      put('time', v.overtime ? 'えんちょう' : `${seconds}びょう`, text => {
        time.textContent = text;
        timeText.toggleAttribute('data-extra', v.overtime);
        timeText.toggleAttribute('data-hurry', !v.overtime && seconds <= HURRY_SECONDS);
        if (v.phase === 'play' && !v.overtime && seconds > 0 && seconds <= HURRY_SECONDS) A.sfx('count');
      });
      put('timebar', Math.round(v.timeLeft / limit * 200) / 200, x => timeBar.style.setProperty('--adv-v', x));
      put('me', v.me, x => { sides.me.score.textContent = x; if (vs) fill('me', x); });
      put('cpu', vs ? v.cpu : best, x => { sides.cpu.score.textContent = x; if (vs) fill('cpu', x); });
      if (vs) put('rope', Math.max(-1, Math.min(1, (v.me - v.cpu) / ROPE_FULL)), x => {
        rope.style.setProperty('--adv-v', x);
        rope.dataset.lead = x < 0 ? 'cpu' : 'me';
      });
      put('last', lastOf(v), x => {
        box.dataset.last = x;
        if (x && !v.overtime && !still) A.sfx('boss');
      });
      put('cover', v.hidden, x => { creature.hidden = number.hidden = x; });
      put('counting', v.phase === 'count', x => {
        count.hidden = !x;
        pad.toggleAttribute('data-wait', x);
      });
      put('number', v.hidden || v.rem === 1 ? '' : String(v.rem), x => {
        number.textContent = x;
        number.style.setProperty('--adv-digits', Math.max(2, x.length));
      });
      if (!v.hidden) drawCreature();
      const over = v.phase === 'done';
      put('ice', over ? 0 : Math.ceil(v.freeze.me / TICK_MS), x => {
        ice.hidden = x === 0;
        ice.style.setProperty('--adv-v', x * TICK_MS / S.FREEZE_MS);
      });
      const myMood = current(mood.me, t), itsMood = current(mood.cpu, t);
      put('face-me', myMood ? myMood.value : CALM.me[shown.last] || 'idle', x => sides.me.face.replaceChildren(A.art(ART.companion(form, x))));
      put('face-cpu', v.freeze.cpu > 0 && !over ? 'frozen' : itsMood ? itsMood.value : CALM.cpu[shown.last] || 'idle', x => sides.cpu.face.replaceChildren(A.art(A.rivalArt(no, x))));
      for (const who of ['me', 'cpu']) {
        const c = current(change[who], t);
        put('change-' + who, c ? c.value : '', x => {
          sides[who].change.hidden = !x;
          sides[who].change.textContent = x;
        });
      }
      const say1 = current(words, t);
      put('line', say1 ? `${say1.who}|${say1.value}` : `|${v.phase === 'count' ? 'よーい……' : LAST_WORDS[shown.last]}`, () => {
        line.replaceChildren(A.rt(say1 ? say1.value : v.phase === 'count' ? 'よーい……' : LAST_WORDS[shown.last]));
        line.dataset.who = say1 ? say1.who : '';
      });
    }
    function fill(who, n) {
      [...sides[who].slots.children].forEach((x, i) => x.toggleAttribute('data-on', i < n));
    }

    let ending = null;   // 決まった後の、結果へ進む待ち {done, stop, going}
    function finish(_, all) {
      const byStop = all.some(f => f.type === 'pauseCost');
      dropCpu();
      stopTick();
      const res = S.speedResult(state);
      pad.inert = stopButton.disabled = true;
      const done = settle({ setup, res, eid });
      if (!done) return;   // ほかの まどで 記録が 入れかわった。殻がホームへ移す
      const cheer = vs ? res.won : true;
      words = { value: !vs ? `${res.shards}こ とれたよ` : byStop ? `とめたので ${name}の かち` : res.timeUp ? 'じかんで きまり' : `${res.won ? 'きみ' : name}が ${S.GOAL}こ そろえた`, who: cheer ? 'me' : 'cpu', until: Infinity };
      mood.me = { value: cheer ? 'trick' : 'idle', until: Infinity };
      mood.cpu = { value: vs && res.won ? 'sad' : 'happy', until: Infinity };
      A.sfx(cheer ? 'win' : 'lose');
      box.dataset.over = '';
      count.textContent = !vs ? 'そこまで！' : res.won ? 'やった！' : loseWords(res.margin).shout;
      count.hidden = false;
      move(count, [{ transform: 'scale(.2) rotate(-14deg)', opacity: 0 }, { transform: 'scale(1.2) rotate(4deg)', opacity: 1, offset: 0.55 }, { transform: 'none' }], { duration: 480 });
      if (cheer) burst('confetti', stage, { count: 90 });
      ending = { done, going: false, stop: A.after(FINISH_MS, () => open(drawResult, done)) };
    }

    /* 止める・やめる */
    function pause() { send({ type: 'pause' }); }
    function resume() {
      if (A.covered && A.covered()) return;   // 「たてに してね」の下で 始めない
      A.fx.resume();
      A.fx.unlockAudio();
      send({ type: 'resume' });
      box.querySelector('h1').focus({ preventScroll: true });
    }
    const askQuit = () => A.ask({ title: 'たいけつを やめる？', body: 'やめても まけには ならないよ。きろくも しないよ。', ok: 'やめる', cancel: 'もどる' });
    async function quit() {
      if (await askQuit() && box.isConnected) openSelect(no);
    }
    // 対戦中の「戻る」は、離れずに止める。止めた後の「戻る」は、「やめる」と同じ確かめ。決まった後は、待たずに結果へ進む（星とごほうびを見のがさない）
    A.guardLeave(() => {
      if (state.phase === 'done') {
        if (!ending) return true;
        if (!ending.going) {
          ending.going = true;
          ending.stop();
          A.after(0, () => open(drawResult, ending.done));   // 殻が「戻る」を取り消し終えてから
        }
        return false;
      }
      if (state.phase === 'paused') return askQuit();
      pause();
      return false;
    });
    if (A.onCover) A.onCover(on => { if (on) pause(); });
    const onHide = () => { if (doc.hidden) pause(); };
    doc.addEventListener('visibilitychange', onHide);
    cleanUp = () => {
      dropCpu();
      doc.removeEventListener('visibilitychange', onHide);
      mark.set(false);
    };

    mark.set(true);
    A.keys({
      ...Object.fromEntries(state.keys.map((p, i) => [KEY_NAMES[i], () => tap(i)])),
      Enter: declare, p: declare, Escape: () => (state.phase === 'paused' ? resume() : pause())
    });
    if (still) {
      paint();
      if (covered) pause();
      return;
    }
    startTick();
    if (state.t === null) {
      send({ type: 'start' });
      move(sides.me.box, [{ transform: 'translateX(-110%)' }, { transform: 'none' }], { duration: 520, easing: POP });
      move(sides.cpu.box, [{ transform: 'translateX(110%)' }, { transform: 'none' }], { duration: 520, easing: POP });
      if (isOni(setup)) {   // 鬼は、相手の後ろから炎が上がって始まる
        A.sfx('boss');
        A.after(420, () => burst('flame', sides.cpu.face, { count: 30, power: 1.8 }));
      }
    } else {
      planCpu();
      paint();
    }
    if (covered || doc.hidden || (A.covered && A.covered())) pause();
  }

  /* ---------- 結果 ---------- */
  // 決まった瞬間に記録する（この後すぐ画面を閉じても残る）。同じ eid は2度入らない。記録が入れかわっていて入らなかった時は null
  function settle({ setup, res, eid }) {
    const best = setup.mode === 'solo' ? A.state().speed.soloBest[setup.level] || 0 : 0;
    const event = setup.mode === 'solo'
      ? { type: 'speedEnd', eid, mode: 'solo', level: setup.level, shards: res.shards, ms: res.ms }
      : { type: 'speedEnd', eid, mode: 'vs', rival: setup.rival, strength: setup.strength, shards: res.me, won: res.won, stars: res.stars, ms: res.ms };
    const rewards = A.commit(event);
    if (!rewards) return null;
    mark.set(false);
    return { setup, res, rewards, best };
  }

  function drawResult(box, { setup, res, rewards, best, quiet }) {
    const vs = setup.mode === 'vs', no = rivalOf(setup), name = RIVALS[no].name, form = A.summary().form;
    const won = vs && res.won, happy = won || !vs, oni = isOni(setup);
    // クエストの分も足した合計。経験値は、ここでだけ見せる（帯には出ない）
    const xp = rewards.reduce((n, r) => n + (r.type === 'xp' ? r.n : ['quest', 'questAll'].includes(r.type) ? r.xp : 0), 0);
    const opened = rewards.some(r => r.type === 'unlock' && r.what === 'rival');
    const hasNext = vs && no + 1 < RIVALS.length && A.summary().rivalsOpen[no + 1];
    if (vs) lastPick = opened ? no + 1 : no;

    // ごほうびを見る前に次へ進んでも、レベルアップなどを見のがさない
    let party = null;
    const celebrate = () => (party = party || A.celebrate(rewards));
    const then = fn => async () => { A.sfx('tap'); await celebrate(); if (box.isConnected) fn(); };

    const headline = !vs ? `${res.shards}こ とれた！` : won && oni ? ['鬼の ', h('span', { class: 'adv-sp-keep' }, `${name}に`), ' かった！！'] : won ? ['やった！ ', h('span', { class: 'adv-sp-keep' }, `${name}に`), ' かった！'] : loseWords(res.margin).head;
    const newBest = !vs && res.shards > best;
    const stars = won && !oni ? starRow(res.stars) : null, starCount = stars ? res.stars : 0;   // 鬼に★は無い
    const crown = won && oni ? h('p', { class: 'adv-sp-end-oni' }, A.art(ART.oniMark()), h('span', {}, A.rt('鬼に かった '), h('span', { class: 'adv-sp-chunk' }, 'しるしが ついたよ'))) : null;
    const me = h('span', { class: 'adv-sp-end-me' }, A.art(ART.companion(form, happy ? 'trick' : 'happy')));
    const it = h('span', { class: 'adv-sp-end-it' }, A.art(A.rivalArt(no, won ? 'sad' : 'happy')));
    const gain = !happy || xp === 0 ? null : h('p', { class: 'adv-sp-gain' }, 'けいけんち ', h('b', {}, `＋${xp}`));
    // 勧める強さが今と同じなら、変えずに「もういちど」
    // 鬼の時は、勝っても負けても弱い強さへ移さない
    const wish = oni ? null : { easier: 'easy', harder: 'hard' }[res.advice], change = wish && wish !== setup.strength;
    const tip = res.advice !== 'easier' ? null : change ? 'やさしめに すると、あいてが ゆっくりに なるよ' : '小さい 素数から じゅんに、われるか たしかめて みよう';
    const againText = oni ? 'もういちど（鬼）' : !change ? 'もういちど' : wish === 'easy' ? 'やさしめで もういちど' : 'つよめに ちょうせん';
    const again = h('button', { class: `adv-btn${opened ? '' : ' adv-btn--main'}`, onclick: then(() => begin(change ? { ...setup, strength: wish } : setup)) }, A.rt(againText));
    const next = hasNext && (won || opened) ? h('button', { class: `adv-btn${opened ? ' adv-btn--main' : ''}`, onclick: then(() => begin({ mode: 'vs', rival: no + 1, strength: suggestFor(no + 1) })) }, `つぎの あいて ${RIVALS[no + 1].name}`) : null;
    box.classList.add('adv-sp-night', 'adv-sp-end');
    box.append(...[
      h('div', { class: 'adv-sp-end-stage' }, me, it),
      h('h1', {}, headline),
      stars, crown,
      vs ? h('p', { class: 'adv-sp-end-score' }, h('span', {}, 'きみ ', h('b', {}, String(res.me))), h('span', {}, `${name} `, h('b', {}, String(res.cpu))))
        : h('p', { class: 'adv-sp-end-best' }, newBest ? (best ? `じこベスト こうしん！ まえは ${best}こ` : 'はじめての きろく！') : `じこベストは ${best}こ`),
      opened ? h('p', { class: 'adv-sp-end-open' }, `${RIVALS[no + 1].name}が まっているよ`) : null,
      tip ? h('p', { class: 'adv-sp-end-tip' }, A.rt(tip)) : null,
      gain,
      h('div', { class: 'adv-sp-end-acts' }, opened ? [next, again] : [again, next], h('button', { class: 'adv-btn', onclick: then(() => openSelect()) }, 'あいてえらびへ'))
    ].filter(Boolean));

    move(me, [{ transform: 'translateY(60%) scale(.6)' }, { transform: 'translateY(-14%) scale(1.08,.96)', offset: 0.6 }, { transform: 'none' }], { duration: 620 });
    if (stars) [...stars.children].forEach((s, i) => {
      if (i >= res.stars) return;
      move(s, [{ transform: 'scale(3) rotate(-50deg)', opacity: 0 }, { transform: 'scale(.85)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 360, delay: 450 + i * 320, fill: 'backwards' });
      if (!quiet) A.after(690 + i * 320, () => { A.sfx('star'); burst('star', s, { count: 12, power: 0.8 }); });
    });
    if (gain) move(gain, [{ transform: 'translateY(20px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: 500 + starCount * 320 || 500, fill: 'backwards' });
    if (crown) {
      move(crown, [{ transform: 'scale(2.6) rotate(-14deg)', opacity: 0 }, { transform: 'scale(.9)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 480, delay: 500, fill: 'backwards' });
      if (!quiet) {
        A.after(560, () => { A.sfx('levelup'); burst('flame', it, { count: 30, power: 1.8 }); });
        if (moving()) [[0.2, 0.2], [0.8, 0.16], [0.5, 0.1], [0.3, 0.36], [0.74, 0.38]].forEach(([x, y], i) => A.after(700 + i * 200, () => { A.fx.burst('firework', root.innerWidth * x, root.innerHeight * y, { count: 40 }); A.sfx('shard'); }));
      }
    }
    if (newBest && !quiet) A.after(400, () => { A.sfx('levelup'); burst('firework', me); });
    if (!quiet) A.after(moving() ? 900 + (crown ? 900 : won ? starCount * 320 : 600) : 500, celebrate);
  }

  /* ---------- 見本 ---------- */
  // 開いてすぐは時計が 0 に近く、少し前に始まったことにすると負の時刻になる（対戦の中身は 0 から先の時刻だけを受ける）
  const demoNow = () => root.performance.now() + 600000;
  // 決めた種の対戦を、決めた順の手で進める。hands は 'm'（きみ）・'c'（相手）・'z'（とめて、つづける）の並び
  function playedMatch(setup, seed, hands) {
    const play = from => {
      let s = S.speedInit({ ...setup, seed }), t = from;
      const send = event => { s = S.speedStep(s, { t, ...event }).state; };
      send({ type: 'start' });
      t += S.COUNT_MS;
      send({ type: 'tick' });
      for (const c of hands) {
        if (c === 'z') {
          send({ type: 'pause' });
          t += 1000;
          send({ type: 'resume' });
          t += S.RESUME_COUNT_MS;
          send({ type: 'tick' });
          continue;
        }
        t += 2600;
        const p = s.keys.find(k => s.rem % k === 0);
        send({ ...(p ? { type: 'tap', p } : { type: 'declare' }), who: c === 'm' ? 'me' : 'cpu', step: s.step });
        t += S.GAP_MS;
        send({ type: 'tick' });
      }
      return s;
    };
    // 最後の手がちょうど「今」になるように、始めた時刻を決める
    return play(demoNow() - play(0).t);
  }
  const DEMO = { mode: 'vs', rival: 1, strength: 'normal' };
  A.demoScene('speed-select', () => {
    const past = [[0, true, 3], [0, false, 0], [1, false, 0], [1, true, 1]];
    past.forEach(([rival, won, stars], i) => A.commit({ type: 'speedEnd', eid: `demo:speed:${i}`, mode: 'vs', rival, shards: won ? 10 : 7, won, stars, ms: 50000 }));
    A.commit({ type: 'speedEnd', eid: 'demo:speed:solo', mode: 'solo', level: 1, shards: 23, ms: 60000 });
    openSelect(0);
  });
  // ひとりで タイムアタックが 開く前
  A.demoScene('speed-lock', use => {
    use(A.demoState('new'));
    A.commit({ type: 'runEnd', eid: 'demo:speed:lock', mode: 'stage', land: 'pf', stage: 1, cleared: true, stars: 2, xp: { first: 90, retry: 0, bonus: 30, total: 120 }, firstCount: 0, comboMax: 0, ms: 60000 });
    openSelect(0);
  });
  function openMatch(hands, covered) {
    const state = playedMatch(DEMO, 6, hands), still = A.demo.still;
    open(drawMatch, { setup: DEMO, state, still, covered, now: still ? () => state.t : demoNow });
  }
  A.demoScene('speed-match', () => openMatch('mcmcmcmcm'));
  A.demoScene('speed-pause', () => openMatch('mcmcmzcm', true));   // 2回目の「とめる」
  function openEnd(hands, setup = DEMO) {
    const res = S.speedResult(playedMatch(setup, 6, hands));
    open(drawResult, { ...settle({ setup, res, eid: 'demo:speed:end' }), quiet: A.demo.still });
  }
  // 鬼と戦えるのは、1ど かった相手だけ
  const ONI_DEMO = { ...DEMO, strength: 'oni' };
  function beatOnce(oniToo) {
    [0, 1].forEach(rival => A.commit({ type: 'speedEnd', eid: `demo:speed:won:${rival}`, mode: 'vs', rival, strength: 'hard', shards: 10, won: true, stars: 3, ms: 50000 }));
    if (oniToo) A.commit({ type: 'speedEnd', eid: 'demo:speed:oni', mode: 'vs', rival: 0, strength: 'oni', shards: 10, won: true, stars: 0, ms: 50000 });
  }
  A.demoScene('speed-oni', () => {
    beatOnce(true);
    openSelect(0);
    root.document.querySelector('.adv-sp-level[data-level="oni"]').click();
  });
  A.demoScene('speed-oni-match', () => {
    beatOnce();
    const state = playedMatch(ONI_DEMO, 6, 'mcmcmcmcm'), still = A.demo.still;
    open(drawMatch, { setup: ONI_DEMO, state, still, now: still ? () => state.t : demoNow });
  });
  A.demoScene('speed-oni-result', () => { beatOnce(); openEnd('mcmcmmcmcmcmcmmm', ONI_DEMO); });
  A.demoScene('speed-oni-lose', () => { beatOnce(); openEnd('mccmcccmcmccccc', ONI_DEMO); });
  A.demoScene('speed-result', () => openEnd('mcmcmmcmcmcmcmmm'));
  A.demoScene('speed-lose', () => openEnd('mccmcccmcmccccc'));
})(window);
