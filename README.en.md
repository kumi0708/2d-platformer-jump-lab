<div align="center">

# ◆ Jump Lab — a playground for platformer jump feel

[日本語](README.md) | **English**

[![Play on GitHub Pages](https://img.shields.io/badge/▶_Play_in_browser-GitHub_Pages-ff5fb4?style=for-the-badge)](https://kumi0708.github.io/2d-platformer-jump-lab/)
![No dependencies](https://img.shields.io/badge/dependencies-0-3fd0c9?style=for-the-badge)
![No image assets](https://img.shields.io/badge/image_assets-0_(all_drawn_in_code)-ffd84a?style=for-the-badge)

<img src="docs/img/demo.webp" width="820" alt="Gameplay">

</div>

A browser game that lets you **toggle each classic jump-feel technique on and off and feel the difference**:
variable jump height, fast fall, apex hang, coyote time, jump buffering, corner correction, ledge correction and wall jumps.

Based on the article [How to make platformer jumps feel good: variable height, coyote time, wall jumps (SpriteCook)](https://www.spritecook.ai/blog/platformer-jump-feel-variable-height-coyote-time-wall-jump).
All numbers are the Celeste values quoted there (8 px tiles, 60 ticks per second).

> **▶ Play now: https://kumi0708.github.io/2d-platformer-jump-lab/**
> (keyboard on desktop, on-screen buttons on phones; it's an easy course with plenty of checkpoints)

---

## Contents

- [How to play](#how-to-play)
- [How it works](#how-it-works)
  - [0. Fixed timestep and input latching](#0-fixed-timestep-and-input-latching)
  - [1. Variable jump height](#1-variable-jump-height)
  - [2. Asymmetric gravity (fast fall + apex hang)](#2-asymmetric-gravity-fast-fall--apex-hang)
  - [3. Coyote time](#3-coyote-time)
  - [4. Jump buffering](#4-jump-buffering)
  - [5. Ceiling corner correction](#5-ceiling-corner-correction)
  - [6. Ledge correction](#6-ledge-correction)
  - [7. Wall jump (+ bonus wall slide)](#7-wall-jump--bonus-wall-slide)
  - [8. Squash & stretch / dust](#8-squash--stretch--dust)
  - [9. Order of operations in one tick](#9-order-of-operations-in-one-tick)
- [Rendering (zero image assets)](#rendering-zero-image-assets)
- [Reading the debug overlay](#reading-the-debug-overlay)
- [Parameters](#parameters)
- [Files and running locally](#files-and-running-locally)

---

## How to play

| Action | Keys |
|---|---|
| Move | `←` `→` / `A` `D` |
| Jump (hold for higher) | `Space` / `Z` / `↑` / `W` |
| Toggle features | `1`–`9`, `0`, `-` (or the checkboxes on the right) |
| Debug overlay | `G` |
| 日本語 / English | `L` |
| Restart / sound | `R` / `M` |

The course has five areas, and each one is built so that one technique really matters.
**Turn everything off and replay the same spot** to see what each technique does.

| Area | What it tests |
|---|---|
| **A. Variable jump** | A tunnel with ceiling spikes. Only a full jump reaches them, so a slightly shorter hop is enough |
| **B. Coyote time** | Two 4-tile gaps. Run to the very edge before you jump, and late jumps still count |
| **C. Corner correction** | Climb through 2-tile holes in three ceilings. Clip a corner and you still slide in |
| **D. Wall jump** | A 4-tile-wide shaft. Wall-kick straight up, or climb the alternating ledges like stairs |
| **E. Finale** | Drop down the platforms, then run past two short spike strips to the goal |

The **Saves** panel counts, live, how many times coyote time, buffering and corner correction actually kicked in.
Most players never notice how often these rescue them.

---

## How it works

All the physics lives in one function, `step()` in [`src/physics.js`](src/physics.js). It has no DOM code, so it also runs in Node.
The charts below come from [`tools/gen-figures.mjs`](tools/gen-figures.mjs), which **runs that same `physics.js`**.
The screenshots were taken with the in-game capture API (`window.lab`), which replays fixed input scripts.

### 0. Fixed timestep and input latching

The article's biggest pitfall is to **count physics ticks, not rendered frames**.
The screen may refresh at 60 Hz or 144 Hz, but physics always steps at 1/60 s.

```js
// main.js — accumulator-based fixed timestep
acc += dt;
while (acc >= 1 / 60) { tick(readInput()); acc -= 1 / 60; }
// rendering interpolates between the previous and current position
state.rx = state.px + (p.x - state.px) * (acc * 60);
```

`keydown` **latches** the jump press, and the next physics tick uses it exactly once.
That way a tap shorter than one frame is never lost.

Positions are **integer pixels plus a sub-pixel remainder**, as in Celeste. The body moves one pixel at a time and checks collision at each step, so it never tunnels through walls.

### 1. Variable jump height

<img src="docs/img/chart-variable-jump.svg" width="820" alt="Variable jump chart">

For up to **0.2 s (12 ticks)** after takeoff, while the button is held, upward speed stays at 105 px/s or more.
On release the hold ends and gravity takes over.

```js
if (p.varJumpTicks > 0) {
  if (input.jumpHeld) { p.varJumpTicks--; p.vy = Math.min(p.vy, -P.jumpSpeed); }
  else p.varJumpTicks = 0;            // released → stop
}
```

| Tap (1 tick) | Full (12+ ticks) |
|:-:|:-:|
| **7 px** (just under a tile) | **26–27 px** (≈ 3.4 tiles) |

The usual alternative is to halve your speed on release. With this method, height instead **scales smoothly with how long you hold**.
Bonking a ceiling also ends the hold, so you can't stick to the ceiling.

<img src="docs/img/variable-jump.webp" width="820" alt="Three jump heights">

> Trail colours: 🟨 hold → 🟧 rise → 🟪 apex → 🟦 fall. Three hold lengths, three heights.

> 💡 With this feature off you always get a full jump. The article's naive 7 px hop is too small to finish the course.

### 2. Asymmetric gravity (fast fall + apex hang)

<img src="docs/img/chart-gravity.svg" width="820" alt="Gravity comparison">

- **Fast fall:** while falling (`vy > 0`), gravity doubles **and the fall cap rises from 160 to 320 px/s**.
  If the cap stays at 160 you hit it almost at once and the change does nothing (an article pitfall).
- **Apex hang:** gravity is halved while `|vy| < 40 px/s` **and jump is held**. Time near the top grows from 4 to 8 ticks, which gives you a moment to aim.

```js
let g = P.gravity, cap = P.maxFall;
if (f.fastFall && p.vy > 0) { g *= 2; cap *= 2; }
if (f.apexHang && Math.abs(p.vy) < 40 && input.jumpHeld) g *= 0.5;
p.vy = Math.min(p.vy + g * dt, cap);
```

| OFF (same gravity both ways) | ON (fast fall + apex hang) |
|:-:|:-:|
| <img src="docs/img/gravity-off.webp" width="400"> | <img src="docs/img/gravity-on.webp" width="400"> |

The rise floats and the fall snaps. Airtime is about the same, but the jump feels much more under your control.

### 3. Coyote time

<img src="docs/img/chart-timers.svg" width="820" alt="Coyote and buffer timeline">

After your feet leave a ledge, jumps still count for **0.1 s (6 ticks)**.
The name comes from the cartoon coyote who runs off a cliff and only falls once he looks down.

```js
p.airTicks = onGround ? 0 : p.airTicks + 1;
const canJump = p.airTicks <= 6;
```

Players often press a few ticks late and still think they jumped at the edge. Without coyote time those falls feel unfair.
The jump itself must close the window (`airTicks = NEVER`), otherwise you could jump twice in the air.

| OFF: a press 5 ticks after leaving is ignored → fall | ON: rescued, `COYOTE +5f` |
|:-:|:-:|
| <img src="docs/img/coyote-off.webp" width="400"> | <img src="docs/img/coyote.webp" width="400"> |

### 4. Jump buffering

A jump pressed **up to 0.1 s before landing** is remembered and fires on the tick you land.

```js
p.pressTicks = input.jumpPressed ? 0 : p.pressTicks + 1;
const wantsJump = p.pressTicks <= 6;
```

Coyote time forgives presses that come too late. Buffering forgives presses that come **too early**, so chains of jumps keep their rhythm.
The buffer is cleared on death and respawn (an article pitfall), so you don't jump on your own right after respawning.

| OFF: an early press is lost | ON: `BUFFERED -3f`, jumps on landing |
|:-:|:-:|
| <img src="docs/img/buffer-off.webp" width="400"> | <img src="docs/img/buffer.webp" width="400"> |

### 5. Ceiling corner correction

<img src="docs/img/chart-corner.svg" width="820" alt="Corner correction diagram">

While rising, if the next move would hit a ceiling, the code first checks whether **a 1–4 px sideways shift** would clear it. If so, it shifts you quietly.

```js
if (f.cornerCorrection && p.vy < 0) {
  const dy = Math.round(p.ry + p.vy * dt);
  if (dy < 0 && hit(0, dy)) {
    const dirs = p.vx > 0 ? [1] : p.vx < 0 ? [-1] : [1, -1];   // direction of travel (both if straight up)
    for (let i = 1; i <= 4; i++) for (const d of dirs)
      if (!hit(d * i, 0) && !hit(d * i, dy)) { p.x += d * i; /* corrected! */ }
  }
}
```

Area C's holes are 16 px wide (twice the player), but a running jump still tends to clip a corner. With correction, offsets up to 4 px simply don't count.

| OFF: 3 px off → `BONK` | ON: `CORNER +3px`, slides into the hole |
|:-:|:-:|
| <img src="docs/img/corner-off.webp" width="400"> | <img src="docs/img/corner.webp" width="400"> |

### 6. Ledge correction

If you hit a wall while moving sideways in the air, and your **feet are within 4 px of the ledge top**, you get lifted onto it.
This stops jumps that fall just short at the toes. It's **never applied on the ground**, or you could walk up steps like a slope.

<img src="docs/img/ledge.webp" width="820" alt="Ledge correction">

> `LEDGE -3px`: a jump that fell 3 px short gets lifted onto the step.

### 7. Wall jump (+ bonus wall slide)

<table><tr>
<td width="50%"><img src="docs/img/chart-walljump.svg" alt="Wall-jump trajectory"></td>
<td width="50%"><img src="docs/img/walljump.webp" alt="Wall-jump clip"></td>
</tr></table>

- In the air, a wall within **3 px** on either side allows a jump. The debug overlay draws this reach as side lines.
- The kick sends you **130 px/s away** from the wall, plus the normal jump speed.
- For **0.16 s (10 ticks)** after a kick, left/right input is ignored. You can't climb one wall; you have to reach the other one.
- Priority: ground/coyote jump → wall jump → gravity. A ground jump always wins.

```js
if (wantsJump && canJump)            doJump(p, 0);           // ground or coyote
else if (wantsJump && p.wallDir)     doJump(p, -p.wallDir);  // wall kick
else if (!onGround)                  applyGravity();
```

**Bonus (not in the article):** a wall slide caps your fall speed at 40 px/s while you push into a wall (key `9` toggles it).

<img src="docs/img/walljump.webp" width="820" alt="Wall-jump screenshot">

### 8. Squash & stretch / dust

- Jump tick: sprite scale `(0.6, 1.4)`, stretched tall
- Landing: `k = min(fallSpeed / 240, 1)`, scale `(lerp(1, 1.6, k), lerp(1, 0.4, k))`, squashed wide
- Each tick the scale eases back toward `(1, 1)` at 1.75 per second
- **Scaling is anchored at the feet and only changes the sprite.** The hitbox never changes; the green debug box is always 8×11 px.
- Dust appears on every jump, and on landings faster than 80 px/s

### 9. Order of operations in one tick

<img src="docs/img/chart-pipeline.svg" width="820" alt="Per-tick pipeline">

**Order matters.** For example, corner correction only works before the move, and the bonk check only works after it.

---

## Rendering (zero image assets)

<img src="docs/img/hero.webp" width="820" alt="In-game scene">

There are no PNGs and no sprite sheets. **Everything is drawn procedurally with Canvas 2D.**

| Element | How it's made |
|---|---|
| **Terrain** | At startup the whole map is baked into one image, written pixel by pixel into ImageData. A BFS finds each tile's distance from open air, and deeper tiles are darker. Brick patterns, noise, grass on top and moss underneath are added like auto-tiles |
| **Background** | Sunset gradient, moon and twinkling stars. Mountains are sums of periodic sine waves, giving **three seamlessly looping parallax layers** |
| **Scarf** | An 8-segment rope pinned at the neck, simulated with **Verlet integration**. It flutters in the wind and trails behind as you run |
| **Grass** | Tufts placed on top surfaces sway, and bend away as the player walks past |
| **Lighting** | A dark layer has light holes cut into it with `destination-out` for the lanterns, the player and the goal, then warm glows are added with `lighter` blending |
| **Particles** | Dust, sparks, confetti and wall-slide specks, plus afterimages after a wall kick |
| **Pixel look** | Internally 1 unit = 6 px. Characters use 3 px dots (2 per unit) and are scaled with `image-rendering: pixelated` |
| **Sound** | Synthesized with WebAudio oscillators and noise. No audio files |

---

## Reading the debug overlay

Toggle it with `G`. It shows **when and how much** each technique stepped in.

<img src="docs/img/demo-debug.webp" width="820" alt="Debug overlay">

| Marker | Meaning |
|---|---|
| Green box | Hitbox (8×11 px, unaffected by squash) |
| Trail colour | 🟨 `hold` variable-jump hold / 🟧 `rise` / 🟪 `apex` apex hang / 🟦 `fall` / 🟩 `wallslide` |
| Bars above head | `COYOTE` window left / `BUFFER` buffer left / `HOLD` variable-jump left / `KICK` wall-kick lock left |
| Side lines | Wall-jump reach (3 px). Yellow = wall detected |
| `COYOTE +5f` | A jump 5 ticks after leaving the ledge was rescued |
| `BUFFERED -3f` | A press 3 ticks before landing fired on touchdown |
| `CORNER +3px` / `LEDGE -3px` | How far corner or ledge correction moved you |
| `BONK` | Head hit a ceiling, which ended the variable jump |

---

## Parameters

From `PARAMS` in `src/physics.js`. Units are **pixels of an 8 px-tile world**; 1 tick = 1/60 s.

| Name | Value | Meaning |
|---|---:|---|
| `runSpeed` | 90 px/s | Run speed |
| `jumpSpeed` | 105 px/s | Jump launch speed |
| `gravity` | 900 px/s² | Gravity |
| `maxFall` | 160 px/s | Terminal fall speed (320 with fast fall) |
| `varJumpTime` | 0.2 s (12 ticks) | Variable-jump hold window |
| `fallFactor` | 2 | Multiplier on fall gravity and fall cap |
| `apexThreshold` | 40 px/s | Speed counted as "at the apex" |
| `coyoteTime` | 0.1 s (6 ticks) | Coyote time |
| `bufferTime` | 0.1 s (6 ticks) | Jump buffer |
| `cornerCorrection` | 4 px | Ceiling corner correction |
| `ledgeCorrection` | 4 px | Ledge correction |
| `wallCheck` | 3 px | Wall-jump reach |
| `wallKick` | 130 px/s | Wall-kick horizontal speed |
| `wallForceTime` | 0.16 s (10 ticks) | Input lock after a wall kick |
| `wallSlideMax` | 40 px/s | [bonus] Wall-slide fall cap |

> 📝 The article says a full hold rises for 18 ticks, but 0.2 s × 60 = 12 ticks.
> Measured here: **12 hold ticks plus about 7 ticks of coasting, peaking on tick 19 at 27 px**. The article's 18 ticks is probably the whole rise, not just the hold.

---

## Files and running locally

```
index.html / style.css     … page and UI
src/physics.js             … ★ all of the jump physics (no DOM)
src/level.js               … the course (built from rectangles) and tile collision
src/render.js              … procedural rendering, particles, lighting, debug overlay
src/main.js                … fixed-timestep loop, input, UI, capture API
src/sfx.js                 … WebAudio sound effects
tools/gen-figures.mjs      … builds the README charts from physics.js
tools/serve.py             … local server (can also save screenshots)
```

There's no build step and no dependencies. The game uses ES modules, so serve it over HTTP instead of opening the file directly.

```bash
python3 tools/serve.py      # → http://localhost:8931
```

```bash
node tools/gen-figures.mjs  # regenerate docs/img/chart-*.svg
```

## License

MIT
