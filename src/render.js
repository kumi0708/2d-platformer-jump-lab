// ============================================================================
//  render.js — 手続き生成のピクセルアート描画
//  Procedural pixel-art renderer: parallax sky, auto-tiled terrain, a scarf
//  that follows verlet physics, particles, dynamic lighting and a debug overlay.
//  画像ファイルは一切使わず、すべてコードで描いています。No image assets at all.
// ============================================================================
import { TILE, SOLID, SPIKE } from './level.js';

export const SCALE = 4;                    // 論理座標: 1 unit = 4 px / logical: 1 unit = 4 px
export const ZOOM = 1.5;                   // 論理→実画面 (実際は 1 unit = 6 px) / logical → canvas px
export const VIEW_W = 1280 / (SCALE * ZOOM), VIEW_H = 720 / (SCALE * ZOOM); // 213×120 units visible
const ART = 2;                             // 1 unit = 2 art px  →  1 art px = 2 screen px

// ── 小物 / helpers ──────────────────────────────────────────────────────────
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function canvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c;
}
function glowSprite(r, g, b, size = 128) {
  const c = canvas(size, size), x = c.getContext('2d');
  const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`);
  gr.addColorStop(0.35, `rgba(${r},${g},${b},0.45)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, size, size);
  return c;
}

export const PHASE_COLORS = {
  hold: '#ffd84a', rise: '#ff9f43', apex: '#c08bff', fall: '#4ab8ff', wallslide: '#4affc3', ground: '#ffffff',
};

// ============================================================================
export class Renderer {
  constructor(cv, level) {
    this.cv = cv;
    this.ctx = cv.getContext('2d');
    this.level = level;
    this.time = 0;
    this.cam = { x: 0, y: 0 };
    this.particles = [];
    this.ghosts = [];
    this.flashes = [];        // デバッグ用イベント表示 / debug event markers
    this.trail = [];          // デバッグ用軌跡 / debug trajectory
    this.scarf = null;
    this.shake = 0;
    this.banner = null;
    this.lang = 'ja';
    this.glow = {
      white: glowSprite(255, 255, 255), warm: glowSprite(255, 170, 80), cyan: glowSprite(90, 230, 255),
      pink: glowSprite(255, 110, 190), green: glowSprite(120, 255, 170), gold: glowSprite(255, 220, 120),
    };
    this.buildSky();
    this.buildMountains();
    this.buildTiles();
    this.buildDecor();
    this.light = canvas(cv.width, cv.height);
    this.lctx = this.light.getContext('2d');
    this.vignette = this.buildVignette();
  }

  // ── 空 / sky ────────────────────────────────────────────────────────────
  buildSky() {
    const c = canvas(1280, 720), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 720);
    g.addColorStop(0, '#120a33'); g.addColorStop(0.38, '#3a2266');
    g.addColorStop(0.66, '#a4487a'); g.addColorStop(0.86, '#f08a5d'); g.addColorStop(1, '#ffc87a');
    x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
    // 月 / moon
    const mx = 980, my = 150;
    x.globalCompositeOperation = 'lighter';
    x.drawImage(this.glow.gold, mx - 220, my - 220, 440, 440);
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = '#fff1d0'; x.beginPath(); x.arc(mx, my, 46, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(220,190,150,0.55)';
    for (const [dx, dy, r] of [[-14, -10, 9], [12, 8, 12], [-6, 18, 6], [18, -16, 5]]) { x.beginPath(); x.arc(mx + dx, my + dy, r, 0, Math.PI * 2); x.fill(); }
    this.sky = c;
    const R = rng(7);
    this.stars = Array.from({ length: 140 }, () => ({ x: R() * 1280, y: R() * 380, s: R() < 0.15 ? 4 : 2, p: R() * 6.28, sp: 1 + R() * 3 }));
    this.clouds = Array.from({ length: 7 }, (_, i) => ({ x: R() * 2600, y: 120 + R() * 300, w: 160 + R() * 240, sp: 4 + R() * 10, a: 0.10 + R() * 0.12, seed: i }));
  }

