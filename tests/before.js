'use strict';
// 前の版（渡したコミット）の部品を、git から読んで返す。今の版と同じ種・同じ出来事で比べて、今までの遊び方が1つも変わっていない事を見るため。
// 使う側は、どの版かを決めた薄い物（before-hard.js・before-kami.js・before-speedkami.js・before-lap2.js・before-zkami.js・before-slots.js・before-overlay.js・before-lapopen.js・before-lapplain.js・before-laponi.js・before-oni-lands.js・before-onikj.js・before-kami-lands.js・before-slots7.js）を読む。
// slots.test.js（置き場を足す前に公開していた版も見る）と before.test.js（この道具の試験）だけは、これを直に読む。
// beforeAt(コミット) → { before, partOf, isNew, news, trim, COMMIT, skip }
//   isNew(遊び方, 国) その版では遊べず、今の版では遊べる組か（両方の版の stageRule から決める） ／ trim(まとめ) そういう組の行を外した、今の版のまとめ
//   news(知らせ, 前の記録, 後の記録) その組が開いた知らせだけ（開いた面が本当に増えていなければ投げる）。「前の版と同じ」は、これを外して比べる。足した国ごとに直さなくてよい
//   before('core') → 部品か null（git の履歴が無い所では null。試験は skip の文を出して飛ばす）。git そのものが動かない時は投げる（比べていないのに、飛ばしただけに見えないように）
//   部品どうしの読み込み（中の require('./adventure-….js')）も、同じコミットの部品を返す。そのコミットに無い部品を求められたら投げる（黙って今の版へ落ちない）。partOf がその口
const { spawnSync } = require('node:child_process');
const Module = require('node:module');
const path = require('node:path');

const CORE = require('../adventure-core.js'), STATE = require('../adventure-state.js');
const HOME = path.join(__dirname, '..');

module.exports = function beforeAt(COMMIT) {
  const parts = Object.create(null);
  function before(name) {
    if (name in parts) return parts[name];
    const file = `adventure-${name}.js`;
    const r = spawnSync('git', ['show', `${COMMIT}:${file}`], { cwd: HOME, encoding: 'utf8', maxBuffer: 1 << 24 });
    if (r.error) throw new Error(`git が動きません: ${r.error.message}`);
    if (r.status !== 0) return (parts[name] = null);
    const m = new Module(path.join(HOME, file));
    m.filename = path.join(HOME, file);
    m.require = id => (id.startsWith('node:') ? require(id) : partOf(id));
    m._compile(r.stdout, m.filename);
    return (parts[name] = m.exports);
  }
  function partOf(id) {
    const [, name] = /^\.\/adventure-([a-z-]+)\.js$/.exec(id) || [], found = name ? before(name) : null;
    if (!found) throw new Error(`${COMMIT.slice(0, 7)} に無い部品です: ${id}`);
    return found;
  }
  const playable = (core, mode, land) => core.stageRule({ mode, land, stage: 1, level: 1 }) !== null, isNew = (mode, land) => playable(CORE, mode, land) && !playable(before('core'), mode, land);
  function news(rewards, was, now) {
    return rewards.filter(r => {
      const mode = r.type === 'unlock' && Object.keys(CORE.MODE_TABLE).find(name => [name, `${name}Stage`].includes(r.what));
      if (!mode || !isNew(mode, r.land)) return false;
      if (STATE.tierOpen(now, mode, r.land) <= STATE.tierOpen(was, mode, r.land)) throw new Error(`面が増えていないのに出た知らせです: ${JSON.stringify(r)}`);
      return true;
    });
  }
  function trim(sum) {
    const tiers = Object.entries(sum.tiers).map(([mode, rows]) => [mode, Array.isArray(rows) ? rows : Object.fromEntries(Object.entries(rows).filter(([land]) => !isNew(mode, land)))]);
    return { ...sum, tiers: Object.fromEntries(tiers.filter(([, rows]) => Object.keys(rows).length)) };
  }
  return { before, partOf, isNew, news, trim, COMMIT, skip: before('core') ? false : `未実施: git に ${COMMIT.slice(0, 7)} が無い` };
};
