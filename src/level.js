// ============================================================================
//  level.js — テストコース (タイル単位で手続き的に組み立てる)
//  Test course, assembled from rectangles in tile coordinates.
// ============================================================================

export const TILE = 8;
export const W = 160;
export const H = 40;

export const EMPTY = 0, SOLID = 1, SPIKE = 2;

export function buildLevel() {
  const t = new Uint8Array(W * H);
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) t[y * W + x] = v; };
  const fill = (x0, y0, x1, y1, v = SOLID) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, v); };
  const clear = (x0, y0, x1, y1) => fill(x0, y0, x1, y1, EMPTY);

  const signs = [], gems = [], checkpoints = [], lanterns = [], zones = [];
  const sign = (x, y, ja, en) => signs.push({ x: x * TILE + 4, y: (y + 1) * TILE, ja, en });
  const gem = (x, y) => gems.push({ x: x * TILE + 4, y: y * TILE + 4, got: false });
  const cp = (x, y) => checkpoints.push({ x: x * TILE, y: (y + 1) * TILE - 11, active: false });
  const lantern = (x, y) => lanterns.push({ x: x * TILE + 4, y: y * TILE + 4 });

  // 外枠 / borders
  fill(0, 0, W - 1, 0);
  fill(0, 0, 1, H - 1);
  fill(W - 2, 0, W - 1, H - 1);

  // ── A: 可変ジャンプ (x 0–31) ───────────────────────────────────────────
  zones.push({ x0: 0, x1: 31, ja: 'A. 可変ジャンプ', en: 'A. Variable jump' });
  fill(0, 34, 31, H - 1);
  fill(8, 33, 9, 33);           // 段差 1
  fill(12, 32, 13, 33);         // 段差 2
  fill(16, 31, 18, 33);         // 段差 3
  // 低い天井トンネル: 大ジャンプすると天井トゲに刺さる / full jumps hit the ceiling spikes
  fill(21, 26, 31, 29);
  fill(21, 30, 31, 30, SPIKE);
  set(24, 33, SPIKE);
  set(28, 33, SPIKE);
  cp(3, 33);
  sign(5, 33, '長押しで高く、チョンと押せば低く跳ぶ', 'Hold to jump high, tap for a short hop');
  sign(20, 33, '小ジャンプでトゲを越えよう', 'Short hops only in here!');
  lantern(14, 27); lantern(26, 31);
  gem(17, 26); gem(26, 32);

  // ── B: コヨーテタイム & バッファ (x 32–57) ─────────────────────────────
  zones.push({ x0: 32, x1: 57, ja: 'B. コヨーテタイム', en: 'B. Coyote time' });
  fill(32, 34, 33, H - 1);
  fill(34, 37, 38, H - 1); fill(34, 36, 38, 36, SPIKE);     // 穴 5 マス
  fill(39, 34, 43, H - 1);
  fill(44, 37, 49, H - 1); fill(44, 36, 49, 36, SPIKE);     // 穴 6 マス
  fill(50, 34, 57, H - 1);
  sign(32, 33, '崖を踏み外しても 0.1 秒はジャンプできる', 'You can still jump 0.1 s after leaving a ledge');
  sign(51, 33, '着地の直前に押しても跳べる (先行入力)', 'Press just before landing — it still counts');
  lantern(41, 29);
  gem(36, 30); gem(47, 29);

  // ── C: 天井の角補正 (x 56–86) ──────────────────────────────────────────
  zones.push({ x0: 58, x1: 86, ja: 'C. 角補正', en: 'C. Corner correction' });
  fill(56, 1, 57, 29);                 // 左壁 (下は通れる) / left wall, walk under it
  fill(58, 34, 86, H - 1);
  fill(85, 23, 88, H - 1);             // 右側の壁 / right wall below the shaft entrance
  fill(85, 1, 88, 17);
  // 1 マス幅の穴が開いた天井スラブ (体の幅 = 穴の幅 = 8px) / slabs with 1-tile holes
  fill(58, 29, 84, 29); set(67, 29, EMPTY);
  fill(58, 26, 84, 26); set(73, 26, EMPTY);
  fill(58, 23, 84, 23); set(66, 23, EMPTY);
  fill(65, 32, 69, 33);                // 穴の真下の踏み台 / step right under the first hole
  cp(60, 33);
  sign(76, 33, '穴の幅は体とピッタリ。少しズレても角を滑り抜ける', 'Holes are exactly body-wide. Corners nudge you through');
  lantern(78, 31); lantern(61, 27); lantern(80, 24);
  gem(67, 27); gem(73, 24); gem(66, 21);

  // ── D: 壁ジャンプの縦穴 (x 85–96) ──────────────────────────────────────
  zones.push({ x0: 87, x1: 96, ja: 'D. 壁ジャンプ', en: 'D. Wall jump' });
  fill(89, 23, 92, H - 1);             // 縦穴の床 / shaft floor
  fill(93, 4, 96, H - 1);              // 右壁 / right wall of the shaft
  fill(89, 10, 90, 10);                // 小さな足場 / tiny rest ledge
  cp(83, 22);
  sign(80, 22, '壁に触れてジャンプ → 反対側へキック', 'Jump while touching a wall to kick off it');
  lantern(91, 18); lantern(91, 7);
  gem(91, 15); gem(91, 6);

  // ── E: 下り坂 & ゴール (x 97–159) ──────────────────────────────────────
  zones.push({ x0: 97, x1: 159, ja: 'E. 総仕上げ', en: 'E. Finale' });
  fill(97, 34, W - 1, H - 1);
  fill(97, 33, 139, 33, SPIKE);
  fill(97, 4, 101, 4);
  fill(105, 8, 108, 8);
  fill(112, 12, 114, 12);
  fill(117, 15, 119, 21);              // 柱 (壁ジャンプでも登れる) / pillar
  fill(124, 19, 127, 19);
  fill(131, 23, 133, 23);
  fill(136, 27, 139, 27);
  fill(140, 31, 141, 33);              // 段差補正デモ: ちょい高い段 / ledge-correction step
  cp(98, 3);
  sign(146, 33, 'ゴール！ おつかれさま', 'Goal! Well done');
  lantern(103, 6); lantern(115, 9); lantern(126, 16); lantern(138, 24); lantern(150, 29);
  gem(106, 5); gem(113, 9); gem(118, 12); gem(125, 16); gem(132, 20); gem(137, 24);

  const goal = { x: 153 * TILE, y: 34 * TILE };
  const start = { x: 3 * TILE, y: 34 * TILE - 11 };

  return {
    tiles: t, W, H, TILE, signs, gems, checkpoints, lanterns, zones, goal, start,
    get(tx, ty) {
      if (tx < 0 || tx >= W || ty < 0) return SOLID;
      if (ty >= H) return EMPTY;
      return t[ty * W + tx];
    },
    // AABB が固体タイルと重なるか / does the box overlap a solid tile?
    collide(x, y, w, h) {
      const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 1) / TILE);
      const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 1) / TILE);
      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++)
          if (this.get(tx, ty) === SOLID) return true;
      return false;
    },
    // トゲとの接触 (見た目より少し小さく判定) / spike overlap with a forgiving hitbox
    touchesSpike(x, y, w, h) {
      const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 1) / TILE);
      const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 1) / TILE);
      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) {
          if (this.get(tx, ty) !== SPIKE) continue;
          const up = this.get(tx, ty + 1) === SOLID || this.get(tx, ty - 1) !== SOLID;
          // 上向きトゲは下 5px、下向きトゲは上 5px だけが危険 / only the pointy 5px is deadly
          const sx0 = tx * TILE + 1, sx1 = tx * TILE + 7;
          const sy0 = up ? ty * TILE + 3 : ty * TILE, sy1 = up ? ty * TILE + 8 : ty * TILE + 5;
          if (x < sx1 && x + w > sx0 && y < sy1 && y + h > sy0) return true;
        }
      return false;
    },
    spikeUp(tx, ty) { return this.get(tx, ty + 1) === SOLID || this.get(tx, ty - 1) !== SOLID; },
  };
}
