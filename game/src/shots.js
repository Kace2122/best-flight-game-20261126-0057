// Skyline Courier — screenshot presets.
// One job: put the game into a fixed, replayable scene for a screenshot.
// A `?shot=<name>` page load starts a mission, flies it with the autopilot
// for a fixed number of simulated seconds, then freezes on one rendered
// frame. The shot is a real render of the game's own code, and the same
// preset always produces the same frame.

import { MISSIONS } from './config.js';

export const SHOTS = {
  // Cover: mid-course on Ring Run, a ring dead ahead, HUD lit, sun high.
  cover: { mission: 0, seconds: 10, message: null },
  // A ring pass at close range, burst particles in frame.
  rings: { mission: 0, seconds: 6.4, message: '+100 RING!' },
  // Final approach: the runway fills the view ahead.
  runway: { mission: 0, seconds: 18.5, message: 'RUNWAY AHEAD' },
  // Storm Line: dark sky, gusts, a balloon drifting across the course.
  storm: { mission: 2, seconds: 13, message: 'GUSTS!' },
};

export function shotFromUrl() {
  try {
    const name = new URLSearchParams(window.location.search).get('shot');
    if (name && SHOTS[name]) return { name, ...SHOTS[name] };
  } catch {
    // No window / no query string: not a shot run.
  }
  return null;
}

export function missionForShot(shot) {
  return MISSIONS[shot.mission] || MISSIONS[0];
}
