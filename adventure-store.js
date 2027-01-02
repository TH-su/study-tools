// 冒険モードの保存の出し入れ。渡された storage だけを使う（localStorage を名指ししない）。触る鍵は adv_ と advcfg_ で始まる物だけ。
// storage の読み書きが投げる例外は全部ここで受け、結果の problem で返す。
//
// ADV_STORE は1つの保存を受け持つ物。create(deps?) で別の1つを作れる（試験で2つのタブの代わりにする）。
//   deps は {state, core, speed, tz, newId}。ふだんは省く。newId は記録の番号（saveId）を作る関数
//
// ■ 公開する物
// open({storage, now}) → {status, state, fixed}
//   'new'         何も無かったので新しく作って書いた
//   'ok'          読めた（fixed は形が合わず既定へ戻した項目の名前。ふつうは空）
//                 fixed が空でない時は、次の commit が、直す前の文字（corrupt）と1つ前の良い控え（prev へ移す）を残してから書く
//   'restored'    本体が壊れていた（または本体だけ無かった）ので、1つ前の控えから戻して書いた
//   'corrupt'     どちらも読めない。何も書き換えない（壊れた中身の写しだけ残す）。state は null
//   'backup'      本体と1つ前の控えが無く、ほかの控え（day・prev）だけが残っている。何も書かない。state は null
//                 画面は backups() を見せて選んでもらい restoreFrom、または replace(newState(…), now, 'reset') で新しく始める
//   'newer'       新しい版の保存。書かない。state は null
//   'unavailable' storage が使えない。state は新しい物で、この画面の間だけ遊べる
// get() → 今の state（読めていない時は null）
// commit(ev, now) → {ok, state, rewards, applied, problem, dropped, backup}
//   ok      保存まで済んだ（2度目の同じ eid や形の合わない出来事も、保存と食い違わないので ok:true・applied:false）
//   problem null
//     'full'     書けなかった。出来事はメモリの中では当たっていて（applied:true）、次の commit で先に書く。遊び続けてよい
//     'conflict' ほかのタブがやり直し・読み込みをした。当てずに読み直した（state は新しい記録）。
//                画面は遊びを中断してホームへ戻す（続けると、前の記録の問題の結果が新しい記録に入る）
//     'gone'     起動した後に、保存が空か壊れた形に変わった（または open が 'corrupt'・'backup'）。書かない。
//                メモリの分は残るので replace(get(), now, 'restore') で書き直せる
//     'newer'    新しい版の保存になっていた。書かない
//   dropped 'conflict' の時に、書けずに貯めていて捨てた出来事の数（ほかは 0）
//   backup  1つ前の控え・その日の控え・ハードと鬼の記録の控えを書けなかった時だけ false（本体が書けていれば ok は true）
// pending() → 書けずに貯めている出来事の数
// replace(state, now, why:'reset'|'import'|'restore'|'sync') → {ok, state, problem:null|'invalid'|'full'|'newer'}
//   丸ごと置き換える（新しい saveId・やりかけは消す）。前の版と、今ある bak・day の控えを prev へ残してから置き換える（同じ記録が prev にあれば増やさない）。
//   残せない時は置き換えない。prev は新しい方から8つまで（古い順に押し出す）
//   storage が使えない間（open が 'unavailable'）は、メモリの中だけ置き換えて problem:'full'
//   'sync' はクラウドの続きの自動の取り込み（adventure-sync.js）だけが使う。端末の記録がクラウドの昔の版・空の時と、
//   途中までの進みを先に keepCopy(…, true) で残した時に使うので、prev・day・bak を動かさない（毎日の取り込みで、前からある控えを押し出さない）。書けない時はメモリの中も置き換えない
// keepCopy(state, now, auto?) → {ok, problem:null|'invalid'|'full'}   今の記録は変えずに、渡した記録を prev に残す（数の上限と、同じ記録の扱いは replace と同じ）
//   auto が true なら、自動の取り込みの前の版。prev の数に入れず1つだけ持ち、次の自動の控えと置きかえる（ほかの控えは押し出さない）
// backups() → [{source, at, level, xp, name}]   読める控えの全部。同じ記録は1つだけ。新しい順。source はそのまま restoreFrom へ渡す（'bak'・'day'・'prev:<時刻>'）
//   at は控えを取った時刻の ms（分からない時は null で、いちばん後ろ）
// restoreFrom(source, now) → replace と同じ形（無い・読めない時は problem:'none'）。'prev' は prev の中でいちばん新しい物。now を忘れると 'invalid'
// exportText() → 書き出す文字（JSON。state が無い時は ''）
// importCheck(text) → {ok, state, lessXp, error:null|'json'|'shape'|'newer'}   lessXp は経験値が今より少ない時
// session.get() → 控えた物か null ／ session.set(obj)・session.clear() → {ok, problem}
//   別の記録（やり直しの前など）のやりかけは返さない
// viewName.get() → 画面の名前（無い・知らない時は 'home'） ／ viewName.set(name) → {ok, problem}
// externalChange(key) → {changed, state, problem:null|'conflict'|'gone'|'newer'}
//   window の storage の出来事の key（全部消された時は null）を渡す。problem の意味は commit と同じ
// 前の版の窓は tiers（ハード・鬼の記録）を知らず、保存すると本体から消す（2回保存すると bak からも消える）。そのため tiers だけの控えを
//   別の鍵（adv_tiers_v1）にも {saveId, xp, tiers} で置く。書くのは tiers のある記録を保存できた時。書けなければ commit の backup が false になる。
//   open はこの控えと bak・day から、externalChange と commit はこの控えとこの窓が持つ分から戻す（state の keepTiers。同じ saveId の続きにだけ。
//   本体へは次の commit で入る）。控えが壊れていて戻せなかった時は、open の fixed に 'tiers' が入る。
//   壊れた控えは、その時に adv_tiers_v1_corrupt_<時刻> へ退避して片づけるので、知らせるのは1回だけ（退避できない端末では片づけず、次に開いた時も知らせる）
//   tiers の中の「ある時だけの項目」（state の TIER_EXTRAS。神ハードの kami・対戦の speedKami と speedZettai・裏モードの lap2・絶対神ハードの zkami・裏（ふつう）の lapPlain と、まだ遊べない遊び方の置き場5つ・悪魔と宇宙と異次元とその裏の置き場6つ）は、その項目を知らない版の窓が、本体と adv_tiers_v1 の両方から消す。
//   そのため、項目のある時は、同じ形の控えを、項目ごとに決めた鍵（kami は adv_tiers_v2、speedKami・speedZettai は adv_tiers_v3、lap2 は adv_tiers_v4、zkami は adv_tiers_v5、lapPlain と置き場5つは adv_tiers_v6、悪魔からの置き場6つは adv_tiers_v7）にも置き（その項目を知らない版は、この鍵を書き換えない）、
//   tiers が残って項目だけが無い記録には、上と同じ物から、無い項目だけを戻す（state の restoreTiers）。その鍵の項目が1つでもあれば控えを書き、読む時も1つでもあれば使える
//   書けない時・壊れていた時の扱いは adv_tiers_v1 と同じ（退避先は <鍵>_corrupt_<時刻>。知らせは同じ 'tiers'）
// PREV_KEEP → 置き換える前の版（prev）を残す数。いま 8
// memoryStorage() → 外へ何も書かない storage（見本・試験用）
(function (root) {
  'use strict';

  const MAIN = 'adv_state_v1';
  const BAK = MAIN + '_bak', DAY = MAIN + '_day';
  const TIERS = 'adv_tiers_v1';    // ハード・鬼の記録の控え {saveId, xp, tiers}
  const CORRUPT_MARK = '_corrupt_';
  const TIMES = MAIN + '_times';   // bak・day を取った時刻 {bak, day}
  const AUTO = MAIN + '_prevauto';   // 自動の取り込みの前の版が、どの prev か（鍵の名前）
  const PREV = MAIN + '_prev_', CORRUPT = MAIN + '_corrupt_';
  const PREV_KEEP = 8, CORRUPT_KEEP = 3;
  const SESSION = 'adv_session_v1', VIEW = 'advcfg_view';
  const VIEWS = ['home', 'map', 'play', 'zukan', 'tower', 'speed', 'settings', 'parent', 'onboard'];

  function part(given, globalName, file) {
    if (given) return given;
    if (root && root[globalName]) return root[globalName];
    if (typeof require === 'function') return require(file);
    throw new Error(file + ' が読み込まれていません');
  }
  const stateOf = deps => part(deps && deps.state, 'ADV_STATE', './adventure-state.js');
  const coreOf = deps => part(deps && deps.core, 'ADV_CORE', './adventure-core.js');
  // 控えの鍵の全部と、その控えに入れておく物が tiers にあるか（TIERS は tiers があれば、ほかは、その鍵の「ある時だけの項目」が1つでもあれば）
  const copyKeys = deps => [TIERS, ...new Set(stateOf(deps).TIER_EXTRAS.map(x => x.copy))];
  const hasPart = (tiers, key, deps) => Boolean(tiers) && (key === TIERS || stateOf(deps).TIER_EXTRAS.some(x => x.copy === key && tiers[x.key]));

  function memoryStorage() {
    const items = new Map();
    return {
      get length() { return items.size; },
      key: i => (i < items.size ? Array.from(items.keys())[i] : null),
      getItem: k => (items.has(String(k)) ? items.get(String(k)) : null),
      setItem(k, v) { items.set(String(k), String(v)); },
      removeItem(k) { items.delete(String(k)); }
    };
  }

  // 同じ時刻に開いた2つの記録でも番号が重ならないように、乱数も足す
  const randomId = now => now.toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  function create(deps) {
    const newId = (deps && deps.newId) || randomId;
    let storage = null;
    let state = null;        // 今の記録（書けていない分も当ててある）
    let saveId = '';         // どの記録を遊んでいるか
    let status = 'corrupt';  // open の結果。state が null の時の理由に使う
    let neverSaved = false;  // この記録がまだ一度も storage に入っていない（空でも「消えた」と見なさない）
    let swapped = false;     // neverSaved のまま、メモリの中だけで置き換えた（見つけた保存の続きではない）
    let queue = [];          // 書けずに貯めた {ev, now}

    /* ---------- storage の読み書き ---------- */
    function read(key) {
      try {
        return { ok: true, text: storage.getItem(key) };
      } catch (e) {
        return { ok: false, text: null };
      }
    }
    // 書いた後に読み返す（例外を出さずに捨てる設定の端末があるため）
    function write(key, text) {
      try {
        storage.setItem(key, text);
        return storage.getItem(key) === text;
      } catch (e) {
        return false;
      }
    }
    function remove(key) {
      try {
        storage.removeItem(key);
        return true;
      } catch (e) {
        return false;
      }
    }
    // 名前の後ろの時刻が新しい順。一覧が読めない時は null
    function stamped(prefix) {
      try {
        const keys = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k.startsWith(prefix) && /^\d+$/.test(k.slice(prefix.length))) keys.push(k);
        }
        return keys.sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
      } catch (e) {
        return null;
      }
    }
    // 時計が戻されていても、今の分がいちばん新しい名前になるようにする
    const stampAfter = (prefix, keys, now) => Math.max(Math.floor(now), keys.length ? Number(keys[0].slice(prefix.length)) + 1 : 0);
    // 時刻つきの名前で残し、多い分は古い物から消す。残せたら true
    function keep(prefix, text, now, max) {
      const keys = stamped(prefix);
      if (!keys) return false;
      if (keys.some(k => read(k).text === text)) return true;   // 同じ中身で古い退避を押し出さない
      if (!write(prefix + stampAfter(prefix, keys, now), text)) return false;
      keys.slice(max - 1).forEach(remove);
      return true;
    }

    // 記録の番号だけが違う物は、同じ記録と見る（控えから戻すたびに番号が新しくなるため）
    function sameRecord(a, b) {
      const body = text => {
        const r = parse(text);
        return r.kind === 'ok' ? JSON.stringify({ ...r.state, saveId: '' }) : text;
      };
      return a === b || body(a) === body(b);
    }
    // 置き換える前の版を残す。同じ記録の控えがもうあれば、増やさず新しい時刻へ移す。残せたら true
    function keepPrev(text, now) {
      const keys = stamped(PREV);
      if (!keys) return false;
      const twins = keys.filter(k => sameRecord(read(k).text, text));
      if (!write(PREV + stampAfter(PREV, keys, now), text)) return false;
      twins.forEach(remove);
      const auto = read(AUTO).text;
      keys.filter(k => !twins.includes(k) && k !== auto).slice(PREV_KEEP - 1).forEach(remove);
      return true;
    }
    // 自動の取り込みの前の版を残す。前の自動の控えとだけ置きかえる。残せたら true
    function keepAuto(text, now) {
      const keys = stamped(PREV);
      if (!keys) return false;
      if (keys.some(k => sameRecord(read(k).text, text))) return true;
      const key = PREV + stampAfter(PREV, keys, now), old = read(AUTO).text;
      if (!write(key, text)) return false;
      if (!write(AUTO, key)) {   // 印の無い控えは、次から置きかえられない
        remove(key);
        return false;
      }
      if (keys.includes(old)) remove(old);
      return true;
    }
    // bak・day は次の保存で上書きされるので、その前に prev へ移しておく。読めない物と、prev にもう同じ記録がある物は何もしない。残せたら true
    function saveCopy(key, now) {
      const { text } = read(key);
      if (parse(text).kind !== 'ok') return true;
      const keys = stamped(PREV), auto = read(AUTO).text;   // 自動の控えは次の取り込みで消えるので、残してある物に数えない
      return Boolean(keys) && (keys.some(k => k !== auto && sameRecord(read(k).text, text)) || keepPrev(text, now));
    }

    // 文字を記録として読む。kind は 'none' 無い・'ok'・'newer'・'broken'
    function parse(text) {
      if (text === null) return { kind: 'none' };
      let obj;
      try {
        obj = JSON.parse(text);
      } catch (e) {
        return { kind: 'broken', notJson: true };
      }
      const r = stateOf(deps).validateState(obj, deps);
      if (r.ok) return { kind: 'ok', state: r.state, fixed: r.fixed, text };
      return { kind: r.newer ? 'newer' : 'broken' };
    }

    /* ---------- 開く ---------- */
    function open(opts) {
      storage = opts.storage;
      queue = [];
      neverSaved = false;
      swapped = false;
      const result = (kind, s, fixed) => {
        status = kind;
        state = s;
        saveId = s ? s.saveId : '';
        return { status, state, fixed: fixed || [] };
      };
      const { now } = opts;
      const fresh = () => stateOf(deps).newState(now, newId(now));
      const main = read(MAIN), bak = read(BAK);
      if (!main.ok || !bak.ok) {
        neverSaved = true;
        return result('unavailable', fresh());
      }
      const cur = parse(main.text);
      if (cur.kind === 'ok') {
        const s = withTiers(cur.state, null, [bak.text, read(DAY).text]);
        // 中身が記録にもうある控えは、壊れていても次の保存で書き直される
        const lost = copyKeys(deps).filter(key => !hasPart(s.tiers, key, deps) && tiersCopy(s, key).broken);
        for (const key of lost) if (keep(key + CORRUPT_MARK, read(key).text, now, CORRUPT_KEEP)) remove(key);
        return result('ok', s, lost.length ? [...cur.fixed, 'tiers'] : cur.fixed);
      }
      if (cur.kind === 'newer') return result('newer', null);

      const old = parse(bak.text);
      if (cur.kind === 'none' && old.kind === 'none') {
        // ほかの控えだけが残っている時に新しく始めると、次の保存でその控えを上書きしてしまう
        const rest = copies().map(c => c.kind);
        if (rest.includes('ok')) return result('backup', null);
        if (rest.includes('newer')) return result('newer', null);
        const s = fresh();
        neverSaved = !write(MAIN, JSON.stringify(s));
        return result(neverSaved ? 'unavailable' : 'new', s);
      }
      const kept = cur.kind === 'none' || keep(CORRUPT, main.text, now, CORRUPT_KEEP);
      if (old.kind === 'newer') return result('newer', null);
      if (old.kind === 'broken' || old.kind === 'none') return result('corrupt', null);
      // 壊れた中身を退避できた時だけ上書きする。書けない時もメモリで遊べ、commit が 'gone' を返して知らせる
      const back = withTiers(old.state, null, [read(DAY).text]);
      if (kept) write(MAIN, JSON.stringify(back));
      return result('restored', back, old.fixed);
    }

    // 鍵 key の控えを読む。中の形は、記録に付けて validateState に通して確かめる。broken は、控えはあるのに読めない時
    function tiersCopy(s, key) {
      const { text } = read(key), broken = { state: null, broken: true };
      if (text === null) return { state: null, broken: false };
      let box = null;
      try {
        box = JSON.parse(text);
      } catch (e) {
        return broken;
      }
      if (!box || typeof box.saveId !== 'string' || !Number.isFinite(box.xp)) return broken;
      const { tiers } = stateOf(deps).validateState({ ...s, tiers: box.tiers }, deps).state;
      return hasPart(tiers, key, deps) ? { state: { saveId: box.saveId, xp: box.xp, tiers }, broken: false } : broken;
    }
    // 今の記録の tiers を、入れておく物のある鍵の全部に控える。全部書けたら true
    function keepTiersCopy(s) {
      const text = s.tiers && JSON.stringify({ saveId: s.saveId, xp: s.xp, tiers: s.tiers });
      return copyKeys(deps).filter(key => hasPart(s.tiers, key, deps)).map(key => write(key, text)).every(Boolean);
    }
    // 丸ごと置き換えた後。その記録に無い分の、前の控えを消す
    function swapTiersCopy(s) {
      copyKeys(deps).filter(key => !hasPart(s.tiers, key, deps)).forEach(remove);
      keepTiersCopy(s);
    }

    // 前の版の窓が保存すると、本体から tiers（ハード・鬼の記録）が消える。残っている物（専用の控え・この窓の分 mine・控えの文字 texts）のうち、いちばん進んだ物から戻す
    // 少し前の版の窓が保存した時は、tiers は残って、その版が知らない「ある時だけの項目」だけが消える。その時も同じ物から、無い項目だけを戻す
    function withTiers(s, mine, texts) {
      const gone = s.tiers ? stateOf(deps).TIER_EXTRAS.map(x => x.key).filter(key => !s.tiers[key]) : null;
      if (gone && !gone.length) return s;
      // 無い項目の名前が、戻す元のどこにも無ければ、控えを読み解かずに終える（保存のたびに通る。まだ遊べない遊び方の項目は、いつも無い）
      const kept = [...copyKeys(deps).map(key => read(key).text), ...(texts || [])].filter(Boolean);
      if (gone && !gone.some(key => (mine && mine.tiers && mine.tiers[key]) || kept.some(text => text.includes(`"${key}"`)))) return s;
      const others = (texts || []).map(parse).filter(c => c.kind === 'ok').map(c => c.state);
      return stateOf(deps).restoreTiers(s, [...copyKeys(deps).map(key => tiersCopy(s, key).state), mine, ...others]);
    }

    /* ---------- 出来事を当てる ---------- */
    const applyTo = (s, item) => stateOf(deps).applyEvent(s, item.ev, item.now, deps);
    const answer = o => ({ ok: false, state, rewards: [], applied: false, problem: null, dropped: 0, backup: true, ...o });

    // 書けない・書いてはいけない時。メモリの中だけで当て、出来事を貯める
    function applyInMemory(item, problem) {
      const r = applyTo(state, item);
      if (r.applied) queue.push(item);
      state = r.state;
      return answer({ state, rewards: r.rewards, applied: r.applied, problem });
    }
    function adopt(next) {
      const dropped = queue.length;
      state = next;
      saveId = next.saveId;
      queue = [];
      neverSaved = false;
      swapped = false;
      return dropped;
    }

    // その日の最初の保存の前の版と、1つ前の版を残す。両方残せたら true
    function backUp(cur, now) {
      const today = stateOf(deps).dayKey(now, deps && deps.tz);
      const firstToday = !Object.prototype.hasOwnProperty.call(cur.state.days, today);   // その日の出来事は必ず days[今日] を作る
      const dayOk = !firstToday || write(DAY, cur.text);
      const bakOk = write(BAK, cur.text);
      const times = readTimes();
      if (firstToday && dayOk) times.day = now;
      if (bakOk) times.bak = now;
      write(TIMES, JSON.stringify(times));   // 書けなくても控えは使える（一覧の時刻が分からないだけ）
      return bakOk && dayOk;
    }
    function readTimes() {
      let box = null;
      try {
        box = JSON.parse(read(TIMES).text);
      } catch (e) {
        box = null;   // 読めない時刻は、無いのと同じ
      }
      const at = k => (box && Number.isFinite(box[k]) ? box[k] : null);
      return { bak: at('bak'), day: at('day') };
    }
    // 本体のほかに残っている控え全部（読めない物も kind で返す）
    function copies() {
      const times = readTimes();
      const prevs = (stamped(PREV) || []).map(k => ({ source: 'prev:' + k.slice(PREV.length), key: k, at: Number(k.slice(PREV.length)) }));
      return [{ source: 'bak', key: BAK, at: times.bak }, { source: 'day', key: DAY, at: times.day }, ...prevs]
        .map(c => ({ ...c, ...parse(read(c.key).text) }));
    }
    function backups() {
      if (!storage) return [];
      // 入れかえの時に prev へ移した物は、bak・day にも同じ記録が残っている。時刻の正しい bak・day の方だけを出す
      return copies().filter((c, i, all) => c.kind === 'ok' && !all.slice(0, i).some(o => o.kind === 'ok' && sameRecord(o.text, c.text))).sort((a, b) => (b.at || 0) - (a.at || 0))
        .map(({ source, at, state: s }) => ({ source, at, level: coreOf(deps).levelFromXp(s.xp).level, xp: s.xp, name: s.name }));
    }

    function commit(ev, now) {
      const item = { ev, now };
      if (!state) return answer({ problem: status === 'newer' ? 'newer' : 'gone' });
      const main = read(MAIN);
      if (!main.ok) return applyInMemory(item, 'full');
      const cur = parse(main.text);
      if (cur.kind === 'newer') return applyInMemory(item, 'newer');
      if (cur.kind === 'broken' || (cur.kind === 'none' && !neverSaved)) return applyInMemory(item, 'gone');
      if (cur.kind === 'ok' && neverSaved && !swapped) saveId = cur.state.saveId;   // 使えなかった storage が戻り、本当の記録があった。続きとして足す
      if (cur.kind === 'ok' && cur.state.saveId !== saveId) {
        const dropped = adopt(withTiers(cur.state));
        return answer({ state, problem: 'conflict', dropped });
      }

      // メモリの state でなく、今の保存に当てる（ほかのタブの分を消さないため）
      // まだ一度も書けていない時だけは、貯めた分も当て済みのメモリの state がそのまま元になる。
      let next = state;
      if (cur.kind === 'ok') {
        next = withTiers(cur.state, state);   // ここでも戻さないと、読み直した時に戻した分が、この保存でまた消える
        for (const waiting of queue) next = applyTo(next, waiting).state;
      }
      const r = applyTo(next, item);
      next = r.state;
      if (!r.applied && queue.length === 0 && cur.kind === 'ok') {
        state = next;
        neverSaved = false;
        return answer({ ok: true, state });
      }
      // 書く前に形を確かめる。直した所があれば直した方を書く（読めない物を保存に残さない）
      const check = stateOf(deps).validateState(next, deps);
      if (!check.ok) return applyInMemory(item, 'gone');
      next = check.state;

      const failed = () => {
        if (r.applied) queue.push(item);
        state = next;
        return answer({ state, rewards: r.rewards, applied: r.applied, problem: 'full' });
      };
      let backup = true;
      if (cur.kind === 'ok') {
        // 一部の項目を直して読んだ版は、控えに写さず元の文字を退避する（前の正しい控えを残す）
        if (cur.fixed.length === 0) backup = backUp(cur, now);
        // この後の保存で bak が直した版に置きかわるので、直す前の良い控えも prev へ移しておく
        else if (!keep(CORRUPT, cur.text, now, CORRUPT_KEEP) || !saveCopy(BAK, now)) return failed();
      }
      if (!write(MAIN, JSON.stringify(next))) return failed();
      state = next;
      queue = [];
      neverSaved = false;
      if (!keepTiersCopy(next)) backup = false;
      return answer({ ok: true, state, rewards: r.rewards, applied: r.applied, backup });
    }

    /* ---------- 丸ごと置き換える ---------- */
    function replace(nextState, now, why) {
      const no = problem => ({ ok: false, state, problem });
      const checked = stateOf(deps).validateState(nextState, deps);
      if (!checked.ok || !Number.isFinite(now) || !['reset', 'import', 'restore', 'sync'].includes(why)) return no('invalid');
      const copy = why !== 'sync';   // 控えを動かすか
      const next = { ...checked.state, saveId: newId(now) };
      const main = read(MAIN);
      const cur = main.ok ? parse(main.text) : { kind: 'none' };
      if (cur.kind === 'newer') return no('newer');

      // 控えは古い順（day → bak → 今の版）に移す。上限で押し出されるのは古い方から
      if (copy && ![DAY, BAK].every(key => saveCopy(key, now))) return no('full');
      if (copy && cur.kind === 'ok' && !keepPrev(cur.text, now)) return no('full');
      if (cur.kind === 'broken' && !keep(CORRUPT, main.text, now, CORRUPT_KEEP)) return no('full');
      // 保存が消えた・壊れた後は、メモリにある分が最後の正しい版
      if (copy && cur.kind !== 'ok' && state && !neverSaved && !keepPrev(JSON.stringify(state), now)) return no('full');
      const written = main.ok && write(MAIN, JSON.stringify(next));
      if (!written && (!neverSaved || !copy)) return no('full');
      adopt(next);
      status = 'ok';
      neverSaved = !written;
      swapped = !written;
      if (written) {
        remove(SESSION);
        swapTiersCopy(next);   // 書けなくても、番号の違う前の控えは使われない
      }
      return { ok: written, state, problem: written ? null : 'full' };
    }

    function keepCopy(copyState, now, auto) {
      const checked = stateOf(deps).validateState(copyState, deps);
      if (!checked.ok || !Number.isFinite(now)) return { ok: false, problem: 'invalid' };
      return wrote(Boolean(storage) && (auto ? keepAuto : keepPrev)(JSON.stringify(checked.state), now));
    }

    function restoreFrom(source, now) {
      const found = storage && copies().find(c => c.source === source || (source === 'prev' && c.source.startsWith('prev:')));
      if (!found || found.kind !== 'ok') return { ok: false, state, problem: 'none' };
      return replace(found.state, now, 'restore');
    }

    /* ---------- 書き出し・読み込み ---------- */
    const exportText = () => (state ? JSON.stringify(state) : '');
    function importCheck(text) {
      const no = error => ({ ok: false, state: null, lessXp: false, error });
      const r = parse(String(text).replace(/^\uFEFF/, ''));
      if (r.kind === 'newer') return no('newer');
      if (r.kind !== 'ok') return no(r.notJson ? 'json' : 'shape');
      return { ok: true, state: r.state, lessXp: Boolean(state) && r.state.xp < state.xp, error: null };
    }

    /* ---------- ほかのタブの書き込み ---------- */
    function externalChange(key) {
      const out = (changed, problem) => ({ changed, state, problem });
      if ((key !== null && key !== MAIN) || !storage) return out(false, null);
      const main = read(MAIN);
      if (!main.ok) return out(false, null);
      const cur = parse(main.text);
      if (cur.kind === 'newer') return out(false, 'newer');
      if (cur.kind !== 'ok') return out(false, neverSaved && cur.kind === 'none' ? null : 'gone');
      if (state && !neverSaved && cur.state.saveId === saveId) {
        state = queue.reduce((s, item) => applyTo(s, item).state, withTiers(cur.state, state));
        return out(true, null);
      }
      if (neverSaved) return out(false, null);   // まだ一度も書けていない分は、次の commit が続きとして足す
      adopt(withTiers(cur.state));
      status = 'ok';
      return out(true, 'conflict');
    }

    /* ---------- やりかけと、最後の画面 ---------- */
    const wrote = ok => ({ ok, problem: ok ? null : 'full' });
    const session = {
      get() {
        let box;
        try {
          box = JSON.parse(read(SESSION).text);
        } catch (e) {
          return null;   // 読めないやりかけは、無いのと同じ（経験値は1問ごとに保存済み）
        }
        return box && box.saveId === saveId && box.data ? box.data : null;
      },
      set: obj => wrote(write(SESSION, JSON.stringify({ saveId, data: obj }))),
      clear: () => wrote(remove(SESSION))
    };
    const viewName = {
      get() {
        const { text } = read(VIEW);
        return VIEWS.includes(text) ? text : 'home';
      },
      set: name => (VIEWS.includes(name) ? wrote(write(VIEW, name)) : { ok: false, problem: 'invalid' })
    };

    return { open, get: () => state, commit, pending: () => queue.length, replace, keepCopy, backups, restoreFrom, exportText, importCheck, session, viewName, externalChange };
  }

  const api = { ...create(), create, memoryStorage, PREV_KEEP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_STORE = api;
})(typeof window !== 'undefined' ? window : null);
