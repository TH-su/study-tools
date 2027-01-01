// ハード・鬼ハード・裏モードと、素数スピードの「鬼」が、どのくらい難しいかの表を出す道具（試験ではない）。
//   node tests/hard-rates.mjs            全部
//   node tests/hard-rates.mjs forest     森だけ（ほかに lands 峠・分配・里 ／ plain 裏（ふつう）の4つの国 ／ lapOni 裏（鬼ハード） ／ oniLands 峠・分配の鬼ハードと その裏 ／ speed 素数スピード ／ kj ことわざの里の鬼と裏（鬼ハード））
// 模擬の遊び手に、core・speed の本物の口で遊ばせて数える。種を決めてあるので、何度回しても同じ表になる。
// 遊び手の率は仮置き（材料は公開の素数当てゲームの実測で、大人も含む）。実機の手ざわりは、この表では分からない。
// 満たす線を1つでも外れたら、その行を ✖ で出して終了コード 1。hard.test.js も、ここの数え方を借りる
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const KOTOWAZA = require('../kotowaza-data.js');

const STAGES = Array.from({ length: CORE.RULES.STAGES }, (_, i) => i + 1);
const RUNS = 2000, DUELS = 1000;
const pct = v => `${(v * 100).toFixed(1)}%`;
const pickOne = (list, rng) => list[Math.floor(rng() * list.length)];

