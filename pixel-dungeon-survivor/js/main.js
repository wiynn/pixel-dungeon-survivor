/**
 * main.js - entry point: arena, waves, game states and the main loop.
 * States: menu -> playing <-> paused / levelup, playing -> gameover.
 */
import { Renderer } from './webgl.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI, loadBest, saveBest } from './ui.js';
import { seeded } from './sprites.js';
import { Player, Enemy, XPGem, Particle, clamp, rand, overlaps } from './entities.js';

const STEP = 1 / 60;           // fixed simulation step
const MAX_ALIVE = 110;         // enemies on the floor at once
const MAX_PARTICLES = 700;
const MAX_GEMS = 250;
const BOSS_EVERY = 5;          // waves

/** Level-up choices. `max` limits how often one can be taken. */
const UPGRADES = [
  { id: 'fireRate', name: 'Fire rate', icon: 'iconFireRate', max: 8, lines: ['+15% attack', 'speed'],
    apply: (p) => { p.stats.fireInterval /= 1.15; } },
  { id: 'speed', name: 'Move speed', icon: 'iconSpeed', max: 5, lines: ['+10% movement', 'speed'],
    apply: (p) => { p.stats.speed += 8.5; } },
  { id: 'multi', name: 'Multi-shot', icon: 'iconMulti', max: 4, lines: ['+1 projectile', 'per attack'],
    apply: (p) => { p.stats.shots++; } },
  { id: 'maxHp', name: 'Max HP', icon: 'heart', max: Infinity, lines: ['+25 max HP', 'and heal 25'],
    apply: (p) => { p.stats.maxHp += 25; p.hp += 25; } },
  { id: 'damage', name: 'Damage', icon: 'iconDamage', max: Infinity, lines: ['+25% damage', 'per hit'],
    apply: (p) => { p.stats.damage += 2.5; } },
  { id: 'magnet', name: 'Magnet', icon: 'gem', max: Infinity, lines: ['+50% pickup', 'range'],
    apply: (p) => { p.stats.magnet += 19; } },
];

// ---------- Arena ----------

const TILE = 16, COLS = 44, ROWS = 32;

class Arena {
  constructor() {
    this.width = COLS * TILE;
    this.height = ROWS * TILE;
    // Walkable area; the top wall is two tiles tall so that its bricks show.
    this.bounds = { left: TILE, top: TILE * 2, right: this.width - TILE, bottom: this.height - TILE };
    const random = seeded(2024);
    this.tiles = Array.from({ length: COLS * ROWS }, () => {
      const roll = random();
      return 'floor' + (roll < 0.86 ? Math.floor(random() * 3) : roll < 0.92 ? 3 : 4);
    });
    this.pillars = [0.2, 0.5, 0.8].flatMap((x) => [0.28, 0.76].map((y) =>
      ({ x: Math.round(this.width * x), y: Math.round(this.height * y), radius: 8 })));
    this.torches = [];
    for (let col = 5; col < COLS; col += 7) this.torches.push({ x: col * TILE, y: TILE * 1.5 });
  }

  /** Keeps a round body inside the walls and out of the pillars (unless it flies). */
  collide(body) {
    for (const p of body.flying ? [] : this.pillars) {
      const dx = body.x - p.x;
      const dy = body.y - p.y;
      const distance = Math.hypot(dx, dy) || 1;
      const reach = body.radius + p.radius;
      if (distance >= reach) continue;
      body.x = p.x + (dx / distance) * reach;          // slides around, no pathfinding needed
      body.y = p.y + (dy / distance) * reach;
    }
    const { left, top, right, bottom } = this.bounds;
    body.x = clamp(body.x, left + body.radius, right - body.radius);
    body.y = clamp(body.y, top + body.radius, bottom - body.radius);
  }

  /** True if a projectile at (x, y) is inside a wall or pillar. */
  blocks(x, y) {
    const { left, top, right, bottom } = this.bounds;
    return x < left || x > right || y < top - 6 || y > bottom ||
      this.pillars.some((p) => Math.hypot(p.x - x, p.y - y) < p.radius);
  }

