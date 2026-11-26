// Skyline Courier — player input.
// One job: turn keyboard, mouse and touch into one clean control state
// (pitch, roll, throttle, boost, menu keys) that the flight model reads.

const KEYMAP = {
  ArrowUp: 'pitchUp',
  ArrowDown: 'pitchDown',
  ArrowLeft: 'rollLeft',
  ArrowRight: 'rollRight',
  KeyW: 'throttleUp',
  KeyS: 'throttleDown',
  ShiftLeft: 'throttleUp',
  ShiftRight: 'throttleUp',
  ControlLeft: 'throttleDown',
  ControlRight: 'throttleDown',
  Space: 'boost',
  KeyP: 'pause',
  KeyR: 'restart',
  Enter: 'confirm',
  Digit1: 'mission1',
  Digit2: 'mission2',
  Digit3: 'mission3',
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set(); // currently held logical actions
    this.pressed = new Set(); // actions pressed since last poll (edge)
    this.mouse = { x: 0.5, y: 0.5, active: false, dragging: false };
    this.touch = { x: 0.5, y: 0.5, active: false };
    this._onKeyDown = (e) => this._key(e, true);
    this._onKeyUp = (e) => this._key(e, false);
    this._onPointerDown = (e) => this._pointer(e, true);
    this._onPointerMove = (e) => this._pointer(e, false);
    this._onPointerUp = () => {
      this.mouse.dragging = false;
      this.mouse.active = false;
      this.touch.active = false;
    };
    this._onBlur = () => {
      this.down.clear();
      this.mouse.dragging = false;
      this.mouse.active = false;
    };
    this._onContext = (e) => e.preventDefault();
  }

  attach() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('contextmenu', this._onContext);
  }

  detach() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('contextmenu', this._onContext);
  }

  _key(e, isDown) {
    const action = KEYMAP[e.code];
    if (!action) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (isDown && !this.down.has(action)) this.pressed.add(action);
    if (isDown) this.down.add(action);
    else this.down.delete(action);
  }

  _pointer(e, isDown) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (e.pointerType === 'touch') {
      this.touch.x = x;
      this.touch.y = y;
      this.touch.active = true;
    } else {
      this.mouse.x = x;
      this.mouse.y = y;
      this.mouse.active = true;
      if (isDown) this.mouse.dragging = true;
    }
    if (isDown) this.pressed.add('confirm');
  }

  // Edge-triggered actions, consumed once per frame by the game loop.
  takePressed() {
    const out = this.pressed;
    this.pressed = new Set();
    return out;
  }

  held(action) {
    return this.down.has(action);
  }

  // Analog stick: -1..1 pitch (up positive) and roll from keys, mouse or touch.
  // Mouse/touch drag steers toward the pointer; keys win while held.
  axes() {
    let pitch = 0;
    let roll = 0;
    if (this.down.has('pitchUp')) pitch += 1;
    if (this.down.has('pitchDown')) pitch -= 1;
    if (this.down.has('rollLeft')) roll -= 1;
    if (this.down.has('rollRight')) roll += 1;
    if (pitch === 0 && roll === 0) {
      const p = this.touch.active ? this.touch : this.mouse.active ? this.mouse : null;
      if (p && (this.mouse.dragging || this.touch.active)) {
        roll = (p.x - 0.5) * 2.4;
        pitch = -(p.y - 0.5) * 2.0;
      }
    }
    return {
      pitch: Math.max(-1, Math.min(1, pitch)),
      roll: Math.max(-1, Math.min(1, roll)),
    };
  }

  throttleHeld() {
    let t = 0;
    if (this.down.has('throttleUp')) t += 1;
    if (this.down.has('throttleDown')) t -= 1;
    return t;
  }

  boosting() {
    return this.down.has('boost');
  }
}
