// Skyline Courier — tuning constants and mission definitions.
// One job: every number the game balances on lives here, so the flight
// model, the world and the renderer all agree on the same values.

export const VIEW = {
  width: 1280,
  height: 720,
  focal: 560, // perspective focal length in screen pixels
  horizonRest: 330, // horizon line (px from top) when pitch is level
  far: 900, // how far ahead the terrain draws (world units)
  near: 12,
  rows: 46, // terrain depth slices drawn per frame
  cols: 36, // lateral samples per terrain slice
};

export const FLIGHT = {
  minSpeed: 55, // knots-ish; below this the plane mushes and sinks
  cruiseSpeed: 150,
  maxSpeed: 235,
  accel: 42, // speed gained per second toward the throttle target
  climbRate: 34, // vertical speed per unit of pitch input at cruise
  sinkRate: 9, // gravity sink when slow or throttle low
  pitchRate: 0.9, // radians per second of pitch authority
  rollRate: 2.4, // radians per second of roll authority
  turnRate: 0.65, // heading change per second at full bank
  maxPitch: 0.62,
  maxRoll: 1.15,
  boostSpeed: 60, // extra speed while boosting
  boostDrain: 22, // fuel per second while boosting
  fuelBurn: 1.05, // fuel per second at full throttle
  fuelIdle: 0.25, // fuel per second at idle
  damageTerrain: 34, // damage from a terrain strike
  damageBalloon: 22, // damage from a balloon strike
  damageHardLanding: 30, // damage when touching down too hard
  safeLandingVs: 11, // max vertical speed for a clean landing
  ringRadius: 22, // target ring radius (world units)
  fuelRingBonus: 26, // fuel restored by a green fuel ring
  ringScore: 100,
  fuelRingScore: 50,
  landingScore: 500,
  nearMissScore: 25,
};

// Three contracts on the title screen. Each is a different sortie with its
// own seed, so its rings, weather and terrain are a fixed, replayable course.
export const MISSIONS = [
  {
    id: 'ring-run',
    index: 0,
    name: 'Ring Run',
    seed: 1101,
    tagline: 'Thread 12 sky rings over the valley. Pure flying, best time wins.',
    rings: 12,
    fuel: 100,
    wind: 0.0,
    gusts: 0.0,
    sky: 'day',
    par: 75, // par time in seconds for the time bonus
  },
  {
    id: 'courier',
    index: 1,
    name: 'Island Courier',
    seed: 2207,
    tagline: 'Three drop zones across the islands. Mind the fuel — it is a long way home.',
    rings: 11,
    fuel: 82,
    wind: 0.35,
    gusts: 0.15,
    sky: 'dusk',
    par: 110,
  },
  {
    id: 'storm',
    index: 2,
    name: 'Storm Line',
    seed: 3313,
    tagline: 'Ten rings through a squall line. Gusts shove you sideways — fly the wind, not against it.',
    rings: 10,
    fuel: 92,
    wind: 0.6,
    gusts: 0.85,
    sky: 'storm',
    par: 95,
  },
];

// Sky palettes, one per mission mood. The renderer picks by mission.sky.
export const SKIES = {
  day: {
    top: '#2f6fd0', mid: '#7fb2e8', low: '#cfe6f7',
    sun: '#fff3c4', sunCore: '#fffbe8',
    fog: 'rgba(207, 230, 247, 0.55)',
    groundNear: '#5d8f4e', groundFar: '#7fae6d',
  },
  dusk: {
    top: '#3a2d63', mid: '#c96f4a', low: '#f2b880',
    sun: '#ffb36b', sunCore: '#ffe9c4',
    fog: 'rgba(242, 184, 128, 0.5)',
    groundNear: '#6b7a4a', groundFar: '#8a7a55',
  },
  storm: {
    top: '#232a38', mid: '#4a5568', low: '#7c8798',
    sun: '#d7dee8', sunCore: '#f2f5f9',
    fog: 'rgba(124, 135, 152, 0.6)',
    groundNear: '#4c5a4a', groundFar: '#5f6d5e',
  },
};

export const COURSE = {
  ringSpacing: 150, // world units between consecutive rings
  firstRingZ: 170,
  runwayZ: 2100, // the strip sits at the end of every course
  runwayLength: 260,
  runwayWidth: 34,
  corridorHalf: 80, // terrain is flattened inside this |x| band along the route
  mountainHeight: 175, // peak terrain height away from the corridor
};
