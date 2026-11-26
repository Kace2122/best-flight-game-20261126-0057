// Skyline Courier — the flight model.
// One job: move the plane one fixed step (dt = 1/60 s) — pitch, roll,
// throttle, lift, wind, fuel, damage — and report what happened
// (rings passed, strikes, touchdown, crash) as events.

import { FLIGHT, COURSE } from './config.js';
import { clamp } from './random.js';

export class Plane {
  constructor(mission) {
    this.reset(mission);
  }

  reset(mission) {
    this.x = 0;
    this.y = 62; // altitude above the valley floor
    this.z = 0;
    this.heading = 0; // radians, 0 = straight down the course (+z)
    this.pitch = 0; // radians, positive = nose up
    this.roll = 0; // radians, positive = bank right
    this.speed = 120;
    this.throttle = 0.62;
    this.fuel = mission.fuel;
    this.damage = 0;
    this.verticalSpeed = 0;
    this.grounded = false;
    this.landed = false;
    this.crashed = false;
    this.invuln = 0; // brief grace after a strike so one mistake can't chain-hit
    this.boostLeft = 100; // boost meter, refills slowly
    this.events = [];
  }

  // One fixed step. `axes` is { pitch, roll } in -1..1, `throttleHeld` is
  // -1/0/1, `boosting` is a boolean, `wind` is the lateral wind this step.
  // Returns the events that happened during the step.
  step(dt, axes, throttleHeld, boosting, wind, world, time) {
    this.events.length = 0;
    if (this.crashed || this.landed) return this.events;
    if (this.invuln > 0) this.invuln -= dt;

    // --- throttle ---
    this.throttle = clamp(this.throttle + throttleHeld * dt * 0.55, 0, 1);
    const wantBoost = boosting && this.boostLeft > 0 && this.fuel > 0;
    if (wantBoost) this.boostLeft = Math.max(0, this.boostLeft - FLIGHT.boostDrain * dt);
    else this.boostLeft = Math.min(100, this.boostLeft + 6 * dt);

    // --- speed: chase the throttle's target, boosted or not ---
    const target =
      FLIGHT.minSpeed +
      this.throttle * (FLIGHT.cruiseSpeed - FLIGHT.minSpeed) +
      (wantBoost ? FLIGHT.boostSpeed : 0);
    const rate = this.speed < target ? FLIGHT.accel : FLIGHT.accel * 0.7;
    this.speed += clamp(target - this.speed, -rate * dt, rate * dt);

    // --- attitude: pitch and roll chase the stick, with authority that
    // fades when slow (a stalled plane answers sluggishly) ---
    const authority = clamp((this.speed - 40) / 110, 0.25, 1);
    this.pitch = clamp(
      this.pitch + axes.pitch * FLIGHT.pitchRate * authority * dt,
      -FLIGHT.maxPitch,
      FLIGHT.maxPitch,
    );
    // With the stick centred the nose eases back toward level, so a new
    // pilot who holds climb for a second does not sail into the sky.
    if (axes.pitch === 0) this.pitch *= 1 - 0.35 * dt;
    // Roll eases back toward level when the stick is centred.
    const rollTarget = axes.roll * FLIGHT.maxRoll;
    this.roll += clamp(rollTarget - this.roll, -FLIGHT.rollRate * dt, FLIGHT.rollRate * dt);
    this.roll *= 1 - 0.25 * dt * (axes.roll === 0 ? 1 : 0);
    // Banking turns the heading; a level plane flies straight. A right bank
    // (positive roll) turns the nose toward +x, i.e. heading increases.
    this.heading += this.roll * FLIGHT.turnRate * dt * (this.speed / FLIGHT.cruiseSpeed);

    // --- motion ---
    const forward = this.speed * dt;
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    this.x += fx * forward + wind * dt;
    this.z += fz * forward;
    // Climb from pitch, minus sink when slow or throttled back.
    const lift = Math.sin(this.pitch) * this.speed * 0.62;
    const sink = this.speed < FLIGHT.minSpeed + 25 ? FLIGHT.sinkRate * (1 - this.speed / 160) : 0;
    this.verticalSpeed = lift - sink;
    this.y += this.verticalSpeed * dt;
    this.y = Math.max(this.y, 0.5);

    // --- fuel ---
    const burn = FLIGHT.fuelIdle + this.throttle * FLIGHT.fuelBurn + (wantBoost ? 1.6 : 0);
    this.fuel = Math.max(0, this.fuel - burn * dt);
    if (this.fuel <= 0) {
      this.throttle = Math.max(0, this.throttle - dt * 0.4);
      this.events.push({ type: 'flameout' });
    }

    // --- rings: flew within the ring's circle? (a 3D distance check, so a
    // ring is never "passed" by crossing its z-plane far to the side, and a
    // ring left behind is marked missed instead of chased forever) ---
    for (const ring of world.rings) {
      if (ring.passed || ring.missed) continue;
      const d = Math.hypot(this.x - ring.x, this.y - ring.y, this.z - ring.z);
      if (d < ring.r) {
        ring.passed = true;
        if (ring.kind === 'fuel') {
          this.fuel = Math.min(100, this.fuel + FLIGHT.fuelRingBonus);
          this.events.push({ type: 'fuel-ring', ring });
        } else {
          this.events.push({ type: 'ring', ring });
        }
      } else if (d < ring.r + 14) {
        if (!ring.warned) {
          ring.warned = true;
          this.events.push({ type: 'near-ring', ring });
        }
      } else if (this.z > ring.z + 60) {
        ring.missed = true;
        this.events.push({ type: 'ring-missed', ring });
      }
    }

    // --- balloons: a soft bump, a hard lesson ---
    for (const b of world.balloons) {
      const d = Math.hypot(this.x - b.x, this.y - b.y, this.z - b.z);
      if (d < b.r + 3) {
        if (!b.hit && this.invuln <= 0) {
          b.hit = true;
          this.invuln = 1.2;
          this.damage = Math.min(100, this.damage + FLIGHT.damageBalloon);
          this.speed *= 0.82;
          this.events.push({ type: 'balloon', balloon: b });
        }
      } else if (d < b.r + 26 && !b.nearMissed) {
        b.nearMissed = true;
        this.events.push({ type: 'near-miss', balloon: b });
      }
    }

    // --- terrain and landing ---
    const ground = world.heightAt(this.x, this.z);
    const clearance = this.y - ground;
    if (clearance <= 2 && this.invuln <= 0) {
      if (world.isOverRunway(this.x, this.z)) {
        if (Math.abs(this.verticalSpeed) <= FLIGHT.safeLandingVs && Math.abs(this.roll) < 0.5) {
          this.landed = true;
          this.grounded = true;
          this.y = ground + 2;
          this.events.push({ type: 'landed' });
        } else {
          this.invuln = 1.2;
          this.damage = Math.min(100, this.damage + FLIGHT.damageHardLanding);
          this.y = ground + 2;
          this.verticalSpeed = 0;
          this.events.push({ type: 'hard-landing' });
          if (this.damage >= 100) this._crash('hard landing');
        }
      } else {
        this.invuln = 1.2;
        this.damage = Math.min(100, this.damage + FLIGHT.damageTerrain);
        this.y = ground + 2;
        this.speed *= 0.55;
        this.events.push({ type: 'terrain' });
        if (this.damage >= 100) this._crash('terrain');
      }
    }

    if (this.damage >= 100 && !this.crashed) this._crash('damage');
    return this.events;
  }

  _crash(why) {
    this.crashed = true;
    this.events.push({ type: 'crashed', why });
  }

  // Readouts the HUD and the scorer share.
  get altitudeFt() {
    return Math.max(0, Math.round((this.y - 2) * 32));
  }

  get speedKts() {
    return Math.round(this.speed);
  }

  get headingDeg() {
    // Compass heading: +z is north, +x is east, so heading is atan2(x, z).
    const deg = ((this.heading * 180) / Math.PI) % 360;
    return Math.round((deg + 360) % 360);
  }

  get courseProgress() {
    return clamp(this.z / COURSE.runwayZ, 0, 1);
  }
}
