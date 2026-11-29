// ============================================================================
//  main.js — ゲームループ・入力・UI
//  Game loop (fixed 60 Hz timestep), input latching, feature toggles and UI.
// ============================================================================
import { PARAMS, FEATURES, allFeatures, createPlayer, step, NEVER } from './physics.js';
import { buildLevel, TILE } from './level.js';
import { Renderer, PHASE_COLORS } from './render.js';
import { Sfx } from './sfx.js';

const cv = document.getElementById('game');
const level = buildLevel();
const R = new Renderer(cv, level);
const sfx = new Sfx();

const STORE = 'jump-lab-v1';
const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
const state = {
  p: createPlayer(level.start.x, level.start.y),
  feats: { ...allFeatures(true), ...(saved.feats || {}) },
  params: PARAMS,
  debug: saved.debug ?? true,
  lang: saved.lang || (navigator.language?.startsWith('ja') ? 'ja' : 'en'),
  deaths: 0, time: 0, finished: false, dead: false, deadTimer: 0,
  checkpoint: { ...level.start },
  zone: -1,
  rx: level.start.x, ry: level.start.y, px: level.start.x, py: level.start.y,
  stats: { jumps: 0, coyote: 0, buffer: 0, corner: 0, ledge: 0, wall: 0, bonk: 0 },
};
R.lang = state.lang;
const persist = () => localStorage.setItem(STORE, JSON.stringify({ feats: state.feats, debug: state.debug, lang: state.lang }));