/* ---------- 森 ---------- */
// slip キーの押しまちがい（1手ごと）
// lure 残りが合成数の時に「素数だ！」と言ってしまう率。three 3×（13以上の素数）、ほかは いちばん小さい割れる素数ごと
// doubt 残りが 47 より大きい素数の時に、キーを押してしまう率
export const PLAYERS = {
  完ぺき: { slip: 0, lure: { three: 0, 7: 0, 11: 0, 17: 0 }, doubt: 0 },
  じょうず: { slip: 0.03, lure: { three: 0.08, 7: 0.10, 11: 0.20, 17: 0.30 }, doubt: 0.10 },
  ふつう: { slip: 0.08, lure: { three: 0.25, 7: 0.20, 11: 0.35, 17: 0.50 }, doubt: 0.25 }
};
function lureOf(rem, p, lure) {
  if (p === 3) return rem / 3 >= 13 && CORE.isPrime(rem / 3) ? lure.three : 0;
  if (p < 7) return 0;
  return p === 7 ? lure[7] : p < 17 ? lure[11] : lure[17];
}
// 次の1手。「素数だ！」が違った後は、合成数だと分かっているので、同じ残りには もう言わない
function nextMove(q, st, who, told, rng) {
  const p = CORE.smallestFactor(st.rem), prime = p === st.rem, wrong = q.keys.filter(k => st.rem % k !== 0);
  if (prime && !q.keys.includes(p)) return rng() < who.doubt ? { type: 'tap', p: pickOne(q.keys, rng) } : { type: 'declare' };
  if (!prime && !told && rng() < lureOf(st.rem, p, who.lure)) return { type: 'declare' };
  if (wrong.length && rng() < who.slip) return { type: 'tap', p: pickOne(wrong, rng) };
  return prime ? { type: 'declare' } : { type: 'tap', p };
}
// 裏モード（q.blind）で、割った後の残りを覚えまちがえる率（1度でも割った後の、1手ごと）。覚えまちがえた手は、割れないキーを押す。完ぺきの遊び手は覚えまちがえない。値は仮置き
export const FORGET = 0.05;
function solveForest(run, who, rng, memory) {
  let toldAt = 0;
  while (CORE.missesLeft(run) > 0) {
    const { q, play } = run, wrong = q.keys.filter(k => play.rem % k !== 0);
    const lost = q.blind && who !== PLAYERS.完ぺき && play.taken.length > 0 && memory() < FORGET && wrong.length > 0;
    const r = CORE.pfAct(q, play, lost ? { type: 'tap', p: pickOne(wrong, memory) } : nextMove(q, play, who, toldAt === play.rem, rng));
    if (r.result === 'miss' && r.hint.startsWith('まだ われるよ')) toldAt = play.rem;
    run = { ...run, play: r.st };
    if (r.result === 'finished') break;
  }
  return CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
}
// seedAs は、種を借りる遊び方。裏は、ハードと同じ問題で比べる（覚えまちがいの乱数は、問題の列を変えないように別に持つ）
// only は、出す問題をしぼる口（合わない問題は引き直す）
export function forestRate(mode, stage, name, runs = RUNS, seedAs = mode, only = null) {
  const rng = CORE.makeRng(stage * 1000 + seedAs.length * 17 + name.length), memory = CORE.makeRng(stage * 1000 + name.length + 500000);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode, land: 'pf', stage });
    while (!CORE.runSummary(run).done) {
      let next = CORE.runNextQuestion(run, rng, {});
      while (only && !only(next.q)) next = CORE.runNextQuestion(run, rng, {});
      run = solveForest(next, PLAYERS[name], rng, memory);
    }
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
const HANDS_MAX = 200;   // 1問の手数の上限。こえたら例外（決まりをこわした時に、終わらなくならないように）
// 残りを覚えない解き手（裏の森）を遊ばせる。mode は どの裏か（下の解き手も同じ。省くと裏（ハード））。hand(q, press, run) は1問の解き方。press(手, あける時間ms) は結果を返し、もう答えられない時は null。press.hint は、その時の吹き出し
function blindRate(mode, stage, runs, hand) {
  const rng = CORE.makeRng(stage * 1000 + 77);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode, land: 'pf', stage });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, {});
      const { q } = run;
      let t = 0, done = false, hands = 0;
      const press = (action, gap = 1000) => {
        if (done || CORE.missesLeft(run) === 0) return null;
        if (++hands > HANDS_MAX) throw new Error(`1問で ${HANDS_MAX} 手をこえた: ${stage}面 ${q.n}`);
        t += gap;
        const r = CORE.pfAct(q, run.play, { ...action, t });
        run = { ...run, play: r.st };
        done = r.result === 'finished';
        press.hint = r.hint;
        return r.result;
      };
      hand(q, press, run);
      run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
    }
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
const DECLARE = { type: 'declare' }, tapOf = p => ({ type: 'tap', p }), dividing = q => q.keys.filter(p => q.n % p === 0);
// はじめの数を割る素数だけは分かり、小さい順に gap ミリ秒おきに押して、最後に「素数だ！」と言う。way は、次の素数へ移る時:
//   'miss' はずれと言われるまで同じキーを押し続ける（残りが見える遊び方では、反応が無くなったら移る。割れない数の連打は、いつまでも はずれと言われない） ／ 'silent' 反応が無くなったら移る（連打の返事を手がかりにする） ／ 'once' どの素数も1回だけ
export function mashRate(stage, way, gap, runs = RUNS, mode = 'lap2') {
  return blindRate(mode, stage, runs, (q, press) => {
    for (const p of dividing(q)) for (let more = true; more;) {
      const got = press(tapOf(p), gap);
      more = got !== null && got !== 'finished' && (way === 'miss' ? got !== 'miss' && (q.blind || got !== 'ignored') : way === 'silent' && got === 'divided');
    }
    while (press(DECLARE) === 'miss');
  });
}
// 数の形: 小さい順の素数ごとの、使う回数（2×2×3×7 → '211'）
export const shapeOf = q => dividing(q).map(p => q.factors.filter(f => f === p).length).join('');
// その面で出る形の割合 [[形, 割合], …]（多い順）
export function shapeShares(stage, count = 40000, mode = 'lap2') {
  const rng = CORE.makeRng(stage * 7919), seen = new Map();
  for (let i = 0; i < count; i++) {
    const shape = shapeOf(CORE.runNextQuestion(CORE.startRun({ mode, land: 'pf', stage }), rng, {}).q);
    seen.set(shape, (seen.get(shape) || 0) + 1);
  }
  return [...seen].map(([shape, n]) => [shape, n / count]).sort((a, b) => b[1] - a[1]);
}
const usesOf = q => dividing(q).map(p => q.factors.filter(f => f === p).length), sumOf = list => list.reduce((a, b) => a + b, 0);
// 残りを計算しない解き手が、はじめの数から見分けられる事（押せるキーの並びも見える）。どの手も、どのキーで割れるかは分かる
const squareMarks = q => [4, 9, 25].filter(k => q.n % k === 0).join();
const SEES = {
  count: q => dividing(q).length,                                                                             // 割れる素数の個数だけ
  set: q => dividing(q).join(),                                                                               // 割れる素数の顔ぶれ
  marks: q => [dividing(q).length, [2, 3, 5].filter(p => q.n % p === 0).join(), squareMarks(q)].join('/'),   // 個数と、2・3・5 と 4・9・25 で割れるか
  digits: q => [dividing(q).join(), squareMarks(q), String(q.n).length].join('/')                             // 顔ぶれと、4・9・25 で割れるか・けた数
};
// 見分けた事ごとの、ありうる使い方（素数ごとの回数）と、その割合
function usesBySight(mode, stage, see, count) {
  const rng = CORE.makeRng(stage * 6151), sights = new Map();
  for (let i = 0; i < count; i++) {
    const { q } = CORE.runNextQuestion(CORE.startRun({ mode, land: 'pf', stage }), rng, {}), sight = see(q), uses = usesOf(q).join();
    if (!sights.has(sight)) sights.set(sight, new Map());
    sights.get(sight).set(uses, (sights.get(sight).get(uses) || 0) + 1 / count);
  }
  return new Map([...sights].map(([sight, uses]) => [sight, [...uses].map(([text, v]) => ({ uses: text.split(',').map(Number), v }))]));
}
// 1問の いちばん得な手。worth は [いっぱつ, まちがえた後の正解, 答えられずに終わる] の値打ち、chances はまちがえてよい数。
// next(まだありうる使い方の番号, もう割った回数, まちがえた数) → [値打ちの合計, 押す素数の番号（「素数だ！」は -1）]
function bestPlan(list, chances, worth) {
  const kept = new Map(), all = ids => ids.reduce((sum, i) => sum + list[i].v, 0);
  const next = (ids, took, missed) => {
    const key = `${ids}|${took}|${missed}`;
    if (kept.has(key)) return kept.get(key);
    const { ones, more } = splitLeft(list, ids, took), solved = worth[missed ? 1 : 0];
    // まちがえた後に残る物。まちがえてよい数を使い切ったら、そこで終わり
    const after = (rest, known) => (!rest.length ? 0 : missed + 1 >= chances ? all(rest) * worth[2] : known ? all(rest) * worth[1] : next(rest, took, missed + 1)[0]);
    let out = [all(ones) * solved + after(more, false), -1];
    if (!ones.length) out = [-1, -1];   // 当たらない「素数だ！」は言わない
    took.forEach((n, at) => {
      const hit = more.filter(i => list[i].uses[at] > n);
      if (!hit.length) return;
      // 残りが素数1つの時に その素数をたたくと、割れずに、そうと教わる
      const told = ones.filter(i => list[i].uses[at] > n), lost = ids.filter(i => list[i].uses[at] <= n);
      const v = next(hit, took.map((m, k) => m + (k === at ? 1 : 0)), missed)[0] + after(told, true) + after(lost, false);
      if (v > out[0]) out = [v, at];
    });
    kept.set(key, out);
    return out;
  };
  return next;
}
function splitLeft(list, ids, took) {
  const done = sumOf(took), isOne = i => sumOf(list[i].uses) - done === 1;
  return { ones: ids.filter(isOne), more: ids.filter(i => !isOne(i)) };
}
// 見分けた事（SEES の名前）だけで、いちばん得な手を選び続ける解き手。残りの問題数と、まだ要る いっぱつの数も見て、手を変える
export function sightRate(stage, name, runs = RUNS, count = 100000, mode = 'lap2') {
  const see = q => `${q.keys.length}:${SEES[name](q)}`, sights = usesBySight(mode, stage, see, count), { total, needFirst, binds } = CORE.stageRule({ mode, land: 'pf', stage });
  const chances = CORE.missLimit(CORE.runNextQuestion(CORE.startRun({ mode, land: 'pf', stage }), CORE.makeRng(1), {})), values = new Map();
  // あと left 問で いっぱつが need 要る時の、クリアできる割合と、見分けた事ごとの手
  const at = (left, need) => {
    if (need > left) return { value: 0 };
    if (left === 0) return { value: 1 };
    const key = `${left}/${need}`;
    if (values.has(key)) return values.get(key);
    const won = at(left - 1, Math.max(0, need - 1)).value, kept = at(left - 1, need).value, plans = new Map();
    let value = 0;
    for (const [sight, list] of sights) {
      const plan = bestPlan(list, chances, [won, kept, binds.once ? kept : 0]);
      plans.set(sight, plan);
      value += plan(list.map((_, i) => i), list[0].uses.map(() => 0), 0)[0];
    }
    values.set(key, { value, plans });
    return values.get(key);
  };
  return blindRate(mode, stage, runs, (q, press, run) => {
    const { plans } = at(total - run.results.length, Math.max(0, needFirst - run.results.filter(r => r.solvedBy === 'first').length)), sight = see(q);
    if (!plans || !plans.has(sight)) { while (!['finished', null].includes(press(DECLARE))); return; }   // もうクリアできない・見た事の無い問題
    const list = sights.get(sight), primes = dividing(q);
    let ids = list.map((_, i) => i), took = primes.map(() => 0), missed = 0;
    for (;;) {
      const i = ids.length ? plans.get(sight)(ids, took, missed)[1] : -1, got = press(i < 0 ? DECLARE : tapOf(primes[i]));
      if (got === null || got === 'finished') return;
      const { ones, more } = splitLeft(list, ids, took);
      if (got === 'divided') { ids = more.filter(k => list[k].uses[i] > took[i]); took = took.map((m, k) => m + (k === i ? 1 : 0)); continue; }
      missed += 1;
      ids = i < 0 ? more : press.hint === CORE.LAST_PRIME_HINT ? ones.filter(k => list[k].uses[i] > took[i]) : ids.filter(k => list[k].uses[i] <= took[i]);
    }
  });
}
// 決まった押し方をする解き手。残りは計算しない。way は:
//   'best' 割れる素数の個数だけを見て、いちばん得な手を選び続ける ／ 'set' 割れる素数の顔ぶれだけを見て、同じに（どちらも sightRate）
//   'hold' ほかの素数を先に押し（4・9・25で割れる素数は2回・ほかは1回）、4・9・25で割れる素数の1つを最後に、はずれるまで押し続ける。はずれたら「素数だ！」へ替える
//   'square' 4・9・25で割れる素数は2回・ほかは1回と決めつけ、最後の1個は押さずに「素数だ！」と言う
//   'most' いちばん多い形を そのまま押す（割れる素数の数が同じ物の中で）。はずれたら、2番目・3番目に多い形の残りを押す
//   'two' いちばん小さい素数を2回・ほかを1回ずつ ／ 'twoRetry' それで はずれた後だけ、小さい順に1つずつ押し足す
export function guessRate(stage, way, runs = RUNS, mode = 'lap2') {
  if (way === 'best') return sightRate(stage, 'count', runs, undefined, mode);
  if (way === 'set') return sightRate(stage, 'set', runs, undefined, mode);
  const shares = way === 'most' ? shapeShares(stage, undefined, mode).map(([shape, v]) => [[...shape].map(Number), v]) : null;
  return blindRate(mode, stage, runs, (q, press) => {
    const primes = dividing(q);
    if (way === 'hold' || way === 'square') {
      const twice = p => p <= 5 && q.n % (p * p) === 0, guess = list => list.flatMap(p => (twice(p) ? [p, p] : [p])), end = got => got === null || got === 'finished';
      const held = primes.find(twice) || primes.find(p => p > 5) || primes[0], tried = way === 'square' ? guess(primes).slice(0, -1) : guess(primes.filter(p => p !== held).reverse());
      for (const p of tried) if (end(press(tapOf(p)))) return;
      if (way === 'hold') for (let got = 'divided'; got === 'divided';) { got = press(tapOf(held)); if (end(got)) return; }
      for (let i = 0; !end(press(DECLARE)); i++) if (end(press(tapOf(primes[i % primes.length])))) return;
      return;
    }
    if (way === 'most') {
      const took = primes.map(() => 0);
      for (const [shape] of shares.filter(([s]) => s.length === primes.length && s.reduce((a, b) => a + b, 0) > 1)) {
        if (shape.some((n, i) => n < took[i])) continue;   // もう多く割ったので、この形ではない
        const taps = shape.flatMap((n, i) => Array(n - took[i]).fill(i));
        let got = taps.length ? 'divided' : null;
        while (got === 'divided') {
          const at = taps.shift();
          got = press(taps.length ? tapOf(primes[at]) : DECLARE);
          if (got === 'divided') took[at]++;
          if (got === null || got === 'finished') return;
        }
      }
      while (!['finished', null].includes(press(DECLARE)));
      return;
    }
    let plan = [primes[0], ...primes].map(tapOf).concat(DECLARE), next = 0;
    for (;;) {
      const action = plan.shift() || DECLARE, got = press(action);
      if (got === null || got === 'finished') return;
      if (way === 'twoRetry' && action === DECLARE) plan = [tapOf(primes[next++ % primes.length]), DECLARE];
    }
  });
}
export const MASH_HANDS = [['miss', 200, 'はずれるまで連打 200ms'], ['miss', 900, '同 900ms'], ['silent', 200, '反応が無ければ次へ 200ms'], ['once', 900, '1回ずつ 900ms']];
export const GUESS_HANDS = [['most', 'いちばん多い形を そのまま'], ['best', 'いちばん得な決まった手'], ['set', '素数の顔ぶれだけで いちばん得な手'], ['hold', '最後の素数を押し続ける'], ['square', '4・9・25だけ2回と決めつける'], ['two', '小さい素数だけ2回'], ['twoRetry', '同・はずれた後だけ押し足す']];
export const mashLine = stage => (stage >= 7 ? 0.02 : 0.05);   // どの解き手も、クリア率はこれ未満
// 鬼の線 [下, 上]（じょうずの遊び手）
export const ONI_LINES = stage => (stage <= 3 ? [0.30, 0.60] : stage <= 6 ? [0.10, 0.30] : stage === 7 ? [0, 0.15] : [0, 0.05]);

