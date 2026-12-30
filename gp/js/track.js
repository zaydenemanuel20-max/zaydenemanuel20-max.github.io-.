import * as THREE from "three";
import { clamp, wrap01 } from "./math.js";

export function buildTrack(def) {
  const raw = def.points.map(([x, y, z, w]) => ({ x, y, z, w: w ?? def.width }));
  const curvePts = raw.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const curve = new THREE.CatmullRomCurve3(curvePts, true, "catmullrom", 0.35);
  const length = curve.getLength();
  const count = Math.max(500, Math.round(length / 2.2));
  const samples = [];

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const flat = new THREE.Vector3(tan.x, 0, tan.z);
    if (flat.lengthSq() < 1e-6) flat.set(1, 0, 0);
    flat.normalize();
    const normal = new THREE.Vector3(-flat.z, 0, flat.x);
    const width = sampleWidth(raw, t, def.width);
    samples.push({
      i,
      t,
      x: p.x,
      y: p.y,
      z: p.z,
      tx: flat.x,
      tz: flat.z,
      ty: tan.y,
      nx: normal.x,
      nz: normal.z,
      width,
      heading: Math.atan2(flat.z, flat.x),
      curvature: 0,
      racing: 0,
      dist: t * length,
    });
  }

  for (let i = 0; i < count; i++) {
    const a = samples[(i - 1 + count) % count];
    const b = samples[(i + 1) % count];
    let dh = b.heading - a.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    const ds = (2 / count) * length;
    samples[i].curvature = dh / Math.max(ds, 0.001);
  }

  for (let i = 0; i < count; i++) {
    let c = 0;
    for (let k = -4; k <= 4; k++) c += samples[(i + k + count) % count].curvature;
    c /= 9;
    samples[i].curvature = c;
    const maxOff = samples[i].width * 0.28;
    samples[i].racing = clamp(c * 180, -maxOff, maxOff);
  }

  const bounds = {
    minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, minY: Infinity, maxY: -Infinity,
  };
  for (const s of samples) {
    bounds.minX = Math.min(bounds.minX, s.x);
    bounds.maxX = Math.max(bounds.maxX, s.x);
    bounds.minZ = Math.min(bounds.minZ, s.z);
    bounds.maxZ = Math.max(bounds.maxZ, s.z);
    bounds.minY = Math.min(bounds.minY, s.y);
    bounds.maxY = Math.max(bounds.maxY, s.y);
  }

  const track = {
    def,
    curve,
    samples,
    count,
    length,
    bounds,
    pitSide: 1,
  };

  track.project = (x, z, hint = 0) => project(track, x, z, hint);
  track.sampleAt = (t) => sampleAt(track, t);
  track.pointAt = (t, lateral = 0) => pointAt(track, t, lateral);
  track.inDrs = (t) => def.drs.some(([a, b]) => {
    const u = wrap01(t);
    return a <= b ? u >= a && u <= b : u >= a || u <= b;
  });
  track.lookaheadCurvature = (t, meters) => lookaheadCurvature(track, t, meters);
  return track;
}

function sampleWidth(raw, t, fallback) {
  const n = raw.length;
  const f = t * n;
  const i = Math.floor(f) % n;
  const j = (i + 1) % n;
  const u = f - Math.floor(f);
  return (raw[i].w ?? fallback) * (1 - u) + (raw[j].w ?? fallback) * u;
}

function sampleAt(track, t) {
  const u = wrap01(t) * track.count;
  const i = Math.floor(u) % track.count;
  const j = (i + 1) % track.count;
  const f = u - Math.floor(u);
  const a = track.samples[i];
  const b = track.samples[j];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    tx: a.tx + (b.tx - a.tx) * f,
    tz: a.tz + (b.tz - a.tz) * f,
    nx: a.nx + (b.nx - a.nx) * f,
    nz: a.nz + (b.nz - a.nz) * f,
    width: a.width + (b.width - a.width) * f,
    heading: a.heading,
    curvature: a.curvature + (b.curvature - a.curvature) * f,
    racing: a.racing + (b.racing - a.racing) * f,
    t: wrap01(t),
    i,
  };
}

function pointAt(track, t, lateral = 0) {
  const s = sampleAt(track, t);
  const nlen = Math.hypot(s.nx, s.nz) || 1;
  return {
    x: s.x + (s.nx / nlen) * lateral,
    y: s.y,
    z: s.z + (s.nz / nlen) * lateral,
    heading: Math.atan2(s.tz, s.tx),
    sample: s,
  };
}

function project(track, x, z, hint = 0) {
  const { samples, count } = track;
  let best = ((hint % count) + count) % count;
  let bestD = Infinity;
  const window = hint == null ? count : 48;
  const start = hint == null ? 0 : best - 24;
  for (let k = 0; k < window; k++) {
    const i = ((start + k) % count + count) % count;
    const s = samples[i];
    const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (hint == null || bestD > 80 * 80) {
    for (let i = 0; i < count; i++) {
      const s = samples[i];
      const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }

  const s = samples[best];
  const dx = x - s.x;
  const dz = z - s.z;
  const along = dx * s.tx + dz * s.tz;
  const lateral = dx * s.nx + dz * s.nz;
  const next = samples[(best + 1) % count];
  const seg = Math.hypot(next.x - s.x, next.z - s.z) || 1;
  const t = wrap01((best + clamp(along / seg, -0.5, 1.2)) / count);
  return {
    index: best,
    t,
    x: s.x,
    y: s.y,
    z: s.z,
    tx: s.tx,
    tz: s.tz,
    nx: s.nx,
    nz: s.nz,
    width: s.width,
    heading: s.heading,
    curvature: s.curvature,
    racing: s.racing,
    lateral,
    along,
    dist: t * track.length,
  };
}

function lookaheadCurvature(track, t, meters) {
  const steps = 8;
  let maxC = 0;
  for (let i = 1; i <= steps; i++) {
    const s = sampleAt(track, t + (meters * i) / steps / track.length);
    maxC = Math.max(maxC, Math.abs(s.curvature));
  }
  return maxC;
}

export function gridPose(track, slot) {
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? 1 : -1;
  const back = 18 + row * 14.5;
  const t = wrap01(-back / track.length);
  const lateral = side * Math.min(3.4, track.def.width * 0.24);
  return track.pointAt(t, lateral);
}

export function pitPose(track, slot = 0) {
  const t = wrap01(0.035 + slot * 0.004);
  const s = sampleAt(track, t);
  const lateral = (s.width * 0.5 + 7.5) * track.pitSide;
  return track.pointAt(t, lateral);
}
