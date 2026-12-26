'use strict';
// 絵の部品の試験。回し方: node --test tests/art.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const ART = require('../adventure-art.js');
const FX = require('../adventure-fx.js');

const LANDS = ['pf', 'mul', 'dl', 'kj'];
const count = (s, cls) => s.split(`class="${cls}"`).length - 1;

// 実装とは別の数え方（ふるい）で、ちがう素数の個数を出す
const MAX = 3000;
const omega = new Array(MAX + 1).fill(0);
for (let p = 2; p <= MAX; p++) if (omega[p] === 0) for (let k = p; k <= MAX; k += p) omega[k]++;

function checkSvg(s, name) {
  assert.equal(typeof s, 'string', name);
  assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'), `${name}: svg で囲まれていない`);
  assert.match(s, /^<svg viewBox="0 0 \d+ \d+"/, `${name}: viewBox`);
  const stack = [];
  for (const m of s.matchAll(/<(\/?)([a-zA-Z]+)([^<>]*?)(\/?)>/g)) {
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: 閉じタグが合わない`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.equal(stack.length, 0, `${name}: 閉じていないタグ`);
  assert.equal(s.split('<').length, s.split('>').length, `${name}: 山かっこの数`);
  for (const bad of [/<script/i, /\son[a-z]+\s*=/i, /\sid\s*=/i, /http/i, /<style/i, /\sstyle\s*=/i, /NaN|undefined|Infinity|null/]) {
    assert.doesNotMatch(s, bad, `${name}: ${bad}`);
  }
  // CSS で動かす部品に transform 属性があると、CSS を掛けた時に位置が飛ぶ
  assert.doesNotMatch(s, /\stransform=/, `${name}: transform 属性`);
}

test('全部の関数が、閉じた SVG の文字列を返す', () => {
  for (const land of LANDS) {
    for (const mood of ['idle', 'hit', 'happy', 'sad']) {
      checkSvg(ART.boss(land, mood), `boss ${land} ${mood}`);
      for (let n = 1; n <= 40; n++) for (const shadow of [false, true]) for (const kira of [false, true]) {
        checkSvg(ART.creature({ n, land, shadow, kira, mood, showNumber: true }), `creature ${land} ${n} ${mood}`);
      }
    }
    checkSvg(ART.landEmblem(land), `emblem ${land}`);
    checkSvg(ART.landView(land), `view ${land}`);
  }
  for (let i = 1; i <= 8; i++) for (const mood of ['idle', 'happy', 'sad', 'frozen']) checkSvg(ART.rival(i, mood), `rival ${i} ${mood}`);
  for (let i = 1; i <= 6; i++) for (const mood of ['idle', 'happy', 'sleepy', 'trick']) checkSvg(ART.companion(i, mood), `companion ${i} ${mood}`);
  for (const p of [2, 3, 5, 7, 11, 47, 101, 997]) checkSvg(ART.shard(p), `shard ${p}`);
  for (const on of [true, false]) { checkSvg(ART.star(on), 'star'); checkSvg(ART.chest(on), 'chest'); }
  checkSvg(ART.lockIcon(), 'lock');
  checkSvg(ART.stopwatch(), 'stopwatch');
  checkSvg(ART.ticket(), 'ticket');
  for (const r of ['bronze', 'silver', 'gold', 1, 2, 3]) checkSvg(ART.medal(r), `medal ${r}`);
  for (let i = 1; i <= 11; i++) checkSvg(ART.titleBadge(i), `badge ${i}`);
});

test('21節 塔の番人: 大きさ3つ・気持ち4つ・国のボスと枠が同じで、色が重ならない', () => {
  const moods = ['idle', 'hit', 'happy', 'sad'], all = [];
  for (const size of [1, 2, 3]) for (const mood of moods) { const s = ART.guard({ size, mood }); checkSvg(s, `guard ${size} ${mood}`); all.push(s); }
  assert.equal(new Set(all).size, 12);
  for (const s of [ART.guard(), ART.guard({}), ART.guard({ size: 'x', mood: 'zz' })]) checkSvg(s, 'guard 既定');
  assert.equal(ART.guard(), ART.guard({ size: 2, mood: 'idle' }));
  assert.match(ART.guard({ label: '番人' }), /role="img" aria-label="番人"/);
  const boxOf = s => s.match(/viewBox="[^"]+"/)[0], main = s => bodyFill(s);
  for (const land of LANDS) { assert.equal(boxOf(ART.guard()), boxOf(ART.boss(land))); assert.notEqual(main(ART.guard()), main(ART.boss(land)), land); }
});
test('flat:true では、素数と合成数で、体の種類・体の高さ・目の高さの出方が同じ（片方にしか出ない値が無い）', () => {
  const CORE = require('../adventure-core.js'), nums = Array.from({ length: 1600 }, (_, i) => CORE.genOniQuestion(i % 8 + 1, CORE.makeRng(i + 1), { recent: [] }).n);
  const top = Math.max(...nums), isPrime = n => { for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return n > 1; };
  const others = [...new Set(nums.filter(n => !isPrime(n)))].slice(0, 300), primes = [...new Set(nums.filter(isPrime))];
  for (let n = 101; primes.length < 300; n += Math.ceil(top / 3000)) for (let k = n; ; k++) if (isPrime(k)) { if (!primes.includes(k)) primes.push(k); break; }
  primes.length = 300;
  assert.equal(others.length, 300);
  const look = (n, flat) => {
    const s = ART.creature({ n, land: 'pf', hints: false, flat }), d = s.match(/<path d="(M120 (\d+)C[^"]+)"/), v = d[1].match(/-?[\d.]+/g).map(Number);
    return { top: v[1], middle: v[7], eye: Number(s.match(/adv-eye"><[a-z]+ [^>]*?cy="([\d.]+)"/)[1]) };   // middle は、いちばん太い所の高さ（体の種類ごとに決まった値）
  };
  const only = flat => ['top', 'middle', 'eye'].flatMap(key => {
    const [a, b] = [primes, others].map(list => new Set(list.map(n => look(n, flat)[key])));
    return [...[...a].filter(x => !b.has(x)), ...[...b].filter(x => !a.has(x))].map(x => `${key} ${x}`);
  });
  assert.deepEqual(only(true), []);
  for (const cls of ['adv-horn', 'adv-tail', 'adv-spot', 'adv-glow']) assert.equal(count(ART.creature({ n: 30, land: 'pf', flat: true }), cls), 0, cls);
  assert.ok(only(false).length > 0, 'flat の無い絵では分かれる（この確かめが違いを見つけられる事の裏づけ）');
});
test('鬼ハードの鬼: 気持ち4つ・国のボスや番人と枠が同じで、色が重ならない・顔だけの印', () => {
  const all = ['idle', 'hit', 'happy', 'sad'].map(mood => { const s = ART.oni({ mood }); checkSvg(s, `oni ${mood}`); return s; });
  assert.equal(new Set(all).size, 4);
  for (const s of [ART.oni(), ART.oni({}), ART.oni({ mood: 'zz' })]) assert.equal(s, ART.oni({ mood: 'idle' }));
  assert.match(ART.oni({ label: '鬼' }), /role="img" aria-label="鬼"/);
  const boxOf = s => s.match(/viewBox="[^"]+"/)[0];
  for (const other of [ART.guard(), ...LANDS.map(land => ART.boss(land))]) { assert.equal(boxOf(ART.oni()), boxOf(other)); assert.notEqual(bodyFill(ART.oni()), bodyFill(other)); }
  checkSvg(ART.oniMark(), 'oniMark');
  assert.match(ART.oniMark('鬼'), /aria-label="鬼"/);
});
// 体のいちばん大きい面の色（線の無い、はじめの path）
const bodyFill = s => { const body = s.slice(s.indexOf('class="adv-body"')); return (body.match(/<path [^>]*fill="(#[0-9a-f]{6})"/) || [])[1]; };

test('21節 案内の絵: からの外の相棒は、からの下半分と別の絵', () => {
  for (const mood of ['idle', 'happy', 'trick', 'zz']) { const s = ART.hatchling(mood); checkSvg(s, `hatchling ${mood}`); assert.equal(count(s, 'adv-eye'), 2); }
  checkSvg(ART.eggCup('back'), 'cup back'); checkSvg(ART.eggCup('front'), 'cup front');
  assert.notEqual(ART.eggCup('back'), ART.eggCup('front'));
  assert.equal(new Set(LANDS.map(l => ART.landView(l))).size, 4);
});

test('21節 相棒が進化するレベルは、絵の表（COMPANION_FORMS）と決まり（core の companionFormFor）で同じ', () => {
  const CORE = require('../adventure-core.js');
  for (let level = 1; level <= 99; level++) assert.equal(CORE.companionFormFor(level), ART.COMPANION_FORMS.filter(f => f.level <= level).length, `Lv${level}`);
});

test('同じ数なら同じ絵・ちがう数なら別の絵', () => {
  for (const land of LANDS) {
    for (const n of [6, 97, 2310]) assert.equal(ART.creature({ n, land }), ART.creature({ n, land }));
    assert.ok(new Set(Array.from({ length: 12 }, (_, i) => ART.creature({ n: i + 20, land }))).size >= 6, land);
  }
});

test('数の体のひみつ: 2〜3000 の目・つの・しっぽ・もよう', () => {
  for (let n = 2; n <= MAX; n++) {
    const s = ART.creature({ n, land: 'pf' });
    assert.equal(count(s, 'adv-eye'), Math.min(4, omega[n]), `${n} の目`);
    assert.equal(count(s, 'adv-horn'), n % 2 === 0 ? 1 : 0, `${n} のつの`);
    assert.equal(count(s, 'adv-tail'), n % 3 === 0 ? 1 : 0, `${n} のしっぽ`);
    assert.equal(count(s, 'adv-spot'), n % 5 === 0 ? 1 : 0, `${n} のもよう`);
    assert.equal(count(s, 'adv-body'), 1, `${n} の体`);
    const isPrime = omega[n] === 1 && ![2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53].some(p => n !== p && n % p === 0);
    assert.equal(count(s, 'adv-glow'), isPrime ? 1 : 0, `${n} の光`);
    const dark = ART.creature({ n, land: 'pf', shadow: true });
    for (const cls of ['adv-horn', 'adv-tail', 'adv-spot', 'adv-glow']) assert.equal(count(dark, cls), 0, `${n} のかげ ${cls}`);
    assert.equal(count(dark, 'adv-eye'), Math.min(4, omega[n]), `${n} のかげの目`);
  }
});

test('手がかりなし（hints:false）: 印が無く、目はどの数でも2つ。割っていっても変わらない', () => {
  for (let n = 2; n <= MAX; n++) {
    const s = ART.creature({ n, land: 'pf', hints: false });
    assert.equal(count(s, 'adv-eye'), 2, `${n} の目`);
    for (const cls of ['adv-horn', 'adv-tail', 'adv-spot', 'adv-glow']) assert.equal(count(s, cls), 0, `${n} の ${cls}`);
  }
  for (const n of [210, 105, 35, 7]) for (const mood of ['idle', 'hit', 'happy', 'sad']) assert.equal(count(ART.creature({ n, seed: 210, land: 'pf', hints: false, mood }), 'adv-eye'), 2, `${n} ${mood}`);
  assert.equal(count(ART.creature({ n: 1, seed: 210, land: 'pf', hints: false }), 'adv-eye'), 0, '割り終わった形は、とじた目のまま');
});

test('気持ちが変わっても目の数は変わらない', () => {
  for (const n of [7, 12, 30, 210]) for (const mood of ['idle', 'hit', 'happy', 'sad']) {
    assert.equal(count(ART.creature({ n, land: 'pf', mood }), 'adv-eye'), omega[n]);
  }
});

test('ほかの国は1つの国に3種類以上の体がある', () => {
  for (const land of ['mul', 'dl', 'kj']) {
    // 色を抜いて形だけで数える
    const shapes = new Set(Array.from({ length: 24 }, (_, n) => ART.creature({ n: n + 1, land }).replace(/#[0-9a-f]{6}/g, '').replace(/[\d.]+/g, '')));
    assert.ok(shapes.size >= 3, `${land}: ${shapes.size}`);
  }
});

test('体の数字: 欠けない大きさで、地との差が 4.5:1 以上', () => {
  const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const n of [6, 30, 210, 1024, 99991, 100000, 999999]) {
    const s = ART.creature({ n, land: 'pf', showNumber: true });
    const [, size, fill] = s.match(/<text[^>]*font-size="([\d.]+)"[^>]*fill="(#[0-9a-f]{6})">\d+<\/text>/);
    assert.ok(s.includes(`>${n}</text>`));
    assert.ok(Number(size) * 0.62 * String(n).length <= 113, `${n} の幅`);
    const plate = s.match(/<ellipse cx="120" cy="150"[^>]*fill="(#[0-9a-f]{6})"/)[1];
    assert.ok(ratio(fill, plate) >= 4.5, `${n}: ${ratio(fill, plate)}`);
  }
  assert.ok(ratio('#ffffff', '#4a5680') >= 4.5 && ratio('#ffffff', '#38425f') >= 4.5);
  assert.doesNotMatch(ART.creature({ n: 6, land: 'pf' }), /<text/);
});

test('label: 渡した時だけ読み上げの名前になり、危ない字でも壊れない', () => {
  assert.match(ART.creature({ n: 6 }), /aria-hidden="true"/);
  assert.doesNotMatch(ART.creature({ n: 6 }), /role=/);
  const bad = `"><img src=x onerror="a()"> & 'q'`;
  for (const s of [ART.creature({ n: 6, label: bad }), ART.boss('pf', 'idle', bad), ART.rival(1, 'idle', bad), ART.companion(1, 'idle', bad), ART.shard(7, bad), ART.star(true, bad), ART.chest(true, bad), ART.lockIcon(bad), ART.stopwatch(bad), ART.ticket(bad), ART.medal('gold', bad), ART.landEmblem('kj', bad), ART.titleBadge(1, bad)]) {
    assert.ok(s.includes('role="img" aria-label="&quot;&gt;&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;q&#39;"'));
    assert.doesNotMatch(s, /<img|aria-hidden/);
    checkSvg(s.replace(/ aria-label="[^"]*"/, ''), 'label');
  }
});

test('おかしな引数でも例外にせず、既定の絵を返す', () => {
  for (const s of [ART.creature(), ART.creature({ n: 'x', land: 'zz', mood: 'zz' }), ART.creature({ n: -3 }), ART.creature({ n: Infinity }), ART.boss(), ART.rival(99, 'zz'), ART.rival(), ART.companion(0), ART.companion(99), ART.shard(), ART.medal('constructor'), ART.landEmblem(), ART.titleBadge(99)]) checkSvg(s, '既定');
});

test('ライバル8人・相棒6つの姿', () => {
  assert.deepEqual(ART.RIVALS.map(r => r.id), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(new Set(ART.RIVALS.map(r => r.name)).size, 8);
  for (const r of ART.RIVALS) { assert.match(r.name, /^[ぁ-んァ-ヶー]{2,6}$/); assert.ok(r.tagline.length > 0); }
  assert.deepEqual(ART.COMPANION_FORMS.map(c => c.form), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ART.COMPANION_FORMS.map(c => c.level), [1, 4, 10, 18, 28, 40]);   // 20節（20-3）で変わった境目
  assert.equal(new Set(Array.from({ length: 6 }, (_, i) => ART.companion(i + 1))).size, 6);
});

test('hints:false では、割れる数の手がかり（つの・しっぽ・星のもよう）と素数の印（光・丸い体・薄紫）を出さず、目は決まった2つ', () => {
  for (const n of [2, 3, 5, 6, 7, 17, 30, 47, 60, 77, 210]) for (const land of LANDS) {
    const plain = ART.creature({ n, land }), bare = ART.creature({ n, land, hints: false });
    for (const cls of ['adv-horn', 'adv-tail', 'adv-spot', 'adv-glow']) assert.equal(count(bare, cls), 0, `${land} ${n} の ${cls}`);
    assert.equal(count(bare, 'adv-eye'), land === 'pf' ? 2 : count(plain, 'adv-eye'), `${n} の目`);   // ほかの国の目は、もともと数と関係が無い
    assert.equal(ART.creature({ n, land, hints: true }), plain, '書かない時は今までどおり');
    checkSvg(bare, `${n} 手がかりなし`);
    // 手がかりの付く数の生き物（pf）は体を、付かない国の生き物は絵の全部を比べる
    if (land !== 'pf') { assert.equal(bare, plain, `${land} ${n}`); continue; }
    if (omega[n] === 1) assert.notEqual(bodyOf(bare), bodyOf(plain), `${n} は丸い体にしない`);
    else assert.equal(bodyOf(bare), bodyOf(plain), `${n} の体`);
  }
  // 割っていって素数になった時も光らない
  assert.equal(count(ART.creature({ n: 5, seed: 60, hints: false }), 'adv-glow'), 0);
});

test('hints:false の時、素数と素数でない数の絵が、数字の所を除いて見分けられない（素数だけの色・光・形が出ない）', () => {
  // 数字の後ろの白い丸は、けた数で幅が変わるので除く
  const look = o => ART.creature({ land: 'pf', hints: false, ...o }).replace(/<ellipse cx="120" cy="150"[^>]*>/, '');
  const colorsOf = s => s.match(/#[0-9a-f]{6}/g);
  const numbers = Array.from({ length: 299 }, (_, i) => i + 2);
  const isPrime = n => omega[n] === 1 && !numbers.some(d => d < n && n % d === 0);
  const primes = numbers.filter(isPrime), others = numbers.filter(n => !isPrime(n));
  // 同じ子（seed）なら、素数とその2乗（目の数が同じ）で絵が1字も違わない。はじめから素数の子も、割って素数になった子も
  for (const p of primes.filter(n => n * n <= MAX)) for (const seed of [p, p * p, p * 6]) for (const mood of ['idle', 'happy']) {
    assert.equal(look({ n: p, seed, mood }), look({ n: p * p, seed, mood }), `${p} と ${p * p}（seed ${seed}）`);
  }
  // 同じ子なら、どこまで割っても数字のほかは変わらない（目がへると、残りの素数の個数が分かってしまう）
  for (const seed of [210, 60, 2310]) for (const n of numbers.filter(n => seed % n === 0)) assert.equal(look({ n, seed }), look({ n: seed, seed }), `${seed} の子の ${n}`);
  // はじめに出た時も、素数にだけ出る色が無い
  const usual = new Set(others.flatMap(n => colorsOf(look({ n }))));
  for (const p of primes) assert.deepEqual(colorsOf(look({ n: p })).filter(c => !usual.has(c)), [], `${p} だけの色`);
  // 薄紫は、手がかりありの時だけ（この確かめが色を見分けられる事の裏づけ）
  assert.ok(colorsOf(ART.creature({ n: 7, land: 'pf' })).some(c => !usual.has(c)));
});

test('たまご: ひびは3段で、おかしな数でも絵になる', () => {
  const steps = [0, 1, 2].map(k => ART.egg(k));
  assert.equal(new Set(steps).size, 3);
  steps.forEach((s, i) => checkSvg(s, `ひび${i}`));
  assert.equal(ART.egg(), steps[0]);
  assert.equal(ART.egg('x'), steps[0]);
  assert.equal(ART.egg(-1), steps[0]);
  assert.equal(ART.egg(9), steps[2]);
  assert.match(ART.egg(0, 'たまご'), /role="img" aria-label="たまご"/);
});

test('季節の粒: 月ごとの種類', () => {
  const want = ['snow', 'snow', 'sakura', 'sakura', null, 'firefly', 'firefly', 'hanabi', null, 'momiji', 'momiji', 'snow'];
  want.forEach((kind, i) => {
    assert.equal(FX.ambientForDate(new Date(2026, i, 1)), kind, `${i + 1}月1日`);
    assert.equal(FX.ambientForDate(new Date(2026, i + 1, 0, 23, 59)), kind, `${i + 1}月の終わり`);
    assert.equal(FX.ambientForDate(`2026-${String(i + 1).padStart(2, '0')}-01`), kind);
  });
  for (const bad of [null, undefined, '', 'x', new Date(NaN)]) assert.equal(FX.ambientForDate(bad), null);
});

test('演出: 画面が無い所で呼んでも例外を出さない', () => {
  FX.init(null); FX.configure({ motion: 'reduced', volume: 0.4 }); FX.burst('star', 1, 1); FX.ambient('snow'); FX.ambient(null);
  FX.unlockAudio(); FX.sfx('tap'); FX.sfx('constructor'); FX.pause(); FX.resume(); FX.destroy();
  assert.equal(FX.status().audio, 'none');
});

test('かけら: 大きい素数の色も1色にかたよらない', () => {
  const colors = [17, 19, 23, 29, 31, 37, 41, 43, 47].map(p => ART.shard(p).match(/fill="(#[0-9a-f]{6})"/)[1]);
  assert.ok(new Set(colors).size >= 4, colors.join());
});

// 体の形と色だけを抜き出す（最初の3つ＝暗い方・明るい方・輪郭）
function bodyOf(s) {
  const outline = s.match(/<path d="([^"]+)" fill="none" stroke="#[0-9a-f]{6}" stroke-width="3.5"\/>/)[1];
  const at = s.indexOf(`<path d="${outline}"`);
  return s.slice(at).match(/^(?:<path[^>]*>){3}/)[0];
}

test('seed: 割っていっても同じ子で、印だけが取れていく', () => {
  for (const chain of [[60, 30, 15, 5], [2310, 210, 42, 14, 7], [72, 36, 12, 4, 2], [90, 45, 9, 3], [350, 70, 10, 2]]) {
    const seed = chain[0];
    const pics = chain.map(n => ART.creature({ n, seed, land: 'pf' }));
    assert.equal(new Set(pics.map(bodyOf)).size, 1, `${seed} の体`);
    chain.forEach((n, i) => {
      assert.equal(count(pics[i], 'adv-eye'), Math.min(4, omega[n]), `${seed}→${n} の目`);
      for (const [p, cls] of [[2, 'adv-horn'], [3, 'adv-tail'], [5, 'adv-spot']]) {
        const part = s => (s.match(new RegExp(`<g class="${cls}">.*?</g>`)) || [''])[0];
        assert.equal(part(pics[i]) !== '', n % p === 0, `${seed}→${n} の ${cls}`);
        // 残っている間は、つの・しっぽ・もようの形も変わらない
        if (n % p === 0) assert.equal(part(pics[i]), part(pics[0]), `${seed}→${n} の ${cls} の形`);
      }
      assert.equal(count(pics[i], 'adv-glow'), omega[n] === 1 && [2, 3, 5, 7].includes(n) ? 1 : 0, `${seed}→${n} の光`);
      checkSvg(pics[i], `${seed}→${n}`);
    });
    checkSvg(ART.creature({ n: 1, seed, showNumber: true }), `${seed}→1`);
  }
  assert.notEqual(bodyOf(ART.creature({ n: 5, seed: 60 })), bodyOf(ART.creature({ n: 5, seed: 40 })));
  for (const seed of [undefined, null, 0, -1, 'x', NaN]) assert.equal(ART.creature({ n: 30, seed }), ART.creature({ n: 30 }));
});

test('かげ: 形・色・部品の数では素数だと分からない', () => {
  const primes = [], powers = [];
  for (let n = 2; n <= MAX; n++) if (omega[n] === 1) (Array.from({ length: 53 }, (_, i) => i + 2).some(p => p < n && n % p === 0) ? powers : primes).push(n);
  const parts = n => {
    const s = ART.creature({ n, land: 'pf', shadow: true, showNumber: true });
    // きば（あり・なし）は数と関係なく付くので、体の部分だけで比べる
    return { tags: s.match(/<g class="adv-body">.*?<\/g>/)[0].replace(/="[^"]*"/g, ''), fills: [...new Set(s.match(/#[0-9a-f]{6}/g))].sort().join(), outline: bodyOf(s).match(/stroke-width="3.5"/) && bodyOf(s) };
  };
  const a = primes.map(parts), b = powers.map(parts);
  assert.equal(new Set(a.concat(b).map(v => v.tags)).size, 1, '体の部品の並び');
  assert.equal(new Set(a.concat(b).map(v => v.fills)).size, 1, '色');
  const round = bodyOf(ART.creature({ n: 97, land: 'pf' })).match(/d="([^"]+)"/)[1];
  assert.ok(a.every(v => !v.outline.includes(round)), '素数専用の丸い体を使わない');
  assert.ok(new Set(a.map(v => v.outline)).size >= 20, '素数のかげの形がかたよらない');
  const shapesOf = list => new Set(list.map(v => v.outline));
  assert.ok([...shapesOf(b)].filter(o => shapesOf(a).has(o)).length >= b.length / 2, '素数と同じ形の合成数がいる');
});

test('素数の体は藤色の系統: 数字との差 4.5:1 以上・緑でもキラの金でもない', () => {
  const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((x, v, i) => x + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const n of [2, 3, 5, 7, 97, 997]) {
    const [dark, light] = [...bodyOf(ART.creature({ n, land: 'pf' })).matchAll(/fill="(#[0-9a-f]{6})"/g)].map(m => m[1]);
    for (const c of [dark, light]) {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
      assert.ok(b > r && r > g, `${n}: ${c} は青と赤が緑より強い`);
      assert.ok((lum(c) + 0.05) / (lum('#1b2440') + 0.05) >= 4.5, `${n}: 数字との差`);
      assert.ok((lum(c) + 0.05) / (lum('#101830') + 0.05) >= 4.5, `${n}: よるの地との差`);
    }
  }
});