/* ---------- 出し方 ---------- */
const misses = [];
const say = text => process.stdout.write(text + '\n');
const check = (ok, what) => { if (!ok) misses.push(what); return ok ? '' : ' ✖'; };
function table(title, heads, rows) {
  say(`\n### ${title}\n\n| ${heads.join(' | ')} |\n|${heads.map(() => '---').join('|')}|`);
  for (const row of rows) say(`| ${row.join(' | ')} |`);
}
const baseOf = mode => CORE.MODE_TABLE[mode].base;   // 裏の、元の遊び方（裏でなければ null）
const stageName = stage => (stage === CORE.RULES.BOSS_STAGE ? 'ボス' : String(stage));

// 裏は、元の遊び方よりクリア率が低い。両方とも 0% か 100% に張り付いた所だけは、同じを許して並べる
const stuck = [];
function harder(lap, base, where) {
  if (lap === base && (lap === 0 || lap === 1)) { stuck.push(where); return true; }
  return lap < base;
}

// 裏の線: じょうずの遊び手で、鬼のクリア率の何倍より低いか
export const oniShare = stage => (stage < 7 ? 1 : 0.8);
function forest() {
  const names = Object.keys(PLAYERS), modes = [['stage', 'ふつう'], ['ura', 'ハード'], ['oni', '鬼'], ['lap2', '裏']];
  const rows = STAGES.map(stage => {
    const rate = Object.fromEntries(modes.map(([mode]) => [mode, Object.fromEntries(names.map(name => [name, forestRate(mode, stage, name, RUNS, baseOf(mode) || mode)]))]));
    return [stageName(stage), ...modes.flatMap(([mode]) => names.map(name => {
      const v = rate[mode][name], where = `森 ${mode} ${stageName(stage)} ${name} ${pct(v)}`;
      let ok = name !== '完ぺき' || v === 1;
      if (name === 'じょうず' && mode === 'ura') ok = v < rate.stage[name];
      if (name === 'じょうず' && mode === 'oni') ok = v >= ONI_LINES(stage)[0] && v <= ONI_LINES(stage)[1];
      if (name !== '完ぺき' && baseOf(mode)) ok = harder(v, rate[baseOf(mode)][name], where);
      if (name === 'じょうず' && mode === 'lap2') ok = ok && v < rate.oni[name] * oniShare(stage);
      if (name === 'ふつう' && mode === 'oni' && stage === CORE.RULES.BOSS_STAGE) ok = v < 0.01;
      return pct(v) + check(ok, where);
    }))];
  });
  table(`素因数の森のクリア率（1ます ${RUNS}回）`, ['ステージ', ...modes.flatMap(([, label]) => names.map(name => `${label}・${name}`))], rows);
  table('森の裏の、残りを覚えない解き手のクリア率', ['ステージ', ...MASH_HANDS.map(([, , label]) => label)], STAGES.map(stage => {
    const rate = MASH_HANDS.map(([way, gap]) => mashRate(stage, way, gap)), [, , silent, once] = rate;
    if (silent > once) misses.push(`連打の得 ${stageName(stage)} ${pct(silent)}・1回ずつ ${pct(once)}`);
    return [stageName(stage), ...rate.map((v, i) => pct(v) + check(v < mashLine(stage), `残りを覚えない解き手 ${stageName(stage)} ${MASH_HANDS[i][2]} ${pct(v)}`))];
  }));
  table('森の裏の、決まった押し方をする解き手のクリア率と、出る形の割合', ['ステージ', ...GUESS_HANDS.map(([, label]) => label), '多い形（2×2×3×7 は 211）'], STAGES.map(stage => [
    stageName(stage),
    ...GUESS_HANDS.map(([way, label]) => { const v = guessRate(stage, way); return pct(v) + check(v < mashLine(stage), `決まった押し方 ${stageName(stage)} ${label} ${pct(v)}`); }),
    shapeShares(stage).slice(0, 5).map(([shape, v]) => `${shape} ${pct(v)}`).join('・')
  ]));
  table('参考: 森の裏の、はじめの数をもっと くわしく見分けて いちばん得な手を選ぶ解き手（線は無い）', ['ステージ', '個数と 2・3・5・4・9・25', '顔ぶれと 4・9・25・けた数'], STAGES.map(stage => [stageName(stage), pct(sightRate(stage, 'marks')), pct(sightRate(stage, 'digits'))]));
}

