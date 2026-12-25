# 冒険モードの試験

Node.js だけで動く（npm の追加は無し）。リポジトリの一番上のフォルダで回す。

```
node --test tests/*.test.js
```

1つだけ回す時は `node --test tests/core.test.js` のようにファイルを書く。

| ファイル | 確かめる物 |
|---|---|
| `core.test.js` | 出題（4教科×12段×各2000問・ことわざは309件×全部の型も）・判定・経験値とレベル・ちから・ステージの進行（`adventure-core.js`） |
| `kotowaza.test.js` | `kotowaza-data.js` が辞典（`kotowaza-jiten.html`）の写しとして新しいか・件数と形 |

ほかの `*.test.js` は、名前と同じ部品（`adventure-<名前>.js`）の試験。

## ことわざのデータを直した時

正本は `kotowaza-jiten.html` の中。直したら写しを作り直す（忘れると `kotowaza.test.js` が落ちる）。

```
node tools/build-kotowaza-data.mjs
```

写しが合っているかだけ見る時は `--check` を付ける。

## 決まり

- 乱数の種は試験の中で固定してある。落ちた時は、種や許す幅を変えずに実装を直す。
- `kotowaza.test.js` の「辞典は変わっていない」は、コミットしていない辞典の変更があると落ちる。辞典を直した時は、コミットした後に回す。
