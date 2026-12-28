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
| `hard.test.js` | ハードと鬼ハードの中身（出題・クリアの線・いのち・記録・対戦の強さ「鬼」）と、ふつうの遊び方が前と同じ事 |
| `before.js` | 試験ではない。渡したコミットの部品を git から読む共通の道具。下の `before-*.js` が、どの版かを決めて使う |
| `before-hard.js` | 試験ではない。ハードを足す前の答え（`hard.test.js` が見比べる元） |
| `hard-rates.mjs` | 試験ではない。ハード・鬼ハード・裏モードがどのくらい難しいかを、作り物の遊び手で数えて表に出す。`node tests/hard-rates.mjs` |
| `kami.test.js` | 神ハードの中身（出題6種類の総当たりの検算・手と判定・いのち・記録・端末の控え・クラウド保存）と、今までの遊び方が前と同じ事 |
| `before-kami.js` | 試験ではない。神ハードを足す前の版（`kami.test.js` が見比べる元） |
| `tiers.test.js` | 記録の中の「ある時だけの項目」（神ハード・対戦の神と絶対神）と、対戦の神・絶対神の記録（開く条件・端末の控え・クラウド保存・前の版の窓と混ざった時）。今までの遊び方の記録が前と1文字も同じ事 |
| `speed-kami.test.js` | 素数スピードの強さ「神」「絶対神」の中身（出る式の総当たりの検算・数と残りが漏れない事・相手の手・結果の一覧・書・経験値・難しさの線）と、今までの強さと ひとりが前と同じ動きをする事 |
| `speed-kami-rates.mjs` | 試験ではない。神・絶対神がどのくらい難しいかを、作り物の人に対戦させて数えて表に出す。`node tests/speed-kami-rates.mjs` |
| `before-speedkami.js` | 試験ではない。対戦の神・絶対神を足す前の版（`tiers.test.js` と `speed-kami.test.js`が見比べる元） |
| `lap2.test.js` | 裏モード（2周目）の中身（面ごとの しばり・クリアの線〔森のほかは、1〜3面が ハードより2問多くて落としてよいのは1問・4面からは全部いっぱつ〕・記録・端末の控え・クラウド保存）と、裏を遊んでいない記録が前と1文字も同じ事 |
| `before-lap2.js` | 試験ではない。裏モードを足す前の版（`lap2.test.js` が見比べる元） |
| `kami-rates.mjs` | 試験ではない。神ハードが、考えない解き方では通らず、正しく考えれば通る事を数えて表に出す。`node tests/kami-rates.mjs` |

ほかの `*.test.js` は、名前と同じ部品（`adventure-<名前>.js`）の試験。

## 画面の確かめ

本物の Chrome で画面を開き、押して、測る。リポジトリの一番上のフォルダで回す。

```
node tests/e2e.mjs
```

一部だけ回す時は `node tests/e2e.mjs play entry` のように名前を並べるか、`node tests/entry-check.mjs` のようにファイルを直に回す。

