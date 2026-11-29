// ============================================================================
//  gen-figures.mjs — README 用の図をゲームと同じ物理コードから生成する
//  Generates the README charts by running the *same* physics.js the game uses.
//
//      node tools/gen-figures.mjs      →  docs/img/*.svg
// ============================================================================
import { writeFileSync, mkdirSync } from 'node:fs';
import { PARAMS, allFeatures, createPlayer, step } from '../src/physics.js';

const OUT = new URL('../docs/img/', import.meta.url);
mkdirSync(OUT, { recursive: true });

// ── テーマ / theme ──────────────────────────────────────────────────────────
const C = {
  bg: '#15102b', panel: '#1d1638', grid: '#2f2752', axis: '#6d61a0', text: '#f3ecff', dim: '#a99cc9',
  yellow: '#ffd84a', orange: '#ff9f43', purple: '#c08bff', blue: '#4ab8ff', teal: '#4affc3', pink: '#ff6fb5', red: '#ff4a5a', white: '#ffffff',
};
const FONT = `font-family="'Hiragino Sans','Noto Sans JP','Segoe UI',system-ui,sans-serif"`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const svg = (w, h, body, title, sub) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${FONT}>
<rect width="${w}" height="${h}" rx="16" fill="${C.bg}"/>
<text x="28" y="40" fill="${C.text}" font-size="20" font-weight="700">${esc(title)}</text>
${sub ? `<text x="28" y="64" fill="${C.dim}" font-size="13">${esc(sub)}</text>` : ''}
${body}
</svg>`;
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" fill="${o.c || C.text}" font-size="${o.size || 13}" ${o.anchor ? `text-anchor="${o.anchor}"` : ''} ${o.bold ? 'font-weight="700"' : ''} ${o.mono ? 'font-family="ui-monospace,Menlo,monospace"' : ''}>${esc(s)}</text>`;
const line = (x1, y1, x2, y2, c, w = 1, dash) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
const rect = (x, y, w, h, c, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx ?? 6}" fill="${c}" ${o.stroke ? `stroke="${o.stroke}" stroke-width="${o.sw || 2}"` : ''} ${o.op ? `opacity="${o.op}"` : ''}/>`;
const poly = (pts, c, w = 3) => `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;

// 軸付きのプロット領域 / plot area with axes
function plot({ x, y, w, h, xmax, ymax, xstep, ystep, xlabel, ylabel, xfmt = (v) => v, yfmt = (v) => v }) {
  const sx = (v) => x + (v / xmax) * w, sy = (v) => y + h - (v / ymax) * h;
  let g = rect(x, y, w, h, C.panel, { rx: 8 });
  for (let v = 0; v <= xmax + 1e-9; v += xstep) g += line(sx(v), y, sx(v), y + h, C.grid) + T(sx(v), y + h + 18, xfmt(v), { c: C.dim, size: 11, anchor: 'middle' });
  for (let v = 0; v <= ymax + 1e-9; v += ystep) g += line(x, sy(v), x + w, sy(v), C.grid) + T(x - 8, sy(v) + 4, yfmt(v), { c: C.dim, size: 11, anchor: 'end' });
  g += T(x + w / 2, y + h + 38, xlabel, { c: C.dim, size: 12, anchor: 'middle' });
  g += `<text x="${x - 44}" y="${y + h / 2}" fill="${C.dim}" font-size="12" text-anchor="middle" transform="rotate(-90 ${x - 44} ${y + h / 2})">${esc(ylabel)}</text>`;
  return { g, sx, sy };
}

// ── シミュレーション / simulation helpers ───────────────────────────────────
const flat = { collide: (x, y, w, h) => y + h > 200 };      // 床だけの世界 / just a floor at y=200
function simulate({ feats, holdTicks = 999, ticks = 60, runX = 0, world = flat, start = [0, 189], inputs }) {
  const p = createPlayer(start[0], start[1]);
  const out = [];
  for (let i = 0; i < ticks; i++) {
    const inp = inputs ? inputs(i, p) : { x: runX, jumpPressed: i === 0, jumpHeld: i < holdTicks };
    step(p, inp, world, feats);
    out.push({ t: i + 1, x: p.x, y: p.y, h: start[1] - p.y, phase: p.phase, vy: p.vy, events: p.events.map((e) => e.type) });
  }
  return out;
}
const ALL = allFeatures(true);

// ============================================================================
// 1) 可変ジャンプ: ボタンを押していた長さ → 高さ
// ============================================================================
{
  const holds = [1, 3, 6, 9, 12];
  const cols = [C.blue, C.teal, C.purple, C.orange, C.yellow];
  const W = 900, H = 430;
  const P = plot({ x: 90, y: 90, w: 560, h: 270, xmax: 40, ymax: 30, xstep: 5, ystep: 5, xlabel: 'ticks (1 tick = 1/60 s)', ylabel: 'height (px)' });
  let g = P.g;
  holds.forEach((hd, i) => {
    const tr = simulate({ feats: ALL, holdTicks: hd, ticks: 40 });
    const pts = [[P.sx(0), P.sy(0)]];
    for (const q of tr) { pts.push([P.sx(q.t), P.sy(q.h)]); if (q.t > 2 && q.h <= 0) break; }
    const peak = Math.max(...tr.map((q) => q.h));
    g += poly(pts, cols[i], 3);
    g += rect(P.sx(hd) - 4, P.sy(tr[hd - 1].h) - 4, 8, 8, cols[i], { rx: 2 });
    // 凡例 / legend
    const ly = 108 + i * 46;
    g += rect(680, ly - 12, 196, 38, C.panel, { rx: 8 });
    g += rect(692, ly - 2, 18, 6, cols[i], { rx: 2 });
    g += T(720, ly + 6, `hold ${hd}f${hd === 12 ? ' (max)' : ''}`, { bold: true });
    g += T(866, ly + 6, `${peak}px`, { c: cols[i], anchor: 'end', mono: true, bold: true });
  });
  g += T(680, 352, '■ = released here / ここで離した', { c: C.dim, size: 12 });
  g += T(680, 372, 'jump 105px/s, gravity 900px/s²', { c: C.dim, size: 12 });
  writeFileSync(new URL('chart-variable-jump.svg', OUT), svg(W, H, g, '可変ジャンプ — 押した長さで高さが決まる', 'Variable jump height: while held (max 0.2 s), upward speed is clamped to ≥105 px/s. Release = gravity takes over.'));
}

// ============================================================================
// 2) 重力の非対称: 落下2倍 + 頂点ふわっと
// ============================================================================
{
  const cases = [
    ['naive (same gravity)', { ...ALL, fastFall: false, apexHang: false }, C.dim],
    ['+ fast fall ×2', { ...ALL, apexHang: false }, C.blue],
    ['+ fast fall + apex hang', ALL, C.yellow],
  ];
  const W = 900, H = 430;
  const P = plot({ x: 90, y: 90, w: 560, h: 270, xmax: 45, ymax: 30, xstep: 5, ystep: 5, xlabel: 'ticks', ylabel: 'height (px)' });
  let g = P.g;
  cases.forEach(([name, f, c], i) => {
    const tr = simulate({ feats: f, ticks: 50 });
    const pts = [[P.sx(0), P.sy(0)]];
    let land = 0;
    for (const q of tr) { pts.push([P.sx(q.t), P.sy(Math.max(0, q.h))]); if (q.t > 2 && q.h <= 0) { land = q.t; break; } }
    const peak = Math.max(...tr.map((q) => q.h));
    if (i === 2) {
      // 頂点区間を紫で強調 / highlight apex-hang ticks
      const apex = tr.filter((q) => q.phase === 'apex' && q.t <= land);
      if (apex.length) g += rect(P.sx(apex[0].t - 1), 90, P.sx(apex.at(-1).t) - P.sx(apex[0].t - 1), 270, C.purple, { rx: 0, op: 0.16 }) + T(P.sx(apex[0].t - 1) + 4, 108, `apex ½g: ${apex.length}f`, { c: C.purple, size: 12, bold: true });
    }
    g += poly(pts, c, i === 2 ? 4 : 3);
    const ly = 108 + i * 56;
    g += rect(680, ly - 12, 196, 46, C.panel, { rx: 8 });
    g += rect(692, ly - 2, 18, 6, c, { rx: 2 });
    g += T(720, ly + 6, name, { bold: true, size: 12 });
    g += T(720, ly + 24, `peak ${peak}px · airtime ${land}f`, { c, size: 12, mono: true });
  });
  g += T(680, 290, 'Rise floaty, fall snappy:', { c: C.dim, size: 12 });
  g += T(680, 308, '上りはふわっと、下りはキビキビ', { c: C.dim, size: 12 });
  writeFileSync(new URL('chart-gravity.svg', OUT), svg(W, H, g, '重力の非対称 — 落下は速く、頂点はゆっくり', 'Fast fall doubles gravity AND the fall cap (160→320 px/s). Apex hang halves gravity while |vy| < 40 and jump is held.'));
}

// ============================================================================
// 3) コヨーテタイム & 先行入力: タイムライン
// ============================================================================
{
  const W = 900, H = 400, x0 = 70, cw = 34;
  let g = '';
  const lane = (y, label, sub) => T(28, y + 20, label, { bold: true }) + T(28, y + 38, sub, { c: C.dim, size: 11 });
  // coyote
  g += lane(96, 'Coyote time', '崖を出たあとも跳べる');
  const cy = 100;
  for (let i = -3; i <= 18; i++) {
    const x = x0 + 120 + i * cw;
    const ground = i < 0, ok = i >= 0 && i <= 6;
    g += rect(x, cy + 50, cw - 4, 26, ground ? '#3a3166' : ok ? C.orange : C.panel, { rx: 4, op: ok ? 0.9 : 1 });
    g += T(x + (cw - 4) / 2, cy + 68, i < 0 ? '' : i, { c: ok ? '#1b1430' : C.dim, size: 11, anchor: 'middle', mono: true });
  }
  g += T(x0 + 120 - 3 * cw, cy + 96, 'on ground', { c: C.dim, size: 11 });
  g += line(x0 + 118, cy + 40, x0 + 118, cy + 84, C.white, 2, '4 3');
  g += T(x0 + 122, cy + 36, 'left the ledge / 崖から離れた', { size: 12 });
  g += T(x0 + 120 + 7 * cw, cy + 96, 'airTicks ≤ 6  (0.1 s)  → jump still allowed', { c: C.orange, size: 12, bold: true });
  // buffer
  const by = 230;
  g += lane(by - 4, 'Jump buffer', '着地前の入力を覚えておく');
  for (let i = -9; i <= 12; i++) {
    const x = x0 + 120 + (i + 9) * cw;
    const ok = i >= -6 && i <= 0;
    g += rect(x, by + 50, cw - 4, 26, i > 0 ? '#3a3166' : ok ? C.pink : C.panel, { rx: 4 });
    g += T(x + (cw - 4) / 2, by + 68, i <= 0 ? -i : '', { c: ok ? '#1b1430' : C.dim, size: 11, anchor: 'middle', mono: true });
  }
  const landX = x0 + 120 + 9 * cw + cw - 2;
  g += line(landX, by + 40, landX, by + 84, C.white, 2, '4 3');
  g += T(landX + 6, by + 36, 'lands → jump fires here / 着地した瞬間に発動', { size: 12 });
  g += T(x0 + 120 + 3 * cw, by + 96, 'pressTicks ≤ 6  (0.1 s)  before landing', { c: C.pink, size: 12, bold: true });
  g += T(x0 + 120 + 12 * cw, by + 116, 'on ground', { c: C.dim, size: 11 });
  g += T(28, 376, 'Both windows are counted in fixed physics ticks (60/s), never in rendered frames. A jump consumes both windows (set to NEVER).', { c: C.dim, size: 12 });
  writeFileSync(new URL('chart-timers.svg', OUT), svg(W, H, g, 'コヨーテタイム & 先行入力 — 6 tick の猶予', 'Two forgiveness windows of 6 ticks (0.1 s) each'));
}

// ============================================================================
// 4) 角補正の図解 / corner & ledge correction diagram
// ============================================================================
{
  const W = 900, H = 400, s = 9; // 1px = 9 svg px
  let g = '';
  // 左: 天井の角補正
  const ox = 60, oy = 110;
  g += T(ox, oy - 14, 'Ceiling corner correction / 天井の角補正', { bold: true });
  g += rect(ox, oy, 12 * s, 8 * s, '#4a3f78', { rx: 0 }) + rect(ox + 20 * s, oy, 12 * s, 8 * s, '#4a3f78', { rx: 0 });
  g += T(ox + 16 * s, oy + 4.6 * s, 'hole 8px', { c: C.dim, size: 12, anchor: 'middle' });
  // 当たる位置 (3px ずれ) / blocked position
  const px = ox + 9 * s, py = oy + 10 * s;
  g += rect(px, py, 8 * s, 11 * s, 'none', { rx: 2, stroke: C.red, sw: 2 }).replace('fill="none"', 'fill="rgba(255,74,90,0.15)"');
  g += T(px + 4 * s, py + 6 * s, '3px off', { c: C.red, size: 12, anchor: 'middle' });
  g += line(px + 4 * s, py, px + 4 * s, oy + 8 * s + 2, C.red, 2, '4 3');
  // 補正後 / corrected
  g += rect(px + 3 * s, py - 3 * s, 8 * s, 11 * s, 'none', { rx: 2, stroke: C.teal, sw: 3 }).replace('fill="none"', 'fill="rgba(74,255,195,0.15)"');
  g += `<path d="M ${px + 1 * s} ${py + 13 * s} l ${4 * s} 0" stroke="${C.yellow}" stroke-width="4" marker-end="url(#a)"/>`;
  g += T(px - 1 * s, py + 15.5 * s, 'shift up to ±4px sideways → slips in', { c: C.yellow, size: 12 });
  // 右: 段差補正
  const rx = 520, ry = 110;
  g += T(rx, ry - 14, 'Ledge correction / 段差の乗り上げ補正', { bold: true });
  const top = ry + 13 * s;
  g += rect(rx + 14 * s, top, 16 * s, 12 * s, '#4a3f78', { rx: 0 });
  g += line(rx, top, rx + 14 * s, top, C.axis, 1, '4 3');
  g += rect(rx + 6 * s, top + 3 * s - 11 * s, 8 * s, 11 * s, 'rgba(255,74,90,0.15)', { rx: 2, stroke: C.red, sw: 2 });
  g += rect(rx + 7 * s, top - 11 * s, 8 * s, 11 * s, 'rgba(74,255,195,0.15)', { rx: 2, stroke: C.teal, sw: 3 });
  g += `<path d="M ${rx + 3 * s} ${top + 3 * s} l 0 ${-3 * s}" stroke="${C.yellow}" stroke-width="4" marker-end="url(#a)"/>`;
  g += T(rx, top + 7 * s, 'feet 3px below', { c: C.red, size: 12 });
  g += T(rx, top + 9.5 * s, 'lift ≤4px (air only)', { c: C.yellow, size: 12 });
  const defs = `<defs><marker id="a" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${C.yellow}"/></marker></defs>`;
  g = defs + g;
  g += T(28, 380, 'Tested before moving each tick: only if the straight move would collide AND the shifted spot is free.', { c: C.dim, size: 12 });
  writeFileSync(new URL('chart-corner.svg', OUT), svg(W, H, g, '角補正 — 惜しい当たりは「なかったこと」に', 'Near-misses against corners are silently forgiven (4 px, as in Celeste)'));
}

