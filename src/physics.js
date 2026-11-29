// ============================================================================
//  physics.js — ジャンプの「気持ちよさ」を作る物理コア (DOM 非依存 / Node でも動く)
//  Jump-feel physics core. Pure logic, no DOM: the same file drives the game
//  and the figure generator in tools/gen-figures.mjs.
//
//  単位 / Units : 1 unit = 1 "pixel" of an 8px-tile world, 60 ticks per second.
//  座標系 / Axes: +x = right, +y = DOWN (screen coordinates).
// ============================================================================

export const PARAMS = {
  tps: 60,              // 固定タイムステップ / fixed physics ticks per second
  runSpeed: 90,         // 走行速度 / run speed (px/s)
  jumpSpeed: 105,       // ジャンプ初速 / jump launch speed (px/s)
  gravity: 900,         // 重力 / gravity (px/s^2)
  maxFall: 160,         // 最大落下速度 / terminal fall speed (px/s)
  varJumpTime: 0.2,     // 可変ジャンプ保持時間 / variable-jump hold window (s)
  fallFactor: 2,        // 落下時の重力・終端速度倍率 / fall gravity & cap multiplier
  apexThreshold: 40,    // 頂点判定 |vy| < 40 / apex window (px/s)
  coyoteTime: 0.1,      // コヨーテタイム / coyote time (s)
  bufferTime: 0.1,      // 先行入力 / jump buffer (s)
  cornerCorrection: 4,  // 天井の角補正 / ceiling corner correction (px)
  ledgeCorrection: 4,   // 足元の段差補正 / ledge (step-up) correction (px)
  wallCheck: 3,         // 壁ジャンプ判定距離 / wall-jump reach (px)
  wallKick: 130,        // 壁キック水平速度 / wall-kick horizontal speed (px/s)
  wallForceTime: 0.16,  // 壁キック中の入力無視時間 / input lock after wall kick (s)
  wallSlideMax: 40,     // [おまけ] 壁ずり落ち速度 / [extra] wall-slide fall cap (px/s)
  scaleRecover: 1.75,   // スクワッシュ復帰速度 / squash recovery rate (/s)
  landDustSpeed: 80,    // 着地ダストの閾値 / landing dust threshold (px/s)
};

// 機能トグル。全部 OFF にすると「素朴な」ジャンプになる。
// Feature toggles. Turning everything off gives you a "naive" platformer jump.
export const FEATURES = [
  { id: 'variableJump',     key: '1', ja: '可変ジャンプ',       en: 'Variable jump height' },
  { id: 'fastFall',         key: '2', ja: '落下時の重力2倍',     en: 'Fast fall (2× gravity)' },
  { id: 'apexHang',         key: '3', ja: '頂点ふわっと',        en: 'Apex hang (½ gravity)' },
  { id: 'coyote',           key: '4', ja: 'コヨーテタイム',      en: 'Coyote time' },
  { id: 'buffer',           key: '5', ja: '先行入力バッファ',    en: 'Jump buffering' },
  { id: 'cornerCorrection', key: '6', ja: '天井の角補正',        en: 'Ceiling corner correction' },
  { id: 'ledgeCorrection',  key: '7', ja: '段差の乗り上げ補正',  en: 'Ledge correction' },
  { id: 'wallJump',         key: '8', ja: '壁ジャンプ',          en: 'Wall jump' },
  { id: 'wallSlide',        key: '9', ja: '壁ずり落ち (おまけ)', en: 'Wall slide (extra)' },
  { id: 'squash',           key: '0', ja: 'スクワッシュ&ストレッチ', en: 'Squash & stretch' },
  { id: 'dust',             key: '-', ja: '砂ぼこり',            en: 'Dust particles' },
];

export function allFeatures(on = true) {
  const f = {};
  for (const ft of FEATURES) f[ft.id] = on;
  return f;
}

export const NEVER = 1 << 20; // 「ずっと昔」を表す番兵値 / sentinel = "long ago"

