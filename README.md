<div align="center">

# ◆ Jump Lab — 2D プラットフォーマーの「気持ちいいジャンプ」実験室

**日本語** | [English](README.en.md)

[![Play on GitHub Pages](https://img.shields.io/badge/▶_ブラウザで遊ぶ-GitHub_Pages-ff5fb4?style=for-the-badge)](https://kumi0708.github.io/2d-platformer-jump-lab/)
![No dependencies](https://img.shields.io/badge/依存ライブラリ-0-3fd0c9?style=for-the-badge)
![No image assets](https://img.shields.io/badge/画像素材-0枚_(全部コードで描画)-ffd84a?style=for-the-badge)

<img src="docs/img/demo.webp" width="820" alt="ゲームプレイ">

</div>

ジャンプの手触りを良くする定番テクニック — **可変ジャンプ・落下時の重力強化・頂点のふわっと感・コヨーテタイム・先行入力・角補正・壁ジャンプ** — を
**1 つずつ ON/OFF しながら体感できる** ブラウザゲームです。

参考にした記事: [How to make platformer jumps feel good: variable height, coyote time, wall jumps (SpriteCook)](https://www.spritecook.ai/blog/platformer-jump-feel-variable-height-coyote-time-wall-jump)
— 数値は記事が引用している Celeste の値（8px タイル・60 tick/秒）をそのまま使っています。

> **▶ 今すぐ遊ぶ: https://kumi0708.github.io/2d-platformer-jump-lab/**
> （PC はキーボード、スマホはタッチボタンで遊べます。チェックポイントが多めの、やさしいコースです）

---

## 目次

- [遊び方](#遊び方)
- [技術解説](#技術解説)
  - [0. 固定タイムステップと入力ラッチ](#0-固定タイムステップと入力ラッチ)
  - [1. 可変ジャンプ](#1-可変ジャンプ-variable-jump-height)
  - [2. 非対称な重力（落下2倍 + 頂点ふわっと）](#2-非対称な重力落下2倍--頂点ふわっと)
  - [3. コヨーテタイム](#3-コヨーテタイム-coyote-time)
  - [4. 先行入力バッファ](#4-先行入力バッファ-jump-buffering)
  - [5. 天井の角補正](#5-天井の角補正-corner-correction)
  - [6. 段差の乗り上げ補正](#6-段差の乗り上げ補正-ledge-correction)
  - [7. 壁ジャンプ（+ おまけの壁ずり落ち）](#7-壁ジャンプ--おまけの壁ずり落ち)
  - [8. スクワッシュ & ストレッチ / 砂ぼこり](#8-スクワッシュ--ストレッチ--砂ぼこり)
  - [9. 1 tick の処理順](#9-1-tick-の処理順)
- [描画の技術（画像素材ゼロ）](#描画の技術画像素材ゼロ)
- [デバッグ表示の見方](#デバッグ表示の見方)
- [パラメータ一覧](#パラメータ一覧)
- [ファイル構成とローカル実行](#ファイル構成とローカル実行)

---

## 遊び方

| 操作 | キー |
|---|---|
| 移動 | `←` `→` / `A` `D` |
| ジャンプ（長押しで高く） | `Space` / `Z` / `↑` / `W` |
| 機能の ON/OFF | `1`〜`9`, `0`, `-`（右パネルのチェックでも可） |
| デバッグ表示 | `G` |
| 日本語 / English | `L` |
| 最初から / サウンド | `R` / `M` |

コースは 5 つのエリアで、それぞれ 1 つのテクニックが「無いと困る」ように作ってあります。
**全部 OFF にして同じ場所を遊んでみる** と、各テクニックの効果がよく分かります。

| エリア | 体験できること |
|---|---|
| **A. 可変ジャンプ** | 天井にトゲがあるトンネル。最大ジャンプの時だけ刺さるので、少し控えめに跳べば OK |
| **B. コヨーテタイム** | 4 マスの穴が 2 つ。ギリギリまで走ってから跳ぶと、崖を出た後のジャンプが救われる |
| **C. 角補正** | 天井の 2 マス幅の穴を 3 段くぐり抜ける。ズレて角に当たっても滑り込める |
| **D. 壁ジャンプ** | 幅 4 マスの縦穴。壁キックで一気に登れるが、交互の足場を階段のように登ってもよい |
| **E. 総仕上げ** | 足場を降りて地面を走り、短いトゲ地帯 2 か所を越えてゴールへ |

右パネルの「救われた回数」には、コヨーテタイムや先行入力、角補正が **実際に何回発動したか** がリアルタイムに表示されます。
普段は気づかないうちに、かなりの回数助けられていることが分かります。

---

## 技術解説

物理はすべて [`src/physics.js`](src/physics.js) の `step()` 関数 1 つに入っています（DOM 非依存なので Node でもそのまま動きます）。
README のグラフは [`tools/gen-figures.mjs`](tools/gen-figures.mjs) が **ゲームと同じ `physics.js` を実行して** 生成したもの、
スクリーンショットはゲーム内の撮影 API（`window.lab`）で入力列を再生して撮ったものです。

### 0. 固定タイムステップと入力ラッチ

記事でも強調されている落とし穴が「**フレームではなく tick で数える**」こと。
描画は 60Hz でも 144Hz でも、物理は必ず 1/60 秒刻みで進めます。

```js
// main.js — アキュムレータ方式の固定タイムステップ
acc += dt;
while (acc >= 1 / 60) { tick(readInput()); acc -= 1 / 60; }
// 描画は前回位置と今回位置を補間して滑らかに
state.rx = state.px + (p.x - state.px) * (acc * 60);
```

キー押下は `keydown` で **ラッチ（記憶）** し、次の物理 tick で 1 回だけ消費します。
これで「1 フレームより短いタップ」でも入力が失われません。

位置は Celeste と同じく **整数ピクセル + サブピクセルの余り** で管理し、1px ずつ衝突判定しながら動かします（すり抜けが起きない）。

### 1. 可変ジャンプ (Variable jump height)

<img src="docs/img/chart-variable-jump.svg" width="820" alt="可変ジャンプのグラフ">

ジャンプ開始から最大 **0.2 秒（12 tick）**、ボタンを押している間は上昇速度を `105px/s` 以上に保ちます。
離した瞬間に保持を打ち切り、あとは重力に任せます。

```js
if (p.varJumpTicks > 0) {
  if (input.jumpHeld) { p.varJumpTicks--; p.vy = Math.min(p.vy, -P.jumpSpeed); }
  else p.varJumpTicks = 0;            // 離したら終わり
}
```

| チョン押し（1 tick） | 最大（12 tick 以上） |
|:-:|:-:|
| **7px**（≒ 1 マス弱） | **26〜27px**（≒ 3.4 マス） |

「離したら速度を半分にする」方式と違い、**押している長さに比例して高さが滑らかに変わる** のが特徴です。
天井に頭をぶつけたら保持も終了します（そうしないと天井に張り付く）。

<img src="docs/img/variable-jump.webp" width="820" alt="3 種類の高さのジャンプ">

> 軌跡の色: 🟨 保持中 → 🟧 上昇 → 🟪 頂点 → 🟦 落下。押した長さで 3 段階の高さになっている。

> 💡 機能を OFF にすると「常に最大ジャンプ」になります（記事の素朴な 7px ジャンプだとコースを進めないため）。

### 2. 非対称な重力（落下2倍 + 頂点ふわっと）

<img src="docs/img/chart-gravity.svg" width="820" alt="重力の比較グラフ">

- **落下時の重力 2 倍**: `vy > 0`（落下中）は重力を 2 倍にし、**最大落下速度も 160 → 320px/s に上げる**。
  終端速度を上げ忘れると、すぐ頭打ちになって効果が出ません（記事の注意点）。
- **頂点ふわっと**: `|vy| < 40px/s` かつ **ジャンプボタンを押している間だけ** 重力を半分に。頂点の滞空が 4 tick → 8 tick に伸び、空中で狙いを付ける余裕ができます。

```js
let g = P.gravity, cap = P.maxFall;
if (f.fastFall && p.vy > 0) { g *= 2; cap *= 2; }
if (f.apexHang && Math.abs(p.vy) < 40 && input.jumpHeld) g *= 0.5;
p.vy = Math.min(p.vy + g * dt, cap);
```

| OFF（同じ重力） | ON（落下2倍 + 頂点ふわっと） |
|:-:|:-:|
| <img src="docs/img/gravity-off.webp" width="400"> | <img src="docs/img/gravity-on.webp" width="400"> |

上りは「ふわっ」、下りは「ストン」。滞空時間はほぼ同じでも、**操作している感覚** が大きく変わります。

### 3. コヨーテタイム (Coyote time)

<img src="docs/img/chart-timers.svg" width="820" alt="コヨーテタイムと先行入力のタイムライン">

崖から足が離れても **0.1 秒（6 tick）** はジャンプを受け付けます。
アニメのコヨーテが崖を走り抜けてからしばらく落ちないことが名前の由来。

```js
p.airTicks = onGround ? 0 : p.airTicks + 1;
const canJump = p.airTicks <= 6;
```

人間は「崖の端で押したつもり」でも実際は数 tick 遅れがち。これがないと **理不尽な落下** に感じます。
ジャンプした瞬間に `airTicks = NEVER` にして窓を閉じるのが重要（閉じないと空中で 2 回跳べてしまう）。

| OFF: 崖を出た 5 tick 後の入力は無視 → 落下 | ON: `COYOTE +5f` で救済 |
|:-:|:-:|
| <img src="docs/img/coyote-off.webp" width="400"> | <img src="docs/img/coyote.webp" width="400"> |

### 4. 先行入力バッファ (Jump buffering)

着地の **0.1 秒前まで** に押されたジャンプを覚えておき、着地した瞬間に発動します。

```js
p.pressTicks = input.jumpPressed ? 0 : p.pressTicks + 1;
const wantsJump = p.pressTicks <= 6;
```

コヨーテタイムが「遅すぎた入力」の救済なら、こちらは「**早すぎた入力**」の救済。連続ジャンプのリズムが崩れなくなります。
死亡・リスポーン時にはバッファをクリアします（記事の注意点。復活直後に勝手に跳ばないように）。

| OFF: 着地前の入力は消える | ON: `BUFFERED -3f` で着地と同時にジャンプ |
|:-:|:-:|
| <img src="docs/img/buffer-off.webp" width="400"> | <img src="docs/img/buffer.webp" width="400"> |

### 5. 天井の角補正 (Corner correction)

<img src="docs/img/chart-corner.svg" width="820" alt="角補正の図解">

上昇中、そのまま動くと天井にぶつかる場合に、**左右 1〜4px ずらせば通れるか** を移動前に調べ、通れるならこっそりずらします。

```js
if (f.cornerCorrection && p.vy < 0) {
  const dy = Math.round(p.ry + p.vy * dt);
  if (dy < 0 && hit(0, dy)) {
    const dirs = p.vx > 0 ? [1] : p.vx < 0 ? [-1] : [1, -1];   // 進行方向のみ (真上なら両方)
    for (let i = 1; i <= 4; i++) for (const d of dirs)
      if (!hit(d * i, 0) && !hit(d * i, dy)) { p.x += d * i; /* 補正! */ }
  }
}
```

エリア C の穴は 16px（体の 2 倍）ですが、走りながら跳ぶと角に頭をぶつけがち。補正があれば 4px までのズレは「なかったこと」になります。

| OFF: 3px ずれて `BONK`（頭ゴツン） | ON: `CORNER +3px` で穴に吸い込まれる |
|:-:|:-:|
| <img src="docs/img/corner-off.webp" width="400"> | <img src="docs/img/corner.webp" width="400"> |

### 6. 段差の乗り上げ補正 (Ledge correction)

空中で横に進んで壁にぶつかったとき、**足が段差の上端から 4px 以内** なら持ち上げて段差に乗せます。
「つま先が引っかかって落ちる」ストレスが消えます。**地上では使いません**（坂道のように段差を登れてしまうため）。

<img src="docs/img/ledge.webp" width="820" alt="段差補正">

> `LEDGE -3px`: 足が 3px 足りなかったジャンプを持ち上げて着地させた瞬間。

### 7. 壁ジャンプ（+ おまけの壁ずり落ち）

<table><tr>
<td width="50%"><img src="docs/img/chart-walljump.svg" alt="壁ジャンプの軌跡"></td>
<td width="50%"><img src="docs/img/walljump.webp" alt="壁ジャンプの動画"></td>
</tr></table>

- 空中で左右 **3px 以内** に壁があればジャンプ可能（デバッグ表示の左右の線が判定範囲）
- 壁と **反対方向に 130px/s** のキック + 通常のジャンプ速度
- キック後 **0.16 秒（10 tick）は左右入力を無視** → 同じ壁をよじ登り続けることはできず、反対の壁へ飛ぶ必要がある
- 判定の優先順位は「地面/コヨーテ → 壁 → 重力」。地面ジャンプが常に優先されます

```js
if (wantsJump && canJump)            doJump(p, 0);           // 地面 or コヨーテ
else if (wantsJump && p.wallDir)     doJump(p, -p.wallDir);  // 壁キック
else if (!onGround)                  applyGravity();
```

**おまけ（記事にはない）**: 壁に向かって入力しながら落ちると落下速度を 40px/s に制限する「壁ずり落ち」も入れています（キー `9` で OFF）。

<img src="docs/img/walljump.webp" width="820" alt="壁ジャンプのスクリーンショット">

### 8. スクワッシュ & ストレッチ / 砂ぼこり

- ジャンプした tick: 見た目のスケールを `(0.6, 1.4)`（縦に伸びる）
- 着地: 落下速度に比例して `k = min(落下速度 / 240, 1)`、スケール `(lerp(1, 1.6, k), lerp(1, 0.4, k))`（横につぶれる）
- 毎 tick `1.75/秒` の速さで `(1, 1)` に戻す
- **拡縮は足元基準で、見た目だけ**。当たり判定は絶対に変えません（デバッグ表示の緑の枠は常に 8×11px）
- 砂ぼこりは毎ジャンプ + 落下速度 80px/s 以上の着地で発生

### 9. 1 tick の処理順

<img src="docs/img/chart-pipeline.svg" width="820" alt="1 tick の処理順">

**順番が大事** です。たとえば角補正は「移動する前」、頭ゴツンの判定は「移動した後」でないと正しく動きません。

---

## 描画の技術（画像素材ゼロ）

<img src="docs/img/hero.webp" width="820" alt="ゲーム画面">

PNG もスプライトシートも使わず、**すべて Canvas 2D の手続き生成** で描いています。

| 要素 | やっていること |
|---|---|
| **地形** | 起動時にマップ全体を 1 枚の画像に焼き込み（ImageData に 1 ドットずつ書き込み）。空気からの距離を BFS で求め、奥ほど暗く。レンガ模様・ノイズ・上面の草・下面のコケを自動タイル的に付与 |
| **背景** | 夕焼けのグラデーション + 月 + 瞬く星。山は周期的な sin 波の和で作った **シームレスにループする 3 層の視差スクロール** |
| **マフラー** | 首元に固定した 8 節の紐を **ベルレ積分** で物理シミュレーション。風でなびき、走ると後ろにたなびく |
| **草** | 上面にランダム配置した草がそよぎ、プレイヤーが近づくと押しのけられて曲がる |
| **ライティング** | 暗いレイヤーを `destination-out` で円形にくり抜いて光源（ランタン・プレイヤー・ゴール）を表現し、`lighter` 合成で暖色のグローを加算 |
| **パーティクル** | 砂ぼこり・火花・紙吹雪・壁ずりの粉。壁キック時には残像 |
| **ピクセル感** | 内部座標は 1 unit = 6px、キャラは 2 unit を 3px のドットで描画し `image-rendering: pixelated` で拡大 |
| **効果音** | WebAudio のオシレーターとノイズで合成（音声ファイルなし） |

---

## デバッグ表示の見方

`G` キーで切り替え。各テクニックが **いつ・どれだけ** 効いたかを画面に描きます。

<img src="docs/img/demo-debug.webp" width="820" alt="デバッグ表示">

| 表示 | 意味 |
|---|---|
| 緑の枠 | 当たり判定（8×11px、スクワッシュしても変わらない） |
| 足元の点の色 | 🟨 `hold` 可変ジャンプ保持中 / 🟧 `rise` 上昇 / 🟪 `apex` 頂点ふわっと / 🟦 `fall` 落下 / 🟩 `wallslide` 壁ずり |
| 頭上のバー | `COYOTE` 残り猶予 / `BUFFER` 先行入力の残り / `HOLD` 可変ジャンプ残り / `KICK` 壁キックの入力ロック残り |
| 左右の縦線 | 壁ジャンプの判定距離（3px）。黄色 = 壁を検出中 |
| `COYOTE +5f` | 崖を出てから 5 tick 後のジャンプが救われた |
| `BUFFERED -3f` | 着地の 3 tick 前の入力で跳んだ |
| `CORNER +3px` / `LEDGE -3px` | 角補正・段差補正が働いた量 |
| `BONK` | 天井に頭をぶつけ、可変ジャンプが終了した |

---

## パラメータ一覧

`src/physics.js` の `PARAMS`。単位は **8px タイルの世界のピクセル**、tick は 1/60 秒。

| 名前 | 値 | 説明 |
|---|---:|---|
| `runSpeed` | 90 px/s | 走行速度 |
| `jumpSpeed` | 105 px/s | ジャンプ初速 |
| `gravity` | 900 px/s² | 重力 |
| `maxFall` | 160 px/s | 最大落下速度（落下2倍時は 320） |
| `varJumpTime` | 0.2 s (12 tick) | 可変ジャンプの保持時間 |
| `fallFactor` | 2 | 落下時の重力・最大速度の倍率 |
| `apexThreshold` | 40 px/s | 頂点とみなす速度 |
| `coyoteTime` | 0.1 s (6 tick) | コヨーテタイム |
| `bufferTime` | 0.1 s (6 tick) | 先行入力 |
| `cornerCorrection` | 4 px | 天井の角補正 |
| `ledgeCorrection` | 4 px | 段差補正 |
| `wallCheck` | 3 px | 壁ジャンプ判定距離 |
| `wallKick` | 130 px/s | 壁キックの水平速度 |
| `wallForceTime` | 0.16 s (10 tick) | 壁キック後の入力無視 |
| `wallSlideMax` | 40 px/s | 【おまけ】壁ずり落ち速度 |

> 📝 記事では「最大まで押すと 18 tick 上昇」とありますが、0.2 秒 × 60 = 12 tick です。
> 本実装の計測では **保持 12 tick + 惰性で約 7 tick 上昇 = 19 tick 目で頂点（27px）** なので、記事の 18 tick は保持だけでなく上昇全体の長さを指していると思われます。

---

## ファイル構成とローカル実行

```
index.html / style.css     … ページと UI
src/physics.js             … ★ ジャンプ物理のすべて（DOM 非依存）
src/level.js               … コース（矩形の組み合わせで定義）とタイル衝突判定
src/render.js              … 手続き生成の描画・パーティクル・ライティング・デバッグ表示
src/main.js                … 固定タイムステップのループ・入力・UI・撮影用 API
src/sfx.js                 … WebAudio 効果音
tools/gen-figures.mjs      … README のグラフを physics.js から生成
tools/serve.py             … ローカルサーバー（スクリーンショット保存機能付き）
```

ビルド不要・依存ゼロ。ES Modules なので、ファイルを直接開くのではなく HTTP で配信してください。

```bash
python3 tools/serve.py      # → http://localhost:8931
```

```bash
node tools/gen-figures.mjs  # docs/img/chart-*.svg を再生成
```

## ライセンス

MIT