  drawGround(r, view, time) {
    const x0 = Math.max(0, Math.floor(view.x / TILE)), x1 = Math.min(COLS, Math.ceil((view.x + r.width) / TILE));
    const y0 = Math.max(0, Math.floor(view.y / TILE)), y1 = Math.min(ROWS, Math.ceil((view.y + r.height) / TILE));
    for (let y = y0; y < y1; y++) {                    // visible tiles only
      for (let x = x0; x < x1; x++) {
        const wall = x === 0 || x === COLS - 1 || y === 0 || y === ROWS - 1;
        const name = wall ? 'wallTop' : y === 1 ? 'bricks' : this.tiles[y * COLS + x];
        r.sprite(name, x * TILE + 8, y * TILE + 8);
      }
    }
    this.torches.forEach((t, i) => r.sprite('torch' + Math.floor(time * 8 + i) % 2, t.x, t.y));
  }

  drawPillar(r, p) {
    r.sprite('shadow', p.x, p.y + 8, { alpha: 0.4, scale: 2 });
    r.sprite('pillar', p.x, p.y - 5);
  }
}

// ---------- Game ----------

class Game {
  constructor(canvas) {
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas, this.renderer);
    this.sound = new Sound();
    this.arena = new Arena();
    this.best = loadBest();
    this.autoFire = false;
    this.time = 0;
    this.shakeScale = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 1;

