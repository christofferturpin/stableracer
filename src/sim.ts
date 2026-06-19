import type { Line, Params, Pose, Pt, Racer, Track, JostleResult } from "./types";

// ---------- geometry / racing line ----------

function curvatureAt(points: Pt[], i: number): number {
  const n = points.length;
  const p0 = points[(i - 1 + n) % n];
  const p1 = points[i];
  const p2 = points[(i + 1) % n];
  const v1x = p1.x - p0.x, v1y = p1.y - p0.y;
  const v2x = p2.x - p1.x, v2y = p2.y - p1.y;
  const l1 = Math.hypot(v1x, v1y) || 1e-6;
  const l2 = Math.hypot(v2x, v2y) || 1e-6;
  const cross = v1x * v2y - v1y * v2x;
  const dot = v1x * v2x + v1y * v2y;
  const turn = Math.atan2(cross, dot);
  return turn / ((l1 + l2) / 2);
}

function movingAverageCircular(arr: number[], window: number): number[] {
  if (window < 1) return arr.slice();
  const n = arr.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -window; k <= window; k++) sum += arr[(i + k + n) % n];
    out[i] = sum / (window * 2 + 1);
  }
  return out;
}

export function buildRacingLine(track: Track, visionFrac: number): Line {
  const center = track.points;
  const normals = track.normals;
  const n = center.length;
  const hwUsable = track.trackWidth / 2 - 8;

  const raw = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const k = curvatureAt(center, i);
    const strength = Math.min(1, Math.abs(k) * 220);
    raw[i] = Math.sign(k) * strength * hwUsable * visionFrac;
  }
  const window = Math.round(1 + visionFrac * visionFrac * 48);
  const offset = movingAverageCircular(raw, window);

  const points = new Array<Pt>(n);
  for (let i = 0; i < n; i++) {
    const o = Math.max(-hwUsable, Math.min(hwUsable, offset[i]));
    points[i] = { x: center[i].x + normals[i].x * o, y: center[i].y + normals[i].y * o };
  }

  const tangents = new Array<{ x: number; y: number; angle: number }>(n);
  const kappa = new Array<number>(n);
  const cum = new Array<number>(n + 1);
  cum[0] = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1e-6;
    tangents[i] = { x: dx / len, y: dy / len, angle: Math.atan2(dy, dx) };
    cum[i + 1] = cum[i] + len;
  }
  for (let i = 0; i < n; i++) kappa[i] = curvatureAt(points, i);

  return { points, tangents, kappa, cum, length: cum[n], offset, halfUsable: hwUsable };
}

export function poseAt(line: Line, s: number): Pose {
  const L = line.length;
  s = ((s % L) + L) % L;
  const cum = line.cum;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const i = lo;
  const segLen = cum[i + 1] - cum[i] || 1e-6;
  const f = (s - cum[i]) / segLen;
  const a = line.points[i];
  const b = line.points[(i + 1) % line.points.length];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: line.tangents[i].angle,
    kappa: line.kappa[i],
    index: i,
  };
}

// ---------- speed / driving ----------

function cornerSpeed(kappa: number, params: Params, effMax: number): number {
  const cap = effMax || params.maxSpeed;
  const k = Math.abs(kappa);
  if (k < 1e-5) return cap;
  return Math.min(cap, Math.sqrt(params.latGrip / k) * params.visionMult);
}

function targetSpeed(racer: Racer, line: Line, fromIndex: number, effMax: number): number {
  const p = racer.params;
  const cap = effMax || p.maxSpeed;
  const n = line.points.length;
  const brakeDist = (cap * cap) / (2 * p.brake) + 30;
  let limit = cap;
  let d = 0;
  let j = fromIndex;
  for (let step = 0; step < n; step++) {
    const segLen = line.cum[(j % n) + 1] - line.cum[j % n] || 1;
    const vc = cornerSpeed(line.kappa[j % n], p, cap);
    const allowed = Math.sqrt(vc * vc + 2 * p.brake * d);
    if (allowed < limit) limit = allowed;
    d += segLen;
    if (d > brakeDist) break;
    j++;
  }
  return Math.min(cap, limit);
}

function staminaFloor(progress: number, totalLaps: number): number {
  if (totalLaps <= 1) return 0;
  const lastLapStart = (totalLaps - 1) / totalLaps;
  if (progress >= lastLapStart) return 0;
  const t = Math.min(1, progress / lastLapStart);
  return 12 + (50 - 12) * t;
}

function applyStamina(racer: Racer, dt: number, totalLaps: number, index: number): void {
  const line = racer.line!;
  const p = racer.params;
  const progress = (racer.lap + racer.s / line.length) / totalLaps;
  const floor = staminaFloor(progress, totalLaps);
  let boost = false;
  if (racer.stamina > floor + 0.5) {
    const straightTarget = targetSpeed(racer, line, index, p.maxSpeed);
    boost = straightTarget >= p.maxSpeed * 0.985;
  }
  racer.boosting = boost;
  if (boost) racer.stamina = Math.max(0, racer.stamina - p.drain * dt);
  else racer.stamina = Math.min(100, racer.stamina + p.regen * dt);
}

