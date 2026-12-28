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
  const ROAR_MS = 640;             // 上の強さをえらんだ時の、相手の のび上がり
  const FACE_MS = 900, WORDS_MS = 1700, FLINCH_MS = 260;
  const FINISH_MS = 1900;          // 決まってから結果の画面まで
  const HURRY_SECONDS = 5;
  const ROPE_FULL = 6;             // 綱の結び目が はしまで届く点差
  const KEY_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Q', 'W', 'E', 'R', 'T'];
  const missRule = strength => `おてつきすると かけらが ${S.speedPenalty(strength).give}こ あいてに わたる`;
  const STRENGTH = { easy: 'やさしめ', normal: 'ふつう', hard: 'つよめ' };   // 勧めるのは この3つだけ。「鬼」は いつも自分で選ぶ
  // 上の強さ。並びは開く順。開く条件と記録の場所は state の SPEED_TIERS、罰と 数の見せ方は speed の UPPER が持つ
  //   lock 閉じている時の1行 ／ fresh まだ1戦もしていない時の1行 ／ about えらんだ時の、数の出方の1行（無ければ、相手の ひとこと のまま） ／ mark() 印 ／ cry えらんだ時の音 ／ burst その粒
  const UPPER = {
    oni: { name: '鬼', lock: '「鬼」は、1ど かつと ひらくよ', fresh: 'ほんきの はやさだよ', mark: label => ART.oniMark(label), cry: 'boss', burst: 'flame' },
    kami: { name: '神', lock: '「神」は、鬼に 1ど かつと ひらくよ', fresh: '式を 見ぬこう', about: '数が 式で 出るよ。1こ\u00a0とられると のこりが 見える', mark: label => ART.kamiMark(label), cry: 'kira', burst: 'star' },
    zettai: { name: '絶対神', lock: '「絶対神」は、神に 1ど かつと ひらくよ', fresh: '式を 見ぬこう', about: '数が 式で 出るよ。のこりは さいごまで 見えない', mark: label => ART.kamiMark(label), cry: 'kira', burst: 'star' }
  };
  const LEVELS = { ...STRENGTH, ...Object.fromEntries(Object.keys(UPPER).map(k => [k, UPPER[k].name])) };
  // その対戦の、上の強さの名前。ふつうの3つの強さと、ひとりの時は null
  const upperOf = setup => (setup.mode === 'vs' && Object.prototype.hasOwnProperty.call(UPPER, setup.strength) ? setup.strength : null);
  const hasFormula = strength => Boolean(strength && UPPER[strength] && S.UPPER[strength].formula);   // 数を式のすがたで出す強さか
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

  /* ---------- 式（神・絶対神） ---------- */
  const OP_WORDS = { '×': 'かける', '＋': 'たす', '−': 'ひく' };
  // 式の読み上げ。'48の 2じょう ひく 1'
  const showWords = show => show.map((x, i) => (x.t === 'sq' ? 'の 2じょう' : (i ? ' ' : '') + (x.t === 'op' ? OP_WORDS[x.v] : x.v))).join('');
  // 式の字の幅（数字いくつ分か）。記号は数字より広く、右上の2は小さい
  const showWidth = show => show.reduce((n, x) => n + (x.t === 'num' ? String(x.v).length : x.t === 'sq' ? 0.7 : 1.5), 0);
  const showNodes = show => h('span', { class: 'adv-sp-show' }, show.map(x => (x.t === 'sq' ? h('sup', {}, '2') : h('span', x.t === 'op' ? { class: 'adv-sp-op' } : {}, String(x.v)))));
  // 式の正体。もとの式から、途中の分け方を通って、素数まで。折れるのは ＝ の前だけ
  function truthLine({ show, parts, factors }) {
    const rows = [showNodes(show), ...parts.map(row => row.join('×')), factors.join('×')];
    // 2段に分けた時の、長い方の段の幅（em の見つもり）が いちばん短くなる分け方
    const wide = [S.speedShowText(show), ...rows.slice(1)].map((x, i) => x.length * 0.68 + (i ? 1.6 : 0)), sum = list => list.reduce((a, b) => a + b, 0);
    const half = Math.min(...wide.slice(1).map((_, i) => Math.max(sum(wide.slice(0, i + 1)), sum(wide.slice(i + 1)))));
    return h('span', { class: 'adv-sp-truth', role: 'img', vars: { '--adv-digits': half.toFixed(1) }, 'aria-label': truthWords({ show, parts, factors }) }, rows.map((x, i) => [i ? ' ' : null, h('span', { class: 'adv-sp-keep' }, i ? '＝ ' : null, x)]));
  }
  const truthWords = ({ show, parts, factors }) => `${showWords(show)} は ${[...parts, factors].map(row => row.join(' かける ')).join('、')}`;
  // 生き物の絵の種。画面に出ている式の文字だけから作る（数や のこりから作ると、体の形や色で 答えが分かる）
  const seedOf = show => [...S.speedShowText(show)].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) % 9973, 7) + 2;

  // わざの書の説明の1行。1つの式は nowrap のかたまりにして、＝ の前でだけ折れる。² は、大きい式と同じ上つきの 2 で描く
  const BOOK_SUM = /((?:＝ )?[\dab(][\dab²×＋−()]*)/;
  function bookSum(text) {
    const nodes = [...text].map(ch => (ch === '²' ? h('sup', {}, '2') : OP_WORDS[ch] ? h('span', { class: 'adv-sp-op' }, ch) : ch));
    const words = text.includes('²') ? [...text].map(ch => (ch === '²' ? 'の 2じょう' : OP_WORDS[ch] ? ` ${OP_WORDS[ch]} ` : ch)).join('') : null;
    return h('span', { class: 'adv-sp-show', ...(words && { role: 'img', 'aria-label': words }) }, nodes);
  }
  const bookWords = text => text.split(BOOK_SUM).map((t, i) => (i % 2 ? bookSum(t) : t && A.rt(t)));
  // 「、」の後の「55 ＝ 5×11」は、まるごと次の行へ送る。1行に入らない幅の時だけ、中の ＝ の前で折れる。すぐ後ろの「、」も入れる（外に出すと、行の頭に来る）
  const bookLine = text => text.match(/[^、]+、?/g).map((t, i) => (i && /^\d+ ＝ [\d×]+、?$/.test(t) ? h('span', { class: 'adv-sp-chunk' }, bookWords(t)) : bookWords(t)));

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
  function howTo(strength) {
    A.sfx('tap');
    const { restMs, give } = S.speedPenalty(strength), alone = S.speedPenalty(null).give;
    const rows = [
      ['かちかた', `われる 素数を 先に おして、かけらを ${S.GOAL}こ あつめる。もう われなければ「素数だ！」`],
      ['おてつき', `${restMs / 1000}びょう お休み。かけらも ${give}こ あいてへ（ひとりなら ${alone}こ くだける）`],
      ['とめる', `${S.PAUSE_FREE}回までは ただ。つぎからは ${S.PAUSE_COST}こ あいてへ（ひとりなら ${S.PAUSE_COST}こ へる）`],
      ['けいけんち', 'たいけつは、かった時だけ もらえるよ']
    ];
    A.ask({
      title: A.rt('素数スピードの あそびかた'), ok: 'わかった', cancel: null,
      body: h('div', { class: 'adv-sp-how' }, rows.map(([head, text]) => h('div', {}, h('b', {}, head), ' ', h('p', {}, A.rt(text)))))
    });
  }

  /* ---------- わざの書（神・絶対神） ---------- */
  // その相手に出る式の種類だけを、見ぬき方の順に並べる。文と例は speedBook の物（例と同じ数は、対戦に出ない）
  function openBook(rival) {
    A.ask({
      title: 'わざの 書', ok: 'とじる', cancel: null,
      body: h('div', { class: 'adv-sp-book' }, S.speedBook(rival).map(({ title, lines, examples }) => h('section', { class: 'adv-book' },
        h('h3', {}, A.rt(title)),
        h('p', { class: 'adv-sp-book-shows' }, examples.map(({ show }) => h('span', { role: 'img', 'aria-label': showWords(show) }, showNodes(show)))),
        h('ol', { class: 'adv-book-lines' }, lines.map(t => h('li', {}, bookLine(t)))))))
    });
  }
  // 出る式の全部を作るのに時間がかかる（後ろの相手で 0.05秒ほど）ので、強さを選んだ時に先に作っておく
  // 始めるのは、えらんだ相手の のび上がる動きが終わってから（先に始めると、動きが止まって見える）。動きを減らす端末では、待つ動きが無いので すぐ
  // 待ちは、最後に えらんだ分の1つだけ。強さ・相手をえらび直した時は stopWarmUp で取り消す（残すと、後の動きの途中で始まる）
  const warmed = new Set();
  let stopWarmUp = () => {};
  function warmUp(rival) {
    stopWarmUp = A.after(moving() ? ROAR_MS + 60 : 30, () => {
      if (warmed.has(rival)) return;
      warmed.add(rival);
      S.speedFormulas(rival);
    });
  }

  /* ---------- 相手えらび ---------- */
  function drawSelect(box, { pick }) {
    const s = A.state(), sum = A.summary(), openTo = sum.rivalsOpen.lastIndexOf(true);
    const usable = i => Number.isInteger(i) && sum.rivalsOpen[i];
    const TIERS = root.ADV_STATE.SPEED_TIERS;   // ここで読む。記録の部品が読めなかった時も、このファイルは読み込みで止まらない
    // 記録の部品が知らない強さは、ボタンも出さない
    const levels = Object.keys(LEVELS).filter(k => !UPPER[k] || (TIERS[k] && S.UPPER[k] && sum.tiers[TIERS[k].key])), uppers = levels.filter(k => UPPER[k]);
    const tierOf = (k, i) => sum.tiers[TIERS[k].key][i];   // {open: えらべる相手か, wins, losses}
    const beatOf = i => uppers.filter(k => tierOf(k, i).wins > 0);   // 勝った事のある、上の強さ
    let at = [pick, lastPick, openTo].find(usable) || 0, strength = 'easy';
    const recordOf = i => s.speed.rivals[i] || { wins: 0, losses: 0, stars: 0 };
    const lockText = i => (i === 0 || !sum.unlocks.speed ? `Lv${openLevel()} で ひらくよ` : `${RIVALS[i - 1].name}に かつと ひらくよ`);

    const stopped = mark.get();
    if (stopped) mark.set(false);

    const face = h('div', { class: 'adv-sp-hero-art' });
    const words = h('div', { class: 'adv-sp-hero-words' });
    const acts = h('div', { class: 'adv-sp-hero-acts' });
    const tiles = RIVALS.map((r, i) => {
      const locked = !usable(i), stars = recordOf(i).stars, beat = beatOf(i), best = beat[beat.length - 1];
      return h('button', {
        class: 'adv-sp-tile', 'data-locked': locked, 'aria-pressed': 'false',
        'aria-label': `${i + 1}人め ${r.name}、${locked ? 'まだ とじている。' + lockText(i) : `ほし ${stars}こ${beat.map(k => `、${UPPER[k].name}にも かった`).join('')}`}`,
        onclick: () => { A.sfx('tap'); choose(i, true); }
      },
        h('span', { class: 'adv-sp-tile-face' }, A.art(A.rivalArt(i)), locked ? A.art(ART.lockIcon(), 'adv-sp-tile-lock') : best ? A.art(UPPER[best].mark(), `adv-sp-tile-lock${best === 'zettai' ? ' adv-sp-ring2' : ''}`) : null),
        h('span', { class: 'adv-sp-tile-name' }, r.name),
        locked ? null : starRow(stars));
    });

    const record = h('p', { class: 'adv-sp-record' });
    const tagline = h('p', {}), missLine = h('p', {}, missRule(strength));
    const book = h('button', { class: 'adv-btn adv-sp-book-open', onclick: () => { A.sfx('tap'); openBook(at); } }, 'わざの 書');
    function recordLine(i, key) {
      const upper = UPPER[key], mine = upper ? tierOf(key, i) : recordOf(i);
      return [upper ? A.art(upper.mark(upper.name), `adv-sp-record-oni${key === 'zettai' ? ' adv-sp-ring2' : ''}`) : starRow(mine.stars), mine.wins + mine.losses ? `かち ${mine.wins}・まけ ${mine.losses}` : upper ? upper.fresh : 'はじめての あいて'];
    }
    function heroWords(i) {
      const { name } = RIVALS[i];
      if (!usable(i)) return [h('h2', {}, name), h('p', { class: 'adv-sp-lockline' }, lockText(i))];
      return [
        h('h2', {}, name),
        tagline,
        record, book
      ];
    }
    // 相手をえらび直すたびに、その相手に勧める強さから始める
    // 経験値が はんぶんになる時の1行。ふつうの3つの強さは★3の相手、上の強さは halfWins 回 勝った相手
    const halfLine = (i, key) => (UPPER[key] ? (tierOf(key, i).wins >= TIERS[key].halfWins ? `${UPPER[key].name}に ${TIERS[key].halfWins}かい かった あいては けいけんち はんぶん` : null) : recordOf(i).stars === 3 ? '★3の あいては けいけんち はんぶん' : null);
    function strengthPicker(i, half) {
      const best = suggestFor(i), isLocked = key => Boolean(UPPER[key]) && !tierOf(key, i).open, nextLock = uppers.find(isLocked);
      const buttons = levels.map(key => {
        const locked = isLocked(key), upper = UPPER[key];
        return h('button', {
          class: 'adv-sp-level', 'data-level': key, 'aria-disabled': locked ? 'true' : null,
          onclick: () => { A.sfx('tap'); if (locked) A.toast(upper.lock); else { set(key); if (upper) roar(key); } }
        }, LEVELS[key], locked ? A.art(ART.lockIcon(), 'adv-sp-level-lock') : null);
      });
      function set(key) {
        strength = key;
        buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(levels[k] === key)));
        const line = halfLine(i, key), formula = hasFormula(key);
        if (half) { half.textContent = line || ''; half.hidden = !line; }
        face.toggleAttribute('data-oni', key === 'oni');
        face.toggleAttribute('data-kami', formula);
        tagline.replaceChildren(formula ? A.rt(UPPER[key].about) : RIVALS[i].tagline);
        missLine.textContent = missRule(key);
        record.replaceChildren(...recordLine(i, key));
        book.hidden = !formula;
        stopWarmUp();
        if (formula) warmUp(i);
      }
      // 上の強さを選んだ時は、相手が大きく のび上がり、鬼なら炎、神なら星が上がる
      function roar(key) {
        const upper = UPPER[key], mine = tierOf(key, i);
        A.sfx(upper.cry);
        move(face.firstChild, [{ transform: 'none' }, { transform: 'scale(1.1,.84)', offset: 0.2 }, { transform: 'translateY(-8%) scale(1.16,1.22) rotate(-4deg)', offset: 0.5 }, { transform: 'none' }], { duration: ROAR_MS });
        burst(upper.burst, face, { count: 26, power: 1.6 });
        A.say(`${upper.name}。${upper.about ? `${upper.about}。${missRule(key)}。` : ''}${mine.wins + mine.losses ? `かち ${mine.wins}・まけ ${mine.losses}` : key === 'oni' ? 'ほんきの はやさ' : upper.fresh}`);
      }
      set(best);
      return h('div', { class: 'adv-sp-strength', role: 'group', 'aria-label': 'あいての つよさ' },
        h('p', {}, h('b', {}, 'あいての つよさ'), ' ', h('span', {}, `おすすめは ${STRENGTH[best]}`)), h('div', { class: 'adv-sp-levels', 'data-many': levels.length > 4 }, buttons),
        nextLock ? h('p', { class: 'adv-sp-level-note' }, nextLock === 'oni' ? UPPER.oni.lock : A.rt(UPPER[nextLock].lock)) : null);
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
      const best = s.speed.soloBest[i + 1], half = levels.some(key => halfLine(i, key)) ? h('p', { class: 'adv-sp-half' }) : null;
      return [
        half,
        strengthPicker(i, half),
        h('button', { class: 'adv-btn adv-btn--main', onclick: () => begin({ mode: 'vs', rival: i, strength }) }, `${RIVALS[i].name}と たいけつ`),
        soloButton(i, `${i + 1}の だん・${S.LIMIT_MS.solo / 1000}びょう・${best ? `じこベスト ${best}こ` : 'まだ きろくなし'}`)
      ].filter(Boolean);
    }
    function choose(i, byHand) {
      stopWarmUp();   // とじている相手には 強さのボタンが無いので、ここでも取り消す
      at = i;
      strength = 'easy';   // 前の相手で えらんだ強さを残さない。開いている相手なら、この後 おすすめの強さになる
      if (usable(i)) lastPick = i;
      tiles.forEach((t, k) => t.setAttribute('aria-pressed', String(k === at)));
      const picture = A.art(A.rivalArt(i));
      face.replaceChildren(picture);
      face.toggleAttribute('data-locked', !usable(i));
      face.removeAttribute('data-oni');
      face.removeAttribute('data-kami');
      tagline.textContent = RIVALS[i].tagline;
      missLine.textContent = missRule(strength);
      book.hidden = true;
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
          h('button', { class: 'adv-btn adv-sp-help', 'aria-label': 'あそびかた', onclick: () => howTo(strength) }, h('b', {}, '？'), h('span', {}, 'あそびかた')),
          h('div', {}, h('p', {}, A.rt(`われる 素数を 先に おして、かけらを ${S.GOAL}こ あつめた方が かち`)), missLine))),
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
    const vs = setup.mode === 'vs', no = rivalOf(setup), name = RIVALS[no].name, upper = upperOf(setup), formula = hasFormula(upper);
    const { restMs, give } = S.speedPenalty(vs ? setup.strength : null);   // おてつきの休みと、わたる こ数（ひとりの時は、くだける こ数）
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
    // 式の時だけある、とった素数の札。取られた順に並び、色と、取った方の側（きみ＝左・あいて＝右）を さす三角で、だれの物か分かる
    const gems = formula ? h('span', { class: 'adv-sp-gems' }) : null;
    const taken = formula ? h('div', { class: 'adv-sp-taken', role: 'img' }, h('span', { class: 'adv-sp-taken-name' }, A.rt('とった 素数')), gems) : null;
    const stage = h('div', { class: 'adv-sp-stage' }, creature, number, taken || '', count);
    const line = h('p', { class: 'adv-sp-line' });
    const keyButtons = state.keys.map((p, i) => onPress(h('button', { class: 'adv-sp-key', 'aria-label': `${p}で わる`, 'aria-keyshortcuts': KEY_NAMES[i], 'data-key': KEY_NAMES[i] },
      A.art(ART.shard(p))), () => tap(i)));
    const declareButton = onPress(h('button', { class: 'adv-btn adv-btn--main adv-sp-declare', 'aria-keyshortcuts': 'Enter P' }, A.rt('素数だ！'), h('kbd', { 'aria-hidden': 'true' }, 'Enter')), () => declare());
    const iceSub = h('span', { class: 'adv-sp-ice-sub' });
    const ice = h('div', { class: 'adv-sp-ice', hidden: true }, h('span', { class: 'adv-sp-ring' }), h('span', {}, 'おてつき', iceSub));
    const pad = h('div', { class: 'adv-sp-pad' }, h('div', { class: 'adv-sp-keys', 'data-six': state.keys.length === 6, vars: { '--adv-per-row': state.keys.length > 6 ? Math.ceil(state.keys.length / 2) : 6 } }, keyButtons), declareButton, ice);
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
    if (upper) box.dataset.tier = upper;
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
    // おてつきの罰。持ち主の枠から lost こ はがれて、相手の枠へ got こ 渡る。持ち分より多く渡る分は、相手の枠の近くに あらわれて入る
    function flyLoot(from, to, { got, lost }) {
      if (!moving()) return;
      for (let i = 0; i < got; i++) {
        const delay = i * STAGGER_MS, taken = i < lost, goal = sides[to].slots.children[state.points[to] - got + i], b = spotOf(goal);
        const slot = taken ? sides[from].slots.children[state.points[from] + lost - 1 - i] : null;
        carry(taken ? spotOf(slot) : { x: b.x, y: b.y + 90 }, b, taken ? from : to, sides[to].face, delay);
        slotPop(goal, delay);
      }
      for (let i = 0; i < lost; i++) sides[from].slots.children[state.points[from] + lost - 1 - i].animate([{ transform: 'scale(1.9)' }, { transform: 'scale(.5)', offset: 0.5 }, { transform: 'none' }], { duration: 320, delay: i * STAGGER_MS });
    }
    // 罰で実際に動いた こ数。got 入った数・lost 減った数。式の時は fx に付いて来る（持ち分や 10こで止まるので、同じとは限らない）
    const movedBy = ({ got = give, lost, taken }) => ({ got, lost: lost === undefined ? (taken ? give : 0) : lost });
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
      number({ n, show }) {
        A.sfx(counted ? 'go' : 'tap');
        if (counted) keyButtons.forEach((b, i) => move(b, [{ transform: 'scale(.88)' }, { transform: 'scale(1.07)', offset: 0.5 }, { transform: 'none' }], { duration: 300, delay: 18 * i }));
        counted = false;
        mood.creature = null;
        drawCreature();
        const inn = [{ transform: 'translateY(-70%) scale(.7,1.25)', opacity: 0 }, { transform: 'translateY(4%) scale(1.14,.84)', opacity: 1, offset: 0.55 }, { transform: 'translateY(-3%) scale(.97,1.05)', offset: 0.78 }, { transform: 'none', opacity: 1 }];
        move(creature.firstChild, inn, { duration: 380 });
        move(number, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 260 });
        A.say(show ? showWords(show) : String(n));
      },
      take({ who, by, p, rem, point }) {
        const known = rem !== null;   // のこりを言ってよいか（神は1こ取られるまで、絶対神は最後まで言わない）
        if (!formula) dropMarks(rem * p, rem);
        flyShard(who, p, point);
        feel(who, 'happy', FACE_MS);
        if (vs) feel(who === 'me' ? 'cpu' : 'me', who === 'me' ? 'sad' : 'idle', FACE_MS);
        feel('creature', 'hit', FLINCH_MS);
        tell(by === 'declare' ? `${nameOf(who)}が 素数 ${p}を みぬいた！` : known ? `${nameOf(who)}が ${p}！ ${rem * p}÷${p}＝${rem}` : `${nameOf(who)}が ${p}を とった！`, who);
        A.sfx(who === 'me' ? 'combo' : 'hit', point);
        burst('shards', creature, { count: who === 'me' ? 14 : 8, power: who === 'me' ? 0.9 : 0.6 });
        drawCreature();
        move(creature.firstChild, [{ transform: 'scale(1.32,.62)' }, { transform: 'scale(.86,1.16)', offset: 0.45 }, { transform: 'none' }], { duration: 340 });
        move(number, [{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 240, easing: POP });
        move(sides[who].face, [{ transform: 'none' }, { transform: 'translateY(-22%) scale(1.12)', offset: 0.35 }, { transform: 'none' }], { duration: 420 });
        const { me, cpu } = state.points;
        A.say(`${vs ? `${me}たい${cpu}` : `${me}こ`}${formula ? `。${takenWords(S.speedView(state, now()).kami)}` : ''}${known && rem > 1 ? `。のこり ${rem}` : ''}`);
      },
      clear({ who, n, show, parts, factors }) {
        const list = show ? factors : factorsOf(n, state.keys);
        if (show) {
          tell({ show, parts, factors }, who);
          A.say(`${state.points.me}たい${state.points.cpu}。${truthWords({ show, parts, factors })}`);
        } else if (list.length > 1) tell(`${n}＝${list.join('×')}`, who);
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
          tell(gift ? `${name}が おてつき！ ${movedBy(gift).got}こ もらった！` : `${name}が おてつき！ いまの うち！`, 'me');
          return;
        }
        A.sfx('miss');
        // 氷の結晶は、盤の四すみから。まん中の「おてつき」の字に かからないように
        const r = pad.getBoundingClientRect();
        for (const [x, y] of [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]]) A.fx.burst('frost', x, y, { count: 6, power: 0.45 });
        move(pad, [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 320 });
        move(sides.me.face, [0, -9, 8, -6, 3, 0].map(x => ({ transform: `translateX(${x}%) rotate(${x / 2}deg)` })), { duration: 420 });
        iceSub.textContent = !gift ? '' : gift.to !== 'none' ? `${movedBy(gift).got}こ ${name}へ` : gift.taken ? `${give}こ くだけた` : '';
        tell(rem === null ? (by === 'declare' ? 'まだ われるよ' : `${p}では われないよ`) : by === 'declare' ? `${rem}は まだ われるよ` : `${rem}は ${p}で われないよ`, 'cpu');
        if (!gift) A.say(`おてつき。${words.value}`);
      },
      gift(f) {
        const { to, taken } = f, moved = movedBy(f);
        if (to === 'none') {
          if (taken) {
            if (moving()) shatter(spotOf(sides.me.score), 0);
            showChange('me', `−${give}`);
          }
          A.say(`おてつき。${words.value}${taken ? `。かけらが ${give}こ くだけた。${state.points.me}こ` : ''}`);
          return;
        }
        const gets = to === 'you' ? 'me' : 'cpu', gives = gets === 'me' ? 'cpu' : 'me', { me, cpu } = state.points;
        flyLoot(gives, gets, moved);
        showChange(gets, `＋${moved.got}`);
        if (taken) showChange(gives, `−${moved.lost}`);
        feel(gets, 'happy', FACE_MS + 300);
        if (gives === 'cpu') feel('cpu', 'sad', restMs + FACE_MS);   // 氷がとけた後の顔
        A.say(gives === 'me' ? `おてつき。${words.value}。かけらが ${moved.got}こ ${name}に わたった。${me}たい${cpu}` : `${words.value} ${me}たい${cpu}`);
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
    // 式の時の体は、式の文字だけで決まり、1こ取られても変わらない（形・大きさ・色から、数も のこりも読めない）。つの・しっぽなどの印は flat が消す（種は答えと関係の無い数なので、出すと うその手がかりになる）
    function drawCreature() {
      const { n, rem, kami } = S.speedView(state, now());   // 見せてよい物だけ。state の数は読まない
      if (formula ? !kami : n === null) return;
      const now1 = current(mood.creature, now()), feeling = now1 ? now1.value : 'idle', seed = formula ? seedOf(kami.show) : n;
      put('creature', `${state.questionNo}:${formula ? '' : rem}:${feeling}`, () => {
        const picture = A.art(ART.creature({ n: formula ? seed : rem, seed, land: 'pf', mood: feeling, hints: S.RIVALS[no].hints, flat: Boolean(upper) })), old = creature.querySelector('.adv-art');
        if (old) old.replaceWith(picture); else creature.prepend(picture);
      });
    }
    function lastOf(v) {
      if (!vs || v.phase === 'done') return '';
      const mine = v.me === S.GOAL - 1, its = v.cpu === S.GOAL - 1;
      if (v.overtime || (mine && its)) return 'both';
      return mine ? 'me' : its ? 'cpu' : '';
    }
    // 式の時の、大きい数の所。のこりが出るまでは式、出た後は のこりの数、取り切った後と、対戦が終わった後は空
    function paintFormula({ phase, rem, kami }) {
      const show = !kami || phase === 'gap' || phase === 'done' || rem === 1 ? null : rem === null ? kami.show : [{ t: 'num', v: rem }];
      put('number', show ? S.speedShowText(show) : '', () => {
        number.replaceChildren(...(show ? [rem === null ? h('span', { role: 'img', 'aria-label': showWords(show) }, showNodes(show)) : String(rem)] : []));
        number.toggleAttribute('data-show', Boolean(show) && rem === null);
        number.style.setProperty('--adv-digits', show ? Math.max(2, showWidth(show)) : 2);
      });
      const list = kami ? kami.taken : [];
      put('taken', kami ? list.map(x => x.who + x.p).join() : null, () => {
        taken.toggleAttribute('data-off', !kami);
        taken.setAttribute('aria-label', kami ? takenWords(kami) : 'とった 素数');
        gems.replaceChildren(...list.map(x => h('b', { 'data-who': x.who, 'data-land': x.who === 'cpu' ? 'mul' : null }, String(x.p))));
      });
    }
    const takenWords = kami => {
      const of = who => kami.taken.filter(x => x.who === who).map(x => x.p).join('、');
      return ['とった 素数', of('me') && `きみ ${of('me')}`, of('cpu') && `${name} ${of('cpu')}`].filter(Boolean).join('。') + (kami.taken.length ? '' : '。まだ ない');
    };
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
      if (formula) paintFormula(v);
      else put('number', v.hidden || v.rem === 1 ? '' : String(v.rem), x => {
        number.textContent = x;
        number.style.setProperty('--adv-digits', Math.max(2, x.length));
      });
      if (!v.hidden) drawCreature();
      const over = v.phase === 'done';
      put('ice', over ? 0 : Math.ceil(v.freeze.me / TICK_MS), x => {
        ice.hidden = x === 0;
        ice.style.setProperty('--adv-v', x * TICK_MS / restMs);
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
      put('line', say1 ? `${say1.who}|${say1.value.show ? S.speedShowText(say1.value.show) : say1.value}` : `|${v.phase === 'count' ? 'よーい……' : LAST_WORDS[shown.last]}`, () => {
        if (say1 && say1.value.show) line.replaceChildren(truthLine(say1.value));   // 取り切った式の正体
        else line.replaceChildren(A.rt(say1 ? say1.value : v.phase === 'count' ? 'よーい……' : LAST_WORDS[shown.last]));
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
      if (upper) {   // 上の強さは、相手の後ろから炎（神は星）が上がって始まる
        A.sfx(UPPER[upper].cry);
        A.after(420, () => burst(UPPER[upper].burst, sides.cpu.face, { count: 30, power: 1.8 }));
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
    const won = vs && res.won, happy = won || !vs, upper = upperOf(setup), title = upper && UPPER[upper].name;
    // クエストの分も足した合計。経験値は、ここでだけ見せる（帯には出ない）
    const xp = rewards.reduce((n, r) => n + (r.type === 'xp' ? r.n : ['quest', 'questAll'].includes(r.type) ? r.xp : 0), 0);
    const opened = rewards.some(r => r.type === 'unlock' && r.what === 'rival');
    const hasNext = vs && no + 1 < RIVALS.length && A.summary().rivalsOpen[no + 1];
    if (vs) lastPick = opened ? no + 1 : no;

    // ごほうびを見る前に次へ進んでも、レベルアップなどを見のがさない
    let party = null;
    const celebrate = () => (party = party || A.celebrate(rewards));
    const then = fn => async () => { A.sfx('tap'); await celebrate(); if (box.isConnected) fn(); };

    const headline = !vs ? `${res.shards}こ とれた！` : won && upper ? [upper === 'oni' ? '鬼の ' : A.rt(`${title}の `), h('span', { class: 'adv-sp-keep' }, `${name}に`), ' かった！！'] : won ? ['やった！ ', h('span', { class: 'adv-sp-keep' }, `${name}に`), ' かった！'] : loseWords(res.margin).head;
    const newBest = !vs && res.shards > best;
    const stars = won && !upper ? starRow(res.stars) : null, starCount = stars ? res.stars : 0;   // 上の強さに★は無い
    const crown = won && upper ? h('p', { class: 'adv-sp-end-oni' }, A.art(UPPER[upper].mark(), upper === 'zettai' ? 'adv-sp-ring2' : ''), h('span', {}, A.rt(`${title}に かった `), h('span', { class: 'adv-sp-chunk' }, 'しるしが ついたよ'))) : null;
    const me = h('span', { class: 'adv-sp-end-me' }, A.art(ART.companion(form, happy ? 'trick' : 'happy')));
    const it = h('span', { class: 'adv-sp-end-it' }, A.art(A.rivalArt(no, won ? 'sad' : 'happy')));
    const gain = !happy || xp === 0 ? null : h('p', { class: 'adv-sp-gain' }, 'けいけんち ', h('b', {}, `＋${xp}`));
    // 勧める強さが今と同じなら、変えずに「もういちど」
    // 上の強さの時は、勝っても負けても弱い強さへ移さない
    const wish = upper ? null : { easier: 'easy', harder: 'hard' }[res.advice], change = wish && wish !== setup.strength;
    const tip = res.advice !== 'easier' ? null : hasFormula(upper) ? '「わざの 書」を 読むと、式の 見ぬき方が わかるよ' : change ? 'やさしめに すると、あいてが ゆっくりに なるよ' : '小さい 素数から じゅんに、われるか たしかめて みよう';
    const againText = upper ? `もういちど（${title}）` : !change ? 'もういちど' : wish === 'easy' ? 'やさしめで もういちど' : 'つよめに ちょうせん';
    const again = h('button', { class: `adv-btn${opened ? '' : ' adv-btn--main'}`, onclick: then(() => begin(change ? { ...setup, strength: wish } : setup)) }, A.rt(againText));
    const next = hasNext && (won || opened) ? h('button', { class: `adv-btn${opened ? ' adv-btn--main' : ''}`, onclick: then(() => begin({ mode: 'vs', rival: no + 1, strength: suggestFor(no + 1) })) }, `つぎの あいて ${RIVALS[no + 1].name}`) : null;
    // 出た式の正体。まけても、ここで見ぬき方を たしかめられる
    // わざの書。負けて案内する時は、式の一覧より上（ボタンの並び）に置く
    const book = res.list ? h('button', { class: 'adv-btn', onclick: then(() => openBook(no)) }, 'わざの 書') : null, guided = book && res.advice === 'easier';
    const truth = res.list ? h('section', { class: 'adv-sp-end-list' }, h('h2', {}, '式の 正体'), h('ol', {}, res.list.map(f => h('li', {}, truthLine(f)))), guided ? null : book) : null;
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
      h('div', { class: 'adv-sp-end-acts' }, opened ? [next, again] : [again, next], guided ? book : null, h('button', { class: 'adv-btn', onclick: then(() => openSelect()) }, 'あいてえらびへ')),
      truth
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
        A.after(560, () => { A.sfx('levelup'); burst(UPPER[upper].burst, it, { count: 30, power: 1.8 }); });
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
  // 鬼と戦えるのは、1ど かった相手だけ。神は鬼に、絶対神は神に、1ど かった相手だけ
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
  const KAMI_DEMO = { mode: 'vs', rival: 3, strength: 'kami' }, ZETTAI_DEMO = { ...KAMI_DEMO, strength: 'zettai' };
  function beatUppers(rivals, tops) {
    for (const rival of rivals) for (const strength of ['hard', ...tops]) A.commit({ type: 'speedEnd', eid: `demo:speed:${strength}:${rival}`, mode: 'vs', rival, strength, shards: 10, won: true, stars: strength === 'hard' ? 3 : 0, ms: 50000 });
  }
  function pickKami() {
    beatUppers([0, 1, 2, 3], ['oni']);
    A.commit({ type: 'speedEnd', eid: 'demo:speed:kami', mode: 'vs', rival: 0, strength: 'kami', shards: 10, won: true, stars: 0, ms: 50000 });
    openSelect(3);
    doc.querySelector('.adv-sp-level[data-level="kami"]').click();
  }
  function kamiMatch(setup, hands, tops) {
    beatUppers([0, 1, 2, 3], tops);
    const state = playedMatch(setup, 6, hands), still = A.demo.still;
    open(drawMatch, { setup, state, still, now: still ? () => state.t : demoNow });
  }
  const kamiEnd = hands => { beatUppers([0, 1, 2, 3], ['oni']); openEnd(hands, KAMI_DEMO); };
  A.demoScene('speed-kami', pickKami);
  A.demoScene('speed-kami-book', () => { pickKami(); doc.querySelector('.adv-sp-book-open').click(); });
  A.demoScene('speed-kami-match', () => kamiMatch(KAMI_DEMO, 'mcmcmcmcm', ['oni']));
  A.demoScene('speed-zettai-match', () => kamiMatch(ZETTAI_DEMO, 'mcmcmcmcm', ['oni', 'kami']));
  A.demoScene('speed-kami-result', () => kamiEnd('mcmcmmcmcmcmcmmm'));
  A.demoScene('speed-kami-lose', () => kamiEnd('mccmcccmcmccccc'));
  A.demoScene('speed-result', () => openEnd('mcmcmmcmcmcmcmmm'));
  A.demoScene('speed-lose', () => openEnd('mccmcccmcmccccc'));
})(window);
