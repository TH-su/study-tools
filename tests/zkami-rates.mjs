// 絶対神ハードが、神ハードより難しく、考えない解き方では通らず、正しく考えれば必ず通る事の表を出す道具（試験ではない）。
//   node tests/zkami-rates.mjs           素因数の森
//   node tests/zkami-rates.mjs mul|dl    かけ算の峠・分配の塔（表は land-rates.mjs が作る）
// 解き手・種・1ますの回数は kami-rates.mjs と同じ。何度回しても同じ表になる。1つでも線から外れたら ✖ を出して終了コード 1。
// (a) 考えない解き手は、どの間も 2% 未満。正しい解き手は 100%（線を当てない組も、神と同じ）
// (b) 同じ解き手で、どの間も 絶対神 ≦ 神
// (c) 置きまちがえる解き手（答えは分かっているが、札1枚ごとに確率 e で ちがう札を置く。値が見える時は、送る前に気づいて直す）で、どの間も 絶対神 < 神、8面は神の半分以下。
//     「絶対神の表・見せる」は、同じ表で値を見せたとしたら。見せない事の効きは「見せない」との差
// (d) 作れる別々の問題が、1回の中でその形が出うる回数の 10倍以上
// 二乗の差は、1手で当たる率も出す（神の8面は、答えが「まん中にいちばん近い組」ばかりだった）
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { SOLVERS, kamiRate, meets, fermatFacts, placed, think } from './kami-rates.mjs';

const require = createRequire(import.meta.url);
const CORE = require('../adventure-core.js'), KAMI = require('../adventure-kami.js');
const STAGES = Array.from({ length: CORE.RULES.STAGES }, (_, i) => i + 1), RUNS = 2000, TIMES = 10;
export const SLIPS = [0.03, 0.05];

// 置きまちがえる解き手のクリア率。seen: 'as' その段の見せ方のまま ／ 'all' どの問題でも値が見えるとしたら
export function slipRate(tier, stage, e, { seen = 'as', runs = RUNS, land = 'pf' } = {}) {
  const rng = CORE.makeRng(stage * 1000 + Math.round(e * 100));
  let cleared = 0;
  for (let i = 0; i < runs; i++) {
    let run = CORE.startRun({ mode: tier, land, stage });
    while (!CORE.runSummary(run).done) {
      run = CORE.runNextQuestion(run, rng, {});
      const { q } = run, right = think(q);
      for (let solved = false; !solved && CORE.missesLeft(run) > 0;) {
        const wrong = right.map(p => { const others = q.keys.filter(k => k !== p); return rng() < e ? others[Math.floor(rng() * others.length)] : p; });
        let now = placed(q, run.play, wrong);
        // 置いた値が見えていて、つくりたい数と ちがう時は、送る前に置き直す。同じ札のまま もう1度は送れないので、その時も置き直す
        const shown = now && (seen === 'all' ? KAMI.kamiValue(q, now.built) : KAMI.kamiShown(q, now));
        if (!now || !KAMI.kamiCan(q, now).send || (shown !== null && shown !== KAMI.kamiValue(q, right))) now = placed(q, run.play, right);
        const r = KAMI.kamiAct(q, now, { type: 'send' });
        run = { ...run, play: r.play };
        solved = r.result === 'solved';
      }
      run = CORE.runAnswer(run, { solvedBy: CORE.solvedByOf(run) });
    }
    if (CORE.runSummary(run).cleared) cleared++;
  }
  return cleared / runs;
}

