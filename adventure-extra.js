// 図鑑・むげんの塔の入口・せってい・おうちの方へ（書き出し・読み込み・やり直し）。殻の口は adventure-app.js の頭のコメント。
// 記録の部品（ADV_STATE など）には画面を開いた時に初めて触る（部品が1つ欠けても、読み込みでは落ちない）。
// 端末に置くのは advcfg_zukan だけ: { tab: 開いていた種類, seen: { 種類: [番号…] } }。番号は素数の数・札の並びの番号など。名前や記録は置かない。
(function (root) {
  'use strict';

  const A = root.ADV_APP;
  if (!A) return;
  const { h, art, rt } = A, doc = root.document;

  const LANDS = Object.keys(A.lands);
  const landName = land => A.lands[land].name;
  const topStep = () => root.ADV_CORE.towerD(Infinity);   // いちばん上の段
  const hasKotowaza = () => typeof KOTOWAZA !== 'undefined';
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const percent = (part, all) => Math.round((part / all) * 100);

  /* ---------- 共通の部品 ---------- */
  const pageHead = (title, to, label) => h('header', { class: 'adv-head' },
    h('button', { class: 'adv-btn adv-btn--back', onclick: () => { A.sfx('tap'); A.go(to || 'home'); } }, label || 'ホーム'),
    h('h1', {}, rt(title)));

  // 見るだけの窓（とじる の1ボタン）。body は殻が <p> の中に入れるので、span で組む
  const showSheet = (title, body) => { A.ask({ title, body, ok: 'とじる', cancel: null }); };
  const pair = (label, value) => h('span', {}, h('span', {}, label), h('b', {}, value));

  // 1つを選ぶ並び。矢印キーの動きは、端末のラジオボタンに任せる
  function choices({ legend, note, options, value, pick }) {
    const name = 'adv-pick-' + legend;
    return h('fieldset', { class: 'adv-pick' },
      h('legend', {}, legend),
      note ? h('p', { class: 'adv-note' }, note) : null,
      h('div', { class: 'adv-pick-row' }, options.map(([v, text]) => h('label', { class: 'adv-pick-one' },
        h('input', { type: 'radio', name, checked: v === value, onclick: () => pick(v) }),
        h('span', {}, text)))));
  }
  // 記録がほかのまどで入れかわっていて書けなかった時は false（音も粒も出さない。殻がホームへ移す）
  const setOne = (key, v) => A.state().settings[key] === v || A.commit({ type: 'settings', patch: { [key]: v } }) !== null;
  // ふりがなは作る時に決まるので、設定を変えた時は今の画面の分を作り直す
  const redoFurigana = box => { for (const el of box.querySelectorAll('.adv-rt')) el.replaceWith(rt(el.textContent)); };

  /* ---------- せってい ---------- */
  let saveName = null;   // 打ちかけの名前。画面を離れる時にも書く
  function nameField() {
    const { NAME_MAX } = root.ADV_STATE;
    let saved = A.state().name, typed = false, stopWaiting = null;
    const note = h('p', { class: 'adv-note', id: 'adv-set-name-note', role: 'status' }, `${NAME_MAX}文字まで。書かなくても いいよ。`);
    const input = h('input', { id: 'adv-set-name', type: 'text', autocomplete: 'off', placeholder: 'れい  ハル', 'aria-describedby': 'adv-set-name-note', value: saved });
    const clip = () => Array.from(input.value.trim()).slice(0, NAME_MAX).join('');
    saveName = () => {
      const name = clip();
      if (!typed || name === saved) return;   // 前の決まりで付けた長い名前を、開いただけで切らない
      if (A.commit({ type: 'profile', name }) === null) return;
      saved = name;
      note.textContent = name ? 'なまえを かえたよ' : 'なまえを 消したよ';
    };
    input.addEventListener('input', e => {
      typed = true;
      if (stopWaiting) stopWaiting();
      if (!e.isComposing) stopWaiting = A.after(500, saveName);
    });
    input.addEventListener('change', () => {
      const tooLong = Array.from(input.value.trim()).length > NAME_MAX;
      saveName();
      input.value = saved;
      if (tooLong) note.textContent = `${NAME_MAX}文字までに したよ`;
    });
    return h('div', { class: 'adv-pick' }, h('label', { class: 'adv-pick-name', for: 'adv-set-name' }, 'なまえ'), input, note);
  }

  A.view('settings', {
    enter(box) {
      const now = A.state().settings;
      const link = (href, text) => h('li', {}, h('a', { class: 'adv-btn', href }, text));
      box.append(pageHead('せってい'), h('div', { class: 'adv-page adv-set' },
        nameField(),
        choices({
          legend: '音', options: [['off', 'なし'], ['low', '小'], ['mid', 'ふつう']], value: now.sound,
          pick: v => { if (setOne('sound', v)) A.sfx('correct'); }
        }),
        choices({
          legend: 'うごき', note: 'ひかえめに すると、ゆれや 粒が 出なくなるよ。', options: [['full', 'ふつう'], ['reduced', 'ひかえめ']], value: now.motion,
          pick: v => { if (setOne('motion', v)) A.fx.burst('sparkle', root.innerWidth / 2, root.innerHeight / 2); }
        }),
        choices({
          legend: '空', note: 'じどうは、端末の 明るさに 合わせるよ。', options: [['auto', 'じどう'], ['day', 'ひる'], ['night', 'よる']], value: now.sky,
          pick: v => setOne('sky', v)
        }),
        choices({
          legend: 'ふりがな', note: rt('れい  素因数の森・分配の塔'), options: [[true, 'つける'], [false, 'つけない']], value: now.furigana,
          pick: v => { if (setOne('furigana', v)) redoFurigana(box); }
        }),
        choices({
          legend: 'あいての つよさ', note: rt('素数スピードで きょうそうする あいての はやさ。'), options: [['easy', 'やさしめ'], ['normal', 'ふつう'], ['hard', 'つよめ']], value: now.cpu,
          pick: v => setOne('cpu', v)
        }),
        h('section', { class: 'adv-set-more' },
          h('h2', { class: 'adv-h2' }, 'おうちの 人と いっしょに'),
          h('p', { class: 'adv-note' }, rt('学習の 記録・1日の 回数・記録の 控えは ここから。')),
          h('button', { class: 'adv-btn', onclick: () => { A.sfx('tap'); A.go('parent'); } }, 'おうちの方へ')),
        h('section', { class: 'adv-set-more' },
          h('h2', { class: 'adv-h2' }, 'ほかの 勉強アプリ'),
          h('ul', { class: 'adv-set-links' },
            link('prime-factorization.html', '素因数分解・二桁の掛け算'), link('distributive-law.html', '分配法則ラボ'), link('kotowaza-jiten.html', 'ことわざじてん')))));
      A.keys({ Escape: () => A.go('home') });
    },
    leave() { saveName(); }
  });

  /* ---------- おうちの方へ: 学習の記録 ---------- */
  const WEEK = '日月火水木金土';
  function dayText(day) {
    const d = new Date(Date.parse(day + 'T00:00:00Z'));
    return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${WEEK[d.getUTCDay()]}）`;
  }
  const minutesText = ms => (ms <= 0 ? '—' : ms < 60000 ? '1分未満' : `${Math.round(ms / 60000)}分`);
  const rateText = c => (c.n ? `${percent(c.first, c.n)}%` : '—');

  const table = (caption, heads, rows, cls) => h('table', { class: 'adv-tbl ' + (cls || '') },
    h('caption', { class: 'adv-hide' }, caption),
    h('thead', {}, h('tr', {}, heads.map(t => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, rows.map(([first, ...rest]) => h('tr', {}, h('th', { scope: 'row' }, first), rest.map(c => h('td', {}, c))))));

  function landStats(s) {
    const total = land => Object.values(s.stats[land]).reduce((a, c) => ({ n: a.n + c.n, first: a.first + c.first }), { n: 0, first: 0 });
    const used = LANDS.filter(l => total(l).n > 0);
    return h('section', {},
      h('h2', {}, '教科ごとの記録'),
      h('p', { class: 'adv-note' }, '「いっぱつ」は、1回目で正解した問題です。'),
      table('教科ごとの問題数といっぱつの割合', ['教科', '問題数', 'いっぱつ'], LANDS.map(l => [landName(l), `${total(l).n}問`, rateText(total(l))])),
      used.length ? h('details', { class: 'adv-more' },
        h('summary', {}, '段ごとの内訳を見る'),
        h('p', { class: 'adv-note' }, `段は1〜${topStep()}で、大きいほど難しい問題です。${root.ADV_CORE.RULES.BOSS_STAGE}までは、ステージの番号とほぼ同じです。`),
        used.map(l => [h('h3', {}, landName(l)), table(`${landName(l)}の段ごとの内訳`, ['難しさの段', '問題数', 'いっぱつ'],
          Object.entries(s.stats[l]).sort((a, b) => a[0] - b[0]).map(([d, c]) => [`段${d}`, `${c.n}問`, rateText(c)]))])) : null);
  }

  function dailyRecord(s, today) {
    const S = root.ADV_STATE;
    const days = Array.from({ length: 14 }, (_, i) => S.addDays(today, -i)).map(day => ({ day, ...(own(s.days, day) || { solved: 0, first: 0, ms: 0 }) }));
    const most = Math.max(1, ...days.map(d => d.solved)), sum = key => days.reduce((n, d) => n + d[key], 0);
    return h('section', {},
      h('h2', {}, '直近14日'),
      h('p', {}, `${days.filter(d => d.solved > 0).length}日遊び、${sum('solved')}問に取り組みました（いっぱつ ${sum('first')}問・${sum('ms') ? minutesText(sum('ms')) : '0分'}）。`),
      table('日ごとの問題数と時間', ['日', '問題数', '時間'], days.map(d => [
        dayText(d.day),
        h('span', { class: 'adv-bar' }, h('span', { class: 'adv-bar-fill', 'aria-hidden': 'true', vars: { '--adv-v': d.solved / most } }), h('span', {}, `${d.solved}問`)),
        minutesText(d.ms)]), 'adv-tbl--days'),
      h('p', { class: 'adv-note' }, '時間は、最後まで終えたステージや対戦の分だけを数えています。'));
  }

  const QUESTION_TEXT = { pf: q => `${q.n} の素因数分解`, mul: q => q.prompt, dl: q => q.prompt, kj: q => `「${q.t}」` };
  function weakPoints(weak, today) {
    const review = r => h('li', {}, h('b', {}, QUESTION_TEXT[r.land](r.q)), h('span', { class: 'adv-note' }, `${landName(r.land)}・${r.due <= today ? 'もう解けます' : `次は ${dayText(r.due)}`}`));
    const FIRST = 5, rest = weak.reviews.slice(FIRST);
    return h('section', {},
      h('h2', {}, '苦手なところ'),
      weak.levels.length
        ? h('ul', { class: 'adv-weak' }, weak.levels.map(w => h('li', {},
          h('b', {}, `${landName(w.land)} 段${w.d}`), h('span', {}, `いっぱつ ${percent(w.first, w.n)}%（${w.n}問のうち${w.first}問）`))))
        : h('p', {}, '5問以上取り組んで、いっぱつが6割に届かない段は、いまはありません。'),
      h('h3', {}, `もう一度出る問題 ${weak.reviews.length}問`),
      weak.reviews.length ? h('ul', { class: 'adv-weak' }, weak.reviews.slice(0, FIRST).map(review)) : h('p', {}, 'まちがえた問題は、ここに並びます。'),
      rest.length ? h('details', { class: 'adv-more' }, h('summary', {}, `残りの${rest.length}問を見る`), h('ul', { class: 'adv-weak' }, rest.map(review))) : null);
  }

  /* ---------- おうちの方へ: 記録の控え ---------- */
  const FILE_MAX = 2 * 1024 * 1024;
  const FILE_ERRORS = {
    json: '冒険モードの記録として読めませんでした。書き出したファイル（または文字の全部）かどうかを確かめてください。',
    shape: '冒険モードの記録ではないようです。書き出したファイルかどうかを確かめてください。',
    newer: 'もっと新しい版のアプリで書き出した記録です。このページを開き直して新しくしてから、もう一度お試しください。',
    big: '2MBを超えているので読みませんでした。冒険モードの記録は、ふつう1MBもありません。',
    unreadable: 'ファイルを開けませんでした。もう一度選んでください。'
  };
  const KEPT = 'いまの記録は、そのまま残っています。';
  const REPLACE_ERRORS = {
    full: '保存する場所が足りず、入れかえませんでした。', newer: '新しい版の記録が保存されているので、入れかえませんでした。',
    invalid: 'この記録は使えませんでした。', none: '戻せる控えが見つかりませんでした。'
  };

  // 記録の要点。どの記録に入れかわるのかを、押す前に見くらべるため
  function digest(s) {
    const last = Object.keys(s.days).filter(d => s.days[d].solved > 0).sort().pop();
    return `${s.name || '名前なし'}・レベル${root.ADV_CORE.levelFromXp(s.xp).level}・経験値${s.xp}・${last ? `最後に遊んだ日 ${last.slice(0, 4)}年${dayText(last)}` : 'まだ遊んでいない記録'}`;
  }

  // 残っている控えの見出しと要点。どれも同じレベルに見える時があるので、いつ・何の時の控えかを添える
  const copyKind = source => ({ bak: '最後に保存する、1つ前の記録', day: 'その日に遊び始める前の記録' }[source] || '入れかえる前の記録');
  function copyWhen(at) {
    if (at === null) return '日時の分からない控え';
    const d = new Date(at);
    return `${dayText(root.ADV_STATE.dayKey(at))} ${d.getHours()}時${String(d.getMinutes()).padStart(2, '0')}分`;
  }
  const copyDigest = c => `${c.name || '名前なし'}・レベル${c.level}・経験値${c.xp}`;

  // 記録を入れかえる。できなければ理由を返し、できたら画面を開き直す（設定は殻が当て直す）
  function swap(replace, doneText) {
    const before = A.state(), result = replace();
    if (A.state() === before) return `${REPLACE_ERRORS[result.problem]}${KEPT}`;
    rememberAll();
    A.go(A.state().onboarded ? 'parent' : 'onboard');
    A.toast(doneText);
    return '';
  }

  function backupPanel(box) {
    const STORE = root.ADV_STORE;
    const message = h('p', { class: 'adv-msg', 'data-land': 'mul', role: 'alert', hidden: true });
    const tell = text => { message.textContent = text; message.hidden = !text; };
    const showText = h('div', { class: 'adv-text', hidden: true });

    /* 書き出し */
    const fileName = () => `bouken-kiroku-${A.summary().day}.json`;
    const makeFile = () => new File([STORE.exportText()], fileName(), { type: 'application/json' });
    function saveFile() {
      const url = URL.createObjectURL(makeFile());
      h('a', { href: url, download: fileName() }).click();
      A.after(60000, () => URL.revokeObjectURL(url));   // すぐ消すと、保存が始まる前に無くなる端末がある
      tell('');
      A.toast('書き出しました。「ダウンロード」の中を確かめてください');
    }
    async function shareFile() {
      try {
        await root.navigator.share({ files: [makeFile()], title: 'ぼうけんモードの記録' });
      } catch (e) {
        if (e.name !== 'AbortError') openText('この端末では共有できませんでした。下の文字を写して残してください。');   // AbortError は本人が閉じただけ
      }
    }
    const canShare = () => Boolean(root.navigator.canShare && root.navigator.share && root.navigator.canShare({ files: [makeFile()] }));
    function openText(why) {
      const area = h('textarea', { id: 'adv-out', readonly: true, rows: 5, onfocus: e => e.target.select() });
      area.value = STORE.exportText();
      const copied = h('p', { class: 'adv-note', role: 'status' });
      const copy = async () => {
        area.select();
        try {
          await root.navigator.clipboard.writeText(area.value);
          copied.textContent = '写しました。メモなどに貼って残してください。';
        } catch (e) {
          copied.textContent = '自動で写せませんでした。選ばれている文字を、そのままコピーしてください。';
        }
      };
      showText.replaceChildren(h('label', { for: 'adv-out' }, why || '記録の文字（全部を写して、メモなどに残します）'), area, h('button', { class: 'adv-btn', onclick: copy }, '文字をコピー'), copied);
      showText.hidden = false;
      area.focus();
    }

    /* 読み込み */
    async function load(text) {
      if (text.length > FILE_MAX) { tell(FILE_ERRORS.big + KEPT); return; }
      const check = STORE.importCheck(text);
      if (!check.ok) { tell(FILE_ERRORS[check.error] + KEPT); return; }
      tell('');
      const before = A.state();
      if (!await A.ask({
        title: 'この記録に入れかえますか？', cancel: 'やめる', ok: check.lessXp ? 'つぎへ' : '入れかえる',
        body: h('span', { class: 'adv-swap' }, h('span', {}, h('b', {}, '読み込む記録'), digest(check.state)), h('span', {}, h('b', {}, 'いまの記録'), digest(before)))
      }) || !box.isConnected) return;
      if (check.lessXp && (!await A.ask({
        title: '経験値が少ない記録です', cancel: 'やめる', ok: '少ない方に入れかえる',
        body: `いまの経験値 ${before.xp} が ${check.state.xp} に減ります。古い控えを選んでいないか、もう一度確かめてください。`
      }) || !box.isConnected)) return;
      tell(swap(() => STORE.replace(check.state, A.clock(), 'import'), '記録を読み込みました'));
    }
    const picker = h('input', {
      id: 'adv-in-file', type: 'file', accept: '.json,application/json,text/plain', hidden: true,
      onchange: async () => {
        const file = picker.files[0];
        if (!file) return;
        if (file.size > FILE_MAX) { picker.value = ''; tell(FILE_ERRORS.big + KEPT); return; }
        let text;
        try {
          text = await file.text();
        } catch (e) {
          tell(FILE_ERRORS.unreadable + KEPT);
          return;
        } finally {
          picker.value = '';   // 同じファイルをもう一度選べるように
        }
        if (box.isConnected) load(text);
      }
    });
    const pasted = h('textarea', { id: 'adv-in-text', rows: 4, autocomplete: 'off', spellcheck: 'false' });
    const pasteBox = h('div', { class: 'adv-text', hidden: true }, h('label', { for: 'adv-in-text' }, '写しておいた文字を貼る'), pasted, h('button', { class: 'adv-btn', onclick: () => loadPasted() }, 'この文字を読み込む'));
    const loadPasted = () => { if (pasted.value.trim()) load(pasted.value); else tell('記録の文字を貼ってから押してください。'); };

    /* 戻す・やり直す */
    async function restore(source) {
      const copy = STORE.backups().find(c => c.source === source);   // 並べた後に中身が変わっていても、押した時の物を見せて戻す
      if (!copy) { tell(REPLACE_ERRORS.none + KEPT); return; }
      if (!await A.ask({
        title: 'この記録に戻しますか？', ok: '戻す', cancel: 'やめる',
        body: h('span', { class: 'adv-swap' }, h('span', {}, h('b', {}, `戻す記録（${copyWhen(copy.at)}）`), copyDigest(copy)), h('span', {}, h('b', {}, 'いまの記録'), digest(A.state())))
      }) || !box.isConnected) return;
      tell(swap(() => STORE.restoreFrom(source, A.clock()), '選んだ記録に戻しました'));
    }
    const copyRow = c => h('li', {}, h('button', { class: 'adv-btn adv-copy', 'data-source': c.source, onclick: () => restore(c.source) },
      h('b', {}, copyWhen(c.at)), h('span', {}, copyDigest(c)), h('span', { class: 'adv-note' }, copyKind(c.source))));
    const past = STORE.backups(), PAST_FIRST = 4, morePast = past.slice(PAST_FIRST);
    async function startOver() {
      if (!await A.ask({
        title: 'さいしょから やり直しますか？', ok: 'つぎへ', cancel: 'やめる',
        body: 'レベル・図鑑・塔・日ごとの記録がすべて最初の状態になります。音や回数の上限などの設定は残ります。先に書き出しておくと安心です。'
      }) || !box.isConnected) return;
      confirmStartOver();
    }
    async function confirmStartOver() {
      const WORDS = ['やり直す', 'やりなおす'];
      const word = await A.prompt({
        title: 'ほんとうに やり直しますか？', body: digest(A.state()), label: '下の欄に「やり直す」と入力してください。', ok: 'さいしょから やり直す', cancel: 'やめる',
        check: text => (WORDS.includes(text) ? '' : '「やり直す」と入力してください。')
      });
      if (word === null || !box.isConnected) return;
      const now = A.clock(), fresh = { ...root.ADV_STATE.newState(now, 'reset'), settings: { ...A.state().settings } };
      tell(swap(() => STORE.replace(fresh, now, 'reset'), 'さいしょからに しました。前の記録は「おうちの方へ」から戻せます'));
    }

    return h('section', {},
      h('h2', {}, '記録の控え'),
      message,
      h('h3', {}, '書き出す'),
      h('p', {}, '記録を1つのファイルに保存します。端末を替える前と、月に1回くらいをおすすめします。'),
      h('div', { class: 'adv-acts' },
        h('button', { class: 'adv-btn adv-btn--main', onclick: saveFile }, 'ファイルに書き出す'),
        canShare() ? h('button', { class: 'adv-btn', onclick: shareFile }, '共有で送る') : null,
        h('button', { class: 'adv-btn', onclick: () => openText() }, '文字で写す')),
      showText,
      h('h3', {}, '読み込む'),
      h('p', {}, '入れかえる前に、中身を見せて確かめます。'),
      h('div', { class: 'adv-acts' }, h('button', { class: 'adv-btn', onclick: () => picker.click() }, 'ファイルを選ぶ'), picker,
        h('button', { class: 'adv-btn', onclick: () => { pasteBox.hidden = false; pasted.focus(); } }, '文字から読み込む')),
      pasteBox,
      past.length ? [h('h3', {}, '前の記録へ戻す'),
        h('p', {}, 'この端末に残っている控えです。新しい順に並んでいます。いまの記録も控えに残してから戻します。'),
        h('ul', { class: 'adv-past' }, past.slice(0, PAST_FIRST).map(copyRow)),
        morePast.length ? h('details', { class: 'adv-more' }, h('summary', {}, `残りの${morePast.length}つを見る`), h('ul', { class: 'adv-past' }, morePast.map(copyRow))) : null] : null,
      h('h3', {}, '最初からやり直す'),
      h('p', {}, '2回確かめてから、記録を最初の状態にします。'),
      h('div', { class: 'adv-acts' }, h('button', { class: 'adv-btn adv-btn--danger', 'data-land': 'mul', onclick: startOver }, 'やり直しに進む')));
  }

  // レベルと難しさ・クリアの決まり。数は決まりの持ち主（core・speed）から読む
  function rulesForParents() {
    const { RULES, startRun, runSummary } = root.ADV_CORE, SPEED = root.ADV_SPEED;
    const { total, needFirst, maxShown } = runSummary(startRun({ mode: 'stage', land: 'pf', stage: 1 }));
    return h('section', {},
      h('h2', {}, 'レベルと難しさ'),
      h('ul', { class: 'adv-dots-list' },
        h('li', {}, 'レベルは経験値で上がります。問題の段（難しさ）が上がるほど、1問の経験値も多くなります。'),
        h('li', {}, `ステージは、番号が大きいほど難しくなります（${RULES.BOSS_STAGE}がボスです）。`),
        h('li', {}, 'むげんの塔は、上の階ほど難しくなります。'),
        h('li', {}, '素数スピードの相手は、後に出てくるほど強くなります。')),
      h('h3', {}, 'クリアの決まり'),
      h('ul', { class: 'adv-dots-list' },
        h('li', {}, `ステージは、「いっぱつ」が半分以上でクリアです（${total}問なら${needFirst}問）。解き方を見た問題が${maxShown}問を超えた時も、クリアになりません。`),
        h('li', {}, `ボスは、${RULES.BOSS_SHIELDS}枚のまもりが1枚でも残っていればクリアです。解き方を見ると1枚減ります。`),
        h('li', {}, '解き方を見た問題には、経験値が付きません。自分で解いた分の経験値は、クリアできなくても残ります。'),
        h('li', {}, `素数スピードで押しまちがえると（おてつき）、${SPEED.FREEZE_MS / 1000}秒休みになり、${SPEED.MISS_GIFT_EVERY > 1 ? `${SPEED.MISS_GIFT_EVERY}回ごとに` : ''}自分のかけら1こが相手にわたります。でたらめに押すより、考えて押す方が勝てます。`)));
  }

  A.view('parent', {
    enter(box) {
      const s = A.state(), sum = A.summary(), { count, best, tickets } = sum.streak;
      box.append(pageHead('おうちの方へ', 'settings', 'せってい'), h('div', { class: 'adv-page adv-parent' },
        h('p', { class: 'adv-lead' }, `${s.name || 'お子さん'}は、いまレベル${sum.level}（${sum.rank}）。続けている日数は ${count}日、いちばん長くて ${best}日です。お休み券は ${tickets}枚あります。`),
        h('div', { class: 'adv-parent-cols' },
          h('div', {}, dailyRecord(s, sum.day), weakPoints(sum.weak, sum.day),
            h('section', {},
              h('h2', {}, '学びの考え方'),
              h('ul', { class: 'adv-dots-list' },
                h('li', {}, 'まちがえた問題は、1日後・3日後・7日後にもう一度出ます。忘れかけたころに解き直すためです。'),
                h('li', {}, '★3を取ったステージをくり返すと、経験値は半分です。'),
                h('li', {}, 'ほかの子との順位表や、お金のかかる仕組みはありません。'),
                h('li', {}, '時間で競うのは「素数スピード」だけです。ほかは、ゆっくり考えられます。'),
                h('li', {}, '休んだ日は「お休み券」が連続日数を守ります。毎日でなくても大丈夫です。')))),
          h('div', {}, landStats(s),
            h('section', {},
              h('h2', {}, '遊ぶ量'),
              choices({
                legend: '1日の回数の上限', note: 'ステージ・塔・対戦などを終えた回数で数えます。上限の後も、図鑑と記録は見られます。',
                options: [[0, 'なし'], [3, '3回'], [5, '5回'], [10, '10回']], value: s.settings.dailyLimit, pick: v => setOne('dailyLimit', v)
              }),
              choices({
                legend: '休けいの知らせ', note: '続けて遊んだ時間がこの長さになると、上に知らせを出します。遊びは止めません。',
                options: [[0, 'なし'], [15, '15分'], [20, '20分'], [30, '30分']], value: s.settings.breakMin, pick: v => setOne('breakMin', v)
              })),
            rulesForParents())),
        h('div', { class: 'adv-parent-cols' },
          h('div', {}, backupPanel(box)),
          h('div', {},
            h('section', {},
              h('h2', {}, '記録の置き場所'),
              h('ul', { class: 'adv-dots-list' },
                h('li', {}, '記録は、この端末のこのブラウザの中だけにあります。外へは送りません。'),
                h('li', {}, 'ホーム画面に置いたアイコンから開いた時と、Safari で開いた時は、別の記録になります。いつも同じ方から開いてください。'),
                h('li', {}, 'しばらく開かないと、端末が記録を消すことがあります。ブラウザの履歴やデータを消した時も無くなります。'),
                h('li', {}, 'ときどき書き出して、控えを残してください。')))))));
      A.keys({ Escape: () => A.go('settings') });
    }
  });

  /* ---------- 図鑑: どれを見たか ---------- */
  const DESK_KEY = 'advcfg_zukan';
  let demoDesk = {};   // 見本の間は端末に書かず、ここに置く
  function readDesk() {
    let raw = demoDesk;
    if (!A.demo) {
      try {
        raw = JSON.parse(root.localStorage.getItem(DESK_KEY)) || {};
      } catch (e) {
        raw = {};   // 読めない時は「まだ何も見ていない」と同じ。NEW が多めに付くだけ
      }
    }
    const seen = {};
    for (const kind of Object.keys(KINDS)) {
      const list = raw.seen && raw.seen[kind];
      seen[kind] = new Set(Array.isArray(list) ? list.filter(Number.isInteger) : []);
    }
    return { tab: own(KINDS, raw.tab) ? raw.tab : 'prime', seen };
  }
  function writeDesk(desk) {
    const plain = { tab: desk.tab, seen: Object.fromEntries(Object.entries(desk.seen).map(([k, v]) => [k, [...v]])) };
    if (A.demo) { demoDesk = plain; return; }
    try {
      root.localStorage.setItem(DESK_KEY, JSON.stringify(plain));
    } catch (e) {
      // 書けない端末では NEW が次も付くだけ。記録の方の帯は殻が出す
      return;
    }
  }
  // 記録を入れかえた時は、その記録にある物を全部「見た」にする（読み込んだだけで NEW だらけにしない）
  function rememberAll() {
    const desk = readDesk();
    for (const [kind, k] of Object.entries(KINDS)) desk.seen[kind] = new Set(k.owned(A.state()) || []);
    writeDesk(desk);
  }

  /* ---------- 図鑑: 部品 ---------- */
  const newMark = named => h('span', { class: 'adv-new', 'aria-hidden': named ? 'true' : null }, 'NEW');
  // 読み上げる名前。見える字は並び順が違うので、そちらは読ませない
  const named = text => h('span', { class: 'adv-hide' }, text);
  const isNew = (fresh, id, named) => (fresh.has(id) ? newMark(named) : null);
  function tally(have, all, unit, note) {
    return h('div', { class: 'adv-tally' },
      h('p', {}, `${all}${unit}中 `, h('b', {}, String(have)), unit),
      h('span', { class: 'adv-tally-bar', 'aria-hidden': 'true' }, h('span', { vars: { '--adv-v': all ? have / all : 0 } })),
      note ? h('p', { class: 'adv-tally-note' }, note) : null);
  }
  // 新しく入った物を、見えている分だけ順にきらめかせる
  function welcome(panel) {
    if (A.motion() === 'reduced') return;
    const nodes = [...panel.querySelectorAll('.adv-new')].map(n => n.parentElement).filter(n => n.getBoundingClientRect().top < root.innerHeight).slice(0, 8);
    nodes.forEach((node, i) => {
      node.animate([{ transform: 'scale(.3) rotate(-14deg)', opacity: 0 }, { transform: 'scale(1.16) rotate(4deg)', opacity: 1, offset: 0.65 }, { transform: 'none', opacity: 1 }], { duration: 460, delay: 120 + i * 110, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      A.after(420 + i * 110, () => {
        const r = node.getBoundingClientRect();
        A.fx.burst('sparkle', r.left + r.width / 2, r.top + r.height / 2, { count: 10 });
        if (i === 0) A.sfx('kira');
      });
    });
  }

  /* ---------- 図鑑: 素数 ---------- */
  // その素数に会える、いちばんやさしい段。出る数の決まりをここに写さず、core に問題を作らせて探す
  function whereToMeet(p) {
    const CORE = root.ADV_CORE;
    for (let d = 1; d <= topStep(); d++) {
      const rng = CORE.makeRng(d);
      for (let i = 0; i < 300; i++) if (CORE.genQuestion('pf', d, rng, { recent: [] }).factors.includes(p)) return d <= CORE.RULES.BOSS_STAGE ? `${landName('pf')}の ステージ${d}` : 'むげんの塔の 上の ほう';
    }
    return '';
  }
  function primeSheet(p, mine) {
    const no = root.ADV_CORE.PRIMES.indexOf(p) + 1;
    A.sfx('shard');
    showSheet(`素数 ${p}`, h('span', { class: 'adv-gem-sheet' },
      h('span', { class: 'adv-gem-big', 'data-kira': mine.kira ? '1' : null }, art(root.ADV_ART.shard(p))),
      mine.kira ? h('b', {}, art(root.ADV_ART.star(true), 'adv-inline'), 'キラの 生き物を たおした！') : null,
      h('span', { class: 'adv-facts' },
        pair('出会った日', mine.first ? dayText(mine.first) : 'わからない'), pair('たおした数', `${mine.count}こ`), pair('小さい方から', `${no}番目の 素数`)),
      mine.kira ? null : h('span', { class: 'adv-note' }, `キラの 生き物から 出ると、${p}が 光るよ。`)));
  }
  function drawPrimes(panel, fresh) {
    const { PRIMES } = root.ADV_CORE, ART = root.ADV_ART, mine = A.state().primes;
    const have = PRIMES.filter(p => own(mine, p)), next = PRIMES.find(p => !own(mine, p));
    const kira = have.filter(p => mine[p].kira).length;
    const gem = p => (own(mine, p)
      ? h('li', {}, h('button', { class: 'adv-gem', 'data-kira': mine[p].kira ? '1' : null, onclick: () => primeSheet(p, mine[p]) },
        named(`素数 ${p}${mine[p].kira ? '、キラ' : ''}${fresh.has(p) ? '、NEW' : ''}`), art(ART.shard(p)), mine[p].kira ? art(ART.star(true), 'adv-gem-star') : null, isNew(fresh, p, true)))
      : h('li', { 'aria-hidden': 'true' }, h('span', { class: 'adv-gem-none' }, '？')));
    const before = PRIMES[PRIMES.indexOf(next) - 1], place = next && whereToMeet(next);
    panel.append(
      tally(have.length, PRIMES.length, 'こ', kira ? `キラは ${kira}こ` : ''),
      h('p', { class: 'adv-aim' }, next
        ? [h('b', {}, 'つぎの ねらい'), rt(`${before ? `${before}の つぎに 大きい` : 'いちばん 小さい'} 素数は なんだろう？ ${place ? `${place}で 会えるかも。` : ''}`)]
        : [h('b', {}, 'ぜんぶ あつめた！'), rt(`${PRIMES[PRIMES.length - 1]}までの 素数が みんな そろったよ。`)]));
    // 100ごとに区切る。どのあたりが空いているかが見える
    for (let from = 0; from < 1000; from += 100) {
      const group = PRIMES.filter(p => p >= from && p < from + 100);
      panel.append(h('section', { class: 'adv-gems' },
        h('h2', {}, `${from || 1}から ${from + 99}`, h('span', {}, `${group.filter(p => own(mine, p)).length}/${group.length}`)),
        h('ul', {}, group.map(gem))));
    }
  }

  /* ---------- 図鑑: ことわざの札 ---------- */
  const RANKS = [null, { key: 'bronze', name: 'どう' }, { key: 'silver', name: 'ぎん' }, { key: 'gold', name: 'きん' }];
  const KINDS_OF_WORD = ['ことわざ', '故事成語', '慣用句'];
  const HAND = 24;   // 一度に並べる枚数
  const rankOf = item => root.ADV_STATE.cardRank(own(A.state().cards, item.t));

  function cardSheet(item) {
    const rank = rankOf(item), { first } = A.state().cards[item.t];
    const more = rank < 3 ? `べつの日に あと ${rank + 1 - first}回 いっぱつで こたえると、${RANKS[rank + 1].name}の 札に なるよ。` : 'いちばん 上の、きんの 札だよ。';
    A.sfx('tap');
    showSheet(item.t, h('span', { class: 'adv-fuda-sheet' },
      h('span', { class: 'adv-fuda-yomi' }, item.y),
      h('span', { class: 'adv-fuda-words' }, [['いみ', item.m], ['れい文', item.e]].map(([label, text]) => h('span', {}, h('b', {}, label), h('span', {}, text)))),
      h('span', { class: 'adv-note' }, `${item.k}・${item.tags.join('・')}`),
      h('span', { class: 'adv-fuda-rank' }, art(root.ADV_ART.medal(RANKS[rank].key)), h('span', {}, h('b', {}, `${RANKS[rank].name}の 札`), more))));
    if (A.motion() === 'full') doc.querySelector('dialog[open]').animate([{ transform: 'perspective(900px) rotateY(88deg) scale(.86)' }, { transform: 'perspective(900px) rotateY(-8deg) scale(1.02)', offset: 0.7 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
  }
  function fuda(item, fresh) {
    const rank = rankOf(item);
    if (!rank) return h('li', { 'aria-hidden': 'true' }, h('span', { class: 'adv-fuda adv-fuda--back', 'data-land': 'kj' }, h('span', {}, '？')));
    const isFresh = fresh.has(KOTOWAZA.indexOf(item));
    return h('li', {}, h('button', { class: 'adv-fuda', onclick: () => cardSheet(item) },
      named(`${item.t}、${RANKS[rank].name}の札${isFresh ? '、NEW' : ''}`),
      h('span', { class: 'adv-fuda-text', 'aria-hidden': 'true' }, item.t),
      h('span', { class: 'adv-fuda-medal', 'aria-hidden': 'true' }, art(root.ADV_ART.medal(RANKS[rank].key)), RANKS[rank].name),
      isFresh ? newMark(true) : null));
  }
  function drawCards(panel, fresh) {
    if (!hasKotowaza()) {
      panel.append(h('p', { class: 'adv-aim' }, h('b', {}, 'いまは 見られません'), 'ことわざの データが 読みこめなかったよ。ひらき直すと 見られるかも。あつめた 札は なくなっていないよ。'));
      return;
    }
    const have = list => list.filter(rankOf).length;
    const themes = [...new Set(KOTOWAZA.flatMap(c => c.tags))];
    const golds = KOTOWAZA.filter(c => rankOf(c) === 3).length;
    const pickOne = (id, label, all, list) => h('div', { class: 'adv-find-one' }, h('label', { for: id }, label),
      h('select', { id, onchange: () => deal() }, h('option', { value: '' }, all),
        list.map(([value, items]) => h('option', { value }, `${value}（${have(items)}/${items.length}）`))));
    const kind = pickOne('adv-find-kind', 'しゅるい', 'ぜんぶ', KINDS_OF_WORD.map(k => [k, KOTOWAZA.filter(c => c.k === k)]));
    const theme = pickOne('adv-find-theme', 'テーマ', 'ぜんぶ', themes.map(t => [t, KOTOWAZA.filter(c => c.tags.includes(t))]));
    const result = h('p', { class: 'adv-find-result', role: 'status' });
    const list = h('ul', { class: 'adv-fudas' });
    const more = h('button', { class: 'adv-btn adv-fuda-more', onclick: () => lay() });
    // 下の「もっと見る」が近づいたら自動で足す。見張りの無い端末では、押して足す
    const watch = root.IntersectionObserver ? new IntersectionObserver(seen => { if (seen.some(x => x.isIntersecting)) lay(); }, { rootMargin: '400px' }) : null;
    let items = [], laid = 0;

    function deal() {
      const k = kind.querySelector('select').value, t = theme.querySelector('select').value;
      const order = c => (fresh.has(KOTOWAZA.indexOf(c)) ? 0 : rankOf(c) ? 1 : 2);   // 新しい札 → 持っている札 → まだの札
      items = KOTOWAZA.filter(c => (!k || c.k === k) && (!t || c.tags.includes(t))).map(c => ({ c, at: order(c) })).sort((a, b) => a.at - b.at).map(x => x.c);
      laid = 0;
      list.replaceChildren();
      result.textContent = !k && !t ? '' : items.length ? `この なかまは ${items.length}まい中 ${have(items)}まい` : 'この 組み合わせの 札は ないよ';
      lay();
    }
    function lay() {
      const from = laid;
      laid = Math.min(items.length, from + HAND);
      list.append(...items.slice(from, laid).map(c => fuda(c, fresh)));
      more.hidden = laid >= items.length;
      more.textContent = `もっと 見る（あと ${items.length - laid}まい）`;
      if (!watch) return;
      watch.unobserve(more);
      if (!more.hidden) watch.observe(more);   // 見張り直すと、まだ見えている時にもう一度呼ばれる
    }
    panel.append(tally(have(KOTOWAZA), KOTOWAZA.length, 'まい', golds ? `きんの 札は ${golds}まい` : ''),
      have(KOTOWAZA) ? '' : h('p', { class: 'adv-aim' }, h('b', {}, 'さいしょの 1まいを めくろう'), rt(`${landName('kj')}で せいかいすると、札が おもてに なるよ。`)),
      h('div', { class: 'adv-find' }, kind, theme), result, list, more);
    deal();
  }

  /* ---------- 図鑑: 数の体のひみつ ---------- */
  // 開き方の決まりは ADV_STATE.secrets。ここは文と、見本に出す生き物の数だけ。並びの番号は「見た」の印に使うので変えない
  const MARKS = [
    { mark: 'horn', n: 2, name: 'つの', line: 'つのの ある 生き物は、2で われる。', why: 'いちの位が 0・2・4・6・8 の 数だよ。' },
    { mark: 'tail', n: 3, name: 'しっぽ', line: 'しっぽの ある 生き物は、3で われる。', why: 'ぜんぶの 位を たした数も、3で われるよ。' },
    { mark: 'spot', n: 5, name: '星の もよう', line: '星の もようの ある 生き物は、5で われる。', why: 'いちの位が 0か 5の 数だよ。' },
    { mark: 'eyes', n: 30, name: '目の数', line: '目の数は、ちがう 素数が いくつ かくれているか。', why: '30＝2×3×5 だから 目は 3つ。わると 目も へっていくよ。' }
  ];
  const secretsOpen = s => { const all = root.ADV_STATE.secrets(s); return MARKS.map(m => all[m.mark].open); };
  function drawSecrets(panel, fresh) {
    const all = root.ADV_STATE.secrets(A.state()), ART = root.ADV_ART;
    const closed = (mark, { count, need }) => (mark === 'eyes'
      ? h('p', {}, `ほかの ひみつを あと ${need - count}つ 見つけると わかるよ`)
      : [h('p', {}, `あと ${need - count}たい`), h('span', { class: 'adv-pips', 'aria-hidden': 'true' }, Array.from({ length: need }, (_, k) => h('i', { 'data-on': k < count ? '1' : null })))]);
    panel.append(tally(MARKS.filter(m => all[m.mark].open).length, MARKS.length, 'つ', ''),
      h('p', { class: 'adv-aim' }, h('b', {}, 'けんきゅうノート'), `同じ しるしの 生き物を ${all.horn.need}たい たおすと、ひみつに 気づけるよ。`),
      h('ol', { class: 'adv-notebook' }, MARKS.map((m, i) => {
        const { open } = all[m.mark];
        return h('li', { 'data-open': open ? '1' : null },
          h('div', { class: 'adv-notebook-art' }, art(ART.creature({ n: m.n, land: 'pf', mood: open ? 'happy' : 'idle', shadow: !open, showNumber: open })), open ? isNew(fresh, i) : null),
          h('div', {}, h('h2', {}, open ? m.name : '？？？'), open ? [h('p', {}, rt(m.line)), h('p', { class: 'adv-note' }, m.why)] : closed(m.mark, all[m.mark])));
      })));
  }

  /* ---------- 図鑑: ライバル ---------- */
  const wonAgainst = (s, i) => { const r = own(s.speed.rivals, i); return r && r.wins > 0; };
  function drawRivals(panel, fresh) {
    const s = A.state(), sum = A.summary(), ART = root.ADV_ART, open = sum.rivalsOpen;
    const beaten = ART.RIVALS.filter((_, i) => wonAgainst(s, i)).length, next = open.findIndex((on, i) => on && !wonAgainst(s, i));
    const row = (r, i) => {
      const won = wonAgainst(s, i), score = own(s.speed.rivals, i) || { wins: 0, losses: 0, stars: 0 };
      return h('li', { class: 'adv-foe', 'data-won': won ? '1' : null },
        h('div', { class: 'adv-foe-art' }, art(A.rivalArt(i, won ? 'happy' : 'idle')), won ? isNew(fresh, i) : null),
        h('div', {},
          h('h2', {}, won || open[i] ? r.name : '？？？'),
          won ? h('p', { class: 'adv-foe-stars', role: 'img', 'aria-label': `ほし ${score.stars}こ` }, [1, 2, 3].map(k => art(ART.star(k <= score.stars)))) : null,
          won || open[i] || i === next + 1 ? h('p', { class: 'adv-note' }, won ? r.tagline : open[i] ? 'いま ちょうせんできるよ' : 'まえの あいてに かつと 会えるよ') : null,
          score.wins + score.losses > 0 ? h('p', {}, `${score.wins}勝 ${score.losses}敗`) : null));
    };
    panel.append(tally(beaten, ART.RIVALS.length, '人', ''),
      next >= 0 ? h('div', { class: 'adv-aim' }, h('p', {}, h('b', {}, 'つぎの あいて'), `${ART.RIVALS[next].name}に かつと、絵が 見えるように なるよ。`),
        h('button', { class: 'adv-btn', onclick: () => { A.sfx('tap'); A.go('speed'); } }, rt('素数スピードへ')))
        : h('p', { class: 'adv-aim' }, beaten ? [h('b', {}, 'ぜんいんに かった！'), '★3を ねらって、もういちど たたかえるよ。'] : [h('b', {}, 'まだ 会えないよ'), rt(`素数スピードは Lv${root.ADV_CORE.UNLOCK_LEVEL.speed}で ひらくよ。`)]),
      h('ol', { class: 'adv-foes' }, ART.RIVALS.map(row)));
  }

  /* ---------- 図鑑: あゆみ ---------- */
  const FORM_ID = 100;   // 称号の番号と重ならないように、相棒の姿は 100 番台で覚える
  function drawWalk(panel, fresh) {
    const s = A.state(), sum = A.summary(), ART = root.ADV_ART, { TITLES } = root.ADV_CORE;
    const fact = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
    const nextTitle = TITLES.find(t => t.level > sum.level);
    panel.append(
      h('dl', { class: 'adv-steps-facts' },
        fact('うでまえ', sum.rank),
        fact(rt('塔の さいこう'), s.tower.best ? `${s.tower.best}階` : 'まだ'),
        fact('つづいた 記録', `${s.streak.best}日`)),
      h('section', { class: 'adv-walk' },
        h('h2', {}, rt('相棒の すがた'), h('span', {}, `${sum.form}/${ART.COMPANION_FORMS.length}`)),
        h('ol', { class: 'adv-forms' }, ART.COMPANION_FORMS.map(f => {
          const met = f.form <= sum.form;
          return h('li', { 'data-met': met ? '1' : null, 'data-now': f.form === sum.form ? '1' : null },
            art(ART.companion(f.form, f.form === sum.form ? 'happy' : 'idle')), met ? isNew(fresh, FORM_ID + f.form) : null,
            h('span', {}, met ? f.name : `Lv${f.level}で`));
        }))),
      h('section', { class: 'adv-walk' },
        h('h2', {}, rt('称号'), h('span', {}, `${sum.title.no}/${TITLES.length}`)),
        h('ol', { class: 'adv-titles' }, TITLES.map(t => {
          const met = t.level <= sum.level, isNext = t === nextTitle;
          return h('li', { 'data-met': met ? '1' : null, 'data-now': t.no === sum.title.no ? '1' : null },
            h('div', { class: 'adv-titles-art' }, art(ART.titleBadge(t.no)), met ? isNew(fresh, t.no) : null),
            h('div', {}, h('b', {}, met || isNext ? rt(t.name) : '？？？'),
              h('span', { class: 'adv-note' }, t.no === sum.title.no ? 'いまの 称号' : met ? `Lv${t.level}で もらった` : isNext ? `Lv${t.level}で もらえるよ（あと ${t.level - sum.level}）` : `Lv${t.level}で`)));
        }))));
  }

  /* ---------- 図鑑 ---------- */
  // owned は、記録の中で「もう持っている物」の番号。データが読めない時は null（見た印を変えない）
  const KINDS = {
    prime: { label: '素数', draw: drawPrimes, owned: s => Object.keys(s.primes).map(Number) },
    card: { label: 'ことわざ', draw: drawCards, owned: s => (hasKotowaza() ? KOTOWAZA.map((c, i) => (own(s.cards, c.t) ? i : -1)).filter(i => i >= 0) : null) },
    secret: { label: 'ひみつ', draw: drawSecrets, owned: s => secretsOpen(s).map((on, i) => (on ? i : -1)).filter(i => i >= 0) },
    rival: { label: 'ライバル', draw: drawRivals, owned: s => root.ADV_ART.RIVALS.map((_, i) => i).filter(i => wonAgainst(s, i)) },
    walk: {
      label: 'あゆみ', draw: drawWalk,
      owned: s => {   // はじめから持っている1つ目の称号とたまごは、新しい物に数えない
        const { titleFor, companionFormFor, levelFromXp } = root.ADV_CORE, { level } = levelFromXp(s.xp);
        const upTo = (n, base) => Array.from({ length: n - 1 }, (_, i) => base + i + 2);
        return [...upTo(titleFor(level).no, 0), ...upTo(companionFormFor(level), FORM_ID)];
      }
    }
  };

  A.view('zukan', {
    enter(box) {
      const desk = readDesk(), names = Object.keys(KINDS), s = A.state();
      const unseen = kind => new Set((KINDS[kind].owned(s) || []).filter(id => !desk.seen[kind].has(id)));
      const panel = h('div', { class: 'adv-page adv-zukan', id: 'adv-zukan-panel', role: 'tabpanel', tabindex: '-1' });
      const tabs = names.map(kind => {
        const count = unseen(kind).size;
        return h('button', { class: 'adv-tab', role: 'tab', id: 'adv-tab-' + kind, 'aria-controls': 'adv-zukan-panel', onclick: () => { if (kind !== desk.tab) { A.sfx('tap'); show(kind); } } },
          KINDS[kind].label, count ? h('span', { class: 'adv-tab-new' }, h('span', { class: 'adv-hide' }, 'あたらしい物 '), count > 99 ? '99+' : String(count)) : null);
      });
      function show(kind) {
        const fresh = unseen(kind), tab = tabs[names.indexOf(kind)];
        tabs.forEach(t => { t.setAttribute('aria-selected', t === tab); t.tabIndex = t === tab ? 0 : -1; });
        panel.setAttribute('aria-labelledby', tab.id);
        panel.replaceChildren();
        KINDS[kind].draw(panel, fresh);
        welcome(panel);
        const badge = tab.querySelector('.adv-tab-new');
        if (badge) badge.remove();
        desk.tab = kind;
        const owned = KINDS[kind].owned(s);
        if (owned) desk.seen[kind] = new Set(owned);
        writeDesk(desk);
      }
      const move = e => {
        const at = tabs.indexOf(doc.activeElement);
        const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (at < 0 || to === undefined) return;
        e.preventDefault();
        const next = (to + tabs.length) % tabs.length;
        tabs[next].focus();
        show(names[next]);
      };
      box.append(pageHead('ずかん'), h('div', { class: 'adv-tabs', role: 'tablist', 'aria-label': 'ずかんの しゅるい', onkeydown: move }, tabs), panel);
      show(desk.tab);
      A.keys({ Escape: () => A.go('home') });
    }
  });

  /* ---------- むげんの塔の入口 ---------- */
  // この階の段・問題の数・次の番人の階。core に実際に始めさせて読む（決まりをここに写さない）
  function floorFacts(floor) {
    const CORE = root.ADV_CORE, run = CORE.runNextQuestion(CORE.startRun({ mode: 'tower', floor }), CORE.makeRng(floor), { recent: [] });
    const { total } = CORE.runSummary(run);
    let guard = floor;
    while (!CORE.isGuardFloor(guard)) guard += 1;
    return { step: run.q.d, total, guard };
  }
  function towerPicture(floor, best, form) {
    const top = floor + 5, bottom = Math.max(1, floor - 3), ART = root.ADV_ART, { isGuardFloor } = root.ADV_CORE;
    // 窓の明かりは、のぼった階だけ（ちからで上の階から始めた時、下の階はまだ）
    const level = n => h('li', { class: 'adv-floor', 'data-now': n === floor ? '1' : null, 'data-done': n <= best ? '1' : null, 'data-guard': isGuardFloor(n) ? '1' : null },
      h('span', { class: 'adv-floor-no' }, `${n}階`),
      h('span', { class: 'adv-floor-wall' },
        n === floor ? h('span', { class: 'adv-floor-me' }, art(ART.companion(form, 'happy'))) : [h('i'), h('i'), h('i')]),
      h('span', { class: 'adv-floor-side' }, h('span', { class: 'adv-floor-tag' }, n === floor ? 'いま ここ' : n === best ? 'さいこう' : isGuardFloor(n) ? '番人' : '')));
    return h('div', { class: 'adv-sky', 'data-land': 'dl', 'data-sky': doc.documentElement.dataset.theme === 'night' ? 'yoru' : 'hiru', role: 'img', 'aria-label': `塔の ${floor}階に いるよ。${best ? `いちばん 高く のぼったのは ${best}階` : 'まだ のぼっていないよ'}` },
      h('ol', { class: 'adv-floors', 'aria-hidden': 'true' }, Array.from({ length: top - bottom + 1 }, (_, i) => level(top - i))),
      h('p', { class: 'adv-ground-line', 'data-ground': bottom === 1 ? '1' : null, 'aria-hidden': 'true' }, `${best ? `さいこう ${best}階・` : ''}${bottom > 1 ? `この下に ${bottom - 1}階ぶん` : 'ここから スタート'}`));
  }
  // 段の数と目もり。階の難しさと、きみの ちから を同じ形で見くらべる
  const stepMeter = step => [
    h('span', { class: 'adv-power-step' }, `${step}`, h('span', {}, `/${topStep()}`)),
    h('span', { class: 'adv-power-bar', 'aria-hidden': 'true' }, Array.from({ length: topStep() }, (_, i) => h('i', { 'data-on': i < step ? '1' : null })))];
  const powerRow = (land, rating) => h('li', { 'data-land': land },
    art(root.ADV_ART.landEmblem(land), 'adv-power-mark'), h('span', { class: 'adv-power-name' }, rt(landName(land))), stepMeter(Math.round(rating)));
  A.view('tower', {
    enter(box) {
      const s = A.state(), sum = A.summary(), { floor, best } = s.tower, open = sum.unlocks.tower, { RULES, UNLOCK_LEVEL, isGuardFloor } = root.ADV_CORE, need = UNLOCK_LEVEL.tower;
      const { step, total, guard } = floorFacts(floor), lands = LANDS.filter(l => l !== 'kj' || hasKotowaza());
      // まだ1階ものぼっていないのに上の階にいるのは、塔が開いた時に ちからで決まったから
      const note = sum.limitReached ? 'きょうの 回数は ここまで。また あした のぼろう' : best === 0 && floor > 1 ? `きみの ちからなら ${floor}階から！`
        : isGuardFloor(floor) ? rt(`${floor}階は 番人の 階！`) : `${floor}階に ちょうせん`;
      const start = open
        ? [h('button', { class: 'adv-btn adv-btn--main adv-climb', 'aria-describedby': 'adv-climb-note', onclick: e => A.enterPlay({ mode: 'tower', floor }, e.currentTarget) }, 'のぼる'),
          h('p', { id: 'adv-climb-note' }, note),
          h('div', { class: 'adv-tower-now' },
            h('p', { class: 'adv-tower-step' }, h('span', { class: 'adv-power-name' }, 'この階の むずかしさ'), stepMeter(step)),
            h('p', {}, rt(guard === floor ? `${RULES.TOWER_GUARD_PASS}問 いっぱつで、番人に かてるよ` : `つぎの 番人は ${guard}階（あと ${guard - floor}階）`)))]
        : [h('p', { class: 'adv-locked' }, art(root.ADV_ART.lockIcon()), h('span', {}, h('b', {}, `Lv${need}で ひらくよ`), `いまは Lv${sum.level}。あと ${need - sum.level}つ レベルを 上げよう。`))];
      const picture = towerPicture(floor, best, sum.form);
      box.append(pageHead('むげんの塔'), h('div', { class: 'adv-page adv-tower' },
        picture,
        h('div', { class: 'adv-tower-side' },
          h('div', { class: 'adv-tower-start' }, start),
          h('section', {},
            h('h2', {}, 'のぼりかた'),
            h('ol', { class: 'adv-tower-rules' },
              h('li', {}, `1つの 階は ${total}問。${lands.length}つの 国の 問題が まざるよ。`),
              h('li', {}, '上の 階ほど、むずかしく なるよ。'),
              h('li', {}, `${RULES.TOWER_PASS}問 いっぱつで とけたら、つぎの 階へ。たりない時は、同じ 階に なんどでも。`),
              h('li', {}, rt(`${total}問とも いっぱつなら 2かい のぼれるよ。番人の 階は とびこせないよ。`)),
              h('li', {}, rt(`${RULES.TOWER_GUARD_EVERY}階ごとに 番人が いて、すこし むずかしいよ。${RULES.TOWER_GUARD_PASS}問 いっぱつで かてるよ。`)))),
          h('section', {},
            h('h2', {}, 'きみの ちから'),
            h('p', { class: 'adv-note' }, 'とける 問題の むずかしさだよ。いっぱつで とけるほど 上がるよ。'),
            h('ul', { class: 'adv-power' }, lands.map(l => powerRow(l, s.rating[l])))))));
      if (open && A.motion() === 'full') {
        const floors = [...picture.querySelectorAll('.adv-floor')].reverse();
        floors.forEach((f, i) => f.animate([{ transform: 'translateY(-60px)', opacity: 0 }, { transform: 'translateY(4px) scaleY(.94)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: i * 80, easing: 'ease-out', fill: 'backwards' }));
        A.after(floors.length * 80 + 340, () => {
          const r = picture.querySelector('.adv-floor-me').getBoundingClientRect();
          A.fx.burst('star', r.left + r.width / 2, r.top + r.height / 2, { count: 14 });
        });
      }
      A.keys({ Escape: () => A.go('home') });
    }
  });

  /* ---------- 見本の場面 ---------- */
  A.demoScene('zukan', use => {
    const base = A.demoState('rich'), today = A.summary().day, daysAgo = n => root.ADV_STATE.addDays(today, -n), { PRIMES } = root.ADV_CORE;
    // 小さい方は少し抜けがあり、大きい方はまばら（60こ）
    const primes = Object.fromEntries([...PRIMES.slice(0, 40).filter((_, i) => i % 9 !== 7), ...PRIMES.slice(40).filter((_, i) => i % 5 === 2)].slice(0, 60)
      .map((p, i) => [p, { first: daysAgo(i % 30), count: 1 + ((60 - i) * 7) % 23, kira: i % 11 === 4 }]));
    const cards = Object.fromEntries((hasKotowaza() ? KOTOWAZA : []).filter((_, i) => i % 5 < 2).slice(0, 120)
      .map((c, i) => [c.t, { seen: 1 + i % 4, first: i % 4, lastDay: i % 4 ? daysAgo(i % 9) : '' }]));
    use({ ...base, primes, cards, marks: { horn: 8, tail: 5, spot: 2 }, speed: { rivals: { 0: { wins: 3, losses: 1, stars: 3 }, 1: { wins: 1, losses: 2, stars: 1 }, 2: { wins: 0, losses: 1, stars: 0 } }, soloBest: {} } });
    demoDesk = {};
    rememberAll();
    for (const [kind, ids] of [['prime', [2, 13, 47]], ['card', [0, 5, 6]], ['secret', [1]]]) demoDesk.seen[kind] = demoDesk.seen[kind].filter(id => !ids.includes(id));
    A.go('zukan');
  });
  A.demoScene('tower', use => {
    // 階は「最高の次」より下にならない（ADV_STATE の決まり）ので、最高15階なら今は16階
    use({ ...A.demoState('rich'), tower: { floor: 16, best: 15 } });
    A.go('tower');
  });
  A.demoScene('settings', () => A.go('settings'));
  A.demoScene('parent', () => A.go('parent'));
})(window);