// ── 入力: 押下はラッチして次の物理 tick で消費する ───────────────────────────
// Input: presses are latched and consumed by the next physics tick, so a tap
// shorter than one rendered frame is never lost (the article's "count ticks,
// not frames" pitfall).
const keys = new Set();
let jumpLatch = false;
const JUMP = ['Space', 'KeyZ', 'KeyC', 'ArrowUp', 'KeyW', 'KeyK'];
const LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'];
const touch = { l: false, r: false, j: false };

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;
  sfx.unlock();
  if ([...JUMP, ...LEFT, ...RIGHT, 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (JUMP.includes(e.code)) jumpLatch = true;
  const ft = FEATURES.find((f) => f.key === e.key);
  if (ft) toggleFeature(ft.id);
  if (e.code === 'KeyG') { state.debug = !state.debug; syncUI(); persist(); }
  if (e.code === 'KeyL') { setLang(state.lang === 'ja' ? 'en' : 'ja'); }
  if (e.code === 'KeyR') restart();
  if (e.code === 'KeyM') { sfx.muted = !sfx.muted; syncUI(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function readInput() {
  const l = LEFT.some((k) => keys.has(k)) || touch.l, r = RIGHT.some((k) => keys.has(k)) || touch.r;
  const inp = { x: (r ? 1 : 0) - (l ? 1 : 0), jumpPressed: jumpLatch, jumpHeld: JUMP.some((k) => keys.has(k)) || touch.j };
  jumpLatch = false;
  return inp;
}

// ── 1 tick 分のゲーム処理 / one physics tick of game logic ─────────────────
function tick(inp) {
  const p = state.p, dt = 1 / PARAMS.tps;
  state.px = p.x; state.py = p.y;
  if (state.dead) {
    state.deadTimer -= dt;
    if (state.deadTimer <= 0) respawn();
    return;
  }
  if (!state.finished) state.time += dt;
  step(p, inp, level, state.feats);
  R.onEvents(p, p.events, state.feats);
  for (const e of p.events) {
    if (e.type === 'jump') { state.stats.jumps++; if (e.coyote) state.stats.coyote++; if (e.buffered) state.stats.buffer++; sfx.jump(); }
    if (e.type === 'walljump') { state.stats.wall++; if (e.buffered) state.stats.buffer++; sfx.wall(); }
    if (e.type === 'corner') { state.stats.corner++; sfx.nudge(); }
    if (e.type === 'ledge') { state.stats.ledge++; sfx.nudge(); }
    if (e.type === 'bonk') { state.stats.bonk++; sfx.bonk(); }
    if (e.type === 'land' && e.speed > 60) sfx.land(e.speed);
  }
  R.trail.push({ x: p.x + p.w / 2, y: p.y + p.h, phase: p.phase });
  if (R.trail.length > 150) R.trail.shift();

  // トゲ・落下 / hazards
  if (level.touchesSpike(p.x, p.y, p.w, p.h) || p.y > level.H * TILE + 16) return die();
  // 宝石 / gems
  for (const g of level.gems) {
    if (!g.got && Math.abs(p.x + 4 - g.x) < 7 && Math.abs(p.y + 5.5 - g.y) < 9) { g.got = true; R.emit('spark', g.x, g.y, { n: 18, c: '#ffb0e0' }); sfx.gem(); }
  }
  // チェックポイント / checkpoints
  for (const c of level.checkpoints) {
    if (!c.active && Math.abs(p.x - c.x) < 10 && Math.abs(p.y - c.y) < 12) {
      level.checkpoints.forEach((o) => (o.active = false));
      c.active = true; state.checkpoint = { x: c.x, y: c.y };
      R.emit('spark', c.x + 4, c.y, { n: 14, c: '#8fffc0' }); sfx.checkpoint();
    }
  }
  // ゴール / goal
  if (!state.finished && Math.abs(p.x + 4 - (level.goal.x + 4)) < 10 && p.y + p.h > level.goal.y - 40) {
    state.finished = true; R.emit('confetti', level.goal.x + 4, level.goal.y - 30); sfx.win();
  }
  // ゾーン表示 / zone banner
  const tx = Math.floor((p.x + 4) / TILE);
  const zi = level.zones.findIndex((z) => tx >= z.x0 && tx <= z.x1);
  if (zi !== state.zone && zi >= 0) { state.zone = zi; R.banner = { text: level.zones[zi][state.lang], t: 0 }; }
}

function die() {
  const p = state.p;
  state.dead = true; state.deadTimer = 0.6; state.deaths++;
  R.emit('burst', p.x + 4, p.y + 6); R.shake = 4; sfx.die();
}
function respawn() {
  const p = state.p;
  Object.assign(p, createPlayer(state.checkpoint.x, state.checkpoint.y));
  p.pressTicks = NEVER; // 記事の注意点: リスポーン時にバッファをクリア / clear the buffer on respawn
  state.dead = false; state.px = p.x; state.py = p.y;
  R.scarfReset = true; R.trail.length = 0;
}
function restart() {
  level.gems.forEach((g) => (g.got = false));
  level.checkpoints.forEach((c) => (c.active = false));
  state.checkpoint = { ...level.start }; state.deaths = 0; state.time = 0; state.finished = false;
  Object.keys(state.stats).forEach((k) => (state.stats[k] = 0));
  respawn();
}

// ── ループ: 固定タイムステップ + 描画補間 / fixed timestep + render interpolation
let acc = 0, last = performance.now(), paused = false;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!paused) {
    acc += dt;
    const h = 1 / PARAMS.tps;
    let n = 0;
    while (acc >= h && n < 6) { tick(readInput()); acc -= h; n++; }
    if (n === 6) acc = 0;
    const a = acc / h;
    state.rx = state.px + (state.p.x - state.px) * a;
    state.ry = state.py + (state.p.y - state.py) * a;
    R.update(dt, state.p, state.rx, state.ry);
  }
  R.draw(state);
  if ((frameCount++ & 7) === 0) updateReadout();
  requestAnimationFrame(frame);
}
let frameCount = 0;

// ── UI ──────────────────────────────────────────────────────────────────────
const I18N = {
  ja: { features: '機能トグル', allOn: '全部ON', allOff: '全部OFF', debug: 'デバッグ表示 (G)', sound: 'サウンド (M)', restart: '最初から (R)', stats: '救われた回数', live: 'ライブ値',
        st: { jumps: 'ジャンプ', coyote: 'コヨーテで救済', buffer: '先行入力で救済', corner: '天井の角補正', ledge: '段差補正', wall: '壁ジャンプ', bonk: '頭ゴツン' },
        help: '←→ / AD: 移動　Space / Z / ↑: ジャンプ　1–9,0,-: 機能切替　L: English' },
  en: { features: 'Feature toggles', allOn: 'All ON', allOff: 'All OFF', debug: 'Debug overlay (G)', sound: 'Sound (M)', restart: 'Restart (R)', stats: 'Saves', live: 'Live values',
        st: { jumps: 'Jumps', coyote: 'Coyote saves', buffer: 'Buffered jumps', corner: 'Corner corrections', ledge: 'Ledge corrections', wall: 'Wall jumps', bonk: 'Head bonks' },
        help: '←→ / AD: move   Space / Z / ↑: jump   1–9,0,-: toggle features   L: 日本語' },
};
const $ = (s) => document.querySelector(s);
const featList = $('#features');
for (const f of FEATURES) {
  const li = document.createElement('label');
  li.className = 'feat';
  li.innerHTML = `<input type="checkbox" data-id="${f.id}"><kbd>${f.key}</kbd><span data-ja="${f.ja}" data-en="${f.en}"></span>`;
  li.querySelector('input').addEventListener('change', (e) => { state.feats[f.id] = e.target.checked; persist(); e.target.blur(); });
  featList.appendChild(li);
}
function toggleFeature(id) { state.feats[id] = !state.feats[id]; syncUI(); persist(); }
function setLang(l) { state.lang = l; R.lang = l; syncUI(); persist(); if (state.zone >= 0) R.banner = { text: level.zones[state.zone][l], t: 0.5 }; }
$('#allOn').onclick = (e) => { FEATURES.forEach((f) => (state.feats[f.id] = true)); syncUI(); persist(); e.target.blur(); };
$('#allOff').onclick = (e) => { FEATURES.forEach((f) => (state.feats[f.id] = false)); syncUI(); persist(); e.target.blur(); };
$('#debug').onchange = (e) => { state.debug = e.target.checked; persist(); e.target.blur(); };
$('#sound').onchange = (e) => { sfx.muted = !e.target.checked; e.target.blur(); };
$('#restart').onclick = (e) => { restart(); e.target.blur(); };
$('#lang').onclick = (e) => { setLang(state.lang === 'ja' ? 'en' : 'ja'); e.target.blur(); };

function syncUI() {
  const t = I18N[state.lang];
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t[el.dataset.i18n]; });
  document.querySelectorAll('.feat input').forEach((el) => { el.checked = !!state.feats[el.dataset.id]; });
  document.querySelectorAll('.feat span').forEach((el) => { el.textContent = el.dataset[state.lang]; });
  $('#debug').checked = state.debug;
  $('#sound').checked = !sfx.muted;
  $('#lang').textContent = state.lang === 'ja' ? 'EN' : 'JA';
}
function updateReadout() {
  const p = state.p, t = I18N[state.lang];
  $('#stats').innerHTML = Object.entries(state.stats).map(([k, v]) => `<div><span>${t.st[k]}</span><b>${v}</b></div>`).join('');
  const fmt = (v) => (v >= NEVER / 2 ? '—' : v);
  $('#live').innerHTML = [
    ['phase', `<i style="background:${PHASE_COLORS[p.phase]}"></i>${p.phase}`],
    ['vx', p.vx.toFixed(0)], ['vy', p.vy.toFixed(0)],
    ['airTicks', fmt(p.airTicks)], ['pressTicks', fmt(p.pressTicks)],
    ['varJump', p.varJumpTicks], ['kick', p.kickTicks],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
}

// ── タッチ操作 / touch controls ────────────────────────────────────────────
document.querySelectorAll('[data-touch]').forEach((b) => {
  const k = b.dataset.touch;
  const on = (e) => { e.preventDefault(); sfx.unlock(); touch[k] = true; if (k === 'j') jumpLatch = true; b.classList.add('on'); };
  const off = (e) => { e.preventDefault(); touch[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
});
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

syncUI();
requestAnimationFrame(frame);

// ── 撮影用 API (README の画像を作るのに使用) / scripted-scene API used to
// produce the README screenshots. Deterministic: it steps the simulation
// synchronously with a fixed input script.
window.lab = {
  state, level, R,
  pause(v = true) { paused = v; },
  scene({ x, y, feats, debug = true, script = [], lang }) {
    paused = true;
    if (lang) setLang(lang);
    if (feats) { Object.assign(state.feats, allFeatures(false), feats); syncUI(); }
    state.debug = debug;
    const p = state.p;
    Object.assign(p, createPlayer(x * TILE, y * TILE - 11));
    state.dead = false; state.px = p.x; state.py = p.y;
    state.time = 0; state.finished = false; level.gems.forEach((g) => (g.got = false));
    R.scarfReset = true; R.trail.length = 0; R.particles.length = 0; R.flashes.length = 0; R.ghosts.length = 0;
    R.banner = null; R.cam.x = p.x - 160; R.cam.y = p.y - 100;
    for (let i = 0; i < 90; i++) R.update(1 / 60, p, p.x, p.y); // カメラとマフラーを落ち着かせる
    for (const [ticks, ix, held, press] of script) {
      for (let i = 0; i < ticks; i++) {
        tick({ x: ix, jumpPressed: press && i === 0, jumpHeld: held });
        state.rx = p.x; state.ry = p.y;
        R.update(1 / 60, p, p.x, p.y);
      }
    }
    R.draw(state);
  },
  step([ix, held, press]) {
    tick({ x: ix, jumpPressed: !!press, jumpHeld: !!held });
    state.rx = state.p.x; state.ry = state.p.y;
    R.update(1 / 60, state.p, state.p.x, state.p.y);
    R.draw(state);
  },
  capture() { return cv.toDataURL('image/png'); },
};