/* ---------- 峠・分配・里 ---------- */
// 1問ごとに、率 p で分かる。里で分からない時は、残った選択肢を当てずっぽう
function solveByRate(run, p, rng) {
  const { land } = run.q, guess = land === 'kj' ? run.q.choices.length : 0;
  let left = CORE.missesLeft(run), miss = 0;
  for (; left > 0; left--, miss++) if (rng() < p || (guess && rng() < 1 / (guess - miss))) return CORE.runAnswer(run, { solvedBy: miss ? 'retry' : 'first' });
  return CORE.runAnswer(run, { solvedBy: 'shown' });
}
export function landRate(mode, land, stage, p, seedAs = mode, runs = RUNS) {
  const rng = CORE.makeRng(stage * 100 + Math.round(p * 100) + land.charCodeAt(0) * 7 + seedAs.length);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode, land, stage });
    while (!CORE.runSummary(run).done) run = solveByRate(CORE.runNextQuestion(run, rng, { kotowaza: KOTOWAZA }), p, rng);
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
// 峠・分配・里の、裏 mode と元の遊び方の表の行
const LAND_P = [0.70, 0.85, 0.95, 1];
function lapRows(mode, label) {
  const base = baseOf(mode), rows = [];
  for (const land of ['mul', 'dl', 'kj']) for (const stage of STAGES) {
    rows.push([CORE.LAND_NAMES[land], stageName(stage), ...LAND_P.flatMap(p => {
      const from = landRate(base, land, stage, p), v = landRate(mode, land, stage, p, base), where = `${land} ${stageName(stage)} いっぱつ率${p}`;
      return [pct(from), pct(v) + check(p === 1 ? v === 1 : harder(v, from, where), `${where}: ${label} ${pct(from)}・裏 ${pct(v)}`)];
    })]);
  }
  return rows;
}
function lands() {
  const rates = LAND_P, rows = [];
  for (const land of ['mul', 'dl', 'kj']) for (const stage of [1, 4, 7, 8]) {
    const cells = rates.flatMap(p => {
      const plain = landRate('stage', land, stage, p), ura = landRate('ura', land, stage, p);
      return [pct(plain), pct(ura) + check(p === 1 ? ura === 1 && plain === 1 : ura < plain, `${land} ${stage} いっぱつ率${p}: ふつう ${pct(plain)}・ハード ${pct(ura)}`)];
    });
    rows.push([CORE.LAND_NAMES[land], stageName(stage), ...cells]);
  }
  table(`峠・分配・里のクリア率（1ます ${RUNS}回）`, ['国', 'ステージ', ...rates.flatMap(p => [`${p.toFixed(2)} ふつう`, `${p.toFixed(2)} ハード`])], rows);
  // 裏。この遊び手の いっぱつ率は、問題の段が上がっても変わらない。だから、率の差は クリアの決まり（1〜3面は問題が2問多い・4面からは全部いっぱつ・7面とボスは その場で終わる）だけから出る
  table(`峠・分配・里の裏モードのクリア率（1ます ${RUNS}回）`, ['国', 'ステージ', ...rates.flatMap(p => [`${p.toFixed(2)} ハード`, `${p.toFixed(2)} 裏`])], lapRows('lap2', 'ハード'));
}

/* ---------- 裏（ふつう） ---------- */
// 線: 裏（ハード）≦ 裏（ふつう）＜ ふつう（じょうず・ふつうの遊び手）。残りを計算しない手は、裏（ハード）と同じ線。出る数の種類は、問題数の10倍以上（1面だけ5倍以上。使う素数が 2・3・5 だけなので、10倍にすると2面より手数の多い問題になる）
export const kindsLine = stage => (stage === 1 ? 5 : 10);
const PLAIN = 'lapPlain';
// その面で出る数の種類（出してみて数える。種類の多い面は、出しきれない分だけ少なく出る）
export function numberKinds(mode, stage, count = 20000) {
  const rng = CORE.makeRng(stage * 4243), run = CORE.startRun({ mode, land: 'pf', stage }), seen = new Set();
  for (let i = 0; i < count; i++) seen.add(CORE.runNextQuestion(run, rng, {}).q.n);
  return seen.size;
}
const between = (plain, base, lap, where) => harder(plain, base, where) && lap <= plain;
function plain() {
  const names = ['じょうず', 'ふつう'], threes = [['stage', 'ふつう', 'stage'], [PLAIN, '裏（ふつう）', 'stage'], ['lap2', '裏（ハード）', 'ura']];
  table(`裏（ふつう）の森のクリア率（1ます ${RUNS}回）`, ['ステージ', '出る数の種類', ...names.flatMap(name => threes.map(([, label]) => `${label}・${name}`)), '裏（ふつう）・完ぺき'], STAGES.map(stage => {
    const kinds = numberKinds(PLAIN, stage), { total } = CORE.stageRule({ mode: PLAIN, land: 'pf', stage }), perfect = forestRate(PLAIN, stage, '完ぺき', RUNS, 'stage');
    return [stageName(stage), String(kinds) + check(kinds >= total * kindsLine(stage), `森 ${stageName(stage)} 出る数 ${kinds}種類`), ...names.flatMap(name => {
      const [base, v, lap] = threes.map(([mode, , seedAs]) => forestRate(mode, stage, name, RUNS, seedAs)), where = `森 ${PLAIN} ${stageName(stage)} ${name}`;
      return [pct(base), pct(v) + check(between(v, base, lap, where), `${where}: ふつう ${pct(base)}・裏（ふつう） ${pct(v)}・裏（ハード） ${pct(lap)}`), pct(lap)];
    }), pct(perfect) + check(perfect === 1, `森 ${PLAIN} ${stageName(stage)} 完ぺき ${pct(perfect)}`)];
  }));
  table('裏（ふつう）の森の、残りを計算しない解き手のクリア率', ['ステージ', ...MASH_HANDS.map(([, , label]) => label), ...GUESS_HANDS.map(([, label]) => label)], STAGES.map(stage => {
    const mash = MASH_HANDS.map(([way, gap]) => mashRate(stage, way, gap, RUNS, PLAIN)), [, , silent, once] = mash, labels = [...MASH_HANDS.map(([, , label]) => label), ...GUESS_HANDS.map(([, label]) => label)];
    if (silent > once) misses.push(`裏（ふつう） 連打の得 ${stageName(stage)} ${pct(silent)}・1回ずつ ${pct(once)}`);
    return [stageName(stage), ...[...mash, ...GUESS_HANDS.map(([way]) => guessRate(stage, way, RUNS, PLAIN))].map((v, i) => pct(v) + check(v < mashLine(stage), `裏（ふつう） 残りを計算しない解き手 ${stageName(stage)} ${labels[i]} ${pct(v)}`))];
  }));
  const rows = [];
  for (const land of ['mul', 'dl', 'kj']) for (const stage of STAGES) rows.push([CORE.LAND_NAMES[land], stageName(stage), ...LAND_P.flatMap(p => {
    const [base, v, lap] = threes.map(([mode, , seedAs]) => landRate(mode, land, stage, p, seedAs)), where = `${land} ${PLAIN} ${stageName(stage)} いっぱつ率${p}`;
    return [pct(base), pct(v) + check(p === 1 ? v === 1 : between(v, base, lap, where), `${where}: ふつう ${pct(base)}・裏（ふつう） ${pct(v)}・裏（ハード） ${pct(lap)}`), pct(lap)];
  })]);
  table(`裏（ふつう）の峠・分配・里のクリア率（1ます ${RUNS}回）`, ['国', 'ステージ', ...LAND_P.flatMap(p => threes.map(([, label]) => `${p.toFixed(2)} ${label}`))], rows);
}

