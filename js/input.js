/**
 * input.js - keyboard and mouse state.
 * `down` holds what is held now; `pressed` holds what went down since the last
 * simulation step, so quick taps are never missed.
 */
export class Input {
  constructor(canvas, renderer) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.down = new Set();
    this.pressed = new Set();
    this.mouse = { x: renderer.width / 2 + 40, y: renderer.height / 2, down: false };
    this.onBlur = () => {};

    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;          // leave browser shortcuts alone
      // Stop Space and the arrows from scrolling, but let focused buttons work.
      if (/^(Space|Arrow)/.test(e.code) && !e.target.closest?.('button')) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('pointermove', (e) => this.track(e));
    canvas.addEventListener('pointerdown', (e) => {
      this.track(e);
      if (e.button === 0) this.mouse.down = true;
    });
    addEventListener('pointerup', (e) => { if (e.button === 0) this.mouse.down = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => {
      this.down.clear();
      this.mouse.down = false;
      this.onBlur();
    });
  }

  /** Converts the mouse position from CSS pixels to game pixels. */
  track(e) {
    const box = this.canvas.getBoundingClientRect();
    this.mouse.x = (e.clientX - box.left) / this.renderer.pixelSize;
    this.mouse.y = (e.clientY - box.top) / this.renderer.pixelSize;
  }

  hit(...codes) { return codes.some((code) => this.pressed.has(code)); }
  held(...codes) { return codes.some((code) => this.down.has(code)); }

  /** Movement direction with length 0 or 1, so diagonals are not faster. */
  moveVector() {
    const x = this.held('KeyD', 'ArrowRight') - this.held('KeyA', 'ArrowLeft');
    const y = this.held('KeyS', 'ArrowDown') - this.held('KeyW', 'ArrowUp');
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length };
  }

  /** Called at the end of every simulation step. */
  endStep() { this.pressed.clear(); }
}
