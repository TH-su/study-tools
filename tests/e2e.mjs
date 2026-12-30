// 冒険モードの画面の通しの試験の入口。10の確かめ（殻・戦い・素数スピード・図鑑と設定・クラウド保存・今あるアプリからの入口・神ハード・絶対神ハード・裏（ハード）・全部の遊び方と場面）を順に回し、
// どれか1つでも落ちたら終了コード 1 で終わる。
//   node tests/e2e.mjs            全部
//   node tests/e2e.mjs play speed 名前で選ぶ（shell・play・speed・extra・sync・entry・kami・zkami・lap2・overlay）
// それぞれの確かめは tests/<名前>-check.mjs。使い捨ての Chrome と架空の記録だけを使い、外へは通信しない。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ALL = ['shell', 'play', 'speed', 'extra', 'sync', 'entry', 'kami', 'zkami', 'lap2', 'overlay'];
const asked = process.argv.slice(2);
const unknown = asked.filter((n) => !ALL.includes(n));
if (unknown.length) {
  process.stderr.write(`知らない名前です: ${unknown.join('・')}（使えるのは ${ALL.join('・')}）\n`);
  process.exit(2);
}
const names = asked.length ? asked : ALL;

const rows = [];
for (const name of names) {
  const file = path.join(here, `${name}-check.mjs`);
  const started = Date.now();
  const r = spawnSync(process.execPath, [file], { stdio: 'inherit' });
  const sec = Math.round((Date.now() - started) / 1000);
  const ok = r.status === 0;
  rows.push({ name, ok, sec, status: r.status, signal: r.signal });
}

process.stdout.write('\n通しの試験のまとめ\n');
for (const row of rows) {
  const why = row.ok ? '' : `（終了コード ${row.status === null ? `なし・${row.signal}` : row.status}）`;
  process.stdout.write(`  ${row.ok ? '合格  ' : '不合格'} ${row.name}（${row.sec}秒）${why}\n`);
}
process.exit(rows.every((row) => row.ok) ? 0 : 1);
