// 冒険モードの記録を、家庭の Google スプレッドシート（受け口は gas/adventure-sync.js）にも保存する。
// 端末には必ず先に保存してある。ここは、その写しを送る・ほかの端末の続きを取り込む事だけをする。設定の無い端末では、通信も書き込みもしない。
// 名前（name）と設定（settings）は送らない。記録は丸ごとどちらかを選び、項目ごとには混ぜない。
// 触る鍵は advcfg_sync で始まる物だけ（記録そのものは ADV_STORE を通す）。合言葉と URL は、状態・返り値・エラーの文に入れない。
//
// ADV_SYNC は1つの端末の分を受け持つ物。init(deps) で始める。create(deps) で別の1つを作れる（試験で2台目の代わりにする）。
//   deps は {store, state, core, storage, fetch, now, setTimeout, clearTimeout, random, quiet, onAdopt, onStatus}
//     storage   設定と控えの置き場。無い時は、いつも未設定（'off'）として動く
//     quiet()   今、記録を入れかえてよいか（ホームか地図で、窓も演出も無い時に true）。省くと、いつもよい。touch() からの書き込みも、true の時だけ行う
//     onAdopt(kind)  端末の記録が入れかわった後に呼ぶ（図鑑の「NEW」の控え直しと、ホームへ戻す・帯を出すのは画面の仕事）。kind は
//       'boot'    boot の中で取り込んだ（画面が始まる前。boot の答えも {adopted:true}）
//       'auto'    遊んでいる間に、ほかの端末の続きを取り込んだ（quiet() が true の時だけ）
//       'choose'  choose('cloud') で保護者が選んだ
//       'restore' restoreFromCloud()
//       'tab'     この端末のほかの窓が記録を入れかえていたのを、ここが先に見つけた（store.externalChange の 'conflict' と同じ。遊びを中断してホームへ戻す）
//     onStatus()     status() の答えが変わった時に呼ぶ
//
// ■ 公開する物
// init(deps) → ADV_SYNC（下の口がこの1つに向く） ／ create(deps) → 下の口を持つ1つ分
// configured() → 真偽
// takeLink(text) → {ok, problem:null|'bad'|'full'}   専用リンク全体・'#sync=…'・中身だけ、のどれでもよい。URL の # は消さない（画面の仕事）
//   'bad' は使えないリンク、'full' は設定を書けなかった時。どちらも前の設定のまま。すぐには通信しない（この後の boot・syncNow か、約3秒後に始まる）
//   同じ保存先のリンクを開き直した時は、続きのまま（控えを消さない）
// stop()  設定と控えを消す（端末の記録とクラウドの記録は消さない）
// status() → {kind, at, conflict}
//   kind 'off' 未設定 ／ 'idle' まだ何もしていない・どちらも空 ／ 'busy' 通信中 ／ 'ok' 保存済み ／ 'wait' 送信待ち・取り込み待ち ／ 'err' つながらない（次のきっかけで送り直す）
//     ／ 'conflict' 保護者が選ぶ ／ 'token' 合言葉が違う ／ 'newer' 新しい版の記録がある ／ 'broken' 保存済みが壊れている（repair で作り直せる）
//     ／ 'bad' クラウドの記録か送った記録の形が合わない ／ 'size' 大きすぎて送れない ／ 'full' 端末がいっぱいで取り込めない
//   at は最後に保存できた（クラウドと同じだと分かった）時刻の ms。この起動でまだ無ければ null
//   conflict は null か {kind:'fork'|'swapped'|'lower', cloud}（cloud は端末の name・settings を重ねた記録）。
//     食い違ったまま読み直している間（kind は 'busy'）も入っている。通信に失敗しても、食い違いは 'conflict' のまま残る
// boot() → Promise {adopted}   store.open の後、画面を始める前に1度。4秒までに必ず終わり、投げない
// touch()   画面が変わった・記録を保存した時に何度呼んでもよい。3秒まとめてから、静かな時（quiet() が true）だけ判定して送る
//   問題・対戦の途中は何もしない（1問ごとに送らない）。静かな画面に変わった時の touch() で、まとめて送る
// syncNow() → Promise status の答え   読み直してから判定する（今すぐ保存・画面が戻った時・online）。投げない
// flush()   画面を隠す・閉じる時。送っていない進みがあれば、返事を待たずに送る
// choose('device'|'cloud') → Promise {ok, problem}   食い違いを保護者が選ぶ。選ばなかった方は store の prev に残る
//   problem は null・'none' もう食い違っていない・'conflict' その間にクラウドが変わった（新しい方を見せて選び直す）・'full' 控えを残せない／取り込めない・ほかは status の kind と同じ
// repair() → Promise {ok, problem}   壊れたクラウドの記録を、この端末の記録で作り直す（problem は choose と同じ。壊れていなければ 'none'）
// restoreFromCloud() → Promise {ok, problem}   端末の記録が読めない時に、クラウドの記録から始める（'none' はクラウドも空。ほかは choose と同じ）
//   端末の名前と設定も読めない時は、名前は '' ・設定は始めの値になる
// 純関数
//   payload(state) → 送る形（name は ''、settings は始めの値、saveId は決まった文字）
//   fingerprint(state) → 進みの指紋の文字。名前・設定・applied・遊んでいない日は入れない
//   isEmpty(state) → 経験値が 0 で、どの日も遊んでいない
//   decide({cloud, local:{fp, xp, empty, saveId}, seen, dev, shape}) → {act, kind}
//     cloud は受け口の答え {rev, fp, by, shape, hist, state} に、broken（保存済みが壊れている）か bad（importCheck を通らない）の印を足した物
//     act は 'broken'|'newer'|'bad'|'idle'|'push'|'same'|'adopt'|'conflict'。kind は conflict の時だけ 'fork'|'swapped'|'lower'（ほかは null）
//   SHAPE   記録の形の番号。newState の項目を足す・変える時に1つ上げる
(function (root) {
  'use strict';

  const SHAPE = 1;
  const CONFIG = 'advcfg_sync', DEV = 'advcfg_sync_dev', SEEN = 'advcfg_sync_seen';
  const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/, TOKEN_OK = /^[A-Za-z0-9_-]{24,}$/;
  const MAIN = 'adv_state_v1';   // ほかの窓の書き込みを読み直す時に store へ渡す名前
  const SAVE_ID = 'cloud';
  const BOOT_MS = 4000, TOUCH_MS = 3000, TIMEOUT_MS = 30000;
  const KEEPALIVE_MAX = 60000;   // ブラウザの上限は約64KB
  const HIST_KEEP = 200;         // 受け口と同じ
  const STOPPED = ['token', 'newer', 'broken', 'bad', 'size'];   // 自動では送り直さない
  // 受け口の断りの言葉 → 状態。ここに無い物（busy など）は、次のきっかけで送り直す
  const REFUSED = { token: 'token', older: 'newer', size: 'size', state: 'bad', action: 'bad', broken: 'broken' };

  function part(given, globalName, file) {
    if (given) return given;
    if (root && root[globalName]) return root[globalName];
    if (typeof require === 'function') return require(file);
    throw new Error(file + ' が読み込まれていません');
  }
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

  /* ---------- 純関数 ---------- */
  function payload(state, deps) {
    const { settings } = part(deps && deps.state, 'ADV_STATE', './adventure-state.js').newState(0, SAVE_ID, deps);
    return { ...state, saveId: SAVE_ID, name: '', settings };
  }
  const played = d => d.solved > 0 || d.plays > 0;
  const isEmpty = s => s.xp === 0 && !Object.values(s.days).some(played);

  function hash32(text, seed) {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0');
  }
  function fingerprint(state, deps) {
    const { applied, ...rest } = payload(state, deps);
    const text = JSON.stringify({ ...rest, days: Object.fromEntries(Object.entries(state.days).filter(([, d]) => played(d))) });
    return [hash32(text, 2166136261), hash32(text, 805306457), text.length].join('-');
  }

  function decide({ cloud, local, seen, dev, shape }) {
    const say = (act, kind) => ({ act, kind: kind || null });
    if (cloud.broken) return say('broken');
    if (cloud.shape > shape) return say('newer');
    if (cloud.bad) return say('bad');
    if (!cloud.state || isEmpty(cloud.state)) return say(local.empty ? 'idle' : 'push');
    if (cloud.fp === local.fp) return say('same');
    if (seen && seen.saveId !== local.saveId) return say('conflict', 'swapped');
    if (local.empty) return say('adopt');
    // 最後にそろってから、この端末は進んでいない。長く開かず、指紋がクラウドの並び（hist）から押し出された後でも、続きになる
    // クラウドの方が経験値が少ない時は、壊れた後に古い記録で作り直された物かもしれない（この端末の分が最後の1つ）。ここでは決めず、下の行に任せる
    if (seen && local.fp === seen.fp && local.xp <= cloud.state.xp) return say('adopt');
    // クラウドは、この端末が最後に見た時のまま（または、返事を受け取れなかった自分の書き込み）
    if ((seen && cloud.fp === seen.fp) || cloud.by === dev) return local.xp >= cloud.state.xp ? say('push') : say('conflict', 'lower');
    if (cloud.hist.includes(local.fp)) return say('adopt');
    return say('conflict', 'fork');
  }

  // 専用リンクの中身（base64url の JSON {u, t}）。使えなければ null
  function readLink(text) {
    const words = String(text).replace(/\s+/g, '');   // 貼り付けた時に、途中で折り返されている事がある
    const at = words.indexOf('#sync=');
    try {
      const code = decodeURIComponent(at < 0 ? words : words.slice(at + 6)).replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
      const bin = atob(code + '==='.slice((code.length + 3) % 4));
      return cleanConfig(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)))));
    } catch (e) {
      return null;   // 形の合わないリンク。呼んだ側が 'bad' を返す
    }
  }
  const cleanConfig = c => (isObj(c) && typeof c.u === 'string' && typeof c.t === 'string' && URL_OK.test(c.u) && TOKEN_OK.test(c.t) ? { u: c.u, t: c.t } : null);

  /* ---------- 1つ分 ---------- */
  function create(deps) {
    const given = deps || {};
    const storage = given.storage || null;
    const store = () => part(given.store, 'ADV_STORE', './adventure-store.js');
    const now = given.now || (() => Date.now());
    const later = given.setTimeout || ((f, ms) => setTimeout(f, ms));
    const cancel = given.clearTimeout || (id => clearTimeout(id));
    const random = given.random || Math.random;
    const quiet = given.quiet || (() => true);
    const send = given.fetch || ((url, init) => root.fetch(url, init));
    const pure = { state: given.state, core: given.core };

    let kind = 'idle';        // 通信と判定の結果。'off'・'wait' の一部は status() が今の記録から出す
    let at = null;
    let cloud = null;         // 最後に分かっているクラウドの記録
    let known = null;         // cloud を控えた時の SEEN の文字。変わっていれば、ほかの窓が先に同期している（cloud は古い）
    let place = '';           // cloud を読んだ保存先
    let conflict = null;      // {kind, rev, cloud}
    let generation = 0;       // 保存先を替える・やめるたびに増える。前の保存先への返事を捨てるため
    let booting = false;      // boot が終わるまでは画面が無いので、quiet を見ずに取り込む
    let onDecided = null;     // boot が待っている「最初の判定が済んだ」
    let devInMemory = '';
    let touchTimer = null, quietTimer = null;
    let queued = null;        // 順番を待っている自動の1回
    let tail = Promise.resolve();
    let told = '';
    let measured = { state: null, local: null };

    /* ---------- 設定と控え ---------- */
    function read(key) {
      if (!storage) return null;
      try {
        return storage.getItem(key);
      } catch (e) {
        return null;   // 読めない端末は、設定の無い端末と同じに動く
      }
    }
    function readJson(key) {
      try {
        return JSON.parse(read(key));
      } catch (e) {
        return null;   // 壊れた控えは、無いのと同じ
      }
    }
    function write(key, text) {
      try {
        storage.setItem(key, text);
        return storage.getItem(key) === text;
      } catch (e) {
        return false;
      }
    }
    function forget(key) {
      try {
        storage.removeItem(key);
        return true;
      } catch (e) {
        return false;
      }
    }
    const config = () => cleanConfig(readJson(CONFIG));
    const configured = () => config() !== null;
    function device() {
      const saved = read(DEV) || devInMemory;
      if (saved) return saved;
      devInMemory = 'd' + [0, 1].map(() => Math.floor(random() * 2 ** 32).toString(36)).join('');
      write(DEV, devInMemory);   // 書けない時は、この起動の間だけ同じ番号を使う
      return devInMemory;
    }
    function seen() {
      const s = readJson(SEEN);
      return isObj(s) && Number.isInteger(s.rev) && typeof s.fp === 'string' && typeof s.saveId === 'string' ? s : null;
    }
    // 書けない時は消す。古い控えが残ると、次に「入れかえた」と取り違える
    function remember(rev, fp, saveId) {
      if (!write(SEEN, JSON.stringify({ rev, fp, saveId }))) forget(SEEN);
      known = read(SEEN);
    }
    const upToDate = () => cloud !== null && read(SEEN) === known;
    function newPlace() {
      generation++;
      forget(SEEN);
      forget(DEV);
      devInMemory = '';
      cloud = null;
    }

    /* ---------- 端末の記録 ---------- */
    function measure(state) {
      if (measured.state !== state) measured = { state, local: { fp: fingerprint(state, pure), xp: state.xp, empty: isEmpty(state), saveId: state.saveId } };
      return measured.local;
    }
    // ほかの窓の書き込みも読み直した、今の記録。使えない時は null
    function current() {
      const st = store();
      if (!st.get()) return null;   // 記録が読めない起動。自動では何もしない
      const { problem } = st.externalChange(MAIN);
      if (problem === 'newer') {
        set('newer');
        return null;
      }
      // 画面より先に見つけた入れかえ。画面へ知らせないと、前の記録の遊びの続きが、新しい記録に入る
      if (problem === 'conflict' && given.onAdopt) given.onAdopt('tab');
      return st.get();   // 'gone'（保存だけが消えた）の時は、メモリの分が最後の正しい記録
    }
    const withLocal = (state, own) => (own ? { ...state, name: own.name, settings: own.settings } : state);

    /* ---------- 状態 ---------- */
    function status() {
      if (!configured()) return { kind: 'off', at: null, conflict: null };
      let shown = kind;
      if (kind === 'ok' || kind === 'idle') {
        const own = store().get(), last = seen();
        if (own && !measure(own).empty && !(last && last.fp === measure(own).fp)) shown = 'wait';
      }
      return { kind: shown, at, conflict: conflict ? { kind: conflict.kind, cloud: conflict.cloud } : null };
    }
    function tell() {
      const s = status();
      const text = [s.kind, s.at, s.conflict && conflict.kind + conflict.rev].join('|');
      if (text === told) return;
      told = text;
      if (given.onStatus) given.onStatus();
    }
    function set(next) {
      kind = next;
      if (next !== 'conflict' && next !== 'busy') conflict = null;
      tell();
    }
    function saved() {
      at = now();
      set('ok');
    }

    /* ---------- 通信 ---------- */
    const bodyOf = (conf, more) => JSON.stringify({ t: conf.t, ...more });
    const writeBody = (conf, state, base, more) => bodyOf(conf, { action: 'write', base, fp: measure(state).fp, by: device(), shape: SHAPE, state: payload(state, pure), ...more });
    const post = (conf, body, more) => send(conf.u, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body, redirect: 'follow', cache: 'no-store', ...more });

    // 答えの物か、{ok:false, error:'net'}。投げない（例外の文に URL が入る事があるので、中身は捨てて 'net' にまとめる）
    async function ask(conf, body) {
      let timer = null;
      const stopper = typeof AbortController === 'function' ? new AbortController() : null;
      const slow = new Promise(done => {
        timer = later(() => {
          done(null);
          if (stopper) stopper.abort();
        }, TIMEOUT_MS);
      });
      const answer = (async () => {
        try {
          return await (await post(conf, body, stopper ? { signal: stopper.signal } : {})).json();
        } catch (e) {
          return null;   // つながらない・JSON でない（GAS が HTML を返す時）。下で 'net' になる
        }
      })();
      const r = await Promise.race([answer, slow]);
      cancel(timer);
      return isObj(r) ? r : { ok: false, error: 'net' };
    }
    // 受け口の答えをクラウドの記録として控える。形が合わなければ false
    function keepCloud(r) {
      known = read(SEEN);
      if (r.error === 'broken') {
        cloud = { broken: true, rev: Number.isInteger(r.rev) ? r.rev : 0 };
        return true;
      }
      if (!Number.isInteger(r.rev) || r.rev < 0 || typeof r.fp !== 'string' || !(r.state === null || isObj(r.state))) return false;
      const check = r.state && store().importCheck(JSON.stringify(r.state));
      cloud = {
        rev: r.rev, fp: r.fp, by: String(r.by), shape: Number.isInteger(r.shape) ? r.shape : 0, hist: Array.isArray(r.hist) ? r.hist : [],
        state: check && check.ok ? check.state : null, bad: Boolean(check && !check.ok), broken: false
      };
      return true;
    }
    // 送れた時。送った時の指紋と記録の番号を控える（待つ間に進んだ・やり直した分は、次の判定で分かる）
    function delivered(sent, rev) {
      remember(rev, sent.fp, sent.saveId);
      if (!cloud || !(cloud.rev > rev)) cloud = { rev, fp: sent.fp, by: sent.by, shape: SHAPE, hist: [...((cloud && cloud.hist) || []), sent.fp].slice(-HIST_KEEP), state: sent.state, bad: false, broken: false };
    }
    // 断られた・つながらない。状態を変えて、その言葉を返す
    function failed(r) {
      const next = REFUSED[r.error] || 'err';
      set(next === 'err' && conflict ? 'conflict' : next);   // つながらないだけなら、選ぶ所を消さない
      return next;
    }
    // 返事を待つ間に、保存先が替わった・やめた（ほかの窓で替えた時も）
    function moved(born, conf) {
      const c = config();
      return born !== generation || !c || c.u !== conf.u || c.t !== conf.t;
    }

    // 今の記録を送る。答えは null（送れた）・'gone'（保存先が替わった）・'again'（stale・lower。cloud は新しくなっている）・ほかは status の kind
    async function push(conf, own, more) {
      const sent = { ...measure(own), by: device(), state: payload(own, pure) };
      const born = generation;
      set('busy');
      const r = await ask(conf, writeBody(conf, own, cloud.rev, more));
      if (moved(born, conf)) return 'gone';
      if (r.ok === true && Number.isInteger(r.rev)) {
        delivered(sent, r.rev);
        saved();
        return null;
      }
      if ((r.error === 'stale' || r.error === 'lower') && keepCloud(r)) return 'again';
      if (r.error === 'broken') keepCloud(r);
      return failed(r);
    }

    /* ---------- 判定して動く ---------- */
    function decided(adopted) {
      if (onDecided) onDecided(adopted);
      onDecided = null;
    }
    const verdict = own => decide({ cloud, local: measure(own), seen: seen(), dev: device(), shape: SHAPE });

    // 記録を入れかえる。why は store.replace と同じ
    function take(own, why, how) {
      const { rev, fp, state } = cloud;
      const r = store().replace(withLocal(state, own), now(), why);
      if (!r.ok) return r.problem;
      remember(rev, fp, r.state.saveId);
      saved();
      if (given.onAdopt) given.onAdopt(how);
      return null;
    }
    function waitForQuiet() {
      set('wait');
      if (quietTimer === null) quietTimer = later(quietYet, TOUCH_MS);
    }
    function stopWaiting() {
      if (quietTimer !== null) cancel(quietTimer);
      quietTimer = null;
    }
    // 遊んでいる間は、記録を読み直す重い判定をせず、静かになったかだけを見る
    function quietYet() {
      stopWaiting();
      if (quiet()) request('judge');
      else quietTimer = later(quietYet, TOUCH_MS);
    }

    // auto は touch() から始まった時。遊びの途中には書かない
    async function act(conf, fresh, auto) {
      for (let tries = 0; ; tries++) {
        const own = current();   // 待つ間に進んでいる事があるので、動く直前に毎回読み直す
        if (!own) return;
        stopWaiting();
        const { act: todo, kind: why } = verdict(own);
        if (todo === 'push') {
          decided(false);
          if (auto && !quiet()) return set('wait');   // 返事を待つ間に遊び始めた
          if (tries > 1) return set('err');   // 送り直しは1度だけ。続きは次のきっかけで
          if (await push(conf, own) !== 'again') return;
          fresh = true;
          continue;
        }
        if (todo === 'adopt') {
          if (!booting && !quiet()) return waitForQuiet();
          const early = booting;
          const problem = take(own, 'sync', early ? 'boot' : 'auto');
          if (problem) set(problem === 'full' || problem === 'newer' ? problem : 'bad');
          return decided(!problem);
        }
        if (todo === 'same') {
          const last = seen(), mine = measure(own);
          if (!last || last.rev !== cloud.rev || last.fp !== mine.fp || last.saveId !== mine.saveId) remember(cloud.rev, mine.fp, mine.saveId);
          return fresh ? saved() : set('ok');
        }
        if (todo === 'conflict') {
          kind = 'conflict';
          conflict = { kind: why, rev: cloud.rev, cloud: withLocal(cloud.state, own) };
          return tell();
        }
        return set(todo);   // idle・newer・bad・broken
      }
    }
    async function fetchCloud(conf) {
      const born = generation;
      set('busy');
      const r = await ask(conf, bodyOf(conf, { action: 'read' }));
      if (moved(born, conf)) return 'gone';
      if ((r.ok === true || r.error === 'broken') && keepCloud(r)) return null;
      return failed(r);
    }

    async function work(mode) {
      const conf = config();
      if (!conf || !store().get()) return;
      if (place !== conf.u) {   // 初めて・ほかの窓が保存先を替えた
        place = conf.u;
        cloud = null;
        conflict = null;
      }
      if (mode === 'judge' && STOPPED.includes(kind)) return;
      const reading = mode === 'read' || !upToDate();
      if (reading && await fetchCloud(conf) !== null) return;
      await act(conf, reading, mode === 'judge');
    }

    // 通信も入れかえも、前の1つが終わってから。job は投げてもよい（呼んだ側へ返し、列は止めない）
    function inLine(job) {
      const p = tail.then(job);
      tail = p.catch(() => null);   // 失敗は p を持つ側が受ける
      return p;
    }
    // 自動の1回を頼む。順番を待っている物があれば、それにまとめる
    function request(mode) {
      if (queued) {
        if (mode === 'read') queued.mode = 'read';
        return queued.promise;
      }
      const mine = { mode, promise: null };
      queued = mine;
      mine.promise = inLine(() => {
        queued = null;
        return work(mine.mode);
      }).catch(() => set('err')).then(() => {   // 思わぬ失敗でも、遊びと端末の保存は止めない。画面には「つながりません」と出る
        decided(false);
        return status();
      });
      return mine.promise;
    }
    function clearTouch() {
      if (touchTimer !== null) cancel(touchTimer);
      touchTimer = null;
    }

    /* ---------- 公開する口 ---------- */
    function takeLink(text) {
      const next = readLink(text);
      if (!next) return { ok: false, problem: 'bad' };
      const before = config();
      if (!storage || !write(CONFIG, JSON.stringify(next))) {
        if (before) write(CONFIG, JSON.stringify(before));
        return { ok: false, problem: 'full' };
      }
      if (!before || before.u !== next.u) newPlace();
      else if (before.t !== next.t) generation++;
      at = null;
      set('idle');
      touch();
      return { ok: true, problem: null };
    }
    function stop() {
      clearTouch();
      stopWaiting();
      if (storage) forget(CONFIG);
      newPlace();
      at = null;
      set('idle');
    }
    function boot() {
      if (!configured() || !store().get()) return Promise.resolve({ adopted: false });
      clearTouch();
      booting = true;
      return new Promise(done => {
        const finish = adopted => {
          if (!booting) return;
          booting = false;
          onDecided = null;
          cancel(timer);
          done({ adopted });
        };
        const timer = later(() => finish(false), BOOT_MS);
        onDecided = finish;
        request('read');
      });
    }
    function touch() {
      if (!configured()) return;
      tell();
      if (quietTimer !== null) {   // 取り込みを待っている。静かな画面に変わっていれば、すぐ判定からやり直す
        if (quiet()) quietYet();
        return;
      }
      if (STOPPED.includes(kind) || touchTimer !== null) return;
      touchTimer = later(() => {
        touchTimer = null;
        if (quiet()) request('judge');
      }, TOUCH_MS);
    }
    function syncNow() {
      if (!configured()) return Promise.resolve(status());
      clearTouch();
      return request('read');
    }

    function flush() {
      const conf = config();
      if (!conf || STOPPED.includes(kind)) return;
      const own = current();
      if (!own) return;
      const mine = measure(own), last = seen();
      if (mine.empty || (last && last.fp === mine.fp)) return;
      // クラウドをまだ読めていない時は、最後に見た rev を元に送る。ほかの端末が書いていれば、受け口が断る
      const sure = upToDate();
      if (sure ? verdict(own).act !== 'push' : Boolean(last && last.saveId !== mine.saveId)) return;
      const body = writeBody(conf, own, sure ? cloud.rev : last ? last.rev : 0);
      const sent = { ...mine, by: device(), state: payload(own, pure) };
      const born = generation;
      const small = new TextEncoder().encode(body).length <= KEEPALIVE_MAX;
      (async () => post(conf, body, { keepalive: small }))().then(r => r.json()).then(r => {
        if (moved(born, conf) || !isObj(r) || r.ok !== true || !Number.isInteger(r.rev)) return;
        delivered(sent, r.rev);
        if (kind === 'busy') at = now();
        else saved();
      }).catch(() => tell());   // 届いたか分からない時は「送信待ち」のまま。次の判定で送り直す
    }

    const answer = problem => ({ ok: problem === null, problem });
    // 保護者が押した1回。順番を待って行い、投げない
    const asked = job => inLine(job).catch(() => {
      set('err');
      return 'err';
    }).then(answer);
    // 送った結果を problem にする。stale・lower の時は、新しいクラウドの記録で判定し直した状態を返す
    async function pushAsked(conf, own, more) {
      const r = await push(conf, own, more);
      if (r === null) return null;
      if (r === 'gone') return 'none';
      if (r === 'again') await act(conf, true);
      else return r;
      return kind === 'ok' ? null : kind;
    }

    function choose(which) {
      const shown = conflict;
      return asked(async () => {
        const conf = config();
        if (!conf || !shown || !conflict || !['device', 'cloud'].includes(which)) return 'none';
        if (conflict.rev !== shown.rev) return 'conflict';   // 見せていた記録と違う物を、選んだ事にしない
        const own = current();
        if (!own) return 'none';
        if (which === 'cloud') return take(own, 'import', 'choose');
        const kept = store().keepCopy(withLocal(cloud.state, own), now());
        return kept.ok ? pushAsked(conf, own, { force: true }) : kept.problem;
      });
    }
    function repair() {
      return asked(async () => {
        const conf = config(), own = conf && current();
        if (!own || kind !== 'broken' || !cloud || !cloud.broken) return 'none';
        return pushAsked(conf, own, { repair: true });
      });
    }
    function restoreFromCloud() {
      return asked(async () => {
        const conf = config();
        if (!conf) return 'none';
        const problem = await fetchCloud(conf);
        if (problem !== null) return problem === 'gone' ? 'none' : problem;
        const trouble = cloud.broken ? 'broken' : cloud.shape > SHAPE ? 'newer' : cloud.bad ? 'bad' : null;
        if (trouble || !cloud.state) {
          set(trouble || 'idle');
          return trouble || 'none';
        }
        const failure = take(store().get(), 'import', 'restore');
        if (failure) set(failure === 'full' || failure === 'newer' ? failure : 'bad');
        return failure;
      });
    }

    return { configured, takeLink, stop, status, boot, touch, syncNow, flush, choose, repair, restoreFromCloud };
  }

  const api = {
    ...create(), create, decide, payload, fingerprint, isEmpty, SHAPE,
    init: deps => Object.assign(api, create(deps))
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_SYNC = api;
})(typeof window !== 'undefined' ? window : null);
