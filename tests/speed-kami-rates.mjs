// 素数スピードの「神」と「絶対神」が、どのくらい難しいかの表を出す道具（試験ではない）。
//   node tests/speed-kami-rates.mjs            2つとも
//   node tests/speed-kami-rates.mjs kami       神だけ（zettai で絶対神だけ）
//   node tests/speed-kami-rates.mjs kami 200   1ますの対戦の数を変える（はじめは 1000）
// 作り物の人に、本物の口（speedInit・speedStep・speedCpuPlan）で対戦させて勝率を数える。対戦の進め方は hard-rates.mjs の winRate を借りる。
// 種を決めてあるので、何度回しても同じ表になる。線を1つでも外れたら ✖ を出して終了コード 1。speed-kami.test.js も、ここの型と線を借りる
// 式も数も見ない「決まった順」は、押す順を直に書かず、相手ごとに毎回さがす（bestBlind）。式の割合を変えると、いちばん強い順も変わるため
// さがす所: 小さい方から 6つのキー・4手まで × 当たれば同じ素数をもう1回 × 2こか3こ取られたら（または押し切ったら）「素数だ！」× 1回か2回外したらやめる。17 以上のキーから始める順・5手以上・「とめる」での引き直しは、さがしていない
// 「1こ目を当てに行く」型の順も毎回さがす（全部のキーから 1手か2手）。3手以上の順は、さがしていない
// 「線なし」の型は、数字を見るだけ。ここに無い遊び方と、実機の手ざわりは、この表では分からない
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { winRate, duelStats, quickHand, weightOf } from './hard-rates.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js');
const SPEED = require('../adventure-speed.js');
const DUELS = 1000;

