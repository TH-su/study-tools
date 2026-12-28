// 冒険モードの絵。SVG の文字列を返すだけの純関数（画面に触らない・乱数は数から決める）。
// creature({n, hints: false}) は、割れる数の手がかり（つの・しっぽ・星のもよう）と素数の印（後ろの光・丸い体・薄紫の色）を出さず、目の数も決まった2つにする（目の数は、ちがう素数の個数なので手がかりになる）。egg(ひび 0〜2) は案内のたまご。
// creature({n, flat: true}) は、hints: false に加えて、体の種類と高さ（目の高さも）を数の種類（素数か・素数がいくつか）で変えない。ハードと鬼（森・対戦）の絵に使う。
// bead(label) は、中身を見せない かけら（どの素数でも同じ丸）。裏モードの袋に使う。
// oni({mood, label}) は鬼ハードの相手（枠と気持ちは boss・guard と同じ）。oniMark(label) は鬼の顔だけの小さい印。
// kami({mood, label})・kamiMark(label) は神ハードの神と その印。orb(n, label) は数の入った光の玉（色は shard と同じ決まり）。
// 番号の約束: rival(1〜8)・companion(1〜6)・titleBadge(1〜11) は1始まり。
// 素数スピードの中身と記録はライバルを0〜7で数えるので、画面は rival(i + 1) で呼ぶ（RIVALS[i] はそのまま使える）。
// 同じ絵を何十個並べても衝突しないよう、id（グラデーション・切り抜き・フィルタ）は使わない。
// class を付けた <g> には transform 属性を付けない（画面側が CSS で transform を掛けると属性の方が消えるため）。
(function (root) {
  'use strict';

  const INK = '#1b2440';
  const GOLD = '#e0a100';
  const GOLD_LIGHT = '#ffd95e';
  const CREAM = '#fff6df';
  const WHITE = '#ffffff';
  const CHEEK = '#ff9b94';
  const FONT = "'Hiragino Maru Gothic ProN','Hiragino Kaku Gothic ProN','BIZ UDPGothic','Yu Gothic',sans-serif";
  const LANDS = ['pf', 'mul', 'dl', 'kj'];
  const LAND_COLOR = { pf: '#1f7a4d', mul: '#c2452d', dl: '#2b4a9b', kj: '#9a6a00' };
  // [明るい方, 暗い方]
  const PALETTES = {
    pf: [['#9adbaa', '#55ab78'], ['#b4e08d', '#79b254'], ['#86d4b8', '#409f82'], ['#cde283', '#98b544']],
    mul: [['#f4aa8e', '#cf6146'], ['#ecbb98', '#b9704c'], ['#e2b1a5', '#a8675c'], ['#f6bf7e', '#d07c37']],
    dl: [['#a3bef5', '#5a7cc9'], ['#8fcfee', '#458fba'], ['#b9c2f3', '#6d78c8'], ['#9dd9df', '#4a9ba6']],
    kj: [['#f7dd9b', '#c99a35'], ['#f3c59c', '#c67b45'], ['#eee5c3', '#ab9655'], ['#f0b6b0', '#c06963']]
  };
  const SHADOW = { light: '#4a5680', dark: '#38425f', line: '#9aa6d6', eye: '#ffe27a' };

  /* ---------- 数の下ごしらえ ---------- */
  function toInt(n) {
    const v = Math.floor(Number(n));
    return Number.isFinite(v) && v >= 1 ? Math.min(v, 1e9) : 1;
  }
  function distinctPrimes(n) {
    const out = [];
    let m = n;
    for (let p = 2; p * p <= m; p++) {
      if (m % p === 0) { out.push(p); while (m % p === 0) m /= p; }
    }
    if (m > 1) out.push(m);
    return out;
  }
  function seeded(n, salt) {
    let a = (Math.imul(n, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
  const f = v => String(Math.round(v * 10) / 10);
  const landOf = land => (LANDS.includes(land) ? land : 'pf');
  const indexOf1 = (i, max) => Math.min(max, Math.max(1, Math.floor(Number(i)) || 1));
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /* ---------- 形の部品 ---------- */
  // o: {s:線の色（0で線なし）, w:線の太さ, op:透け具合, dash:点線}
  function paint(fill, o) {
    const q = o || {};
    let a = ` fill="${fill || 'none'}"`;
    if (q.s !== 0) a += ` stroke="${q.s || INK}" stroke-width="${q.w || 3}"`;
    if (q.dash) a += ` stroke-dasharray="${q.dash}"`;
    if (q.op) a += ` opacity="${q.op}"`;
    return a;
  }
  const path = (d, fill, o) => `<path d="${d}"${paint(fill, o)}/>`;
  const circle = (x, y, r, fill, o) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"${paint(fill, o)}/>`;
  const ellipse = (x, y, rx, ry, fill, o) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}"${paint(fill, o)}/>`;
  const rect = (x, y, w, h, r, fill, o) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(r)}"${paint(fill, o)}/>`;
  const line = (d, color, w, op) => path(d, 'none', { s: color || INK, w: w || 3, op });
  // 輪郭つきの太い線（うで・しっぽ）
  const limb = (d, color, w, edge) => line(d, edge || INK, w + 6) + line(d, color, w);
  const group = (cls, inner) => `<g class="${cls}">${inner}</g>`;
  const ground = (x, y, rx) => group('adv-ground', ellipse(x, y, rx, rx * 0.12, INK, { s: 0, op: 0.2 }));
  const text = (x, y, size, str, fill) =>
    `<text x="${f(x)}" y="${f(y + size * 0.36)}" font-size="${f(size)}" font-weight="800" font-family="${FONT}" text-anchor="middle" fill="${fill || INK}">${esc(str)}</text>`;

  // 重なった丸をひとつの雲のように見せる（先に全部の輪郭、あとで中身）
  function puff(list, fill, edge) {
    return list.map(b => circle(b[0], b[1], b[2], fill, { w: 6, s: edge || INK })).join('') +
      list.map(b => circle(b[0], b[1], b[2], fill, { s: 0 })).join('');
  }
  function starPath(x, y, r, inner, points) {
    const k = points || 5;
    let d = '';
    for (let i = 0; i < k * 2; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / k;
      const rr = i % 2 ? r * (inner || 0.5) : r;
      d += (i ? 'L' : 'M') + f(x + Math.cos(a) * rr) + ' ' + f(y + Math.sin(a) * rr);
    }
    return d + 'Z';
  }
  const star = (x, y, r, fill, w) => path(starPath(x, y, r), fill || GOLD_LIGHT, { w: w || 2.5 });
  const glint = (x, y, r, color) => path(starPath(x, y, r, 0.28, 4), color || GOLD_LIGHT, { s: GOLD, w: 1.5 });

  // 左右対称のやわらかい体。edgeTop(dx)・edgeX(y) で、つのやしっぽの付け根を体のふちに合わせる
  function blob(cx, s) {
    const { t, b, w, m, kt, kb } = s;
    const d = `M${f(cx)} ${f(t)}C${f(cx + w * kt)} ${f(t)} ${f(cx + w)} ${f(m - (m - t) * kt)} ${f(cx + w)} ${f(m)}` +
      `C${f(cx + w)} ${f(m + (b - m) * kb)} ${f(cx + w * kb)} ${f(b)} ${f(cx)} ${f(b)}` +
      `C${f(cx - w * kb)} ${f(b)} ${f(cx - w)} ${f(m + (b - m) * kb)} ${f(cx - w)} ${f(m)}` +
      `C${f(cx - w)} ${f(m - (m - t) * kt)} ${f(cx - w * kt)} ${f(t)} ${f(cx)} ${f(t)}Z`;
    const cubic = (p0, p1, p2, p3, u) => {
      const v = 1 - u;
      return v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3;
    };
    const solve = (fx, fy, target, rising) => {
      let lo = 0, hi = 1;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if ((fx(mid) < target) === rising) lo = mid; else hi = mid;
      }
      return fy(lo);
    };
    const tx = u => cubic(0, w * kt, w, w, u);
    const ty = u => cubic(t, t, m - (m - t) * kt, m, u);
    const bx = u => cubic(w, w, w * kb, 0, u);
    const by = u => cubic(m, m + (b - m) * kb, b, b, u);
    return {
      d,
      edgeTop: dx => solve(tx, ty, Math.abs(dx), true),
      edgeX: y => (y < m ? solve(ty, tx, y, true) : solve(by, bx, y, true))
    };
  }
  // 体の塗り: 暗い方で全体、明るい方を少し左上に寄せて重ね、つやを1つ
  function shaded(cx, s, light, dark, edge) {
    const inner = blob(cx - 3, { t: s.t + 3, b: s.b - 11, w: s.w - 7, m: s.m - 4, kt: s.kt, kb: s.kb });
    return path(blob(cx, s).d, dark, { s: 0 }) + path(inner.d, light, { s: 0 }) +
      line(blob(cx, s).d, edge || INK, 3.5);
  }

  /* ---------- 顔 ---------- */
  function eye(e, mood, i, count, o) {
    const { x, y, r } = e;
    const glow = o.glow;
    const pen = glow ? SHADOW.eye : (o.ink || INK);
    const w = Math.max(3, r * 0.28);
    let s;
    if (mood === 'happy' || mood === 'trick' && i === count - 1) {
      s = line(`M${f(x - r)} ${f(y + r * 0.35)}Q${f(x)} ${f(y - r * 1.1)} ${f(x + r)} ${f(y + r * 0.35)}`, pen, w);
    } else if (mood === 'sleepy') {
      s = line(`M${f(x - r)} ${f(y)}Q${f(x)} ${f(y + r * 0.95)} ${f(x + r)} ${f(y)}`, pen, w);
    } else if (mood === 'hit') {
      const k = i < count / 2 ? 1 : -1;
      // まん中の目は左右どちらにも寄せられないので、ぐにゃっとした線にする
      s = i === (count - 1) / 2 ? line(`M${f(x - r)} ${f(y)}q${f(r * 0.33)} ${f(-r * 0.8)} ${f(r * 0.67)} 0t${f(r * 0.67)} 0t${f(r * 0.67)} 0`, pen, w) : line(`M${f(x - k * r * 0.75)} ${f(y - r * 0.7)}L${f(x + k * r * 0.65)} ${f(y)}L${f(x - k * r * 0.75)} ${f(y + r * 0.7)}`, pen, w);
    } else {
      const look = count === 1 ? 0 : (i < count / 2 ? 1 : -1) * r * 0.1;
      const down = mood === 'sad' ? r * 0.26 : r * 0.06;
      const pr = r * (mood === 'frozen' ? 0.3 : 0.6);
      s = glow
        ? circle(x, y, r * 1.45, SHADOW.eye, { s: 0, op: 0.22 }) + circle(x, y, r, SHADOW.eye, { s: 0 })
        : circle(x, y, r, WHITE, { w: 2.5, s: o.ink || INK });
      s += circle(x + look, y + down, pr, glow ? SHADOW.dark : INK, { s: 0 });
      s += circle(x + look - pr * 0.35, y + down - pr * 0.4, pr * 0.34, WHITE, { s: 0 });
      if (mood === 'sad' && i !== (count - 1) / 2) {
        const k = i < count / 2 ? 1 : -1;
        s += line(`M${f(x - r)} ${f(y - r * 1.15 + k * r * 0.35)}L${f(x + r)} ${f(y - r * 1.15 - k * r * 0.35)}`, pen, 3);
      }
    }
    return group('adv-eye', s);
  }
  function mouth(x, y, w, mood, o) {
    const pen = o.glow ? SHADOW.eye : (o.ink || INK);
    let s;
    if (mood === 'happy' || mood === 'trick') {
      s = path(`M${f(x - w)} ${f(y - 2)}Q${f(x)} ${f(y + 1)} ${f(x + w)} ${f(y - 2)}Q${f(x + w * 0.8)} ${f(y + w * 1.05)} ${f(x)} ${f(y + w * 1.05)}Q${f(x - w * 0.8)} ${f(y + w * 1.05)} ${f(x - w)} ${f(y - 2)}Z`, o.glow ? SHADOW.eye : '#a8343f', { s: pen, w: 2.5 });
      if (!o.glow) s += ellipse(x, y + w * 0.72, w * 0.45, w * 0.24, '#ff9b94', { s: 0 });
    } else if (mood === 'hit') {
      s = ellipse(x, y + 3, w * 0.42, w * 0.5, o.glow ? SHADOW.eye : '#a8343f', { s: pen, w: 2.5 });
    } else if (mood === 'sad') {
      s = line(`M${f(x - w * 0.7)} ${f(y + 5)}Q${f(x)} ${f(y - 4)} ${f(x + w * 0.7)} ${f(y + 5)}`, pen, 3);
    } else if (mood === 'sleepy') {
      s = ellipse(x, y + 2, w * 0.3, w * 0.26, o.glow ? SHADOW.eye : '#a8343f', { s: pen, w: 2 });
    } else if (mood === 'frozen') {
      const q = w / 2;
      s = line(`M${f(x - w)} ${f(y + 2)}l${f(q)} -4l${f(q)} 4l${f(q)} -4l${f(q)} 4`, pen, 3);
    } else {
      s = line(`M${f(x - w * 0.8)} ${f(y)}Q${f(x)} ${f(y + w * 0.75)} ${f(x + w * 0.8)} ${f(y)}`, pen, 3);
      if (o.fang) s += path(`M${f(x + w * 0.05)} ${f(y + w * 0.4)}l4.5 7l3.5 -9Z`, WHITE, { w: 2 });
    }
    return group('adv-mouth', s);
  }
  // eyes: [{x,y,r}]、m: {x,y,w}（w=0 なら口は描かない）、cheek: [左右への距離, y, 半径]
  function face(eyes, m, cheek, mood, o) {
    const q = o || {};
    let s = '';
    if (cheek && !q.glow) {
      s += circle(m.x - cheek[0], cheek[1], cheek[2], CHEEK, { s: 0, op: 0.75 }) +
        circle(m.x + cheek[0], cheek[1], cheek[2], CHEEK, { s: 0, op: 0.75 });
    }
    s += eyes.map((e, i) => eye(e, mood, i, eyes.length, q)).join('');
    if (mood === 'sad' && !q.glow && eyes.length) {
      const e = eyes[eyes.length - 1];
      s += path(`M${f(e.x + e.r * 0.9)} ${f(e.y + e.r * 0.6)}q7 9 0 13q-7 -4 0 -13Z`, '#8fd4ff', { w: 2 });
    }
    return m.w ? s + mouth(m.x, m.y, m.w, mood, q) : s;
  }
  const pair = (x, y, gap, r) => [{ x: x - gap, y, r }, { x: x + gap, y, r }];
  // 強そうに見せる まゆ。やられた時は上がり下がりが逆になる
  function brows(x, y, gap, len, mood, color, w) {
    const k = mood === 'sad' || mood === 'hit' || mood === 'frozen' ? -1 : 1;
    return line(`M${f(x - gap - len)} ${f(y - 5 * k)}L${f(x - gap + len)} ${f(y + 5 * k)}`, color || INK, w || 6) +
      line(`M${f(x + gap + len)} ${f(y - 5 * k)}L${f(x + gap - len)} ${f(y + 5 * k)}`, color || INK, w || 6);
  }

  function svg(vb, inner, label) {
    const named = label !== undefined && label !== null && String(label) !== '';
    const a11y = named ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"';
    return `<svg viewBox="0 0 ${vb[0]} ${vb[1]}" fill="none" stroke-linejoin="round" stroke-linecap="round" focusable="false"${a11y}>${inner}</svg>`;
  }

  /* ---------- 生き物 ---------- */
  const CX = 120, FLOOR = 184, C_BOX = [240, 204];

  // ほのかな光。濃い輪を1つ置くとよるの地で茶色い輪に見えるので、うすい丸を何枚も重ねてぼかす
  const halo = (x, y, from, to) => [0, 1, 2, 3, 4, 5].map(i => circle(x, y, to - (to - from) * i / 5, GOLD_LIGHT, { s: 0, op: 0.09 })).join('');
  function kiraAura(cx, cy, r) {
    return group('adv-kira', path(starPath(cx, cy, r, 0.74, 14), GOLD_LIGHT, { s: 0, op: 0.5 }) + halo(cx, cy, r * 0.6, r * 0.86));
  }
  const kiraGlints = () => group('adv-glint', glint(26, 60, 13) + glint(212, 44, 16) + glint(30, 150, 9) + glint(218, 122, 8));

  function pfEyes(count, y, small) {
    if (count === 1) return [{ x: CX, y, r: small ? 17 : 20 }];
    if (count === 2) return pair(CX, y, 23, 15);
    if (count === 3) return [{ x: CX - 34, y: y + 2, r: 13 }, { x: CX, y: y - 5, r: 13 }, { x: CX + 34, y: y + 2, r: 13 }];
    return [{ x: CX - 44, y: y + 5, r: 11.5 }, { x: CX - 15, y: y - 3, r: 11.5 }, { x: CX + 15, y: y - 3, r: 11.5 }, { x: CX + 44, y: y + 5, r: 11.5 }];
  }
  function horns(kind, body) {
    const dx = 32, y = body.edgeTop(dx) + 8;
    return [-1, 1].map(k => {
      const x = CX + k * dx;
      if (kind === 0) {
        return path(`M${f(x - k * 11)} ${f(y)}Q${f(x)} ${f(y - 24)} ${f(x + k * 11)} ${f(y - 38)}Q${f(x + k * 17)} ${f(y - 12)} ${f(x + k * 12)} ${f(y + 6)}Z`, CREAM) +
          line(`M${f(x + k * 2)} ${f(y - 13)}l${f(k * 13)} 2`, GOLD, 3);
      }
      if (kind === 1) {
        return path(`M${f(x - k * 11)} ${f(y)}C${f(x)} ${f(y - 14)} ${f(x + k * 14)} ${f(y - 12)} ${f(x + k * 12)} ${f(y - 36)}C${f(x + k * 34)} ${f(y - 22)} ${f(x + k * 28)} ${f(y + 2)} ${f(x + k * 10)} ${f(y + 8)}Z`, CREAM) +
          line(`M${f(x + k * 11)} ${f(y - 11)}l${f(k * 12)} 7`, GOLD, 3);
      }
      return limb(`M${f(x)} ${f(y)}L${f(x + k * 9)} ${f(y - 22)}`, CREAM, 8) + circle(x + k * 11, y - 28, 9, GOLD_LIGHT);
    }).join('');
  }
  function tail(kind, body, light, dark) {
    const x = CX + body.edgeX(158) - 8, y = 160;
    if (kind === 0) {
      return limb(`M${f(x)} ${y}C${f(x + 22)} ${y + 8} ${f(x + 34)} ${y - 12} ${f(x + 24)} ${y - 24}C${f(x + 16)} ${y - 32} ${f(x + 6)} ${y - 20} ${f(x + 14)} ${y - 13}`, dark, 8);
    }
    if (kind === 1) {
      return limb(`M${f(x)} ${y}Q${f(x + 24)} ${y + 6} ${f(x + 25)} ${y - 18}`, dark, 8) +
        path(`M${f(x + 25)} ${y - 44}L${f(x + 39)} ${y - 18}Q${f(x + 25)} ${y - 25} ${f(x + 11)} ${y - 18}Z`, light);
    }
    return path(`M${f(x)} ${y + 8}C${f(x + 26)} ${y + 14} ${f(x + 44)} ${y - 10} ${f(x + 30)} ${y - 44}C${f(x + 26)} ${y - 26} ${f(x + 8)} ${y - 26} ${f(x)} ${y - 8}Z`, dark) +
      path(`M${f(x + 30)} ${y - 44}C${f(x + 38)} ${y - 27} ${f(x + 37)} ${y - 18} ${f(x + 34)} ${y - 11}Q${f(x + 26)} ${y - 16} ${f(x + 20)} ${y - 27}Q${f(x + 28)} ${y - 32} ${f(x + 30)} ${y - 44}Z`, CREAM, { w: 2.5 });
  }
  function crest(kind, top) {
    const y = top + 3;
    if (kind === 0) {
      return limb(`M${CX} ${f(y)}V${f(y - 13)}`, '#6cc26b', 3) +
        path(`M${CX} ${f(y - 12)}q-22 2 -24 -16q21 -4 24 16Z`, '#6cc26b') + path(`M${CX} ${f(y - 12)}q20 0 20 -18q-19 0 -20 18Z`, '#93d873');
    }
    if (kind === 1) return path(`M${CX - 13} ${f(y + 3)}q0 -18 -8 -20q12 -2 17 7q2 -14 11 -17q-3 11 3 14q5 -4 11 -2q-9 5 -9 18Z`, '#5a9b62');
    if (kind === 2) {
      return limb(`M${CX} ${f(y)}V${f(y - 8)}`, '#6cc26b', 3) +
        [0, 1, 2, 3, 4].map(i => circle(CX + Math.sin(i * 1.2566) * 8, y - 17 - Math.cos(i * 1.2566) * 8, 6, '#ffc2cf', { w: 2.2 })).join('') + circle(CX, y - 17, 5, GOLD_LIGHT, { w: 2 });
    }
    return '';
  }

  // 体の形・色・つのやしっぽの種類は seed（はじめの数）から、目の数と印の有無は今の n から決める。
  // 割っていっても同じ子のまま、印だけが取れていく
  function pfCreature(n, seed, q) {
    const rnd = seeded(seed, 0);
    const primes = distinctPrimes(n);
    const count = q.hints || !primes.length ? Math.min(4, primes.length) : 2;
    const isPrime = primes.length === 1 && primes[0] === n;
    // 体の種類と高さは素数の個数で選び方が変わる。flat の時は、体を見ただけで分けられる数だと分からないよう、1とおりにする
    const seedCount = q.flat ? 2 : distinctPrimes(seed).length;
    // 丸い体は、はじめから素数の生き物だけ。かげ・手がかりなしの時に使うと、形だけで素数だと分かってしまう
    const round = isPrime && n === seed && !q.shadow && q.hints;
    let shape;
    if (round) {
      shape = { t: 48, b: FLOOR, w: 68, m: 116, kt: 0.553, kb: 0.553 };
    } else {
      const wide = { t: 58, b: FLOOR, w: 80, m: 128, kt: 0.6, kb: 0.74 };
      const square = { t: 48, b: FLOOR, w: 70, m: 116, kt: 0.8, kb: 0.8 };
      const dumpling = { t: 50, b: FLOOR, w: 75, m: 130, kt: 0.58, kb: 0.72 };
      const pear = { t: 42, b: FLOOR, w: 73, m: 138, kt: 0.46, kb: 0.72 };
      const egg = { t: 40, b: FLOOR, w: 67, m: 122, kt: 0.62, kb: 0.62 };
      // 目が3つ以上ある時は、横に並べられる幅のある体だけから選ぶ
      shape = Object.assign({}, pick(rnd, seedCount >= 3 ? [wide, square, dumpling] : [wide, square, dumpling, pear, egg]));
      shape.w += Math.floor(rnd() * 5) - 2;
      shape.t += Math.floor(rnd() * 5) - 2;
      if (seedCount <= 1) shape.t = Math.min(shape.t, 48);
    }
    let [light, dark] = pick(rnd, PALETTES.pf);
    const hornKind = Math.floor(rnd() * 3), tailKind = Math.floor(rnd() * 3), crestKind = Math.floor(rnd() * 4);
    const fang = rnd() < 0.35;
    if (round) { light = '#dccdf7'; dark = '#ab93e0'; }
    if (q.kira) { light = '#ffe9a0'; dark = '#eec04a'; }
    if (q.shadow) { light = SHADOW.light; dark = SHADOW.dark; }
    const edge = q.shadow ? SHADOW.line : INK;
    const body = blob(CX, shape);
    const yEye = shape.t + (FLOOR - shape.t) * 0.31;
    const eyes = count ? pfEyes(count, yEye, shape.t > 50) : [];
    const low = count ? Math.max(...eyes.map(e => e.y + e.r)) : yEye + 8;
    const m = { x: CX, y: Math.min(low + 7, 122), w: 11 };

    let s = '';
    if (q.kira) s += kiraAura(CX, 112, 108);
    if (isPrime && !q.shadow && q.hints) {
      s += group('adv-glow', halo(CX, 116, 72, 88));
    }
    s += ground(CX, 193, shape.w * 0.95);
    if (!q.shadow) {
      if (q.hints && n % 3 === 0) s += group('adv-tail', tail(tailKind, body, light, dark));
      if (q.hints && n % 2 === 0) s += group('adv-horn', horns(hornKind, body));
    }
    let b = '';
    if (!q.shadow && !round) b += crest(crestKind, shape.t);
    b += ellipse(CX - 27, FLOOR, 16, 9, dark, { s: edge }) + ellipse(CX + 27, FLOOR, 16, 9, dark, { s: edge });
    if (!round) {
      const hx = body.edgeX(138);
      b += circle(CX - hx - 2, 138, 10, light, { s: edge }) + circle(CX + hx + 2, 138, 10, light, { s: edge });
    }
    b += shaded(CX, shape, light, dark, edge);
    b += ellipse(CX - shape.w * 0.5, body.edgeTop(shape.w * 0.5) + 15, 9, 5, WHITE, { s: 0, op: q.shadow ? 0.18 : 0.6 });
    const digits = String(n);
    const size = Math.min(42, Math.min(112, 2 * body.edgeX(161) - 8) / (0.62 * digits.length));
    const half = Math.max(36, digits.length * size * 0.31 + 9);
    if (!q.shadow) b += ellipse(CX, 150, Math.min(half, body.edgeX(150) - 5), 22, CREAM, { s: 0 });
    s += group('adv-body', b);
    if (q.hints && !q.shadow && n % 5 === 0) {
      const sx = body.edgeX(122) - 12, top = shape.t + 13;
      s += group('adv-spot', star(CX, top, 8.5) + star(CX - 25, body.edgeTop(25) + 13, 6.5, null, 2) + star(CX + 25, body.edgeTop(25) + 13, 6.5, null, 2) +
        star(CX - sx, 124, 8, null, 2) + star(CX + sx, 124, 8, null, 2));
    }
    // 1 は素数で割り切り終わった形。目の数は0なので、とじた目の線だけを描く（adv-eye にしない）
    if (!count) s += group('adv-lid', line(`M${CX - 30} ${f(yEye)}q9 9 18 0M${CX + 12} ${f(yEye)}q9 9 18 0`, q.shadow ? SHADOW.eye : INK, 3.5));
    const cheekX = count >= 4 ? 34 : count === 3 ? 30 : 37;
    s += face(eyes, m, [cheekX, m.y + 1, 7], q.mood, { glow: q.shadow, fang });
    if (q.showNumber) s += group('adv-num', text(CX, 150, size, digits, q.shadow ? WHITE : INK));
    if (q.kira) s += kiraGlints();
    return s;
  }

  // 数の意味を持たない国の生き物。形ごとに体の絵と顔の場所を返す
  const OTHER = {
    mul: [
      function rock(c, rnd) {
        const j = () => rnd() * 10 - 5;
        const p = [[-62, 180], [-76, 132 + j()], [-54, 82 + j()], [-14, 58 + j()], [34, 66 + j()], [68, 104 + j()], [74, 152 + j()], [58, 182]].map(v => [CX + v[0], v[1]]);
        const d = 'M' + p.map(v => f(v[0]) + ' ' + f(v[1])).join('L') + 'Z';
        const top = p.slice(1, 6);
        return {
          body: ellipse(CX - 30, 183, 18, 9, c.dark, { s: c.edge }) + ellipse(CX + 30, 183, 18, 9, c.dark, { s: c.edge }) +
            path(d, c.light, { s: c.edge, w: 3.5 }) +
            path(`M${f(p[5][0])} ${f(p[5][1])}L${f(p[6][0])} ${f(p[6][1])}L${f(p[7][0])} ${f(p[7][1])}L${f(CX + 20)} 182L${f(CX + 44)} 148Z`, c.dark, { s: 0 }) +
            line(`M${f(top[1][0])} ${f(top[1][1])}l14 16l-6 12M${f(p[4][0])} ${f(p[4][1])}l-4 14`, c.dark, 3) + line(d, c.edge, 3.5) +
            (c.shadow ? '' : path(`M${f(p[3][0] - 20)} ${f(p[3][1] + 8)}q-1 -15 -10 -20q13 0 17 10q0 -15 8 -24q5 11 3 23q5 -10 17 -10q-9 8 -9 22q-14 7 -26 -1Z`, '#79b254')),
          y: 112, gap: 22, r: 14
        };
      },
      function mountain(c) {
        const d = `M34 184Q42 176 56 148L96 66Q120 28 144 66L186 148Q198 176 206 184Z`;
        return {
          body: path(d, c.light, { s: 0 }) + path('M138 56Q142 60 144 66L186 148Q198 176 206 184H160Q172 150 156 116Q146 84 138 56Z', c.dark, { s: 0 }) +
            (c.shadow ? '' : path('M84 90L96 66Q120 28 144 66L157 91Q150 101 142 90Q133 104 121 91Q110 106 101 91Q92 101 84 90Z', WHITE)) + line(d, c.edge, 3.5) +
            line('M58 166l9 -14l8 14M168 170l7 -11l7 11', c.dark, 3),
          y: 122, gap: 21, r: 14
        };
      },
      function volcano(c) {
        const d = 'M36 184Q58 160 70 112Q76 82 86 74H154Q164 82 170 112Q182 160 204 184Z';
        return {
          body: (c.shadow ? '' : puff([[106, 44, 13], [128, 36, 17], [146, 48, 11]], '#efe6e2')) +
            path(d, c.light, { s: 0 }) + path('M146 76H154Q164 82 170 112Q182 160 204 184H158Q168 140 146 76Z', c.dark, { s: 0 }) + line(d, c.edge, 3.5) +
            (c.shadow ? '' : path('M84 74Q120 60 156 74Q158 92 148 96Q142 82 134 88V104Q126 112 121 102V90Q108 84 104 98Q92 104 84 74Z', '#ff7a45')),
          y: 126, gap: 22, r: 14
        };
      },
      function golem(c) {
        return {
          body: ellipse(CX - 26, 184, 17, 9, c.dark, { s: c.edge }) + ellipse(CX + 26, 184, 17, 9, c.dark, { s: c.edge }) +
            rect(26, 118, 34, 44, 16, c.dark, { s: c.edge }) + rect(180, 118, 34, 44, 16, c.dark, { s: c.edge }) +
            rect(58, 130, 124, 54, 22, c.dark, { s: c.edge, w: 3.5 }) + rect(50, 66, 140, 74, 30, c.light, { s: c.edge, w: 3.5 }) +
            rect(94, 40, 56, 32, 15, c.dark, { s: c.edge }) + line('M74 78l12 10M166 124l-14 6M96 158l10 10l12 -6', c.edge, 2.5, 0.6),
          y: 96, gap: 24, r: 14
        };
      }
    ],
    dl: [
      function stack(c) {
        const a = c.shadow ? [c.dark, c.light, c.dark] : ['#ffd35c', c.light, '#f28b74'];
        return {
          body: rect(50, 142, 64, 42, 8, a[0], { s: c.edge, w: 3.5 }) + rect(122, 142, 68, 42, 8, a[2], { s: c.edge, w: 3.5 }) +
            rect(44, 76, 152, 68, 12, a[1], { s: c.edge, w: 3.5 }) + rect(180, 82, 10, 56, 5, c.dark, { s: 0 }) +
            path('M84 76L120 34L156 76Z', a[0], { s: c.edge, w: 3.5 }),
          y: 102, gap: 26, r: 14
        };
      },
      function tower(c) {
        const d = 'M66 184V78H56V44H78V58H98V44H142V58H162V44H184V78H174V184Z';
        return {
          body: (c.shadow ? '' : limb('M120 44V14', CREAM, 3) + path('M120 14L148 22L120 32Z', '#f28b74')) +
            path(d, c.light, { s: 0 }) + rect(156, 80, 16, 102, 4, c.dark, { s: 0 }) + line('M66 78H174', c.edge, 3) + line(d, c.edge, 3.5) +
            line('M70 150h18M150 164h20M72 170h12', c.dark, 3) + path('M102 184V168Q120 146 138 168V184Z', c.dark, { s: c.edge }),
          y: 104, gap: 21, r: 14
        };
      },
      function cube(c) {
        return {
          body: ellipse(94, 184, 16, 8, c.dark, { s: c.edge }) + ellipse(140, 184, 16, 8, c.dark, { s: c.edge }) +
            path('M50 80L82 48H198L168 80Z', c.shadow ? c.dark : CREAM, { s: c.edge, w: 3.5 }) + path('M168 80L198 48V150L168 182Z', c.dark, { s: c.edge, w: 3.5 }) +
            rect(48, 78, 122, 105, 8, c.light, { s: c.edge, w: 3.5 }),
          x: 109, y: 114, gap: 24, r: 15
        };
      },
      function gate(c) {
        const d = 'M48 184V104Q48 58 120 58Q192 58 192 104V184H150V166Q150 148 120 148Q90 148 90 166V184Z';
        return {
          body: rect(76, 40, 88, 26, 10, c.shadow ? c.dark : '#ffd35c', { s: c.edge, w: 3.5 }) + path(d, c.light, { s: 0 }) +
            path('M174 76Q192 86 192 104V184H172Z', c.dark, { s: 0 }) + line(d, c.edge, 3.5) + line('M50 164H90M150 164H192', c.edge, 2.5, 0.6),
          y: 102, gap: 25, r: 14
        };
      }
    ],
    kj: [
      function scroll(c) {
        return {
          body: rect(60, 50, 120, 128, 4, c.shadow ? c.light : CREAM, { s: c.edge, w: 3.5 }) + rect(162, 52, 16, 124, 2, c.light, { s: 0 }) +
            (c.shadow ? '' : line('M80 150h54M80 163h36', c.light, 5) + rect(143, 146, 16, 16, 3, '#d9553f', { w: 2 })) +
            rect(44, 36, 152, 24, 12, c.dark, { s: c.edge, w: 3.5 }) + rect(44, 166, 152, 22, 11, c.dark, { s: c.edge, w: 3.5 }) +
            (c.shadow ? '' : circle(44, 48, 8, GOLD_LIGHT) + circle(196, 48, 8, GOLD_LIGHT)),
          y: 94, gap: 24, r: 14
        };
      },
      function lantern(c) {
        const d = 'M84 58H156Q190 84 190 116Q190 150 156 174H84Q50 150 50 116Q50 84 84 58Z';
        return {
          body: limb('M120 44V22', c.shadow ? c.dark : CREAM, 3, c.edge) + rect(82, 40, 76, 20, 6, c.dark, { s: c.edge, w: 3.5 }) + path(d, c.light, { s: 0 }) +
            line('M60 86H180M52 134H188M64 156H176', c.dark, 2.5, 0.8) + line(d, c.edge, 3.5) + rect(86, 172, 68, 14, 5, c.dark, { s: c.edge }) +
            (c.shadow ? '' : circle(120, 20, 6, GOLD_LIGHT, { w: 2.5 })),
          y: 104, gap: 24, r: 14
        };
      },
      function brush(c) {
        return {
          body: ellipse(98, 184, 16, 8, c.dark, { s: c.edge }) + ellipse(142, 184, 16, 8, c.dark, { s: c.edge }) +
            path('M84 78Q80 44 126 10Q122 36 146 48Q160 60 156 78Z', c.shadow ? c.dark : '#3a4568', { s: c.edge, w: 3.5 }) +
            rect(74, 76, 92, 108, 26, c.light, { s: c.edge, w: 3.5 }) + rect(148, 98, 12, 66, 6, c.dark, { s: 0 }) +
            rect(70, 70, 100, 18, 7, c.dark, { s: c.edge }) + limb('M70 134Q50 132 46 112', c.light, 9, c.edge) + limb('M170 134Q190 132 194 112', c.light, 9, c.edge),
          y: 116, gap: 20, r: 14
        };
      },
      function teapot(c) {
        const d = 'M120 66Q186 66 186 126Q186 182 120 182Q54 182 54 126Q54 66 120 66Z';
        return {
          body: line('M66 88Q74 28 120 28Q166 28 174 88', c.edge, 13) + line('M66 88Q74 28 120 28Q166 28 174 88', c.dark, 6) +
            path('M178 130Q204 124 210 88L226 94Q224 152 178 160Z', c.dark, { s: c.edge, w: 3.5 }) +
            path(d, c.light, { s: 0 }) + path('M164 84Q186 98 186 126Q186 176 128 182Q176 158 164 84Z', c.dark, { s: 0 }) + line(d, c.edge, 3.5) +
            path('M84 72Q120 52 156 72Q120 86 84 72Z', c.dark, { s: c.edge }) + circle(120, 56, 8, c.shadow ? c.dark : GOLD_LIGHT, { s: c.edge }),
          y: 114, gap: 24, r: 15
        };
      }
    ]
  };
  function otherCreature(land, seed, q) {
    const rnd = seeded(seed, LANDS.indexOf(land));
    let [light, dark] = pick(rnd, PALETTES[land]);
    if (q.kira) { light = '#ffe9a0'; dark = '#e3b23c'; }
    if (q.shadow) { light = SHADOW.light; dark = SHADOW.dark; }
    const c = { light, dark, edge: q.shadow ? SHADOW.line : INK, shadow: q.shadow };
    // 続きの番号で同じ形が続かないよう、形だけは順ぐりに選ぶ
    const kinds = OTHER[land];
    const a = kinds[seed % kinds.length](c, rnd);
    const x = a.x || CX, fang = rnd() < 0.4;
    let s = q.kira ? kiraAura(CX, 112, 108) : '';
    s += ground(CX, 193, 78) + group('adv-body', a.body);
    s += face(pair(x, a.y, a.gap, a.r), { x, y: a.y + a.r + 7, w: 11 }, [a.gap + a.r + 3, a.y + a.r + 4, 7], q.mood, { glow: q.shadow, fang });
    if (q.kira) s += kiraGlints();
    return s;
  }
  function creature(opts) {
    const o = opts || {};
    const land = landOf(o.land);
    const n = toInt(o.n);
    const seed = Number(o.seed) >= 1 ? toInt(o.seed) : n;
    const q = {
      shadow: !!o.shadow, kira: !!o.kira, showNumber: !!o.showNumber, hints: o.hints !== false && !o.flat, flat: !!o.flat,
      mood: ['idle', 'hit', 'happy', 'sad'].includes(o.mood) ? o.mood : 'idle'
    };
    return svg(C_BOX, land === 'pf' ? pfCreature(n, seed, q) : otherCreature(land, seed, q), o.label);
  }

  /* ---------- ボス ---------- */
  const BOSS_BOX = [300, 262];
  const BOSS = {
    pf(mood) { // 森のいちばん古い木
      const leaf = '#6fbf7f', bark = '#b98a5e', barkDark = '#8f6540';
      return ground(150, 250, 112) +
        group('adv-horn', limb('M96 66Q76 48 78 18M80 42Q62 38 54 22', bark, 9) + limb('M204 66Q224 48 222 18M220 42Q238 38 246 22', bark, 9) +
          circle(78, 16, 8, '#ffc2cf', { w: 2.5 }) + circle(222, 16, 8, '#ffc2cf', { w: 2.5 })) +
        group('adv-body',
          limb('M88 168Q46 172 34 136M44 152Q26 156 18 146', bark, 15) + limb('M212 168Q254 172 266 136M256 152Q274 156 282 146', bark, 15) +
          path('M88 98Q84 180 74 214Q62 238 38 248H262Q238 238 226 214Q216 180 212 98Z', bark, { w: 4 }) +
          path('M196 104Q200 180 210 214Q218 236 236 246H206Q190 220 188 180Z', barkDark, { s: 0 }) +
          line('M108 226q4 -12 0 -20M186 232q-6 -12 -2 -22M150 236v-12', barkDark, 4) +
          puff([[78, 94, 29], [104, 66, 34], [150, 52, 40], [196, 66, 34], [222, 94, 29], [186, 90, 24], [114, 90, 24], [150, 84, 26]], leaf) +
          puffShade([[112, 56, 14], [150, 38, 18], [84, 88, 11]], '#97d99a') +
          circle(198, 84, 8, '#e8604c', { w: 2.5 }) + circle(92, 76, 8, '#e8604c', { w: 2.5 }) + circle(168, 62, 7, '#e8604c', { w: 2.5 })) +
        face(pair(150, 142, 30, 18), { x: 150, y: 190, w: 20 }, [54, 172, 9], mood) + brows(150, 118, 30, 18, mood, '#24563a', 9) +
        path('M150 170Q128 166 114 184Q134 190 150 178Q166 190 186 184Q172 166 150 170Z', '#93d873');
    },
    mul(mood) { // 雪をかぶった岩山
      const l = '#eba385', d = '#c2674a';
      return ground(150, 250, 124) +
        group('adv-body',
          rect(10, 130, 52, 46, 20, l, { w: 4 }) + rect(238, 130, 52, 46, 20, l, { w: 4 }) + rect(4, 172, 60, 54, 24, d, { w: 4 }) + rect(236, 172, 60, 54, 24, d, { w: 4 }) +
          rect(72, 222, 62, 28, 12, d, { w: 4 }) + rect(166, 222, 62, 28, 12, d, { w: 4 }) +
          path('M50 230L62 128L96 72L122 88L150 22L180 84L206 66L240 128L250 230Q150 244 50 230Z', l, { s: 0 }) +
          path('M206 66L240 128L250 230Q214 236 184 237L212 176L196 122Z', d, { s: 0 }) +
          path('M96 72L122 88L150 22L180 84L206 66L220 92Q206 104 198 92Q184 112 170 96Q156 116 142 98Q126 116 114 98Q100 110 82 94Z', WHITE) +
          line('M50 230L62 128L96 72L122 88L150 22L180 84L206 66L240 128L250 230Q150 244 50 230Z', INK, 4) +
          line('M76 208l16 -14l10 10l14 -10M226 196l-14 -8l-6 -16', '#ff8a3d', 5) + line('M22 196l10 8M262 192l10 12', INK, 3, 0.5)) +
        face(pair(150, 142, 34, 18), { x: 150, y: 184, w: 20 }, [60, 172, 9], mood, { fang: true }) + brows(150, 117, 34, 20, mood, INK, 9);
    },
    dl(mood) { // 門が口になったお城。門の開きぐあいで気持ちを見せる
      const l = '#9db8f2', d = '#5a7cc9', roof = '#f28b74';
      const open = mood === 'happy' ? 34 : mood === 'hit' ? 26 : 22;
      const frown = mood === 'sad';
      const gate = frown
        ? path('M108 224V212Q150 178 192 212V224Z', INK, { w: 4 })
        : path(`M108 ${f(220 - open)}H192V${f(228 - open)}Q190 ${f(222 + open * 0.35)} 150 ${f(224 + open * 0.35)}Q110 ${f(222 + open * 0.35)} 108 ${f(228 - open)}Z`, INK, { w: 4 }) +
          [122, 141, 159, 178].map(x => path(`M${x - 7} ${f(221 - open)}h14l-7 11Z`, GOLD_LIGHT, { w: 2 })).join('');
      return ground(150, 250, 126) +
        group('adv-body',
          rect(14, 122, 58, 126, 6, d, { w: 4 }) + rect(228, 122, 58, 126, 6, d, { w: 4 }) +
          path('M6 124L43 70L80 124Z', roof, { w: 4 }) + path('M220 124L257 70L294 124Z', roof, { w: 4 }) +
          rect(32, 146, 22, 30, 10, GOLD_LIGHT) + rect(246, 146, 22, 30, 10, GOLD_LIGHT) +
          limb('M150 58V12', CREAM, 4) + path('M150 12L190 24L150 38Z', GOLD_LIGHT) +
          path('M66 248V104H56V58H86V76H112V58H188V76H214V58H244V104H234V248Z', l, { s: 0 }) + rect(214, 106, 18, 140, 4, d, { s: 0 }) +
          line('M66 104H234', INK, 4) + line('M66 248V104H56V58H86V76H112V58H188V76H214V58H244V104H234V248Z', INK, 4) +
          line('M74 200h18M204 212h22M76 232h14', d, 4)) +
        face(pair(150, 146, 34, 19), { x: 150, y: 174, w: 0 }, [62, 178, 9], mood) +
        group('adv-mouth', gate) + brows(150, 119, 34, 20, mood, INK, 9);
    },
    kj(mood) { // 巻物の大先生
      const gold = '#f7dd9b', dark = '#b9862a';
      const fan = [-52, -26, 0, 26, 52].map(a => {
        const r = (a - 90) * Math.PI / 180;
        return `L${f(260 + Math.cos(r) * 42)} ${f(152 + Math.sin(r) * 42)}`;
      }).join('');
      return ground(150, 250, 112) +
        group('adv-body',
          path('M122 50Q112 20 160 4Q152 20 176 28Q188 38 178 50Z', '#3a4568', { w: 4 }) + rect(126, 38, 48, 14, 6, '#d9553f') +
          limb('M70 150Q36 150 30 182', gold, 15) + limb('M230 176Q260 182 260 156', gold, 13) +
          path(`M260 152${fan}Z`, '#f28b74', { w: 4 }) + line('M260 150V112M260 150L242 116M260 150L278 116', INK, 2.5) +
          rect(66, 70, 168, 164, 4, CREAM, { w: 4 }) + rect(212, 72, 20, 160, 2, '#f1dfae', { s: 0 }) +
          rect(40, 48, 220, 34, 17, dark, { w: 4 }) + rect(40, 218, 220, 32, 16, dark, { w: 4 }) +
          circle(40, 65, 12, GOLD_LIGHT, { w: 3.5 }) + circle(260, 65, 12, GOLD_LIGHT, { w: 3.5 }) + circle(40, 234, 11, GOLD_LIGHT, { w: 3.5 }) + circle(260, 234, 11, GOLD_LIGHT, { w: 3.5 }) +
          rect(196, 184, 24, 24, 4, '#d9553f') + path(starPath(208, 197, 8), CREAM, { s: 0 })) +
        face(pair(150, 128, 32, 18), { x: 150, y: 178, w: 16 }, [56, 156, 9], mood) + brows(150, 101, 32, 20, mood, '#3a4568', 10) +
        path('M150 158Q124 150 96 176Q122 178 150 168Q178 178 204 176Q176 150 150 158Z', '#3a4568');
    }
  };
  // 葉の明るい所。輪郭は付けない
  function puffShade(list, fill) { return list.map(b => circle(b[0], b[1], b[2], fill, { s: 0 })).join(''); }
  function boss(land, mood, label) {
    const m = ['idle', 'hit', 'happy', 'sad'].includes(mood) ? mood : 'idle';
    return svg(BOSS_BOX, BOSS[landOf(land)](m), label);
  }

  /* ---------- 素数スピードのライバル ---------- */
  const RIVALS = [
    { id: 1, name: 'もちた', tagline: 'のんびり かぞえる おもちの子' },
    { id: 2, name: 'カタリン', tagline: 'ゆっくり しっかり あるく かたつむり' },
    { id: 3, name: 'はねすけ', tagline: '2で割るのが だいすきな うさぎ' },
    { id: 4, name: 'ネジロー', tagline: 'カチカチ きそく正しい ロボット' },
    { id: 5, name: 'ホーリン', tagline: '夜の森で 数を読む ふくろう' },
    { id: 6, name: 'コンライ', tagline: 'いなずまの はやさで 走る きつね' },
    { id: 7, name: 'ヨロイド', tagline: 'まちがいを よせつけない よろい' },
    { id: 8, name: 'ソスキング', tagline: 'すべての 素数を知る 王さま' }
  ];
  const RIVAL_ART = [
    m => group('adv-body', path('M100 62Q168 66 174 134Q178 178 100 178Q22 178 26 134Q32 66 100 62Z', '#fffaf0', { w: 3.5 }) +
      path('M160 98Q174 116 172 146Q166 174 112 176Q160 160 160 98Z', '#ead9c0', { s: 0 }) +
      path('M66 72Q58 48 84 50Q100 28 118 48Q146 46 136 72Q100 88 66 72Z', '#93d873') + line('M100 76V52', '#4f9a52', 3)) +
      face(pair(100, 116, 27, 13), { x: 100, y: 136, w: 11 }, [44, 136, 8], m),
    m => group('adv-body', path('M22 176Q18 158 40 156H132Q138 128 136 100H172Q176 176 140 178H30Z', '#f4d9a8', { w: 3.5 }) +
      line('M142 78L134 46M166 78L174 46', INK, 9) + line('M142 78L134 46M166 78L174 46', '#f4d9a8', 4) + circle(134, 44, 7, '#f28b74') + circle(174, 44, 7, '#f28b74') +
      circle(78, 112, 54, '#8fcfee', { w: 3.5 }) + line('M78 112q-10 -10 4 -16q22 0 20 22q-6 26 -34 20q-26 -12 -18 -42q14 -28 44 -22', '#458fba', 7) +
      circle(154, 94, 28, '#f4d9a8', { w: 3.5 })) +
      face(pair(155, 90, 12, 9), { x: 155, y: 105, w: 7 }, [19, 104, 5], m),
    m => group('adv-body', path('M70 78Q46 14 70 8Q92 10 92 72Z', '#fbe3e6', { w: 3.5 }) + path('M130 78Q160 26 140 10Q116 4 108 72Z', '#fbe3e6', { w: 3.5 }) +
      line('M73 24Q76 44 82 62M136 26Q128 44 120 62', CHEEK, 7) + ellipse(74, 180, 22, 9, '#fbe3e6') + ellipse(126, 180, 22, 9, '#fbe3e6') +
      path('M100 126Q142 126 140 164Q136 184 100 184Q64 184 60 164Q58 126 100 126Z', '#fbe3e6', { w: 3.5 }) + ellipse(100, 162, 20, 17, WHITE, { s: 0 }) +
      path('M100 58Q154 58 154 100Q154 138 100 138Q46 138 46 100Q46 58 100 58Z', '#fbe3e6', { w: 3.5 }) +
      path('M62 136Q100 154 138 136L142 148Q100 166 58 148Z', '#e8604c') + path('M60 146l-24 10l6 -22Z', '#e8604c')) +
      face(pair(100, 94, 23, 13), { x: 100, y: 116, w: 10 }, [40, 114, 7], m, { fang: true }),
    m => group('adv-body', limb('M100 42V22', '#bccbe0', 4) + circle(100, 18, 9, '#ffd35c') +
      rect(62, 164, 28, 20, 7, '#6d7f99') + rect(110, 164, 28, 20, 7, '#6d7f99') + limb('M52 142Q30 142 28 122', '#8ea0ba', 10) + limb('M148 142Q170 142 172 122', '#8ea0ba', 10) +
      circle(28, 116, 11, '#ffd35c') + circle(172, 116, 11, '#ffd35c') + rect(54, 122, 92, 48, 12, '#8ea0ba', { w: 3.5 }) +
      path(starPath(100, 146, 17, 0.76, 8), '#ffd35c') + circle(100, 146, 6, '#6d7f99', { w: 2.5 }) +
      rect(26, 70, 18, 28, 7, '#6d7f99') + rect(156, 70, 18, 28, 7, '#6d7f99') + rect(38, 40, 124, 86, 20, '#bccbe0', { w: 3.5 }) + rect(50, 52, 100, 62, 14, '#eaf2fb')) +
      face(pair(100, 78, 24, 13), { x: 100, y: 99, w: 11 }, [40, 100, 7], m),
    m => group('adv-body', path('M44 76Q36 34 52 22Q66 40 88 42H112Q134 40 148 22Q164 34 156 76Z', '#a8794f', { w: 3.5 }) +
      path('M100 36Q162 40 162 116Q162 182 100 182Q38 182 38 116Q38 40 100 36Z', '#b98a5e', { w: 3.5 }) +
      path('M42 104Q22 134 44 164Q58 142 54 108Z', '#8f6540') + path('M158 104Q178 134 156 164Q142 142 146 108Z', '#8f6540') +
      ellipse(100, 146, 35, 33, CREAM, { s: 0 }) + line('M80 136q6 7 12 0M108 136q6 7 12 0M94 152q6 7 12 0', '#b98a5e', 3) +
      circle(72, 84, 30, CREAM, { w: 3.5 }) + circle(128, 84, 30, CREAM, { w: 3.5 }) +
      path('M78 184l-6 8M84 184v9M116 184v9M122 184l6 8', 'none', { s: GOLD, w: 5 })) +
      face(pair(100, 84, 28, 16), { x: 100, y: 118, w: 7 }, null, m) + path('M91 96Q100 90 109 96L100 113Z', GOLD_LIGHT) + brows(100, 58, 29, 15, m, '#6b4728', 6),
    m => group('adv-tail', path('M136 164Q190 170 184 112Q182 92 166 78Q170 108 148 116Q130 128 136 164Z', '#f2984a', { w: 3.5 }) + path('M184 112Q182 92 166 78Q169 94 162 105Q174 104 184 112Z', CREAM)) +
      group('adv-body', path('M50 70L44 14L88 44Z', '#f2984a', { w: 3.5 }) + path('M150 70L156 14L112 44Z', '#f2984a', { w: 3.5 }) + path('M57 48L54 30L69 41Z', INK, { s: 0 }) + path('M143 48L146 30L131 41Z', INK, { s: 0 }) +
      path('M100 116Q136 122 138 180H62Q64 122 100 116Z', '#f2984a', { w: 3.5 }) + path('M100 132Q118 142 116 178H84Q82 142 100 132Z', CREAM, { s: 0 }) + ellipse(80, 182, 19, 9, INK) + ellipse(120, 182, 19, 9, INK) +
      path('M100 40Q160 42 162 84Q156 112 100 138Q44 112 38 84Q40 42 100 40Z', '#f2984a', { w: 3.5 }) +
      path('M42 94Q66 90 84 104L100 112L116 104Q134 90 158 94Q146 116 100 137Q54 116 42 94Z', CREAM, { s: 0 }) +
      path('M106 44L88 64H101L92 82L117 58H104L112 44Z', GOLD_LIGHT, { w: 2.5 })) +
      face(pair(100, 88, 29, 12), { x: 100, y: 116, w: 9 }, null, m, { fang: true }) + brows(100, 68, 32, 12, m, INK, 5) + ellipse(100, 107, 6, 4.5, INK, { s: 0 }),
    m => group('adv-body', path('M46 100Q22 150 30 186H170Q178 150 154 100Z', '#b03a4a', { w: 3.5 }) +
      path('M62 120H138L146 184H54Z', '#7687a5', { w: 3.5 }) + path('M100 128L116 140L100 172L84 140Z', GOLD_LIGHT) +
      ellipse(48, 126, 24, 18, '#93a5c4', { w: 3.5 }) + ellipse(152, 126, 24, 18, '#93a5c4', { w: 3.5 }) +
      path('M96 34Q88 6 128 4Q150 6 152 26Q132 18 112 36Z', '#e8604c', { w: 3.5 }) +
      path('M100 28Q156 30 154 92L142 122H58L46 92Q44 30 100 28Z', '#93a5c4', { w: 3.5 }) + path('M56 68H144V94L134 108H66L56 94Z', '#26314f') +
      line('M100 30V66', '#5c6d8c', 5) + [84, 100, 116].map(x => circle(x, 115, 2.6, INK, { s: 0 })).join('') + circle(56, 58, 4, GOLD_LIGHT, { w: 2 }) + circle(144, 58, 4, GOLD_LIGHT, { w: 2 })) +
      face(pair(100, 84, 21, 10), { x: 100, y: 101, w: 6 }, null, m, { glow: true }),
    m => group('adv-glow', halo(100, 102, 56, 97)) +
      group('adv-body', path('M52 98Q18 140 18 188H182Q182 140 148 98Z', '#6b3f94', { w: 3.5 }) + path('M20 172Q100 192 180 172L182 188H18Z', CREAM) +
      line('M40 180v1M70 184v1M100 185v1M130 184v1M160 180v1', INK, 5) +
      path('M100 112Q136 116 138 178Q100 184 62 178Q64 116 100 112Z', '#8f63ba', { w: 3 }) + star(100, 154, 15) +
      circle(100, 88, 50, '#f7d7b5', { w: 3.5 }) +
      path('M52 94Q48 146 100 152Q152 146 148 94Q136 112 118 108Q100 100 82 108Q64 112 52 94Z', WHITE, { w: 3 }) +
      path('M50 58L42 14L70 34L100 4L130 34L158 14L150 58Q100 44 50 58Z', GOLD_LIGHT, { w: 3.5 }) +
      circle(100, 34, 8, '#e8604c', { w: 2.5 }) + circle(68, 42, 5, '#8fcfee', { w: 2 }) + circle(132, 42, 5, '#8fcfee', { w: 2 })) +
      face(pair(100, 82, 20, 11), { x: 100, y: 119, w: 10 }, [34, 98, 6], m) + brows(100, 65, 21, 11, m, '#c9ced9', 6)
  ];
  function rival(i, mood, label) {
    const k = indexOf1(i, 8);
    const m = ['idle', 'happy', 'sad', 'frozen'].includes(mood) ? mood : 'idle';
    let s = ground(100, 189, 74) + RIVAL_ART[k - 1](m);
    if (m === 'frozen') {
      s += group('adv-ice', path('M8 194L3 90L20 22L74 3H138L184 22L197 92L192 194Z', '#bfe8ff', { s: '#5aa9d6', w: 3, op: 0.5 }) +
        line('M36 60L60 36M30 96L78 44M150 172L176 142', WHITE, 6, 0.85) +
        path('M12 194l13 -30l13 30ZM52 195l10 -18l12 18ZM122 195l12 -20l10 20ZM158 194l14 -34l14 34Z', '#e4f6ff', { s: '#5aa9d6', w: 2.5 }));
    }
    return svg([200, 200], s, label);
  }

  /* ---------- 相棒 ---------- */
  const COMPANION_FORMS = [
    { form: 1, name: 'ほしの たまご', level: 1 },
    { form: 2, name: 'ほしの ひな', level: 4 },
    { form: 3, name: 'ほしの こ', level: 10 },
    { form: 4, name: 'そらの こ', level: 18 },
    { form: 5, name: 'そらの つばさ', level: 28 },
    { form: 6, name: 'ほしぞらの ぬし', level: 40 }
  ];
  // どの姿にも、水色の体・ひたいの星・耳のひれ・星のついたしっぽ、を残して同じ子だと分かるようにする
  const PAL = { l: '#92dfe6', d: '#4fb0bf', belly: '#fff3cf', fin: '#ff9d7a', shell: '#fff6df', shellDot: '#ffc36b' };
  const PCX = 120;
  function wing(k, x, y, span, lift, fill) {
    const X = v => f(x + k * span * v), Y = v => f(y - lift * v);
    return path(`M${X(0)} ${Y(0)}C${X(0.15)} ${Y(0.8)} ${X(0.55)} ${Y(1.15)} ${X(1)} ${Y(1)}Q${X(1.05)} ${Y(0.6)} ${X(0.86)} ${Y(0.42)}Q${X(0.86)} ${Y(0.14)} ${X(0.62)} ${Y(0.1)}Q${X(0.55)} ${Y(-0.16)} ${X(0.3)} ${Y(-0.12)}Q${X(0.12)} ${Y(-0.26)} ${X(0)} ${Y(-0.2)}Z`, fill) +
      line(`M${X(0.86)} ${Y(0.42)}Q${X(0.6)} ${Y(0.62)} ${X(0.34)} ${Y(0.42)}M${X(0.62)} ${Y(0.1)}Q${X(0.46)} ${Y(0.32)} ${X(0.24)} ${Y(0.22)}`, INK, 2.5, 0.55);
  }
  function ears(y, w, size) {
    return [-1, 1].map(k => {
      const x = PCX + k * (w - 5);
      return path(`M${f(x)} ${f(y - 9)}Q${f(x + k * size * 0.7)} ${f(y - size)} ${f(x + k * size * 1.1)} ${f(y - size * 0.75)}Q${f(x + k * size * 0.85)} ${f(y - size * 0.35)} ${f(x + k * size)} ${f(y - size * 0.05)}Q${f(x + k * size * 0.7)} ${f(y + 4)} ${f(x)} ${f(y + 9)}Z`, PAL.fin);
    }).join('');
  }
  function eggSpots() {
    return circle(82, 128, 11, PAL.shellDot, { s: 0 }) + circle(156, 112, 9, PAL.shellDot, { s: 0 }) + circle(96, 172, 8, PAL.shellDot, { s: 0 }) + circle(152, 170, 12, PAL.shellDot, { s: 0 });
  }
  function eggShell() {
    const s = { t: 46, b: 206, w: 63, m: 136, kt: 0.52, kb: 0.62 };
    return group('adv-body', path(blob(PCX, s).d, '#ecd9ae', { s: 0 }) + path(blob(PCX - 4, { t: 50, b: 194, w: 55, m: 131, kt: 0.52, kb: 0.62 }).d, PAL.shell, { s: 0 }) +
      eggSpots() + line(blob(PCX, s).d, INK, 3.5) + star(PCX, 82, 17) + ellipse(88, 88, 6, 13, WHITE, { s: 0, op: 0.9 }));
  }
  // はじめての案内のたまご。cracks は 0 ひびなし・1 左から半分・2 端から端まで（顔がのぞく所と同じ高さ）
  function egg(cracks, label) {
    const k = Math.max(0, Math.min(2, Math.floor(Number(cracks)) || 0));
    const lines = ['', 'M62 140L76 128L86 143L100 126L112 140', 'M62 140L76 128L86 143L100 126L112 140L126 124L138 141L152 126L164 142L176 134M100 126L96 108L106 98M138 141L144 160L134 172'][k];
    return svg([240, 226], ground(PCX, 214, 58) + eggShell() + (k ? group('adv-crack', line(lines, INK, 3.5)) : ''), label);
  }
  function companionEgg(mood) {
    let x = eggShell();
    if (mood === 'idle') {
      x += line('M66 146l12 -9l10 11l13 -10', '#b99a5a', 3);
    } else {
      // つつかれた時・ねむい時だけ、からの すき間から顔がのぞく
      x += group('adv-peek', path('M70 122L84 114L96 122L108 113L120 121L133 113L145 122L157 114L170 122L168 152L156 160L144 152L132 161L120 153L108 161L96 152L84 160L72 152Z', PAL.d)) +
        face(pair(PCX, 134, 20, 10), { x: PCX, y: 144, w: 7 }, [33, 144, 5], mood);
    }
    return x;
  }
  function companionChick(mood) {
    const s = { t: 60, b: 190, w: 56, m: 122, kt: 0.6, kb: 0.6 };
    return ears(116, 56, 24) +
      (mood === 'trick' ? limb('M70 146Q48 134 46 112', PAL.l, 10) + limb('M170 146Q192 134 194 112', PAL.l, 10) : circle(64, 150, 10, PAL.l) + circle(176, 150, 10, PAL.l)) +
      group('adv-body', shaded(PCX, s, PAL.l, PAL.d) +
        path('M74 86Q76 40 120 38Q164 40 166 86L152 78L138 90L122 79L106 90L90 78Z', PAL.shell, { w: 3.5 }) + circle(98, 60, 7, PAL.shellDot, { s: 0 }) + star(126, 60, 13) +
        path('M58 152L74 164L90 151L106 164L121 151L136 164L151 151L167 164L182 152Q184 208 120 208Q56 208 58 152Z', PAL.shell, { w: 3.5 }) +
        circle(88, 184, 9, PAL.shellDot, { s: 0 }) + circle(150, 186, 10, PAL.shellDot, { s: 0 })) +
      face(pair(PCX, 116, 23, 14), { x: PCX, y: 136, w: 10 }, [40, 135, 7], mood);
  }
  const GROWN = {
    3: { head: [66, 146, 54], body: [126, 206, 36], ear: 26, eye: 14, tail: 30 },
    4: { head: [54, 134, 52], body: [116, 206, 40], ear: 28, eye: 14, tail: 36, wing: [46, 40] },
    5: { head: [42, 116, 46], body: [98, 206, 43], ear: 32, eye: 13, tail: 42, wing: [70, 66], horn: 22 },
    6: { head: [40, 108, 43], body: [90, 206, 47], ear: 34, eye: 12, tail: 46, wing: [80, 84], horn: 30, mane: true }
  };
  function companionGrown(form, mood) {
    const g = GROWN[form];
    const [ht, hb, hw] = g.head, [bt, bb, bw] = g.body;
    const hy = (ht + hb) / 2;
    const head = { t: ht, b: hb, w: hw, m: hy + 3, kt: 0.6, kb: 0.6 };
    const trunk = { t: bt, b: bb, w: bw, m: bb - 34, kt: 0.5, kb: 0.66 };
    const shoulder = hb + 14;
    let s = '';
    if (form === 6) {
      s += group('adv-glow', halo(PCX, 116, 60, 108) +
        [[22, 176, 7], [218, 176, 7], [40, 26, 8], [200, 26, 8]].map(v => glint(v[0], v[1], v[2])).join(''));
    }
    if (g.wing) {
      s += group('adv-wing', [-1, 1].map(k => wing(k, PCX + k * (bw - 14), shoulder + 14, g.wing[0], g.wing[1], form === 6 ? '#fff0b8' : '#d3f3f4')).join(''));
    }
    const tx = PCX + bw - 8;
    s += group('adv-tail', limb(`M${f(tx)} ${bb - 16}Q${f(tx + g.tail)} ${bb - 8} ${f(tx + g.tail)} ${bb - 34}`, PAL.d, 10) + star(tx + g.tail, bb - 42, form >= 5 ? 16 : 13));
    let b = ellipse(PCX - bw * 0.55, bb, bw * 0.42, 9, PAL.d) + ellipse(PCX + bw * 0.55, bb, bw * 0.42, 9, PAL.d) + shaded(PCX, trunk, PAL.l, PAL.d) +
      ellipse(PCX, bb - 32, bw * 0.6, 25, PAL.belly, { s: 0 }) + line(`M${f(PCX - bw * 0.38)} ${bb - 34}h${f(bw * 0.76)}M${f(PCX - bw * 0.32)} ${bb - 22}h${f(bw * 0.64)}`, '#ecd9a0', 3);
    const armY = shoulder + 14;
    b += limb(`M${f(PCX - bw + 5)} ${armY}q-10 12 2 22`, PAL.l, 9);
    b += mood === 'trick' ? limb(`M${f(PCX + bw - 5)} ${armY}q22 -4 24 -30`, PAL.l, 9) : limb(`M${f(PCX + bw - 5)} ${armY}q10 12 -2 22`, PAL.l, 9);
    if (g.mane) b += puff([[PCX - 34, hb - 6, 15], [PCX - 18, hb + 8, 16], [PCX, hb + 14, 17], [PCX + 18, hb + 8, 16], [PCX + 34, hb - 6, 15]], CREAM);
    if (g.horn) {
      b += [-1, 1].map(k => {
        const x = PCX + k * 22, y = ht + 8;
        return path(`M${f(x - k * 8)} ${f(y)}Q${f(x + k * 2)} ${f(y - g.horn * 0.7)} ${f(x + k * 12)} ${f(y - g.horn)}Q${f(x + k * 16)} ${f(y - g.horn * 0.3)} ${f(x + k * 10)} ${f(y + 6)}Z`, GOLD_LIGHT);
      }).join('');
    }
    b += ears(hy, hw, g.ear) + shaded(PCX, head, PAL.l, PAL.d);
    if (form === 4 || form === 5) {
      b += path(`M${PCX - 36} ${hb - 3}Q${PCX} ${hb + 12} ${PCX + 36} ${hb - 3}L${PCX + 39} ${hb + 8}Q${PCX} ${hb + 24} ${PCX - 39} ${hb + 8}Z`, '#e8604c') +
        path(`M${PCX - 24} ${hb + 13}l-10 24l17 -6l3 -15Z`, '#e8604c');
    }
    b += star(PCX, ht + 13, form === 6 ? 13 : 11);
    s += group('adv-body', b);
    const ey = hy + 4;
    return s + face(pair(PCX, ey, hw * 0.45, g.eye), { x: PCX, y: ey + g.eye + 6, w: 9 }, [hw * 0.72, ey + g.eye + 3, 6], mood);
  }
  function companion(form, mood, label) {
    const k = indexOf1(form, 6);
    const m = ['idle', 'happy', 'sleepy', 'trick'].includes(mood) ? mood : 'idle';
    let s = ground(PCX, 214, k === 1 ? 58 : 52 + k * 5);
    s += k === 1 ? companionEgg(m) : k === 2 ? companionChick(m) : companionGrown(k, m);
    if (m === 'trick') s += group('adv-glint', glint(30, 96, 11) + glint(206, 62, 13) + glint(62, 34, 9));
    if (m === 'sleepy') s += group('adv-zzz', line('M202 30h15l-15 17h15', '#6f8fd6', 5) + line('M221 8h11l-11 13h11', '#6f8fd6', 4));
    return svg([240, 226], s, label);
  }

  // 案内で からから跳ねだす子。からは頭に のった小さい1まいだけで、体は全部見える（companion(1) は ふだんの「からに くるまった姿」）
  function hatchling(mood, label) {
    const m = ['idle', 'happy', 'trick'].includes(mood) ? mood : 'happy';
    const s = { t: 58, b: 182, w: 56, m: 118, kt: 0.6, kb: 0.62 };
    return svg([240, 226], group('adv-tail', limb('M166 164Q196 170 200 146', PAL.d, 11) + star(200, 142, 12)) +
      group('adv-feet', ellipse(96, 184, 18, 13, PAL.d) + ellipse(144, 184, 18, 13, PAL.d)) +
      ears(112, 56, 24) + limb('M72 136Q46 122 40 96', PAL.l, 11) + limb('M168 136Q194 122 200 96', PAL.l, 11) +
      group('adv-body', shaded(PCX, s, PAL.l, PAL.d) + ellipse(PCX, 158, 32, 20, CREAM, { s: 0 }) +
        path('M88 74Q90 38 120 36Q150 38 152 74L140 67L130 77L119 68L108 77L98 67Z', PAL.shell, { w: 3.5 }) + star(120, 56, 10)) +
      face(pair(PCX, 108, 23, 14), { x: PCX, y: 128, w: 12 }, [40, 128, 7], m), label);
  }
  // われた からの下半分。後ろのふち（back）と前（front）に分け、間に相棒をはさめる
  function eggCup(part, label) {
    const edge = 'L74 158L88 142L104 160L120 143L136 161L152 143L166 158L183 142';
    return svg([240, 226], part === 'back'
      ? ground(PCX, 214, 60) + path('M57 144Q120 118 183 144Q176 166 120 168Q64 166 57 144Z', '#d9c08a', { w: 3.5 })
      : path(`M57 142${edge}Q188 206 120 206Q52 206 57 142Z`, PAL.shell, { s: 0 }) + circle(86, 184, 9, PAL.shellDot, { s: 0 }) + circle(150, 188, 11, PAL.shellDot, { s: 0 }) + circle(124, 172, 6, PAL.shellDot, { s: 0 }) +
        line(`M57 142${edge}Q188 206 120 206Q52 206 57 142Z`, INK, 3.5), label);
  }

  /* ---------- むげんの塔の番人 ---------- */
  // 塔の石と真ちゅうで できた守り手。国のボスと同じ大きさの枠・同じ気持ちなので、そのまま置きかえて使える。
  // size は りっぱさ 1〜3（既定 2）。上の階の番人ほど、かざりが増える: 1 かぶとと盾・2 羽かざりと肩当て・3 かんむりと肩当てと かぎの杖の光
  function guard(opts) {
    const o = opts || {}, k = o.size === undefined ? 2 : indexOf1(o.size, 3);
    const mood = ['idle', 'hit', 'happy', 'sad'].includes(o.mood) ? o.mood : 'idle';
    const stone = '#a9a3c9', deep = '#6f688f', brass = '#f0bf55', brassDeep = '#b8842a', plume = '#d85f8c';
    const block = (x, y, w, h, r) => rect(x, y, w, h, r, stone, { w: 4 }) + rect(x + w * 0.62, y + 4, w * 0.38 - 4, h - 8, Math.max(2, r - 4), deep, { s: 0, op: 0.55 });
    let s = ground(150, 250, 122);
    if (k === 3) s += group('adv-glow', halo(258, 44, 20, 42));
    // かぎの形の杖
    s += limb('M258 236V70', brass, 8) + circle(258, 44, 20, brass, { w: 4 }) + circle(258, 44, 8, '#2f2a4a', { w: 3 }) + path('M262 84h20v12h-8v8h-12Z', brass);
    if (k === 2) s += group('adv-horn', path('M150 34Q132 6 158 2Q196 0 206 34Q190 24 178 34Q170 26 160 38Z', plume, { w: 4 }));
    let b = block(78, 222, 62, 28, 9) + block(160, 222, 62, 28, 9) + block(232, 132, 44, 50, 16);
    b += path('M64 128Q64 92 100 90H200Q236 92 236 128L228 230Q150 242 72 230Z', stone, { s: 0 }) + path('M212 92Q236 98 236 128L228 230Q210 234 190 236Q206 190 206 150Z', deep, { s: 0, op: 0.55 }) +
      line('M74 204H226M112 204V234M186 204V236M150 204V218M70 182H92M208 182H231', deep, 4) + line('M64 128Q64 92 100 90H200Q236 92 236 128L228 230Q150 242 72 230Z', INK, 4);
    if (k >= 2) b += path('M44 122Q48 90 88 92Q92 116 78 130Q58 136 44 122Z', brass, { w: 4 }) + path('M256 122Q252 90 212 92Q208 116 222 130Q242 136 256 122Z', brass, { w: 4 });
    // かぶと。まびさしの金の帯と、おでこの塔の印
    b += path('M88 112Q82 34 150 30Q218 34 212 112L196 104Q150 92 104 104Z', '#8f9ab6', { w: 4 }) + path('M192 48Q212 66 210 108L196 103Q198 70 182 42Z', '#66708e', { s: 0 }) +
      path('M86 108Q150 84 214 108V122Q150 98 86 122Z', brass, { w: 4 }) + circle(98, 112, 3.5, brassDeep, { s: 0 }) + circle(202, 112, 3.5, brassDeep, { s: 0 }) +
      path('M136 82V60H130V50H139V55H146V50H154V55H161V50H170V60H164V82Z', brass, { w: 3 }) + line('M112 74q4 -20 18 -28', WHITE, 5, 0.6);
    if (k === 3) b += path('M112 38L106 12L128 26L150 6L172 26L194 12L188 38Q150 26 112 38Z', brass, { w: 4 }) + circle(150, 24, 5, plume, { w: 2.5 });
    s += group('adv-body', b);
    s += face(pair(150, 144, 32, 18), { x: 150, y: 182, w: 18 }, [58, 174, 9], mood) + brows(150, 124, 32, 18, mood, '#4a4468', 8);
    // 前に構えた盾
    s += group('adv-shield', path('M12 142Q44 146 56 132Q68 146 100 142Q104 206 56 236Q8 206 12 142Z', brass, { w: 4 }) + path('M23 153Q44 154 56 145Q68 154 89 153Q90 198 56 221Q22 198 23 153Z', '#5b4f8c', { w: 3 }) + star(56, 180, 18));
    return svg(BOSS_BOX, s, o.label);
  }

  /* ---------- 鬼ハードの鬼 ---------- */
  // 国のボス・塔の番人と同じ大きさの枠・同じ気持ち。つのと金棒を持つ、赤い体の相手
  function oni(opts) {
    const o = opts || {}, mood = ['idle', 'hit', 'happy', 'sad'].includes(o.mood) ? o.mood : 'idle';
    const skin = '#e4483c', deep = '#a92330', hair = '#2c2348', horn = '#ffe9a0', iron = '#6b7290', ironDark = '#454b66';
    const spike = (x, y, v) => path(`M${x} ${y - 7}L${x + v * 11} ${y}L${x} ${y + 7}Z`, '#d6dcec', { w: 2.5 });
    let s = ground(150, 250, 122);
    // かついだ金棒
    s += limb('M244 214L262 150', hair, 8) + spike(243, 66, -1) + spike(246, 100, -1) + spike(287, 66, 1) + spike(285, 100, 1) +
      path('M246 34Q268 22 291 34L284 136Q268 144 252 136Z', iron, { w: 4 }) + path('M274 29Q284 30 291 34L284 136Q278 139 272 140Z', ironDark, { s: 0 }) +
      circle(260, 62, 5, '#d6dcec', { w: 2.5 }) + circle(262, 92, 5, '#d6dcec', { w: 2.5 }) + circle(263, 120, 5, '#d6dcec', { w: 2.5 });
    s += group('adv-horn', path('M84 78Q62 46 76 6Q92 34 122 52Z', horn, { w: 4 }) + path('M216 78Q238 46 224 6Q208 34 178 52Z', horn, { w: 4 }) +
      line('M76 40q10 2 18 -6M80 56q14 0 22 -8M224 40q-10 2 -18 -6M220 56q-14 0 -22 -8', '#c98a00', 3));
    s += group('adv-body',
      path('M62 150Q60 62 150 58Q240 62 238 150L232 228Q150 246 68 228Z', skin, { s: 0 }) + path('M208 82Q240 104 238 150L232 228Q212 234 192 236Q214 178 208 82Z', deep, { s: 0, op: 0.6 }) +
      rect(80, 224, 56, 26, 12, skin, { w: 4 }) + rect(164, 224, 56, 26, 12, skin, { w: 4 }) +
      // とらがらの こしまき
      path('M64 196Q150 214 236 196L232 230Q220 240 206 230Q192 246 178 232Q164 248 150 234Q136 248 122 232Q108 246 94 230Q80 240 68 230Z', '#ffc93c', { w: 4 }) +
      line('M88 206l8 14M124 211l-4 14M156 212l6 13M192 209l-6 14M218 205l4 13', INK, 6) +
      line('M64 196Q58 176 62 150Q60 62 150 58Q240 62 238 150Q242 176 236 196', INK, 4) +
      // かみの毛
      path('M72 116Q60 74 98 62Q104 44 128 52Q150 34 172 52Q196 44 202 62Q240 74 228 116Q216 92 196 98Q184 82 166 94Q150 80 134 94Q116 82 104 98Q84 92 72 116Z', hair, { w: 4 }) +
      circle(48, 178, 21, skin, { w: 4 }) + circle(246, 184, 21, skin, { w: 4 }) + line('M236 178q8 -4 16 0M236 188q8 -4 16 0', INK, 3));
    s += face(pair(150, 134, 32, 18), { x: 150, y: 170, w: 24 }, [58, 164, 9], mood) + brows(150, 113, 32, 20, mood, hair, 10);
    // 下からのびる きば
    if (mood !== 'hit') s += path('M124 178l5 -15l7 14Z', WHITE, { w: 2.5 }) + path('M176 178l-5 -15l-7 14Z', WHITE, { w: 2.5 });
    return svg(BOSS_BOX, s, o.label);
  }
  // 鬼の印（切り替え・相手の札）。顔だけの お面
  function oniMark(label) {
    return svg([64, 64], path('M15 26Q4 14 10 3Q17 12 29 15Z', '#ffe9a0') + path('M49 26Q60 14 54 3Q47 12 35 15Z', '#ffe9a0') +
      path('M9 36Q9 13 32 13Q55 13 55 36Q55 60 32 60Q9 60 9 36Z', '#e4483c') + path('M12 27Q12 12 32 12Q52 12 52 27Q42 19 32 25Q22 19 12 27Z', '#2c2348') +
      circle(22, 36, 5.5, WHITE, { w: 2 }) + circle(42, 36, 5.5, WHITE, { w: 2 }) + circle(23, 37, 2.6, INK, { s: 0 }) + circle(41, 37, 2.6, INK, { s: 0 }) + line('M14 27L27 32M50 27L37 32', '#2c2348', 3.5) +
      path('M19 47Q32 58 45 47Q32 51 19 47Z', '#7a1520', { w: 2.5 }) + path('M22 49l2 -7l4 7Z', WHITE, { w: 1.8 }) + path('M42 49l-2 -7l-4 7Z', WHITE, { w: 1.8 }), label);
  }

  /* ---------- 神ハードの神 ---------- */
  // 国のボス・鬼と同じ大きさの枠・同じ気持ち。雲の体と金の後光を持つ、数をつくる ふしぎな おじいさん。
  // 後光は12本の光（長いのと短いのが かわりばんこ）で、まわりに3つの光の玉がうかぶ
  function kami(opts) {
    const o = opts || {}, mood = ['idle', 'hit', 'happy', 'sad'].includes(o.mood) ? o.mood : 'idle';
    const cloud = '#ffffff', shade = '#c9e6f2', skin = '#ffe3c2', robe = '#2aa7bd', robeDeep = '#17788c', brow = '#7fa6bd';
    const ray = i => { const t = i * Math.PI / 6, long = i % 2 ? 112 : 126, x = a => f(150 + a * Math.sin(t)), y = a => f(118 - a * Math.cos(t)), side = 0.13;
      return `M${f(150 + 92 * Math.sin(t - side))} ${f(118 - 92 * Math.cos(t - side))}L${x(long)} ${y(long)}L${f(150 + 92 * Math.sin(t + side))} ${f(118 - 92 * Math.cos(t + side))}Z`; };
    const ball = (x, y, r, light, deep) => circle(x, y, r + 7, light, { s: 0, op: 0.35 }) + circle(x, y, r, light, { w: 3.5 }) + path(`M${f(x + r * 0.2)} ${f(y + r * 0.86)}Q${f(x + r)} ${f(y + r * 0.5)} ${f(x + r * 0.84)} ${f(y - r * 0.3)}Q${f(x + r * 0.5)} ${f(y + r * 0.5)} ${f(x + r * 0.2)} ${f(y + r * 0.86)}Z`, deep, { s: 0, op: 0.7 }) + ellipse(x - r * 0.35, y - r * 0.4, r * 0.28, r * 0.2, WHITE, { s: 0 });
    let s = ground(150, 252, 116);
    // 後光。12本の光と、金の輪
    s += group('adv-glow', path(Array.from({ length: 12 }, (_, i) => ray(i)).join(''), GOLD_LIGHT, { w: 3 }) + circle(150, 118, 94, '#fff3b8', { w: 4 }) + circle(150, 118, 80, '#ffe07a', { s: 0 }));
    // 雲の台
    const base = [[74, 226, 24], [112, 236, 24], [150, 238, 27], [190, 236, 24], [228, 226, 24]];
    s += puff(base, cloud) + path('M58 238Q150 262 244 238Q232 252 206 250Q150 262 92 250Q68 252 58 238Z', shade, { s: 0 });
    s += group('adv-body',
      // 体（そでの広い 着物）
      path('M92 150Q56 170 46 208Q70 222 98 206L102 230Q150 242 198 230L202 206Q230 222 254 208Q244 170 208 150Z', robe, { w: 4 }) + path('M198 152Q242 172 254 208Q236 218 216 212Q212 180 198 152ZM102 212Q150 226 198 212L198 230Q150 242 102 230Z', robeDeep, { s: 0, op: 0.6 }) +
      circle(66, 210, 13, skin, { w: 4 }) + circle(234, 210, 13, skin, { w: 4 }) +
      // かみの毛と 顔
      puff([[94, 96, 24], [106, 66, 24], [136, 48, 24], [168, 48, 24], [196, 68, 24], [206, 98, 24]], cloud) +
      path('M92 112Q92 62 150 62Q208 62 208 112Q208 164 150 164Q92 164 92 112Z', skin, { w: 4 }) +
      // ひげ
      puff([[106, 152, 17], [126, 166, 20], [150, 178, 24], [174, 166, 20], [194, 152, 17]], cloud) + path('M130 190Q150 206 170 190Q166 214 150 220Q134 214 130 190Z', cloud, { w: 4 }) + rect(130, 180, 40, 14, 6, cloud, { s: 0 }) +
      line('M136 176q14 10 28 0', shade, 4) + line('M144 198q6 6 12 0', shade, 4));
    // おでこの 金の かざり
    s += path('M116 74Q150 58 184 74L178 60L164 66L150 40L136 66L122 60Z', '#ffc93c', { w: 3.5 }) + circle(150, 60, 6, '#7fd0f0', { w: 2.5 });
    s += face(pair(150, 112, 27, 15), { x: 150, y: 145, w: 17 }, [50, 134, 9], mood);
    s += limb('M104 92Q116 82 132 88', cloud, 8, brow) + limb('M196 92Q184 82 168 88', cloud, 8, brow);
    // うかぶ 光の玉
    s += group('adv-glint', ball(32, 92, 15, '#ffb7a6', '#ef8a72') + ball(268, 92, 15, '#a6e3ea', '#55b3c2') + ball(272, 164, 11, '#ffe08a', '#e8b53a'));
    return svg(BOSS_BOX, s, o.label);
  }
  // 神の印（切り替え・相手の札）。後光と 顔だけ
  function kamiMark(label) {
    const rays = Array.from({ length: 8 }, (_, i) => { const t = i * Math.PI / 4, p = (r, a) => `${f(32 + r * Math.sin(t + a))} ${f(32 - r * Math.cos(t + a))}`; return `M${p(21, -0.28)}L${p(31, 0)}L${p(21, 0.28)}Z`; }).join('');
    return svg([64, 64], path(rays, GOLD_LIGHT, { w: 2.5 }) + circle(32, 32, 21, '#ffc93c', { w: 3 }) + path('M17 30Q17 16 32 16Q47 16 47 30Q47 45 32 45Q17 45 17 30Z', '#ffe3c2', { w: 2.5 }) +
      path('M18 36Q22 40 26 38Q32 43 38 38Q42 40 46 36Q46 53 32 55Q18 53 18 36Z', WHITE, { w: 2.5 }) + circle(25.5, 30, 2.8, INK, { s: 0 }) + circle(38.5, 30, 2.8, INK, { s: 0 }) + line('M21 24.5q4 -3 8 0M35 24.5q4 -3 8 0', '#7fa6bd', 3), label);
  }
  // 光の玉。素数の かけらと同じ色で、神ハードで「つくる所」に置く札・できあがった数に使う。数は大きくて7けた
  function orb(n, label) {
    const digits = String(toInt(n)), small = [2, 3, 5, 7, 11, 13].indexOf(toInt(n)), size = Math.min(44, 74 / (0.62 * digits.length));
    const [l, d] = SHARD_COLOR[small >= 0 ? small : (toInt(n) % 7) % 6];
    return svg(ICON, circle(50, 50, 48, l, { s: 0, op: 0.4 }) + circle(50, 50, 41, l, { w: 3.5 }) + path('M56 90Q92 84 90 42Q82 76 56 90Z', d, { s: 0 }) + path('M18 40Q24 18 48 15Q30 24 26 42Z', WHITE, { s: 0, op: 0.85 }) +
      text(50, 52, size, digits), label);
  }

  /* ---------- 国の景色（ホームの行） ---------- */
  const VIEW_BOX = [160, 112];
  const pine = (x, y, r, fill) => rect(x - 3, y - r * 0.6, 6, r * 0.8, 2, '#a5764c', { w: 2 }) + puff([[x - r * 0.55, y - r, r * 0.55], [x + r * 0.55, y - r, r * 0.55], [x, y - r * 1.55, r * 0.68], [x, y - r * 0.9, r * 0.6]], fill).replace(/stroke-width="6"/g, 'stroke-width="4"');
  const hut = (x, y, k) => rect(x - 20 * k, y - 22 * k, 40 * k, 22 * k, 2, '#fff1cf', { w: 2.5 }) + path(`M${f(x - 30 * k)} ${f(y - 20 * k)}Q${f(x - 14 * k)} ${f(y - 26 * k)} ${f(x - 9 * k)} ${f(y - 42 * k)}H${f(x + 9 * k)}Q${f(x + 14 * k)} ${f(y - 26 * k)} ${f(x + 30 * k)} ${f(y - 20 * k)}Z`, '#e2775c', { w: 2.5 }) + rect(x - 5 * k, y - 14 * k, 10 * k, 14 * k, 1, GOLD_LIGHT, { w: 2 });
  const sky = (a, b) => rect(0, 0, 160, 112, 0, a, { s: 0 }) + circle(128, 24, 13, b, { s: 0 }) + circle(128, 24, 19, b, { s: 0, op: 0.3 });
  const LAND_VIEW = {
    pf: () => sky('#bfe9f2', '#fff3b0') + path('M0 70Q40 48 84 62T160 54V112H0Z', '#a9dd9b', { s: 0 }) +
      pine(22, 74, 14, '#5fb37c') + pine(140, 72, 15, '#5fb37c') + pine(100, 70, 12, '#5fb37c') + path('M0 82Q60 66 160 80V112H0Z', '#7cc77a', { s: 0 }) +
      path('M70 112Q92 100 78 90T92 76L98 76Q92 86 104 94T104 112Z', '#8fd8ea', { s: 0 }) + pine(48, 98, 23, '#7ccf8a') + pine(126, 102, 19, '#7ccf8a') +
      limb('M84 104v6', WHITE, 3) + path('M76 104Q78 95 84 95Q90 95 92 104Z', '#e8604c', { w: 2 }),
    mul: () => sky('#ffdcc0', '#fff3b0') + path('M62 100L112 36L160 92V112H62Z', '#d98a6c', { w: 2.5 }) + path('M112 36L98 54L107 52L113 59L120 51L126 53Z', WHITE, { w: 2 }) +
      path('M-6 112L58 14L122 112Z', '#f0a283', { w: 2.5 }) + path('M58 14L42 39L52 36L59 44L67 35L76 41Z', WHITE, { w: 2 }) + line('M34 112Q66 104 48 92T64 70', CREAM, 5) + line('M64 70V54', INK, 2.5) + path('M64 54L78 59L64 65Z', GOLD_LIGHT, { w: 2 }) +
      path('M0 104Q50 92 160 104V112H0Z', '#c9d98a', { s: 0 }),
    dl: () => sky('#cfdcff', '#fff6d0') + puff([[24, 34, 8], [36, 30, 10], [48, 35, 7]], WHITE, '#c3d0f5').replace(/stroke-width="6"/g, 'stroke-width="2"') + path('M0 90Q70 70 160 88V112H0Z', '#a8c8b0', { s: 0 }) +
      rect(24, 62, 22, 44, 2, '#7c9ce0', { w: 2.5 }) + path('M19 63L35 40L51 63Z', '#e2775c', { w: 2.5 }) + rect(112, 62, 22, 44, 2, '#7c9ce0', { w: 2.5 }) + path('M107 63L123 40L139 63Z', '#e2775c', { w: 2.5 }) +
      path('M52 108V44H46V30H56V36H64V30H94V36H102V30H112V44H106V108Z', '#a3bef5', { w: 2.5 }) + line('M79 30V10', INK, 2.5) + path('M79 10L97 15L79 21Z', GOLD_LIGHT, { w: 2 }) +
      path('M68 108V90Q79 76 90 90V108Z', GOLD_LIGHT, { w: 2.5 }) + rect(63, 52, 9, 13, 4, GOLD_LIGHT, { w: 2 }) + rect(86, 52, 9, 13, 4, GOLD_LIGHT, { w: 2 }),
    kj: () => sky('#ffeabf', '#ffd0a0') + path('M0 66Q46 40 96 58T160 50V112H0Z', '#e6d28c', { s: 0 }) + hut(28, 82, 0.8) + hut(136, 80, 0.85) + path('M0 84Q70 72 160 86V112H0Z', '#c9d592', { s: 0 }) + hut(80, 100, 1.25) +
      line('M14 112V66', '#8f6540', 4) + puff([[8, 62, 8], [20, 60, 9], [14, 52, 9]], '#f28b74').replace(/stroke-width="6"/g, 'stroke-width="4"') + line('M122 112V88H136', '#8f6540', 4) + ellipse(136, 97, 7, 8, '#ffb05c', { w: 2 })
  };
  function landView(land, label) { return svg(VIEW_BOX, LAND_VIEW[landOf(land)](), label); }

  /* ---------- 小物 ---------- */
  const ICON = [100, 100];
  const SHARD_COLOR = [['#ffc4b5', '#ef8a72'], ['#ffe08a', '#e8b53a'], ['#bfe8a0', '#7fbf62'], ['#a6e3ea', '#55b3c2'], ['#bccdf8', '#7893dd'], ['#f6c1dc', '#d984b0']];
  function shard(p, label) {
    const n = toInt(p);
    // 2・3・5・7・11・13 は順に別の色。それより大きい素数は 7 で割った余りで散らす（6 で割ると余りが 1 と 5 しか出ない）
    const small = [2, 3, 5, 7, 11, 13].indexOf(n);
    const [l, d] = SHARD_COLOR[small >= 0 ? small : (n % 7) % 6];
    const digits = String(n);
    return svg(ICON, path('M50 5L90 28V70L50 95L10 70V28Z', l, { w: 3.5 }) + path('M50 95L90 70V28L76 36V63Z', d, { s: 0 }) + path('M50 5L90 28L76 36L50 21L24 36L10 28Z', WHITE, { s: 0, op: 0.65 }) +
      line('M50 5L90 28V70L50 95L10 70V28Z', INK, 3.5) + text(50, 52, Math.min(40, 62 / (0.62 * digits.length)), digits), label);
  }
  // 中身を見せない かけら。どの素数でも同じ丸
  function bead(label) { return svg(ICON, circle(50, 50, 34, '#8d98b3', { w: 4 }) + ellipse(40, 38, 10, 7, WHITE, { s: 0, op: 0.7 }), label); }
  function starIcon(on, label) {
    return svg(ICON, on
      ? path(starPath(50, 54, 44), GOLD_LIGHT, { w: 4 }) + path('M50 22L57 41L77 43', 'none', { s: WHITE, w: 5, op: 0.9 })
      : path(starPath(50, 54, 44), '#d9dce6', { s: '#8890a8', w: 4 }), label);
  }
  function chest(open, label) {
    const wood = '#c98a4b', woodDark = '#9c6530';
    const box = rect(16, 66, 88, 42, 7, wood, { w: 3.5 }) + rect(18, 92, 84, 14, 5, woodDark, { s: 0 }) + rect(16, 66, 88, 42, 7, 'none', { w: 3.5 }) + rect(28, 66, 11, 42, 0, GOLD_LIGHT) + rect(81, 66, 11, 42, 0, GOLD_LIGHT);
    const s = open
      ? group('adv-glow', path('M22 66L2 8H118L98 66Z', GOLD_LIGHT, { s: 0, op: 0.35 }) + glint(30, 22, 9) + glint(92, 16, 10)) +
        group('adv-lid', path('M16 56Q12 26 34 24H86Q108 26 104 56Z', woodDark, { w: 3.5 })) +
        circle(42, 60, 10, GOLD_LIGHT) + circle(78, 60, 10, GOLD_LIGHT) + star(60, 50, 17) + box + rect(52, 70, 16, 18, 4, CREAM)
      : box + group('adv-lid', path('M14 68V52Q16 28 38 28H82Q104 28 106 52V68Z', wood, { w: 3.5 }) + path('M28 68V42Q29 32 33 28H42Q39 34 39 42V68ZM81 68V42Q81 34 78 28H87Q91 32 92 42V68Z', GOLD_LIGHT)) +
        rect(49, 58, 22, 26, 5, CREAM) + circle(60, 68, 4, INK, { s: 0 }) + line('M60 70V77', INK, 4);
    return svg([120, 120], ground(60, 111, 48) + s, label);
  }
  function lockIcon(label) {
    return svg(ICON, line('M30 48V34Q30 12 50 12Q70 12 70 34V48', INK, 17) + line('M30 48V34Q30 12 50 12Q70 12 70 34V48', '#b8c0d4', 10) +
      rect(16, 44, 68, 48, 13, '#8f9ab6', { w: 3.5 }) + rect(23, 50, 54, 8, 4, WHITE, { s: 0, op: 0.45 }) + circle(50, 66, 7, INK, { s: 0 }) + line('M50 68V79', INK, 6), label);
  }
  function stopwatch(label) {
    return svg(ICON, rect(40, 3, 20, 13, 5, '#ffc93c', { w: 3.5 }) + line('M50 16V24M80 24L86 30', INK, 7) + circle(50, 59, 36, '#7893dd', { w: 3.5 }) + circle(50, 59, 27, WHITE, { w: 2.5 }) +
      path('M50 59V37A22 22 0 0 1 69 70Z', '#ffd95e', { s: 0 }) + line('M50 59V39M50 59L63 67', INK, 5) + circle(50, 59, 4, INK, { s: 0 }), label);
  }
  function ticket(label) {
    return svg([140, 90], path('M10 14H130V34Q118 36 118 45Q118 54 130 56V76H10V56Q22 54 22 45Q22 36 10 34Z', '#d5ecfb', { w: 3.5 }) +
      path('M92 20V70', 'none', { s: '#5a9cc6', dash: '1 9' }) +
      path('M64 24Q42 26 42 45Q42 65 64 66Q72 66 78 60Q58 60 58 45Q58 32 72 26Q68 24 64 24Z', GOLD_LIGHT) + star(77, 44, 7, null, 2) +
      line('M100 34h11l-11 12h11', '#44739a', 4), label);
  }
  const MEDAL = { bronze: ['#eab58a', '#c07a45'], silver: ['#e6ebf3', '#a3aec2'], gold: ['#ffe07a', '#e0a100'] };
  function medal(rank, label) {
    const key = Object.keys(MEDAL).includes(rank) ? rank : ['bronze', 'silver', 'gold'][indexOf1(rank, 3) - 1];
    const [l, d] = MEDAL[key];
    const steps = { bronze: 1, silver: 2, gold: 3 }[key];
    const xs = [[50], [40, 60], [34, 50, 66]][steps - 1];
    // 色だけで見分けさせない。銅1・銀2・金3と、星の数でも分かるようにする
    return svg(ICON, path('M26 4H46L56 40H40Z', '#e8604c') + path('M74 4H54L44 40H60Z', '#7893dd') + circle(50, 62, 32, d, { w: 3.5 }) + circle(50, 62, 24, l, { s: 0 }) +
      xs.map((x, i) => star(x, steps === 3 && i === 1 ? 55 : 63, steps === 1 ? 14 : 9, WHITE, 2)).join(''), label);
  }
  function landEmblem(land, label) {
    const k = landOf(land);
    const inner = {
      pf: rect(45, 60, 10, 20, 2, '#b98a5e') + puff([[36, 50, 13], [64, 50, 13], [50, 36, 16], [50, 52, 13]], '#9adbaa'),
      mul: path('M16 74L40 32L54 54L62 44L84 74Z', '#f4aa8e', { w: 3.5 }) + path('M40 32L30 50L38 46L44 53L50 48Z', WHITE, { w: 2.5 }),
      dl: path('M30 80V46H25V28H36V36H44V28H56V36H64V28H75V46H70V80Z', '#a3bef5', { w: 3.5 }) + path('M42 80V66Q50 54 58 66V80Z', GOLD_LIGHT),
      kj: rect(30, 30, 40, 42, 2, CREAM) + line('M38 44h24M38 54h16', '#c99a35', 4) + rect(22, 22, 56, 12, 6, '#f7dd9b') + rect(22, 68, 56, 12, 6, '#f7dd9b')
    }[k];
    return svg(ICON, circle(50, 50, 46, LAND_COLOR[k], { w: 3.5 }) + circle(50, 50, 39, 'none', { s: CREAM, w: 2.5 }) + inner, label);
  }
  const BADGE_COLOR = ['#b8c0d4', '#9adbaa', '#6cc2a0', '#8fcfee', '#7893dd', '#b9a2ea', '#f6a9c4', '#f4aa8e', '#ee7d62', '#ffd95e', '#ffe9a0'];
  // 称号の印。上の称号ほど飾りが増える（星の数 → つばさ → かんむり）
  function titleBadge(i, label) {
    const k = indexOf1(i, 11);
    const stars = ((k - 1) % 3) + 1;
    let s = '';
    if (k >= 4) s += [-1, 1].map(v => wing(v, 60 + v * 22, 62, k >= 7 ? 36 : 28, k >= 7 ? 32 : 22, CREAM)).join('');
    if (k >= 10) s += path(starPath(60, 60, 46, 0.86, 18), GOLD_LIGHT, { w: 2.5 });
    s += path('M60 22L94 34V62Q92 88 60 104Q28 88 26 62V34Z', BADGE_COLOR[k - 1], { w: 3.5 }) + line('M60 31L86 40V62Q84 82 60 95Q36 82 34 62V40Z', WHITE, 2.5, 0.8);
    s += [[[60, 62]], [[48, 60], [72, 60]], [[60, 50], [46, 70], [74, 70]]][stars - 1].map(v => star(v[0], v[1], stars === 1 ? 17 : 11, GOLD_LIGHT, 2.5)).join('');
    if (k >= 7) s += path('M40 26L36 6L50 16L60 2L70 16L84 6L80 26Q60 18 40 26Z', GOLD_LIGHT);
    return svg([120, 110], s, label);
  }

  const api = {
    creature, boss, guard, oni, oniMark, kami, kamiMark, orb, rival, companion, egg, hatchling, eggCup, landView, RIVALS, COMPANION_FORMS,
    shard, bead, star: starIcon, chest, lockIcon, stopwatch, ticket, medal, landEmblem, titleBadge
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_ART = api;
})(typeof window !== 'undefined' ? window : null);