    const click = (action) => () => { this.sound.play('click'); action(); };
    this.ui = new UI({
      start: click(() => { this.reset(); this.setState('playing'); }),
      resume: click(() => this.setState('playing')),
      menu: click(() => { this.reset(); this.setState('menu'); }),
      mute: click(() => this.toggleMute()),
      auto: click(() => this.toggleAutoFire()),
    });
    this.input.onBlur = () => { if (this.state === 'playing') this.setState('paused'); };
    addEventListener('resize', () => this.resize());
    this.resize();
    this.reset();
    this.setState('menu');
  }

  resize() {
    this.renderer.resize();
    document.documentElement.style.setProperty('--px', Math.max(1, this.renderer.pixelSize) + 'px');
  }

  /** Starts a fresh run. */
  reset() {
    const { width, height } = this.arena;
    this.player = new Player(width / 2, height / 2);
    this.camera = { x: width / 2, y: height / 2 };     // centre of the view
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.gems = [];
    this.particles = [];
    this.flashes = [];                                 // short lights left by dying enemies
    this.spawnQueue = [];
    this.wave = this.score = this.kills = this.runTime = 0;
    this.waveTimer = 1;
    this.waveActive = this.collectAll = this.newBest = false;
    this.trauma = this.hurtGlow = this.pendingLevels = 0;
    this.taken = {};                                   // upgrade id -> times taken
    this.banner = null;
  }

  setState(state) {
    this.state = state;
    if (state === 'menu') this.ui.setMenuBest(this.best);
    this.ui.show(state);
  }

  toggleMute() { this.sound.toggleMute(); this.ui.setToggles({ muted: this.sound.muted, autoFire: this.autoFire }); }
  toggleAutoFire() { this.autoFire = !this.autoFire; this.ui.setToggles({ muted: this.sound.muted, autoFire: this.autoFire }); }

  get boss() { return this.enemies.find((e) => e.boss); }

  // ---------- effects ----------

  /** Adds camera shake. It decays over time and is squared for the offset. */
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  burst(x, y, colors, count, speed, life = 0.45) {
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      this.particles.push(new Particle(x, y, colors[i % colors.length], speed, rand(0.5, 1) * life));
    }
  }

  label(text, x, y, color = '#f4e9d8') {
    this.particles.push(new Particle(x + rand(-4, 4), y, color, 0, 0.6, String(text)));
  }

  // ---------- waves ----------

  updateWaves(dt) {
    this.waveTimer -= dt;
    if (!this.waveActive) {
      if (this.waveTimer <= 0) this.startWave();
    } else if (this.spawnQueue.length) {
      if (this.waveTimer <= 0 && this.enemies.length < MAX_ALIVE) this.spawnGroup();
    } else if (!this.enemies.length) {
      const bonus = this.wave * 50;
      this.waveActive = false;
      this.waveTimer = 2.5;
      this.collectAll = true;                          // leftover gems fly to the player
      this.score += bonus;
      this.banner = { title: 'Wave clear', sub: `+${bonus} bonus`, color: '#6fe07a', life: 1.8 };
    }
  }

  startWave() {
    const wave = ++this.wave;
    const boss = wave % BOSS_EVERY === 0;
    this.waveActive = true;
    this.collectAll = false;
    // Slimes first; bats join at wave 2 and skeletons at wave 3, then become common.
    const bats = wave >= 2 ? Math.min(9, 3 + wave) : 0;
    const skeletons = wave >= 3 ? Math.min(12, wave) : 0;
    this.spawnQueue = Array.from({ length: 4 + wave * 4 }, () => {
      const roll = Math.random() * (10 + bats + skeletons);
      return roll < 10 ? 'slime' : roll < 10 + bats ? 'bat' : 'skeleton';
    });
    if (boss) this.spawnQueue.unshift('king');
    this.banner = boss
      ? { title: 'Boss wave!', sub: 'King Slime approaches', color: '#e0405a', life: 2.2 }
      : { title: `Wave ${wave}`, sub: 'Here they come', color: '#ffcf4a', life: 1.8 };
    this.sound.play(boss ? 'boss' : 'wave');
  }

  /** Groups get larger and more frequent with every wave. */
  spawnGroup() {
    for (const type of this.spawnQueue.splice(0, 2 + Math.floor(this.wave / 2))) {
      const { x, y } = this.findSpawn();
      this.enemies.push(new Enemy(type, x, y, this.wave));
      this.burst(x, y + 4, ['#5a4f7a', '#8d86a3'], 6, 40);
    }
    this.waveTimer = Math.max(0.5, 1.5 - this.wave * 0.06);
  }

  /** A random place 120-260 px from the player. The arena is wide enough to always have one. */
  findSpawn() {
    const { left, top, right, bottom } = this.arena.bounds;
    for (;;) {
      const x = rand(left + 16, right - 16);
      const y = rand(top + 16, bottom - 16);
      const distance = Math.hypot(x - this.player.x, y - this.player.y);
      if (distance > 120 && distance < 260) return { x, y };
    }
  }

  // ---------- events ----------

  enemyKilled(enemy) {
    const { x, y, boss, color } = enemy;
    this.kills++;
    this.score += enemy.score;
    this.sound.play('kill');
    this.shake(boss ? 1 : 0.13);
    this.burst(x, y, [color, '#ffffff', color, '#15111f'], boss ? 120 : 18, boss ? 200 : 115, boss ? 0.9 : 0.5);
    this.flashes.push({ x, y, radius: boss ? 150 : 40, color, life: 0.2 });

    if (this.gems.length < MAX_GEMS) {
      const count = boss ? 10 : 1;
      for (let i = 0; i < count; i++) this.gems.push(new XPGem(x, y, enemy.xp / count));
    } else {
      this.gems[0].value += enemy.xp;                  // floor is full: merge, so no XP is lost
    }
    if (boss || Math.random() < 0.035) this.gems.push(new XPGem(x, y, boss ? 50 : 20, true));
  }

  collect(gem) {
    const { player } = this;
    if (player.hp <= 0) return;
    if (gem.heal) {
      player.hp = Math.min(player.stats.maxHp, player.hp + gem.value);
      this.label('+' + gem.value, player.x, player.y - 14, '#6fe07a');
      this.sound.play('heal');
    } else {
      this.score += gem.value;
      this.pendingLevels += player.gainXp(gem.value);
      this.sound.play('gem');
    }
  }

  /** Pauses the game and offers three different upgrades. */
  levelUp() {
    this.pendingLevels--;
    const pool = UPGRADES.filter((u) => (this.taken[u.id] || 0) < u.max);
    const choices = Array.from({ length: 3 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    this.ui.showUpgrades(choices, this.taken, (upgrade) => {
      upgrade.apply(this.player);
      this.taken[upgrade.id] = (this.taken[upgrade.id] || 0) + 1;
      this.sound.play('click');
      this.burst(this.player.x, this.player.y, ['#5ce1e6', '#ffffff', '#ffcf4a'], 30, 130);
      if (this.pendingLevels > 0) this.levelUp();
      else this.setState('playing');
    });
    this.sound.play('levelup');
    this.setState('levelup');
  }

  gameOver() {
    const { x, y } = this.player;
    this.newBest = this.score > this.best.score;
    if (this.newBest) {
      this.best = { score: this.score, wave: this.wave };
      saveBest(this.best);
    }
    this.shake(1);
    this.burst(x, y, ['#3b5dc9', '#f2b888', '#ff4f5e', '#ffffff'], 60, 150, 1);
    this.sound.play('gameover');
    this.ui.showResults(this);
    this.setState('gameover');
  }

  // ---------- simulation ----------

  /** One fixed step of 1/60 s. */
  update(dt) {
    const { input } = this;
    this.time += dt;
    if (input.hit('KeyM')) this.toggleMute();
    if (input.hit('KeyF')) this.toggleAutoFire();
    if (input.hit('KeyP', 'Escape') && this.state === 'playing') this.setState('paused');
    else if (input.hit('KeyP', 'Escape') && this.state === 'paused') this.setState('playing');

    if (this.state === 'playing') this.updatePlaying(dt);
    else if (this.state === 'gameover') this.updateList('particles', dt);
    this.hurtGlow = Math.max(0, this.hurtGlow - dt * 2.5);
    this.flashes = this.flashes.filter((f) => (f.life -= dt) > 0);
    this.updateCamera(dt);
    input.endStep();
  }

  /** Updates every entity in a list, then removes the dead ones. */
  updateList(name, dt) {
    for (const entity of this[name]) entity.update(dt, this);
    this[name] = this[name].filter((entity) => !entity.dead);
  }

  updatePlaying(dt) {
    this.runTime += dt;
    const view = this.viewOrigin();
    this.aimPoint = { x: this.input.mouse.x + view.x, y: this.input.mouse.y + view.y };
    this.player.update(dt, this);
    this.updateWaves(dt);
    this.updateList('enemies', dt);
    this.separateEnemies();
    this.updateList('bullets', dt);
    this.updateList('enemyBullets', dt);
    this.checkHits();
    this.updateList('gems', dt);
    this.updateList('particles', dt);
    if (this.banner && (this.banner.life -= dt) <= 0) this.banner = null;

    // Checked last, so that points scored in the final step still count.
    if (this.player.hp <= 0) this.gameOver();
    else if (this.pendingLevels > 0) this.levelUp();
  }

  checkHits() {
    for (const bullet of this.bullets) {
      const enemy = this.enemies.find((e) => !e.dead && e.spawning <= 0 && overlaps(bullet, e, 1));
      if (!enemy) continue;
      bullet.dead = true;
      enemy.hit(bullet.damage, bullet.angle, this);
    }
    for (const bullet of this.enemyBullets) {
      if (this.player.dashLeft > 0 || !overlaps(bullet, this.player, -1)) continue;
      bullet.dead = true;
      this.player.hurt(bullet.damage, this);
    }
    for (const name of ['bullets', 'enemyBullets', 'enemies']) this[name] = this[name].filter((e) => !e.dead);
  }

  /** Pushes overlapping enemies apart so that they form a crowd, not a stack. */
  separateEnemies() {
    this.enemies.forEach((a, i) => {
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (a.flying !== b.flying || !overlaps(a, b)) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 0.01;
        const push = ((a.radius + b.radius - distance) * 0.4) / distance;
        const share = b.mass / (a.mass + b.mass);      // the heavier one moves less
        a.x -= dx * push * share;
        a.y -= dy * push * share;
        b.x += dx * push * (1 - share);
        b.y += dy * push * (1 - share);
      }
    });
  }

  /** Follows the player and looks slightly towards the cursor; drifts on the title screen. */
  updateCamera(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const { width: w, height: h } = this.renderer;
    let { x, y } = this.player;
    if (this.state === 'menu') {
      x += Math.sin(this.time * 0.2) * 150;
      y += Math.cos(this.time * 0.27) * 90;
    } else {
      x += clamp(this.input.mouse.x - w / 2, -w / 2, w / 2) * 0.12;
      y += clamp(this.input.mouse.y - h / 2, -h / 2, h / 2) * 0.12;
    }
    const limit = (v, half, size) => (size < half * 2 ? size / 2 : clamp(v, half, size - half));
    const ease = 1 - Math.exp(-7 * dt);
    this.camera.x += (limit(x, w / 2, this.arena.width) - this.camera.x) * ease;
    this.camera.y += (limit(y, h / 2, this.arena.height) - this.camera.y) * ease;
  }

  /** Top-left corner of the view, in whole pixels so that tiles never shimmer. */
  viewOrigin() {
    return {
      x: Math.round(this.camera.x - this.renderer.width / 2),
      y: Math.round(this.camera.y - this.renderer.height / 2),
    };
  }

  // ---------- drawing ----------

  render() {
    const { renderer: r, arena, player, state, time } = this;
    if (r.lost) return;
    const view = this.viewOrigin();
    if (state === 'playing' || state === 'gameover') {
      const amount = this.trauma ** 2 * 7 * this.shakeScale;
      view.x += Math.round(rand(-amount, amount));
      view.y += Math.round(rand(-amount, amount));
    }

    // Pass 1: the world, back to front. Standing things are sorted by y.
    r.begin(view);
    arena.drawGround(r, view, time);
    for (const gem of this.gems) gem.draw(r);
    const standing = [...this.enemies, ...arena.pillars.map((p) => ({ y: p.y, draw: () => arena.drawPillar(r, p) }))];
    if (state !== 'menu' && state !== 'gameover') standing.push(player);
    standing.sort((a, b) => a.y - b.y);
    for (const list of [standing, this.bullets, this.enemyBullets, this.particles]) {
      for (const entity of list) entity.draw(r);
    }

    // Pass 2: lights.
    const glow = (list, radius, color, power) => list.map(({ x, y }) => ({ x, y, radius, color, power }));
    r.drawLights([
      { x: player.x, y: player.y, radius: 150, color: '#fff0d0', power: 0.75 },
      ...arena.torches.map(({ x, y }, i) =>
        ({ x, y, radius: 74 + Math.sin(time * 11 + i * 2) * 3, color: '#ff9a4c', power: 0.75 })),
      ...glow(this.bullets, 26, '#5ce1e6', 0.5),
      ...glow(this.enemyBullets, 24, '#ff4f5e', 0.6),
      ...glow(this.gems, 14, '#8af0ff', 0.45),
      ...this.flashes.map((f) => ({ ...f, power: f.life * 5 })),
    ], [0.4, 0.37, 0.5]);

    // Pass 3: combine and scale up. The edges pulse red at low health.
    const lowHealth = state === 'playing' && player.hp < player.stats.maxHp * 0.3;
    r.present({
      hurt: Math.max(this.hurtGlow * 0.8, lowHealth ? 0.35 + Math.sin(time * 6) * 0.15 : 0),
      grey: state === 'gameover' ? 0.8 : 0,
    });
    if (state !== 'menu') this.ui.updateHud(this);
  }
}

// ---------- start-up and main loop ----------

const game = new Game(document.getElementById('game'));
document.getElementById('notice').remove();
window.game = game;            // for debugging in the browser console

/**
 * Fixed-timestep loop: the simulation always advances in 1/60 s steps, so the game
 * runs at the same speed on every display. Long gaps are capped at 0.1 s.
 */
let last = performance.now();
let accumulator = 0;
function frame(now) {
  let elapsed = clamp((now - last) / 1000, 0, 0.1);
  last = now;
  if (Math.abs(elapsed - STEP) < 0.002) elapsed = STEP;   // ignore timing jitter at 60 Hz
  for (accumulator += elapsed; accumulator >= STEP; accumulator -= STEP) game.update(STEP);
  game.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