| ファイル | 見る物・役目 |
|---|---|
| `e2e.mjs` | 下の8つの `*-check.mjs` を順に回し、合否をまとめて出す |
| `shell-check.mjs` | 殻（ホーム・地図・はじめての案内・ごほうび・記録を読めない時） |
| `play-check.mjs` | 戦いの画面（4つの国・ボス・解説・結果・たからばこ・ちからだめし・塔・リベンジ） |
| `speed-check.mjs` | 素数スピード（相手えらび・対戦・結果・ひとり） |
| `extra-check.mjs` | 図鑑・むげんの塔の入口・せってい・おうちの方へ |
| `sync-check.mjs` | クラウド保存（専用リンク・おうちの方へ の区画・2台での続き・食い違いを選ぶ・やり直しの後・読めない記録から戻す・起動の待ち）。受け口は偽物で、返事は本物の `gas/adventure-sync.js` の `judge_` が決める。外へは通信しない。合言葉と URL は架空の物 |
| `entry-check.mjs` | 今あるアプリ（`index.html`・`prime-factorization.html`・`distributive-law.html`）から冒険モードへ入るリンクと、今までの動きが変わっていない事 |
| `kami-check.mjs` | 神ハード（地図の入口・始める前の窓・ひでんの書・つくる画面・いのち・結果・記録の書き出しと戻し・部品を読み込めない時）。`node tests/e2e.mjs kami` |
| `lap2-check.mjs` | 裏モード（地図・始める前の窓・割った後の数や選んだ素数やヒントが画面にも読み上げにも出ない事・あそびかた・チャンス1回・結果・図鑑の あゆみ・おうちの方へ）。`node tests/e2e.mjs lap2` |
| `lib.mjs` | 共通の道具（Chrome の始めと片づけ・横のはみ出しと押す所の大きさの測り・合否の数え・動きが終わるのを待つ `settled`）。使い方はファイルの頭 |
| `serve.mjs` | 試験用の配信。127.0.0.1 の空いている番号で配る。`node tests/serve.mjs` で URL を1行出し、Ctrl-C で止まる |

- 要る物: Google Chrome、`~/Claude/Repos/care-tools/check` に入っている playwright（借りるだけ。ここには入れない）、`~/.claude/scripts/lib/chrome-temp.mjs`。置き場がちがう時は、環境変数 `ADV_PLAYWRIGHT_HOME`・`ADV_TEMP_PROFILE` で渡す。
- 使う記録は、使い捨ての Chrome に入れる架空の物だけ。本物の記録は読まない・書かない。
- 終了コード: 全部合格で 0、1つでも落ちたら 1。`e2e.mjs` に知らない名前を渡した時は 2。落ちた物は `✖` の行に出る。
- `entry-check.mjs` は直す前の版を git の HEAD から取って比べる。リンクを足した変更をコミットした後は、差分の行の数の確かめは行わない（比べる差分が無くなるため）。

### 見本の場面（`#demo=`）

`node tests/serve.mjs` で出た URL に `/adventure.html#demo=<名前>` を付けて開く。`&still=1` で動きを止める・`&theme=night` でよる。架空の記録で動き、端末の記録は読まない・書かない。知らない名前を開くと、今ある名前の一覧が出る。場面の登録は、各画面のファイルの `demoScene('<名前>', …)`。