function advance(racer: Racer, line: Line, dt: number): void {
  const prevS = racer.s;
  racer.s += racer.speed * dt;
  if (racer.s >= line.length) {
    racer.s -= line.length;
    racer.lap++;
  } else if (racer.s < prevS) {
    racer.lap++;
  }
}

function clampLat(line: Line, index: number, lat: number): number {
  const off = line.offset[index];
  const hi = line.halfUsable - off;
  const lo = -line.halfUsable - off;
  return lat < lo ? lo : lat > hi ? hi : lat;
}

function writePose(racer: Racer, line: Line): Pose {
  const pose = poseAt(line, racer.s);
  racer.lat = clampLat(line, pose.index, racer.lat);
  const nx = -Math.sin(pose.angle);
  const ny = Math.cos(pose.angle);
  racer.x = pose.x + nx * racer.lat;
  racer.y = pose.y + ny * racer.lat;
  // Yaw the nose into the direction of travel — cars steer, they don't strafe.
  racer.heading = pose.angle + (racer.steer || 0);
  return pose;
}

// Compute a parked racer's world pose from its s/lat (used to place the grid).
export function positionRacer(racer: Racer): void {
  if (racer.line) writePose(racer, racer.line);
}

export function stepRacer(racer: Racer, dt: number, totalLaps: number): void {
  const line = racer.line!;
  const p = racer.params;
  if (racer.cooldown > 0) racer.cooldown -= dt;

  if (racer.spin > 0) {
    racer.boosting = false;
    racer.stamina = Math.min(100, racer.stamina + p.regen * dt);
    racer.spin -= dt;
    racer.speed = Math.max(0, racer.speed - p.brake * 2 * dt);
    racer.spinAngle += racer.spinDir * 11 * dt;
    advance(racer, line, dt);
    if (racer.spin <= 0) {
      racer.spin = 0;
      racer.spinAngle = 0;
    }
    writePose(racer, line);
    return;
  }

  const pose = poseAt(line, racer.s);
  applyStamina(racer, dt, totalLaps, pose.index);
  const effMax = racer.boosting ? p.maxSpeed + p.boostBonus : p.maxSpeed;
  const target = targetSpeed(racer, line, pose.index, effMax);
  if (racer.speed < target) {
    // Drag-tapered acceleration: strong off the line, fading near top speed.
    const accelBase = racer.boosting ? p.accel * 1.2 : p.accel;
    const ratio = racer.speed / Math.max(1, effMax);
    const drag = Math.max(0.12, 1 - ratio * ratio);
    racer.speed = Math.min(target, racer.speed + accelBase * drag * dt);
  } else {
    racer.speed = Math.max(target, racer.speed - p.brake * dt);
  }
  advance(racer, line, dt);
  writePose(racer, line);
}

// ---------- overtaking ----------

const PASS_LOOK = 58;
const PASS_WIDTH = 22;
const PASS_CLEAR = 19;
const PASS_HOLD = 0.85;
const LAT_TAU = 0.2;
const LAT_MAX = 70; // weightier lane changes (less twitchy strafing)
const DEADBAND = 2;
const ALIGN_DIST = 9;
const SCRUB = 0.13; // speed scrubbed per unit of lateral velocity (tire scrub in a dodge)
const STEER_GAIN = 0.85; // how hard the nose yaws into a lane change

export function updateOvertaking(racers: Racer[], dt: number): void {
  for (const r of racers) {
    if (r.done) continue;
    if (r.spin > 0) {
      r.passTimer = 0;
      r.passDir = 0;
      r.targetLat = 0;
      r.steer = 0;
    }
    const line = r.line!;
    const hx = Math.cos(r.heading), hy = Math.sin(r.heading);
    let nearest = Infinity;
    let blockLat = 0;
    let found = false;
    if (r.spin <= 0) {
      for (const o of racers) {
        if (o === r || o.done) continue;
        const relx = o.x - r.x, rely = o.y - r.y;
        const fwd = relx * hx + rely * hy;
        if (fwd <= 4 || fwd > PASS_LOOK) continue;
        const lateral = hx * rely - hy * relx;
        if (Math.abs(lateral) > PASS_WIDTH) continue;
        if (fwd < nearest) {
          nearest = fwd;
          blockLat = lateral;
          found = true;
        }
      }
    }
    if (found) {
      if (r.passTimer <= 0) {
        const pose = poseAt(line, r.s);
        const off = line.offset[pose.index];
        const roomLeft = line.halfUsable - off;
        const roomRight = line.halfUsable + off;
        if (blockLat > DEADBAND) r.passDir = -1;
        else if (blockLat < -DEADBAND) r.passDir = 1;
        else r.passDir = roomLeft >= roomRight ? 1 : -1;
      }
      r.passTimer = PASS_HOLD;
    } else if (r.passTimer > 0) {
      r.passTimer -= dt;
      if (r.passTimer <= 0) r.passDir = 0;
    }
    let target: number;
    if (found && r.passDir !== 0) target = r.lat + blockLat + r.passDir * PASS_CLEAR;
    else if (r.passDir !== 0) target = r.passDir * PASS_CLEAR;
    else target = 0;
    const ease = 1 - Math.exp(-dt / LAT_TAU);
    let delta = (target - r.lat) * ease;
    const cap = LAT_MAX * dt;
    if (delta > cap) delta = cap;
    else if (delta < -cap) delta = -cap;
    r.lat += delta;
    r.targetLat = target;
    // Lateral velocity drives both the steer-yaw (visual) and tire scrub (speed cost).
    const latVel = dt > 0 ? delta / dt : 0;
    const wantSteer = Math.atan2(latVel, Math.max(r.speed, 60)) * STEER_GAIN;
    const sEase = 1 - Math.exp(-dt / 0.12);
    r.steer += (wantSteer - r.steer) * sEase;
    r.steer = Math.max(-0.4, Math.min(0.4, r.steer));
    if (r.spin <= 0) r.speed = Math.max(0, r.speed - Math.abs(latVel) * SCRUB * dt);
    writePose(r, line);
  }
}