/* ---------- 裏（鬼ハード） ---------- */
// 線:
//   割れ方を知らない手（割れると分かる素数が、小さい物だけ）は、mashLine（1〜6面 5% 未満・7面から 2% 未満）
//   割れ方を知っている手（MASH_HANDS・GUESS_HANDS の全部）と、じょうず・ふつうの遊び手は、同じ手で 裏（鬼）≦ 鬼（隠して楽になる手が無い）
//   たくさん掛けた数（many）だけの回は、裏（鬼）＜ 鬼（裏が足す重さは、ここに出る）。完ぺきは 100%
//   作れる many の数は、問題数の5倍以上。素数の個数の平均は、同じ面の表の鬼より少なくない
const LAP_ONI = 'lapOni', LOW_RATE = 0.02;
const isMany = q => q.factors.length >= 3;
// 率が低いますは、回数を増やして向きを決める。steps は [この率より低ければ, 回数]。回数は率だけで決め、向きを見てからは変えない
const FEW_STEPS = [[LOW_RATE, 20000]], MANY_STEPS = [...FEW_STEPS, [0.002, 200000]];
function bothRates(rate, steps = FEW_STEPS) {
  let pair = ['oni', LAP_ONI].map(mode => rate(mode, 6000));
  for (const [low, runs] of steps) if (Math.min(...pair) < low) pair = ['oni', LAP_ONI].map(mode => rate(mode, runs));
  return pair;
}
// はじめの数が top までの素数で割れるかだけが分かる手。分かる素数を1回ずつ押して「素数だ！」。はずれたら、分かる素数を小さい順に1つずつ押し足す
export function smallOnlyRate(stage, top, runs, mode) {
  return blindRate(mode, stage, runs, (q, press) => {
    const known = dividing(q).filter(p => p <= top), end = got => got === null || got === 'finished';
    for (const p of known) if (end(press(tapOf(p)))) return;
    for (let i = 0; !end(press(DECLARE)); i++) if (known.length && end(press(tapOf(known[i % known.length])))) return;
  });
}
export const UNKNOWING = [[5, '2・3・5だけ 分かる'], [11, '11までの素数だけ 分かる']];
// いのちで戦う遊び方で、はじめの数から見分けられる事（SEES の名前）だけを見て、残りの問題数と 残りの いのちで いちばん得な手を選び続けた時の、クリアできる割合。模擬でなく、計算で出す
//   sightRate は、いっぱつの数で決まる遊び方の物（いのちの遊び方では、いちばん得な手にならない）
export function livesBest(mode, stage, name, count = 60000) {
  const sights = usesBySight(mode, stage, SEES[name], count), lists = [...sights.values()].map(list => list.map(x => ({ ...x, uses: x.uses.filter(n => n > 0) }))), values = new Map();
  const { total, lives, binds } = CORE.stageRule({ mode, land: 'pf', stage }), blind = Boolean(binds && binds.blind);
  const at = (left, life) => {
    if (life <= 0) return 0;
    if (left === 0) return 1;
    const key = `${left}/${life}`;
    if (!values.has(key)) {
      const pay = Array.from({ length: life }, (_, missed) => at(left - 1, life - missed));
      values.set(key, lists.reduce((v, list) => v + question(list, pay), 0));
    }
    return values.get(key);
  };
  // 1問の、いちばん得な手の値打ち。pay[まちがえた数] は、そこで解けた時の値打ち
  const question = (list, pay) => {
    const kept = new Map(), all = ids => ids.reduce((sum, i) => sum + list[i].v, 0), dead = missed => missed >= pay.length;
    const next = (ids, took, missed) => {
      const key = `${ids}|${took}|${missed}`;
      if (kept.has(key)) return kept.get(key);
      const { ones, more } = splitLeft(list, ids, took), after = rest => (!rest.length || dead(missed + 1) ? 0 : next(rest, took, missed + 1));
      let best = ones.length ? all(ones) * pay[missed] + after(more) : -1;   // 当たらない「素数だ！」は言わない
      took.forEach((n, at2) => {
        const hit = more.filter(i => list[i].uses[at2] > n), last = ones.filter(i => list[i].uses[at2] > n), lost = ids.filter(i => list[i].uses[at2] <= n);
        if (!hit.length && (blind || !last.length)) return;
        // 残りが素数1つの時に その素数を押すと: 見える遊び方では、そこで解ける。見えない遊び方では、おてつきになり、そうと教わる
        const told = !last.length ? 0 : !blind ? all(last) * pay[missed] : dead(missed + 1) ? 0 : all(last) * pay[missed + 1];
        best = Math.max(best, (hit.length ? next(hit, took.map((m, k) => m + (k === at2 ? 1 : 0)), missed) : 0) + told + after(lost));
      });
      kept.set(key, best);
      return best;
    };
    return list[0].uses.length ? next(list.map((_, i) => i), list[0].uses.map(() => 0), 0) : all(list.map((_, i) => i)) * pay[0];   // どのキーでも割れない数は、すぐ「素数だ！」
  };
  return at(total, lives);
}
// その面で作れる many の数の種類（出してみて数える）と、素数の個数の平均
export function manyStats(mode, stage, count = 40000) {
  const rng = CORE.makeRng(stage * 4243), run = CORE.startRun({ mode, land: 'pf', stage }), seen = new Set();
  let factors = 0;
  for (let i = 0; i < count; i++) {
    const { q } = CORE.runNextQuestion(run, rng, {});
    factors += q.factors.length;
    if (isMany(q)) seen.add(q.n);
  }
  return { kinds: seen.size, mean: factors / count };
}
const arrow = ([base, lap]) => `${pct(base)}→${pct(lap)}`;
function lapOni() {
  const notMore = (what, pair, where) => arrow(pair) + check(pair[1] <= pair[0], `裏（鬼） ${where} ${what}: 鬼 ${pct(pair[0])}・裏（鬼） ${pct(pair[1])}`);
  table('裏（鬼ハード）の森のクリア率（鬼→裏（鬼）。1ます 6000回、2% より低いますは 20000回・たくさん掛けた数だけの 0.2% より低いますは 200000回）', ['ステージ', 'じょうず', 'ふつう', '完ぺき', 'たくさん掛けた数だけ・じょうず', 'たくさん掛けた数だけ・ふつう'], STAGES.map(stage => {
    const where = stageName(stage), perfect = forestRate(LAP_ONI, stage, '完ぺき', RUNS, 'oni');
    const [able, usual, ableMany, usualMany] = [null, isMany].flatMap(only => ['じょうず', 'ふつう'].map(name => bothRates((mode, runs) => forestRate(mode, stage, name, runs, 'oni', only), only ? MANY_STEPS : FEW_STEPS)));
    const heavier = (what, pair) => arrow(pair) + check(harder(pair[1], pair[0], `裏（鬼） ${where} ${what}`), `裏（鬼） ${where} ${what}: 鬼 ${pct(pair[0])}・裏（鬼） ${pct(pair[1])}`);
    return [where, notMore('じょうず', able, where), notMore('ふつう', usual, where), pct(perfect) + check(perfect === 1, `裏（鬼） ${where} 完ぺき ${pct(perfect)}`), heavier('たくさん掛けた数だけ・じょうず', ableMany), heavier('たくさん掛けた数だけ・ふつう', usualMany)];
  }));
  table('裏（鬼ハード）の、割れ方を知らない手のクリア率（右の2つは、同じ手の 表の鬼。線は無い）', ['ステージ', ...UNKNOWING.map(([, label]) => label), ...UNKNOWING.map(([, label]) => `鬼・${label}`)], STAGES.map(stage => {
    const runs = stage >= 7 ? 20000 : 6000;
    return [stageName(stage), ...UNKNOWING.map(([top, label]) => { const v = smallOnlyRate(stage, top, runs, LAP_ONI); return pct(v) + check(v < mashLine(stage), `裏（鬼） ${stageName(stage)} ${label} ${pct(v)}`); }), ...UNKNOWING.map(([top]) => pct(smallOnlyRate(stage, top, runs, 'oni')))];
  }));
  const guesses = GUESS_HANDS.filter(([way]) => !['best', 'set'].includes(way));
  table('裏（鬼ハード）の、割れ方を知っている手のクリア率（鬼→裏（鬼））', ['ステージ', ...MASH_HANDS.map(([, , label]) => label), ...guesses.map(([, label]) => label), '個数を見て いちばん得な手', '顔ぶれを見て いちばん得な手'], STAGES.map(stage => [
    stageName(stage),
    ...MASH_HANDS.map(([way, gap, label]) => notMore(label, bothRates((mode, runs) => mashRate(stage, way, gap, runs, mode)), stageName(stage))),
    ...guesses.map(([way, label]) => notMore(label, bothRates((mode, runs) => guessRate(stage, way, runs, mode)), stageName(stage))),
    ...['count', 'set'].map(name => notMore(`いちばん得な手 ${name}`, ['oni', LAP_ONI].map(mode => livesBest(mode, stage, name)), stageName(stage)))
  ]));
  table('裏（鬼ハード）の、出る数', ['ステージ', 'たくさん掛けた数の種類（問題数の5倍以上）', '素数の個数の平均（鬼→裏（鬼））'], STAGES.map(stage => {
    const [base, lap] = ['oni', LAP_ONI].map(mode => manyStats(mode, stage)), { total } = CORE.stageRule({ mode: LAP_ONI, land: 'pf', stage });
    return [stageName(stage), `${lap.kinds}（${total}問）` + check(lap.kinds >= total * 5, `裏（鬼） ${stageName(stage)} たくさん掛けた数 ${lap.kinds}種類`), `${base.mean.toFixed(3)}→${lap.mean.toFixed(3)}` + check(lap.mean >= base.mean, `裏（鬼） ${stageName(stage)} 素数の個数の平均 ${lap.mean.toFixed(3)}`)];
  }));
}