/* ---------- 人の型 ---------- */
// 手は (様子, この数で外した回数, 乱数) → [押すまでのms, 手]。人は、画面に見えない物（相手が考え終わる時刻 readyAt）を使わない
const wait = [Infinity, { type: 'declare' }];
const DECLARE = 'declare', move = p => (p === DECLARE ? { type: 'declare' } : { type: 'tap', p });
const wobble = rng => 0.75 + 0.5 * rng();                                       // 人のばらつき（hard-rates.mjs の人と同じ）
const rightMove = s => { const p = CORE.smallestFactor(s.rem); return move(p === s.rem ? DECLARE : p); };
const remShown = s => SPEED.speedView(s, s.t).rem !== null;                     // 残りの数が画面に出ているか（神で1こ取られた後）
const fromNow = (s, at) => Math.max(0, at - Math.max(s.t, s.freeAt.me));
// 残りの数が見えている時の割り算。速さは、鬼の「H×1.00」の人と同じ
const divide = (s, missed, rng) => quickHand(SPEED.ONI_BASE[s.rival])(s, missed, rng);
// 式ごとに覚えておく事がある型。make は式が出た時に1回だけ動く
const perFormula = make => {
  let id = null, hand = null;
  return (s, missed, rng) => {
    const now = [s.seed, s.rival, s.strength, s.questionNo].join();
    if (now !== id) { id = now; hand = make(s, rng); }
    return hand(s, missed, rng);
  };
};
// 見ぬく人: 式を見て、割れる素数が全部分かる。考える時間も次の手も、相手の k 倍の時間（おてつきなし）
// floor は、最初の手がこの ms より速くならない人（式を読んで見ぬくのに、人ならかかる時間。相手の時間に合わせて速くなるだけの型では、人に無理な速さの相手を見つけられない）
const seer = (k, floor = 0) => perFormula((s0, rng0) => {
  const ready = s0.t + Math.max(floor, Math.max(floor, SPEED.speedThinkMs(s0.rival, s0.kami.kind, s0.strength) * k) * wobble(rng0));
  return (s, missed, rng) => {
    if (remShown(s)) return [SPEED.ONI_BASE[s.rival] * k * weightOf(s.rem) * wobble(rng), rightMove(s)];
    return [Math.max(fromNow(s, ready), s.lastTake ? SPEED.ZETTAI_NEXT[s.rival] * k * wobble(rng) : 0), rightMove(s)];
  };
});
const evenSeer = seer(1);
// 計算する人: 12〜20秒かけて式を数にしてから割る。peek は、待つうちに残りの数が見えたら、すぐ割り始める人
const reckon = peek => perFormula((s0, rng0) => {
  const ready = s0.t + 12000 + 8000 * rng0();
  return (s, missed, rng) => {
    const [ms, act] = divide(s, missed, rng);
    return peek && remShown(s) ? [ms, act] : [Math.max(fromNow(s, ready), s.t >= ready ? ms : 0), act];
  };
});
// 並びを順に押す人。stick は、当たったら同じ素数をもう1度押す。then は、残りの数が見えたら割り算に切りかえる
const press = (listOf, ms, { stick = false, then = null } = {}) => perFormula(s0 => {
  const list = listOf(s0);
  let i = -1;
  return (s, missed, rng) => {
    if (then && remShown(s)) return then(s, missed, rng);
    if (!(stick && i >= 0 && s.lastTake && s.lastTake.who === 'me' && s.lastTake.p === list[i])) i++;
    return i < list.length ? [ms, move(list[i])] : wait;
  };
});
const onKeys = list => s => list.filter(p => s.keys.includes(p));
// 相手が取った直後に押す人
const afterCpu = (low, high, pick) => (s, missed, rng) => (s.lastTake && s.lastTake.who === 'cpu' ? [low + (high - low) * rng(), move(pick(s))] : wait);
// 式の見た目だけで、素数 p で何回割れると言えるか（くくる・二乗の差の わざは使わない）
//   かけ算は2つの数を別々に、くくる式は「2回出てくる数」と「かける数の両方」を見る。二乗の式は、下の1けたから 2 と 5 だけ。くりかえしは見えている数そのまま
const timesIn = (n, p) => (n % p === 0 ? 1 + timesIn(n / p, p) : 0);
const inSight = ({ show, kind }, n, p) => {
  const [a, b, , c] = show.filter(x => x.t === 'num').map(x => timesIn(x.v, p));
  if (kind === 'product') return a + b;
  if (kind === 'bundle') return a + Math.min(b, c);
  if (kind === 'sq1' || kind === 'sqdiff') return p === 3 || n % p ? 0 : p === 2 ? 2 : 1;   // 二乗の差が 2 で割れれば、必ず2回割れる
  return a;
};
// 見れば分かる素数（下の1けた・各位の和）だけは式の見た目で分かって 1.2秒で押し、ほかは待つ。残りが見えたら割る
const glance = list => (s, missed, rng) => {
  if (remShown(s)) return divide(s, missed, rng);
  const p = list.find(k => inSight(s.kami, s.n, k) > s.kami.taken.filter(x => x.p === k).length);
  return p ? [1200 * wobble(rng), move(p)] : wait;
};
// くくる式で「2回出てくる数」だけを割る人（くくらない）
const twiceShown = (s, missed, rng) => {
  if (s.kami.kind !== 'bundle') return wait;
  const x = s.kami.taken.reduce((n, { p }) => (n % p === 0 ? n / p : n), s.kami.show[0].v), p = s.keys.find(k => x % k === 0);
  return p ? [(s.lastTake ? 500 : 900) * (0.8 + 0.4 * rng()), move(p)] : wait;
};
// 同じ人が、わざの分かる人と同じ速さ（相手の k 倍の時間）で動く形。上の人の速さは決まった秒なので、相手より ずっと速い
const twiceAt = k => {
  const pace = seer(k);
  return (s, missed, rng) => { const [, act] = twiceShown(s, missed, rng); return act.type === 'tap' ? [pace(s, missed, rng)[0], act] : wait; };
};
// くりかえしの形だけ見分けて、その形で必ず割れる素数から押し、後は当てずっぽう。残りが見えたら割る
const MARKS = { AAA: [3], ABAB: [], ABBA: [11], AABB: [11], ABCABC: [7, 11, 13], ABABAB: [3, 7, 13] };
const shapeOf = s => {
  const seen = [];
  return s.kami.show.length > 1 ? null : [...String(s.kami.show[0].v)].map(d => 'ABC'[seen.includes(d) ? seen.indexOf(d) : seen.push(d) - 1]).join('');
};
const byShape = s => onKeys([...new Set([...(MARKS[shapeOf(s)] || []), 3, 5, 7, 2])])(s);

