// 辞典（kotowaza-jiten.html）の中のデータを、冒険モードが読む kotowaza-data.js へ写す道具。
//   node tools/build-kotowaza-data.mjs          書き出す
//   node tools/build-kotowaza-data.mjs --check  書かずに、今の写しが辞典と合っているかだけ確かめる（合わなければ終了コード1）
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = new URL('../kotowaza-jiten.html', import.meta.url);
const OUT = new URL('../kotowaza-data.js', import.meta.url);
const HEAD = '/* このファイルは kotowaza-jiten.html から tools/build-kotowaza-data.mjs で作り出した写し。手で直さない。辞典のデータを直したら作り直す */';
const TAIL = "if(typeof module!=='undefined')module.exports=KOTOWAZA;";

export function buildKotowazaData(html) {
  const lines = html.split('\n');
  const start = lines.indexOf('const KOTOWAZA=[');
  const end = lines.indexOf('];', start);
  if (start < 1 || end < 0 || !lines[start - 1].startsWith('/* ===== データ')) {
    throw new Error('辞典の中に、データの説明のコメント行と const KOTOWAZA=[ 〜 ]; が見つかりません');
  }
  return [HEAD, ...lines.slice(start - 1, end + 1), TAIL, ''].join('\n');
}

function readCurrentCopy() {
  try {
    return readFileSync(OUT, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const made = buildKotowazaData(readFileSync(SRC, 'utf8'));
  if (process.argv.includes('--check')) {
    const same = readCurrentCopy() === made;
    process.stdout.write(same ? 'kotowaza-data.js は辞典と同じです\n' : 'kotowaza-data.js が辞典と合いません。node tools/build-kotowaza-data.mjs で作り直してください\n');
    process.exitCode = same ? 0 : 1;
  } else {
    writeFileSync(OUT, made);
    process.stdout.write('kotowaza-data.js を書き出しました\n');
  }
}