/* ---------- 峠・分配の鬼ハードと、その裏 ---------- */
// 線:
//   じょうずの遊び手は、面が進むほどクリア率が下がる（鬼も裏も）。完ぺきは 100%
//   じょうず・ふつうの遊び手は、同じ面で 裏（鬼）＜ 鬼。1問の手数の平均も、裏（鬼）の方が少なくない
//   でたらめに打つ手は mashLine（1〜6面 5% 未満・7面から 2% 未満）
// 遊び手は、計算の1手ごとに率 slip でまちがえる（森の遊び手の slip と同じ値。仮置き）。ヒントで直る分は数えない
//   1問の手数: かけ算は、けたどうしの かけ算（くり上がる物は 1.5手・×1 は 0.5手・×0 は 0手）と、段を足す分（1段につき 答えのけた数÷10）。分配は core の dlWeight
export const CALC_SLIP = { 完ぺき: 0, じょうず: PLAYERS.じょうず.slip, ふつう: PLAYERS.ふつう.slip };
const digitsOf = n => [...String(n)].map(Number);
const pairSteps = (x, y) => (x * y === 0 ? 0 : x === 1 || y === 1 ? 0.5 : x * y < 10 ? 1 : 1.5);
export function mulSteps(q) {
  const [a, b] = q.prompt.match(/[0-9]+/g).map(Number), [da, db] = [a, b].map(digitsOf), rows = Math.min(da.filter(Boolean).length, db.filter(Boolean).length);
  return da.reduce((sum, x) => sum + db.reduce((s, y) => s + pairSteps(x, y), 0), 0) + (rows - 1) * String(a * b).length / 10;
}
export const calcSteps = q => (q.land === 'mul' ? mulSteps(q) : CORE.dlWeight(q));
// 数を打つ国の1回。hand(q, rng, 何回目か) は打つ文字。いのちが残る間、合うまで答える（画面と同じに、まちがいを run.play.mistakes に数える）
function playCalc(mode, land, stage, hand, rng) {
  let run = CORE.startRun({ mode, land, stage });
  while (!CORE.runSummary(run).done) {
    run = CORE.runNextQuestion(run, rng, {});
    for (let tries = 0; CORE.missesLeft(run) > 0 && !CORE.checkNumber(run.q, hand(run.q, rng, tries)).ok; tries++) run = { ...run, play: { ...run.play, mistakes: run.play.mistakes + 1 } };
    run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
  }
  return CORE.runSummary(run);
}
export function calcRate(mode, land, stage, hand, runs, seed = 0) {
  const rng = CORE.makeRng(stage * 1000 + land.charCodeAt(0) * 7 + mode.length * 31 + seed);
  let cleared = 0;
  for (let i = 0; i < runs; i++) if (playCalc(mode, land, stage, hand, rng).cleared) cleared++;
  return cleared / runs;
}
const wrongOf = q => String(q.answer + 1);
// 1手ごとに slip でまちがえる遊び手
export const slipHand = slip => (q, rng) => (rng() < (1 - slip) ** calcSteps(q) ? String(q.answer) : wrongOf(q));
// でたらめに打つ手。どの手も、答えのけた数だけは合わせる
const sameLength = (q, rng) => { const n = String(q.answer).length, low = n === 1 ? 0 : 10 ** (n - 1); return low + Math.floor(rng() * (10 ** n - low)); };
export const WILD_HANDS = [
  ['けた数だけ合わせて でたらめ', (q, rng) => String(sameLength(q, rng))],
  ['けた数と 一の位を合わせて でたらめ', (q, rng) => { const v = sameLength(q, rng); return String(v - v % 10 + q.answer % 10); }]
];
// 分配だけの、3つ目の手。「ax＋N＝a(x＋□)」では、12〜49（10の倍数を除く。鬼と裏で出る答えの範囲）のうち、a にかけると一の位が N と合う数から選ぶ。ほかの形は、けた数と一の位の手と同じ
const DIVIDE_FORM = /^([0-9]+)x＋([0-9]+)＝\1\(x＋□\)$/, ANSWERS = Array.from({ length: 38 }, (_, i) => i + 12).filter(b => b % 10 !== 0);
function rangeHand(q, rng, tries) {
  const m = DIVIDE_FORM.exec(q.prompt);
  return m ? String(pickOne(ANSWERS.filter(b => (m[1] * b) % 10 === m[2] % 10), rng)) : WILD_HANDS[1][1](q, rng, tries);
}
export const wildHands = land => (land === 'dl' ? [...WILD_HANDS, ['答えの範囲（12〜49）と 一の位を合わせて でたらめ', rangeHand]] : WILD_HANDS);
// 問題が出た直後に打った1字目が捨てられ、気づかずに「こたえる」を押す遊び手（1問につき率 drop で起きる。1回目の答えだけ）。答えの頭の1字が欠ける
export const dropHand = (slip, drop) => (q, rng, tries) => (tries === 0 && rng() < drop ? String(q.answer).slice(1) : slipHand(slip)(q, rng));
export const DROPS = [0.05, 0.10, 0.20];
const ONI_PAIR = ['oni', 'lapOni'], CALC_RUNS = 20000, CALC_RUNS_LOW = 200000;
// 率が LOW_RATE より低いますは、回数を増やす（回数は率だけで決める）
function calcPair(land, stage, hand, seed) {
  let pair = ONI_PAIR.map(mode => calcRate(mode, land, stage, hand, CALC_RUNS, seed));
  if (Math.min(...pair) < LOW_RATE) pair = ONI_PAIR.map(mode => calcRate(mode, land, stage, hand, CALC_RUNS_LOW, seed));
  return pair;
}
// その面の、1問の手数の平均
export function meanSteps(mode, land, stage, count = 20000) {
  const rng = CORE.makeRng(stage * 4243 + land.charCodeAt(0)), run = CORE.startRun({ mode, land, stage });
  let sum = 0;
  for (let i = 0; i < count; i++) sum += calcSteps(CORE.runNextQuestion(run, rng, {}).q);
  return sum / count;
}
export const ONI_LANDS = CORE.MODE_TABLE.oni.lands.filter(land => ['mul', 'dl'].includes(land));
function oniLands() {
  for (const land of ONI_LANDS) {
    const name = CORE.LAND_NAMES[land], laps = CORE.MODE_TABLE.lapOni.lands.includes(land), before = {};
    table(`${name}の鬼ハードと 裏（鬼ハード）のクリア率（鬼→裏（鬼）。1ます ${CALC_RUNS}回、2% より低いますは ${CALC_RUNS_LOW}回）`, ['ステージ', 'じょうず', 'ふつう', '完ぺき', '1問の手数の平均'], STAGES.map(stage => {
      const where = `${land} ${stageName(stage)}`, cells = Object.keys(CALC_SLIP).map((who, i) => {
        const pair = calcPair(land, stage, slipHand(CALC_SLIP[who]), i), [oni, lap] = pair;
        let ok = who === '完ぺき' ? oni === 1 && lap === 1 : harder(lap, oni, `鬼の国 ${where} ${who}`);
        if (who === 'じょうず') {
          ok = ok && ONI_PAIR.every((mode, k) => before[mode] === undefined || pair[k] < before[mode]);
          ONI_PAIR.forEach((mode, k) => { before[mode] = pair[k]; });
        }
        return [who, arrow(pair) + check(ok, `鬼の国 ${where} ${who}: 鬼 ${pct(oni)}・裏（鬼） ${pct(lap)}`)];
      });
      const steps = ONI_PAIR.map(mode => meanSteps(mode, land, stage)), byName = Object.fromEntries(cells);
      return [stageName(stage), byName.じょうず, byName.ふつう, byName.完ぺき, `${steps[0].toFixed(2)}→${steps[1].toFixed(2)}` + check(steps[1] >= steps[0], `鬼の国 ${where} 手数の平均: 鬼 ${steps[0].toFixed(2)}・裏（鬼） ${steps[1].toFixed(2)}`)];
    }));
    table(`${name}の鬼ハードと 裏（鬼ハード）の、でたらめに打つ手のクリア率（鬼→裏（鬼））`, ['ステージ', ...wildHands(land).map(([label]) => label)], STAGES.map(stage => [
      stageName(stage), ...wildHands(land).map(([label, hand], i) => { const pair = ONI_PAIR.map(mode => calcRate(mode, land, stage, hand, CALC_RUNS, 50 + i)); return arrow(pair) + check(Math.max(...pair) < mashLine(stage), `鬼の国 ${land} ${stageName(stage)} ${label}: ${arrow(pair)}`); })
    ]));
    table(`参考: ${name}の鬼ハードで、問題が出た直後の1字目が捨てられた時のクリア率（線は無い。「起きる率」は、1問につき 頭の1字が欠けたまま答えてしまう率）`, ['ステージ', ...['完ぺき', 'じょうず'].flatMap(who => [`${who}・起きない`, ...DROPS.map(drop => `${who}・${pct(drop)}`)])], STAGES.map(stage => [
      stageName(stage), ...['完ぺき', 'じょうず'].flatMap((who, i) => [0, ...DROPS].map(drop => pct(calcRate('oni', land, stage, dropHand(CALC_SLIP[who], drop), CALC_RUNS, 80 + i))))
    ]));
    if (!laps) say(`\n${name}の 裏（鬼ハード）は、まだ遊べない`);
  }
}