/* ---------- 決まった順（式も残りも見ない）を、さがす ---------- */
const PACES = { fast: [700, 500], slow: [1200, 900] };                         // 式が出てから最初の手まで・次の手まで
// order 押す順 ／ stick 当たれば同じ素数をもう1回 ／ after この数だけ取られたら「素数だ！」（0 は言わない・'end' は、順を押し切った後に1回だけ言う） ／ stop この回数外したら、その式はやめる
const blind = ({ order, stick, after, stop }, { pace = 'fast', grace = false } = {}) => perFormula(() => {
  let i = 0, told = 0, again = false, graced = -1, sent = null;
  return (s, missed, rng) => {
    const { taken } = s.kami, last = taken[taken.length - 1];
    if (grace && last && last.who === 'cpu' && graced !== taken.length && s.keys.includes(last.p)) { graced = taken.length; return [120 + 100 * rng(), move(last.p), true]; }   // 見のがしの間に押す
    // 押す前に相手が取って聞き直された時は、まだ押していないキーを とばさない（相手がその素数を取った時は、次へ進む）
    if (sent && sent.missed === missed && last && last.who === 'cpu' && last.p !== order[i - 1]) i--;
    sent = null;
    if (missed >= stop) return wait;
    const ms = PACES[pace][taken.length || missed ? 1 : 0] * (0.8 + 0.4 * rng());
    if (after > 0 && taken.length >= after && told < taken.length) { told = taken.length; return [ms, move(DECLARE)]; }
    if (stick && again && last && last.who === 'me' && last.p === order[i - 1]) { again = false; return [ms, move(last.p)]; }
    if (i >= order.length) return after === 'end' && !told++ ? [ms, move(DECLARE)] : wait;
    again = true; sent = { missed };
    return [ms, move(order[i++])];
  };
});
const orders = (keys, n) => (n === 0 ? [[]] : keys.flatMap(p => orders(keys.filter(k => k !== p), n - 1).map(rest => [p, ...rest])));
const every = (keys, lengths, sticks, afters, stops) => lengths.flatMap(n => orders(keys, n)).flatMap(order => sticks.flatMap(stick => afters.flatMap(after => stops.map(stop => ({ order, stick, after, stop })))));
const SEARCH_SEED = 900001;                                                      // さがす時の種。最後に測る種（1〜）と重ねない（重ねると、たまたま勝った順の勝率が高く出る）
const top = (list, n, scoreOf) => list.map(x => [scoreOf(x), x]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
// 少ない回数（20戦）で全部を比べ、点の差で上の 120 と、勝ち数で上の 60 を残す。押す速さ・見のがしが変わると強い順も変わるので、opts ごとに さがし直す
// 1手だけの順は、ふるいにかけずに全部残す（組み合わせが少なく、見のがしと合わせると強い）
function candidates(rival, strength, opts) {
  const list = every(keysOf(rival).slice(0, 6), [1, 2, 3, 4].filter(n => n <= keysOf(rival).length), [true, false], [0, 2, 3, 'end'], [1, 2, 9]);
  const found = new Map(list.map(x => [x, duelStats(rival, strength, blind(x, opts), 20, SEARCH_SEED)]));
  return [...new Set([...list.filter(x => x.order.length === 1), ...top(list, 120, x => found.get(x).edge), ...top(list, 60, x => found.get(x).won)])];
}
const keysOf = rival => SPEED.speedInit({ mode: 'vs', rival, strength: 'kami', seed: 1 }).keys;   // 本物の対戦に並ぶキー
const ruleText = ({ order, stick, after, stop }) => order.join('→') + (stick ? '・当たれば2度' : '') + (after === 'end' ? '・最後に素数だ' : after ? `・${after}こで素数だ` : '') + (stop < 9 ? `・${stop}回外したらやめる` : '');
// さがす型。listOf(相手, 強さ) は候補の並び、handOf(候補) はその手。measure(相手, 強さ, 回数) → {rate, rule いちばん勝率の高かった順}
const searched = (listOf, handOf, textOf) => ({
  measure(rival, strength, duels) {
    const won = n => x => duelStats(rival, strength, handOf(x), n, SEARCH_SEED + 1000).won;
    const last = top(top(listOf(rival, strength), 20, won(200)), 5, won(1000)).map(x => ({ rate: winRate(rival, strength, handOf(x), duels), rule: textOf(x) }));
    return last.reduce((a, b) => (b.rate > a.rate ? b : a));   // 残った 5つの、いちばん高い数字を出す（1つだけ測ると、低く出ることがある）
  }
});
const searchedBlind = opts => searched((rival, strength) => candidates(rival, strength, opts), x => blind(x, opts), ruleText);

/* ---------- 神で、1こ目を式を見ずに当てに行き、残りの数を見えるようにする人 ---------- */
// order を順に押し（stop 回外したらやめる）、残りが見えたら rest の手に変わる。rest(式が出た時の様子) → 手
const aim = ({ order, stop }, rest) => perFormula(s0 => {
  const then = rest(s0);
  let i = 0;
  return (s, missed, rng) => {
    if (remShown(s)) return then(s, missed, rng);
    return missed < stop && i < order.length ? [PACES.fast[i ? 1 : 0] * (0.8 + 0.4 * rng()), move(order[i++])] : wait;
  };
});
const aims = rival => [{ order: [], stop: 9 }, ...orders(keysOf(rival), 1).map(order => ({ order, stop: 9 })), ...orders(keysOf(rival), 2).flatMap(order => [1, 9].map(stop => ({ order, stop })))];
const aimText = ({ order, stop, cap, seven }) => (order.join('→') || '待つ') + (stop < 9 ? `・${stop}回外したらやめる` : '') + (cap > 0 ? `・${cap === Infinity ? '全部' : `${cap}以下だけ`}素数だ` : '') + (seven ? '・外れたら7' : '');
const dividing = k => s0 => quickHand(SPEED.ONI_BASE[s0.rival] * k);
// わり算をせず、2・3・5 は見た目で押し、どれでもなく cap 以下なら「素数だ！」。seven は、それが外れたら 7 を押す。速さは鬼の人の k 倍
const looking = (k, { cap, seven }) => () => {
  let told = null, tried = null;   // 「素数だ！」と言った残り・7 を押した残り。同じ残りでまた聞かれたら、外れたという事
  return (s, missed, rng) => {
    const ms = SPEED.ONI_BASE[s.rival] * k * weightOf(s.rem) * wobble(rng), p = [2, 3, 5].find(x => s.rem % x === 0);
    if (p) return [ms, move(p === s.rem ? DECLARE : p)];
    if (told === s.rem) { if (!seven || tried === s.rem) return wait; tried = s.rem; return [ms, move(7)]; }
    if (s.rem > cap) return wait;
    told = s.rem;
    return [ms, move(DECLARE)];
  };
};
const lookHand = x => aim(x, looking(1, x));
const lookAims = (rival, strength) => {
  if (!SPEED.UPPER[strength].reveals) return aims(rival).map(x => ({ ...x, cap: 0, seven: false }));   // 残りが見えない絶対神では、見えた後の手は使われない
  const list = aims(rival).flatMap(x => [50, 100, 200, Infinity].flatMap(cap => [false, true].map(seven => ({ ...x, cap, seven }))));
  return top(list, 100, x => duelStats(rival, strength, lookHand(x), 40, SEARCH_SEED).won);
};

/* ---------- 当たり外れの場合分けを全部覚えた人（式は見ない） ---------- */
// 相手に出る式の割合を全部知っていて、取られた素数・自分のおてつき・「相手は小さい素数から取る」事から、残りの見こみを毎回計算し、いちばん当たりやすい手を押す。
// その手の当たる見こみが least に届かない時は待つ。式を見ない人は、これより上手にはほぼ なれない（おてつきの重さや点の差で押し方を変える事と、押す速さを変える事は入っていない）
const chances = {};
function factorChances(rival) {
  if (!chances[rival]) {
    const sum = {};
    for (const f of SPEED.speedFormulas(rival)) sum[f.factors.join()] = (sum[f.factors.join()] || 0) + f.chance;
    chances[rival] = Object.entries(sum).map(([text, chance]) => ({ left: text.split(',').map(Number), chance }));
  }
  return chances[rival];
}
const hits = (left, p) => (p === DECLARE ? left.length === 1 : left.includes(p));
// 1つの出来事（who が取った・自分が外した 'miss'）の後の見こみ
const after = (maybe, who, p) => (who === 'miss' ? maybe.filter(x => !hits(x.left, p)) : maybe.filter(x => x.left.length > 1 && (who === 'cpu' ? x.left[0] === p : x.left.includes(p)))
  .map(x => { const at = x.left.indexOf(p); return { left: x.left.filter((_, i) => i !== at), chance: x.chance }; }));
const memory = least => perFormula(s0 => {
  let maybe = factorChances(s0.rival), read = 0, seenMiss = 0, mine = null;
  return (s, missed, rng) => {
    if (missed > seenMiss) { seenMiss = missed; maybe = after(maybe, 'miss', mine); }
    for (; read < s.kami.taken.length; read++) maybe = after(maybe, s.kami.taken[read].who, s.kami.taken[read].p);
    const all = maybe.reduce((sum, x) => sum + x.chance, 0);
    let best = 0;
    for (const p of [...s.keys, DECLARE]) {
      const chance = maybe.reduce((sum, x) => sum + (hits(x.left, p) ? x.chance : 0), 0) / all;
      if (chance > best + 1e-12) { best = chance; mine = p; }
    }
    return best >= least ? [PACES.fast[s.kami.taken.length || missed ? 1 : 0] * (0.8 + 0.4 * rng()), move(mine)] : wait;
  };
});
const memorizeAll = {
  measure: (rival, strength, duels) => [0.4, 0.5, 0.6, 0.7].map(least => ({ rate: winRate(rival, strength, memory(least), duels), rule: `見こみ${least * 100}%から押す` })).reduce((a, b) => (b.rate > a.rate ? b : a))
};

// 上の人に、先読み（外した後・当てた後の手まで数える）・点の差・見のがしを足した、いちばん強い形
//   cost おてつき1回の重さ（zero は、自分が 0こで減る物が無い時。延長は 0.1） ／ rest 押さずに待つと相手に渡る残りを、1こいくつの損と数えるか
const LEAST = 0.25, WIDTH = 4;                                                   // 見こみがこれより低い手は数えない・1つの所で先を読む手の数
const chanceSum = maybe => maybe.reduce((sum, x) => sum + x.chance, 0);
function bestHand(node, keys, cost, rest, depth) {
  const id = `${cost}/${rest}/${depth}`;
  if (node.best[id]) return node.best[id];
  const all = chanceSum(node.maybe);
  if (!(all > 0)) return [0, null];
  let best = [-rest * node.maybe.reduce((sum, x) => sum + x.chance * x.left.length, 0) / all, null];
  if (depth > 0) {
    const list = [...keys, DECLARE].map(p => [p, chanceSum(node.maybe.filter(x => hits(x.left, p))) / all]).filter(x => x[1] >= LEAST).sort((a, b) => b[1] - a[1]).slice(0, WIDTH);
    for (const [p, chance] of list) {
      const hit = 1 + (p === DECLARE ? 0 : bestHand(nextNode(node, 'me', p), keys, cost, rest, depth - 1)[0]);
      const miss = chance < 1 ? bestHand(nextNode(node, 'miss', p), keys, cost, rest, depth - 1)[0] - cost : 0;
      const value = chance * hit + (1 - chance) * miss;
      if (value > best[0] + 1e-9) best = [value, p];
    }
  }
  return (node.best[id] = best);
}
const newNode = maybe => ({ maybe, best: {}, next: {} });
const nextNode = (node, who, p) => (node.next[who + p] = node.next[who + p] || newNode(after(node.maybe, who, p)));
const roots = {};
const foresee = ({ zero, cost, rest }) => perFormula(s0 => {
  let node = roots[s0.rival] = roots[s0.rival] || newNode(factorChances(s0.rival)), read = 0, seenMiss = 0, mine = null;
  return (s, missed, rng) => {
    if (missed > seenMiss) { seenMiss = missed; node = nextNode(node, 'miss', mine); }
    for (; read < s.kami.taken.length; read++) node = nextNode(node, s.kami.taken[read].who, s.kami.taken[read].p);
    mine = bestHand(node, s.keys, s.overtime ? 0.1 : s.points.me === 0 ? zero : cost, rest, s.rival > 5 ? 4 : 6)[1];
    return mine === null ? wait : [PACES.fast[s.kami.taken.length || missed ? 1 : 0] * (0.8 + 0.4 * rng()), move(mine)];
  };
});
// 相手が取った直後の、見のがしの間に、同じ素数を1回だけ押してみる（外れても罰なし）。自分が休みの間は、間に合わないので押さない
const withGrace = hand => perFormula(() => {
  let used = 0;
  return (s, missed, rng) => {
    const { taken } = s.kami, last = taken[taken.length - 1];
    if (last && last.who === 'cpu' && used !== taken.length && s.freeAt.me <= s.t && s.keys.includes(last.p)) { used = taken.length; return [120 + 100 * rng(), move(last.p), true]; }
    return hand(s, missed, rng);
  };
});
const foresights = () => [1, 1.5, 2, 3].flatMap(zero => [1.5, 2, 3, 4].filter(cost => cost >= zero).flatMap(cost => [0, 0.5, 1].map(rest => ({ zero, cost, rest }))));
const foreseeText = ({ zero, cost, rest }) => `おてつき${zero}／${cost}・残り${rest}`;
const foreseeOnly = searched(foresights, foresee, foreseeText);                  // 同じ人の、見のがしを使わない版
const foreseeAll = searched(foresights, x => withGrace(foresee(x)), foreseeText);

/* ---------- 半分だけ分かる型・わざを知らない型 ---------- */
// 神で、相手の1こ目を待ち、出た残りが 2・3・5 で割れなければ「素数だ！」
const waitAndLook = (s, missed, rng) => {
  if (!remShown(s)) return wait;
  const p = [2, 3, 5].find(k => s.rem % k === 0);
  return [700 * (0.8 + 0.4 * rng()), move(p && p !== s.rem ? p : DECLARE)];
};
const waitAndDivide = k => (s, missed, rng) => (remShown(s) ? quickHand(SPEED.ONI_BASE[s.rival] * k)(s, missed, rng) : wait);
// わざを知らずに、見えている数をそのまま割る。数がそのまま出ない式（35×22 など）では何もしない。残りは頭で追う。鬼では、ふつうに割る人
const plainDivide = (s, missed, rng) => (s.kami && s.kami.show.length > 1 ? wait : divide(s, missed, rng));
// よく出る物を size こだけ、素数の並びごと覚えている。知らない物は押さない
//   look 画面に出る式の文字で覚える人 ／ value 式の値で覚える人。絶対神では値が画面に出ないので、「値で」の行は、式を見たとたんに値が分かるとした時の上限（くりかえしは、式の文字が値そのものなので、どちらも同じ）
//   神では、1こ取られると残りの数が出る。見えた残りを覚えている人は、下の leftovers
const look = f => SPEED.speedShowText(f.show), value = f => String(f.n);
const learned = {};
const memorize = (size, nameOf) => (s, missed, rng) => {
  const id = `${s.rival}/${size}/${nameOf.name}`;
  if (!learned[id]) {
    const sum = {};
    for (const f of SPEED.speedFormulas(s.rival)) sum[nameOf(f)] = (sum[nameOf(f)] || 0) + f.chance;
    learned[id] = new Set(top(Object.keys(sum), size, x => sum[x]));
  }
  return learned[id].has(nameOf({ n: s.n, show: s.kami.show })) ? [(s.lastTake ? 700 : 1200) * (0.8 + 0.4 * rng()), rightMove(s)] : wait;
};
// 神で、1こ取られた後に出る残りの数を、よく出る方から size こだけ、素数の並びごと覚えている人。知っている残りが見えたら、そこから全部取る。知らない残りでは待つ（絶対神では残りが出ないので、何もしない）
//   覚える残りは、いちばん小さい素数を取った後の数（相手は小さい素数から取る）。見てから 1.5秒、次から 1.0秒
const memorizeLeft = size => {
  const known = {};
  const listOf = rival => {
    const sum = {};
    for (const { n, factors, chance } of SPEED.speedFormulas(rival)) if (keysOf(rival).includes(factors[0])) sum[n / factors[0]] = (sum[n / factors[0]] || 0) + chance;
    return new Set(top(Object.keys(sum), size, x => sum[x]));
  };
  return perFormula(s0 => {
    const list = known[s0.rival] = known[s0.rival] || listOf(s0.rival);
    let knows = false, told = 0;
    return (s, missed, rng) => {
      const { rem } = SPEED.speedView(s, s.t);
      if (rem !== null && list.has(String(rem))) knows = true;
      return knows ? [(told++ ? 1000 : 1500) * (0.8 + 0.4 * rng()), rightMove(s)] : wait;
    };
  });
};
// 数字のならび方だけを見て押す人。書に出ている印の素数を順に押し、全部で何こか取られたら「素数だ！」と1回だけ言う。1回外したら、その式はやめる
const LINED = { ABCABC: [[7, 11, 13], 3], ABABAB: [[3, 7, 13], 4], ABAB: [[], 2], ABBA: [[11], 2], AABB: [[11], 2], AAA: [[3], 2] };   // [押す素数, この数だけ取られたら言う]
const linedUp = perFormula(s0 => {
  const [marks, declareAt] = LINED[shapeOf(s0)] || [[], Infinity];
  let i = 0, told = false;
  return (s, missed, rng) => {
    const { taken } = s.kami, ms = (taken.length ? 700 : 1200) * (0.8 + 0.4 * rng());
    if (missed || told) return wait;
    while (i < marks.length && taken.some(x => x.p === marks[i])) i++;
    if (i < marks.length) return [ms, move(marks[i++])];
    if (taken.length < declareAt) return wait;
    told = true;
    return [ms, move(DECLARE)];
  };
});
const sixDigits = perFormula(s0 => {
  const list = shapeOf(s0) && s0.n > 99999 ? [...onKeys([7, 11, 13])(s0), DECLARE] : [];
  let i = 0;
  return (s, missed, rng) => (missed || i >= list.length ? wait : [(i ? 500 : 700) * (0.8 + 0.4 * rng()), move(list[i++])]);
});

// [名前, 手（さがす型は {measure}）, 線]。線は [下, 上] ／ null（線なし）／ 'oni'（同じ手の、鬼での勝率をこえない）／ 'half'（同じ相手の「見ぬく×1.00」の半分をこえない）／ 'grace'（見のがしを使わない同じ人の勝率＋2ポイントをこえない）
// 'grace' の行は、はじめは 0〜5% の線だった。引き直したわけ:
//   この行の役目は「見のがしの間に押すと得をする」抜け道の見張り。でも勝率そのものは、見のがしを使わなくても、直す前（d0311a2）から神の6人目で 5% を少しこえていて（1万戦で 5.4・5.7%）、0〜5% では、抜け道を閉じても外れる
//   使う時と使わない時の差なら、抜け道だけが見える。1000戦の差は、直す前が +4.3〜+24.7 ポイントで 16ます全部が外れ、直した後（40b35db）は +0.8 まで
//   式を見ない人の勝率そのものは、「場合分けを全部覚える（式は見ない）」の 0〜5% と、先読みもする人（式を見ない人の、いちばん強い形）の 0〜8% が見張る
export const TYPES = [
  ['見ぬく×0.85', seer(0.85), [0.85, 1]],
  ['見ぬく×1.00', evenSeer, [0.25, 0.60]],
  ['見ぬく×1.15', seer(1.15), [0, 0.08]],
  ['見ぬく×0.85・最初の手は2.5秒より速くならない', seer(0.85, 2500), [0.70, 1]],
  ['計算する', reckon(false), [0, 0.05]],
  ['左から順', press(s => [...s.keys, ...s.keys, ...s.keys], 700), [0, 0.05]],
  ['左から順・当たれば2度', press(s => [...s.keys, DECLARE], 700, { stick: true }), [0, 0.05]],
  ['印だけ', press(onKeys([7, 11, 13, 3, 37]), 700), [0, 0.05]],
  ['印だけ・当たれば2度', press(onKeys([7, 11, 13, 3, 37]), 700, { stick: true }), [0, 0.05]],
  ['まねる 0.1〜0.2秒', afterCpu(100, 200, s => s.lastTake.p), [0, 0.05]],
  ['まねる 0.5〜0.7秒', afterCpu(500, 700, s => s.lastTake.p), [0, 0.05]],
  ['素数だ！連打', (s, missed, rng) => (s.lastTake ? [300 + 300 * rng(), move(DECLARE)] : wait), [0, 0.05]],
  ['決まった順をさがす', searchedBlind({}), [0, 0.05]],
  ['決まった順をさがす・見のがしも', searchedBlind({ grace: true }), [0, 0.05]],
  ['決まった順をさがす・ゆっくり', searchedBlind({ pace: 'slow' }), [0, 0.05]],
  ['同じ素数を2回→素数だ！', searched(rival => every(keysOf(rival), [1], [true], [2], [1]), x => blind(x), ruleText), [0, 0.05]],
  ['場合分けを全部覚える（式は見ない）', memorizeAll, [0, 0.05]],
  ['場合分けを全部覚える・先読みも使う（式を見ない人の上限・見のがしは使わない）', foreseeOnly, [0, 0.08]],
  ['場合分けを全部覚える・先読みと見のがしも使う', foreseeAll, 'grace'],
  ['1こ目を待って 2・3・5 以外は素数だ！', waitAndLook, [0, 0.05]],
  ['1こ目を当てに行く→割る H×1.00', searched(aims, x => aim(x, dividing(1)), aimText), 'half'],
  ['1こ目を当てに行く→見た目だけ ×1.00', searched(lookAims, lookHand, aimText), [0, 0.10]],
  ['見えている数をそのまま割る', plainDivide, 'oni'],
  ['1こ目を当てに行く→割る H×0.85', searched(aims, x => aim(x, dividing(0.85)), aimText), null],
  ['1こ目を待って割る H×0.85', waitAndDivide(0.85), null],
  ['1こ目を待って割る H×1.00', waitAndDivide(1), null],
  ['よく出る式を10こ、見た目で覚える', memorize(10, look), null],
  ['よく出る式を20こ、見た目で覚える', memorize(20, look), null],
  ['よく出る式を40こ、見た目で覚える', memorize(40, look), null],
  ['よく出る数を10こ、値で覚える（式を見たとたんに値が分かる人・上限）', memorize(10, value), null],
  ['よく出る数を20こ、値で覚える（式を見たとたんに値が分かる人・上限）', memorize(20, value), null],
  ['よく出る数を40こ、値で覚える（式を見たとたんに値が分かる人・上限）', memorize(40, value), null],
  ['神で、出た残りの数を20こ覚える', memorizeLeft(20), null],
  ['神で、出た残りの数を40こ覚える', memorizeLeft(40), null],
  ['数字のならび方だけ見て押す（abcabc→7・11・13 など）', linedUp, null],
  ['6けたなら 7→11→13→素数だ！', sixDigits, null],
  ['計算の間に残りが見えたら割る', reckon(true), null],
  ['左から順→見えたら割る', press(s => s.keys, 700, { then: divide }), null],
  ['3から当てる→割る', press(onKeys([3, 5, 7, 2]), 700, { then: divide }), null],
  ['7から当てる→割る', press(onKeys([7, 3, 5, 2, 11]), 700, { then: divide }), null],
  ['11から当てる→割る', press(onKeys([11, 3, 7, 13, 5, 2]), 700, { then: divide }), null],
  ['形の印から→割る', press(byShape, 900, { then: divide }), null],
  ['くくる式の 2回出てくる数だけ割る・決まった秒（最初 0.9・次 0.5）', twiceShown, null],
  ['くくる式の 2回出てくる数だけ割る ×1.00', twiceAt(1), null],
  ['見た目で 2・5だけ分かる→割る', glance([2, 5]), null],
  ['見た目で 2・3・5だけ分かる→割る', glance([2, 3, 5]), null]
];
// 相手ごとに上が変わる線
const MOVING = {
  oni: { text: '鬼の同じ手をこえない', short: '鬼', top: (rival, strength, hand, duels) => winRate(rival, 'oni', hand, duels) },
  half: { text: '見ぬく×1.00 の半分まで', short: '半分', top: (rival, strength, hand, duels) => winRate(rival, strength, evenSeer, duels) / 2 },
  grace: { text: '見のがしを使わない同じ人 ＋2ポイントまで', short: '使わない人＋2', top: (rival, strength, hand, duels) => foreseeOnly.measure(rival, strength, duels).rate + 0.02 }
};
// 1ますを測る → {rate 勝率, ok 線の中か, line 線の文字, rule さがした順（さがす型だけ）}
export function measure([, hand, line], rival, strength, duels = DUELS) {
  const { rate, rule } = hand.measure ? hand.measure(rival, strength, duels) : { rate: winRate(rival, strength, hand, duels) };
  const moving = MOVING[line], [low, high] = moving ? [0, moving.top(rival, strength, hand, duels)] : line || [0, 1];
  return { rate, rule, ok: rate >= low && rate <= high, line: moving ? `${moving.short} ${pct(high)}` : '' };
}

/* ---------- 出し方 ---------- */
const NAMES = { kami: '神', zettai: '絶対神' };
const say = text => process.stdout.write(text + '\n');
const pct = v => `${(v * 100).toFixed(1)}%`;
const lineText = line => (MOVING[line] ? MOVING[line].text : line ? line.map(v => Math.round(v * 100)).join('〜') + '%' : '線なし');
function show(strength, duels, misses) {
  const rivals = SPEED.RIVALS.map((_, i) => i), rules = [];
  say(`\n### ${NAMES[strength]}の勝率（1ます ${duels}戦）\n\n| 型 | 線 | ${rivals.map(i => `${i + 1}人目`).join(' | ')} |\n|---|---|${rivals.map(() => '---').join('|')}|`);
  for (const type of TYPES) {
    const [name, , line] = type, found = rivals.map(i => measure(type, i, strength, duels));
    found.forEach((x, i) => { if (!x.ok) misses.push(`${NAMES[strength]} ${i + 1}人目 ${name} ${pct(x.rate)}${x.line && `（${x.line}）`}`); });
    say(`| ${name} | ${lineText(line)} | ${found.map(x => pct(x.rate) + (x.line && `（${x.line}）`) + (x.ok ? '' : ' ✖')).join(' | ')} |`);
    if (found[0].rule) rules.push(`- ${name}: ${found.map((x, i) => `${i + 1}人目 ${x.rule}`).join(' ／ ')}`);
  }
  say(`\nさがした中で、いちばん勝率の高かった順（${NAMES[strength]}）\n${rules.join('\n')}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), counts = args.filter(x => /^[1-9]\d*$/.test(x)), wanted = args.filter(x => !counts.includes(x)), misses = [];
  if (counts.length > 1 || wanted.some(name => !Object.prototype.hasOwnProperty.call(NAMES, name))) { say(`使い方: node tests/speed-kami-rates.mjs [${Object.keys(NAMES).join('|')}] [1ますの対戦の数]`); process.exit(2); }
  say(`考える時間の基準ms ${SPEED.KAMI_THINK.join('・')} ／ 絶対神の次の手の基準ms ${SPEED.ZETTAI_NEXT.join('・')}`);
  for (const strength of wanted.length ? wanted : Object.keys(NAMES)) show(strength, counts.length ? Number(counts[0]) : DUELS, misses);
  say(misses.length ? `\n線を外れた所 ${misses.length}件\n${misses.map(x => '✖ ' + x).join('\n')}` : '\n線は全部満たした');
  process.exitCode = misses.length ? 1 : 0;
}
