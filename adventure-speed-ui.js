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
  const FACE_MS = 900, WORDS_MS = 1700, FLINCH_MS = 260;
  const FINISH_MS = 1900;          // 決まってから結果の画面まで
  const HURRY_SECONDS = 5;
  const ROPE_FULL = 6;             // 綱の結び目が はしまで届く点差
  const KEY_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Q', 'W', 'E', 'R', 'T'];
  const MISS_RULE = 'おてつきすると かけらが 1こ あいてに わたる';
  const STRENGTH = { easy: 'やさしめ', normal: 'ふつう', hard: 'つよめ' };
  const RIVALS = ART.RIVALS;
  const openLevel = () => root.ADV_CORE.UNLOCK_LEVEL.speed;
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

  // 対戦を始める道は、ここ1つだけ。setup は {mode:'vs', rival, strength} か {mode:'solo', level}
  function begin(setup) {
    if (A.summary().limitReached) { A.showLimit(); return; }
    A.sfx('go');
    const seed = Math.floor(Math.random() * 2 ** 31);
    open(drawMatch, { setup, state: S.speedInit({ ...setup, seed }), now: () => root.performance.now() });
  }

  /* ---------- 相手えらび ---------- */
  function drawSelect(box, { pick }) {
    const s = A.state(), sum = A.summary(), openTo = sum.rivalsOpen.lastIndexOf(true);
    const usable = i => Number.isInteger(i) && sum.rivalsOpen[i];
    let at = [pick, lastPick, openTo].find(usable) || 0, strength = 'easy';
    const recordOf = i => s.speed.rivals[i] || { wins: 0, losses: 0, stars: 0 };
    const lockText = i => (i === 0 || !sum.unlocks.speed ? `Lv${openLevel()} で ひらくよ` : `${RIVALS[i - 1].name}に かつと ひらくよ`);

    const stopped = mark.get();
    if (stopped) mark.set(false);

    const face = h('div', { class: 'adv-sp-hero-art' });
    const words = h('div', { class: 'adv-sp-hero-words' });
    const acts = h('div', { class: 'adv-sp-hero-acts' });
    const tiles = RIVALS.map((r, i) => {
      const locked = !usable(i), stars = recordOf(i).stars;
      return h('button', {
        class: 'adv-sp-tile', 'data-locked': locked, 'aria-pressed': 'false',
        'aria-label': `${i + 1}人め ${r.name}、${locked ? 'まだ とじている。' + lockText(i) : `ほし ${stars}こ`}`,
        onclick: () => { A.sfx('tap'); choose(i, true); }
      },
        h('span', { class: 'adv-sp-tile-face' }, A.art(A.rivalArt(i)), locked ? A.art(ART.lockIcon(), 'adv-sp-tile-lock') : null),
        h('span', { class: 'adv-sp-tile-name' }, r.name),
        locked ? null : starRow(stars));
    });

    function heroWords(i) {
      const { name, tagline } = RIVALS[i], mine = recordOf(i);
      if (!usable(i)) return [h('h2', {}, name), h('p', { class: 'adv-sp-lockline' }, lockText(i))];
      return [
        h('h2', {}, name),
        h('p', {}, tagline),
        h('p', { class: 'adv-sp-record' }, starRow(mine.stars), mine.wins + mine.losses ? `かち ${mine.wins}・まけ ${mine.losses}` : 'はじめての あいて')
      ];
    }
    // 相手をえらび直すたびに、その相手に勧める強さから始める
    function strengthPicker(i) {
      const best = suggestFor(i);
      const buttons = Object.entries(STRENGTH).map(([key, text]) => h('button', { class: 'adv-sp-level', onclick: () => { A.sfx('tap'); set(key); } }, text));
      function set(key) {
        strength = key;
        buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(Object.keys(STRENGTH)[k] === key)));
      }
      set(best);
      return h('div', { class: 'adv-sp-strength', role: 'group', 'aria-label': 'あいての つよさ' },
        h('p', {}, h('b', {}, 'あいての つよさ'), ' ', h('span', {}, `おすすめは ${STRENGTH[best]}`)), h('div', { class: 'adv-sp-levels' }, buttons));
    }
    function heroActs(i) {
      if (!sum.unlocks.speed) return [h('button', { class: 'adv-btn adv-btn--main', onclick: () => { A.sfx('tap'); A.go('home'); } }, `ぼうけんで Lv${openLevel()}に なろう`)];
      if (!usable(i)) return [h('button', { class: 'adv-btn', onclick: () => { A.sfx('tap'); choose(openTo, true); } }, `${RIVALS[openTo].name}に いどむ`)];
      const best = s.speed.soloBest[i + 1];
      return [
        recordOf(i).stars === 3 ? h('p', { class: 'adv-sp-half' }, '★3の あいては けいけんち はんぶん') : null,
        strengthPicker(i),
        h('button', { class: 'adv-btn adv-btn--main', onclick: () => begin({ mode: 'vs', rival: i, strength }) }, `${RIVALS[i].name}と たいけつ`),
        h('button', { class: 'adv-btn adv-sp-solo', onclick: () => begin({ mode: 'solo', level: i + 1 }) },
          h('span', {}, 'ひとりで タイムアタック'),
          h('span', { class: 'adv-sp-solo-sub' }, `${i + 1}の だん・${S.LIMIT_MS.solo / 1000}びょう・${best ? `じこベスト ${best}こ` : 'まだ きろくなし'}`))
      ].filter(Boolean);
    }
    function choose(i, byHand) {
      at = i;
      if (usable(i)) lastPick = i;
      tiles.forEach((t, k) => t.setAttribute('aria-pressed', String(k === at)));
      const picture = A.art(A.rivalArt(i));
      face.replaceChildren(picture);
      face.toggleAttribute('data-locked', !usable(i));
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
        h('div', { class: 'adv-sp-about' }, h('p', {}, A.rt(`われる 素数を 先に おして、かけらを ${S.GOAL}こ あつめた方が かち`)), h('p', {}, MISS_RULE))),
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

  // now は進むだけの時計。still（見本の止め絵）の時は、時計も相手も動かさない
  function drawMatch(box, { setup, state: first, now, still }) {
    const vs = setup.mode === 'vs', no = rivalOf(setup), name = RIVALS[no].name;
    const form = A.summary().form, best = vs ? 0 : A.state().speed.soloBest[setup.level] || 0;
    const eid = `speed:${A.clock().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
    let state = first, step = first.step;
    let stopTick = () => {}, stopCpu = null, turn = 0, lean = null;
    let mood = { me: null, cpu: null, creature: null }, words = null, change = { me: null, cpu: null };   // それぞれ {value, until}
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
    const goOn = h('button', { class: 'adv-btn adv-btn--main', onclick: () => resume() }, 'つづける');
    const cover = h('div', { class: 'adv-sp-night adv-sp-cover', hidden: true },
      A.art(ART.companion(form, 'sleepy'), 'adv-sp-cover-art'),
      h('h2', {}, 'とめているよ'), h('p', {}, '「つづける」を おすまで、時計も あいても うごかないよ'),
      h('div', { class: 'adv-sp-cover-acts' }, goOn, h('button', { class: 'adv-btn', onclick: () => quit() }, 'やめる')));
    box.classList.add('adv-sp-match');
    box.append(h('h1', { class: 'adv-hide' }, vs ? `${name}と たいけつ` : 'ひとりで タイムアタック'), field, cover);

    /* 出来事を1つ進める。時計・自分の手・相手の手・止める・つづける が、全部ここを通る */
    function send(event) {
      const r = S.speedStep(state, { t: now(), ...event });
      state = r.state;
      if (r.cpu === 'replan') planCpu();
      for (const f of r.fx) PLAY[f.type](f, r.fx);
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
    // おてつきの罰。持ち主の枠から1こ はがれて、相手の枠へ渡る。0こだった時（taken が false）は、相手の枠の近くに あらわれて入る
    function flyLoot(from, to, taken) {
      if (!moving()) return;
      const lost = sides[from].slots.children[state.points[from]], goal = sides[to].slots.children[state.points[to] - 1], b = spotOf(goal);
      const a = taken ? spotOf(lost) : { x: b.x, y: b.y + 90 };
      const gem = h('i', { class: 'adv-sp-loot', 'data-who': taken ? from : to, 'data-land': 'mul', vars: { '--adv-x': a.x + 'px', '--adv-y': a.y + 'px' } });
      box.append(gem);
      const dx = b.x - a.x, dy = b.y - a.y;
      gem.animate([
        { transform: 'scale(.4)', easing: 'cubic-bezier(.2,1.4,.4,1)' },
        { transform: 'translateY(34px) scale(1.25) rotate(-16deg)', offset: 0.34, easing: 'cubic-bezier(.6,0,.8,.5)' },
        { transform: `translate(${dx * 0.55}px,${dy * 0.55 + 46}px) scale(1.1) rotate(${dx < 0 ? -150 : 150}deg)`, offset: 0.7, easing: 'cubic-bezier(.3,.5,.6,1)' },
        { transform: `translate(${dx}px,${dy}px) scale(.4) rotate(${dx < 0 ? -360 : 360}deg)` }
      ], { duration: GIFT_MS, fill: 'forwards' }).onfinish = () => gem.remove();
      goal.animate([{ transform: 'scale(0)' }, { transform: 'scale(2.1)', offset: 0.45 }, { transform: 'none' }], { duration: 360, delay: GIFT_MS - 30, fill: 'backwards' });
      if (taken) lost.animate([{ transform: 'scale(1.9)' }, { transform: 'scale(.5)', offset: 0.5 }, { transform: 'none' }], { duration: 320 });
      A.after(GIFT_MS, () => {
        A.fx.burst('sparkle', b.x, b.y, { count: 12, power: 0.7 });
        move(sides[to].face, [{ transform: 'none' }, { transform: 'translateY(-18%) scale(1.1)', offset: 0.35 }, { transform: 'none' }], { duration: 380 });
      });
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
    const PLAY = {
      count({ n }) {
        A.sfx('count');
        count.textContent = n;
        move(count, [{ transform: 'scale(1.7)', opacity: 1, easing: OUT }, { transform: 'scale(.92)', opacity: 1, offset: 0.24 }, { transform: 'none', opacity: 1, offset: 0.36 }, { transform: 'none', opacity: 1, offset: 0.84 }, { transform: 'scale(.7)', opacity: 0.2 }], { duration: 960, easing: 'linear', fill: 'backwards' });
      },
      number({ n, step: no1 }) {
        A.sfx(no1 === 1 ? 'go' : 'tap');
        if (no1 === 1) keyButtons.forEach((b, i) => move(b, [{ transform: 'scale(.88)' }, { transform: 'scale(1.07)', offset: 0.5 }, { transform: 'none' }], { duration: 300, delay: 18 * i }));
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
      // 罰のかけらが動く時は、すぐ後に gift が来る（ひとりの時と延長の間は来ない）。読み上げは、続けて出すと前の文が消えるので1回にまとめる
      miss({ who, by, rem, p }, all) {
        const gift = all.some(f => f.type === 'gift');
        if (who === 'cpu') {
          A.sfx('star');
          burst('frost', sides.cpu.face);
          tell(gift ? `${name}が おてつき！ 1こ もらった！` : `${name}が おてつき！ いまの うち！`, 'me');
          return;
        }
        A.sfx('miss');
        // 氷の結晶は、盤の四すみから。まん中の「おてつき」の字に かからないように
        const r = pad.getBoundingClientRect();
        for (const [x, y] of [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]]) A.fx.burst('frost', x, y, { count: 6, power: 0.45 });
        move(pad, [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 320 });
        move(sides.me.face, [0, -9, 8, -6, 3, 0].map(x => ({ transform: `translateX(${x}%) rotate(${x / 2}deg)` })), { duration: 420 });
        iceSub.textContent = gift ? `1こ ${name}へ` : '';
        tell(by === 'declare' ? `${rem}は まだ われるよ` : `${rem}は ${p}で われないよ`, 'cpu');
        if (!gift) A.say(`おてつき。${words.value}`);
      },
      gift({ to, taken }) {
        const gets = to === 'you' ? 'me' : 'cpu', gives = gets === 'me' ? 'cpu' : 'me', { me, cpu } = state.points;
        flyLoot(gives, gets, taken);
        showChange(gets, '＋1');
        if (taken) showChange(gives, '−1');
        feel(gets, 'happy', FACE_MS + 300);
        if (gives === 'cpu') feel('cpu', 'sad', S.FREEZE_MS + FACE_MS);   // 氷がとけた後の顔
        A.say(gives === 'me' ? `おてつき。${words.value}。かけらが 1こ ${name}に わたった。${me}たい${cpu}` : `${words.value} ${me}たい${cpu}`);
      },
      overtime() { A.sfx('boss'); A.say('えんちょう。つぎの 1こで きまる'); },
      pause() {
        dropCpu();
        stopTick();
        cover.hidden = false;
        field.inert = true;
        goOn.focus({ preventScroll: true });
      },
      resume() {
        cover.hidden = true;
        field.inert = false;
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
        const picture = A.art(ART.creature({ n: state.rem, seed: state.n, land: 'pf', mood: feeling, hints: S.RIVALS[no].hints })), old = creature.querySelector('.adv-art');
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
    function finish() {
      dropCpu();
      stopTick();
      const res = S.speedResult(state);
      pad.inert = stopButton.disabled = true;
      const done = settle({ setup, res, eid });
      if (!done) return;   // ほかの まどで 記録が 入れかわった。殻がホームへ移す
      const cheer = vs ? res.won : true;
      words = { value: !vs ? `${res.shards}こ とれたよ` : res.timeUp ? 'じかんで きまり' : `${res.won ? 'きみ' : name}が ${S.GOAL}こ そろえた`, who: cheer ? 'me' : 'cpu', until: Infinity };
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
    if (still) { paint(); return; }
    startTick();
    if (state.t === null) {
      send({ type: 'start' });
      move(sides.me.box, [{ transform: 'translateX(-110%)' }, { transform: 'none' }], { duration: 520, easing: POP });
      move(sides.cpu.box, [{ transform: 'translateX(110%)' }, { transform: 'none' }], { duration: 520, easing: POP });
    } else {
      planCpu();
      paint();
    }
    if (doc.hidden || (A.covered && A.covered())) pause();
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
    const won = vs && res.won, happy = won || !vs;
    // クエストの分も足した合計。経験値は、ここでだけ見せる（帯には出ない）
    const xp = rewards.reduce((n, r) => n + (r.type === 'xp' ? r.n : ['quest', 'questAll'].includes(r.type) ? r.xp : 0), 0);
    const opened = rewards.some(r => r.type === 'unlock' && r.what === 'rival');
    const hasNext = vs && no + 1 < RIVALS.length && A.summary().rivalsOpen[no + 1];
    if (vs) lastPick = opened ? no + 1 : no;

    // ごほうびを見る前に次へ進んでも、レベルアップなどを見のがさない
    let party = null;
    const celebrate = () => (party = party || A.celebrate(rewards));
    const then = fn => async () => { A.sfx('tap'); await celebrate(); if (box.isConnected) fn(); };

    const headline = !vs ? `${res.shards}こ とれた！` : won ? ['やった！ ', h('span', { class: 'adv-sp-keep' }, `${name}に`), ' かった！'] : loseWords(res.margin).head;
    const newBest = !vs && res.shards > best;
    const stars = won ? starRow(res.stars) : null;
    const me = h('span', { class: 'adv-sp-end-me' }, A.art(ART.companion(form, happy ? 'trick' : 'happy')));
    const it = h('span', { class: 'adv-sp-end-it' }, A.art(A.rivalArt(no, won ? 'sad' : 'happy')));
    const gain = xp === 0 ? null : h('p', { class: 'adv-sp-gain' }, 'けいけんち ', h('b', {}, `＋${xp}`));
    // 勧める強さが今と同じなら、変えずに「もういちど」
    const wish = { easier: 'easy', harder: 'hard' }[res.advice], change = wish && wish !== setup.strength;
    const tip = res.advice !== 'easier' ? null : change ? 'やさしめに すると、あいてが ゆっくりに なるよ' : '小さい 素数から じゅんに、われるか たしかめて みよう';
    const againText = !change ? 'もういちど' : wish === 'easy' ? 'やさしめで もういちど' : 'つよめに ちょうせん';
    const again = h('button', { class: `adv-btn${opened ? '' : ' adv-btn--main'}`, onclick: then(() => begin(change ? { ...setup, strength: wish } : setup)) }, againText);
    const next = hasNext && (won || opened) ? h('button', { class: `adv-btn${opened ? ' adv-btn--main' : ''}`, onclick: then(() => begin({ mode: 'vs', rival: no + 1, strength: suggestFor(no + 1) })) }, `つぎの あいて ${RIVALS[no + 1].name}`) : null;
    box.classList.add('adv-sp-night', 'adv-sp-end');
    box.append(...[
      h('div', { class: 'adv-sp-end-stage' }, me, it),
      h('h1', {}, headline),
      stars,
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
    if (gain) move(gain, [{ transform: 'translateY(20px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: 500 + res.stars * 320 || 500, fill: 'backwards' });
    if (newBest && !quiet) A.after(400, () => { A.sfx('levelup'); burst('firework', me); });
    if (!quiet) A.after(moving() ? 900 + (won ? res.stars * 320 : 600) : 500, celebrate);
  }

  /* ---------- 見本 ---------- */
  // 開いてすぐは時計が 0 に近く、少し前に始まったことにすると負の時刻になる（対戦の中身は 0 から先の時刻だけを受ける）
  const demoNow = () => root.performance.now() + 600000;
  // 決めた種の対戦を、決めた順の手で進める。hands は 'm'（きみ）と 'c'（相手）の並び
  function playedMatch(setup, seed, hands) {
    const play = from => {
      let s = S.speedInit({ ...setup, seed }), t = from;
      const send = event => { s = S.speedStep(s, { t, ...event }).state; };
      send({ type: 'start' });
      t += S.COUNT_MS;
      send({ type: 'tick' });
      for (const c of hands) {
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
  A.demoScene('speed-match', () => {
    const state = playedMatch(DEMO, 6, 'mcmcmcmcm');
    const still = A.demo.still;
    open(drawMatch, { setup: DEMO, state, still, now: still ? () => state.t : demoNow });
  });
  A.demoScene('speed-result', () => {
    const res = S.speedResult(playedMatch(DEMO, 6, 'mcmcmmcmcmcmcmmm'));
    open(drawResult, { ...settle({ setup: DEMO, res, eid: 'demo:speed:end' }), quiet: A.demo.still });
  });
})(window);
