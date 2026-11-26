// Skyline Courier — the renderer.
// One job: draw one frame of the game on the canvas — sky, sun, clouds,
// terrain, runway, rings, balloons, the aircraft, particles and the full
// HUD (altitude, speed, heading, fuel, attitude, score) — plus the title,
// pause and end-of-sortie overlays. Nothing here changes game state.

import { VIEW, SKIES, COURSE } from './config.js';
import { clamp, lerp } from './random.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.canvas.width = VIEW.width;
    this.canvas.height = VIEW.height;
  }

  draw(s) {
    const ctx = this.ctx;
    const W = VIEW.width;
    const H = VIEW.height;
    const sky = SKIES[s.mission.sky];
    const plane = s.plane;

    // --- camera: behind and above the plane, looking along its heading ---
    const fx = Math.sin(plane.heading);
    const fz = Math.cos(plane.heading);
    const rx = Math.cos(plane.heading);
    const rz = -Math.sin(plane.heading);
    const cam = {
      x: plane.x - fx * 16,
      y: plane.y + 6.5,
      z: plane.z - fz * 16,
    };
    const camPitch = plane.pitch * 0.45;
    const horizonY = H * 0.46 + camPitch * VIEW.focal * 0.9;

    // --- sky ---
    const grad = ctx.createLinearGradient(0, 0, 0, horizonY + 40);
    grad.addColorStop(0, sky.top);
    grad.addColorStop(0.55, sky.mid);
    grad.addColorStop(1, sky.low);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, horizonY + 40);
    // sun
    const sunX = W * 0.79;
    const sunY = H * 0.15;
    const sun = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 90);
    sun.addColorStop(0, sky.sunCore);
    sun.addColorStop(0.25, sky.sun);
    sun.addColorStop(1, 'rgba(255, 243, 196, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(sunX - 95, sunY - 95, 190, 190);

    // --- projection helper ---
    const project = (x, y, z) => {
      const dx = x - cam.x;
      const dy = y - cam.y;
      const dz = z - cam.z;
      const depth = dx * fx + dz * fz;
      const lat = dx * rx + dz * rz;
      if (depth < 2) return null;
      const s = VIEW.focal / depth;
      return {
        x: W / 2 + lat * s,
        y: horizonY - dy * s,
        s,
        depth,
      };
    };

    // --- clouds (far to near) ---
    const clouds = [...s.world.clouds].sort((a, b) => b.z - a.z);
    for (const c of clouds) {
      const p = project(c.x, c.y, c.z);
      if (!p || p.x < -200 || p.x > W + 200 || p.y < -100 || p.y > horizonY + 60) continue;
      const r = c.s * p.s;
      ctx.fillStyle = `rgba(255,255,255,${c.a})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r * 0.36, 0, 0, Math.PI * 2);
      ctx.ellipse(p.x - r * 0.5, p.y + r * 0.08, r * 0.6, r * 0.28, 0, 0, Math.PI * 2);
      ctx.ellipse(p.x + r * 0.55, p.y + r * 0.1, r * 0.55, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // --- terrain: strips far to near, each a polygon across the view ---
    const step = (VIEW.far - VIEW.near) / VIEW.rows;
    let prevRow = null;
    for (let i = VIEW.rows - 1; i >= 0; i--) {
      const d = VIEW.near + i * step;
      const spread = (d * (W / 2)) / VIEW.focal * 1.12;
      const pts = [];
      let lastGood = null;
      for (let j = 0; j < VIEW.cols; j++) {
        const t = j / (VIEW.cols - 1) - 0.5;
        const wx = cam.x + fx * d + rx * t * spread * 2;
        const wz = cam.z + fz * d + rz * t * spread * 2;
        const wy = s.world.heightAt(wx, wz);
        const p = project(wx, wy, wz);
        // A point behind the camera has no screen position: reuse the last
        // good one so the strip never spikes up to the horizon.
        if (p) {
          lastGood = { x: p.x, y: p.y, h: wy };
          pts.push(lastGood);
        } else if (lastGood) {
          pts.push({ x: lastGood.x, y: lastGood.y, h: wy });
        } else {
          pts.push({ x: W / 2 + t * W, y: horizonY, h: wy });
        }
      }
      if (prevRow) {
        // Fill the strip between this row and the nearer row drawn before.
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (const p of pts) ctx.lineTo(p.x, p.y);
        for (let k = prevRow.length - 1; k >= 0; k--) ctx.lineTo(prevRow[k].x, prevRow[k].y);
        ctx.closePath();
        const avgH = pts.reduce((a, p) => a + p.h, 0) / pts.length;
        const fogT = clamp(1 - d / VIEW.far, 0, 1);
        ctx.fillStyle = this._groundColor(avgH, fogT, sky);
        ctx.fill();
      }
      prevRow = pts;
    }
    // Ground below the horizon where the terrain runs out: a soft gradient
    // from the fogged valley green down to a darker foreground.
    const ggrad = ctx.createLinearGradient(0, horizonY, 0, H);
    ggrad.addColorStop(0, sky.groundNear);
    ggrad.addColorStop(1, '#3d5a38');
    ctx.fillStyle = ggrad;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // --- towns: little roof clusters beside the route ---
    for (const town of s.world.towns) {
      for (let k = 0; k < town.houses; k++) {
        const hx = town.x + ((k * 37) % 60) - 30;
        const hz = town.z + ((k * 53) % 70) - 35;
        const gy = s.world.heightAt(hx, hz);
        const p = project(hx, gy, hz);
        if (!p || p.depth > VIEW.far) continue;
        const w = 7 * p.s;
        ctx.fillStyle = '#8a6f5c';
        ctx.fillRect(p.x - w / 2, p.y - w * 0.9, w, w * 0.9);
        ctx.fillStyle = '#b0492f';
        ctx.beginPath();
        ctx.moveTo(p.x - w / 2, p.y - w * 0.9);
        ctx.lineTo(p.x, p.y - w * 1.5);
        ctx.lineTo(p.x + w / 2, p.y - w * 0.9);
        ctx.closePath();
        ctx.fill();
      }
    }

    // --- farmland patches on the valley floor ---
    for (const f of s.world.fields) {
      const gy = s.world.heightAt(f.x, f.z);
      const corners = [
        [f.x - f.w / 2, gy + 0.4, f.z - f.l / 2],
        [f.x + f.w / 2, gy + 0.4, f.z - f.l / 2],
        [f.x + f.w / 2, gy + 0.4, f.z + f.l / 2],
        [f.x - f.w / 2, gy + 0.4, f.z + f.l / 2],
      ].map(([x, y, z]) => project(x, y, z));
      if (!corners.every(Boolean)) continue;
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (const c of corners) ctx.lineTo(c.x, c.y);
      ctx.closePath();
      ctx.fillStyle = f.shade;
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // --- trees: pines along the valley, drawn over the terrain ---
    for (const tree of s.world.trees) {
      const gy = s.world.heightAt(tree.x, tree.z);
      const p = project(tree.x, gy, tree.z);
      if (!p || p.depth > VIEW.far || p.x < -20 || p.x > W + 20 || p.y < horizonY - 40 || p.y > H + 10) continue;
      const w = tree.s * p.s;
      if (w < 1.5) continue;
      ctx.fillStyle = '#2d4a26';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - w * 2.2);
      ctx.lineTo(p.x - w * 0.8, p.y);
      ctx.lineTo(p.x + w * 0.8, p.y);
      ctx.closePath();
      ctx.fill();
    }

    // --- runway: dark strip with centreline, drawn over the terrain ---
    // The near end may sit behind the camera on final: clamp it ahead so
    // the strip never vanishes the moment the plane crosses the threshold.
    const rw = s.world.runway;
    const rwNear = Math.max(rw.z - rw.length / 2, cam.z + 8);
    const rwFar = rw.z + rw.length / 2;
    if (rwFar > cam.z + 8) {
      const corners = [
        [rw.x - rw.width / 2, 2.4, rwNear],
        [rw.x + rw.width / 2, 2.4, rwNear],
        [rw.x + rw.width / 2, 2.4, rwFar],
        [rw.x - rw.width / 2, 2.4, rwFar],
      ].map(([x, y, z]) => project(x, y, z));
      if (corners.every(Boolean)) {
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (const c of corners) ctx.lineTo(c.x, c.y);
        ctx.closePath();
        ctx.fillStyle = '#3a3f46';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        // Cap the width: at touchdown the strip is metres away, and an
        // uncapped width turns the centreline into fat bars.
        ctx.lineWidth = Math.min(9, Math.max(1, 2.4 * corners[0].s));
        ctx.beginPath();
        const c0 = project(rw.x, 2.5, rwNear + 12);
        const c1 = project(rw.x, 2.5, rwFar - 12);
        if (c0 && c1) {
          ctx.setLineDash([14, 12]);
          ctx.moveTo(c0.x, c0.y);
          ctx.lineTo(c1.x, c1.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // Threshold bars at the near end.
        const t0 = project(rw.x - rw.width / 2 + 3, 2.5, rwNear + 8);
        const t1 = project(rw.x + rw.width / 2 - 3, 2.5, rwNear + 8);
        if (t0 && t1) {
          ctx.strokeStyle = '#f5f5f5';
          ctx.lineWidth = Math.min(12, Math.max(2, 5 * t0.s));
          ctx.beginPath();
          ctx.moveTo(t0.x, t0.y);
          ctx.lineTo(t1.x, t1.y);
          ctx.stroke();
        }
      }
    }

    // --- rings and balloons, far to near ---
    const drawables = [];
    for (const ring of s.world.rings) drawables.push({ z: ring.z, kind: 'ring', ring });
    for (const b of s.world.balloons) drawables.push({ z: b.z, kind: 'balloon', b });
    drawables.sort((a, b) => b.z - a.z);
    for (const d of drawables) {
      if (d.kind === 'ring') this._drawRing(ctx, project, d.ring, s);
      else this._drawBalloon(ctx, project, d.b, s.time);
    }

    // --- plane shadow on the ground ---
    const groundY = s.world.heightAt(plane.x, plane.z);
    const shadow = project(plane.x, groundY + 0.6, plane.z);
    if (shadow && plane.y - groundY < 220) {
      const fade = clamp(1 - (plane.y - groundY) / 220, 0, 1);
      ctx.fillStyle = `rgba(20, 30, 20, ${0.28 * fade})`;
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y, 26 * shadow.s * fade + 4, 8 * shadow.s * fade + 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // --- the aircraft, chase view, banking with roll ---
    this._drawPlane(ctx, s);

    // --- particles (ring bursts, smoke, speed lines) ---
    this._drawParticles(ctx, s);

    // --- HUD ---
    this._drawHud(ctx, s, sky);

    // --- overlays ---
    if (s.state === 'title') this._drawTitle(ctx, s);
    else if (s.state === 'paused') this._drawCenterCard(ctx, 'PAUSED', 'P — resume · R — restart · ENTER — menu');
    else if (s.state === 'crashed') this._drawEndCard(ctx, s, 'DOWN', s.crashWhy || 'The sky wins this round.');
    else if (s.state === 'landed' || s.state === 'complete') {
      this._drawEndCard(ctx, s, s.state === 'landed' ? 'TOUCHDOWN!' : 'SORTIE COMPLETE', s.endLine || 'Clean flying, courier.');
    }
  }

  _groundColor(h, fogT, sky) {
    // Height bands: valley green -> forest -> rock -> snow, fogged by distance.
    let r, g, b;
    if (h < 14) { r = 96; g = 143; b = 78; }
    else if (h < 55) { r = 84; g = 122; b = 70; }
    else if (h < 105) { r = 122; g = 104; b = 88; }
    else { r = 226; g = 230; b = 234; }
    const t = 1 - fogT * 0.55;
    const fr = lerp(207, r, t), fg = lerp(230, g, t), fb = lerp(247, b, t);
    return `rgb(${fr | 0},${fg | 0},${fb | 0})`;
  }

  _drawRing(ctx, project, ring, s) {
    if (ring.passed) return;
    const p = project(ring.x, ring.y, ring.z);
    if (!p || p.depth > VIEW.far + 60) return;
    const rad = Math.max(2, ring.r * p.s);
    const isNext = s.world.nextRing() === ring;
    const fuel = ring.kind === 'fuel';
    const base = fuel ? '46, 204, 113' : isNext ? '255, 176, 32' : '64, 224, 255';
    // Beacon beam for the next ring so the pilot can find it.
    if (isNext) {
      const top = project(ring.x, ring.y + 90, ring.z);
      if (top) {
        const beam = ctx.createLinearGradient(p.x, p.y, top.x, top.y);
        beam.addColorStop(0, `rgba(${base},0.35)`);
        beam.addColorStop(1, `rgba(${base},0)`);
        ctx.strokeStyle = beam;
        ctx.lineWidth = Math.max(2, rad * 0.12);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(top.x, top.y);
        ctx.stroke();
      }
    }
    ctx.lineWidth = Math.max(2, rad * 0.16);
    ctx.strokeStyle = `rgba(${base},0.28)`;
    ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.25, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = Math.max(2, rad * 0.09);
    ctx.strokeStyle = `rgba(${base},0.95)`;
    ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.stroke();
    // Inner chevrons point the way through.
    ctx.fillStyle = `rgba(${base},0.9)`;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - rad * 0.45);
    ctx.lineTo(p.x + rad * 0.28, p.y);
    ctx.lineTo(p.x, p.y + rad * 0.45);
    ctx.lineTo(p.x - rad * 0.28, p.y);
    ctx.closePath();
    ctx.fill();
    if (fuel) {
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.max(10, rad * 0.4)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FUEL', p.x, p.y - rad * 1.45);
    }
  }

  _drawBalloon(ctx, project, b, time) {
    const bob = Math.sin(time * 0.7 + b.phase) * 3;
    const p = project(b.x, b.y + bob, b.z);
    if (!p || p.depth > VIEW.far) return;
    const r = Math.max(2, b.r * p.s);
    const grad = ctx.createLinearGradient(p.x - r, p.y - r, p.x + r, p.y + r);
    grad.addColorStop(0, `hsl(${b.hue}, 75%, 62%)`);
    grad.addColorStop(1, `hsl(${b.hue}, 70%, 38%)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.45, r, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Basket.
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(p.x - r * 0.28, p.y + r * 1.05, r * 0.56, r * 0.42);
  }

  _drawPlane(ctx, s) {
    const plane = s.plane;
    const W = VIEW.width;
    const px = W / 2 + plane.roll * 26;
    const py = VIEW.height * 0.60 - plane.pitch * 34;
    const scale = 1.05;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(plane.roll * 0.85);
    ctx.scale(scale, scale);
    // Prop blur at the nose (top of the sprite, away from the camera).
    ctx.fillStyle = 'rgba(220, 230, 240, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, -52, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wings.
    ctx.fillStyle = '#d8433c';
    ctx.beginPath();
    ctx.moveTo(-64, -6); ctx.lineTo(-8, -14); ctx.lineTo(-8, 2); ctx.lineTo(-64, 10); ctx.closePath();
    ctx.moveTo(64, -6); ctx.lineTo(8, -14); ctx.lineTo(8, 2); ctx.lineTo(64, 10); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b2312b';
    ctx.beginPath();
    ctx.moveTo(-20, 34); ctx.lineTo(-6, 30); ctx.lineTo(-6, 40); ctx.lineTo(-20, 42); ctx.closePath();
    ctx.moveTo(20, 34); ctx.lineTo(6, 30); ctx.lineTo(6, 40); ctx.lineTo(20, 42); ctx.closePath();
    ctx.fill();
    // Fuselage.
    const body = ctx.createLinearGradient(-10, 0, 10, 0);
    body.addColorStop(0, '#f4f6f8');
    body.addColorStop(0.5, '#ffffff');
    body.addColorStop(1, '#c9d2da');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.quadraticCurveTo(11, -20, 10, 18);
    ctx.quadraticCurveTo(9, 44, 0, 48);
    ctx.quadraticCurveTo(-9, 44, -10, 18);
    ctx.quadraticCurveTo(-11, -20, 0, -56);
    ctx.fill();
    // Canopy.
    ctx.fillStyle = '#1d4e79';
    ctx.beginPath();
    ctx.ellipse(0, -18, 6.5, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(-2, -24, 2.5, 5, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // Tail fin.
    ctx.fillStyle = '#d8433c';
    ctx.beginPath();
    ctx.moveTo(0, 44); ctx.lineTo(-7, 58); ctx.lineTo(7, 58); ctx.closePath();
    ctx.fill();
    // Registration + nav lights.
    ctx.fillStyle = '#22303c';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SK-01', 0, 34);
    ctx.fillStyle = '#ff3b30';
    ctx.beginPath(); ctx.arc(-64, 2, 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#34c759';
    ctx.beginPath(); ctx.arc(64, 2, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawParticles(ctx, s) {
    for (const p of s.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255, 200, 60, ${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2 + 3 * a, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(60, 60, 60, ${a * 0.5})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6 + (1 - a) * 14, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'streak') {
        ctx.strokeStyle = `rgba(255,255,255,${a * 0.5})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.vx * 0.06, p.y + p.vy * 0.06);
        ctx.stroke();
      }
    }
  }

  _drawHud(ctx, s, sky) {
    const W = VIEW.width;
    const H = VIEW.height;
    const plane = s.plane;
    ctx.save();
    // Top bar.
    ctx.fillStyle = 'rgba(10, 18, 30, 0.55)';
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.font = '700 19px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE ${s.score.toLocaleString('en-US')}`, 16, 24);
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`RINGS ${s.ringsPassed}/${s.ringsTotal}`, 170, 24);
    ctx.fillStyle = '#9fd8ff';
    ctx.fillText(`TIME ${this._fmtTime(s.elapsed)}`, 300, 24);
    // Compass strip, centred.
    const cx = W / 2;
    const heading = plane.headingDeg;
    ctx.fillStyle = '#fff';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let off = -60; off <= 60; off += 15) {
      const deg = (heading + off + 360) % 360;
      const x = cx + off * 3.4;
      const card = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[deg];
      ctx.fillText(card || String(deg), x, 16);
      ctx.fillRect(x - 1, 26, 2, off % 45 === 0 ? 9 : 5);
    }
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(cx - 6, 38); ctx.lineTo(cx + 6, 38); ctx.lineTo(cx, 46); ctx.closePath();
    ctx.fill();
    // Right-hand readouts.
    ctx.textAlign = 'right';
    ctx.font = '700 19px system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(`ALT ${plane.altitudeFt.toLocaleString('en-US')} FT`, W - 16, 15);
    ctx.fillText(`SPD ${plane.speedKts} KT`, W - 16, 36);
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillStyle = '#9fd8ff';
    ctx.fillText(`HDG ${String(heading).padStart(3, '0')}°`, W - 190, 24);

    // Attitude indicator, bottom left.
    const ax = 78, ay = H - 78, ar = 54;
    ctx.save();
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.clip();
    ctx.translate(ax, ay);
    ctx.rotate(-plane.roll);
    ctx.translate(0, plane.pitch * 52);
    ctx.fillStyle = '#3f8fd2';
    ctx.fillRect(-ar - 4, -ar - 60, ar * 2 + 8, ar + 60);
    ctx.fillStyle = '#8a5a34';
    ctx.fillRect(-ar - 4, 0, ar * 2 + 8, ar + 60);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-ar, 0); ctx.lineTo(ar, 0); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();
    // Fixed aircraft symbol over the ball.
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ax - 26, ay); ctx.lineTo(ax - 8, ay); ctx.moveTo(ax + 8, ay); ctx.lineTo(ax + 26, ay);
    ctx.moveTo(ax, ay - 3); ctx.lineTo(ax, ay + 3);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('ATT', ax - ar, ay + ar + 16);

    // Throttle + boost, beside the attitude ball.
    const tx = 150, ty = H - 118;
    ctx.fillStyle = 'rgba(10, 18, 30, 0.55)';
    ctx.fillRect(tx - 6, ty - 6, 26, 108);
    ctx.fillStyle = '#2f6fd0';
    ctx.fillRect(tx, ty + 96 - plane.throttle * 96, 14, plane.throttle * 96);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(tx + 16, ty + 96 - (plane.boostLeft / 100) * 96, 4, (plane.boostLeft / 100) * 96);
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('THR', tx - 2, ty - 10);
    ctx.fillText('BST', tx - 2, ty + 112);

    // Fuel + hull, bottom right.
    const fx0 = W - 216, fy = H - 96;
    ctx.fillStyle = 'rgba(10, 18, 30, 0.55)';
    ctx.fillRect(fx0 - 8, fy - 8, 208, 78);
    this._bar(ctx, fx0, fy, 192, 14, plane.fuel / 100, plane.fuel < 25 ? '#ff453a' : '#34c759', `FUEL ${Math.round(plane.fuel)}%`);
    this._bar(ctx, fx0, fy + 26, 192, 14, 1 - plane.damage / 100, plane.damage > 60 ? '#ff453a' : '#ffd166', `HULL ${100 - Math.round(plane.damage)}%`);
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`WIND ${s.wind > 0.5 ? (s.wind > 14 ? 'STRONG →' : 'LIGHT →') : 'CALM'}`, fx0, fy + 58);

    // Objective line, bottom centre.
    const next = s.world.nextRing();
    ctx.textAlign = 'center';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    if (s.state === 'flying' || s.state === 'paused') {
      if (next) {
        const dist = Math.max(0, Math.round((next.z - plane.z) * 8));
        ctx.fillText(`NEXT RING ${next.index + 1} — ${dist} m ahead${next.kind === 'fuel' ? ' · FUEL RING' : ''}`, W / 2, H - 18);
      } else {
        ctx.fillText('COURSE COMPLETE — PUT HER DOWN ON THE RUNWAY', W / 2, H - 18);
      }
    }

    // Floating messages.
    ctx.font = '700 22px system-ui, sans-serif';
    let my = 86;
    for (const m of s.messages) {
      const a = clamp(m.life / 0.6, 0, 1);
      ctx.fillStyle = `rgba(255, 209, 102, ${a})`;
      ctx.fillText(m.text, W / 2, my);
      my += 28;
    }
    // Low fuel warning.
    if (plane.fuel < 25 && plane.fuel > 0 && s.state === 'flying' && Math.floor(s.time * 2) % 2 === 0) {
      ctx.fillStyle = '#ff453a';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText('LOW FUEL — FIND A GREEN RING', W / 2, 120);
    }
    ctx.restore();
  }

  _bar(ctx, x, y, w, h, frac, color, label) {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * clamp(frac, 0, 1), h);
    ctx.fillStyle = '#fff';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 4, y + h / 2 + 0.5);
  }

  _fmtTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _drawTitle(ctx, s) {
    const W = VIEW.width;
    const H = VIEW.height;
    ctx.fillStyle = 'rgba(8, 14, 26, 0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 64px system-ui, sans-serif';
    ctx.fillText('SKYLINE COURIER', W / 2, 128);
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('A chase-view flight game — rings, wind, fuel and one runway home.', W / 2, 162);
    // Mission cards.
    const cardW = 330, cardH = 168, gap = 26;
    const x0 = (W - (cardW * 3 + gap * 2)) / 2;
    s.missions.forEach((m, i) => {
      const x = x0 + i * (cardW + gap);
      const y = 210;
      const sel = s.selectedMission === i;
      ctx.fillStyle = sel ? 'rgba(255, 209, 102, 0.92)' : 'rgba(10, 18, 30, 0.72)';
      ctx.fillRect(x, y, cardW, cardH);
      ctx.strokeStyle = sel ? '#fff' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = sel ? 3 : 1.5;
      ctx.strokeRect(x, y, cardW, cardH);
      ctx.fillStyle = sel ? '#1a1a1a' : '#fff';
      ctx.font = '800 24px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1} · ${m.name}`, x + 18, y + 36);
      ctx.font = '500 14px system-ui, sans-serif';
      ctx.fillStyle = sel ? '#333' : '#dbe7f3';
      this._wrapText(ctx, m.tagline, x + 18, y + 62, cardW - 36, 19);
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillStyle = sel ? '#7a5b00' : '#ffd166';
      ctx.fillText(`${m.rings} rings · Fuel ${m.fuel} · Par ${this._fmtTime(m.par)}`, x + 18, y + cardH - 18);
    });
    ctx.fillStyle = '#fff';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ENTER — fly the selected mission      1 / 2 / 3 — pick a mission', W / 2, 440);
    ctx.font = '500 15px system-ui, sans-serif';
    ctx.fillStyle = '#dbe7f3';
    ctx.fillText('↑ ↓ pitch · ← → bank & turn · W / S throttle · SPACE boost · drag mouse to steer · P pause', W / 2, 470);
    ctx.fillText('Fly every ring, mind the fuel, and land on the runway at the end of the course.', W / 2, 496);
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('An original game built for make.fun — no network, no sound, keyboard and mouse only.', W / 2, H - 22);
  }

  _wrapText(ctx, text, x, y, maxW, lineH) {
    const words = text.split(' ');
    let line = '';
    let cy = y;
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, cy);
        line = w;
        cy += lineH;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, cy);
  }

  _drawCenterCard(ctx, title, sub) {
    const W = VIEW.width;
    const H = VIEW.height;
    ctx.fillStyle = 'rgba(8, 14, 26, 0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.fillText(title, W / 2, H / 2 - 10);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = '#dbe7f3';
    ctx.fillText(sub, W / 2, H / 2 + 30);
  }

  _drawEndCard(ctx, s, title, line) {
    const W = VIEW.width;
    const H = VIEW.height;
    ctx.fillStyle = 'rgba(8, 14, 26, 0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd166';
    ctx.font = '800 54px system-ui, sans-serif';
    ctx.fillText(title, W / 2, 190);
    ctx.fillStyle = '#fff';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(line, W / 2, 228);
    const st = s.finalStats || {};
    const rows = [
      ['Score', (st.score ?? s.score).toLocaleString('en-US')],
      ['Rings', `${st.rings ?? s.ringsPassed}/${s.ringsTotal}`],
      ['Time', this._fmtTime(st.time ?? s.elapsed)],
      ['Fuel left', `${Math.round(st.fuel ?? s.plane.fuel)}%`],
      ['Hull', `${100 - Math.round(st.damage ?? s.plane.damage)}%`],
    ];
    ctx.font = '600 19px system-ui, sans-serif';
    let y = 290;
    for (const [k, v] of rows) {
      ctx.fillStyle = '#9fd8ff';
      ctx.textAlign = 'right';
      ctx.fillText(k, W / 2 - 12, y);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(v, W / 2 + 12, y);
      y += 32;
    }
    ctx.fillStyle = '#dbe7f3';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('R — fly again · ENTER — back to the mission board', W / 2, y + 22);
  }
}