  // ── 山の視差レイヤー / parallax mountain layers (tileable) ─────────────────
  buildMountains() {
    const Wd = 2560;
    const make = (seed, base, amp, col, top, trees, fogCol) => {
      const c = canvas(Wd, 720), x = c.getContext('2d');
      const R = rng(seed);
      const waves = Array.from({ length: 6 }, (_, i) => ({ f: [1, 2, 3, 5, 8, 13][i], a: amp / (1 + i * 0.9), p: R() * 6.28 }));
      const hgt = (px) => base - waves.reduce((s, w) => s + Math.sin((px / Wd) * Math.PI * 2 * w.f + w.p) * w.a, 0);
      const g = x.createLinearGradient(0, base - amp * 2, 0, 720);
      g.addColorStop(0, top); g.addColorStop(1, col);
      x.fillStyle = g;
      x.beginPath(); x.moveTo(0, 720);
      for (let px = 0; px <= Wd; px += 4) x.lineTo(px, Math.round(hgt(px) / 4) * 4);
      x.lineTo(Wd, 720); x.closePath(); x.fill();
      // 稜線のハイライト / rim light on ridges
      x.strokeStyle = 'rgba(255,190,150,0.18)'; x.lineWidth = 4;
      x.beginPath(); for (let px = 0; px <= Wd; px += 4) x.lineTo(px, Math.round(hgt(px) / 4) * 4 + 2); x.stroke();
      if (trees) {
        x.fillStyle = col;
        for (let px = 0; px < Wd; px += 10 + R() * 26) {
          const h = 30 + R() * 60, y = hgt(px) + 8;
          x.beginPath(); x.moveTo(px, y - h); x.lineTo(px - h * 0.28, y); x.lineTo(px + h * 0.28, y); x.closePath(); x.fill();
        }
      }
      if (fogCol) {
        const f = x.createLinearGradient(0, base - 40, 0, 720);
        f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, fogCol);
        x.fillStyle = f; x.fillRect(0, base - 40, Wd, 720);
      }
      return c;
    };
    this.mountains = [
      { c: make(11, 470, 90, '#6d4a8f', '#9a6aa6', false, 'rgba(240,140,120,0.55)'), f: 0.08 },
      { c: make(23, 540, 80, '#3f2b66', '#6a4588', false, 'rgba(160,80,130,0.5)'), f: 0.18 },
      { c: make(37, 610, 60, '#1f1638', '#33245a', true, 'rgba(40,20,60,0.4)'), f: 0.32 },
    ];
  }

  // ── 地形タイルを 1 枚の画像に焼き込む / bake the whole tilemap into one image
  buildTiles() {
    const L = this.level, TW = TILE * ART; // 16 art px per tile
    const w = L.W * TW, h = L.H * TW;
    const c = canvas(w, h), x = c.getContext('2d');
    const img = x.createImageData(w, h), d = img.data;
    const R = rng(1234);
    const solid = (tx, ty) => L.get(tx, ty) === SOLID;
    // 空気までの距離 (奥ほど暗く) / distance to air: deeper = darker
    const depth = new Uint8Array(L.W * L.H).fill(9);
    const q = [];
    for (let ty = 0; ty < L.H; ty++) for (let tx = 0; tx < L.W; tx++) if (!solid(tx, ty)) { depth[ty * L.W + tx] = 0; q.push(tx, ty); }
    for (let i = 0; i < q.length; i += 2) {
      const tx = q[i], ty = q[i + 1], dd = depth[ty * L.W + tx];
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = tx + ax, ny = ty + ay;
        if (nx < 0 || ny < 0 || nx >= L.W || ny >= L.H) continue;
        if (depth[ny * L.W + nx] > dd + 1) { depth[ny * L.W + nx] = dd + 1; q.push(nx, ny); }
      }
    }
    const stoneL = hex('#6a5d94'), stoneM = hex('#463c6e'), stoneD = hex('#221b3d'), stoneDeep = hex('#120d24');
    const grassHi = hex('#c6f57e'), grass = hex('#6fcf55'), grassD = hex('#2f7d45'), moss = hex('#3e8a56');
    const put = (px, py, col, a = 255) => {
      if (px < 0 || py < 0 || px >= w || py >= h) return;
      const k = (py * w + px) * 4;
      const t = a / 255;
      d[k] = d[k] * (1 - t) + col[0] * t; d[k + 1] = d[k + 1] * (1 - t) + col[1] * t; d[k + 2] = d[k + 2] * (1 - t) + col[2] * t;
      d[k + 3] = Math.max(d[k + 3], a);
    };
    for (let ty = 0; ty < L.H; ty++) for (let tx = 0; tx < L.W; tx++) {
      const v = L.get(tx, ty);
      const ox = tx * TW, oy = ty * TW;
      if (v === SOLID) {
        const dep = depth[ty * L.W + tx];
        const airU = !solid(tx, ty - 1) && ty > 0, airD = !solid(tx, ty + 1) && ty < L.H - 1;
        const airL = !solid(tx - 1, ty), airR = !solid(tx + 1, ty);
        const grassEdge = Array.from({ length: TW }, () => 3 + Math.floor(R() * 3));
        for (let py = 0; py < TW; py++) for (let px = 0; px < TW; px++) {
          const gy = oy + py, gx = ox + px;
          // レンガ模様 / brick pattern
          const row = Math.floor(gy / 8), off = (row % 2) * 8;
          const mortar = gy % 8 === 0 || (gx + off) % 16 === 0;
          let tdep = dep + (py / TW) * 0.4 - 1;
          let col = tdep <= 0 ? mix(stoneL, stoneM, 0.6) : tdep < 1 ? mix(stoneM, stoneD, tdep) : tdep < 3 ? mix(stoneD, stoneDeep, (tdep - 1) / 2) : stoneDeep;
          if (mortar && dep <= 2) col = mix(col, stoneDeep, 0.55);
          // 石のハイライト / per-brick highlight
          if (!mortar && dep <= 1 && (gy % 8 === 1 || (gx + off) % 16 === 1)) col = mix(col, stoneL, 0.35);
          const n = (R() - 0.5) * 14;
          col = [col[0] + n, col[1] + n, col[2] + n * 1.2];
          if (airL && px < 2) col = mix(col, stoneL, px === 0 ? 0.6 : 0.3);
          if (airR && px > TW - 3) col = mix(col, stoneDeep, 0.5);
          if (airD && py > TW - 3) col = mix(col, stoneDeep, 0.6);
          if (airU) {
            const ge = grassEdge[px];
            if (py < ge) col = py === 0 ? grassHi : py < 2 ? grass : mix(grass, grassD, 0.6);
            else if (py === ge) col = mix(col, grassD, 0.7);
            else if (py < ge + 3 && R() < 0.12) col = moss;
          }
          put(gx, gy, col);
        }
        // 上に生えた草 / grass blades poking into the tile above
        if (airU) for (let px = 0; px < TW; px++) {
          if (R() < 0.35) { const bh = 1 + Math.floor(R() * 3); for (let k = 1; k <= bh; k++) put(ox + px, oy - k, k === bh ? grassHi : grass); }
        }
        // 下に垂れたコケ / moss drips underneath
        if (airD && R() < 0.6) for (let px = 0; px < TW; px++) {
          if (R() < 0.15) { const bh = 1 + Math.floor(R() * 4); for (let k = 0; k < bh; k++) put(ox + px, oy + TW + k, k === bh - 1 ? grassD : moss); }
        }
      } else if (v === SPIKE) {
        const up = L.spikeUp(tx, ty);
        const metal = hex('#d8def5'), metalM = hex('#8f97bf'), metalD = hex('#4a4f78');
        const tip = hex('#ff8fa0');
        for (let s = 0; s < 2; s++) {
          for (let k = 0; k < 13; k++) {
            const half = Math.max(0, Math.floor((13 - k) * 0.31));
            for (let px = 4 - half; px <= 3 + half; px++) {
              let col = px < 3 ? metal : px === 3 ? metalM : metalD;
              if (k > 10) col = tip;
              const py = up ? TW - 1 - k : k;
              put(ox + s * 8 + px, oy + py, col);
            }
          }
        }
        // 根元の金具 / base plate
        for (let px = 0; px < TW; px++) put(ox + px, oy + (up ? TW - 1 : 0), metalD);
      }
    }
    x.putImageData(img, 0, 0);
    this.tileArt = c;
  }

  // ── 草・ツタ・ホタル / dynamic grass, vines, fireflies ───────────────────
  buildDecor() {
    const L = this.level, R = rng(99);
    this.tufts = []; this.vines = []; this.flowers = [];
    for (let ty = 1; ty < L.H; ty++) for (let tx = 0; tx < L.W; tx++) {
      if (L.get(tx, ty) !== SOLID) continue;
      if (L.get(tx, ty - 1) === 0) {
        const n = Math.floor(R() * 3);
        for (let i = 0; i < n; i++) this.tufts.push({ x: tx * TILE + R() * TILE, y: ty * TILE, h: 2 + R() * 3.5, c: R() < 0.5 ? '#8fe36a' : '#5cbf5a', p: R() * 6.28, bend: 0 });
        if (R() < 0.12) this.flowers.push({ x: tx * TILE + 1 + R() * 6, y: ty * TILE, c: ['#ff7bac', '#ffd45e', '#8fd7ff', '#ffffff'][Math.floor(R() * 4)], p: R() * 6.28 });
      }
      if (ty + 1 < L.H && L.get(tx, ty + 1) === 0 && R() < 0.3) {
        this.vines.push({ x: tx * TILE + 1 + R() * 6, y: (ty + 1) * TILE, len: 3 + Math.floor(R() * 6), p: R() * 6.28 });
      }
    }
    this.fireflies = Array.from({ length: 70 }, () => ({ x: R() * L.W * TILE, y: R() * L.H * TILE, p: R() * 6.28, s: 0.5 + R() }));
  }

  buildVignette() {
    const c = canvas(1280, 720), x = c.getContext('2d');
    const g = x.createRadialGradient(640, 360, 260, 640, 360, 820);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,0,25,0.6)');
    x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
    return c;
  }

  // ── エフェクト / effects driven by physics events ────────────────────────
  emit(type, x, y, opts = {}) {
    const P = this.particles;
    const R = Math.random;
    if (type === 'dust') {
      const n = opts.n ?? 8, dir = opts.dir ?? 0;
      for (let i = 0; i < n; i++) { const side = i % 2 ? 1 : -1; P.push({ k: 'dust', x: x + side * R() * 4, y: y - R(), vx: side * (20 + R() * 45) + dir * 30, vy: -R() * 10 - 2, life: 0, max: 0.3 + R() * 0.25, r: 0.8 + R() * 1.2, c: opts.c ?? '#e9dcc6', g: 0 }); }
    } else if (type === 'spark') {
      for (let i = 0; i < (opts.n ?? 10); i++) { const a = R() * 6.28, s = 20 + R() * 70; P.push({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.3 + R() * 0.4, r: 1, c: opts.c ?? '#fff6b0', g: 60 }); }
    } else if (type === 'burst') {
      for (let i = 0; i < 36; i++) { const a = R() * 6.28, s = 40 + R() * 120; P.push({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.5 + R() * 0.5, r: 1.5, c: ['#3fd0c9', '#ff5a6e', '#ffffff'][i % 3], g: 150 }); }
    } else if (type === 'confetti') {
      for (let i = 0; i < 120; i++) { const a = -Math.PI / 2 + (R() - 0.5) * 2.2, s = 80 + R() * 160; P.push({ k: 'confetti', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 2 + R() * 1.5, r: 1.6, c: ['#ffd84a', '#ff5a6e', '#3fd0c9', '#c08bff', '#8fe36a'][i % 5], g: 120, rot: R() * 6, vr: (R() - 0.5) * 20 }); }
    } else if (type === 'slide') {
      P.push({ k: 'dust', x, y, vx: -(opts.dir ?? 0) * 10, vy: -8 - R() * 10, life: 0, max: 0.3, r: 0.8 + R(), c: '#cfe9ff', g: 0 });
    }
  }

  onEvents(p, events, feats) {
    const fx = p.x + p.w / 2, fy = p.y + p.h;
    for (const e of events) {
      if (e.type === 'jump') {
        if (e.dust) this.emit('dust', fx, fy, { n: 10 });
        this.flashes.push({ k: e.coyote ? 'coyote' : e.buffered ? 'buffer' : 'jump', x: fx, y: fy, t: 0, info: e });
      } else if (e.type === 'walljump') {
        if (e.dust) this.emit('dust', fx - e.dir * 4, p.y + p.h / 2, { n: 10, dir: e.dir, c: '#d6e8ff' });
        this.flashes.push({ k: 'wall', x: fx, y: p.y + p.h / 2, t: 0, dir: e.dir });
        this.ghostTimer = 0.25;
      } else if (e.type === 'land') {
        if (e.dust) this.emit('dust', fx, fy, { n: Math.round(6 + e.speed / 20) });
        if (e.speed > 250) this.shake = Math.min(3, e.speed / 150);
      } else if (e.type === 'corner') {
        this.flashes.push({ k: 'corner', x: e.x + p.w / 2, y: e.y, t: 0, dx: e.dx });
        this.emit('spark', e.x + p.w / 2, e.y, { n: 5, c: '#ffd84a' });
      } else if (e.type === 'ledge') {
        this.flashes.push({ k: 'ledge', x: e.x + p.w / 2, y: e.y + p.h, t: 0, dy: e.dy });
      } else if (e.type === 'bonk') {
        this.flashes.push({ k: 'bonk', x: fx, y: p.y, t: 0 });
      }
    }
    if (p.wallSliding && Math.random() < 0.5) this.emit('slide', p.x + (p.facing > 0 ? p.w : 0), p.y + p.h * 0.5, { dir: p.facing });
  }

  // ── 毎フレーム更新 / per-frame update ────────────────────────────────────
  update(dt, p, rx, ry) {
    this.time += dt;
    // カメラ: 進行方向を少し先読み / camera with a little look-ahead
    const L = this.level;
    const tx = rx + p.w / 2 - VIEW_W / 2 + p.facing * 18;
    const ty = ry + p.h / 2 - VIEW_H / 2 - 10;
    this.cam.x += (tx - this.cam.x) * (1 - Math.exp(-dt * 5));
    this.cam.y += (ty - this.cam.y) * (1 - Math.exp(-dt * 6));
    this.cam.x = clamp(this.cam.x, 0, L.W * TILE - VIEW_W);
    this.cam.y = clamp(this.cam.y, 0, L.H * TILE - VIEW_H);
    this.shake = Math.max(0, this.shake - dt * 12);

    for (const q of this.particles) {
      q.life += dt; q.vx *= Math.pow(0.04, dt); q.vy += q.g * dt; if (q.k === 'dust') q.vy *= Math.pow(0.1, dt);
      q.x += q.vx * dt; q.y += q.vy * dt; if (q.rot !== undefined) q.rot += q.vr * dt;
    }
    this.particles = this.particles.filter((q) => q.life < q.max);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter((f) => f.t < 1.6);

    // 残像 / afterimages after a wall kick
    if (this.ghostTimer > 0) {
      this.ghostTimer -= dt;
      if ((this.ghostSkip = (this.ghostSkip || 0) + 1) % 2 === 0) this.ghosts.push({ x: rx, y: ry, facing: p.facing, sx: p.sx, sy: p.sy, t: 0 });
    }
    for (const g of this.ghosts) g.t += dt;
    this.ghosts = this.ghosts.filter((g) => g.t < 0.3);

    this.updateScarf(dt, p, rx, ry);
    for (const t of this.tufts) {
      const dx = t.x - (rx + p.w / 2), dy = Math.abs(t.y - (ry + p.h));
      const push = dy < 6 && Math.abs(dx) < 7 ? Math.sign(dx) * (1 - Math.abs(dx) / 7) * 1.1 : 0;
      t.bend += (push - t.bend) * Math.min(1, dt * 10);
    }
    if (this.banner) { this.banner.t += dt; if (this.banner.t > 3) this.banner = null; }
  }

  // マフラーの紐: ベルレ積分で揺らす / scarf rope integrated with Verlet
  updateScarf(dt, p, rx, ry) {
    const ax = rx + p.w / 2 - p.facing * 1.5, ay = ry + p.h - 6.5 * p.sy;
    const N = 8, seg = 1.7;
    if (!this.scarf || this.scarfReset) {
      this.scarf = Array.from({ length: N }, (_, i) => ({ x: ax - p.facing * i * seg, y: ay, px: ax - p.facing * i * seg, py: ay }));
      this.scarfReset = false;
    }
    const s = this.scarf;
    s[0].x = ax; s[0].y = ay; s[0].px = ax; s[0].py = ay;
    const wind = Math.sin(this.time * 2.3) * 6 + 4;
    for (let i = 1; i < N; i++) {
      const q = s[i];
      const vx = (q.x - q.px) * 0.9, vy = (q.y - q.py) * 0.9;
      q.px = q.x; q.py = q.y;
      q.x += vx + (-p.facing * 6 + wind * 0.3) * dt * dt * 60;
      q.y += vy + 30 * dt * dt + Math.sin(this.time * 9 + i) * 0.04;
    }
    for (let it = 0; it < 4; it++) for (let i = 1; i < N; i++) {
      const a = s[i - 1], b = s[i];
      const dx = b.x - a.x, dy = b.y - a.y, dd = Math.hypot(dx, dy) || 0.001;
      const k = (dd - seg) / dd;
      b.x -= dx * k; b.y -= dy * k;
    }
  }

  // ========================================================================
  //  描画 / draw
  // ========================================================================
  draw(state) {
    const { ctx } = this;
    const { p, rx, ry, debug, feats } = state;
    const sh = this.shake;
    const camX = Math.round((this.cam.x + (Math.random() - 0.5) * sh) * ART) / ART;
    const camY = Math.round((this.cam.y + (Math.random() - 0.5) * sh) * ART) / ART;
    const S = SCALE;
    const wx = (x) => (x - camX) * S, wy = (y) => (y - camY) * S;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 空 / sky
    ctx.drawImage(this.sky, 0, 0);
    const t = this.time;
    for (const s of this.stars) {
      ctx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.sp + s.p));
      ctx.fillStyle = '#fff8e8'; ctx.fillRect(Math.round(s.x / 2) * 2, Math.round(s.y / 2) * 2, s.s, s.s);
    }
    ctx.globalAlpha = 1;
    const vy = (camY - (this.level.H * TILE - VIEW_H)) * S;
    for (const c of this.clouds) {
      const x = ((c.x + t * c.sp - camX * S * 0.05) % 2600 + 2600) % 2600 - 300;
      this.drawCloud(x, c.y - vy * 0.04, c.w, c.a);
    }
    for (const m of this.mountains) {
      const w = m.c.width;
      const ox = -(((camX * S * m.f) % w) + w) % w;
      const oy = -vy * m.f * 0.6;
      ctx.drawImage(m.c, ox, oy); ctx.drawImage(m.c, ox + w, oy);
    }

    ctx.setTransform(ZOOM, 0, 0, ZOOM, 0, 0); // ここからワールド座標 / world layers are zoomed
    // 奥のホタル / background fireflies (additive)
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.fireflies) {
      const x = f.x + Math.sin(t * 0.7 * f.s + f.p) * 12, y = f.y + Math.cos(t * 0.9 * f.s + f.p) * 8;
      const sx = wx(x), sy = wy(y);
      if (sx < -20 || sy < -20 || sx > 1300 || sy > 740) continue;
      const a = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2 * f.s + f.p));
      ctx.globalAlpha = a * 0.6; ctx.drawImage(this.glow.green, sx - 14, sy - 14, 28, 28);
      ctx.globalAlpha = a; ctx.fillStyle = '#eaffb0'; ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    // ツタ (地形の後ろ) / vines
    ctx.lineWidth = 2;
    for (const v of this.vines) {
      const sx = wx(v.x), sy = wy(v.y);
      if (sx < -40 || sx > 1320 || sy < -60 || sy > 760) continue;
      let x = sx, y = sy;
      for (let i = 0; i < v.len; i++) {
        const nx = sx + Math.sin(t * 1.5 + v.p + i * 0.5) * i * 0.9, ny = y + 6;
        ctx.strokeStyle = i % 2 ? '#3e8a56' : '#5cbf5a';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny); ctx.stroke();
        if (i % 2 === 1) { ctx.fillStyle = '#6fcf55'; ctx.fillRect(Math.round(nx) - (i % 4 === 1 ? 4 : 0), Math.round(ny) - 2, 4, 2); }
        x = nx; y = ny;
      }
    }

    // 地形 / terrain (one baked image)
    ctx.drawImage(this.tileArt, camX * ART, camY * ART, VIEW_W * ART, VIEW_H * ART, 0, 0, VIEW_W * S, VIEW_H * S);

    // 草と花 / grass tufts & flowers
    for (const g of this.tufts) {
      const sx = wx(g.x), sy = wy(g.y);
      if (sx < -10 || sx > 1290 || sy < -10 || sy > 730) continue;
      const sway = Math.sin(t * 2.2 + g.p + g.x * 0.05) * 0.18 + g.bend;
      ctx.strokeStyle = g.c; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + sway * g.h * S, sy - g.h * S * (1 - Math.abs(sway) * 0.3)); ctx.stroke();
    }
    for (const f of this.flowers) {
      const sx = wx(f.x), sy = wy(f.y);
      if (sx < -10 || sx > 1290 || sy < -10 || sy > 730) continue;
      const sw = Math.sin(t * 2 + f.p) * 2;
      ctx.fillStyle = '#3e8a56'; ctx.fillRect(sx, sy - 10, 2, 10);
      ctx.fillStyle = f.c; ctx.fillRect(sx - 2 + sw, sy - 14, 6, 2); ctx.fillRect(sx + sw, sy - 16, 2, 6);
      ctx.fillStyle = '#fff2a0'; ctx.fillRect(sx + sw, sy - 14, 2, 2);
    }

    this.drawObjects(state, wx, wy);

    // 残像 / ghosts
    for (const g of this.ghosts) {
      ctx.globalAlpha = (1 - g.t / 0.3) * 0.45;
      this.drawPlayer(wx(g.x + p.w / 2), wy(g.y + p.h), { ...p, facing: g.facing, sx: g.sx, sy: g.sy }, true);
    }
    ctx.globalAlpha = 1;

    // マフラー → プレイヤー / scarf then player
    if (!state.dead) {
      this.drawScarf(wx, wy);
      this.drawPlayer(wx(rx + p.w / 2), wy(ry + p.h), p, false, state);
    }

    // パーティクル / particles
    for (const q of this.particles) {
      const a = 1 - q.life / q.max, sx = wx(q.x), sy = wy(q.y);
      if (q.k === 'dust') {
        ctx.globalAlpha = a * 0.85; ctx.fillStyle = q.c;
        const r = q.r * (1 + q.life * 1.5) * S * 0.5;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      } else if (q.k === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a; ctx.fillStyle = q.c; ctx.fillRect(Math.round(sx), Math.round(sy), 4, 4);
        ctx.globalAlpha = a * 0.5; ctx.drawImage(this.glow.white, sx - 8, sy - 8, 20, 20);
        ctx.globalCompositeOperation = 'source-over';
      } else {
        ctx.globalAlpha = Math.min(1, a * 2); ctx.fillStyle = q.c;
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(q.rot); ctx.fillRect(-4, -2, 8, 4); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    this.drawLighting(state, wx, wy);
    if (debug) this.drawDebug(state, wx, wy);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.vignette, 0, 0);
    this.drawHUD(state);
  }

  drawCloud(x, y, w, a) {
    const ctx = this.ctx;
    ctx.globalAlpha = a; ctx.fillStyle = '#ffd6e6';
    for (let i = 0; i < 5; i++) {
      const cx = x + (i / 4) * w, r = w * (0.16 + 0.1 * Math.sin(i * 2.1));
      ctx.beginPath(); ctx.ellipse(cx, y - r * 0.2, r, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawObjects(state, wx, wy) {
    const ctx = this.ctx, t = this.time, L = this.level, S = SCALE;
    // ランタン / spirit lanterns
    for (const l of L.lanterns) {
      const sx = wx(l.x), sy = wy(l.y + Math.sin(t * 1.8 + l.x) * 1.2);
      if (sx < -60 || sx > 1340 || sy < -60 || sy > 780) continue;
      ctx.fillStyle = '#3a2a4a'; ctx.fillRect(sx - 1, sy - 22, 2, 10);
      ctx.fillStyle = '#5b3f2e'; ctx.fillRect(sx - 8, sy - 12, 16, 4); ctx.fillRect(sx - 8, sy + 8, 16, 4);
      ctx.fillStyle = '#ffcf6b'; ctx.fillRect(sx - 6, sy - 8, 12, 16);
      ctx.fillStyle = '#fff3c4'; ctx.fillRect(sx - 2, sy - 4, 4, 8);
      ctx.fillStyle = '#5b3f2e'; ctx.fillRect(sx - 1, sy - 8, 2, 16);
    }
    // 看板 / signs (with a text bubble when the player is near)
    for (const s of L.signs) {
      const sx = wx(s.x), sy = wy(s.y);
      if (sx < -400 || sx > 1680) continue;
      ctx.fillStyle = '#4a2f22'; ctx.fillRect(sx - 2, sy - 22, 4, 22);
      ctx.fillStyle = '#9a6a43'; ctx.fillRect(sx - 14, sy - 36, 28, 18);
      ctx.fillStyle = '#c38c5a'; ctx.fillRect(sx - 14, sy - 36, 28, 4);
      ctx.fillStyle = '#5b3a26'; ctx.fillRect(sx - 8, sy - 30, 16, 2); ctx.fillRect(sx - 8, sy - 25, 12, 2);
      const near = Math.abs(state.rx + 4 - s.x) < 36 && Math.abs(state.ry + 11 - s.y) < 30;
      s.fade = clamp((s.fade || 0) + (near ? 0.08 : -0.08), 0, 1);
      if (s.fade > 0) this.bubble(sx, sy - 46 - (1 - s.fade) * 8, this.lang === 'ja' ? s.ja : s.en, s.fade);
    }
    // チェックポイント / checkpoints
    for (const c of L.checkpoints) {
      const sx = wx(c.x + 4), sy = wy(c.y + 11);
      if (sx < -60 || sx > 1340) continue;
      ctx.fillStyle = '#4a4068'; ctx.fillRect(sx - 12, sy - 8, 24, 8);
      ctx.fillStyle = '#6a5d94'; ctx.fillRect(sx - 10, sy - 10, 20, 2);
      const col = c.active ? ['#8fffc0', '#2fd38a'] : ['#9fb4ff', '#4a5fbf'];
      const fl = Math.sin(t * 8 + c.x) * 2;
      ctx.fillStyle = col[1]; ctx.fillRect(sx - 6, sy - 26 + fl, 12, 16 - fl);
      ctx.fillStyle = col[0]; ctx.fillRect(sx - 2, sy - 32 + fl, 4, 20 - fl);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = c.active ? 0.9 : 0.4;
      ctx.drawImage(c.active ? this.glow.green : this.glow.cyan, sx - 40, sy - 60, 80, 80);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // 宝石 / gems
    for (const g of L.gems) {
      if (g.got) continue;
      const sx = wx(g.x), sy = wy(g.y + Math.sin(t * 3 + g.x) * 1.5);
      if (sx < -40 || sx > 1320 || sy < -40 || sy > 760) continue;
      const w = Math.abs(Math.cos(t * 2.5 + g.x)) * 10 + 2;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6 + 0.3 * Math.sin(t * 5 + g.x);
      ctx.drawImage(this.glow.pink, sx - 30, sy - 30, 60, 60);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ff5fb4';
      ctx.beginPath(); ctx.moveTo(sx, sy - 14); ctx.lineTo(sx + w, sy); ctx.lineTo(sx, sy + 14); ctx.lineTo(sx - w, sy); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd0ee';
      ctx.beginPath(); ctx.moveTo(sx, sy - 14); ctx.lineTo(sx + w * 0.4, sy - 2); ctx.lineTo(sx, sy + 4); ctx.lineTo(sx - w * 0.5, sy - 2); ctx.closePath(); ctx.fill();
      if (Math.sin(t * 4 + g.x) > 0.92) { ctx.fillStyle = '#fff'; ctx.fillRect(sx + 6, sy - 14, 2, 6); ctx.fillRect(sx + 4, sy - 12, 6, 2); }
    }
    // ゴールの門 / goal gate
    const gx = wx(L.goal.x + 4), gy = wy(L.goal.y);
    if (gx > -200 && gx < 1480) {
      ctx.fillStyle = '#2b2346'; ctx.fillRect(gx - 40, gy - 96, 12, 96); ctx.fillRect(gx + 28, gy - 96, 12, 96);
      ctx.fillStyle = '#6a5d94'; ctx.fillRect(gx - 48, gy - 108, 96, 14);
      ctx.fillStyle = '#8e80c0'; ctx.fillRect(gx - 48, gy - 108, 96, 4);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 14; i++) {
        const a = t * 1.6 + i * 0.45, r = 20 + 6 * Math.sin(t * 2 + i);
        const px = gx + Math.cos(a) * r, py = gy - 48 + Math.sin(a) * r * 1.6;
        ctx.globalAlpha = 0.7; ctx.drawImage(i % 2 ? this.glow.cyan : this.glow.pink, px - 12, py - 12, 24, 24);
      }
      ctx.globalAlpha = 0.5; ctx.drawImage(this.glow.white, gx - 60, gy - 110, 120, 120);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }

  bubble(cx, by, text, a) {
    const ctx = this.ctx;
    ctx.font = '600 14px "Hiragino Sans","Noto Sans JP","Yu Gothic",system-ui,sans-serif';
    const tw = ctx.measureText(text).width, pw = tw + 20, ph = 28;
    let x = Math.round(cx - pw / 2), y = Math.round(by - ph);
    x = clamp(x, 6, 1280 / ZOOM - pw - 6);
    ctx.globalAlpha = a * 0.92;
    ctx.fillStyle = '#1b1430'; ctx.fillRect(x - 2, y - 2, pw + 4, ph + 4);
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(x, y, pw, ph);
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(Math.round(cx) - 6, y + ph, 12, 6);
    ctx.globalAlpha = a; ctx.fillStyle = '#2a2140'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 10, y + ph / 2 + 1);
    ctx.globalAlpha = 1;
  }

  drawScarf(wx, wy) {
    const ctx = this.ctx, s = this.scarf;
    if (!s) return;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < s.length; i++) {
        const w = (pass === 0 ? 10 : 6) * (1 - i / s.length * 0.55);
        ctx.strokeStyle = pass === 0 ? '#9c1f3c' : '#ff5a6e';
        ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(wx(s[i - 1].x), wy(s[i - 1].y) - (pass ? 1 : 0)); ctx.lineTo(wx(s[i].x), wy(s[i].y) - (pass ? 1 : 0)); ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }

  // プレイヤー: 足元を原点に、スケールは足元基準 / sprite scaled from the feet
  drawPlayer(fx, fy, p, ghost, state) {
    const ctx = this.ctx, t = this.time;
    ctx.save();
    ctx.translate(Math.round(fx), Math.round(fy));
    ctx.scale(p.sx * p.facing, p.sy);
    ctx.scale(SCALE / ART, SCALE / ART); // 1 art px = 2 logical px
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
    if (ghost) {
      R(-6, -21, 12, 18, '#7ff0ff'); R(-5, -3, 4, 3, '#7ff0ff'); R(1, -3, 4, 3, '#7ff0ff');
      ctx.restore(); return;
    }
    const running = p.grounded && Math.abs(p.vx) > 1;
    const ph = running ? Math.floor(t * 12) % 4 : 0;
    const air = !p.grounded;
    // 足 / boots
    const boot = '#2b2140';
    if (air) {
      if (p.vy < 0) { R(-5, -4, 4, 3, boot); R(1, -5, 4, 3, boot); }
      else { R(-6, -3, 4, 3, boot); R(2, -3, 4, 3, boot); }
    } else if (running) {
      const o = [[0, 2], [1, 0], [2, -1], [1, 0]][ph];
      R(-5 + o[0], -3, 4, 3, boot); R(1 - o[0], -3 - (ph === 2 ? 1 : 0), 4, 3, boot);
    } else { R(-5, -3, 4, 3, boot); R(1, -3, 4, 3, boot); }
    const bob = running && ph % 2 === 1 ? -1 : 0;
    ctx.translate(0, bob);
    // マント / cloak
    const c0 = '#1f6f7f', c1 = '#2fb3b0', c2 = '#55e0cf', c3 = '#a8fff0';
    R(-7, -13, 14, 10, c0);
    R(-6, -14, 12, 11, c1);
    R(-6, -14, 3, 10, c0);            // 背中側の影 / shadow on the back
    R(3, -13, 2, 8, c2);              // 前側の光 / front highlight
    R(-6, -4, 12, 1, c0);
    // フード / hood
    R(-6, -22, 12, 9, c1);
    R(-5, -23, 9, 1, c2);
    R(-7, -20, 1, 6, c0);
    R(-6, -22, 2, 8, c0);
    R(2, -22, 3, 1, c3);
    // 顔 / face
    R(-1, -20, 6, 6, '#ffe3c4');
    R(-1, -15, 6, 1, '#f2b99a');
    const blink = (t % 3.7) < 0.12;
    const eyeY = p.vy > 60 && air ? -18 : -19;
    if (blink) { R(0, eyeY + 1, 2, 1, '#1b1b2f'); R(3, eyeY + 1, 2, 1, '#1b1b2f'); }
    else { R(0, eyeY, 2, 3, '#1b1b2f'); R(3, eyeY, 2, 3, '#1b1b2f'); R(0, eyeY, 1, 1, '#ffffff'); R(3, eyeY, 1, 1, '#ffffff'); }
    R(5, -17, 1, 1, '#ff9fb0');      // ほっぺ / blush
    // マフラーの結び目 / scarf knot
    R(-5, -14, 11, 3, '#ff5a6e'); R(-5, -12, 11, 1, '#9c1f3c');
    // 壁ずり中は腕を壁に / arm on the wall while sliding
    if (p.wallSliding) { R(5, -12, 3, 3, c2); }
    else if (air && p.vy < 0) { R(5, -16, 2, 4, c2); R(-8, -13, 2, 4, c0); }
    ctx.restore();
  }

  // 光と闇 / lighting: darken everything, punch holes for lights, add glow
  drawLighting(state, wx, wy) {
    const l = this.lctx, ctx = this.ctx, t = this.time, L = this.level;
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, 1280, 720);
    // 高いところほど明るい (夕焼けの空) / deeper = darker
    const g = l.createLinearGradient(0, 0, 0, 720);
    const depth = clamp(this.cam.y / (L.H * TILE - VIEW_H), 0, 1);
    g.addColorStop(0, `rgba(12,4,30,${0.15 + depth * 0.2})`);
    g.addColorStop(1, `rgba(12,4,30,${0.35 + depth * 0.25})`);
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.fillStyle = g; l.fillRect(0, 0, 1280, 720);
    l.setTransform(ZOOM, 0, 0, ZOOM, 0, 0);
    l.globalCompositeOperation = 'destination-out';
    const hole = (x, y, r, a = 1) => { l.globalAlpha = a; l.drawImage(this.glow.white, x - r, y - r, r * 2, r * 2); };
    hole(wx(state.rx + 4), wy(state.ry + 5), 260, 0.9);
    for (const ln of L.lanterns) hole(wx(ln.x), wy(ln.y), 220 + Math.sin(t * 7 + ln.x) * 10, 0.95);
    for (const c of L.checkpoints) hole(wx(c.x + 4), wy(c.y), 140, 0.7);
    hole(wx(L.goal.x + 4), wy(L.goal.y - 12), 300, 1);
    l.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.light, 0, 0);
    ctx.setTransform(ZOOM, 0, 0, ZOOM, 0, 0);
    // 暖色のグロー / warm additive glow
    ctx.globalCompositeOperation = 'lighter';
    for (const ln of L.lanterns) {
      const sx = wx(ln.x), sy = wy(ln.y);
      if (sx < -200 || sx > 1480 || sy < -200 || sy > 920) continue;
      ctx.globalAlpha = 0.55 + Math.sin(t * 9 + ln.x) * 0.06;
      ctx.drawImage(this.glow.warm, sx - 90, sy - 90, 180, 180);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // ── デバッグ表示: 技術の可視化 / debug overlay that visualises each technique
  drawDebug(state, wx, wy) {
    const ctx = this.ctx, { p, rx, ry, params: P, feats } = state, S = SCALE;
    // 軌跡 / trajectory coloured by phase
    for (let i = 0; i < this.trail.length; i++) {
      const q = this.trail[i];
      ctx.globalAlpha = 0.25 + 0.75 * (i / this.trail.length);
      ctx.fillStyle = PHASE_COLORS[q.phase] || '#fff';
      ctx.fillRect(Math.round(wx(q.x)) - 3, Math.round(wy(q.y)) - 3, 6, 6);
    }
    ctx.globalAlpha = 1;
    // 当たり判定 / hitbox (never scaled)
    ctx.strokeStyle = '#5dff8a'; ctx.lineWidth = 2;
    ctx.strokeRect(wx(rx) + 1, wy(ry) + 1, p.w * S - 2, p.h * S - 2);
    // 壁プローブ / wall probes (3px reach)
    if (feats.wallJump && !p.grounded) {
      for (const d of [-1, 1]) {
        const on = p.wallDir === d;
        // 3px 先の判定線 / probe line at the 3px reach
        ctx.fillStyle = on ? 'rgba(255,216,74,0.95)' : 'rgba(255,255,255,0.35)';
        const x0 = d > 0 ? wx(rx + p.w + P.wallCheck) - 2 : wx(rx - P.wallCheck);
        ctx.fillRect(x0, wy(ry + 2), 2, (p.h - 4) * S);
        ctx.fillRect(d > 0 ? wx(rx + p.w) : x0, wy(ry + p.h / 2) - 1, P.wallCheck * S, 2);
      }
    }
    // タイマーバー / timer bars above the head
    const bars = [];
    const coyoteMax = Math.round(P.coyoteTime * P.tps), bufMax = Math.round(P.bufferTime * P.tps);
    if (feats.coyote && !p.grounded && p.airTicks <= coyoteMax) bars.push(['COYOTE', 1 - p.airTicks / coyoteMax, '#ff9f43']);
    if (feats.buffer && p.pressTicks <= bufMax) bars.push(['BUFFER', 1 - p.pressTicks / bufMax, '#ff6fb5']);
    if (p.varJumpTicks > 0) bars.push(['HOLD', p.varJumpTicks / Math.round(P.varJumpTime * P.tps), '#ffd84a']);
    if (p.kickTicks > 0) bars.push(['KICK', p.kickTicks / Math.round(P.wallForceTime * P.tps), '#4affc3']);
    ctx.font = 'bold 10px ui-monospace,Menlo,monospace'; ctx.textBaseline = 'middle';
    bars.forEach(([name, v, c], i) => {
      const x = wx(rx + p.w / 2) - 40, y = wy(ry) - 24 - i * 16;
      ctx.fillStyle = 'rgba(10,6,24,0.75)'; ctx.fillRect(x - 2, y - 2, 84, 12);
      ctx.fillStyle = c; ctx.fillRect(x, y, 80 * clamp(v, 0, 1), 8);
      ctx.fillStyle = '#fff'; ctx.fillText(name, x + 86, y + 4);
    });
    // イベントマーカー / event markers
    ctx.font = 'bold 11px ui-monospace,Menlo,monospace';
    for (const f of this.flashes) {
      const a = clamp(1 - f.t / 1.6, 0, 1), sx = wx(f.x), sy = wy(f.y);
      ctx.globalAlpha = a; ctx.lineWidth = 3;
      const ring = (c, label) => {
        ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(sx, sy, 10 + f.t * 30, 0, Math.PI * 2); ctx.stroke();
        if (label) { ctx.fillStyle = c; ctx.fillText(label, sx + 14, sy - 18 - f.t * 20); }
      };
      if (f.k === 'jump') ring('#ffffff');
      else if (f.k === 'coyote') ring('#ff9f43', `COYOTE +${f.info.airTicks}f`);
      else if (f.k === 'buffer') ring('#ff6fb5', `BUFFERED -${f.info.bufferTicks}f`);
      else if (f.k === 'wall') ring('#4affc3', 'WALL KICK');
      else if (f.k === 'bonk') ring('#ff4a5a', 'BONK');
      else if (f.k === 'corner' || f.k === 'ledge') {
        ctx.strokeStyle = ctx.fillStyle = '#ffd84a';
        const horiz = f.k === 'corner';
        const len = (horiz ? f.dx : f.dy) * S * 3;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + (horiz ? len : 0), sy + (horiz ? 0 : len)); ctx.stroke();
        ctx.fillText(horiz ? `CORNER ${f.dx > 0 ? '+' : ''}${f.dx}px` : `LEDGE ${f.dy}px`, sx + 12, sy - 22);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawHUD(state) {
    const ctx = this.ctx, L = this.level;
    const got = L.gems.filter((g) => g.got).length;
    ctx.font = 'bold 22px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif'; ctx.textBaseline = 'middle';
    const pill = (x, text, icon) => {
      const w = ctx.measureText(text).width + 50;
      ctx.fillStyle = 'rgba(16,10,36,0.6)'; ctx.fillRect(x, 18, w, 40);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, 18, w, 2);
      icon(x + 22, 38);
      ctx.fillStyle = '#fff7e6'; ctx.fillText(text, x + 40, 39);
      return x + w + 10;
    };
    let x = 18;
    x = pill(x, `${got} / ${L.gems.length}`, (cx, cy) => { ctx.fillStyle = '#ff5fb4'; ctx.beginPath(); ctx.moveTo(cx, cy - 10); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 10); ctx.lineTo(cx - 7, cy); ctx.fill(); });
    x = pill(x, `${state.deaths}`, (cx, cy) => { ctx.fillStyle = '#e8e0ff'; ctx.fillRect(cx - 7, cy - 8, 14, 11); ctx.fillRect(cx - 5, cy + 3, 10, 5); ctx.fillStyle = '#1b1430'; ctx.fillRect(cx - 4, cy - 4, 3, 3); ctx.fillRect(cx + 1, cy - 4, 3, 3); });
    const tm = state.time, mm = Math.floor(tm / 60), ss = (tm % 60).toFixed(2).padStart(5, '0');
    pill(x, `${mm}:${ss}`, (cx, cy) => { ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#ffd84a'; ctx.fillRect(cx - 1, cy - 6, 2, 7); });
    // ゾーン名のバナー / zone banner
    if (this.banner) {
      const b = this.banner, a = b.t < 0.4 ? b.t / 0.4 : b.t > 2.4 ? 1 - (b.t - 2.4) / 0.6 : 1;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.font = 'bold 40px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(16,10,36,0.55)'; ctx.fillRect(390, 92, 500, 64);
      ctx.fillStyle = '#ffd84a'; ctx.fillRect(390, 92, 500, 3);
      ctx.fillStyle = '#fff7e6'; ctx.fillText(b.text, 640, 126);
      ctx.textAlign = 'left'; ctx.globalAlpha = 1;
    }
    if (state.finished) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(16,10,36,0.6)'; ctx.fillRect(340, 260, 600, 170);
      ctx.fillStyle = '#ffd84a'; ctx.font = 'bold 54px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif';
      ctx.fillText(this.lang === 'ja' ? 'クリア！' : 'CLEAR!', 640, 312);
      ctx.fillStyle = '#fff7e6'; ctx.font = 'bold 24px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif';
      ctx.fillText(`${mm}:${ss}   ◆ ${got}/${L.gems.length}   ✕ ${state.deaths}`, 640, 368);
      ctx.font = '18px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif';
      ctx.fillText(this.lang === 'ja' ? 'R キーでもう一度' : 'Press R to play again', 640, 404);
      ctx.textAlign = 'left';
    }
  }
}
