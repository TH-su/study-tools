// 冒険モードの記録を、家庭の Google スプレッドシート（受け口は gas/adventure-sync.js）にも保存する。
// 端末には必ず先に保存してある。ここは、その写しを送る・ほかの端末の続きを取り込む事だけをする。設定の無い端末では、通信も書き込みもしない。
// 名前（name）と設定（settings）は送らない。記録は丸ごとどちらかを選び、項目ごとには混ぜない。
// 触る鍵は advcfg_sync で始まる物だけ（記録そのものは ADV_STORE を通す）。合言葉と URL は、状態・返り値・エラーの文に入れない。
//
// ADV_SYNC は1つの端末の分を受け持つ物。init(deps) で始める。create(deps) で別の1つを作れる（試験で2台目の代わりにする）。
//   deps は {store, state, core, storage, fetch, now, setTimeout, clearTimeout, random, quiet, onAdopt, onStatus}
//     storage   設定と控えの置き場。無い時は、いつも未設定（'off'）として動く
//     quiet()   今、touch() から自動で書いてよいか（ホームか地図で、窓も演出も無い時に true）。省くと、いつもよい。取り込みと、ほかの口からの書き込みには効かない
//     onAdopt(kind)  端末の記録が入れかわった後に呼ぶ（図鑑の「NEW」の控え直しと、ホームへ戻す・帯を出すのは画面の仕事）。kind は
//       'boot'    boot の中で取り込んだ（画面が始まる前。boot の答えも {adopted:true}）
//       'auto'    始めた後に、ほかの端末の続きを取り込んだ。遊びの途中でも来る（待つと、その間に進んで食い違いになる）。遊びを中断してホームへ戻す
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
//   控えを消すのは、最後にそろった保存先と違う保存先になった時だけ
// stop()  設定だけを消す（端末の記録・クラウドの記録と、最後にそろった時の控えは残す。同じリンクをまた開くと続きになる）
// status() → {kind, at, conflict}
//   kind 'off' 未設定 ／ 'idle' まだ何もしていない・どちらも空 ／ 'busy' 通信中 ／ 'ok' 保存済み ／ 'wait' 送信待ち ／ 'err' つながらない（次のきっかけで送り直す）
//     ／ 'conflict' 保護者が選ぶ ／ 'token' 合言葉が違う ／ 'newer' 新しい版の記録がある ／ 'broken' 保存済みが壊れている（repair で作り直せる）
//     ／ 'bad' クラウドの記録の形が合わず、この端末で読めない（repair で作り直せる） ／ 'rejected' 受け口がこの端末の記録を断った ／ 'size' 大きすぎて送れない ／ 'full' 端末がいっぱいで取り込めない
//   at は最後に保存できた（クラウドと同じだと分かった）時刻の ms。この起動でまだ無ければ null
//   conflict は null か {kind:'fork'|'swapped'|'lower', cloud}（cloud は端末の name・settings を重ねた記録）。
//     食い違ったまま読み直している間（kind は 'busy'）も入っている。通信に失敗しても、食い違いは 'conflict' のまま残る
// localRepaired()   store.open が 'restored' か fixed ありだった時に、boot の前に呼ぶ（一度もつないでいない・記録が読めない時は何もしない）。
//   直された記録を、進んだ記録と取り違えて送らないための印を端末に残す。クラウドとそろう・取り込む・保護者が選ぶまで消えない。
//   クラウドが最後にそろった時のままで、直された後に1つも進んでいなければ、クラウドの記録を取り込み（直された版は store の prev に残る）、そうでなければ 'conflict'（swapped）
// boot() → Promise {adopted}   store.open の後、画面を始める前に1度。4秒までに必ず終わり、投げない
// touch()   画面が変わった・記録を保存した時に何度呼んでもよい。3秒まとめてから判定する。書くのは静かな時（quiet() が true）だけ
//   問題・対戦の途中は書かない（1問ごとに送らない）。静かな画面に変わった時の touch() で、まとめて送る
//   前の読み取りに失敗している時は、途中でも先に読む（古い控えで「保存済み」と見せない・ほかの端末の続きを見落とさない）。失敗が続く間は、30秒・60秒と間をあける
// syncNow() → Promise status の答え   読み直してから判定する（今すぐ保存・画面が戻った時・online）。投げない
// flush()   画面を隠す・閉じる時。送っていない進みがあれば、返事を待たずに送る
// choose('device'|'cloud') → Promise {ok, problem}   食い違いを保護者が選ぶ。選ばなかった方は store の prev に残る
//   problem は null・'none' もう食い違っていない・'conflict' その間にクラウドが変わった（新しい方を見せて選び直す）・'full' 控えを残せない／取り込めない・ほかは status の kind と同じ
// repair() → Promise {ok, problem}   'broken'・'bad' のクラウドの記録を、この端末の記録で作り直す（problem は choose と同じ。どちらでもなければ 'none'）
//   失敗しても、kind は 'broken'・'bad' のまま（何が起きたかは problem で分かる）
// restoreFromCloud() → Promise {ok, problem}   端末の記録が読めない時に、クラウドの記録から始める（'none' はクラウドも空・端末の記録が読めている。ほかは choose と同じ）
//   端末の名前と設定も読めない時は、名前は '' ・設定は始めの値になる
// 純関数
//   payload(state) → 送る形（name は ''、settings は始めの値、saveId は決まった文字）
//   fingerprint(state) → 進みの指紋の文字。名前・設定・applied・遊んでいない日は入れない
//   isEmpty(state) → 経験値が 0 で、どの日も遊んでいない
//   decide({cloud, local:{fp, xp, runs, chests, solved, asked, empty, saveId}, seen, sent, dev, shape, hold, run, runKept}) → {act, kind}
//     cloud は受け口の答え {rev, fp, by, shape, hist, state} に、broken（保存済みが壊れている）か bad（importCheck を通らない）の印を足した物
//     sent は、送ったが返事をまだ受け取っていない物 [{fp, xp, runs, chests, solved, asked, saveId}]（古い順）。クラウドの並びにあれば届いていたので、seen の saveId のほかの代わりに基準にする。seen が無い時は、「入れかえた」もこれで見分ける
//     hold は localRepaired の印を付けた時の指紋（印が無ければ null）
//     local・seen・sent の runs・chests・solved・asked は、終えた回の控え（数えた文字）・開けた宝箱の数・答えた数（段の成績の合計と、日ごとの合計）。run は1回分の問題数のいちばん多い物、runKept は段の成績に入る遊び方だけの分（裏が入らない）
//     seen は {rev, fp, saveId, xp, runs, chests, solved, asked, dest}（最後にクラウドとそろった時の物。dest は保存先の URL のハッシュ）か null
//     act は 'broken'|'newer'|'bad'|'idle'|'push'|'same'|'adopt'|'conflict'。kind は conflict の時だけ 'fork'|'swapped'|'lower'（ほかは null）
//   SHAPE   記録の形の番号。newState の項目を足す・変える時に1つ上げる。1 は tiers（ハード・鬼の記録。ある時だけの項目）を知っている版、2 は tiers.kami（神の記録。同じく、ある時だけの項目）も、3 は tiers.speedKami・speedZettai（対戦の神・絶対神の記録。同じく）も、4 は tiers.lap2（裏モードの記録。同じく）も、5 は tiers.zkami（絶対神ハードの記録。同じく）も、6 は残りの国の鬼・神（oniRest・kamiRest）と裏の4つ（lapPlain・lapOni・lapKami・lapZkami）の置き場も、7 は悪魔・宇宙・異次元（akuma・uchu・ijigen）とその裏（lapAkuma・lapUchu・lapIjigen）の置き場も知っている版
//     クラウドの番号が、項目を知った番号（state の TIER_EXTRAS の since）より小さい時に聞かずに取り込むと、その項目の無い記録が来る（やっていないのでなく、書いた版が知らない）。手元にその項目があれば、載せたまま取り込み、そのまま送る。
//     番号が足りているのに無い項目は、載せない（保護者が選んだ結果など）。保護者が選ぶ道（choose）では、どの項目も載せない
//     公開を前の版へ戻す時も、この番号は下げない（受け口が小さい番号を断り、全部の端末の同期が止まる）。戻す時の決まりの全部は、state の TIER_EXTRAS の上
(function (root) {
  'use strict';

  const SHAPE = 7;
  const CONFIG = 'advcfg_sync', DEV = 'advcfg_sync_dev', SEEN = 'advcfg_sync_seen';
  const SENT = 'advcfg_sync_sent', SENT_KEEP = 5;   // 送ったが返事をまだ受け取っていない物。隠した画面は止まり、返事を受け取れない事がある
  const HOLD = 'advcfg_sync_hold';   // 直された記録の {saveId, fp}（番号と、印を付けた時の指紋）。その後に記録を入れかえた時は、印が無いのと同じ
  const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/, TOKEN_OK = /^[A-Za-z0-9_-]{24,}$/;
  const MAIN = 'adv_state_v1';   // ほかの窓の書き込みを読み直す時に store へ渡す名前
  const SAVE_ID = 'cloud';
  const BOOT_MS = 4000, TOUCH_MS = 3000, TIMEOUT_MS = 30000;
  const KEEPALIVE_MAX = 60000;   // ブラウザの上限は約64KB
  const HIST_KEEP = 200;         // 受け口と同じ
  const STOPPED = ['token', 'newer', 'broken', 'bad', 'size', 'rejected'];   // 自動では送り直さない
  // 受け口の断りの言葉 → 状態。ここに無い物（busy など）は、次のきっかけで送り直す
  const REFUSED = { token: 'token', older: 'newer', size: 'size', state: 'rejected', action: 'rejected', broken: 'broken' };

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

  // どこまで進んだかの目じるし。1問答える（answer）以外で進むのは、回の終わり（runEnd・speedEnd。days の plays が必ず増える）と、宝箱を開けた時（chest）だけ
  function progress(state) {
    const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
    // 古い日は400日で片づくので、新しい200日だけを見る。遊び終えた日だけを並べるので、回が終わるまでは変わらない
    const days = Object.keys(state.days).filter(k => state.days[k].plays > 0).sort().slice(-200);
    return {
      xp: state.xp,
      runs: days.length ? twoHashes(days.map(k => k + ':' + state.days[k].plays).join(' ')).join('-') : '',
      chests: sum(Object.values(state.lands), l => Object.values(l.stages).filter(s => s.chest === 'done').length),
      solved: sum(Object.values(state.stats), land => sum(Object.values(land), c => c.n)),   // days と違い、片づかない
      asked: sum(Object.values(state.days), d => d.solved)   // 鬼ハードの答えは段の成績（stats）に入らないので、日ごとの数でも見る（古い日が片づくと減る）
    };
  }
  const START = { xp: 0, runs: '', chests: 0, solved: 0, asked: 0 };   // 控えの無い端末の基準

  function hash32(text, seed) {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0');
  }
  const twoHashes = text => [hash32(text, 2166136261), hash32(text, 805306457)];
  function fingerprint(state, deps) {
    const { applied, ...rest } = payload(state, deps);
    const text = JSON.stringify({ ...rest, days: Object.fromEntries(Object.entries(state.days).filter(([, d]) => played(d))) });
    return [...twoHashes(text), text.length].join('-');
  }

  function decide({ cloud, local, seen, sent, dev, shape, hold, run, runKept }) {
    const say = (act, kind) => ({ act, kind: kind || null });
    if (cloud.broken) return say('broken');
    if (cloud.shape > shape) return say('newer');
    if (cloud.bad) return say('bad');
    if (!cloud.state) return say(local.empty ? 'idle' : 'push');
    // 空の記録は、保護者が選んで入れた物（やり直しなど）。何も無いのとは分け、進んだ記録で聞かずに上書きしない
    if (local.empty && isEmpty(cloud.state)) return say('idle');
    if (cloud.fp === local.fp) return say('same');
    // 最後にそろった時の物。返事を失っていても、クラウドの並びにある物は届いている
    const arrived = (sent || []).filter(x => x.fp === cloud.fp || cloud.hist.includes(x.fp)), newest = arrived[arrived.length - 1];
    const landed = arrived.filter(x => x.saveId === local.saveId).pop();
    const base = landed || seen;
    // 直された記録。クラウドがそろった時のままで1つも進んでいない時と、クラウドの昔の版に戻っただけの時は、クラウドの続きにする
    if (hold) return (base && cloud.fp === base.fp && local.fp === hold) || cloud.hist.includes(local.fp) ? say('adopt') : say('conflict', 'swapped');
    // 入れかえた。まだ一度もそろっていない（seen が無い）時は、最後に届いた物の番号で見分ける
    const last = seen || newest;
    if (last && last.saveId !== local.saveId) return say('conflict', 'swapped');
    if (local.empty) return say('adopt');
    // 最後にそろってから、この端末は進んでいない。長く開かず、指紋がクラウドの並び（hist）から押し出された後でも、続きになる
    // クラウドの方が経験値が少ない時は、壊れた後に古い記録で作り直された物かもしれない（この端末の分が最後の1つ）。ここでは決めず、下の行に任せる
    // 下の「回の途中まで」とは別に要る: 最後に書いたのが自分で、端末の方が古い時（ほかの窓が進めたなど）に、次の行より先に効かせ、古い版で上書きしない
    if (base && local.fp === base.fp && local.xp <= cloud.state.xp) return say('adopt');
    // クラウドは、この端末が最後に見た時のまま（または、返事を受け取れなかった自分の書き込み）
    if ((base && cloud.fp === base.fp) || cloud.by === dev) return local.xp >= cloud.state.xp ? say('push') : say('conflict', 'lower');
    // 最後にそろってから、回も終えず宝箱も開けず、答えたのは1回分まで。この端末にしか無い進みは回の途中まで（取り込む時に prev へ残す）
    // クラウドの方が少ない時は、作り直された物かもしれないので、ここでは決めない
    // asked の無い控えでは、solved だけで見る
    // 記録には、答えた遊び方が残らない。段の成績（solved）が増えていれば裏だけではないので、短い方の線で見る（取り込むと、図鑑とリベンジの分も外れるため）
    const { xp, runs, chests, solved, asked } = base || START;
    const most = local.solved === solved ? run : runKept;
    const midRun = local.xp === xp && local.runs === runs && local.chests === chests && local.solved - solved <= most && !(local.asked - asked > most);
    if (midRun && cloud.state.xp >= local.xp) return say('adopt');
    if (cloud.hist.includes(local.fp)) return say('adopt');
    return say('conflict', 'fork');
  }

  // 保存先が同じかを見分ける文字。URL そのものは控えに残さない
  const placeMark = url => twoHashes(url).join('-');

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
    let mustRead = false;     // 最後の読み取りに失敗した。cloud は古いかもしれないので、次のきっかけで先に読む
    let misses = 0, readAfter = 0;   // 続けて読めなかった回数と、touch から次に読んでよい時刻
    let known = null;         // cloud を控えた時の SEEN の文字。変わっていれば、ほかの窓が先に同期している（cloud は古い）
    let place = '';           // cloud を読んだ保存先
    let conflict = null;      // {kind, rev, cloud}
    let generation = 0;       // 保存先を替える・やめるたびに増える。前の保存先への返事を捨てるため
    let booting = false;      // boot の間か（取り込んだ事を 'boot' と 'auto' のどちらで知らせるか）
    let onDecided = null;     // boot が待っている「最初の判定が済んだ」
    let devInMemory = '', heldInMemory = null, sentInMemory = null;
    let flushed = null;       // 閉じる時に送った物 {fp, saveId, at}。hidden と pagehide の両方から呼ばれても1度だけ送る
    let touchTimer = null;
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
      return isObj(s) && Number.isInteger(s.rev) && typeof s.fp === 'string' && typeof s.saveId === 'string' ? { ...s, xp: Number.isFinite(s.xp) ? s.xp : null } : null;
    }
    // 書けない時は消す。古い控えが残ると、次に「入れかえた」と取り違える
    function remember({ rev, fp, saveId, xp, runs, chests, solved, asked }) {
      const conf = config();
      const text = JSON.stringify({ rev, fp, saveId, xp, runs, chests, solved, asked, dest: conf ? placeMark(conf.u) : '' });
      if (read(SEEN) !== text && !write(SEEN, text)) forget(SEEN);
      known = read(SEEN);
      // これより前に送った物は、もう基準にならない（後に送って返事を待っている物は残す）
      const waiting = sentList();
      writeSent(waiting.slice(waiting.findIndex(x => x.fp === fp && x.saveId === saveId) + 1 || waiting.length));
      release();   // そろった・取り込んだ・選んだ
    }
    function sentList() {
      const list = sentInMemory || readJson(SENT);
      return Array.isArray(list) ? list.filter(x => isObj(x) && typeof x.fp === 'string' && Number.isFinite(x.xp) && typeof x.saveId === 'string') : [];
    }
    // 書けない端末では、この起動の間だけ覚えておく
    function writeSent(list) {
      const kept = list.slice(-SENT_KEEP);
      sentInMemory = null;
      if (kept.length) sentInMemory = write(SENT, JSON.stringify(kept)) ? null : kept;
      else if (read(SENT) !== null) forget(SENT);
    }
    const sending = ({ fp, saveId, xp, runs, chests, solved, asked }) => writeSent([...sentList().filter(x => x.fp !== fp || x.saveId !== saveId), { fp, saveId, xp, runs, chests, solved, asked }]);
    function release() {
      heldInMemory = null;
      if (read(HOLD) !== null) forget(HOLD);
    }
    const fresh = () => upToDate() && !mustRead;
    const upToDate = () => cloud !== null && read(SEEN) === known;
    function newPlace() {
      generation++;
      forget(SEEN);
      forget(DEV);
      forget(SENT);
      sentInMemory = null;
      release();
      devInMemory = '';
      cloud = null;
    }

    /* ---------- 端末の記録 ---------- */
    function measure(state) {
      if (measured.state !== state) measured = { state, local: { fp: fingerprint(state, pure), ...progress(state), empty: isEmpty(state), saveId: state.saveId } };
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
    // 送る物。sent は、届いた時に控える分
    function letter(conf, own, base, more) {
      const mine = measure(own), { fp } = mine, by = device(), state = payload(own, pure);
      return { sent: { ...mine, by, state }, body: bodyOf(conf, { action: 'write', base, fp, by, shape: SHAPE, state, ...more }) };
    }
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
    // 受け口の答えをクラウドの記録として控える。before は送る前の SEEN の文字。形が合わなければ false
    function keepCloud(r, before) {
      known = before;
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
    // 送った控えにもう無い物（その後に取り込んだ・続きを書いた）と、最後にそろった時より古い返事は捨てて false。控えを昔へ戻さない
    function delivered(sent, rev) {
      const same = x => x.fp === sent.fp && x.saveId === sent.saveId, last = seen();
      if ((last && rev < last.rev) || !(sentList().some(same) || (last && same(last)))) return false;
      remember({ ...sent, rev });
      if (!cloud || !(cloud.rev > rev)) cloud = { rev, fp: sent.fp, by: sent.by, shape: SHAPE, hist: [...((cloud && cloud.hist) || []), sent.fp].slice(-HIST_KEEP), state: sent.state, bad: false, broken: false };
      return true;
    }
    // 断られた・つながらない。状態を変えて、その言葉を返す
    // つながらないだけなら、保護者が押す所（選ぶ・作り直す）を消さない。作り直しは、どの理由で失敗しても消さない
    function failed(r, repairing) {
      const next = REFUSED[r.error] || 'err';
      set((next === 'err' || repairing) && unreadable() || (next === 'err' && conflict ? 'conflict' : next));
      return next;
    }
    // 最後に分かっているクラウドの記録を使えない理由。使える時・まだ読んでいない時は null
    const trouble = () => (!cloud ? null : cloud.broken ? 'broken' : cloud.shape > SHAPE ? 'newer' : cloud.bad ? 'bad' : null);
    // そのうち、この端末の記録で作り直せる物
    const unreadable = () => (trouble() === 'newer' ? null : trouble());
    // 返事を待つ間に、保存先が替わった・やめた（ほかの窓で替えた時も）
    function moved(born, conf) {
      const c = config();
      return born !== generation || !c || c.u !== conf.u || c.t !== conf.t;
    }

    // 今の記録を送る。答えは null（送れた）・'gone'（保存先が替わった）・'again'（stale・lower・返事が追いこされていた。判定からやり直す）・ほかは status の kind
    async function push(conf, own, more) {
      const { sent, body } = letter(conf, own, cloud.rev, more);
      const born = generation, before = read(SEEN), repairing = unreadable() !== null;
      set('busy');
      sending(sent);
      const r = await ask(conf, body);
      if (moved(born, conf)) return 'gone';
      if (r.ok === true && Number.isInteger(r.rev)) {
        if (delivered(sent, r.rev)) {
          saved();
          return null;
        }
        mustRead = true;   // 待つ間に別の書き込みや取り込みが先に済んでいた。今のクラウドを読んでから決める
        return 'again';
      }
      if ((r.error === 'stale' || r.error === 'lower') && keepCloud(r, before)) return 'again';
      if (r.error === 'broken') keepCloud(r, before);
      return failed(r, repairing);
    }

    /* ---------- 判定して動く ---------- */
    function decided(adopted) {
      if (onDecided) onDecided(adopted);
      onDecided = null;
    }
    const longest = only => part(given.core, 'ADV_CORE', './adventure-core.js').longestRun(only), kept = mode => part(given.state, 'ADV_STATE', './adventure-state.js').keeps(mode, 'record');
    const verdict = own => decide({ cloud, local: measure(own), seen: seen(), sent: sentList(), dev: device(), shape: SHAPE, hold: held(own), run: longest(), runKept: longest(kept) });
    // 今の記録に付いた印の指紋。無ければ null
    function held(own) {
      const mark = heldInMemory || readJson(HOLD);
      return isObj(mark) && mark.saveId === own.saveId && typeof mark.fp === 'string' ? mark.fp : null;
    }

    // 記録を入れかえる。why は store.replace と同じ
    function take(own, why, how, state = cloud.state) {
      const { rev, fp } = cloud;
      const r = store().replace(withLocal(state, own), now(), why);
      if (!r.ok) return r.problem;
      remember({ ...measure(r.state), rev, fp });
      saved();
      if (given.onAdopt) given.onAdopt(how);
      return null;
    }
    // auto は touch() から始まった時。遊びの途中には書かない
    async function act(conf, justRead, auto) {
      for (let tries = 0; ; tries++) {
        // 返事を待つ間に、閉じる時の送信やほかの窓が先に済んでいた。付いてきた記録は古いかもしれない
        if (!fresh() && await fetchCloud(conf) !== null) return;
        const own = current();   // 待つ間に進んでいる事があるので、動く直前に毎回読み直す
        if (!own) return;
        const { act: todo, kind: why } = verdict(own);
        if (todo === 'push') {
          decided(false);
          if (auto && !quiet()) return set('wait');   // 返事を待つ間に遊び始めた
          if (tries > 1) return set('err');   // 送り直しは1度だけ。続きは次のきっかけで
          if (await push(conf, own) !== 'again') return;
          justRead = true;
          continue;
        }
        if (todo === 'adopt') {
          const early = booting;
          // この端末にしか無い進みがある時・経験値が下がる時・直された記録の時は、端末の版を prev に残す
          const mine = measure(own), last = seen();
          const alone = !mine.empty && !(last && last.fp === mine.fp) && !cloud.hist.includes(mine.fp);
          // 途中までの進みだけなら、自動の控えに1つだけ残す（毎日の取り込みで、保護者の控えを押し出さない）
          const keep = held(own) || cloud.state.xp < mine.xp;
          const kept = alone && !keep ? store().keepCopy(own, now(), true) : { ok: true };
          const state = part(given.state, 'ADV_STATE', './adventure-state.js').carryTiers(cloud.state, own, cloud.shape, pure);
          const carried = state !== cloud.state;
          const problem = kept.ok ? take(own, keep ? 'import' : 'sync', early ? 'boot' : 'auto', state) : kept.problem;
          if (problem) set(problem === 'full' || problem === 'newer' ? problem : 'bad');
          else if (carried) touch();   // 載せた分は、まだクラウドに無い
          return decided(!problem);
        }
        if (todo === 'same') {
          remember({ ...measure(own), rev: cloud.rev });
          return justRead ? saved() : set('ok');
        }
        if (todo === 'conflict') {
          kind = 'conflict';
          conflict = { kind: why, rev: cloud.rev, cloud: withLocal(cloud.state, own) };
          return tell();
        }
        // どちらも空。クラウドに空の記録がある時は、そこから始めたと控える（この後に進んだ分を、食い違いにしない）
        if (todo === 'idle' && cloud.state) remember({ ...measure(own), rev: cloud.rev, fp: cloud.fp });
        return set(todo);   // idle・newer・bad・broken
      }
    }
    // クラウドを読む。待つ間に別の書き込みが済んでいたら、その返事は古いかもしれないので捨てて、1度だけ読み直す
    async function fetchCloud(conf) {
      const born = generation;
      mustRead = true;
      for (let tries = 0; tries < 2; tries++) {
        const before = read(SEEN);
        set('busy');
        const r = await ask(conf, bodyOf(conf, { action: 'read' }));
        if (moved(born, conf)) return 'gone';
        if (read(SEEN) !== before) continue;
        if ((r.ok === true || r.error === 'broken') && keepCloud(r, before)) {
          mustRead = false;
          misses = 0;
          return null;
        }
        return missed(r);
      }
      return missed({ error: 'busy' });   // 2度とも重なった。次のきっかけで読む
    }

    // 読めなかった。続けて失敗したら、touch から次に読むまでの間をあける
    function missed(r) {
      misses++;
      readAfter = now() + (misses < 2 ? 0 : misses === 2 ? 30000 : 60000);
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
      if (mode === 'judge' && !fresh() && now() < readAfter) return;
      const reading = mode === 'read' || !fresh();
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
      }).catch(() => set(unreadable() || 'err')).then(() => {   // 思わぬ失敗でも、遊びと端末の保存は止めない。画面には「つながりません」と出る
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
      const last = seen();
      if (last && last.dest ? last.dest !== placeMark(next.u) : before && before.u !== next.u) newPlace();
      else if (!before || before.t !== next.t) generation++;
      at = null;
      set('idle');
      touch();
      return { ok: true, problem: null };
    }
    function stop() {
      clearTouch();
      if (storage) forget(CONFIG);
      generation++;
      cloud = null;
      at = null;
      set('idle');
    }
    function localRepaired() {
      const own = (configured() || seen()) && store().get();   // やめている間に直された物も、またつないだ時に黙って送らない
      if (!own || held(own)) return;   // 前の印が残っていれば、そのまま（付け直すと、印の後に進んだ分が分からなくなる）
      const mark = { saveId: own.saveId, fp: measure(own).fp };
      heldInMemory = write(HOLD, JSON.stringify(mark)) ? null : mark;   // 書けない端末でも、この起動の間は効く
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
      if (STOPPED.includes(kind) || touchTimer !== null) return;
      touchTimer = later(() => {
        touchTimer = null;
        if (quiet() || !fresh()) request('judge');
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
      const sure = fresh();
      if (sure ? verdict(own).act !== 'push' : held(own) || Boolean(last && last.saveId !== mine.saveId)) return;
      if (flushed && flushed.fp === mine.fp && flushed.saveId === mine.saveId && now() - flushed.at < TIMEOUT_MS) return;
      const mark = flushed = { fp: mine.fp, saveId: mine.saveId, at: now() };
      const unmark = () => { if (flushed === mark) flushed = null; };   // 届かなかった物は、次に閉じる時にまた送る
      const { sent, body } = letter(conf, own, sure ? cloud.rev : last ? last.rev : 0);
      sending(sent);
      const born = generation;
      const small = new TextEncoder().encode(body).length <= KEEPALIVE_MAX;
      (async () => post(conf, body, { keepalive: small }))().then(r => r.json()).then(r => {
        unmark();
        if (moved(born, conf) || !isObj(r) || r.ok !== true || !Number.isInteger(r.rev)) return;
        if (!delivered(sent, r.rev)) return;
        if (kind === 'busy') at = now();
        else saved();
      }).catch(() => {
        unmark();
        tell();
      });   // 届いたか分からない時は「送信待ち」のまま。次の判定で送り直す
    }

    const answer = problem => ({ ok: problem === null, problem });
    // 保護者が押した1回。順番を待って行い、投げない
    const asked = job => inLine(job).catch(() => {
      set(unreadable() || 'err');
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
        if (!own || !unreadable()) return 'none';
        return pushAsked(conf, own, cloud.broken ? { repair: true } : { force: true });
      });
    }
    function restoreFromCloud() {
      const unread = !store().get();
      return asked(async () => {
        const conf = config();
        if (!conf || !unread || store().get()) return 'none';
        const problem = await fetchCloud(conf);
        if (problem !== null) return problem === 'gone' ? 'none' : problem;
        if (store().get()) {   // 待つ間に、画面で新しく始めた・控えから戻した。その記録を入れかえない
          set('idle');
          return 'none';
        }
        if (trouble() || !cloud.state) {
          set(trouble() || 'idle');
          return trouble() || 'none';
        }
        const failure = take(null, 'import', 'restore');
        if (failure) set(failure === 'full' || failure === 'newer' ? failure : 'bad');
        return failure;
      });
    }

    return { configured, takeLink, stop, status, localRepaired, boot, touch, syncNow, flush, choose, repair, restoreFromCloud };
  }

  const api = {
    ...create(), create, decide, payload, fingerprint, isEmpty, SHAPE,
    init: deps => Object.assign(api, create(deps))
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_SYNC = api;
})(typeof window !== 'undefined' ? window : null);