export function createPlayer(x, y) {
  return {
    x, y,            // 整数座標 (左上) / integer top-left position
    rx: 0, ry: 0,    // サブピクセルの余り / sub-pixel remainders
    w: 8, h: 11,     // 当たり判定 / hitbox
    vx: 0, vy: 0,
    grounded: false,
    airTicks: NEVER,     // 地面を離れてからの tick 数 / ticks since last grounded
    pressTicks: NEVER,   // ジャンプボタンを押してからの tick 数 / ticks since jump press
    varJumpTicks: 0,     // 可変ジャンプ残り tick / variable-jump hold ticks left
    kickTicks: 0,        // 壁キック残り tick / wall-kick lock ticks left
    kickDir: 0,
    facing: 1,
    sx: 1, sy: 1,        // 見た目のスケール (当たり判定には影響しない) / sprite scale only
    wallDir: 0,          // 壁ジャンプ可能な壁の方向 / wall within reach (-1/0/+1)
    wallSliding: false,
    phase: 'ground',     // デバッグ表示用 / for the debug overlay
    events: [],          // このtickに起きたこと / what happened this tick
  };
}

const approach = (v, target, amt) => (v < target ? Math.min(v + amt, target) : Math.max(v - amt, target));
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * 1 tick 進める。記事の推奨順序どおりに処理する。
 * Advance one fixed tick, in the order recommended by the article.
 *
 * @param p      player
 * @param input  { x: -1|0|1, jumpPressed: bool (edge, latched), jumpHeld: bool }
 * @param world  { collide(x, y, w, h): bool }
 * @param f      feature flags
 */
export function step(p, input, world, f, P = PARAMS) {
  const dt = 1 / P.tps;
  const ev = p.events;
  ev.length = 0;
  const hit = (ox, oy) => world.collide(p.x + ox, p.y + oy, p.w, p.h);

  // ── 1. 見た目のスケールを (1,1) に戻す / ease sprite scale back to (1,1)
  p.sx = approach(p.sx, 1, P.scaleRecover * dt);
  p.sy = approach(p.sy, 1, P.scaleRecover * dt);

  // ── 2. 接地判定とタイマー / ground state + timers (counted in ticks, not frames)
  const onGround = hit(0, 1);
  p.grounded = onGround;
  p.airTicks = onGround ? 0 : p.airTicks + 1;
  p.pressTicks = input.jumpPressed ? 0 : p.pressTicks + 1;

  // ── 3. コヨーテ & バッファ / coyote + buffer windows
  const coyoteTicks = f.coyote ? Math.round(P.coyoteTime * P.tps) : 0;
  const bufferTicks = f.buffer ? Math.round(P.bufferTime * P.tps) : 0;
  const canJump = p.airTicks <= coyoteTicks;
  const wantsJump = p.pressTicks <= bufferTicks;

  // ── 4. 壁チェック (空中のみ) / wall probe, airborne only
  p.wallDir = 0;
  if (!onGround && f.wallJump) {
    if (hit(P.wallCheck, 0)) p.wallDir = 1;
    else if (hit(-P.wallCheck, 0)) p.wallDir = -1;
  }

  // ── 5. ジャンプ判定: 地面/コヨーテ → 壁 → 重力 / decision in priority order
  p.wallSliding = false;
  if (wantsJump && canJump) {
    doJump(p, 0, f, P, { coyote: !onGround, airTicks: p.airTicks, buffered: p.pressTicks > 0, bufferTicks: p.pressTicks });
  } else if (wantsJump && p.wallDir !== 0) {
    doJump(p, -p.wallDir, f, P, { coyote: false, buffered: p.pressTicks > 0, bufferTicks: p.pressTicks });
  } else if (!onGround) {
    // ── 6. 空中重力 / air gravity
    let g = P.gravity;
    let cap = P.maxFall;
    if (f.fastFall && p.vy > 0) { g *= P.fallFactor; cap *= P.fallFactor; } // 落下は速く、終端速度も上げる
    const apex = f.apexHang && Math.abs(p.vy) < P.apexThreshold && input.jumpHeld;
    if (apex) g *= 0.5;                                                     // 頂点でふわっと
    // [おまけ] 壁に向かって入力しながら落ちていると、ずり落ち速度に制限
    if (f.wallSlide && p.vy > 0 && input.x !== 0 && hit(input.x, 0)) {
      cap = Math.min(cap, P.wallSlideMax);
      p.wallSliding = true;
    }
    p.vy = p.vy > cap ? Math.max(cap, p.vy - P.gravity * 2 * dt) : Math.min(p.vy + g * dt, cap);
    p.phase = p.wallSliding ? 'wallslide' : apex ? 'apex' : p.vy > 0 ? 'fall' : 'rise';
  } else {
    p.phase = 'ground';
  }

  // ── 7. 可変ジャンプ: 押している間は上昇速度を維持 / hold to keep rising
  if (p.varJumpTicks > 0) {
    if (input.jumpHeld || !f.variableJump) {   // OFF のときは常に最大ジャンプ / off = always full jump
      p.varJumpTicks--;
      p.vy = Math.min(p.vy, -P.jumpSpeed);
      p.phase = 'hold';
    } else {
      p.varJumpTicks = 0;                       // 離した瞬間に打ち切り / released → stop holding
      ev.push({ type: 'release' });
    }
  }

  // ── 8. 水平移動 / horizontal (wall kick ignores input for a moment)
  if (p.kickTicks > 0) {
    p.kickTicks--;
    p.vx = p.kickDir * P.wallKick;
  } else {
    p.vx = input.x * P.runSpeed;
  }
  if (p.vx !== 0) p.facing = Math.sign(p.vx);

  // ── 9. 角補正 (移動前) / corner & ledge correction, before moving
  if (f.cornerCorrection && p.vy < 0) {
    const dy = Math.round(p.ry + p.vy * dt);
    if (dy < 0 && hit(0, dy)) {
      const dirs = p.vx > 0 ? [1] : p.vx < 0 ? [-1] : [1, -1];
      outer: for (let i = 1; i <= P.cornerCorrection; i++) {
        for (const d of dirs) {
          if (!hit(d * i, 0) && !hit(d * i, dy)) {
            p.x += d * i;
            ev.push({ type: 'corner', dx: d * i, x: p.x, y: p.y });
            break outer;
          }
        }
      }
    }
  }
  if (f.ledgeCorrection && !onGround && p.vx !== 0) {
    const dx = Math.round(p.rx + p.vx * dt) || Math.sign(p.vx);
    if (hit(dx, 0)) {
      for (let i = 1; i <= P.ledgeCorrection; i++) {
        if (!hit(0, -i) && !hit(dx, -i)) {
          p.y -= i;
          ev.push({ type: 'ledge', dy: -i, x: p.x, y: p.y });
          break;
        }
      }
    }
  }

  // ── 10. 移動 (1px ずつ衝突判定) / move with per-pixel collision
  const preVy = p.vy;
  if (moveAxis(p, 'x', p.vx * dt, hit)) { p.vx = 0; }
  const hitY = moveAxis(p, 'y', p.vy * dt, hit);

  if (hitY && preVy < 0) {
    // ── 11. 天井に頭をぶつけたら可変ジャンプ終了 / bonk ends the variable jump
    p.varJumpTicks = 0;
    p.vy = 0;
    ev.push({ type: 'bonk' });
  } else if (hitY && preVy > 0) {
    // ── 12. 着地: スクワッシュとダスト / landing squash + dust
    p.vy = 0;
    const k = Math.min(preVy / 240, 1);
    if (f.squash) { p.sx = lerp(1, 1.6, k); p.sy = lerp(1, 0.4, k); }
    ev.push({ type: 'land', speed: preVy, dust: f.dust && preVy >= P.landDustSpeed });
  }
}