/* ---------- 素数スピード ---------- */
const WEIGHT = { 2: 0.7, 3: 1.0, 5: 0.7, 7: 1.8, 11: 2.2 };   // 素数の重さ（adventure-speed.js の説明の表の写し）
export const weightOf = rem => {
  const p = CORE.smallestFactor(rem);
  return p === rem && p > 7 ? 2.6 : WEIGHT[p] || 2.6;
};
// 人の模型: 反応 ＝ base × 素数の重さ × ばらつき 0.25・おてつき 3%
export const quickHand = base => (s, missed, rng) => {
  const wrong = s.keys.filter(p => s.rem % p !== 0), p = CORE.smallestFactor(s.rem);
  const move = wrong.length && rng() < 0.03 ? { type: 'tap', p: pickOne(wrong, rng) } : p === s.rem ? { type: 'declare' } : { type: 'tap', p };
  return [base * weightOf(s.rem) * (0.75 + 0.5 * rng()), move];
};
// hand(様子, この数で外した回数, 乱数) → [押すまでのms, 手, again]。again が true なら、罰なしで捨てられた手の後にも、もう一度聞く
function duel(rival, strength, hand, seed) {
  let s = SPEED.speedInit({ mode: 'vs', rival, strength, seed }), t = 0, cpu = null, mine = null, key = '', no = 0, missed = 0;
  const rng = CORE.makeRng(seed * 31 + 7);
  const send = ev => {
    const r = SPEED.speedStep(s, { t, ...ev });
    s = r.state;
    if (r.fx.some(f => f.type === 'miss' && f.who === 'me')) missed++;
    if (r.cpu !== 'replan') return;
    const plan = SPEED.speedCpuPlan(s);
    cpu = plan && { at: t + plan.delay, ev: { ...plan.action, who: 'cpu', step: plan.step } };
  };
  send({ type: 'start' });
  while (s.phase !== 'done') {
    if (s.questionNo !== no) { no = s.questionNo; missed = 0; }
    if (s.phase === 'play' && key !== `${s.step}/${s.freeAt.me}`) {
      key = `${s.step}/${s.freeAt.me}`;
      const [ms, move, again] = hand(s, missed, rng);
      mine = { at: Math.max(t, s.freeAt.me) + ms, again, ev: { ...move, who: 'me', step: s.step } };
    }
    const due = [s.phaseEndsAt, s.overtime ? null : s.deadline].filter(at => at !== null).map(at => ({ at, ev: { type: 'tick' } }));
    const next = [...due, cpu, mine].filter(Boolean).reduce((a, b) => (b.at < a.at ? b : a));
    if (next === cpu) cpu = null;
    if (next === mine) { if (mine.again) key = ''; mine = null; }
    t = Math.max(t, next.at);
    send(next.ev);
  }
  return SPEED.speedResult(s);
}
// base は人の反応の基準ms か、手を決める関数。from は最初の種
export function winRate(rival, strength, base, duels = DUELS, from = 1) {
  return duelStats(rival, strength, typeof base === 'function' ? base : quickHand(base), duels, from).won;
}
// 勝率 won と、点の差（自分−相手）の平均を ばらつきで割った値 edge。少ない回数で、強い手と弱い手を分ける時に使う
export function duelStats(rival, strength, hand, duels, from) {
  let won = 0, sum = 0, squares = 0;
  for (let i = 0; i < duels; i++) {
    const r = duel(rival, strength, hand, from + i);
    if (r.won) won++;
    sum += r.margin; squares += r.margin * r.margin;
  }
  const mean = sum / duels;
  return { won: won / duels, edge: mean / Math.sqrt(squares / duels - mean * mean + 0.01) };
}
// 鬼の線。相手の反応の基準（ONI_BASE）の何倍の速さの人か → 勝率の [下, 上]
export const SPEED_LINES = [[0.85, 0.85, 1], [1, 0.25, 0.60], [1.15, 0, 0.08]];
// わり算をしない手（2・3・5 で割れるかだけを見る）。[名前, 手, 勝率の上（線の無い物は null）]
const wait = [Infinity, { type: 'declare' }];
const byLook = (ms, otherwise) => s => {
  const p = [2, 3, 5].find(k => s.rem % k === 0);
  return p ? [ms, { type: 'tap', p }] : otherwise(s.rem) ? [ms, { type: 'declare' }] : wait;
};
export const LAZY_HANDS = [
  ['2・3・5 と 47までの素数だけ押す（1.3秒）', byLook(1300, rem => rem <= 47 && CORE.isPrime(rem)), 0.50],
  ['2・3・5 以外は全部「素数だ！」（0.7秒）', byLook(700, () => true), null]
];
function speed() {
  const who = i => `${i + 1}人目`;
  table(`素数スピード「鬼」の勝率（1ます ${DUELS}戦・H は人の反応の基準 ms・倍率は相手の基準との比）`,
    ['相手', '相手の基準', ...SPEED_LINES.map(([k]) => `H×${k.toFixed(2)} 鬼`), 'H×1.00 つよめ'],
    SPEED.ONI_BASE.map((base, i) => {
      const rates = SPEED_LINES.map(([k]) => winRate(i, 'oni', base * k)), hard = winRate(i, 'hard', base);
      const cells = SPEED_LINES.map(([k, low, high], n) => pct(rates[n]) + check(rates[n] >= low && rates[n] <= high, `素数スピード ${who(i)} H×${k} 鬼 ${pct(rates[n])}`));
      return [who(i), String(base), ...cells, pct(hard) + check(rates[1] < hard, `素数スピード ${who(i)} 鬼 ${pct(rates[1])} が つよめ ${pct(hard)} より低くない`)];
    }));
  table('わり算をしない手の、鬼の勝率（1つ目は、どの相手でも 50% 以下。2つ目は大人の速さなので線は無い）', ['相手', ...LAZY_HANDS.map(([name]) => name)],
    SPEED.ONI_BASE.map((_, i) => [who(i), ...LAZY_HANDS.map(([name, hand, high]) => {
      const v = winRate(i, 'oni', hand);
      return pct(v) + (high === null ? '' : check(v <= high, `素数スピード ${who(i)} ${name} 鬼 ${pct(v)}`));
    })]));
  const bases = [1000, 1300, 1600];
  table('参考: 同じ速さの人の勝率（線は無い）', ['相手', ...bases.flatMap(h => [`H${h} つよめ`, `H${h} 鬼`])],
    SPEED.ONI_BASE.map((_, i) => [who(i), ...bases.flatMap(h => [pct(winRate(i, 'hard', h)), pct(winRate(i, 'oni', h))])]));
}