// ============================================================================
// 5) 壁ジャンプの軌跡 / wall-jump trajectory
// ============================================================================
{
  // 幅 40px の縦穴 / a 40px-wide shaft
  const shaft = { collide: (x, y, w, h) => x < 0 || x + w > 40 || y + h > 200 };
  let dir = 1, next = 0, last = 0;
  const tr = simulate({
    feats: ALL, world: shaft, start: [16, 189], ticks: 150,
    inputs: (i, p) => {
      if (i === 0) return { x: 1, jumpPressed: true, jumpHeld: true };
      if (p.wallDir !== 0 && i > next && p.vy > -20) { next = i + 8; last = i; dir = -p.wallDir; return { x: dir, jumpPressed: true, jumpHeld: true }; }
      return { x: dir, jumpPressed: false, jumpHeld: i - last < 14 };
    },
  });
  const W = 900, H = 560, s = 3.2, ox = 330, oy = 520, TOPY = 96;
  const X = (x) => ox + x * s, Y = (y) => oy - (200 - y) * s;
  let g = rect(X(-14), TOPY, 14 * s, oy - TOPY, '#4a3f78', { rx: 0 }) + rect(X(40), TOPY, 14 * s, oy - TOPY, '#4a3f78', { rx: 0 }) + rect(X(-14), oy, 68 * s, 10, '#4a3f78', { rx: 0 });
  let prev = null;
  for (const q of tr) {
    const cx = X(q.x + 4), cy = Y(q.y + 11);
    if (cy < TOPY + 6) break;
    const c = { hold: C.yellow, rise: C.orange, apex: C.purple, fall: C.blue, wallslide: C.teal, ground: C.white }[q.phase] || C.white;
    if (prev) g += line(prev[0], prev[1], cx, cy, c, 3);
    if (q.events.includes('walljump')) g += `<circle cx="${cx}" cy="${cy}" r="9" fill="none" stroke="${C.teal}" stroke-width="3"/>`;
    prev = [cx, cy];
  }
  const legend = [['hold (≤0.2s)', C.yellow], ['rise', C.orange]];
  legend.forEach(([n, c], i) => { g += rect(28, 110 + i * 28, 18, 6, c, { rx: 2 }) + T(54, 117 + i * 28, n, { size: 12 }); });
  g += `<circle cx="37" cy="${110 + 2 * 28 + 3}" r="7" fill="none" stroke="${C.teal}" stroke-width="3"/>` + T(54, 117 + 2 * 28, 'wall kick', { size: 12 });
  const notes = ['Reach: wall within 3px', 'Kick: 130px/s away + normal jump', 'Input ignored for 0.16s (10 ticks)', '→ you can’t just climb one wall', '', '壁から 3px 以内でジャンプ →', '反対方向へ 130px/s でキック。', '0.16 秒は左右入力を無視するので', '同じ壁を登り続けることはできない'];
  notes.forEach((n, i) => (g += T(600, 130 + i * 22, n, { c: i < 4 ? C.text : C.dim, size: 13 })));
  writeFileSync(new URL('chart-walljump.svg', OUT), svg(W, H, g, '壁ジャンプ — 40px の縦穴を登る軌跡', 'Simulated with the real physics: hold toward the wall, press jump on contact'));
}

