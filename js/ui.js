/**
 * ui.js - HTML interface: HUD, menus, level-up cards and the saved high score.
 * Text is drawn as SVG from the bitmap font in sprites.js, so no font file is needed.
 */
import { eachGlyphPixel, spriteCanvas } from './sprites.js';

const STORAGE_KEY = 'pixel-dungeon-survivor.best';
const $ = (id) => document.getElementById(id);

/** Shows `text` in an element in the pixel font. Does nothing if it is already shown. */
export function setText(element, text) {
  text = String(text);
  if (element.ariaLabel === text) return;
  let path = '';
  [...text].forEach((ch, i) => eachGlyphPixel(ch, (x, y) => { path += `M${i * 6 + x} ${y}h1v1h-1z`; }));
  const width = text.length * 6;
  // Two copies of the same shape: a dark shadow and the text itself.
  element.innerHTML = `<svg class="px-text" style="--w:${width}" viewBox="0 0 ${width} 9" ` +
    `shape-rendering="crispEdges" aria-hidden="true"><path d="${path}" fill="#0b0912" transform="translate(1 1)"/>` +
    `<path d="${path}" fill="currentColor"/></svg>`;
  element.ariaLabel = text;
}

/** An <img>-like canvas of a sprite, `scale` game pixels per sprite pixel. */
function spriteElement(name, scale = 1) {
  const canvas = spriteCanvas(name);
  canvas.className = 'sprite';
  canvas.style.width = `calc(${canvas.width * scale} * var(--px))`;
  return canvas;
}

// ---------- high score ----------

/** localStorage can throw (private mode, blocked cookies), so every access is guarded. */
export function loadBest() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { score: Number(saved?.score) || 0, wave: Number(saved?.wave) || 0 };
  } catch {
    return { score: 0, wave: 0 };
  }
}

export function saveBest(best) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(best)); } catch { /* lasts for this session only */ }
}

// ---------- interface ----------

export class UI {
  /** `actions` maps the data-action names in index.html to functions. */
  constructor(actions) {
    for (const element of document.querySelectorAll('[data-px]')) setText(element, element.textContent);
    for (const name of ['skeleton0', 'slime0', 'hero0', 'bat0', 'gem']) $('cast').append(spriteElement(name));
    const cursor = spriteCanvas('crosshair', 3).toDataURL();
    document.body.style.cursor = `url(${cursor}) 13 13, crosshair`;

    this.screens = [...document.querySelectorAll('.screen')];
    document.addEventListener('click', (e) => {
      const button = e.target.closest('[data-action]');
      if (button) actions[button.dataset.action]();
    });
    document.addEventListener('keydown', (e) => this.navigate(e));
  }

  /** Arrow keys move between buttons; 1-3 pick an upgrade. */
  navigate(e) {
    const screen = this.screens.find((s) => !s.hidden);
    if (!screen) return;
    const buttons = [...screen.querySelectorAll('button')];
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.code];
    if (step) {
      const current = buttons.indexOf(document.activeElement);
      buttons[current < 0 ? 0 : (current + step + buttons.length) % buttons.length].focus();
    }
    const digit = e.code.match(/^(?:Digit|Numpad)([1-3])$/);
    if (digit && screen.dataset.screen === 'levelup') buttons[digit[1] - 1]?.click();
  }

  /** Shows the screen for a game state; 'playing' has none. */
  show(state) {
    document.activeElement?.blur();
    for (const screen of this.screens) screen.hidden = screen.dataset.screen !== state;
    $('hud').hidden = state === 'menu';
  }

  setToggles({ muted, autoFire }) {
    for (const b of document.querySelectorAll('[data-action="mute"]')) setText(b, `Sound: ${muted ? 'off' : 'on'}`);
    setText(document.querySelector('[data-action="auto"]'), `Auto-fire: ${autoFire ? 'on' : 'off'}`);
    $('auto').hidden = !autoFire;
  }

  updateHud(game) {
    const { player, boss, banner } = game;
    const { stats } = player;
    const fill = (id, fraction) => { $(id).style.width = Math.max(0, Math.min(1, fraction)) * 100 + '%'; };
    fill('xp-fill', player.xp / player.xpNeeded);
    fill('hp-fill', player.hp / stats.maxHp);
    fill('dash-fill', 1 - player.dashTimer / stats.dashCooldown);
    $('dash-fill').closest('.row').classList.toggle('ready', player.dashTimer <= 0);
    setText($('hp-text'), `${Math.ceil(player.hp)}/${stats.maxHp}`);
    setText($('level'), `LV ${player.level}`);
    setText($('wave'), `Wave ${Math.max(1, game.wave)}`);
    setText($('left'), `${game.enemies.length + game.spawnQueue.length} left`);
    setText($('score'), String(game.score).padStart(6, '0'));
    setText($('best'), `Best ${Math.max(game.best.score, game.score)}`);

    $('boss').hidden = !boss || game.state === 'gameover';
    if (boss) fill('boss-fill', boss.hp / boss.maxHp);
    $('banner').hidden = !banner || game.state !== 'playing';
    if (banner) {
      setText($('banner-title'), banner.title);
      setText($('banner-sub'), banner.sub);
      $('banner-title').style.color = banner.color;
      $('banner').style.opacity = Math.min(1, banner.life * 2);
    }
  }

  setMenuBest({ score, wave }) {
    setText($('menu-best'), score ? `Best ${score} - wave ${wave}` : 'Survive as long as you can');
  }

  /** Builds the level-up cards. Clicks are ignored briefly, so a shot cannot pick one by accident. */
  showUpgrades(upgrades, taken, onChoose) {
    const openedAt = performance.now();
    $('cards').replaceChildren(...upgrades.map((upgrade, i) => {
      const card = document.createElement('button');
      card.className = 'card';
      card.append(spriteElement(upgrade.icon, 2));
      const rank = `[${i + 1}]  LV ${taken[upgrade.id] || 0}`;
      for (const [tag, text] of [['span', upgrade.name], ['small', upgrade.lines[0]], ['small', upgrade.lines[1]], ['small', rank]]) {
        const line = document.createElement(tag);
        setText(line, text);
        card.append(line);
      }
      card.addEventListener('click', () => { if (performance.now() - openedAt > 400) onChoose(upgrade); });
      return card;
    }));
  }

  showResults({ score, wave, kills, player, runTime, best, newBest }) {
    const seconds = String(Math.floor(runTime % 60)).padStart(2, '0');
    setText($('final-score'), `Score ${score}`);
    setText($('final-stats'), `Wave ${wave}   Level ${player.level}   Kills ${kills}   Time ${Math.floor(runTime / 60)}:${seconds}`);
    setText($('final-best'), newBest ? 'New high score!' : `High score ${best.score}`);
    $('final-best').className = newBest ? 'red' : 'cyan';
  }
}
