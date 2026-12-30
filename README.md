# Pixel Dungeon Survivor

A top-down pixel-art arena survival game written in plain JavaScript (ES modules) and **WebGL2**.

You are a lone mage locked in a torch-lit dungeon. Waves of slimes, bats and skeletons close in, and each wave
is larger and tougher than the last. Collect XP gems, choose upgrades, and survive as long as you can.

## Features

- Endless waves that grow in size, health, damage and speed
- Three enemy types, plus a King Slime boss every fifth wave
- XP gems and level-ups with a choice of three upgrades
- Dash with a cooldown and a short moment of safety
- Screen shake, hit-flash, damage numbers and pixel particle bursts
- Dithered dungeon lighting with torches and glowing projectiles
- Retro HUD, start screen, pause menu, Game Over screen and saved high score
- All sprites, text and 8-bit sounds are generated in code: no image, font or audio files, and no libraries

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` or arrow keys | Move |
| Mouse | Aim |
| Left mouse button (hold) | Shoot |
| `F` | Toggle auto-fire |
| `Space` | Dash |
| `P` or `Esc` | Pause / resume |
| `M` | Mute / unmute |
| `1` `2` `3` or click | Choose an upgrade |
| Arrow keys + `Enter` | Use the menus without a mouse |

## How to Play

1. Defeat every enemy to clear the wave. You get bonus points, and leftover gems fly to you.
2. Collect gems to fill the XP bar at the top. Each level pauses the game and offers three upgrades.
3. Dash through danger. The bar under your health shows when the dash is ready.
4. Use the pillars: they block projectiles and walking enemies, but bats fly over them.
5. Hearts are rare drops that restore health.

| Enemy | Appears | Behaviour |
| --- | --- | --- |
| Slime | Wave 1 | Slow, moves in hops |
| Bat | Wave 2 | Fast and fragile, weaves from side to side |
| Skeleton | Wave 3 | Tough, hits hard, drops more XP |
| King Slime | Every 5th wave | Boss, fires rings of projectiles |

**Upgrades:** Fire Rate, Move Speed, Multi-Shot, Max HP, Damage and Magnet.

## Technical Implementation

### WebGL2 pipeline

`js/webgl.js` draws each frame in three passes. The first two render into small off-screen framebuffers with one
texel per game pixel.

```
1. Scene    tiles, sprites, particles   ->  scene texture
2. Light    ambient + radial lights     ->  light texture  (additive blending)
3. Present  scene x light, upscaled     ->  canvas
```

- **Texture atlas:** `js/sprites.js` paints all artwork onto one 2D canvas at start-up, and that canvas is uploaded
  as a single texture. Characters are letter-per-pixel maps with a shared palette; tiles and the boss are painted
  by functions.
- **Instanced sprite batch:** all sprites share one quad. Position, size, atlas area, tint, rotation and flash are
  per-instance attributes (`vertexAttribDivisor`), so the whole scene normally takes one `drawArraysInstanced` call.
- **Context loss:** if the browser drops the WebGL context, all GPU resources are rebuilt when it returns.

### Shaders

| Shader | Job |
| --- | --- |
| Sprite vertex | Places and rotates each instance and converts game pixels to clip space |
| Sprite fragment | Samples the atlas, applies the tint, and mixes in white for the hit-flash |
| Light fragment | Draws a soft circle for each light |
| Screen vertex | Covers the screen with one triangle, without a vertex buffer |
| Composite fragment | Multiplies scene by light, dithers the light bands with a 4x4 Bayer matrix, adds the damage glow |

### Pixel scaling

- Every texture uses `gl.NEAREST` filtering, so texels are never blended.
- The game picks the largest **whole-number** scale that fits the window, then widens the view to fill the rest.
  Every game pixel therefore covers the same number of screen pixels.
- The canvas is sized in physical pixels (`devicePixelRatio`), so high-DPI screens stay sharp.
- Sprites and the camera snap to whole game pixels, and anti-aliasing is off.
- The CSS variable `--px` holds the size of one game pixel, so the HTML interface matches the canvas.

### Game loop

`js/main.js` uses a **fixed timestep**. `requestAnimationFrame` measures the time that passed, and the simulation
catches up in steps of exactly 1/60 s, so the game runs at the same speed on every display. Drawing happens once
per display frame.

The game is always in one state: `menu`, `playing`, `paused`, `levelup` or `gameover`. Enemies, projectiles and
waves only move while `playing`. The game pauses itself when the window loses focus.

### Audio and storage

Sounds are built from oscillators, filtered noise and volume envelopes with the Web Audio API. The high score is
kept in `localStorage`.

## Project Structure

```
pixel-dungeon-survivor/
├── index.html        Page shell: canvas, HUD and menu elements
├── css/
│   └── style.css     Pixel-styled HUD and menus, canvas centring
├── js/
│   ├── main.js       Entry point, arena, waves, game states, main loop
│   ├── webgl.js      WebGL2 set-up, shaders, sprite batch, pixel scaling
│   ├── sprites.js    Pixel-art data, bitmap font, texture atlas
│   ├── entities.js   Player, Enemy, Projectile, XPGem, Particle
│   ├── input.js      Keyboard and mouse
│   ├── audio.js      8-bit sound effects
│   └── ui.js         HUD, menus, upgrade cards, high score
└── README.md
```

## How to Run Locally

The game uses ES modules, which browsers block when a page is opened directly from disk. Use a local web server:

**VS Code:** install the *Live Server* extension, right-click `index.html` and choose *Open with Live Server*.

**Python:** run this in the project folder, then open <http://localhost:8000>.

```bash
python3 -m http.server 8000
```

A current version of Chrome, Edge, Firefox or Safari with WebGL2 is required.

**GitHub Pages:** in the repository, go to *Settings > Pages*, choose *Deploy from a branch*, and select `main` and
`/ (root)`. The game is then playable online.

## Credits

- **Developer:** Guelitone Wayne Mocorro
- **Course:** CCC181
- Created for university **Lab 3**.
- Developed with the help of Claude Code, an AI coding assistant.
- The font follows the classic 5x7 LCD character set. All other artwork and all sounds are original and made in code.


## Future Improvements

- Background music and volume control
- Gamepad and touch controls
- More weapons, enemies and bosses
- Procedurally generated rooms
- A spatial grid for collisions, to allow much larger hordes
- Online leaderboard