// ============================================================================
// 6) 1 tick の処理順 / per-tick pipeline
// ============================================================================
{
  const steps = [
    ['1', 'Ease sprite scale → (1,1)', 'スケールを戻す', C.dim],
    ['2', 'Ground check · airTicks · pressTicks', '接地とタイマー', C.white],
    ['3', 'canJump = airTicks ≤ 6 · wantsJump = pressTicks ≤ 6', 'コヨーテ / バッファ判定', C.orange],
    ['4', 'Wall probe ±3px (air only)', '壁チェック', C.teal],
    ['5', 'Ground/coyote jump → wall jump → else gravity', 'ジャンプの優先順位', C.yellow],
    ['6', 'Gravity: ×2 when falling, ½ at apex while held', '非対称な重力', C.blue],
    ['7', 'Variable jump: held → vy ≤ −105, released → stop', '可変ジャンプ', C.yellow],
    ['8', 'Horizontal: wall-kick lock or input × 90', '水平移動', C.white],
    ['9', 'Corner / ledge correction (before moving)', '角補正', C.yellow],
    ['10', 'Move 1px at a time with collision', '1px ずつ移動', C.white],
    ['11', 'Ceiling hit → end variable jump', '頭ゴツン', C.red],
    ['12', 'Landing → squash (from feet) + dust', '着地演出', C.pink],
  ];
  const W = 900, H = 120 + steps.length * 44;
  let g = '';
  steps.forEach(([n, en, ja, c], i) => {
    const y = 90 + i * 44;
    g += rect(28, y, 844, 36, C.panel, { rx: 8 });
    g += rect(28, y, 6, 36, c, { rx: 3 });
    g += T(58, y + 23, n, { c, bold: true, mono: true, size: 14 });
    g += T(96, y + 23, en, { size: 14 });
    g += T(856, y + 23, ja, { c: C.dim, size: 13, anchor: 'end' });
    if (i < steps.length - 1) g += line(46, y + 36, 46, y + 44, C.axis, 2);
  });
  writeFileSync(new URL('chart-pipeline.svg', OUT), svg(W, H, g, '1 tick (1/60 秒) の処理順', 'The order matters — this is exactly what step() in src/physics.js does'));
}

console.log('figures written to', OUT.pathname);
