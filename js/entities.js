/**
 * entities.js - Player, Enemy, Projectile, XPGem and Particle.
 * Every entity has update(dt, game), draw(renderer) and a `dead` flag.
 * Distances are in game pixels, times in seconds.
 */
const TAU = Math.PI * 2;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const rand = (lo, hi) => lo + Math.random() * (hi - lo);

/** True when two circles ({x, y, radius}) overlap. */
export const overlaps = (a, b, extra = 0) =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (a.radius + b.radius + extra) ** 2;

// ---------- Player ----------

const DASH = { speed: 330, time: 0.16 };

export class Player {
  constructor(x, y) {
    Object.assign(this, { x, y, radius: 5, hp: 100, level: 1, xp: 0, aim: 0 });
    /** Everything that upgrades can change. */
    this.stats = { maxHp: 100, speed: 85, damage: 10, fireInterval: 0.34, shots: 1, magnet: 38, dashCooldown: 1.5 };
    this.fireTimer = this.dashTimer = this.dashLeft = this.invulnerable = 0;
    this.flash = this.walk = this.recoil = 0;
    this.trail = [];
  }

  get xpNeeded() { return 5 + (this.level - 1) * 5; }

  update(dt, game) {
    const { input, sound } = game;
    const move = input.moveVector();
    const moving = move.x !== 0 || move.y !== 0;
    this.fireTimer -= dt;
    this.dashTimer -= dt;
    this.invulnerable -= dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    this.recoil = Math.max(0, this.recoil - dt * 20);
    this.aim = Math.atan2(game.aimPoint.y - this.y, game.aimPoint.x - this.x);

    if (input.hit('Space') && this.dashTimer <= 0) {
      this.dashDirection = moving ? move : { x: Math.cos(this.aim), y: Math.sin(this.aim) };
      this.dashLeft = DASH.time;
      this.dashTimer = this.stats.dashCooldown;
      sound.play('dash');
      game.burst(this.x, this.y + 5, ['#8d86a3', '#c9c2dc'], 10, 60);
    }

    const dashing = this.dashLeft > 0;
    const direction = dashing ? this.dashDirection : move;
    const speed = dashing ? DASH.speed : this.stats.speed;
    this.x += direction.x * speed * dt;
    this.y += direction.y * speed * dt;
    this.dashLeft -= dt;
    game.arena.collide(this);

    if (dashing) this.trail.push({ x: this.x, y: this.y, life: 0.22 });
    this.trail = this.trail.filter((t) => (t.life -= dt) > 0);
    this.walk = moving ? this.walk + dt * speed * 0.11 : 0;

    if ((input.mouse.down || game.autoFire) && this.fireTimer <= 0) this.shoot(game);
  }

  /** Fires `shots` projectiles in a fan centred on the aim direction. */
  shoot(game) {
    const { shots, damage, fireInterval } = this.stats;
    this.fireTimer = fireInterval;
    this.recoil = 2;
    for (let i = 0; i < shots; i++) {
      const angle = this.aim + (i - (shots - 1) / 2) * 0.16;
      game.bullets.push(new Projectile(this.x + Math.cos(angle) * 9, this.y + Math.sin(angle) * 9,
        angle, 230, 1.1, damage));
    }
    game.sound.play('shoot');
  }

  /** Takes damage unless dashing or recently hit. Game checks for death after each step. */
  hurt(amount, game) {
    if (this.invulnerable > 0 || this.dashLeft > 0 || this.hp <= 0) return;
    this.hp = Math.max(0, this.hp - Math.round(amount));
    this.invulnerable = 0.7;
    this.flash = 1;
    game.shake(0.55);
    game.hurtGlow = 1;
    game.sound.play('hurt');
    game.burst(this.x, this.y, ['#ff4f5e', '#a82440', '#ffffff'], 16, 110);
  }

