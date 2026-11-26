// Skyline Courier — the course.
// One job: build a fixed, seeded world for a mission — terrain height,
// the ring course, balloons, towns, clouds and the runway — and answer
// questions about it (height at a point, next ring, runway bounds).

import { COURSE, FLIGHT } from './config.js';
import { makeNoise, mulberry32, clamp } from './random.js';

export class World {
  constructor(mission) {
    this.mission = mission;
    this.seed = mission.seed;
    this.rng = mulberry32(mission.seed);
    // Two octaves of value noise: broad hills plus finer ridges.
    this.noiseLow = makeNoise(mission.seed + 11, 260);
    this.noiseHigh = makeNoise(mission.seed + 77, 90);
    this.rings = this._buildRings();
    this.balloons = this._buildBalloons();
    this.clouds = this._buildClouds();
    this.towns = this._buildTowns();
    this.trees = this._buildTrees();
    this.fields = this._buildFields();
    this.runway = {
      z: COURSE.runwayZ,
      length: COURSE.runwayLength,
      width: COURSE.runwayWidth,
      x: 0,
    };
  }

  // Terrain height at (x, z). The flight corridor (|x| < corridorHalf) is
  // flattened toward a gentle valley floor so the course stays flyable,
  // while the sides rise into mountains. The runway area is flat.
  heightAt(x, z) {
    const n =
      this.noiseLow(x, z) * 0.8 + this.noiseHigh(x, z) * 0.2;
    let h = (n - 0.42) * COURSE.mountainHeight * 2.1;
    h = Math.max(h, -6);
    // Flatten the corridor along the route.
    const ax = Math.abs(x);
    const corridor = clamp((ax - 14) / (COURSE.corridorHalf - 14), 0, 1);
    const valleyFloor = 4 + this.noiseLow(x * 0.15, z) * 16;
    h = valleyFloor + (h - valleyFloor) * corridor;
    // Flat apron around the runway.
    const dz = Math.abs(z - COURSE.runwayZ);
    if (dz < COURSE.runwayLength * 0.75 && ax < COURSE.runwayWidth * 1.6) {
      const t = clamp(1 - dz / (COURSE.runwayLength * 0.75), 0, 1);
      const t2 = clamp(1 - ax / (COURSE.runwayWidth * 1.6), 0, 1);
      h = h * (1 - t * t2) + 2 * t * t2;
    }
    return h;
  }

  _buildRings() {
    const rings = [];
    const rng = this.rng;
    let z = COURSE.firstRingZ;
    for (let i = 0; i < this.mission.rings; i++) {
      const lateral = (rng() - 0.5) * 60;
      // The first ring sits near the start altitude so the opening is a
      // gentle climb, not a scramble; later rings stay in a flyable band.
      const altitude = i === 0 ? 62 + (rng() - 0.5) * 20 : 55 + rng() * 55;
      const kind = i > 0 && i % 4 === 3 ? 'fuel' : 'score';
      rings.push({
        index: i,
        x: lateral,
        y: altitude,
        z,
        r: FLIGHT.ringRadius,
        kind,
        passed: false,
      });
      z += COURSE.ringSpacing + (rng() - 0.5) * 36;
    }
    return rings;
  }

  _buildBalloons() {
    const balloons = [];
    const rng = this.rng;
    for (let i = 0; i < 9; i++) {
      const nearRing = this.rings[Math.min(i + 1, this.rings.length - 1)];
      const side = rng() > 0.5 ? 1 : -1;
      balloons.push({
        x: nearRing.x + side * (26 + rng() * 30),
        y: nearRing.y + (rng() - 0.5) * 40,
        z: nearRing.z + (rng() - 0.5) * 90,
        r: 9 + rng() * 5,
        hue: Math.floor(rng() * 360),
        phase: rng() * Math.PI * 2,
      });
    }
    return balloons;
  }

  _buildClouds() {
    const clouds = [];
    const rng = this.rng;
    for (let i = 0; i < 26; i++) {
      clouds.push({
        x: (rng() - 0.5) * 900,
        y: 150 + rng() * 160,
        z: 120 + rng() * 2200,
        s: 40 + rng() * 90,
        a: 0.35 + rng() * 0.4,
      });
    }
    return clouds;
  }

  _buildTrees() {
    // Scattered pines along the valley give the pilot speed and altitude
    // cues from high up, where the bare terrain reads as flat green.
    const trees = [];
    const rng = this.rng;
    for (let i = 0; i < 150; i++) {
      const x = (rng() - 0.5) * 300;
      if (Math.abs(x) < 24) continue; // keep the strip itself clear
      trees.push({
        x,
        z: 60 + rng() * 2100,
        s: 5 + rng() * 6,
      });
    }
    return trees;
  }

  _buildFields() {
    // Farmland patches across the valley floor break up the flat green
    // from altitude: each is a seeded rectangle with its own crop shade.
    const fields = [];
    const rng = this.rng;
    const shades = ['#6f9a52', '#87a856', '#a8a05c', '#7d8f4e', '#94a85a'];
    for (let i = 0; i < 46; i++) {
      const x = (rng() - 0.5) * 320;
      if (Math.abs(x) < 26) continue; // keep the strip itself clear
      fields.push({
        x,
        z: 80 + rng() * 2050,
        w: 30 + rng() * 55,
        l: 40 + rng() * 70,
        shade: shades[Math.floor(rng() * shades.length)],
      });
    }
    return fields;
  }

  _buildTowns() {
    // A few tiny towns sit beside the route; drop-zone rings hover over them.
    const towns = [];
    const rng = this.rng;
    for (let i = 0; i < 4; i++) {
      const z = 420 + i * 480 + rng() * 120;
      towns.push({
        x: (rng() > 0.5 ? 1 : -1) * (95 + rng() * 70),
        z,
        houses: 5 + Math.floor(rng() * 6),
        seed: this.seed + 500 + i,
      });
    }
    return towns;
  }

  nextRing() {
    return this.rings.find((r) => !r.passed && !r.missed) || null;
  }

  ringsPassed() {
    return this.rings.filter((r) => r.passed).length;
  }

  isOverRunway(x, z) {
    return (
      Math.abs(x - this.runway.x) < this.runway.width / 2 &&
      Math.abs(z - this.runway.z) < this.runway.length / 2
    );
  }

  // Lateral wind at this point in the course: a steady push plus slow gusts
  // whose phase is fixed by the seed, so the wind is the same every run.
  windAt(z, t) {
    const m = this.mission;
    if (m.wind === 0) return 0;
    const gust = Math.sin(z * 0.004 + t * 0.35) * m.gusts;
    const sway = Math.sin(z * 0.0016 + 1.7) * 0.5;
    return (m.wind * 14 + gust * 12) * (0.6 + 0.4 * sway);
  }
}