// 間の種類・形ごとに { kind, form, all 作れる別々の問題（出し切るまで出す）, most 1回の中で出うる回数 }
export function supply(tier, stage, land = 'pf') {
  const { order, forms, questions } = KAMI.LAND_RULES[land][tier][stage], kinds = Object.keys(forms), { binds } = CORE.stageRule({ mode: tier, land, stage });
  return kinds.flatMap(kind => Object.keys(forms[kind]).map(form => {
    const others = Object.keys(forms[kind]).filter(f => f !== form).map(f => ({ kind, form: f }));
    const past = order ? new Array(order.findIndex(x => x[0] === kind && x[1] === form)).fill({}) : others.concat(kinds.filter(k => k !== kind).flatMap(k => new Array(others.length + 1).fill({ kind: k })));
    const keys = new Set(), rng = CORE.makeRng(1), all = [];
    for (;;) {
      const q = KAMI.kamiQuestion(stage, rng, { tier, land, binds, past, recent: { length: keys.size, lastIndexOf: key => (keys.has(key) ? 0 : -1) } }), key = KAMI.kamiKey(q);
      if (keys.has(key)) break;
      keys.add(key); all.push(q);
    }
    // 種類は、少ない物から順に出る。その中の形も同じ
    const most = order ? Array.from({ length: questions }, (_, i) => order[i % order.length]).filter(x => x[0] === kind && x[1] === form).length : Math.ceil(Math.ceil(questions / kinds.length) / Object.keys(forms[kind]).length);
    return { kind, form, all, most };
  }));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href, part = process.argv[2];
if (isMain && part) import('./land-rates.mjs').then(lands => lands.printLand('zkami', part));   // 待つと、向こうがここを読み終えるのを待つので止まる
else if (isMain) {
  const names = Object.keys(SOLVERS), say = text => process.stdout.write(text + '\n'), pct = v => (v * 100).toFixed(2) + '%';
  let missed = 0;
  const line = ok => { if (!ok) missed++; return ok ? '' : ' ✖'; };
  say(`### (a)(b) クリア率（1ます ${RUNS}回・「絶対神／神」）\n\n| ステージ | 名前 | 問題・いのち | ${names.join(' | ')} |\n|${'---|'.repeat(names.length + 3)}`);
  for (const stage of STAGES) {
    const { name, questions, lives } = KAMI.kamiStage(stage, 'zkami');
    say(`| ${stage} | ${name} | ${questions}・${lives} | ${names.map(who => { const v = kamiRate(stage, who, RUNS, 'zkami'), was = kamiRate(stage, who); return `${pct(v)}／${pct(was)}${line(meets(who, v, stage, 'zkami') && v <= was)}`; }).join(' | ')} |`);
  }
  for (const e of SLIPS) {
    const rows = [['神', 'kami'], ['絶対神の表・見せる', 'zkami', 'all'], ['絶対神の表・見せない（本物）', 'zkami']].map(([text, tier, seen]) => [text, STAGES.map(stage => slipRate(tier, stage, e, { seen }))]);
    say(`\n### (c) 置きまちがえる解き手（札1枚ごとに ${e * 100}%）\n\n| 表 | ${STAGES.map(s => `${s}面`).join(' | ')} |\n|${'---|'.repeat(STAGES.length + 1)}`);
    rows.forEach(([text, list], no) => say(`| ${text} | ${list.map((v, i) => pct(v) + (no === 2 ? line(v < rows[0][1][i] && (STAGES[i] !== CORE.RULES.BOSS_STAGE || v <= rows[0][1][i] / 2)) : '')).join(' | ')} |`));
  }
  say('\n### (d) 作れる問題の数\n\n| ステージ | 種類・形 | 作れる問題 | 1回に出うる回数 | 何倍か | 答えの札 |\n|---|---|---|---|---|---|');
  for (const stage of STAGES) for (const { kind, form, all, most } of supply('zkami', stage)) {
    const sizes = all.filter(q => q.answer).map(q => q.answer.length);
    say(`| ${stage} | ${kind} ${form} | ${all.length} | ${most} | ${(all.length / most).toFixed(1)}${line(all.length >= most * TIMES)} | ${sizes.length ? `${Math.min(...sizes)}〜${Math.max(...sizes)}枚` : '3枚'} |`);
  }
  say(`\n### 二乗の差の問題（1ます ${RUNS}問・率は、1問を最初の1回で当てる率）\n`);
  for (const [text, tier, stage] of [['神 8', 'kami', 8], ...STAGES.filter(s => KAMI.MAKE_RULES.zkami[s].forms.fermat).map(s => [`絶対神 ${s}`, 'zkami', s])]) {
    const { all, near, hit } = fermatFacts(stage, RUNS, tier), list = supply(tier, stage).find(x => x.kind === 'fermat').all;
    const far = list.filter(q => Math.ceil(Math.sqrt(q.n)) * 2 !== q.answer[0] + q.answer[1]).length;
    say(`- ${text}: 出うる問題 ${all}種類 ／ 答えが何番目に近いか→問題数 ${Object.entries(near).map(([k, n]) => `${k === '0' ? '対称でない' : k}→${n}`).join('・')} ／ ${Object.entries(hit).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join('・')} ／ √n を切り上げた数が まん中でない問題（書のやり方を2回以上くり返す） ${far}種類（${(far / all * 100).toFixed(1)}%）`);
  }
  say(missed ? `\n満たしていない線 ${missed}件` : '\n線は全部みたした');
  process.exitCode = missed ? 1 : 0;
}
