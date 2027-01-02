// 図鑑・むげんの塔の入口・せってい・おうちの方へ（クラウド保存・書き出し・読み込み・やり直し）。殻の口は adventure-app.js の頭のコメント。
// 記録の部品（ADV_STATE など）には画面を開いた時に初めて触る（部品が1つ欠けても、読み込みでは落ちない）。
// 端末に置くのは advcfg_zukan だけ: { tab: 開いていた種類, seen: { 種類: [番号…] } }。番号は素数の数・札の並びの番号など。名前や記録は置かない。
(function (root) {
  'use strict';

  const A = root.ADV_APP;
  if (!A) return;
  const { h, art, rt, hasKotowaza } = A, doc = root.document;

  const LANDS = Object.keys(A.lands);
  const landName = land => A.lands[land].name;
  const LAP_NAME = A.tiers.lap2, PLAIN_NAME = A.tiers.lapPlain, LAP_ONI_NAME = A.tiers.lapOni || '裏（鬼ハード）';   // 裏（ハード）・裏（ふつう）・裏（鬼ハード）。名前の持ち主は adventure-app.js の TIER_TABLE（裏（鬼ハード）は、公開を戻して行が無くなっても、残った記録の名前は要る）
  // いま遊べる裏の遊び方（名前の並び順）
  const laps = () => Object.keys(A.tiers).filter(mode => root.ADV_CORE.MODE_TABLE[mode].lap && landsOf(mode).length);
  // 「つくる」遊び方（神ハード・絶対神ハード。裏は入れない）。名前は A.makeNames（神の部品が読めない回でも、残った記録の名前は要る）
  const makers = () => Object.entries(root.ADV_CORE.MODE_TABLE).filter(([, row]) => row.make && !row.lap).map(([mode]) => mode);
  const topStep = () => root.ADV_CORE.RULES.TOWER_D_MAX;   // いちばん上の段
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  // 決まりの変わり目を、中身の部品に聞いて探す（1から順に。無ければ null）
  function firstNumber(test) {
    for (let n = 1; n <= 999; n++) if (test(n)) return n;
    return null;
  }
  // この階から上は、どの階も全部いっぱつが要る（番人の階だけ全部の所は数えない）
  function lastStretchFrom() {
    const { towerPass, RULES } = root.ADV_CORE;
    return firstNumber(n => towerPass(n) === RULES.TOWER_QUESTIONS && towerPass(n + 1) === RULES.TOWER_QUESTIONS);
  }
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

  // 対戦の上の強さ（鬼・神・絶対神）の記録の1行。神は、鬼に1度勝つまで出さない（見せる物が無い）
  const SPEED_NAMES = { oni: '鬼', kami: '神', zettai: '絶対神' };
  // open は、その強さが開いていて、相手そのものも開いている（いま選べる）時だけ true
  function speedLine(strength, list) {
    const name = `素数スピードの「${SPEED_NAMES[strength]}」は、`, open = list.filter(r => r.open).length, sum = key => list.reduce((n, r) => n + r[key], 0), played = sum('wins') + sum('losses');
    return !open && !played ? `${name}まだ開いていません。` : !played ? `${name}まだ対戦していません（いま選べる相手 ${open}人）。` : `${name}${played}回対戦して${sum('wins')}回勝ちました（勝った相手 ${list.filter(r => r.wins > 0).length}人・いま選べる相手 ${open}人）。`;
  }
  const speedLines = ({ tiers, rivalsOpen }) => Object.entries(root.ADV_STATE.SPEED_TIERS).filter(([strength, { key }]) => tiers[key] && (strength === 'oni' || tiers[key].some(r => r.open || r.wins + r.losses))).map(([strength, { key }]) => h('p', {}, speedLine(strength, tiers[key].map((r, i) => ({ ...r, open: r.open && rivalsOpen[i] })))));

  const landsOf = mode => root.ADV_CORE.MODE_TABLE[mode].lands;   // その遊び方を遊べる国。まとめ（summary().tiers）にも、この国の分だけがある
  // ハード・鬼ハード・裏・対戦の上の強さの記録。終えた回数は、届かなかった回も数える。裏は、遊んだ遊び方の、遊んだ国だけ
  function hardStats({ tiers, rivalsOpen }) {
    const row = (name, l, t) => [[name + ' ', h('span', { class: 'adv-chunk' }, landName(l))], ...(t.open || t.plays ? [`${t.plays}回`, `${t.cleared}/${root.ADV_CORE.RULES.STAGES}`, `${t.stars}/${t.starsMax}`] : ['—', '—', '—'])];
    const lap = laps().flatMap(mode => landsOf(mode).filter(l => tiers[mode][l].plays).map(l => ({ mode, l }))), played = laps().filter(mode => lap.some(x => x.mode === mode)), names = played.length ? ['ハード・鬼ハード', ...played.map(mode => A.tiers[mode])].join('・') : 'ハードと鬼ハード';
    return h('section', {},
      h('h2', {}, `${names}の記録`),
      table(`${names}の、終えた回数・クリアしたステージ・★`, ['遊び方', '終えた回数', 'クリア', '★'],
        [...LANDS.map(l => row('ハード', l, tiers.ura[l])), ...landsOf('oni').map(l => row('鬼ハード', l, tiers.oni[l])), ...makers().flatMap(mode => landsOf(mode).map(l => row(A.makeNames[mode], l, tiers[mode][l]))), ...lap.map(({ mode, l }) => row(A.tiers[mode], l, tiers[mode][l]))], 'adv-tbl--hard'),
      h('p', { class: 'adv-note' }, '「—」は、まだ開いていない遊び方です。'),
      speedLines({ tiers, rivalsOpen }));
  }
  // 裏（ふつう）の説明。数は、始める前の決まり（stageRule）から読む
  function plainRules({ rule, last, firstBind, others, wideIn }) {
    const at = (land, stage) => rule('lapPlain', land, stage), spare = r => r.total - r.needFirst, first = at('mul', 1), more = first.total - rule('stage', 'mul', 1).total, wide = wideIn('lapPlain', 'stage');
    const same = Array.from({ length: last }, (_, i) => i + 1).find(stage => at('mul', stage).total === rule('stage', 'mul', stage).total);
    return [
      h('p', {}, `「${PLAIN_NAME}」は、ふつうのステージをもう1周する遊び方で、その国のハードのボスをクリアすると、${LAP_NAME}と一緒に開きます。開いたら、${last}つのステージを全部選べます。画面に出さない物・最後の素数の答え方・1問に1回だけの面は、${LAP_NAME}と同じです。まちがえてもヒントは出ず、続けてまちがえてもやさしくなりません。ふつうより難しく、${LAP_NAME}よりはやさしくしてあります。`),
      h('p', {}, `${landName('pf')}では、使う素数はふつうと同じで、${wide.length === last - 1 ? 'どのステージも' : `ステージ${wide.join('・')}とボスは`}ふつうより大きい数が出ます。${others}では、ふつうより2つ上のステージの大きさの問題が出ます（ステージ${firstBind('once')}とボスは、ふつうのいちばん難しい問題）。ステージ${same - 1}までは、ふつうより問題が${more}問多く出ます。`),
      h('p', {}, `いっぱつで解けなくてもよいのは、${landName('pf')}が${spare(at('pf', 1))}問（ボスは${spare(at('pf', last))}問）、${others}がステージ${same - 1}まで${spare(first)}問、ステージ${same}から${spare(at('mul', same))}問までです。そのうち、解き方を見てよいのは、ステージ${firstBind('once') - 1}までは${at('pf', 1).maxShown}問だけです。苦手なところ・リベンジ・図鑑・札に入らないのは、${LAP_NAME}と同じです。`)];
  }
  // 裏（鬼ハード）の、国ごとの説明。国 → 「〇〇では、」に続く文を作る口（同じ文の国は、1つにまとめて言う。ここに無い国は、下の lapOniRules の共通の文だけ）。at(国, 面) は、その面の決まり
  const biggerNoHint = () => '鬼ハードより大きい数の問題が出て、まちがえてもヒントが出ません。';
  const LAP_ONI_NOTES = {
    pf: (at, stages) => `割った後の数を画面に出さないので、暗算して覚えておく必要があります（ステージ${stages.find(stage => at('pf', stage).binds.nolist)}からは、選んだ素数も見えません）。最後に残った素数は「素数だ！」で答えます。押すと、いのちが1つ減ります。`,
    // かけ算の峠（mul）
    mul: biggerNoHint,
    // 分配の塔（dl）
    dl: biggerNoHint,
    // ことわざの里（kj）
    kj: (at, stages) => { const rules = stages.map(stage => at('kj', stage)), totals = rules.map(r => r.total); return `問題の数は${Math.min(...totals)}〜${Math.max(...totals)}問、「いのち」は${[...new Set(rules.map(r => r.lives))].join('・')}こです。選ぶ答えが、4つから6つに増えます。鬼ハードと同じく、まちがえてもヒントは出ません。ことわざを見て意味の文を選ぶ問題は、出ません。正解しても、図鑑・札には入りません。`; }
  };
  // 裏（鬼ハード）の説明。数は、始める前の決まり（stageRule）から読む。遊べる国が無ければ、出さない
  function lapOniRules({ rule, last, onlyIn, livesOf }) {
    if (!laps().includes('lapOni')) return [];
    const lands = landsOf('lapOni'), stages = Array.from({ length: last }, (_, i) => i + 1), at = (land, stage) => rule('lapOni', land, stage), totals = lands.flatMap(l => stages.map(stage => at(l, stage).total)), notes = new Map();
    for (const l of lands.filter(x => LAP_ONI_NOTES[x])) { const note = LAP_ONI_NOTES[l](at, stages); notes.set(note, [...(notes.get(note) || []), landName(l)]); }
    return [
      h('p', {}, `「${LAP_ONI_NAME}」は${onlyIn('lapOni')}、鬼ハードをもう1周する遊び方です。ハードのボスをクリアすると、鬼ハードでクリアしたステージまで開きます。問題の数（${Math.min(...totals)}〜${Math.max(...totals)}問）と「いのち」（${livesOf('lapOni')}こ）は、鬼ハードと同じです。鬼ハードよりもクリアしにくいので、届かないのが普通です。苦手なところ・リベンジ・図鑑に入らないのは、${LAP_NAME}と同じです。`),
      ...[...notes].map(([note, names]) => h('p', {}, `${names.join('・')}では、${note}`))];
  }
  // 「つくる」遊び方の説明。遊び方 → 文を作る口（遊び方を足す時は、ここに1行）。name は名前、at は前の遊び方のどのステージで開くか
  const MAKE_NOTES = {
    kami: ({ name, at, onlyIn, livesOf }) => `「${name}」${landsOf('oni').join() === landsOf('kami').join() ? 'も' : 'は'}${onlyIn('kami')}、鬼ハードのステージ${at}をクリアすると開きます。素数の札を置いて、条件に合う数を「つくる」遊び方です。${landsOf('kami').map(l => `${landName(l)}では${A.makeText(l, 'what')}`).join('、')}をつくります。考え方は、始める前に「ひでんの書」で読めます。いのち（${livesOf('kami')}こ）とクリアの決まりは、鬼ハードと同じです。`,
    zkami: ({ name, at, livesOf }) => `「${name}」は、神ハードのステージ${at}をクリアすると開く、その上の段です。問題の種類は神ハードと同じですが、つくった数が「できた！」を押すまで見えないので、暗算で確かめる必要があります。二乗の差のヒントと「おしい」の知らせはなく、「ひでんの書」は始める前にだけ読めます。いのちは${livesOf('zkami')}こです。クリアできなくて当たり前の難しさにしてあります。`
  };
  function hardRules() {
    const { stageRule, RULES } = root.ADV_CORE, { URA_OPEN_AT, ONI_OPEN_AT, openRule } = root.ADV_STATE;
    const rule = (mode, land, stage) => stageRule({ mode, land, stage, level: 1 }), last = RULES.BOSS_STAGE, need = r => `${r.total}問中${r.needFirst}問`;
    const firstBind = name => Array.from({ length: last }, (_, i) => i + 1).find(stage => rule('lap2', 'pf', stage).binds[name]), once = firstBind('once');
    const lapLands = is => LANDS.filter(l => is(l)).map(landName).join('・'), noSpare = lapLands(l => rule('lap2', l, once).maxShown === 0);
    // 森のほかの国の、クリアの線（どの国も同じ形なので、1つの国から読む）
    const others = LANDS.filter(l => l !== 'pf').map(landName).join('・'), firstRule = rule('lap2', 'mul', 1), more = firstRule.total - rule('ura', 'mul', 1).total;
    const allFrom = Array.from({ length: last }, (_, i) => i + 1).find(stage => (r => r.needFirst === r.total)(rule('lap2', 'mul', stage)));
    const wideIn = (mode, base) => Array.from({ length: last - 1 }, (_, i) => i + 1).filter(stage => root.ADV_CORE.lapWidth(base, stage, rule(mode, 'pf', stage).ds[0]).wide), wide = wideIn('lap2', 'ura');   // 森の、裏だけ数の幅が広い面（ボスも広い）
    const livesOf = mode => [...new Set(landsOf(mode).flatMap(l => Array.from({ length: last }, (_, i) => rule(mode, l, i + 1).lives)))].join('・'), lives = livesOf('oni');
    const onlyIn = mode => (landsOf(mode).length === LANDS.length ? '4つの国で遊べ' : `${landsOf(mode).map(landName).join('・')}だけで`);
    return [
      h('p', {}, `慣れた子のための、任意の遊び方です。「ハード」は、その国のステージ${URA_OPEN_AT - 1}をクリアすると開きます。問題が難しくなり、クリアに要る「いっぱつ」も増え、ステージでは解き方を見るとクリアになりません。`),
      h('p', {}, `要る「いっぱつ」は、${LANDS.map(l => `${landName(l)}が${need(rule('ura', l, 1))}`).join('、')}です。ボスは、どの国も${need(rule('ura', 'pf', last))}です。`),
      h('p', {}, `「鬼ハード」は${onlyIn('oni')}、ハードのステージ${ONI_OPEN_AT}をクリアすると開きます。全部の問題を解ききるとクリアです。1回まちがえるごとに「いのち」（ステージの番号が進むほど少なく、${lives}こ）が1つ減り、無くなると終わります。なかなかクリアできない難しさにしてあります。`),
      ...(root.ADV_KAMI ? makers().filter(mode => MAKE_NOTES[mode] && landsOf(mode).length).map(mode => h('p', {}, MAKE_NOTES[mode]({ name: A.makeNames[mode], at: openRule(mode).at, onlyIn, livesOf }))) : []),
      h('p', {}, `「${LAP_NAME}」は、4つの国をもう1周する遊び方で、その国のハードのボスをクリアすると開きます。開いたら、${last}つのステージを全部選べます。前から裏を遊んでいた国では、今まで開いていたステージは、そのまま遊べます。${landName('pf')}では、割った後の数を画面に出さないので、暗算して覚えておく必要があります（ステージ${firstBind('nolist')}からは、選んだ素数も見えません）。最後に残った素数は、押しても割れません。「素数だ！」で答えます。ステージ${wide.join('・')}とボスは、ハードより大きい数も出ます。ほかのステージは、ハードと同じ大きさです。`),
      h('p', {}, `${others}では、ハードより2つ上のステージの大きさの問題が出ます（ステージ${once}とボスは、いちばん難しい問題）。ステージ${allFrom - 1}まではハードより問題が${more}問多く、まちがえてよいのは${firstRule.total - firstRule.needFirst}問までです。ステージ${allFrom}からは、全問いっぱつでクリアです。まちがえてもヒントは出ません。`),
      h('p', {}, `ステージ${once}とボスは、1問につき答えられるのは1回だけです。${noSpare}のステージ${once}とボスは、1問でもまちがえると、そこで終わります。`),
      h('p', {}, `まちがえた問題は、苦手なところ・リベンジには入りません。正解した問題も、図鑑・札には入りません。`),
      ...plainRules({ rule, last, firstBind, others, wideIn }), ...lapOniRules({ rule, last, onlyIn, livesOf }),
      h('p', {}, '届かなくても、ふつうのステージの記録やすすめ方は変わりません。')];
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

  // 食い違いの2つの記録を見くらべる時だけ、前の版が知らない遊び方の分を1行ずつ足す（選ばなかった方の記録は、全部の端末から消えるため）
  // slots は、数える置き場（state の TIER_EXTRAS の鍵）。まだ遊べない遊び方の分も読む（後の版の端末が書いた記録を、黙って消さないため）
  const slotsPlayed = (s, slots) => slots.flatMap(key => root.ADV_STATE.heldStages(s, key)).filter(t => t.plays > 0);
  const tierSide = (name, ...slots) => ({ name, lost: name, none: 'まだ', played: s => slotsPlayed(s, slots).length > 0, line: s => `クリア ${slotsPlayed(s, slots).filter(t => t.clears > 0).length}` });
  const slotsOf = mode => root.ADV_STATE.TIER_EXTRAS.filter(({ key, mode: user = key, shape }) => shape === 'stages' && user === mode).map(x => x.key);   // その遊び方の置き場の全部
  // 対戦の神・絶対神は、勝った相手の数で見せる
  const NEW_SPEED = ['kami', 'zettai'];
  // 相手の人数は、絵の部品から取る（対戦の部品だけ読めなかった時も、どちらの記録で続けるかを選べるように）
  const speedRows = (s, strength) => root.ADV_ART.RIVALS.map((_, i) => root.ADV_STATE.speedTierOf(s, strength, i));
  // name 行の頭 ／ lost 無い方を残す時の注意で言う名前 ／ none 記録が無い方の文 ／ played(s) 遊んだか ／ line(s) 要点
  const sides = () => [
    ...makers().map(mode => tierSide(A.makeNames[mode], ...slotsOf(mode))),
    {
      name: '素数スピード', lost: '素数スピードの神・絶対神', none: '神・絶対神 まだ', played: s => NEW_SPEED.some(strength => speedRows(s, strength).some(r => r.wins + r.losses > 0)),
      line: s => NEW_SPEED.map(strength => `${SPEED_NAMES[strength]} ${speedRows(s, strength).filter(r => r.wins > 0).length}人に勝ち`).join('・')
    },
    tierSide(LAP_NAME, 'lap2'),
    tierSide('鬼ハード（森のほか）', 'oniRest'),   // 森の鬼は、前から出していないので数えない
    tierSide(PLAIN_NAME, 'lapPlain'),
    tierSide(LAP_ONI_NAME, 'lapOni'),
    tierSide('裏（神ハード）', 'lapKami'),
    tierSide('裏（絶対神ハード）', 'lapZkami'),
    tierSide('悪魔ハード', 'akuma'),
    tierSide('宇宙ハード', 'uchu'),
    tierSide('異次元ハード', 'ijigen'),
    tierSide('裏（悪魔ハード）', 'lapAkuma'),
    tierSide('裏（宇宙ハード）', 'lapUchu'),
    tierSide('裏（異次元ハード）', 'lapIjigen')
  ];
  // 記録ごとの行の配列。どちらの記録にも無い遊び方は出さない
  function sideLines(...records) {
    const shown = sides().filter(x => records.some(x.played));
    return records.map(s => shown.map(x => h('span', { class: 'adv-swap-kami' }, `${x.name} ${x.played(s) ? x.line(s) : x.none}`)));
  }
  // stays を残して goes を控えに回すと、記録が無くなる遊び方の注意
  const lostNotes = (stays, goes) => sides().filter(x => x.played(goes) && !x.played(stays)).map(x => h('span', {}, `${x.lost}の記録が無い方を残します。`));

  // 残っている控えの見出しと要点。どれも同じレベルに見える時があるので、いつ・何の時の控えかを添える
  const copyKind = source => ({ bak: '最後に保存する、1つ前の記録', day: 'その日に遊び始める前の記録' }[source] || '入れかえる前の記録');
  const copyWhen = at => A.whenText(at, { week: true, unknown: '日時の分からない控え' });
  const copyDigest = c => `${c.name || '名前なし'}・レベル${c.level}・経験値${c.xp}`;

  // 記録を入れかえる。できなければ理由を返し、できたら画面を開き直す（設定は殻が当て直す）。fresh は、最初からにする時だけ true
  function swap(replace, doneText, fresh) {
    const before = A.state(), result = replace();
    if (A.state() === before) return `${REPLACE_ERRORS[result.problem]}${KEPT}`;
    rememberAll();
    if (fresh) A.startOver();
    A.go(A.state().onboarded ? 'parent' : 'onboard');
    A.toast(doneText);
    if (A.cloud.configured()) A.cloud.syncNow();   // 食い違いになるなら、この画面に居る間に選ぶ所を出す
    return '';
  }

  /* ---------- おうちの方へ: クラウド保存 ---------- */
  const CLOUD_ABOUT = '学習の記録を、この端末とクラウド（ご家庭の Google スプレッドシート）に保存しています。名前と設定は送りません。';
  const CLOUD_STATES = {
    idle: 'まだ保存する記録がありません', busy: '送信中…', wait: '送信待ち（端末には保存済み・あとで自動で送ります）', err: 'つながりません（端末には保存済み・あとで自動で送り直します）',
    token: '合言葉が合いません。専用リンクを開き直してください', newer: '新しい版の記録がクラウドにあります。この画面を読み込み直してください',
    broken: 'クラウドの記録が読めません。この端末の記録で作り直せます。', bad: 'クラウドの記録が読めません。この端末の記録で作り直せます。',
    rejected: 'この端末の記録を、クラウドが受け取れませんでした。この画面を読み込み直してください。', size: '記録が大きすぎて送れません。端末には保存されています。',
    full: 'この端末の保存がいっぱいで、取り込めません。端末の空きを作ってから、この画面を読み込み直してください。', conflict: ''
  };
  // 次に押す物。ここに無い状態では出さない（押しても変わらない物を見せない）
  const CLOUD_ACTS = { save: ['idle', 'busy', 'ok', 'wait', 'err'], rebuild: ['broken', 'bad'], reload: ['newer', 'rejected', 'full'] };
  function cloudText({ kind, at }) {
    if (kind !== 'ok') return CLOUD_STATES[kind];
    const d = new Date(at);
    return at ? `保存済み（${d.getHours()}時${String(d.getMinutes()).padStart(2, '0')}分）` : '保存済み';
  }
  const CLOUD_ERRORS = {
    conflict: 'クラウドの記録が、その間に新しくなりました。もう一度選んでください。',
    err: 'つながらなかったので、まだ選べていません。少し待ってから、もう一度選んでください。',
    ...Object.fromEntries(['full', 'newer', 'invalid'].map(k => [k, REPLACE_ERRORS[k] + KEPT]))
  };
  const REBUILD_ERRORS = {
    err: 'つながらなかったので、まだ作り直せていません。少し待ってから、もう一度押してください。',
    none: 'クラウドの記録が、その間に変わりました。作り直していません。', conflict: 'クラウドの記録が、その間に変わりました。作り直していません。',
    full: CLOUD_ERRORS.full
  };
  const CLOUD_SIDES = { device: 'この端末の記録', cloud: 'クラウドの記録' };
  // どちらが進んでいるかを1行で
  function xpGap(own, other) {
    const gap = other.xp - own.xp;
    return gap ? `${gap > 0 ? 'クラウド' : 'この端末'}の方が経験値が ${Math.abs(gap)} 多い` : '経験値は同じです';
  }
  // place は「記録の置き場所」の1行目。設定がある間だけ、クラウドにも保存している事を書く。notice は画面の冒頭の空の箱で、食い違いの間だけ知らせを出す。
  // 部品は1度だけ作り、状態が変わったら出し入れする（貼っている途中の文字とフォーカスを失わない）
  function cloudPanel(box, place, notice) {
    const { cloud } = A, atHome = place.textContent;
    let working = false;
    const button = (text, onclick) => h('button', { class: 'adv-btn', onclick }, text);
    const title = h('h2', { tabindex: '-1' }, 'クラウド保存');
    const about = h('p'), state = h('p', { class: 'adv-sync-state', role: 'status' });
    const wrong = h('p', { class: 'adv-sync-wrong', 'data-land': 'mul', role: 'alert', hidden: true });
    const tell = text => { wrong.textContent = text; wrong.hidden = !text; };

    const field = h('input', { id: 'adv-sync-link', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && !e.repeat) take(); } });
    const linkBox = h('div', { class: 'adv-text' }, h('label', { for: 'adv-sync-link' }, '専用リンクを貼り付ける'), field, button('設定する', () => take()));
    function take() {
      const text = field.value.trim();
      if (!text) { field.focus(); return; }
      field.value = '';   // 合言葉の入った文字を、画面に残さない
      tell('');
      if (cloud.link(text)) title.focus();
      draw();
    }

    const mine = h('span'), other = h('span'), gap = h('p');
    const apart = h('div', { class: 'adv-sync-apart' },
      h('p', {}, 'この端末の記録と、クラウドの記録が食い違っています。続ける方を選んでください。選ばなかった方は、下の「前の記録へ戻す」に残ります。'),
      h('p', { class: 'adv-swap' }, h('span', {}, h('b', {}, CLOUD_SIDES.device), mine), h('span', {}, h('b', {}, CLOUD_SIDES.cloud), other)),
      gap,
      h('div', { class: 'adv-acts' },
        button('この端末の記録で続ける', () => choose('device')),
        button('クラウドの記録で続ける', () => choose('cloud'))));
    // 押した後の返事を待つ間に、2度押しても1回だけ
    async function once(job) {
      if (working) return;
      working = true;
      tell('');
      try {
        await job();
      } finally {
        working = false;
      }
      if (!box.isConnected) return;
      draw();
      if (doc.activeElement === doc.body) title.focus({ preventScroll: true });   // 押したボタンが引っこんだ時
    }
    const choose = which => once(async () => {
      const { conflict } = cloud.status(), own = A.state();
      if (!conflict) return;
      const rest = which === 'device' ? 'cloud' : 'device', records = { device: own, cloud: conflict.cloud }, less = records[rest].xp - records[which].xp;
      const [stays, goes] = sideLines(records[which], records[rest]);
      if (!await A.ask({
        title: 'この記録で続けますか？', ok: '続ける', cancel: 'やめる', danger: true,
        body: h('span', { class: 'adv-swap' },
          h('span', {}, h('b', {}, `残る記録（${CLOUD_SIDES[which]}）`), digest(records[which]), stays),
          h('span', {}, h('b', {}, `控えに回る記録（${CLOUD_SIDES[rest]}）`), digest(records[rest]), goes),
          less > 0 ? h('span', {}, `経験値が ${less} 少ない方を残します。`) : null,
          lostNotes(records[which], records[rest]))
      }) || !box.isConnected) return;
      // 窓を見ている間にクラウドが変わっていたら、見せていない記録を選んだ事にしない
      const latest = cloud.status().conflict;
      if (!latest) return;
      if (JSON.stringify(latest.cloud) !== JSON.stringify(conflict.cloud)) { tell(CLOUD_ERRORS.conflict); return; }
      const { ok, problem } = await cloud.choose(which);
      if (!ok) { tell(CLOUD_ERRORS[problem] || CLOUD_STATES[problem] || ''); return; }
      A.toast(`${CLOUD_SIDES[which]}で続けます`);
      if (box.isConnected) A.go(A.state().onboarded ? 'parent' : 'onboard');   // 「前の記録」の並びも新しくする
    });
    const rebuild = () => once(async () => {
      if (!await A.ask({
        title: 'クラウドを作り直しますか？', ok: '作り直す', cancel: 'やめる', danger: true,
        body: h('span', { class: 'adv-swap' }, h('span', {}, 'クラウドにある読めない記録を、この端末の記録に置きかえます。'), h('span', {}, h('b', {}, 'この端末の記録'), digest(A.state())))
      }) || !box.isConnected) return;
      const { ok, problem } = await cloud.repair();
      if (!ok) tell(REBUILD_ERRORS[problem] || CLOUD_STATES[problem] || REBUILD_ERRORS.none);
    });
    const quit = () => once(async () => {
      if (!await A.ask({
        title: 'クラウド保存をやめますか？', ok: 'クラウド保存をやめる', cancel: '続ける',
        body: 'この端末の記録はそのまま残ります。クラウドに保存した記録も消えません'
      }) || !box.isConnected) return;
      cloud.stop();
      title.focus();
    });

    const fix = button('この端末の記録でクラウドを作り直す', rebuild), reload = button('読み込み直す', () => root.location.reload());
    const now = button('今すぐ保存', () => once(() => cloud.syncNow()));
    const acts = h('div', { class: 'adv-acts' }, fix, reload, now, button('クラウド保存をやめる', quit));

    const section = h('section', { class: 'adv-sync' }, title, about, state, linkBox, apart, wrong, acts);
    notice.append(h('p', {}, 'この端末の記録と、クラウドの記録が食い違っています。'), button('選ぶ所へ', () => {
      section.style.scrollMarginTop = `${doc.getElementById('adv-bands').offsetHeight + 16}px`;   // 上に残る帯の下から見せる
      section.scrollIntoView();
      title.focus({ preventScroll: true });
    }));

    function draw() {
      const on = cloud.configured(), s = cloud.status(), text = on ? cloudText(s) : '';
      place.textContent = on ? CLOUD_ABOUT : atHome;
      about.textContent = on ? CLOUD_ABOUT : '未設定：保護者の方が専用リンクを開くと、クラウドにも自動で保存されます。';
      if (state.textContent !== text) state.textContent = text;
      state.hidden = !text;
      linkBox.hidden = on && s.kind !== 'token';
      acts.hidden = !on;
      fix.hidden = !CLOUD_ACTS.rebuild.includes(s.kind);
      reload.hidden = !CLOUD_ACTS.reload.includes(s.kind);
      now.hidden = Boolean(s.conflict) || !CLOUD_ACTS.save.includes(s.kind);
      apart.hidden = notice.hidden = !on || !s.conflict;
      if (!s.conflict) return;
      const both = [A.state(), s.conflict.cloud], lines = sideLines(...both);
      [mine, other].forEach((box, i) => box.replaceChildren(digest(both[i]), ...lines[i]));
      gap.textContent = xpGap(A.state(), s.conflict.cloud);
    }
    cloud.watch(draw);
    draw();
    if (cloud.status().conflict) cloud.syncNow();   // 選ぶ前に、クラウドの今の記録を読み直す
    return section;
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
        title: 'この記録に入れかえますか？', cancel: 'やめる', ok: check.lessXp ? 'つぎへ' : '入れかえる', danger: !check.lessXp,
        body: h('span', { class: 'adv-swap' }, h('span', {}, h('b', {}, '読み込む記録'), digest(check.state)), h('span', {}, h('b', {}, 'いまの記録'), digest(before)))
      }) || !box.isConnected) return;
      if (check.lessXp && (!await A.ask({
        title: '経験値が少ない記録です', cancel: 'やめる', ok: '少ない方に入れかえる', danger: true,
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
        title: 'この記録に戻しますか？', ok: '戻す', cancel: 'やめる', danger: true,
        body: h('span', { class: 'adv-swap' }, h('span', {}, h('b', {}, `戻す記録（${copyWhen(copy.at)}）`), copyDigest(copy)), h('span', {}, h('b', {}, 'いまの記録'), digest(A.state())))
      }) || !box.isConnected) return;
      tell(swap(() => STORE.restoreFrom(source, A.clock()), '選んだ記録に戻しました'));
    }
    const copyRow = c => h('li', {}, h('button', { class: 'adv-btn adv-copy', 'data-source': c.source, onclick: () => restore(c.source) },
      h('b', {}, copyWhen(c.at)), h('span', {}, copyDigest(c)), h('span', { class: 'adv-note' }, copyKind(c.source))));
    const past = STORE.backups(), PAST_FIRST = 4, morePast = past.slice(PAST_FIRST);
    const autoCopy = A.cloud.configured() || past.filter(c => c.source.startsWith('prev:')).length > STORE.PREV_KEEP;   // クラウド保存をやめた後も、残っていれば書く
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
        title: 'ほんとうに やり直しますか？', body: digest(A.state()), label: '下の欄に「やり直す」と入力してください。', ok: 'さいしょから やり直す', cancel: 'やめる', danger: true,
        check: text => (WORDS.includes(text) ? '' : '「やり直す」と入力してください。')
      });
      if (word === null || !box.isConnected) return;
      const now = A.clock(), fresh = { ...root.ADV_STATE.newState(now, 'reset'), settings: { ...A.state().settings } };
      tell(swap(() => STORE.replace(fresh, now, 'reset'), 'さいしょからに しました。前の記録は「おうちの方へ」から戻せます', true));
    }

    return h('section', {},
      h('h2', {}, '記録の控え'),
      h('p', {}, `記録を入れかえる前の控えは${STORE.PREV_KEEP}つまで、この端末に残ります。古い物から消えます。${autoCopy ? 'ほかの端末の続きを取り込む前の控えは、別に1つ残ります。' : ''}`),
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

  /* ---------- おうちの方へ: 遊び方の決まり ---------- */
  // 数は決まりの持ち主（core・state・speed）から読む。数の口が無い物は、実際に始めさせて読む
  function clearRules() {
    const { RULES, startRun, runSummary } = root.ADV_CORE;
    const line = (land, stage) => runSummary(startRun({ mode: 'stage', land, stage }));
    const need = ({ total, needFirst }) => `${total}問中 ${needFirst}問`;
    const shown = [...new Set(LANDS.map(l => line(l, 1)).sort((a, b) => a.total - b.total).map(r => `${r.total}問なら${r.maxShown}問`))].join('、');
    return [
      h('p', {}, `ステージは、番号が大きいほど難しくなります（${RULES.BOSS_STAGE}がボス）。クリアに要る「いっぱつ」の数は、次のとおりです。`),
      table('国ごとの、クリアに要るいっぱつの数', ['国', 'ステージ', 'ボス'], LANDS.map(l => [landName(l), need(line(l, 1)), need(line(l, RULES.BOSS_STAGE))])),
      h('p', {}, `ステージで解き方を見てよいのは、${shown}までです。`),
      h('p', {}, `ボスは、はじめに${RULES.BOSS_SHIELDS}枚のまもりがあり、解き方を見ると1枚減ります。1枚でも残っていることも、クリアの条件です。`)];
  }
  function stuckRules() {
    const { STUCK_AT, BOSS_ASSIST_AT, DETOUR_AT, BOSS_DETOUR_AT } = root.ADV_STATE;
    return [
      h('p', {}, `同じ国で${STUCK_AT}回続けて届かないと、初めからヒントが出る「ヒントつき」をすすめます。要る数と経験値は同じで、★は1つまでです。`),
      h('p', {}, `ボスは、${STUCK_AT}回続けて届かないと手前のステージの練習を、${BOSS_ASSIST_AT}回からは「ヒントつき」をすすめます。`),
      h('p', {}, `「ヒントつき」でも届かない時（${DETOUR_AT}回から。ボスは${BOSS_DETOUR_AT}回から）と、全部の国を終えて塔に${STUCK_AT}回続けて届かない時は、ほかのステージで力をつける「まわりみち」を間にはさみます。`)];
  }
  function towerRules() {
    const { RULES, towerPass, isGuardFloor } = root.ADV_CORE, last = lastStretchFrom();
    // 要る数が変わる階を並べる。例「3問、46階からは4問」
    const steps = guard => {
      const floors = Array.from({ length: last - 1 }, (_, i) => i + 1).filter(n => isGuardFloor(n) === guard);
      return floors.filter((n, i) => i === 0 || towerPass(n) !== towerPass(floors[i - 1])).map((n, i) => `${i ? `${n}階からは` : ''}${towerPass(n)}問`).join('、');
    };
    return [
      h('p', {}, `1つの階は${RULES.TOWER_QUESTIONS}問で、上の階ほど難しくなります。通過に要る「いっぱつ」は${steps(false)}です。${RULES.TOWER_GUARD_EVERY}階ごとの番人の階は${steps(true)}です。`),
      h('p', {}, `${last}階から上は、いちばん難しい問題を${RULES.TOWER_QUESTIONS}問とも「いっぱつ」で解く、終わりの無い腕だめしです。`),
      h('p', {}, 'ほかの遊びで力が付くと、その力に合う階まで自動で上がります。')];
  }
  // 神・絶対神の、おてつきの罰の文。数は強さごとに読み、同じ時は1つにまとめる
  function upperMiss(SPEED) {
    const [kami, zettai] = NEW_SPEED.map(strength => SPEED.speedPenalty(strength).give);
    return kami === zettai ? `かけら${kami}こが相手にわたります` : `相手にわたるかけらが、神では${kami}こ、絶対神では${zettai}こです`;
  }
  const speedRules = SPEED => [
    h('p', {}, '相手は、後に出てくるほど強くなります。対戦の前に「やさしめ・ふつう・つよめ」から強さを選べます。経験値は、勝った時だけ入ります。'),
    h('p', {}, `押しまちがえると（おてつき）、${SPEED.speedPenalty('normal').restMs / 1000}秒休みになり、自分のかけら${SPEED.speedPenalty('normal').give}こが相手にわたります。「とめる」は${SPEED.PAUSE_FREE}回までは何も動かず、その後は止めるたびに相手に${SPEED.PAUSE_COST}こ入ります。`),
    h('p', {}, '1度勝った相手とは、「鬼」の強さでも対戦できます。つよめよりさらに速い相手です。'),
    h('p', {}, `「鬼」に勝った相手とは「神」、「神」に勝った相手とは「絶対神」でも対戦できます。数が「48²−1」のような式で出るので、計算せずに式の形から素数を見ぬきます。神は、1こ取られると残りの数が見えます。絶対神は、最後まで見えません。おてつきでは、${upperMiss(SPEED)}。見ぬき方は、強さを選ぶ画面の「わざの 書」で読めます。`),
    h('p', {}, 'ひとりで遊ぶ時は、取った数に応じて経験値が入ります。おてつきと「とめる」では、取った数が同じだけ減ります。')];

  function rulesForParents() {
    const { RULES, PERKS } = root.ADV_CORE, SPEED = root.ADV_SPEED, again = RULES.REVIEW_QUESTIONS;
    const rule = (title, body) => h('div', { class: 'adv-rule' }, h('h3', {}, title), body);
    return h('section', { class: 'adv-rules' },
      h('h2', {}, '遊び方の決まり'),
      h('p', { class: 'adv-lead' }, 'でたらめに押しても、まぐれではほとんど進めない作りです。「いっぱつ」（1回目で正解）を決まった数だけ取って、はじめてクリアになります。'),
      h('div', { class: 'adv-rules-cols' },
        rule('経験値とレベル', [
          h('p', {}, '経験値は、クリアした回の終わりにまとめて入ります。届かなかった回と、途中でやめた回には入りません。自分で解いて見つけた素数とことわざは、どの回でも図鑑に残ります。'),
          h('p', {}, '問題の段（難しさ）が上がるほど、1問の経験値も多くなります。')]),
        rule('クリアの決まり', clearRules()),
        rule('続けて届かない時', stuckRules()),
        rule(['ハード・鬼ハード', ...laps().map(mode => A.tiers[mode])].join('・'), hardRules()),
        rule('むげんの塔', towerRules()),
        SPEED ? rule('素数スピード', speedRules(SPEED)) : null,   // 対戦の部品だけ読めなかった時も、ここは開ける
        rule('リベンジ', h('p', {}, `まちがえた問題を、1回に${again}問まで解き直します。${again}問とも「いっぱつ」の時だけ経験値が入り、1日${RULES.REVIEW_XP_RUNS_PER_DAY}回までです。その後も練習はできます。`)),
        rule('相棒のちから', [
          h('p', {}, '相棒は、進化するたびに「ちから」を1つ覚えます。クリアに要る「いっぱつ」の数は、ちからでは変わりません。'),
          h('ul', { class: 'adv-weak' }, PERKS.map(p => h('li', {}, h('b', {}, `レベル${p.level} ${p.name}`), h('span', {}, p.text))))])));
  }

  A.view('parent', {
    enter(box) {
      const s = A.state(), sum = A.summary(), { count, best, tickets } = sum.streak;
      const place = h('li', {}, '記録は、この端末のこのブラウザの中だけにあります。外へは送りません。');
      const notice = h('div', { class: 'adv-sync-notice', hidden: true });
      box.append(pageHead('おうちの方へ', 'settings', 'せってい'), h('div', { class: 'adv-page adv-parent' },
        h('p', { class: 'adv-lead' }, `${s.name || 'お子さん'}は、いまレベル${sum.level}（${sum.rank}）。続けている日数は ${count}日、いちばん長くて ${best}日です。お休み券は ${tickets}枚あります。`),
        notice,
        h('div', { class: 'adv-parent-cols' },
          h('div', {}, dailyRecord(s, sum.day), weakPoints(sum.weak, sum.day)),
          h('div', {}, landStats(s), hardStats(sum),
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
            h('section', {},
              h('h2', {}, '学びの考え方'),
              h('ul', { class: 'adv-dots-list' },
                h('li', {}, 'まちがえた問題は、1日後・3日後・7日後にもう一度出ます。忘れかけたころに解き直すためです。'),
                h('li', {}, '★3を取ったステージをくり返すと、経験値は半分です。'),
                h('li', {}, 'ほかの子との順位表や、お金のかかる仕組みはありません。'),
                h('li', {}, '時間で競うのは「素数スピード」だけです。ほかは、ゆっくり考えられます。'),
                h('li', {}, '休んだ日は「お休み券」が連続日数を守ります。毎日でなくても大丈夫です。'))))),
        rulesForParents(),
        h('div', { class: 'adv-parent-cols' },
          h('div', {}, A.cloud.ready() ? cloudPanel(box, place, notice) : null, backupPanel(box)),
          h('div', {},
            h('section', {},
              h('h2', {}, '記録の置き場所'),
              h('ul', { class: 'adv-dots-list' },
                place,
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

  A.onAdopt(rememberAll);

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
  // その素数に はじめて会える所
  function whereToMeet(p) {
    const at = root.ADV_CORE.firstMeet(p);
    if (!at) return '';
    return at.tower ? `むげんの塔 ${at.floor}階から 会えるかも。` : `${landName(at.land)} ${A.stageName(at.stage)}で 会えるかも。`;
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
    const before = PRIMES[PRIMES.indexOf(next) - 1], place = next ? whereToMeet(next) : '';
    panel.append(
      tally(have.length, PRIMES.length, 'こ', kira ? `キラは ${kira}こ` : ''),
      h('p', { class: 'adv-aim' }, next
        ? [h('b', {}, 'つぎの ねらい'), rt(`${before ? `${before}の つぎに 大きい` : 'いちばん 小さい'} 素数は なんだろう？ ${place}`)]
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
  // 開き方の決まりは ADV_STATE.secrets、文と見本の数は殻の A.secrets。並びの番号を「見た」の印に使う
  const secretsOpen = s => { const all = root.ADV_STATE.secrets(s); return A.secrets.map(m => all[m.mark].open); };
  function drawSecrets(panel, fresh) {
    const all = root.ADV_STATE.secrets(A.state()), ART = root.ADV_ART;
    const closed = (mark, { count, need }) => (mark === 'eyes'
      ? h('p', {}, `ほかの ひみつを あと ${need - count}つ 見つけると わかるよ`)
      : [h('p', {}, `あと ${need - count}たい`), h('span', { class: 'adv-pips', 'aria-hidden': 'true' }, Array.from({ length: need }, (_, k) => h('i', { 'data-on': k < count ? '1' : null })))]);
    panel.append(tally(A.secrets.filter(m => all[m.mark].open).length, A.secrets.length, 'つ', ''),
      h('p', { class: 'adv-aim' }, h('b', {}, 'けんきゅうノート'), `同じ しるしの 生き物を ${all.horn.need}たい たおすと、ひみつに 気づけるよ。`),
      h('ol', { class: 'adv-notebook' }, A.secrets.map((m, i) => {
        const { open } = all[m.mark];
        return h('li', { 'data-open': open ? '1' : null },
          h('div', { class: 'adv-notebook-art' }, art(ART.creature({ n: m.n, land: 'pf', mood: open ? 'happy' : 'idle', shadow: !open, showNumber: open })), open ? isNew(fresh, i) : null),
          h('div', {}, h('h2', {}, open ? m.name : '？？？'), open ? [h('p', {}, rt(`${m.line}。`)), h('p', { class: 'adv-note' }, m.why)] : closed(m.mark, all[m.mark])));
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
  // 覚えたちから・つぎのちから・その先（名前は出さず、レベルだけ）。絵は、そのちからを覚える姿
  function perkList(level) {
    const { PERKS } = root.ADV_CORE, ART = root.ADV_ART, next = PERKS.find(p => p.level > level);
    return h('section', { class: 'adv-walk' },
      h('h2', {}, rt('相棒の ちから'), h('span', {}, `${PERKS.filter(p => p.level <= level).length}/${PERKS.length}`)),
      h('ol', { class: 'adv-perks' }, PERKS.map(p => {
        const met = p.level <= level, isNext = p === next;
        return h('li', { 'data-met': met ? '1' : null, 'data-next': isNext ? '1' : null },
          art(met || isNext ? ART.companion(p.form, 'happy') : ART.lockIcon()),
          h('div', {}, h('b', {}, met ? p.name : isNext ? `レベル${p.level}で ${p.name}` : `レベル${p.level}で ？？？`),
            met || isNext ? h('span', { class: 'adv-note' }, rt(p.text)) : null));
      })));
  }
  // 裏の歩み。遊び方ごとに、遊べる国の合計（1回も遊んでいない裏は出さない）
  function lapList(tiers, mode) {
    const rows = landsOf(mode).map(land => tiers[mode][land]), sum = key => rows.reduce((n, r) => n + r[key], 0);
    return !sum('plays') ? null : h('section', { class: 'adv-walk' },
      h('h2', {}, rt(A.tiers[mode]), h('span', {}, `${sum('cleared')}/${rows.length * root.ADV_CORE.RULES.STAGES}`)),
      h('p', {}, 'あつめた ', art(root.ADV_ART.star(true, 'ほし'), 'adv-inline'), ` ${sum('stars')}/${sum('starsMax')}`));
  }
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
      perkList(sum.level), ...laps().map(mode => lapList(sum.tiers, mode)).filter(Boolean),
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
      const row = h('div', { class: 'adv-tab-row', role: 'tablist', 'aria-label': 'ずかんの しゅるい', onkeydown: e => move(e) }, tabs);
      function show(kind) {
        const fresh = unseen(kind), tab = tabs[names.indexOf(kind)];
        tabs.forEach(t => { t.setAttribute('aria-selected', t === tab); t.tabIndex = t === tab ? 0 : -1; });
        row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;   // 1段で横へ流れる時だけ動く。選んだ物を真ん中へ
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
      box.append(pageHead('ずかん'), h('div', { class: 'adv-tabs' }, row), panel);
      show(desk.tab);
      A.keys({ Escape: () => A.go('home') });
    }
  });

  /* ---------- むげんの塔の入口 ---------- */
  // この階の段・問題の数・要る数・次の番人の階。core に実際に始めさせて読む（決まりをここに写さない）
  function floorFacts(floor) {
    const CORE = root.ADV_CORE, run = CORE.runNextQuestion(CORE.startRun({ mode: 'tower', floor }), CORE.makeRng(floor), { recent: [] });
    let guard = floor;
    while (!CORE.isGuardFloor(guard)) guard += 1;
    return { step: run.q.d, total: CORE.RULES.TOWER_QUESTIONS, need: CORE.towerPass(floor), guard };
  }
  function towerPicture(floor, best, form) {
    const top = floor + 5, bottom = Math.max(1, floor - 3), ART = root.ADV_ART, { isGuardFloor } = root.ADV_CORE;
    // 窓の明かりは、のぼった階だけ（ちからで上の階から始めた時、下の階はまだ）
    const level = n => h('li', { class: 'adv-floor', 'data-now': n === floor ? '1' : null, 'data-done': n <= best ? '1' : null, 'data-guard': isGuardFloor(n) ? '1' : null },
      h('span', { class: 'adv-floor-no' }, `${n}階`),
      h('span', { class: 'adv-floor-wall' },
        n === floor ? h('span', { class: 'adv-floor-me' }, art(ART.companion(form, 'happy'))) : null,
        n >= floor && isGuardFloor(n) ? art(ART.guard({ size: A.guardSize(n), mood: 'idle' }), 'adv-floor-guard') : n === floor ? null : [h('i'), h('i'), h('i')]),
      h('span', { class: 'adv-floor-side' }, h('span', { class: 'adv-floor-tag' }, n === floor ? 'いま ここ' : n === best ? 'さいこう' : isGuardFloor(n) ? '番人' : '')));
    return h('div', { class: 'adv-sky', 'data-land': 'dl', 'data-sky': doc.documentElement.dataset.theme === 'night' ? 'yoru' : 'hiru', role: 'img', 'aria-label': `塔の ${floor}階に いるよ。${isGuardFloor(floor) ? '番人が まっているよ。' : ''}${best ? `いちばん 高く のぼったのは ${best}階` : 'まだ のぼっていないよ'}` },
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
      const s = A.state(), sum = A.summary(), { floor, best } = s.tower, open = sum.unlocks.tower, { RULES, UNLOCK_LEVEL, PERKS, isGuardFloor, towerPass, perks } = root.ADV_CORE, openAt = UNLOCK_LEVEL.tower;
      const { step, total, need, guard } = floorFacts(floor), last = floor >= lastStretchFrom(), { towerSkip } = perks(sum.level);
      const jump = towerSkip > RULES.TOWER_SKIP ? `ちから「${PERKS.find(p => p.id === 'jump').name}」で、` : '';
      const lands = LANDS.filter(l => l !== 'kj' || hasKotowaza());
      // のぼった階のつぎより上にいるのは、ちからに合う階まで引き上げられたから
      const note = sum.limitReached ? 'きょうの 回数は ここまで。また あした のぼろう' : floor > best + 1 ? `ちからが ついたので ${floor}階から！`
        : last ? 'さいごの うでだめし！' : isGuardFloor(floor) ? rt(`${floor}階は 番人の 階！`) : `${floor}階に ちょうせん`;
      const goal = last ? ['いちばん むずかしい問題を ', h('b', {}, `${total}問とも いっぱつ`)]
        : [`${total}問中 `, h('b', {}, `${need}問 いっぱつ`), rt(guard === floor ? 'で、番人に かてるよ' : 'で、つぎの 階へ')];
      const start = open
        ? [h('button', { class: 'adv-btn adv-btn--main adv-climb', 'aria-describedby': 'adv-climb-note', onclick: e => A.enterPlay({ mode: 'tower', floor }, e.currentTarget) }, 'のぼる'),
          h('p', { id: 'adv-climb-note' }, note),
          h('div', { class: 'adv-tower-now' },
            h('p', { class: 'adv-tower-step' }, h('span', { class: 'adv-power-name' }, 'この階の むずかしさ'), stepMeter(step)),
            h('p', { class: 'adv-tower-goal' }, goal),
            guard === floor ? null : h('p', {}, rt(`つぎの 番人は ${guard}階（あと ${guard - floor}階）。${towerPass(guard)}問 いっぱつで かてるよ`)))]
        : [h('p', { class: 'adv-locked' }, art(root.ADV_ART.lockIcon()), h('span', {}, h('b', {}, `Lv${openAt}で ひらくよ`), `いまは Lv${sum.level}。あと ${openAt - sum.level}つ レベルを 上げよう。`))];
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
              h('li', {}, 'きまった 数だけ いっぱつで とけたら、つぎの 階へ。たりない時は、同じ 階に なんどでも。'),
              h('li', {}, rt(`${jump}${total}問とも いっぱつなら ${towerSkip}階 のぼれるよ。番人の 階は とびこせないよ。`)),
              h('li', {}, rt(`${RULES.TOWER_GUARD_EVERY}階ごとに 番人が いて、すこし むずかしいよ。`)))),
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
  // 長い画面の下の方にあるので、クラウド保存の所まで送ってから見せる
  const showCloud = status => { A.cloud.show(status); A.go('parent'); doc.querySelector('.adv-sync').scrollIntoView(); };
  A.demoScene('parent-sync', () => showCloud({ kind: 'ok', at: A.clock(), conflict: null }));
  A.demoScene('parent-sync-conflict', () => {
    const mine = A.state();
    showCloud({ kind: 'conflict', at: null, conflict: { kind: 'fork', cloud: { ...A.demoState('new'), name: mine.name, xp: mine.xp + 340, days: mine.days } } });
  });
})(window);
