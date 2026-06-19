/* track.js — procedural track centerline generator
 *
 * A "track" is a closed loop described by a dense array of centerline points.
 * The number of turns controls the base shape:
 *   2 -> elongated oval (two 180° turns + two straights)
 *   3 -> rounded triangle
 *   4 -> rounded quad
 *
 * generateTrack() returns fitted points (already scaled into the given canvas
 * box) plus per-point normals and the total centerline length in pixels.
 */

/* Seeded RNG (mulberry32) so a given seed always yields the same track. */
function createRNG(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Centripetal Catmull-Rom interpolation between p1 and p2 (p0,p3 are neighbors). */
function catmullRom(p0, p1, p2, p3, samples, out) {
  const alpha = 0.5;
  const t0 = 0;
  const t1 = t0 + Math.pow(Math.hypot(p1.x - p0.x, p1.y - p0.y), alpha);
  const t2 = t1 + Math.pow(Math.hypot(p2.x - p1.x, p2.y - p1.y), alpha);
  const t3 = t2 + Math.pow(Math.hypot(p3.x - p2.x, p3.y - p2.y), alpha);

  for (let i = 0; i < samples; i++) {
    const t = t1 + ((t2 - t1) * i) / samples;
    const a1x = lerp(p0.x, p1.x, t0, t1, t), a1y = lerp(p0.y, p1.y, t0, t1, t);
    const a2x = lerp(p1.x, p2.x, t1, t2, t), a2y = lerp(p1.y, p2.y, t1, t2, t);
    const a3x = lerp(p2.x, p3.x, t2, t3, t), a3y = lerp(p2.y, p3.y, t2, t3, t);
    const b1x = lerp2(a1x, a2x, t0, t2, t), b1y = lerp2(a1y, a2y, t0, t2, t);
    const b2x = lerp2(a2x, a3x, t1, t3, t), b2y = lerp2(a2y, a3y, t1, t3, t);
    const cx = lerp2(b1x, b2x, t1, t2, t), cy = lerp2(b1y, b2y, t1, t2, t);
    out.push({ x: cx, y: cy });
  }
}

function lerp(a, b, ta, tb, t) {
  if (tb === ta) return a;
  const f = (t - ta) / (tb - ta);
  return a + (b - a) * f;
}
const lerp2 = lerp;

/* Build the raw control polygon for the requested number of turns. */
function controlPoints(numTurns, rng) {
  const verts = [];
  const baseR = 100;
  const rot = rng() * Math.PI * 2;

  if (numTurns === 2) {
    // Elongated oval: many points around an ellipse with mild radius noise.
    const a = baseR * 1.9;
    const b = baseR * 0.85;
    const n = 16;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const noise = 1 + (rng() - 0.5) * 0.06;
      const x = Math.cos(ang) * a * noise;
      const y = Math.sin(ang) * b * noise;
      verts.push(rotate(x, y, rot));
    }
    return verts;
  }

  // 3 or 4 turns: jittered polygon vertices, with a midpoint inserted on each
  // edge so Catmull-Rom keeps the straights straight and rounds the corners.
  const corners = [];
  for (let i = 0; i < numTurns; i++) {
    const ang = (i / numTurns) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const r = baseR * (1 + (rng() - 0.5) * 0.45);
    corners.push(rotate(Math.cos(ang) * r, Math.sin(ang) * r, rot));
  }
  // Elongate the whole loop a touch so tracks feel long, not circular.
  const stretch = 1.5;
  for (const c of corners) c.x *= stretch;

  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    const next = corners[(i + 1) % corners.length];
    verts.push({ x: c.x, y: c.y });
    verts.push({ x: (c.x + next.x) / 2, y: (c.y + next.y) / 2 });
  }
  return verts;
}

function rotate(x, y, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return { x: x * c - y * s, y: x * s + y * c };
}

/* Sample a closed Catmull-Rom spline through the control points. */
function sampleClosed(verts, samplesPerSeg) {
  const n = verts.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    catmullRom(
      verts[(i - 1 + n) % n],
      verts[i],
      verts[(i + 1) % n],
      verts[(i + 2) % n],
      samplesPerSeg,
      pts
    );
  }
  return pts;
}

/* Scale + translate points to fit inside a (width x height) box with margin. */
function fitToBox(points, width, height, margin) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const bw = maxX - minX || 1;
  const bh = maxY - minY || 1;
  const scale = Math.min((width - 2 * margin) / bw, (height - 2 * margin) / bh);
  const offX = (width - bw * scale) / 2 - minX * scale;
  const offY = (height - bh * scale) / 2 - minY * scale;
  for (const p of points) {
    p.x = p.x * scale + offX;
    p.y = p.y * scale + offY;
  }
}

/* Per-point unit normals via central difference along the closed path. */
function computeNormals(points) {
  const n = points.length;
  const normals = [];
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n];
    const b = points[(i + 1) % n];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    // Normal = tangent rotated 90°.
    normals.push({ x: -ty / len, y: tx / len });
  }
  return normals;
}

function pathLength(points) {
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/* Public entry point. */
function generateTrack({ numTurns, seed, width, height, trackWidth = 64 }) {
  const rng = createRNG(seed);
  const verts = controlPoints(numTurns, rng);
  const points = sampleClosed(verts, 24);
  const margin = trackWidth / 2 + 28;
  fitToBox(points, width, height, margin);
  const normals = computeNormals(points);
  const length = pathLength(points);
  return { numTurns, seed, points, normals, trackWidth, length };
}
