// 冒険モードの演出。canvas の粒と、Web Audio の合成音（音声ファイルなし）。
// 読み込んだだけでは何も起こさない。音の入れ物（AudioContext）は unlockAudio() が最初に呼ばれた時にだけ作る。
// 演出や音が使えない端末でも、遊びを止めないよう例外を外に出さない。
(function (root) {
  'use strict';

  const MAX_PARTICLES = 250;
  const MAX_AMBIENT_ALL = 110; // 季節と空を重ねた時の合計
  const MAX_AMBIENT = 70;     // 季節の粒が枠を使い切って、正解の演出が出なくなるのを防ぐ
  const MAX_VOICES = 32;
  const TAU = Math.PI * 2;
  const PARTY = ['#ff7a6b', '#ffd95e', '#6cc2a0', '#7ab8f5', '#f6a9c4', '#b9a2ea'];
  const KINDS = ['confetti', 'sparkle', 'shards', 'firework', 'star', 'frost', 'flame'];
  const AMBIENTS = ['sakura', 'firefly', 'hanabi', 'momiji', 'snow', 'stars', 'shooting'];

  let canvas = null, ctx = null, width = 0, height = 0, ratio = 0;
  let particles = [], airs = [];
  let frame = 0, lastTime = 0;
  let pausedByCaller = false, motion = 'full', volume = 1;
  let reduceQuery = null, resizeObserver = null;
  let audio = null, master = null, noiseBuffer = null, voices = 0, wakeUntil = 0;

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  /* ---------- canvas ---------- */
  function resize() {
    if (!canvas || !ctx) return;
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(3, root.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height));
    if (w === width && h === height && dpr === ratio) return;
    width = w; height = h; ratio = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const reduced = () => motion === 'reduced' || !!(reduceQuery && reduceQuery.matches);
  const halted = () => pausedByCaller || !!(root && root.document && root.document.hidden);
  function clear() { if (ctx) ctx.clearRect(0, 0, width, height); }

  function wake() {
    if (frame || !ctx || halted() || reduced() || (!particles.length && !airs.length)) return;
    lastTime = 0;   // 止まっていた時間を1コマで進めない
    frame = root.requestAnimationFrame(tick);
  }
  function sleep() {
    if (frame) root.cancelAnimationFrame(frame);
    frame = 0;
  }
  // 動きの設定・隠れた・止めた が変わるたびに、ここ1か所で輪と音の状態をそろえる
  function sync() {
    if (reduced()) { particles = []; clear(); }
    if (halted() || reduced()) sleep(); else wake();
    syncAudio();
  }
  function tick(now) {
    frame = 0;
    const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    for (const air of airs) emitAmbient(air, dt);
    clear();
    const alive = [];
    for (const p of particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.age >= 0) {
        p.vx *= 1 - Math.min(1, p.drag * dt);
        p.vy *= 1 - Math.min(1, p.drag * dt);
        p.vy += p.gravity * dt;
        p.x += p.vx * dt + (p.sway ? Math.sin(p.age * p.swayRate + p.phase) * p.sway * dt : 0);
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        if (p.y > height + 40 || p.x < -80 || p.x > width + 80) continue;
        draw(p);
      }
      alive.push(p);
    }
    particles = alive;
    ctx.globalAlpha = 1;
    if (particles.length || airs.length) frame = root.requestAnimationFrame(tick);
    else clear();
  }
  function add(p) {
    if (particles.length >= MAX_PARTICLES) return;
    particles.push(Object.assign({
      shape: 'dot', x: 0, y: 0, vx: 0, vy: 0, gravity: 0, drag: 0, size: 4, life: 1, age: 0,
      angle: rand(0, TAU), spin: 0, color: '#ffd95e', sway: 0, swayRate: 2, phase: rand(0, TAU), fade: 'out', edge: null
    }, p));
  }

  function star(r, inner, points) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / points, q = i % 2 ? r * inner : r;
      ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    ctx.closePath();
  }
  const SHAPES = {
    dot(p) {
      ctx.beginPath(); ctx.arc(0, 0, p.size, 0, TAU); ctx.fill();
      if (p.edge) { ctx.strokeStyle = p.edge; ctx.lineWidth = 1.2; ctx.stroke(); }
    },
    glow(p) {
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * 0.25; ctx.beginPath(); ctx.arc(0, 0, p.size * 2.6, 0, TAU); ctx.fill();
      ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, TAU); ctx.fill();
    },
    paper(p) { ctx.scale(1, Math.cos(p.age * 7 + p.phase)); ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2); },
    star(p) { star(p.size, 0.5, 5); ctx.fill(); },
    glint(p) { star(p.size, 0.24, 4); ctx.fill(); },
    gem(p) {
      const s = p.size;
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.8, -s * 0.2); ctx.lineTo(s * 0.4, s); ctx.lineTo(-s * 0.6, s * 0.6); ctx.lineTo(-s * 0.8, -s * 0.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.globalAlpha *= 0.5;
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.1, 0); ctx.lineTo(-s * 0.8, -s * 0.4); ctx.closePath(); ctx.fill();
    },
    flake(p) {
      ctx.strokeStyle = p.edge || p.color; ctx.lineWidth = Math.max(1.2, p.size * 0.18); ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3, x = Math.cos(a) * p.size, y = Math.sin(a) * p.size;
        ctx.moveTo(-x, -y); ctx.lineTo(x, y);
      }
      ctx.stroke();
    },
    petal(p) {
      const s = p.size;
      ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.cos(p.age * 2 + p.phase)));
      ctx.beginPath(); ctx.moveTo(0, s); ctx.bezierCurveTo(-s * 1.1, 0, -s * 0.7, -s, -s * 0.15, -s * 0.95);
      ctx.lineTo(0, -s * 0.65); ctx.lineTo(s * 0.15, -s * 0.95); ctx.bezierCurveTo(s * 0.7, -s, s * 1.1, 0, 0, s); ctx.fill();
    },
    maple(p) {
      const s = p.size;
      ctx.scale(1, 0.5 + 0.5 * Math.abs(Math.cos(p.age * 1.7 + p.phase)));
      ctx.beginPath();
      [-2.2, -1.15, 0, 1.15, 2.2].forEach((a, i) => {
        const r = s * (i === 2 ? 1.15 : i === 1 || i === 3 ? 1 : 0.72), b = a - Math.PI / 2;
        ctx.lineTo(Math.cos(b - 0.55) * s * 0.52, Math.sin(b - 0.55) * s * 0.52);
        ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r);
      });
      ctx.lineTo(s * 0.1, s * 0.3); ctx.lineTo(s * 0.06, s); ctx.lineTo(-s * 0.06, s); ctx.lineTo(-s * 0.1, s * 0.3);
      ctx.closePath(); ctx.fill();
    },
    flame(p) {
      const s = p.size * (1 - 0.6 * p.age / p.life);
      ctx.beginPath(); ctx.moveTo(0, -s * 1.7); ctx.quadraticCurveTo(s * 1.1, -s * 0.2, s * 0.8, s * 0.5);
      ctx.quadraticCurveTo(0, s * 1.4, -s * 0.8, s * 0.5); ctx.quadraticCurveTo(-s * 1.1, -s * 0.2, 0, -s * 1.7); ctx.fill();
    },
    streak(p) {
      const n = Math.hypot(p.vx, p.vy) || 1, len = p.size * 34;
      ctx.lineCap = 'round'; ctx.strokeStyle = p.color;
      const a = ctx.globalAlpha;
      for (let i = 0; i < 5; i++) {
        ctx.globalAlpha = a * (1 - i / 5); ctx.lineWidth = p.size * (1 - i / 6);
        ctx.beginPath(); ctx.moveTo(-p.vx / n * len * i / 5, -p.vy / n * len * i / 5); ctx.lineTo(-p.vx / n * len * (i + 1) / 5, -p.vy / n * len * (i + 1) / 5); ctx.stroke();
      }
    },
    ring(p) {
      ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1, 5 * (1 - p.age / p.life));
      ctx.beginPath(); ctx.arc(0, 0, p.size * (0.3 + 1.2 * Math.sqrt(p.age / p.life)), 0, TAU); ctx.stroke();
    }
  };
  function draw(p) {
    const u = p.age / p.life;
    let a = u > 0.6 ? (1 - u) / 0.4 : 1;
    if (p.fade === 'breathe') a = Math.sin(u * Math.PI) * (0.6 + 0.4 * Math.sin(p.age * 2 + p.phase));
    else if (p.fade === 'soft') a = Math.min(1, u * 8, (1 - u) * 5);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, a));
    ctx.translate(p.x, p.y);
    if (p.shape !== 'streak' && p.shape !== 'flame') ctx.rotate(p.angle);
    ctx.fillStyle = p.color;
    SHAPES[p.shape](p);
    ctx.restore();
  }

  function radial(count, speedMin, speedMax, make) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rand(-0.25, 0.25), v = rand(speedMin, speedMax);
      add(Object.assign({ vx: Math.cos(a) * v, vy: Math.sin(a) * v }, make(i)));
    }
  }
  function fireworkAt(x, y, count, power, colors, delay, air) {
    const main = pick(colors), sub = pick(colors);
    add({ shape: 'ring', x, y, size: 60 * power, life: 0.5, age: -delay, color: main, air });
    radial(count, 90 * power, 250 * power, i => ({ shape: i % 4 ? 'glow' : 'glint', x, y, age: -delay, size: i % 4 ? rand(1.8, 3.2) : rand(5, 8), life: rand(0.8, 1.4), drag: 1.5, gravity: 90, color: i % 3 ? main : sub, air }));
  }
  const BURSTS = {
    confetti(x, y, n, k, colors) {
      for (let i = 0; i < n; i++) add({ shape: i % 5 ? 'paper' : 'dot', x, y, vx: rand(-320, 320) * k, vy: rand(-620, -180) * k, gravity: 620, drag: 1.1, size: rand(4, 7.5), spin: rand(-6, 6), life: rand(1.6, 2.6), sway: 40, color: pick(colors) });
    },
    sparkle(x, y, n, k, colors) {
      for (let i = 0; i < n; i++) add({ shape: 'glint', x: x + rand(-46, 46) * k, y: y + rand(-46, 46) * k, vy: rand(-46, -12), size: rand(5, 13), life: rand(0.5, 1), age: -rand(0, 0.35), spin: rand(-2, 2), fade: 'soft', color: pick(colors) });
    },
    shards(x, y, n, k, colors) {
      radial(n, 130 * k, 330 * k, () => ({ shape: 'gem', x, y, gravity: 640, drag: 0.8, size: rand(6, 13), spin: rand(-9, 9), life: rand(0.7, 1.2), color: pick(colors) }));
      add({ shape: 'ring', x, y, size: 56 * k, life: 0.32, color: '#ffffff' });
    },
    firework(x, y, n, k, colors) { fireworkAt(x, y, n, k, colors, 0); },
    star(x, y, n, k, colors) {
      radial(n, 120 * k, 270 * k, () => ({ shape: 'star', x, y, gravity: 260, drag: 1.4, size: rand(6, 13), spin: rand(-5, 5), life: rand(0.7, 1.2), color: pick(colors) }));
      add({ shape: 'ring', x, y, size: 64 * k, life: 0.4, color: colors[0] });
    },
    frost(x, y, n, k, colors) {
      radial(n, 40 * k, 150 * k, i => ({ shape: i % 3 ? 'flake' : 'gem', x, y, drag: 2.4, gravity: 40, size: rand(5, 12), spin: rand(-1.5, 1.5), life: rand(0.8, 1.3), color: pick(colors) }));
      add({ shape: 'ring', x, y, size: 70 * k, life: 0.45, color: '#8fd4ff' });
    },
    flame(x, y, n, k, colors) {
      for (let i = 0; i < n; i++) add({ shape: 'flame', x: x + rand(-26, 26) * k, y: y + rand(-6, 8), vy: rand(-170, -70) * k, size: rand(7, 14) * k, life: rand(0.4, 0.85), age: -rand(0, 0.3), sway: 26, swayRate: 6, color: colors[Math.min(colors.length - 1, Math.floor(rand(0, colors.length)))] });
    }
  };
  const BURST_DEFAULT = {
    confetti: [70, PARTY], sparkle: [18, ['#ffd95e', '#fff3b8', '#f0b429']], shards: [18, ['#a6e3ea', '#ffe08a', '#bfe8a0', '#ffc4b5']],
    firework: [44, PARTY], star: [16, ['#ffd95e', '#f0b429', '#fff3b8']], frost: [22, ['#8fd4ff', '#c9ecff', '#5aa9d6']], flame: [20, ['#ff7a45', '#ffb13d', '#ffe07a']]
  };
  // x・y は画面の座標（クリックの clientX・clientY や getBoundingClientRect と同じ）
  function burst(kind, x, y, opts) {
    if (!ctx || reduced() || halted() || !KINDS.includes(kind) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const o = opts || {}, def = BURST_DEFAULT[kind];
    const n = Number.isFinite(o.count) ? Math.max(0, Math.min(MAX_PARTICLES, Math.round(o.count))) : def[0];
    const k = Number.isFinite(o.power) ? Math.max(0.2, Math.min(3, o.power)) : 1;
    const colors = Array.isArray(o.colors) && o.colors.length ? o.colors : def[1];
    const box = canvas.getBoundingClientRect();
    resize();
    BURSTS[kind](x - box.left, y - box.top, n, k, colors);
    wake();
  }

  /* ---------- 季節と空の粒 ---------- */
  const AMBIENT_RATE = { sakura: 5, firefly: 4, momiji: 3, snow: 9, stars: 10 };   // 1秒に出す数
  const EMIT = {
    sakura: () => ({ shape: 'petal', x: rand(-40, width), y: -14, vx: rand(10, 34), vy: rand(28, 58), size: rand(5, 9), spin: rand(-1.4, 1.4), sway: 34, swayRate: 1.4, life: 30, color: pick(['#ffc2d4', '#ffb0c8', '#ffd9e4']) }),
    firefly: () => ({ shape: 'glow', x: rand(0, width), y: rand(height * 0.35, height), vx: rand(-14, 14), vy: rand(-16, 2), size: rand(2.2, 3.8), sway: 22, swayRate: 1.1, life: rand(4, 8), fade: 'breathe', color: pick(['#d8f26b', '#f3ef7d', '#b9e85c']) }),
    momiji: () => ({ shape: 'maple', x: rand(-20, width + 20), y: -16, vx: rand(-20, 16), vy: rand(30, 60), size: rand(8, 14), spin: rand(-1.2, 1.2), sway: 48, swayRate: 1.2, life: 30, color: pick(['#d9553f', '#e8803a', '#e0a100', '#c2452d']) }),
    // ひるの明るい地でも見えるよう、雪に水色のふちを付ける
    snow: () => ({ shape: Math.random() < 0.3 ? 'flake' : 'dot', x: rand(-10, width + 10), y: -10, vx: rand(-8, 8), vy: rand(24, 64), size: rand(2.5, 5.5), spin: rand(-0.6, 0.6), sway: 20, swayRate: 1, life: 40, color: pick(['#ffffff', '#eaf5ff']), edge: '#9cc4e4' }),
    stars: () => ({ shape: Math.random() < 0.3 ? 'glint' : 'dot', x: rand(0, width), y: rand(0, height * 0.7), size: rand(1.4, 3.6), life: rand(3, 6), angle: 0, fade: 'breathe', color: pick(['#fff3b8', '#ffffff', '#cfe0ff']) })
  };
  // 1種類ぶんの上限。重ねた時は分け合い、合計でも正解の演出の枠を残す
  const airLimit = () => Math.min(MAX_AMBIENT, Math.floor(MAX_AMBIENT_ALL / airs.length));
  function emitAmbient(air, dt) {
    const kind = air.kind;
    const room = airLimit() - particles.filter(p => p.air === kind).length;
    if (kind === 'hanabi' || kind === 'shooting') {
      air.next -= dt;
      if (air.next > 0) return;
      if (kind === 'hanabi') {
        air.next = rand(1.3, 2.6);
        if (room >= 27) fireworkAt(rand(width * 0.12, width * 0.88), rand(height * 0.1, height * 0.42), 26, rand(0.5, 0.8), PARTY, 0, kind);
      } else {
        air.next = rand(3, 7);
        const v = rand(420, 620);
        add({ shape: 'streak', x: rand(width * 0.35, width * 1.02), y: rand(0, height * 0.25), vx: -v, vy: v * rand(0.35, 0.6), size: 3, life: rand(0.7, 1.1), fade: 'soft', color: '#fff3b8', air: kind });
      }
      return;
    }
    air.clock += dt * AMBIENT_RATE[kind];
    for (let left = room; air.clock >= 1; air.clock -= 1, left--) {
      if (left > 0) add(Object.assign(EMIT[kind](), { air: kind }));
    }
  }
  // 種類1つか、重ねる種類の配列（3つまで）。null か空の配列で全部消える
  function ambient(kinds) {
    const next = [...new Set(Array.isArray(kinds) ? kinds : [kinds])].filter(k => AMBIENTS.includes(k)).slice(0, 3);
    // 続ける種類はそのまま残し、外れた種類の粒だけを短い時間で消す
    for (const p of particles) if (p.air && !next.includes(p.air)) p.life = Math.min(p.life, Math.max(0, p.age) + 0.5);
    const added = next.filter(k => !airs.some(a => a.kind === k));
    airs = next.map(k => airs.find(a => a.kind === k) || { kind: k, clock: 0, next: 0.4 });
    if (!ctx || reduced()) return;
    // 雪やほたるは、出した瞬間から画面に散っているように見せる
    for (const k of added) {
      for (let i = 0; EMIT[k] && i < 14; i++) {
        const p = Object.assign(EMIT[k](), { air: k });
        if (p.y < 0) p.y = rand(0, height * 0.9);
        add(p);
      }
    }
    wake();
  }
  // Date か 'YYYY-MM-DD'。文字列を Date に直すと世界標準時で読まれて月がずれるので、月の数字を直接読む
  function ambientForDate(date) {
    let month = NaN;
    if (date instanceof Date) month = date.getMonth() + 1;
    else if (/^\d{4}-\d{2}-\d{2}/.test(String(date))) month = Number(String(date).slice(5, 7));
    if (month === 3 || month === 4) return 'sakura';
    if (month === 6 || month === 7) return 'firefly';
    if (month === 8) return 'hanabi';
    if (month === 10 || month === 11) return 'momiji';
    if (month === 12 || month === 1 || month === 2) return 'snow';
    return null;
  }

  /* ---------- 音 ---------- */
  function settle(promise) {
    if (!promise || !promise.then) return;
    // 端末が音を許さない時に断られる。音なしで遊べるので、知らせずに続ける
    promise.then(null, () => {});
  }
  function unlockAudio() {
    if (!root) return;
    if (!audio) {
      const Ctor = root.AudioContext || root.webkitAudioContext;
      if (!Ctor) return;
      try {
        audio = new Ctor();
        master = audio.createGain();
        master.gain.value = volume * 0.5;
        const limiter = audio.createDynamicsCompressor();
        master.connect(limiter);
        limiter.connect(audio.destination);
      } catch (e) {
        // 音の入れ物を作れない端末（数の上限・禁止）では、音なしで続ける
        audio = null; master = null;
        return;
      }
    }
    if (audio.state !== 'running' && !halted()) {
      wakeUntil = Date.now() + 400;
      settle(audio.resume());
    }
  }
  function syncAudio() {
    if (!audio || audio.state === 'closed') return;
    if (halted()) { if (audio.state === 'running') settle(audio.suspend()); }
    else if (audio.state !== 'running') settle(audio.resume());
  }
  // 1音。f は周波数、to は滑らせる先、at は何秒後
  function tone(f, at, len, o) {
    if (voices >= MAX_VOICES) return;
    const q = o || {}, t = audio.currentTime + at;
    const osc = audio.createOscillator(), env = audio.createGain();
    osc.type = q.type || 'triangle';
    osc.frequency.setValueAtTime(f, t);
    if (q.to) osc.frequency.exponentialRampToValueAtTime(q.to, t + len);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(q.gain || 0.3, t + (q.attack || 0.008));
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(env); env.connect(master);
    voices++;
    osc.onended = () => { voices = Math.max(0, voices - 1); osc.disconnect(); env.disconnect(); };
    osc.start(t); osc.stop(t + len + 0.02);
  }
  function noise(at, len, freq, gain) {
    if (voices >= MAX_VOICES) return;
    if (!noiseBuffer) {
      noiseBuffer = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.6), audio.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const t = audio.currentTime + at, src = audio.createBufferSource(), filter = audio.createBiquadFilter(), env = audio.createGain();
    src.buffer = noiseBuffer;
    filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.8;
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(filter); filter.connect(env); env.connect(master);
    voices++;
    src.onended = () => { voices = Math.max(0, voices - 1); src.disconnect(); filter.disconnect(); env.disconnect(); };
    src.start(t); src.stop(t + len);
  }
  const C5 = 523.25;
  const note = semi => C5 * Math.pow(2, semi / 12);
  const seq = (semis, step, len, o) => semis.forEach((s, i) => tone(note(s), i * step, len, o));
  const PENTA = [0, 2, 4, 7, 9];
  const SOUNDS = {
    tap: () => tone(700, 0, 0.06, { type: 'sine', gain: 0.18 }),
    hit: () => { tone(300, 0, 0.14, { to: 120, type: 'square', gain: 0.14 }); noise(0, 0.1, 1400, 0.3); },
    miss: () => { tone(300, 0, 0.16, { to: 240, type: 'sine', gain: 0.22 }); tone(240, 0.14, 0.24, { to: 190, type: 'sine', gain: 0.2 }); },
    correct: () => { tone(note(7), 0, 0.14, { gain: 0.26 }); tone(note(12), 0.09, 0.32, { gain: 0.28 }); },
    combo: n => {
      const k = Math.min(14, Math.max(0, Math.floor(Number(n)) || 0));
      const s = PENTA[k % 5] + 12 * Math.floor(k / 5);
      tone(note(s), 0, 0.12, { gain: 0.24 }); tone(note(s + 7), 0.07, 0.26, { gain: 0.24 });
    },
    levelup: () => { seq([0, 4, 7, 12, 16], 0.1, 0.3, { gain: 0.24 }); [12, 16, 19].forEach(s => tone(note(s), 0.52, 0.9, { gain: 0.16 })); },
    evolve: () => { tone(180, 0, 1.3, { to: 1100, type: 'sine', gain: 0.2, attack: 0.3 }); [0, 4, 7, 11, 14, 19].forEach((s, i) => tone(note(s), 1.2 + i * 0.07, 1.1, { gain: 0.16 })); },
    star: () => { tone(note(16), 0, 0.12, { gain: 0.22 }); tone(note(21), 0.06, 0.4, { gain: 0.22, type: 'sine' }); },
    chest: () => { noise(0, 0.2, 500, 0.3); tone(160, 0, 0.2, { to: 260, type: 'square', gain: 0.08 }); seq([7, 12, 16, 19, 24], 0.07, 0.4, { gain: 0.16 }); },
    win: () => { seq([0, 0, 0, 4, 7], 0.12, 0.2, { gain: 0.24 }); [0, 4, 7, 12].forEach(s => tone(note(s), 0.62, 1, { gain: 0.15 })); },
    lose: () => seq([4, 2, 0, -3], 0.17, 0.34, { gain: 0.2, type: 'sine' }),
    count: () => tone(note(0), 0, 0.14, { gain: 0.26, type: 'square' }),
    go: () => { tone(note(12), 0, 0.5, { gain: 0.24, type: 'square' }); tone(note(19), 0, 0.5, { gain: 0.14 }); },
    boss: () => { tone(90, 0, 0.7, { to: 60, type: 'sawtooth', gain: 0.26 }); tone(95, 0.45, 1, { to: 52, type: 'sawtooth', gain: 0.26 }); noise(0, 0.5, 180, 0.5); },
    shard: () => { tone(note(19), 0, 0.1, { type: 'sine', gain: 0.2 }); tone(note(24), 0.05, 0.22, { type: 'sine', gain: 0.18 }); },
    kira: () => seq([12, 16, 19, 23, 26, 31], 0.05, 0.5, { type: 'sine', gain: 0.14 })
  };
  function sfx(name, arg) {
    if (!audio || !volume || !Object.prototype.hasOwnProperty.call(SOUNDS, name)) return;
    // 止まっている間に予約した音は、再開した時にまとめて鳴ってしまう。起こした直後（最初のタップ）だけ許す
    if (audio.state !== 'running' && Date.now() > wakeUntil) return;
    try {
      SOUNDS[name](arg);
    } catch (e) {
      // 音の部品を作れない瞬間（端末の割り込みなど）。その音だけを諦めて遊びは続ける
      return;
    }
  }

  /* ---------- 入口 ---------- */
  function listen(target, type, on) {
    const method = on ? 'addEventListener' : 'removeEventListener';
    // 古い Safari の matchMedia は addEventListener を持たない。その時は開いた時の値のまま使う
    if (target && target[method]) target[method](type, type === 'resize' ? resize : sync);
  }
  function init(el) {
    releaseCanvas();
    if (!root || !el || typeof el.getContext !== 'function') return;
    canvas = el;
    ctx = el.getContext('2d');
    if (!ctx) { canvas = null; return; }
    reduceQuery = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
    listen(reduceQuery, 'change', true);
    listen(root.document, 'visibilitychange', true);
    listen(root, 'resize', true);
    if (root.ResizeObserver) { resizeObserver = new root.ResizeObserver(resize); resizeObserver.observe(el); }
    resize();
    wake();
  }
  function configure(o) {
    const q = o || {};
    if (q.motion === 'full' || q.motion === 'reduced') motion = q.motion;
    if (Number.isFinite(q.volume)) {
      volume = Math.max(0, Math.min(1, q.volume));
      if (master) master.gain.value = volume * 0.5;
    }
    sync();
  }
  function pause() { pausedByCaller = true; sync(); }
  function resume() { pausedByCaller = false; sync(); }
  function releaseCanvas() {
    sleep();
    listen(reduceQuery, 'change', false);
    if (root) { listen(root.document, 'visibilitychange', false); listen(root, 'resize', false); }
    if (resizeObserver) resizeObserver.disconnect();
    clear();
    canvas = ctx = reduceQuery = resizeObserver = null;
    particles = []; width = height = ratio = 0;
  }
  function destroy() {
    releaseCanvas();
    if (audio && audio.state !== 'closed') settle(audio.close());
    audio = master = noiseBuffer = null;
    airs = [];
    voices = 0; wakeUntil = 0; pausedByCaller = false;
  }
  // 検品用: いまの粒の数と、描画の輪が回っているか
  const status = () => ({ particles: particles.length, running: !!frame, ambient: airs.map(a => a.kind), air: particles.filter(p => p.air).length, audio: audio ? audio.state : 'none' });

  const api = { init, configure, pause, resume, destroy, burst, ambient, ambientForDate, sfx, unlockAudio, status, SFX_NAMES: Object.keys(SOUNDS), BURST_KINDS: KINDS, AMBIENT_KINDS: AMBIENTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ADV_FX = api;
})(typeof window !== 'undefined' ? window : null);