  /** Adds XP and returns the number of levels gained. */
  gainXp(amount) {
    let levels = 0;
    this.xp += amount;
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level++;
      levels++;
    }
    return levels;
  }

  draw(r) {
    const flip = Math.cos(this.aim) < 0;
    for (const t of this.trail) r.sprite('hero0', t.x, t.y - 3, { flip, alpha: t.life * 2.2, tint: '#5ce1e6' });
    r.sprite('shadow', this.x, this.y + 5, { alpha: 0.4 });

    const reach = 7 - this.recoil;
    const drawStaff = () => r.sprite('staff', this.x + Math.cos(this.aim) * reach,
      this.y + 1 + Math.sin(this.aim) * reach, { rotation: this.aim });
    const aimingUp = Math.sin(this.aim) < -0.3;
    if (aimingUp) drawStaff();                                    // staff behind the body
    const blink = this.invulnerable > 0 && this.flash <= 0 && Math.floor(this.invulnerable * 18) % 2;
    if (!blink) {
      r.sprite('hero' + [0, 1, 0, 2][Math.floor(this.walk) % 4], this.x, this.y - 3,
        { flip, flash: this.flash > 0.4 ? 1 : 0 });
    }
    if (!aimingUp) drawStaff();
  }
}

// ---------- Enemy ----------

const ENEMY_TYPES = {
  slime:    { hp: 20,  speed: 36, damage: 8,  radius: 6,  score: 10,  xp: 1,  mass: 1,   color: '#5fd35f' },
  bat:      { hp: 11,  speed: 64, damage: 6,  radius: 5,  score: 15,  xp: 1,  mass: 0.7, color: '#a56be0' },
  skeleton: { hp: 46,  speed: 44, damage: 14, radius: 6,  score: 30,  xp: 3,  mass: 1.6, color: '#e8e2d0' },
  king:     { hp: 480, speed: 28, damage: 22, radius: 14, score: 500, xp: 20, mass: 12,  color: '#e0506a' },
};

export class Enemy {
  constructor(type, x, y, wave) {
    Object.assign(this, ENEMY_TYPES[type], { type, x, y, dead: false, flash: 0, pushX: 0, pushY: 0 });
    this.boss = type === 'king';
    this.flying = type === 'bat';
    // Difficulty scaling. The boss first appears at wave 5, so its HP grows from there.
    const n = wave - 1;
    const hpWave = this.boss ? Math.max(0, wave - 5) : n;
    this.hp = this.maxHp = Math.round(this.hp * (1 + hpWave * 0.15 + hpWave ** 2 * 0.012));
    this.damage *= 1 + n * 0.08;
    this.speed *= (1 + Math.min(0.4, n * 0.02)) * rand(0.9, 1.1);
    this.clock = rand(0, 10);
    this.spawning = 0.5;                                          // harmless while fading in
    this.attackTimer = 2.5;
  }

  update(dt, game) {
    this.flash = Math.max(0, this.flash - dt * 8);
    this.clock += dt;
    if (this.spawning > 0) { this.spawning -= dt; return; }

    // Chase the player, each type in its own way.
    const { player } = game;
    const distance = Math.hypot(player.x - this.x, player.y - this.y) || 1;
    const dx = (player.x - this.x) / distance;
    const dy = (player.y - this.y) / distance;
    let forward = this.speed;
    let sideways = 0;
    if (this.type === 'bat') sideways = Math.sin(this.clock * 4) * this.speed * 0.75;
    else if (this.type !== 'skeleton') forward *= this.hopping() ? 1.5 : 0.35;

    this.x += (dx * forward - dy * sideways + this.pushX) * dt;
    this.y += (dy * forward + dx * sideways + this.pushY) * dt;
    const drag = Math.exp(-9 * dt);                               // knockback fades out
    this.pushX *= drag;
    this.pushY *= drag;
    game.arena.collide(this);

    if (this.boss && (this.attackTimer -= dt) <= 0) this.fireRing(game);
    if (overlaps(this, player, -1)) player.hurt(this.damage, game);
  }

  hopping() { return Math.sin(this.clock * (this.boss ? 4 : 7)) > 0; }

  /** Boss attack: projectiles in every direction. */
  fireRing(game) {
    this.attackTimer = 2.6;
    const start = rand(0, TAU);
    for (let i = 0; i < 12; i++) {
      game.enemyBullets.push(new Projectile(this.x, this.y, start + (i / 12) * TAU, 78, 4, this.damage * 0.6, 'enemyBolt'));
    }
    game.sound.play('spit');
    game.shake(0.2);
  }