| 名前 | 見える物 | 登録しているファイル |
|---|---|---|
| `home-new` | ホーム（始めたばかり） | `adventure-app.js` |
| `home-rich` | ホーム（たくさん遊んだ記録） | 同じ |
| `map` | 国の地図（素因数の森） | 同じ |
| `onboard` | はじめての案内 | 同じ |
| `levelup` | レベルアップと称号の札 | 同じ |
| `evolve` | 相棒の進化の札 | 同じ |
| `assist` | ★ 続けて届かなかった後のホーム（ヒントつきの回のすすめ） | 同じ |
| `detour` | ★ ヒントつきでも続けて届かなかった後のホーム（回り道のすすめ） | 同じ |
| `milestone` | ★ ホームの道しるべ（つぎに開く物） | 同じ |
| `perk` | ★ 進化で増えた「あたらしい ちから」の札 | 同じ |
| `guard` | ★ 塔の番人の絵の一覧（大きさ3つ・表情・国のボス） | 同じ |
| `save-error` | 記録を書けなかった時の知らせ | 同じ |
| `corrupt` | 記録を読めなかった時の画面 | 同じ |
| `battle-pf` `battle-mul` `battle-dl` `battle-kj` | 戦い（森・かけ算の峠・分配の塔・ことわざの里） | `adventure-play.js` |
| `boss` | ボスとの戦い | 同じ |
| `explain` | とき方の説明 | 同じ |
| `result` | 結果 | 同じ |
| `chest` | たからばこの結果 | 同じ |
| `map-ura` | 国の地図（ハード） | 同じ |
| `map-oni` | 国の地図（鬼ハード） | 同じ |
| `battle-ura` | ハードの戦い | 同じ |
| `battle-oni` | 鬼ハードの戦い（いのちが1つ割れた所） | 同じ |
| `boss-oni` | 鬼ハードのボス（7けたの数） | 同じ |
| `result-ura` | ハードの結果（クリア） | 同じ |
| `result-oni` | 鬼ハードの結果（クリア） | 同じ |
| `result-oni-out` | 鬼ハードの結果（いのちが なくなった） | 同じ |
| `map-lap2` | 国の地図（裏モード） | 同じ |
| `intro-lap2` | 裏モードの ステージ7の、始める前の窓 | 同じ |
| `battle-lap2` | 裏モードの戦い（森・2回 割った所。割った後の数は見えない） | 同じ |
| `battle-lap2-nolist` | 裏モードの戦い（森・選んだ素数も見えない） | 同じ |
| `battle-lap2-mul` | 裏モードの戦い（峠・ヒントなし） | 同じ |
| `boss-lap2` | 裏モードのボス（まもりが1まい われた所） | 同じ |
| `result-lap2` | 裏モードの結果（クリア） | 同じ |
| `result-lap2-out` | 裏モードの結果（まちがえてよい数をこえた） | 同じ |
| `speed-select` | 素数スピードの相手えらび | `adventure-speed-ui.js` |
| `speed-lock` | ★ 相手えらび（ひとりのタイムアタックが開く前） | 同じ |
| `speed-match` | 対戦の途中 | 同じ |
| `speed-pause` | ★ 2回目の「とめる」の画面 | 同じ |
| `speed-result` | 対戦の結果（勝ち） | 同じ |
| `speed-lose` | ★ 対戦の結果（負け） | 同じ |
| `speed-oni` | 相手えらび（強さ「鬼」を選んだ所） | 同じ |
| `speed-oni-match` | 鬼との対戦の途中 | 同じ |
| `speed-oni-result` | 鬼との対戦の結果（勝ち） | 同じ |
| `speed-oni-lose` | 鬼との対戦の結果（負け） | 同じ |
| `speed-kami` | 相手えらび（強さ「神」を選んだ所。「絶対神」は鍵） | 同じ |
| `speed-kami-book` | 「わざの 書」を開いた所 | 同じ |
| `speed-kami-match` | 神との対戦の途中（1こ取られて、のこりが見えた所） | 同じ |
| `speed-zettai-match` | 絶対神との対戦の途中（取られても、式のまま） | 同じ |
| `speed-kami-result` | 神との対戦の結果（勝ち・式の正体） | 同じ |
| `speed-kami-lose` | 神との対戦の結果（負け・式の正体） | 同じ |
| `zukan` | 図鑑 | `adventure-extra.js` |
| `tower` | むげんの塔の入口 | 同じ |
| `settings` | せってい | 同じ |
| `parent` | おうちの方へ（クラウド保存は未設定） | 同じ |
| `parent-sync` | おうちの方へ のクラウド保存（保存済み）。通信はしない | 同じ |
| `parent-sync-conflict` | おうちの方へ のクラウド保存（食い違いを選ぶ所）。通信はしない | 同じ |

★ は4波目で足した場面。

## ことわざのデータを直した時

正本は `kotowaza-jiten.html` の中。直したら写しを作り直す（忘れると `kotowaza.test.js` が落ちる）。

```
node tools/build-kotowaza-data.mjs
```

写しが合っているかだけ見る時は `--check` を付ける。

## 決まり

- 乱数の種は試験の中で固定してある。落ちた時は、種や許す幅を変えずに実装を直す。
- `kotowaza.test.js` の「辞典は変わっていない」は、コミットしていない辞典の変更があると落ちる。辞典を直した時は、コミットした後に回す。