function doJump(p, kickDir, f, P, info) {
  p.vy = -P.jumpSpeed;
  p.airTicks = NEVER;   // 1回の接地/コヨーテ期間で1回だけ / one jump per grounded window
  p.pressTicks = NEVER; // 1回の押下で1回だけ / one jump per press
  p.varJumpTicks = Math.round(P.varJumpTime * P.tps);
  if (kickDir !== 0) {
    p.kickTicks = Math.round(P.wallForceTime * P.tps);
    p.kickDir = kickDir;
    p.vx = kickDir * P.wallKick;
    p.facing = kickDir;
  }
  if (f.squash) { p.sx = 0.6; p.sy = 1.4; }
  p.phase = 'hold';
  p.events.push({ type: kickDir ? 'walljump' : 'jump', dir: kickDir, dust: f.dust, ...info });
}

// サブピクセルを蓄積し、整数ピクセル単位で 1px ずつ動かす (Celeste の Actor 方式)
// Accumulate sub-pixels and move one whole pixel at a time (Celeste-style actor).
function moveAxis(p, axis, amount, hit) {
  const rk = axis === 'x' ? 'rx' : 'ry';
  p[rk] += amount;
  let move = Math.round(p[rk]);
  if (move === 0) return false;
  p[rk] -= move;
  const s = Math.sign(move);
  while (move !== 0) {
    const blocked = axis === 'x' ? hit(s, 0) : hit(0, s);
    if (blocked) { p[rk] = 0; return true; }
    p[axis] += s;
    move -= s;
  }
  return false;
}
