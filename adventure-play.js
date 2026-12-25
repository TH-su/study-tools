// 冒険モードの、問題を解く画面 play（4つの国・ボス・解説・結果・たからばこ・ちからだめし・塔・リベンジ）。
// 出題・判定・★・経験値は ADV_CORE、記録は ADV_APP.commit に任せ、ここは見せ方と入力だけを受け持つ。
//
// やりかけ（ADV_APP.session）は {runId, mode, params, run, seq, tally}。
//   tally  結果の画面までためる物 {held: 大きいごほうび, xp: 増えた経験値の合計, ms: 遊んだ時間, ended: 終わりの記録が済んだか}
// 流れ: enter → battle（ask 問題を出す → settle 答えが決まる → next）→ showResult。
//   最後の答えが決まった時に終わりの記録まで済ませるので、結果を見る前に閉じてもクリアは消えない。
(function () {
  'use strict';

  const A = window.ADV_APP, C = window.ADV_CORE, S = window.ADV_STATE, ART = window.ADV_ART;
  if (!A || !C || !S || !ART) return;   // 足りない時は、殻が「読みこめませんでした」を出している
  const { h, art } = A;

  const LANDS = {
    pf: { name: '素因数の森', boss: '森の ぬし', ask: 'どの 素数で われる？ もう われなければ「素数だ！」' },
    mul: { name: 'かけ算の峠', boss: '峠の ぬし', ask: '□に 入る 数は いくつかな？' },
    dl: { name: '分配の塔', boss: '塔の ぬし', ask: '□に 入る 数は いくつかな？' },
    kj: { name: 'ことわざの里', boss: '里の ぬし', ask: '4つの 中から えらんでね' }
  };
  const KJ_ASK = {
    m2t: 'この いみの ことばは どれ？', t2m: 'この ことばの いみは どれ？', blank: '〔　〕に 入る ことばは どれ？',
    sim: 'これと にた いみの ことばは どれ？', opp: 'これと はんたいの いみの ことばは どれ？'
  };
  const MODES = ['stage', 'trial', 'tower', 'review', 'chest'];
  const BOSS_STAGE = 8, SHIELDS = 3, REVIEW_MAX = 10, DIGITS_MAX = 7;
  const PF_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'q', 'w', 'e', 'r', 't'];
  const MARKS = { horn: 2, tail: 3, spot: 5 };   // つの・しっぽ・星のもようが表す素数
  const STEP_MS_MAX = 2 * 60000;                 // 1手の間がこれより長い時は、席を外していたとみなす
  const TAP_GUARD_MS = 350;                      // 出たばかりの「つぎへ」を、前の手の続きで押させない
  const LIGHT = ['xp', 'zukan', 'kira', 'secret', 'graduate'];   // その場で見せるごほうび
  const ON_RESULT = ['stars', 'chestReady'];                     // 結果の画面そのものが見せる物
  const QUIT = { title: 'ぼうけんを ここで やめる？', body: 'ここまでの けいけんちは のこるよ。', ok: 'やめる', cancel: 'つづける' };

  const hasKotowaza = () => typeof KOTOWAZA !== 'undefined';
  const questionCtx = () => ({ kotowaza: hasKotowaza() ? KOTOWAZA : [], recent });
  const calm = () => A.motion() === 'reduced';
  const last = list => list[list.length - 1];
  const stageName = stage => (stage === BOSS_STAGE ? 'ボス' : `ステージ${stage}`);
  const isBoss = run => run.mode === 'stage' && run.stage === BOSS_STAGE;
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
  function center(node) {
    const r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, width: r.width };
  }
  function burstAt(node, kind, options) {
    const c = center(node);
    A.fx.burst(kind, c.x, c.y, options);
  }
  // 画面いっぱいの円。殻の入口（ぼうけんに出る・地図の窓）を通らない道でも、同じ切り替えに見せる
  function cover(x, y, land) {
    const disc = h('div', { class: 'adv-iris', 'data-land': land || 'dl', vars: { '--adv-x': `${x}px`, '--adv-y': `${y}px` } });
    document.body.append(disc);
    return disc;
  }
  function uncover(disc) {
    disc.style.setProperty('--adv-x', '50vw');
    disc.style.setProperty('--adv-y', '42vh');
    disc.animate([{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: 460, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' }).onfinish = () => disc.remove();
  }
  function goPlay(root, button, params) {
    if (calm() || (params.mode !== 'chest' && A.summary().limitReached)) { A.go('play', params); return; }
    if (document.querySelector('.adv-iris')) return;   // 二度押し
    const from = center(button), disc = cover(from.x, from.y, params.land);
    A.sfx('go');
    disc.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.6,0,.9,.5)', fill: 'both' }).onfinish = () => {
      if (root.isConnected) A.go('play', params);
      uncover(disc);
    };
  }

  /* ---------- 始められるか・新しい挑戦 ---------- */
  const closed = (title, body) => ({ closed: { title, body } });
  function dueRefs() {
    return S.reviewDue(A.state(), Date.now()).map(r => r.q).filter(q => q.land !== 'kj' || hasKotowaza()).slice(0, REVIEW_MAX);
  }
  function whyClosed({ mode, land, stage }) {
    if (!MODES.includes(mode)) return closed('この ぼうけんは 見つからなかったよ', 'ホームから えらびなおしてね。');
    if (mode !== 'chest' && A.summary().limitReached) return closed('きょうは ここまで。また あした', 'あつめた 物は ずかんで 見られるよ。');
    if (mode === 'review') return dueRefs().length ? null : closed('いま できる リベンジは ないよ', 'まよった 問題は、つぎの日に もどって くるよ。');
    if (mode === 'tower') return null;
    if (!LANDS[land] || !A.state().lands[land].stages[stage]) return closed('この ぼうけんは 見つからなかったよ', 'ホームから えらびなおしてね。');
    if (land === 'kj' && !hasKotowaza()) return closed('ことわざの里は いまは あそべません', 'ページを ひらき直すと、入れるように なるかも しれないよ。');
    if (mode === 'stage' && stage > A.state().lands[land].open) return closed('この マスは まだ とじているよ', '地図で ひらいている マスから すすもう。');
    if (mode === 'chest' && A.state().lands[land].stages[stage].chest !== 'ready') return closed('この たからばこは もう あけたよ', 'ほかの ステージで ★3を とると、また 出てくるよ。');
    return null;
  }
  function newBox({ mode, land, stage, floor }) {
    const s = A.state(), onMap = !['tower', 'review'].includes(mode);
    const params = onMap ? { mode, land, stage } : mode === 'tower' ? { mode, floor: Math.min(floor || s.tower.floor, s.tower.floor) } : { mode };
    const run = C.startRun({
      ...params, rating: s.rating, replayHalf: onMap && s.lands[land].stages[stage].stars === 3, questions: mode === 'review' ? dueRefs() : null
    });
    return { runId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, mode, params, run, tally: { held: [], xp: 0, ms: 0, ended: false } };
  }
  // 再読み込みで戻った時は params がやりかけの物そのもの。ちがう場所を選んで来た時は、新しく始める
  function resumable(params) {
    const box = A.session.get();
    if (!box || !box.run || !box.tally || !box.params || box.mode !== params.mode) return null;
    const same = ['land', 'stage', 'floor'].every(k => box.params[k] === params[k]);
    return params.resume || same ? box : null;
  }
  function drawNext(run) {
    const rng = Math.random;
    if (run.mode !== 'tower' || hasKotowaza()) return C.runNextQuestion(run, rng, questionCtx());
    try {
      return C.runNextQuestion(run, rng, questionCtx());
    } catch (e) {
      // 塔で里の番が来たのに、ことわざのデータが無い。ほかの3つの国の1問に替えて進める
      const land = ['pf', 'mul', 'dl'][(run.floor + run.results.length) % 3];
      const q = C.genQuestion(land, run.rating[land], rng, questionCtx());
      return { ...run, q, play: land === 'pf' ? C.pfStart(q) : { mistakes: 0 }, kira: false, eased: false };
    }
  }

  /* ---------- 共通の絵 ---------- */
  const sky = () => (document.documentElement.dataset.theme === 'night' ? 'yoru' : 'hiru');
  const backdrop = () => h('div', { class: 'adv-play-back', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  const shieldRow = left => h('span', { class: 'adv-play-shields', role: 'img', 'aria-label': `まもり のこり ${left}まい` },
    Array.from({ length: SHIELDS }, (_, i) => h('i', { 'data-broken': i >= left ? '1' : null })));
  const formula = q => `${q.n}＝${q.factors.join('×')}`;
  const answerLine = q => (q.land === 'pf' ? (q.isPrimeCreature ? `${q.n} は 素数` : formula(q)) : q.land === 'kj' ? q.explain.t : filled(q, q.answer));
  // 式は ＝・＋・− の前でだけ折り返す（かっこの中では折らない）。素数がたくさん並ぶ時だけ × の前でも折る
  const formulaParts = text => text.split(text.split('×').length > 6 ? /(?=[＝×])/ : /(?=＝)|(?<=\)|\d)(?=[＋−](?![^(]*\)))/).map(t => h('span', {}, t));
  const formulaSize = text => (text.length > 15 ? 'long' : text.length > 9 ? 'mid' : 'short');

  function praise(q, solvedBy) {
    if (solvedBy === 'shown') return ['いっしょに 見てみよう', 'とき方が わかれば、つぎは きっと できるよ'];
    const what = {
      pf: () => (q.isPrimeCreature ? `${q.n} が 素数だと 見ぬけたね` : last(q.factors) >= 7 ? `${last(q.factors)}で われることに 気づけたね` : `${q.factors.length}つの 素数に わけられたね`),
      mul: () => '大きな かけ算を 自分の 力で けいさん できたね',
      dl: () => 'まとめて かける わざが つかえたね',
      kj: () => 'ことばと いみが つながったね'
    }[q.land]();
    return [solvedBy === 'first' ? 'いっぱつ せいかい！' : 'せいかい！ よく 考えたね', what];
  }

  function kotowazaCard(e) {
    return h('article', { class: 'adv-play-card' },
      h('h2', {}, e.t), h('p', { class: 'adv-play-card-y' }, e.y), h('p', {}, e.m), h('p', { class: 'adv-play-card-e' }, `れい  ${e.e}`));
  }
  function solutionRows(q) {
    if (q.land !== 'pf') return q.explain.map(line => h('li', {}, line));
    return C.pfSolution(q).rows.map(r => h('li', { class: 'adv-play-rung' },
      r.p ? art(ART.shard(r.p), 'adv-play-rung-p') : h('span', { class: 'adv-play-rung-p' }),
      h('b', { class: 'adv-play-rung-n', 'data-last': r.p ? null : '1' }, String(r.n)),
      h('span', {}, r.text)));
  }

  function lightReward(r, q) {
    const secret = { horn: 'つのの ある 生き物は 2で われる', tail: 'しっぽの ある 生き物は 3で われる', spot: '星もようの ある 生き物は 5で われる' };
    return {
      zukan: () => (r.kind === 'prime' ? { picture: ART.shard(Number(r.key)), text: `ずかんに 素数 ${r.key}`, tone: 'star' } : { picture: ART.medal('bronze'), text: `「${r.key}」が ずかんに 入ったよ`, tone: 'star' }),
      kira: () => ({ picture: ART.creature({ n: r.p, land: 'pf', kira: true }), text: `キラの ${r.p} を 見つけた！`, tone: 'kira' }),
      secret: () => ({ picture: ART.creature({ n: MARKS[r.mark], land: 'pf', mood: 'happy' }), text: `ひみつを 見つけた！ ${secret[r.mark]}`, tone: 'kira' }),
      graduate: () => ({ picture: ART.medal('gold'), text: `「${answerLine(q)}」は リベンジ そつぎょう！`, tone: 'win' })
    }[r.type]();
  }

  /* ---------- 戦い ---------- */
  function battle(root, box, fresh) {
    const { runId, mode, params, tally } = box;
    let { run } = box;
    let phase = 'ask';           // 'intro' ボスの登場中 ／ 'ask' 考え中 ／ 'after' 答えが決まった後
    let tick = Date.now(), readyAt = 0, offKeys = () => {};
    let ui = {};                 // 今の問題の部品
    const buddyForm = A.summary().form;

    const title = { stage: () => [LANDS[params.land].name, stageName(params.stage)], trial: () => ['ちからだめし', stageName(params.stage)], tower: () => ['むげんの塔', `${params.floor}階`], review: () => ['リベンジ'], chest: () => ['たからばこ'] }[mode]();
    const h1 = h('h1', {}, title.flatMap((t, i) => [i ? ' ' : null, h('span', {}, t)]));
    const steps = h('p', { class: 'adv-play-steps' });
    const scene = h('div', { class: 'adv-play-scene', 'data-sky': sky() });
    const panel = h('div', { class: 'adv-play-panel' });
    root.append(
      h('header', { class: 'adv-play-head' }, h('button', { class: 'adv-btn adv-btn--back', onclick: quit }, 'やめる'), h1, steps),
      h('div', { class: 'adv-play-body' }, scene, panel));
    A.keys({ Escape: quit });

    /* ---- やりかけ ---- */
    function countTime() {
      const now = Date.now();
      tally.ms += Math.min(now - tick, STEP_MS_MAX);
      tick = now;
    }
    // 書けない時の知らせは commit が出す。やりかけだけが残らなくても、答えた分の記録は残る
    function save() {
      countTime();
      A.session.set({ runId, mode, params, run, seq: run.results.length, tally });
    }
    async function quit() {
      if (tally.ended) { showResult(root, box, run); return; }
      if (!await A.ask(QUIT) || !root.isConnected) return;
      A.session.clear();
      if (params.land) A.go('map', { land: params.land }); else A.go('home');
    }

    /* ---- 上の進み具合と、絵の中の札 ---- */
    function drawSteps() {
      const { total, answered } = C.runSummary(run), now = Math.min(answered + (run.q ? 1 : 0), total);
      steps.replaceChildren(h('span', {}, h('b', {}, String(now)), `/${total}問`),
        h('span', { class: 'adv-play-dots', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, i) => h('i', { 'data-is': run.results[i] ? run.results[i].solvedBy : i === answered && run.q ? 'now' : null }))));
    }
    function drawPips() {
      if (!run.q) { ui.pips.replaceChildren(); return; }
      const limit = C.MISS_LIMIT[run.q.land], left = limit - run.play.mistakes;
      ui.pips.replaceChildren(h('span', {}, 'チャンス'), h('span', { class: 'adv-play-pips', role: 'img', 'aria-label': `あと ${left}回` }, Array.from({ length: limit }, (_, i) => h('i', { 'data-on': i < left ? '1' : null }))));
    }
    function drawCombo(born) {
      const { combo } = C.runSummary(run);
      ui.combo.hidden = combo < 2;
      if (combo < 2) return;
      ui.combo.dataset.hot = combo >= 3 ? '1' : '0';
      ui.combo.replaceChildren(h('i', { class: 'adv-play-flame', 'aria-hidden': 'true' }), h('b', {}, String(combo)), 'コンボ');
      if (!born) return;
      move(ui.combo, POP);
      if (combo >= 3) burstAt(ui.combo, 'flame', { count: 12 + combo * 2 });
      if (combo % 5 !== 0) return;
      const pop = h('b', { class: 'adv-play-times', 'aria-hidden': 'true' }, `×${combo}`);
      const flight = move(pop, [{ transform: 'scale(.2) rotate(-24deg)', opacity: 0 }, { transform: 'scale(1.25) rotate(6deg)', opacity: 1, offset: 0.3 }, { transform: 'scale(1) rotate(-4deg)', opacity: 1, offset: 0.75 }, { transform: 'scale(1.5) translateY(-50px)', opacity: 0 }], { duration: 1300 });
      if (!flight) return;   // 動きを控える時は、上のコンボの札だけで伝わる
      scene.append(pop);
      flight.onfinish = () => pop.remove();
      burstAt(scene, 'star', { count: 26, power: 1.6 });
    }
    function drawBossBar(hurt) {
      const { total, answered, shieldsLeft } = C.runSummary(run), left = total - answered;
      const fill = h('span', { vars: { '--adv-v': left / total } });
      ui.boss.replaceChildren(
        h('span', { class: 'adv-play-boss-name' }, LANDS[run.land].boss),
        h('span', { class: 'adv-play-hp', role: 'img', 'aria-label': `ボスの たいりょく のこり ${left}` }, fill),
        shieldRow(shieldsLeft));
      if (hurt) move(fill, [{ transform: `scaleX(${(left + 1) / total})` }, { transform: `scaleX(${left / total})` }], { duration: 700, delay: 200 });
      if (hurt === 'shown') move(ui.boss.querySelectorAll('.adv-play-shields i')[shieldsLeft], [{ transform: 'scale(1.7) rotate(-14deg)' }, { transform: 'scale(1.2) rotate(12deg)', offset: 0.4 }, { transform: 'none' }], { duration: 700 });
    }

    /* ---- 相手の絵 ---- */
    const bossIsFoe = q => isBoss(run) && q.land !== 'pf';
    const seedOf = q => run.results.length + Array.from(C.questionKey(q)).reduce((n, c) => (n * 31 + c.codePointAt(0)) % 99991, 7);
    function foeArt(q, play, mood) {
      if (bossIsFoe(q)) return art(ART.boss(q.land, mood, LANDS[q.land].boss));
      if (q.land !== 'pf') return art(ART.creature({ land: q.land, n: 1, seed: ui.seed, mood, label: `${LANDS[q.land].name}の 生き物` }));
      return art(ART.creature({ n: play.rem, seed: q.n, land: 'pf', shadow: q.shadow, kira: run.kira, showNumber: true, mood, label: `${play.rem} の 生き物` }));
    }
    function setMood(mood, ms) {
      const { q, foe } = ui;
      foe.firstChild.replaceChildren(foeArt(q, ui.play, mood));
      if (ms) A.after(ms, () => { if (ui.foe === foe && phase === 'ask') foe.firstChild.replaceChildren(foeArt(q, ui.play, 'idle')); });
    }
    // 割るほど小さくなる（いちばん小さくても、体の数が読める大きさまで）
    const bodySize = (q, rem) => (q.land === 'pf' ? 0.66 + 0.34 * Math.log(Math.max(2, rem)) / Math.log(q.n) : 1);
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
    function flyShard(p, slot) {
      if (calm()) return;
      const from = center(ui.foe), to = center(slot), dx = to.x - from.x, dy = to.y - from.y;
      const node = h('span', { class: 'adv-play-fly', 'aria-hidden': 'true', vars: { '--adv-x': `${from.x}px`, '--adv-y': `${from.y}px` } }, art(ART.shard(p)));
      root.append(node);
      move(node, [{ transform: 'scale(.4)' }, { transform: `translate(${dx * 0.2 - 40}px,-70px) scale(1.5) rotate(-120deg)`, offset: 0.4 }, { transform: `translate(${dx}px,${dy}px) scale(1) rotate(0deg)` }], { duration: 560, easing: 'cubic-bezier(.4,0,.6,1)' }).onfinish = () => node.remove();
      move(slot, [{ transform: 'scale(0)' }, { transform: 'scale(0)', offset: 0.7 }, { transform: 'scale(1.3)', offset: 0.85 }, { transform: 'none' }], { duration: 760 });
    }

    /* ---- 相棒のふきだし（問いかけ・ヒント・ほめ言葉） ---- */
    function speak(title, text, mood) {
      ui.talk.replaceChildren(art(ART.companion(buddyForm, mood || 'idle'), 'adv-play-buddy'),
        h('div', { class: 'adv-play-words', 'data-tone': mood === 'happy' || mood === 'trick' ? 'good' : null }, title ? h('b', {}, title) : null, text ? h('p', {}, text) : null));
      move(ui.talk.lastChild, [{ transform: 'translateY(10px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260 });
    }

    /* ---- 問題を出す ---- */
    function ask(entering) {
      run = drawNext(run);
      const q = run.q;
      phase = 'ask';
      root.dataset.land = q.land;
      root.dataset.kind = q.land;
      root.dataset.phase = 'ask';
      ui = { q, play: run.play, seed: seedOf(q), foe: h('div', { class: 'adv-play-foe' }, h('span', { class: 'adv-play-size' })), combo: h('p', { class: 'adv-play-chip adv-play-combo' }), pips: h('p', { class: 'adv-play-chip' }), boss: h('div', { class: 'adv-play-boss' }), talk: h('div', { class: 'adv-play-talk' }) };
      ui.foe.firstChild.append(foeArt(q, run.play, 'idle'));
      ui.foe.style.setProperty('--adv-size', bodySize(q, run.play.rem));
      const behind = isBoss(run) && !bossIsFoe(q) ? art(ART.boss(q.land, 'idle'), 'adv-play-behind') : mode === 'chest' ? art(ART.chest(false), 'adv-play-behind adv-play-behind--chest') : null;
      scene.replaceChildren(...[backdrop(), behind,
        h('div', { class: 'adv-play-chips' }, ui.combo, run.kira ? h('p', { class: 'adv-play-chip' }, 'キラの 生き物！') : null, run.eased ? h('p', { class: 'adv-play-chip' }, 'ヒントつき') : null, ui.pips),
        isBoss(run) ? ui.boss : null, ui.foe].filter(Boolean));
      scene.dataset.behind = !behind ? '' : isBoss(run) ? 'boss' : 'chest';
      if (bossIsFoe(q)) ui.foe.dataset.size = 'big'; else if (behind) ui.foe.dataset.size = 'small';
      drawSteps();
      drawPips();
      drawCombo(false);
      if (isBoss(run)) drawBossBar();

      const pad = { pf: padPf, mul: padNumber, dl: padNumber, kj: padChoice }[q.land](q);
      panel.replaceChildren(ui.talk, ...pad.nodes);
      const known = q.land !== 'pf' && run.play.mistakes > 0;   // 再読み込みの前に出ていたヒントを、もういちど出す
      if (run.eased || known) speak('ヒント', q.hint); else speak(null, q.land === 'kj' ? KJ_ASK[q.form] : LANDS[q.land].ask);
      offKeys = A.keys(pad.keys);
      save();
      keepFocus(pad.head);
      A.say(`${steps.firstChild.textContent}。${pad.words}${run.eased ? `。ヒント。${q.hint}` : ''}`);
      if (!entering) return;
      window.scrollTo(0, 0);
      move(ui.foe, [{ transform: 'translateX(70vw) rotate(14deg)' }, { transform: 'translateX(-5%) scale(1.06,.94)', offset: 0.6 }, { transform: 'translateX(0) scale(.96,1.05)', offset: 0.8 }, { transform: 'none' }], { duration: 560 });
      if (run.kira) { A.sfx('kira'); A.after(420, () => burstAt(ui.foe, 'sparkle', { count: 30, power: 1.8 })); }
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
        bag.setAttribute('aria-label', `かけらの ふくろ。${q.n}＝${taken.concat(rem > 1 ? rem : []).join('×')}`);
        bag.replaceChildren(h('b', {}, String(q.n)), h('span', {}, '＝'),
          ...taken.flatMap((p, i) => [i ? h('span', {}, '×') : null, art(ART.shard(p), 'adv-play-shard')]),
          ...(rem > 1 ? [taken.length ? h('span', {}, '×') : null, h('span', { class: 'adv-play-rem' }, String(rem))] : []).filter(Boolean));
        for (const x of [...bag.childNodes]) if (x.nodeType === Node.TEXT_NODE) x.remove();
      };
      bag.setAttribute('role', 'img');
      drawBag();
      function act(action, button) {
        if (phase !== 'ask') return;
        const before = ui.foe.querySelector('svg'), rem = run.play.rem;
        const r = C.pfAct(q, run.play, action);
        if (r.result === 'ignored') return;
        run = { ...run, play: r.st };
        if (r.result === 'miss') { miss(r.hint, button); return; }
        const p = last(r.st.taken);
        ui.play = r.st;
        drawBag();
        setMood('hit', 480);
        ui.foe.style.setProperty('--adv-size', bodySize(q, r.st.rem));
        dropMarks(before);
        move(ui.foe, SQUASH, { duration: 460 });
        burstAt(ui.foe, 'shards', { count: 16 });
        A.sfx('hit');
        if (r.result === 'finished') { settle(); return; }   // 袋は片づき、かけらは絵の中に全部ならぶ
        flyShard(p, last([...bag.querySelectorAll('.adv-play-shard')]));
        save();
        A.after(140, () => A.sfx('shard'));
        speak(`${rem}÷${p}＝${r.st.rem}`, `小さく なったよ。${r.st.rem}は まだ われるかな？`);
        A.say(`${rem} わる ${p} は ${r.st.rem}`);
      }
      const cols = q.keys.length <= 5 ? q.keys.length : q.keys.length <= 8 ? 4 : 5;
      const buttons = q.keys.map((p, i) => h('button', { class: 'adv-btn adv-play-key', 'aria-label': `${p}で わる`, 'aria-keyshortcuts': PF_KEYS[i], 'data-key': PF_KEYS[i].toUpperCase(), onclick: e => act({ type: 'tap', p }, e.currentTarget), onmousedown: stay },
        art(ART.shard(p))));
      const declare = h('button', { class: 'adv-btn adv-btn--main adv-play-declare', onclick: e => act({ type: 'declare' }, e.currentTarget), onmousedown: stay }, '素数だ！');
      const byKey = (action, button) => () => { root.dataset.keyboard = '1'; act(action, button); };   // キーボードの人だと分かったら、割り当てを見せる
      const keys = { Enter: byKey({ type: 'declare' }, declare), p: byKey({ type: 'declare' }, declare) };
      q.keys.forEach((p, i) => { keys[PF_KEYS[i]] = byKey({ type: 'tap', p }, buttons[i]); });
      return { nodes: [bag, h('div', { class: 'adv-play-keys', vars: { '--adv-cols': cols } }, buttons), declare], keys, head: bag, words: `${run.play.rem} を 素数で わろう` };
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
      const press = d => {
        if (phase !== 'ask' || typed.length >= DIGITS_MAX) return;
        typed = typed === '0' ? d : typed + d;
        A.sfx('tap');
        draw();
      };
      const erase = () => { if (phase === 'ask') { typed = typed.slice(0, -1); A.sfx('tap'); draw(); } };
      const send = () => {
        if (phase !== 'ask') return;
        const r = C.checkNumber(q, typed);
        if (r.empty) { speak(null, '数を 入れてから「こたえる」を おしてね'); A.say('数を 入れてから こたえてね'); move(out, SHAKE); return; }
        if (r.ok) { settle(); return; }
        const tried = typed;
        typed = '';
        draw();
        run = { ...run, play: { ...run.play, mistakes: run.play.mistakes + 1 } };
        miss(q.hint, eq, `${tried} では ないみたい`);
      };
      const digit = d => h('button', { class: 'adv-btn adv-play-digit', onclick: () => press(d), onmousedown: stay }, d);
      const keys = { Enter: send, Backspace: erase, Delete: erase };
      for (const d of '0123456789') keys[d] = () => press(d);
      return {
        nodes: [eq, h('div', { class: 'adv-play-numbers' }, [...'123456789'].map(digit),
          h('button', { class: 'adv-btn adv-play-digit', onclick: erase, onmousedown: stay }, 'けす'), digit('0'),
          h('button', { class: 'adv-btn adv-btn--main adv-play-send', onclick: send, onmousedown: stay }, 'こたえる'))],
        keys, head: eq, words: filled(q, ' しかく ')
      };
    }

    /* ---- ことわざの里 ---- */
    function padChoice(q) {
      const wrong = run.play.wrong || [];
      const ask2 = h('p', { class: 'adv-play-word', 'data-long': q.prompt.length > 16 ? '1' : null }, q.prompt);
      const choose = i => {
        if (phase !== 'ask' || wrong.includes(i)) return;
        if (i === q.answerIndex) { settle(); return; }
        wrong.push(i);
        buttons[i].setAttribute('aria-disabled', 'true');
        run = { ...run, play: { mistakes: run.play.mistakes + 1, wrong } };
        miss(q.hint, buttons[i]);
      };
      const buttons = q.choices.map((text, i) => h('button', { class: 'adv-btn adv-play-choice', 'aria-disabled': wrong.includes(i) ? 'true' : null, onclick: () => choose(i), onmousedown: stay },
        h('span', { class: 'adv-play-choice-no' }, String(i + 1)), h('span', {}, text)));
      const keys = {};
      buttons.forEach((_, i) => { keys[String(i + 1)] = () => choose(i); });
      return { nodes: [ask2, h('div', { class: 'adv-play-choices' }, buttons)], keys, head: ask2, words: `${KJ_ASK[q.form]} ${q.prompt}` };
    }

    /* ---- まちがい・答えが決まった時 ---- */
    function miss(hint, node, first) {
      A.sfx('miss');
      move(node, SHAKE, { duration: 380 });
      if (run.play.mistakes >= C.MISS_LIMIT[run.q.land]) { settle(); return; }
      save();
      setMood('happy', 900);
      move(ui.foe, [{ transform: 'none' }, { transform: 'rotate(-7deg)', offset: 0.3 }, { transform: 'rotate(7deg)', offset: 0.65 }, { transform: 'none' }], { duration: 460 });
      drawPips();
      speak(first ? `おしい！ ${first}` : 'おしい！ もういちど', hint);
      A.say(`おしい！ もういちど。ヒント。${hint}`);
    }
    function answerEvent(r) {
      const { q } = r;
      const visible = q.land === 'pf' && !q.shadow;   // かげの生き物は印が見えないので、「ひみつ」に気づく数には入れない
      return {
        type: 'answer', eid: `${runId}:${run.results.length}`, mode, land: q.land, d: r.d, solvedBy: r.solvedBy, xp: r.xp, combo: r.combo,
        q: mode === 'review' ? run.questions[run.results.length - 1] : C.questionRef(q),
        primes: q.factors || [], kira: r.kira, card: q.land === 'kj' ? q.t : null,
        marks: Object.fromEntries(Object.entries(MARKS).map(([k, p]) => [k, visible && q.n % p === 0]))
      };
    }
    // その場で見せる物を返し、大きい物は結果までためる
    function take(rewards) {
      for (const r of rewards) {
        tally.xp += r.type === 'xp' ? r.n : r.type === 'quest' || r.type === 'questAll' ? r.xp : 0;
        if (!LIGHT.includes(r.type) && !ON_RESULT.includes(r.type)) tally.held.push(r);
      }
      return rewards.filter(r => LIGHT.includes(r.type));
    }
    function endRun() {
      const sum = C.runSummary(run), eid = `${runId}:end`;
      countTime();
      take(A.commit(mode === 'chest'
        ? { type: 'chest', eid, land: params.land, stage: params.stage, solved: sum.cleared }
        : {
            type: 'runEnd', eid, mode, land: params.land, stage: params.stage, floor: params.floor, cleared: sum.cleared, stars: sum.stars,
            firstCount: sum.firstCount, total: sum.total, comboMax: sum.comboMax, bonusXp: sum.bonusXp, ms: tally.ms
          }));
      tally.ended = true;
    }
    function settle() {
      const { q } = run, { mistakes } = run.play;
      const solvedBy = mistakes === 0 ? 'first' : mistakes >= C.MISS_LIMIT[q.land] ? 'shown' : 'retry';
      phase = 'after';
      root.dataset.phase = 'after';
      root.querySelectorAll('.adv-play-fly').forEach(x => x.remove());
      offKeys();
      readyAt = Date.now() + TAP_GUARD_MS;
      recent = recent.concat(C.questionKey(q)).slice(-12);
      run = C.runAnswer(run, { solvedBy });
      const light = take(A.commit(answerEvent(last(run.results))));
      if (C.runSummary(run).done) endRun();
      save();

      const solved = solvedBy !== 'shown', { combo } = last(run.results);
      ui.pips.hidden = true;
      drawSteps();
      drawCombo(solved);
      if (isBoss(run)) drawBossBar(solvedBy);
      drawAfter(q, solvedBy, light);
      if (solved) {
        if (combo > 1) A.sfx('combo', combo); else A.sfx('correct');
        defeat(q, light);
      } else {
        setMood('happy');
      }
    }
    // つぶれてから、はじける。ボスだけは最後の1問まで残る
    function defeat(q, light) {
      const gone = !bossIsFoe(q) || C.runSummary(run).done, { foe } = ui;
      if (q.land !== 'pf') setMood('hit');
      const xp = light.filter(r => r.type === 'xp').reduce((n, r) => n + r.n, 0);
      if (q.land !== 'pf') { move(foe, SQUASH, { duration: 460 }); burstAt(foe, 'star', { count: 14 }); }
      const trophy = h('p', { class: 'adv-play-trophy', 'data-size': formulaSize(answerLine(q)) }, q.land === 'kj' ? art(ART.medal(S.cardRank(A.state().cards[q.t]) || 1), 'adv-play-medal')
        : q.land === 'pf' && !q.isPrimeCreature ? [h('b', {}, `${q.n}＝`), q.factors.map(p => art(ART.shard(p), 'adv-play-shard'))] : h('b', {}, formulaParts(answerLine(q))));
      A.after(calm() ? 0 : 380, () => {
        burstAt(foe, 'shards', { count: 34, power: 1.5 });
        burstAt(foe, gone && isBoss(run) ? 'firework' : 'confetti', { count: 40 });
        if (gone) foe.hidden = true; else setMood('idle');
        if (gone) { scene.append(trophy); move(trophy, POP, { duration: 460 }); }
        if (!xp) return;
        const float = h('p', { class: 'adv-play-gain' }, `けいけんち ＋${xp}`);
        scene.append(float);
        move(float, [{ transform: 'translateY(56px) scale(.6)', opacity: 0 }, { transform: 'translateY(0) scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 620 });
      });
    }
    function drawAfter(q, solvedBy, light) {
      const shown = solvedBy === 'shown', [title, text] = praise(q, solvedBy);
      const { done } = C.runSummary(run);
      const steps2 = h('ol', { class: 'adv-play-solution', hidden: true });
      const openSolution = () => {
        steps2.replaceChildren(...solutionRows(q));
        steps2.hidden = false;
        explain.hidden = true;
        [...steps2.children].forEach((li, i) => move(li, [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, delay: 200 + i * 520 }));
        A.say(steps2.textContent);
      };
      const explain = h('button', { class: 'adv-btn', onclick: () => { A.sfx('tap'); openSolution(); keepFocus(steps2); } }, 'かいせつ');
      const nextButton = h('button', { class: 'adv-btn adv-btn--main', onclick: next }, done ? 'けっかを 見る' : 'つぎへ');
      const lights = light.filter(r => r.type !== 'xp').map(r => lightReward(r, q));
      const line = h('p', { class: 'adv-play-answer', 'data-size': formulaSize(answerLine(q)) }, q.land === 'kj' ? answerLine(q) : formulaParts(answerLine(q)));
      panel.replaceChildren(...[ui.talk,
        q.land === 'kj' ? kotowazaCard(q.explain) : shown ? line : null,
        steps2,
        lights.length ? h('ul', { class: 'adv-chips adv-play-lights' }, lights.map(l => h('li', {}, art(l.picture), h('span', {}, l.text)))) : null,
        shown ? h('p', { class: 'adv-note' }, 'この問題は リベンジに 入れておくね。') : null,
        h('div', { class: 'adv-play-acts' }, q.land === 'kj' ? null : explain, nextButton)].filter(Boolean));
      speak(title, text, shown ? 'idle' : last(run.results).combo >= 3 ? 'trick' : 'happy');
      A.say([title, answerLine(q), text, q.land === 'kj' ? q.explain.m : '', ...lights.map(l => l.text)].filter(Boolean).join('。'));
      if (shown && q.land !== 'kj') openSolution();
      lights.forEach((l, i) => A.after(500 + i * 260, () => A.sfx(l.tone)));
      panel.querySelectorAll('.adv-play-lights li').forEach((li, i) => move(li, RISE, { delay: 500 + i * 260 }));
      offKeys = A.keys({ Enter: next, ' ': next });
      window.scrollTo(0, 0);
      keepFocus(ui.talk);
    }
    function next() {
      if (phase !== 'after' || Date.now() < readyAt) return;
      offKeys();
      A.sfx('tap');
      if (tally.ended) showResult(root, box, run); else ask(true);
    }

    /* ---- ボスの登場 ---- */
    function bossEntrance() {
      const { name, boss } = LANDS[run.land];
      A.say(`${name}の ボス、${boss}が あらわれた！`);
      if (calm()) return;
      phase = 'intro';
      const band = h('div', { class: 'adv-play-intro-band' }, h('span', {}, `${name}の ボス`), h('b', {}, boss));
      const beast = art(ART.boss(run.land, 'idle'), 'adv-play-intro-boss');
      const box2 = h('div', { class: 'adv-play-intro', onclick: () => finish() }, beast, band, h('p', {}, `まもりは ${SHIELDS}まい。${C.runSummary(run).total}問 ときぬこう！`));
      let over = false;
      const finish = () => {
        if (over) return;
        over = true;
        phase = 'ask';
        off();
        box2.remove();
      };
      const off = A.keys({ Enter: finish, ' ': finish });
      root.append(box2);
      move(beast, [{ transform: 'translateY(-90vh) scale(1.2)' }, { transform: 'translateY(0) scale(1.24,.72)', offset: 0.6 }, { transform: 'scale(.94,1.08)', offset: 0.8 }, { transform: 'none' }], { duration: 760, delay: 420 });
      move(band, [{ transform: 'translateX(-110vw) skewX(-8deg)' }, { transform: 'translateX(12px) skewX(-8deg)', offset: 0.8 }, { transform: 'skewX(-8deg)' }], { duration: 480, delay: 950 });
      A.after(880, () => {
        A.sfx('boss');
        burstAt(beast, 'shards', { count: 30, power: 1.6 });
        move(box2, [[0, 0], [-5, 3], [5, -3], [-4, -2], [3, 2], [0, 0]].map(([x, y]) => ({ transform: `translate(${x}px,${y}px)` })), { duration: 420, fill: 'none' });
      });
      A.after(3000, finish);
    }

    live = { get run() { return run; }, panel };
    if (C.runSummary(run).done) {   // 最後の答えの後で閉じて、ひらき直した時
      if (!tally.ended) endRun();
      showResult(root, box, run);
      return;
    }
    ask(fresh);
    if (fresh && isBoss(run)) bossEntrance();
  }
  let live = null;   // 見本の場面だけが使う、今の戦い
  // 押した所へフォーカスを移さない（画面のキーを押した後の Enter が、同じキーをもう一度押してしまうため）
  const stay = e => e.preventDefault();

  /* ---------- 結果 ---------- */
  function headline(mode, params, sum) {
    const name = params.stage ? stageName(params.stage) : '';
    const words = {
      stage: () => (sum.escaped ? ['ボスは にげていった', 'もう一度 ちょうせんしよう。ここまでの けいけんちは のこっているよ。']
        : [params.stage === BOSS_STAGE ? `${LANDS[params.land].boss}に かった！` : `${name} クリア！`, sum.stars === 3 ? 'ぜんぶ いっぱつ！ かんぺきだね' : 'さいごまで ときぬいたね']),
      trial: () => (sum.cleared ? ['ちからだめし ごうかく！', `${name}へ とびこせるように なったよ`] : ['もうすこしで とびこせるよ', `${sum.total}問とも いっぱつで とけると、${name}が ひらくよ`]),
      tower: () => (sum.cleared ? [`${params.floor}階 クリア！`, 'つぎの 階へ のぼれるよ'] : ['この階に もういちど のぼろう', '5問の うち 3問を いっぱつで とくと、つぎの 階へ 行けるよ']),
      review: () => ['リベンジ おわり！', `まよった 問題に ${sum.answered}問 もういちど ちょうせんしたね`],
      chest: () => (sum.cleared ? ['たからばこが ひらいた！', 'むずかしい 問題を よく といたね'] : ['むずかしい 問題に ちょうせんしたね', 'おまけは もらえなかったけれど、とき方が 1つ わかったよ'])
    };
    return words[mode]();
  }
  // 行き先。先頭が主ボタン
  function exits(mode, params, sum) {
    const next = A.summary().next, again = { text: 'もういちど', params }, map = { text: 'ちずへ', view: 'map', land: params.land }, home = { text: 'ホームへ', view: 'home' };
    const retry = { text: 'もういちど ちょうせん', params };
    const canNext = next.land !== 'kj' || hasKotowaza();
    const onward = !canNext ? home : next.kind === 'tower'
      ? { text: 'つぎへ', sub: `つぎは むげんの塔 ${next.floor}階`, params: { mode: 'tower', floor: next.floor } }
      : { text: 'つぎへ', sub: `つぎは ${LANDS[next.land].name} ${stageName(next.stage)}`, params: { mode: 'stage', land: next.land, stage: next.stage } };
    const { floor } = A.state().tower;
    const list = {
      stage: () => (sum.cleared ? [onward, again, map] : [retry, map]),
      trial: () => (sum.cleared ? [onward, map] : [retry, map]),
      tower: () => (sum.cleared ? [{ text: 'つぎの かいへ', params: { mode: 'tower', floor } }, home] : [retry, home]),
      review: () => [onward, home],
      chest: () => [onward, map]
    }[mode]();
    return list.filter((e, i) => list.indexOf(e) === i);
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

  function xpBlock(gained) {
    const now = C.levelFromXp(A.state().xp), before = C.levelFromXp(A.state().xp - gained);
    const rate = v => (v.need ? v.into / v.need : 1);
    const number = h('b', {}, `＋${gained}`), fill = h('span', { class: 'adv-xp-fill', vars: { '--adv-v': rate(now) } });
    return {
      node: h('div', { class: 'adv-play-xp' },
        h('p', {}, h('span', {}, 'けいけんち'), ' ', number), h('p', { class: 'adv-play-lv' }, 'Lv', h('b', {}, String(now.level))),
        h('span', { class: 'adv-xp', 'aria-hidden': 'true' }, fill),
        h('p', { class: 'adv-xp-text' }, now.need ? `次の レベルまで あと ${now.need - now.into}` : 'さいこう レベル！')),
      start(delay) {
        if (calm()) return;
        const up = now.level > before.level;
        move(fill, up ? [{ transform: `scaleX(${rate(before)})` }, { transform: 'scaleX(1)', offset: 0.55 }, { transform: 'scaleX(0)', offset: 0.56 }, { transform: `scaleX(${rate(now)})` }]
          : [{ transform: `scaleX(${rate(before)})` }, { transform: `scaleX(${rate(now)})` }], { duration: 1000, delay });
        number.textContent = '＋0';
        A.after(delay, () => {
          const TICKS = 20;
          let at = 0;
          const stop = A.every(45, () => {
            at += 1;
            number.textContent = `＋${Math.round(gained * at / TICKS)}`;
            if (at % 4 === 0) A.sfx('tap');
            if (at < TICKS) return;
            stop();
            move(number, [{ transform: 'scale(1.5)' }, { transform: 'none' }], { duration: 300 });
          });
        });
      }
    };
  }
  function itemList(items) {
    const primes = Object.entries(items.primes).map(([p, n]) => h('li', {}, art(ART.shard(Number(p), `素数 ${p}`)), h('span', {}, `×${n}`)));
    const kira = items.kiraPrimes.map(p => h('li', {}, art(ART.creature({ n: p, land: 'pf', kira: true, showNumber: true, label: `キラの ${p}` })), h('span', {}, 'キラ')));
    const cards = items.cards.map(t => h('li', {}, art(ART.medal('bronze')), h('span', {}, t)));
    const all = [...kira, ...primes, ...cards];
    return all.length ? h('section', { class: 'adv-play-got' }, h('h2', {}, '手に 入れた 物'), h('ul', { class: 'adv-play-items' }, all)) : null;
  }

  function showResult(root, box, run) {
    const { mode, params, tally } = box, sum = C.runSummary(run);
    A.session.clear();
    const [title, text] = headline(mode, params, sum), bright = sum.cleared || mode === 'review';
    const land = params.land || 'dl';
    root.dataset.land = land;
    root.dataset.phase = 'result';
    const h1 = h('h1', { tabindex: -1 }, title);
    const slots = mode === 'stage' && !sum.escaped ? [1, 2, 3].map(() => art(ART.star(false))) : [];
    const stars = slots.length ? h('div', { class: 'adv-play-stars', role: 'img', 'aria-label': `ほし ${sum.stars}こ` }, slots) : null;
    const hero = mode === 'chest' ? art(ART.chest(false), 'adv-play-hero adv-play-hero--chest')
      : sum.escaped ? art(ART.boss(land, 'happy'), 'adv-play-hero') : art(ART.companion(A.summary().form, bright ? 'happy' : 'idle'), 'adv-play-hero');
    const xp = xpBlock(tally.xp);
    const chestReady = mode === 'stage' && A.state().lands[land].stages[params.stage].chest === 'ready';

    let party = null;   // 大きいごほうび。先にボタンを押されても、見せてから移る
    const celebrate = () => party || (party = A.demo ? Promise.resolve() : A.celebrate(tidy(tally.held)));
    const leave = async (button, to) => {
      A.sfx('tap');
      await celebrate();
      if (!root.isConnected) return;
      if (to.params) goPlay(root, button, to.params); else A.go(to.view, to.land ? { land: to.land } : {});
    };
    const list = exits(mode, params, sum);
    const buttons = list.map((e, i) => h('button', { class: `adv-btn${i === 0 ? ' adv-btn--main' : ''}`, onclick: ev => leave(ev.currentTarget, e) }, e.text));
    const chestButton = chestReady ? h('button', { class: 'adv-btn adv-play-chest', onclick: e => leave(e.currentTarget, { params: { mode: 'chest', land, stage: params.stage } }) }, art(ART.chest(false)), h('span', {}, 'たからばこが 出たよ！ あけてみる')) : null;
    const missed = sum.items.missed.length;

    root.replaceChildren(
      h('div', { class: 'adv-play-finish' },
        h('div', { class: 'adv-play-scene', 'data-sky': sky() }, backdrop(), stars, hero),
        h('div', { class: 'adv-play-report' },
          h1, h('p', { class: 'adv-play-lead' }, text),
          h('p', { class: 'adv-play-first' }, 'いっぱつ ', h('b', {}, String(sum.firstCount)), `/${sum.total}問`, sum.comboMax >= 3 ? h('span', {}, `さいこう ${sum.comboMax}コンボ`) : null),
          xp.node,
          chestButton,
          itemList(sum.items),
          missed && mode !== 'review' ? h('p', { class: 'adv-note' }, `まよった ${missed}問は、あした リベンジ できるよ。`) : null,
          h('div', { class: 'adv-play-exits' }, buttons, list[0].sub ? h('p', { class: 'adv-play-next' }, list[0].sub) : null))));
    A.keys({ Enter: () => leave(buttons[0], list[0]) });
    window.scrollTo(0, 0);
    h1.focus({ preventScroll: true });
    A.say(`${title}。${text}。${stars ? `ほし ${sum.stars}こ。` : ''}いっぱつ ${sum.firstCount}問。けいけんち ${tally.xp}`);

    /* 出す順: ★を1つずつ → 経験値の帯 → ごほうび */
    const at = (ms, fn) => { if (calm()) fn(); else A.after(ms, fn); };
    move(h1, RISE, { duration: 420 });
    move(hero, [{ transform: 'translateY(60%) scale(.8)', opacity: 0 }, { transform: 'translateY(-8%) scale(1.05)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 600 });
    if (bright) A.sfx('win');
    let end = 700;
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
    } else if (sum.cleared) {
      at(end + 80, () => burstAt(hero, 'confetti', { count: sum.stars === 3 ? 110 : 60 }));
    }
    xp.start(end);
    at(end + 1350, celebrate);
  }

  /* ---------- 始められない時 ---------- */
  function notice(root, { title, body }) {
    root.append(h('div', { class: 'adv-trouble' },
      art(ART.companion(A.summary().form, 'sleepy'), 'adv-trouble-art'), h('h1', {}, title), h('p', {}, body),
      h('button', { class: 'adv-btn adv-btn--main', onclick: () => A.go('home') }, 'ホームへ')));
  }

  A.view('play', {
    enter(root, params) {
      const saved = resumable(params), no = saved ? null : whyClosed(params);
      if (no) { notice(root, no.closed); return; }
      battle(root, saved || newBox(params), !saved);
      // ホームの「リベンジ」など、円を閉じずに来た時も、開くところから見せる
      if (!saved && !calm() && !document.querySelector('.adv-iris')) uncover(cover(innerWidth / 2, innerHeight * 0.42, root.dataset.land));
    },
    leave() { live = null; }
  });

  /* ---------- 見本の場面 ---------- */
  // 本物と同じ「やりかけから続ける」道で出す。answers は、もう終わった問題の結果
  function demoPlay({ mode, land, stage, answers, ref, play, kira, tally }) {
    const rng = C.makeRng(20261225), ctx = questionCtx(), params = { mode, land, stage };
    let run = C.startRun({ ...params, rating: A.state().rating });
    for (const solvedBy of answers) run = C.runAnswer(C.runNextQuestion(run, rng, ctx), { solvedBy });
    if (ref) {
      const q = C.questionFromRef(ref, rng, ctx);
      run = { ...run, q, play: { ...(land === 'pf' ? C.pfStart(q) : { mistakes: 0 }), ...play }, kira: Boolean(kira), eased: false };
    } else {
      run = C.runNextQuestion(run, rng, ctx);
    }
    A.session.set({ runId: 'mihon', mode, params, run, seq: run.results.length, tally: { held: [], xp: 0, ms: 0, ended: false, ...tally } });
    A.go('play', { ...params, resume: true });
  }
  const F = 'first';
  A.demoScene('battle-pf', () => demoPlay({ mode: 'stage', land: 'pf', stage: 2, answers: [F, F, F], ref: { land: 'pf', d: 2, n: 60 } }));
  A.demoScene('battle-mul', () => demoPlay({ mode: 'stage', land: 'mul', stage: 3, answers: [F, 'retry'] }));
  A.demoScene('battle-dl', () => demoPlay({ mode: 'stage', land: 'dl', stage: 3, answers: [F, F] }));
  A.demoScene('battle-kj', () => demoPlay({ mode: 'stage', land: 'kj', stage: 2, answers: [F, F, 'retry'] }));
  A.demoScene('boss', () => demoPlay({ mode: 'stage', land: 'pf', stage: 8, answers: [F, 'shown', F, F, F], ref: { land: 'pf', d: 8, n: 2310 } }));
  A.demoScene('explain', () => {
    demoPlay({ mode: 'stage', land: 'pf', stage: 3, answers: [F, F], ref: { land: 'pf', d: 3, n: 84 }, play: { mistakes: 2 } });
    live.panel.querySelector('[aria-label="11で わる"]').click();   // 3回目のまちがいから、本物の道で解き方を出す
  });
  A.demoScene('result', use => {
    use({ ...A.state(), xp: C.totalForLevel(21) - 9 });
    demoPlay({ mode: 'stage', land: 'pf', stage: 6, answers: Array(6).fill(F), tally: { xp: 268, ended: true } });
  });
  A.demoScene('chest', () => demoPlay({ mode: 'chest', land: 'pf', stage: 1, answers: [F], tally: { xp: 72, ended: true } }));
})();