// ---------- jostling ----------

function roll1d100(): number {
  return 1 + Math.floor(Math.random() * 100);
}
function spinDuration(recovery: number): number {
  return 2.2 - (recovery / 100) * 1.3;
}
const REAR_BONUS = 18;
const SPIN_MARGIN = 38; // must be out-jostled by this much to actually spin out

function rearAttacker(a: Racer, b: Racer): Racer | null {
  const relx = b.x - a.x, rely = b.y - a.y;
  const ax = Math.cos(a.heading), ay = Math.sin(a.heading);
  const bx = Math.cos(b.heading), by = Math.sin(b.heading);
  const aFwd = relx * ax + rely * ay;
  const aLat = ax * rely - ay * relx;
  const bFwd = -relx * bx - rely * by;
  const bLat = bx * -rely - by * -relx;
  const aBehind = aFwd > 0 && Math.abs(aLat) < ALIGN_DIST;
  const bBehind = bFwd > 0 && Math.abs(bLat) < ALIGN_DIST;
  if (aBehind && !bBehind) return a;
  if (bBehind && !aBehind) return b;
  return null;
}

function resolveJostle(a: Racer, b: Racer, rear: Racer | null): JostleResult {
  let rollA = roll1d100() + a.stats.jostling;
  let rollB = roll1d100() + b.stats.jostling;
  if (rear === a) rollA += REAR_BONUS;
  else if (rear === b) rollB += REAR_BONUS;
  let winner: Racer, loser: Racer, wRoll: number, lRoll: number;
  if (rollA >= rollB) {
    winner = a; loser = b; wRoll = rollA; lRoll = rollB;
  } else {
    winner = b; loser = a; wRoll = rollB; lRoll = rollA;
  }
  if (wRoll - lRoll >= SPIN_MARGIN) {
    // decisive — the loser spins out
    loser.spin = spinDuration(loser.stats.recovery);
    loser.spinDir = roll1d100() > 50 ? 1 : -1;
    loser.speed *= 0.25;
    loser.cooldown = loser.spin + 0.6;
    winner.speed *= 0.94;
    winner.cooldown = 0.5;
  } else {
    // glancing blow — both check up, nobody spins
    loser.speed *= 0.82;
    winner.speed *= 0.92;
    loser.cooldown = 0.5;
    winner.cooldown = 0.45;
  }
  return { winner, loser, wRoll, lRoll, rear: rear === winner ? "winner" : rear === loser ? "loser" : null };
}

const TOUCH_DIST = 16;

// Resolve contacts. `isPet` flags the player's own racers; two of them never
// spin each other out.
export function resolveJostles(racers: Racer[], isPet: (r: Racer) => boolean): void {
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i], b = racers[j];
      if (a.done || b.done) continue;
      if (isPet(a) && isPet(b)) continue; // stablemates don't spin each other out
      if (a.cooldown > 0 || b.cooldown > 0) continue;
      if (a.spin > 0 || b.spin > 0) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) < TOUCH_DIST) {
        resolveJostle(a, b, rearAttacker(a, b));
      }
    }
  }
}

// Estimate a qualifying lap time from stats (NPCs don't run a real lap).
export function estimateLapTime(r: Racer, trackLength: number): number {
  const factor = 0.5 + (r.stats.turning / 100) * 0.08 + (r.stats.vision / 100) * 0.05;
  const avg = r.params.maxSpeed * factor;
  const noise = 0.96 + Math.random() * 0.08;
  return (trackLength / avg) * noise;
}

// Left/right track edges from a track's centerline + normals.
export function buildEdges(track: Track): { left: Pt[]; right: Pt[] } {
  const hw = track.trackWidth / 2;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < track.points.length; i++) {
    const p = track.points[i];
    const nrm = track.normals[i];
    left.push({ x: p.x + nrm.x * hw, y: p.y + nrm.y * hw });
    right.push({ x: p.x - nrm.x * hw, y: p.y - nrm.y * hw });
  }
  return { left, right };
}