  hit(damage, angle, game) {
    this.hp -= damage;
    this.flash = 1;
    this.pushX += (Math.cos(angle) * 130) / this.mass;
    this.pushY += (Math.sin(angle) * 130) / this.mass;
    game.burst(this.x, this.y, [this.color, '#ffffff'], 5, 80, 0.3);
    game.label(Math.round(damage), this.x, this.y - 12);
    if (this.hp > 0) { game.sound.play('hit'); return; }
    this.dead = true;
    game.enemyKilled(this);
  }

  draw(r) {
    const step = Math.floor(this.clock * 7);
    let frame, lift = 0;
    if (this.type === 'skeleton') frame = [0, 1, 0, 2][step % 4];
    else if (this.type === 'bat') { frame = step % 2; lift = 6 + Math.sin(this.clock * 6) * 2; }
    else { frame = this.hopping() ? 0 : 1; lift = frame ? 0 : 2; }

    const name = this.type + frame;
    const alpha = clamp(1 - this.spawning * 2, 0.1, 1);
    const foot = this.y + this.radius;
    r.sprite('shadow', this.x, foot, { alpha: 0.4 * alpha, scale: this.boss ? 2.5 : 1 });
    r.sprite(name, this.x, foot + 1 - r.sprites[name].h / 2 - lift, { flash: this.flash > 0.35 ? 1 : 0, alpha });
  }
}

// ---------- Projectile ----------

export class Projectile {
  constructor(x, y, angle, speed, life, damage, sprite = 'bolt') {
    Object.assign(this, { x, y, angle, life, damage, sprite, radius: 3, dead: false });
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
  }

  update(dt, game) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
    else if (game.arena.blocks(this.x, this.y)) {
      this.dead = true;
      game.burst(this.x, this.y, ['#5ce1e6', '#ffffff', '#8d86a3'], 5, 60, 0.25);
    }
  }

  draw(r) { r.sprite(this.sprite, this.x, this.y); }
}

// ---------- XPGem ----------

/** Dropped by enemies. With `heal` set it is a heart, which restores health instead. */
export class XPGem {
  constructor(x, y, value, heal = false) {
    Object.assign(this, { x, y, value, heal, radius: 4, dead: false, pull: 0 });
    const angle = rand(0, TAU);
    this.vx = Math.cos(angle) * 55;                               // small scatter when dropped
    this.vy = Math.sin(angle) * 55;
    this.clock = rand(0, 6);
  }

  update(dt, game) {
    const { player } = game;
    this.clock += dt;
    const distance = Math.hypot(player.x - this.x, player.y - this.y) || 1;
    if (this.pull || distance < player.stats.magnet || game.collectAll) {
      this.pull = Math.min(360, this.pull + 520 * dt);            // accelerates until it arrives
      const step = Math.min(distance, this.pull * dt) / distance;
      this.x += (player.x - this.x) * step;
      this.y += (player.y - this.y) * step;
    } else {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.vx *= 1 - 6 * dt;
      this.vy *= 1 - 6 * dt;
      game.arena.collide(this);
    }
    if (overlaps(this, player, 2)) { this.dead = true; game.collect(this); }
  }

  draw(r) {
    r.sprite('shadow', this.x, this.y + 5, { alpha: 0.3, scale: 0.5 });
    r.sprite(this.heal ? 'heart' : this.value >= 2 ? 'gemBig' : 'gem', this.x, this.y + Math.sin(this.clock * 4) * 1.5);
  }
}

// ---------- Particle ----------

/** A flying pixel, or a rising number if `text` is given. */
export class Particle {
  constructor(x, y, color, speed, life, text = '') {
    const angle = rand(0, TAU);
    const velocity = rand(0.25, 1) * speed;
    Object.assign(this, { x, y, color, life, total: life, text, dead: false });
    this.vx = text ? 0 : Math.cos(angle) * velocity;
    this.vy = text ? -26 : Math.sin(angle) * velocity;
    this.size = Math.random() < 0.4 ? 2 : 1;
  }

  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (!this.text) {
      this.vx *= 1 - 5 * dt;
      this.vy *= 1 - 5 * dt;
    }
    this.dead = (this.life -= dt) <= 0;
  }

  draw(r) {
    if (this.text) { r.number(this.text, this.x, this.y, this.color); return; }
    const size = this.life < this.total * 0.35 ? 1 : this.size;   // shrinks instead of fading
    r.rect(this.x, this.y, size, size, this.color);
  }
}