/* ---------- ことわざの里の鬼と、その裏 ---------- */
// 線: 鬼は面が進むほど下がり、どの面も同じ面のハードより低い。裏は鬼より低い（どれも計算の方で見る）。でたらめ（率0）は 0.5% 未満・全部分かる子（率1）は 100%。回した率は、計算から 2.5ポイント以内
//   裏は、面が進むほど下がるとは限らない（2面→3面は、いのちが減る代わりに問題も減る）ので、線を置かない
export const KJ_RATES = [0.70, 0.85, 0.95];
const KJ_RUNS = 6000, KJ_GAP = 0.025, KJ_BLIND = 0.005, KJ_CHOICES = 4, KJ_LAP_CHOICES = 6;
// 1手ごとに率 p で分かる。分からなければ、残りの選択肢を当てずっぽう。questions 問を、おてつき合計 lives 回未満で解ききる率
function kjClear(questions, lives, choices, p) {
  let left = Array.from({ length: lives }, (_, i) => (i ? 0 : 1));   // left[k] おてつき k 回で、ここまで来た率
  for (let i = 0; i < questions; i++) {
    const next = Array(lives).fill(0);
    left.forEach((v, missed) => {
      let still = v;
      for (let tried = 0; missed + tried < lives; tried++) {
        const hit = p + (1 - p) / (choices - tried);
        next[missed + tried] += still * hit;
        still *= 1 - hit;
      }
    });
    left = next;
  }
  return left.reduce((a, b) => a + b, 0);
}
const kjRule = (mode, stage) => CORE.stageRule({ mode, land: 'kj', stage });
export const kjLifeRate = (mode, stage, p) => { const { total, lives, binds } = kjRule(mode, stage); return kjClear(total, lives, binds && binds.six ? KJ_LAP_CHOICES : KJ_CHOICES, p); };
// ハードは、解き方を見たら（同じ問題で2回まちがえたら）届かない。いっぱつでない問題が許す数（1問）までなので、おてつきは合計でその数まで
export const kjHardRate = (stage, p) => { const { total, needFirst } = kjRule('ura', stage); return kjClear(total, total - needFirst + 1, KJ_CHOICES, p); };
// 同じ手で、CORE を回す。おてつきは run.play.mistakes に入れる（いのちは、そこから数える）
function solveKj(run, p, rng) {
  const count = run.q.choices.length;
  for (let now = run; ; now = { ...now, play: { ...now.play, mistakes: now.play.mistakes + 1 } }) {
    const { mistakes } = now.play;
    if (CORE.missesLeft(now) === 0) return CORE.runAnswer(now, { solvedBy: 'shown' });
    if (rng() < p || rng() < 1 / (count - mistakes)) return CORE.runAnswer(now, { solvedBy: mistakes ? 'retry' : 'first' });
  }
}
export function kjRunRate(mode, stage, p, runs = KJ_RUNS) {
  const rng = CORE.makeRng(stage * 1009 + Math.round(p * 100) * 7 + mode.length);
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode, land: 'kj', stage });
    while (!CORE.runSummary(run).done) run = solveKj(CORE.runNextQuestion(run, rng, { kotowaza: KOTOWAZA }), p, rng);
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}
function kj() {
  const both = (calc, ran, ok, where) => `${pct(calc)}（${pct(ran)}）${check(ok && Math.abs(ran - calc) <= KJ_GAP, `里 ${where} 計算 ${pct(calc)}・回した ${pct(ran)}`)}`;
  const modes = [['ura', 'ハード'], ['oni', '鬼'], [LAP_ONI, '裏']], calcOf = (mode, stage, p) => (mode === 'ura' ? kjHardRate(stage, p) : kjLifeRate(mode, stage, p));
  const size = stage => { const { total, lives } = kjRule('oni', stage); return [stageName(stage), `${total}問・${lives}`]; };
  table(`ことわざの里のクリア率。計算（回した率・1ます ${KJ_RUNS}回）`, ['ステージ', '鬼の問題・いのち', ...KJ_RATES.flatMap(p => modes.map(([, label]) => `${p.toFixed(2)} ${label}`))], STAGES.map(stage => [...size(stage), ...KJ_RATES.flatMap(p => modes.map(([mode, label]) => {
    const v = calcOf(mode, stage, p), oni = calcOf('oni', stage, p);
    const ok = mode === 'ura' || (mode === 'oni' ? v < calcOf('ura', stage, p) && (stage === 1 || v < calcOf('oni', stage - 1, p)) : v < oni);
    return both(v, kjRunRate(mode, stage, p), ok, `${stageName(stage)} 率${p} ${label}`);
  }))]));
  const ends = [[0, 'でたらめ', v => v < KJ_BLIND], [1, '全部分かる', v => v === 1]];
  table(`ことわざの里の、でたらめの手と 全部分かる手のクリア率。計算（回した率・1ます ${KJ_RUNS}回）`, ['ステージ', '鬼の問題・いのち', ...ends.flatMap(([, name]) => modes.slice(1).map(([, label]) => `${name} ${label}`))], STAGES.map(stage => [...size(stage), ...ends.flatMap(([p, name, fits]) => modes.slice(1).map(([mode, label]) => {
    const ran = kjRunRate(mode, stage, p);
    return both(calcOf(mode, stage, p), ran, fits(ran), `${stageName(stage)} ${name} ${label}`);
  }))]));
}

/* ---------- 入口 ---------- */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parts = { forest, lands, plain, lapOni, oniLands, speed, kj }, names = process.argv.slice(2);
  const unknown = names.filter(name => !Object.prototype.hasOwnProperty.call(parts, name));
  if (unknown.length) {
    process.stderr.write(`知らない名前: ${unknown.join('・')}（使える名前: ${Object.keys(parts).join('・')}）\n`);
    process.exit(2);
  }
  for (const name of names.length ? names : Object.keys(parts)) parts[name]();
  if (stuck.length) say(`\n両方とも 0% か 100% の所（同じを許した） ${stuck.length}件\n${stuck.map(x => `・${x}`).join('\n')}`);
  say(misses.length ? `\n満たしていない線 ${misses.length}件\n${misses.map(x => `✖ ${x}`).join('\n')}` : '\n線は全部みたした');
  process.exitCode = misses.length ? 1 : 0;
}
