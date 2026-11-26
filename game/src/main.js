// Skyline Courier — the game loop and state machine.
// One job: own the sortie — title board, flying, pause, landing, crash —
// step the plane on a fixed 1/60 s clock, keep score, feed the renderer,
// and run the autopilot (title-screen attract mode and ?shot= scenes).

import { VIEW, MISSIONS, FLIGHT, COURSE } from './config.js';
import { clamp, mulberry32 } from './random.js';
import { Input } from './input.js';
import { World } from './world.js';
import { Plane } from './physics.js';
import { Renderer } from './render.js';
import { shotFromUrl, missionForShot } from './shots.js';

const STEP = 1 / 60;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.input.attach();
    this.state = 'title';
    this.selectedMission = 0;
    this.mission = MISSIONS[0];
    this.world = new World(this.mission);
    this.plane = new Plane(this.mission);
    this.fxRng = mulberry32(this.mission.seed + 999);
    this.score = 0;
    this.elapsed = 0;
    this.time = 0; // wall clock for animation (clouds, balloons)
    this.messages = [];
    this.particles = [];
    this.attract = true; // autopilot flies behind the title board
    this.autopilot = false;
    this.crashWhy = '';
    this.endLine = '';
    this.finalStats = null;
    this.shot = shotFromUrl();
    this.shotReady = false;
    this._acc = 0;
    this._last = 0;
    this._raf = 0;
    this._boundLoop = (t) => this._loop(t);
  }

  start() {
    if (this.shot) {
      this._runShot();
      return;
    }
    this._last = performance.now();
    this._raf = requestAnimationFrame(this._boundLoop);
  }

  // --- shot mode: simulate a fixed number of seconds with the autopilot,
  // render one frame, freeze, and announce readiness in the page title ---
  _runShot() {
    const mission = missionForShot(this.shot);
    this._beginMission(mission);
    this.autopilot = true;
    const steps = Math.round(this.shot.seconds / STEP);
    for (let i = 0; i < steps; i++) {
      this._step(STEP);
      this.time += STEP;
    }
    if (this.shot.name === 'rings') {
      const next = this.world.nextRing();
      if (next) this._burst(next.x, next.y, next.z);
    }
    if (this.shot.message) this.messages.push({ text: this.shot.message, life: 99 });
    this._render();
    this.shotReady = true;
    document.title = 'shot-ready';
  }

  _beginMission(mission) {
    this.mission = mission;
    this.world = new World(mission);
    this.plane = new Plane(mission);
    // One seeded stream for cosmetic effects, so a replayed sortie looks
    // identical: no Math.random anywhere in the game.
    this.fxRng = mulberry32(mission.seed + 999);
    this.score = 0;
    this.elapsed = 0;
    this.messages = [];
    this.particles = [];
    this.crashWhy = '';
    this.endLine = '';
    this.finalStats = null;
    this.state = 'flying';
    this.attract = false;
    this.autopilot = false;
  }

  _loop(now) {
    this._raf = requestAnimationFrame(this._boundLoop);
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    this.time += dt;
    this._acc += dt;
    while (this._acc >= STEP) {
      this._step(STEP);
      this._acc -= STEP;
    }
    this._render();
  }

  _step(dt) {
    const pressed = this.input.takePressed();
    const axes = this.input.axes();

    if (this.state === 'title') {
      if (pressed.has('mission1')) this.selectedMission = 0;
      if (pressed.has('mission2')) this.selectedMission = 1;
      if (pressed.has('mission3')) this.selectedMission = 2;
      if (pressed.has('confirm')) this._beginMission(MISSIONS[this.selectedMission]);
      // Attract mode: the plane flies itself behind the board.
      this._flyAutopilot(dt, true);
      return;
    }

    if (this.state === 'paused') {
      if (pressed.has('pause') || pressed.has('confirm')) this.state = 'flying';
      if (pressed.has('restart')) this._beginMission(this.mission);
      return;
    }

    if (this.state === 'crashed' || this.state === 'landed' || this.state === 'complete') {
      if (pressed.has('restart')) this._beginMission(this.mission);
      if (pressed.has('confirm')) {
        this.state = 'title';
        this.attract = true;
        this._beginAttract();
      }
      return;
    }

    // --- flying ---
    if (pressed.has('pause')) {
      this.state = 'paused';
      return;
    }
    if (pressed.has('restart')) {
      this._beginMission(this.mission);
      return;
    }

    this.elapsed += dt;
    if (this.autopilot) this._flyAutopilot(dt, false);
    else this._flyPlayer(dt, axes);

    // Particles age out.
    for (const p of this.particles) p.life -= dt;
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const m of this.messages) m.life -= dt;
    this.messages = this.messages.filter((m) => m.life > 0);

    // Speed streaks at high speed, smoke when the hull is hurt.
    if (this.plane.speed > 175) this._spawnStreak();
    if (this.plane.damage > 55 && this.plane.speed > 60) this._spawnSmoke();
  }

  _beginAttract() {
    this._beginMission(this.mission);
    this.state = 'title';
    this.attract = true;
    this.selectedMission = this.mission.index;
  }

  _flyPlayer(dt, axes) {
    const wind = this.world.windAt(this.plane.z, this.time);
    const events = this.plane.step(
      dt,
      axes,
      this.input.throttleHeld(),
      this.input.boosting(),
      wind,
      this.world,
      this.time,
    );
    this._handleEvents(events);
  }

  // Autopilot: steer toward the next ring (or the runway when the rings
  // are done), hold a steady throttle, flare over the strip. Gains are
  // deliberately gentle: a hard bank throws the plane off the flat corridor
  // and into the mountains, which is how the first autopilot died.
  _flyAutopilot(dt, attract) {
    const plane = this.plane;
    const next = this.world.nextRing();
    let tx = 0;
    let ty = 70;
    let throttleTarget = 0.72;
    if (next) {
      tx = next.x;
      ty = next.y;
    } else {
      tx = this.world.runway.x;
      ty = 26;
      throttleTarget = 0.42;
      if (plane.z > this.world.runway.z - 320) throttleTarget = 0.3;
    }
    const dx = tx - plane.x;
    const dy = ty - plane.y;
    // Steer home when far off the route centreline, before chasing a ring.
    const home = Math.abs(plane.x) > 55 ? -plane.x * 0.02 : 0;
    // Crab into the wind: bank slightly against the lateral push so the
    // course over ground stays on the ring line.
    const windNow = this.world.windAt(plane.z, this.time);
    const rollCmd = clamp(dx * 0.008 + home - windNow * 0.012, -0.65, 0.65) - plane.roll * 0.5;
    let pitchCmd = clamp(dy * 0.01, -0.45, 0.45) - plane.pitch * 0.6;
    // Landing phase: descend early once the rings are done, then flare
    // over the strip so the touchdown is gentle enough to count.
    if (!next) {
      if (plane.z < this.world.runway.z - 200) {
        pitchCmd = clamp((14 - plane.y) * 0.02, -0.7, 0.2) - plane.pitch * 0.6;
      } else if (plane.y < 20) {
        pitchCmd = 0.55; // flare: kill the descent rate before touchdown
      }
    }
    // Climb early when the ground rises on the plane's actual heading.
    const aheadX = plane.x + Math.sin(plane.heading) * 130;
    const aheadZ = plane.z + Math.cos(plane.heading) * 130;
    const ahead = this.world.heightAt(aheadX, aheadZ);
    if (plane.y - ahead < 18) pitchCmd = Math.max(pitchCmd, 0.5);
    const throttleHeld = plane.throttle < throttleTarget ? 1 : plane.throttle > throttleTarget + 0.05 ? -1 : 0;
    const wind = this.world.windAt(plane.z, this.time);
    const events = plane.step(
      dt,
      { pitch: clamp(pitchCmd, -0.8, 0.8), roll: clamp(rollCmd, -0.6, 0.6) },
      throttleHeld,
      false,
      wind,
      this.world,
      this.time,
    );
    if (!attract) this._handleEvents(events);
    else {
      // In attract mode the rings still count visually but never end the
      // sortie: loop the course when the plane passes the runway.
      if (plane.z > this.world.runway.z + 120 || plane.crashed) {
        const keepScore = this.score;
        this._beginMission(this.mission);
        this.state = 'title';
        this.attract = true;
        this.score = keepScore;
      }
    }
  }

  // Post a floating message, replacing a live one with the same text
  // instead of stacking repeats (three "TERRAIN STRIKE!" lines at once).
  _say(text, life) {
    const existing = this.messages.find((m) => m.text === text);
    if (existing) {
      existing.life = Math.max(existing.life, life);
      return;
    }
    this.messages.push({ text, life });
  }

  _handleEvents(events) {
    for (const e of events) {
      if (e.type === 'ring') {
        this.score += FLIGHT.ringScore;
        this._say(`+${FLIGHT.ringScore} RING!`, 1.6);
        this._burst(e.ring.x, e.ring.y, e.ring.z);
        if (this.world.ringsPassed() >= this.world.rings.length) {
          this._say('ALL RINGS CLEAR — LAND ON THE RUNWAY', 3);
        }
      } else if (e.type === 'fuel-ring') {
        this.score += FLIGHT.fuelRingScore;
        this._say(`+${FLIGHT.fuelRingScore} FUEL RING`, 1.6);
        this._burst(e.ring.x, e.ring.y, e.ring.z);
      } else if (e.type === 'near-ring') {
        this._say('SO CLOSE — FLY THE RING', 1.4);
      } else if (e.type === 'ring-missed') {
        this._say(`MISSED RING ${e.ring.index + 1} — NEXT ONE`, 1.4);
      } else if (e.type === 'balloon') {
        this.score = Math.max(0, this.score - 25);
        this._say('BALLOON STRIKE −25', 1.6);
      } else if (e.type === 'near-miss') {
        this.score += FLIGHT.nearMissScore;
        this._say(`+${FLIGHT.nearMissScore} NEAR MISS`, 1.4);
      } else if (e.type === 'terrain') {
        this._say('TERRAIN STRIKE!', 1.6);
      } else if (e.type === 'hard-landing') {
        this._say('TOO HARD — EASE HER DOWN', 1.8);
      } else if (e.type === 'flameout') {
        this._say('FUEL EMPTY — GLIDING', 1.2);
      } else if (e.type === 'landed') {
        const timeBonus = Math.max(0, Math.round((this.mission.par - this.elapsed) * 4));
        this.score += FLIGHT.landingScore + timeBonus;
        this.endLine = `Clean landing · time bonus +${timeBonus} · ${this.world.ringsPassed()}/${this.world.rings.length} rings`;
        this._finish('landed');
      } else if (e.type === 'crashed') {
        this.crashWhy = e.why === 'terrain' ? 'Clipped the terrain.' : 'The airframe gave up.';
        this._finish('crashed');
      }
    }
    // Landing check also fires when the plane rolls past the strip's end.
    if (this.state === 'flying' && this.plane.z > this.world.runway.z + this.world.runway.length / 2 + 60) {
      this.endLine = 'Overshot the runway — the sortie ends in the fields.';
      this._finish('crashed');
    }
  }

  _finish(state) {
    this.state = state;
    this.finalStats = {
      score: this.score,
      rings: this.world.ringsPassed(),
      time: this.elapsed,
      fuel: this.plane.fuel,
      damage: this.plane.damage,
    };
  }

  _burst(x, y, z) {
    // Project the ring's screen position through the renderer's camera is
    // overkill here: burst at the plane's screen home with a ring offset.
    const px = VIEW.width / 2 + clamp((x - this.plane.x) * 6, -260, 260);
    const py = VIEW.height * 0.6 + clamp((this.plane.y - y) * 6, -160, 160);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      this.particles.push({
        kind: 'spark',
        x: px, y: py,
        vx: Math.cos(a) * 130, vy: Math.sin(a) * 130,
        life: 0.7, maxLife: 0.7,
      });
    }
  }

  _spawnStreak() {
    const side = this.fxRng() > 0.5 ? 1 : -1;
    this.particles.push({
      kind: 'streak',
      x: VIEW.width / 2 + side * (300 + this.fxRng() * 300),
      y: 80 + this.fxRng() * 560,
      vx: -side * 900, vy: 0,
      life: 0.25, maxLife: 0.25,
    });
  }

  _spawnSmoke() {
    this.particles.push({
      kind: 'smoke',
      x: VIEW.width / 2 + (this.fxRng() - 0.5) * 30,
      y: VIEW.height * 0.6 + 30,
      vx: 0, vy: 20,
      life: 0.9, maxLife: 0.9,
    });
  }

  _render() {
    // Advance particle positions in screen space once per rendered frame.
    for (const p of this.particles) {
      if (p.kind === 'spark') {
        p.x += p.vx * 0.016;
        p.y += p.vy * 0.016;
        p.vx *= 0.96;
        p.vy *= 0.96;
      }
    }
    this.renderer.draw({
      plane: this.plane,
      world: this.world,
      mission: this.mission,
      missions: MISSIONS,
      selectedMission: this.selectedMission,
      state: this.state,
      score: this.score,
      ringsPassed: this.world.ringsPassed(),
      ringsTotal: this.world.rings.length,
      elapsed: this.elapsed,
      time: this.time,
      messages: this.messages,
      particles: this.particles,
      wind: Math.abs(this.world.windAt(this.plane.z, this.time)),
      crashWhy: this.crashWhy,
      endLine: this.endLine,
      finalStats: this.finalStats,
    });
  }
}

const canvas = document.getElementById('game');
const game = new Game(canvas);
window.__game = game;
game.start();
