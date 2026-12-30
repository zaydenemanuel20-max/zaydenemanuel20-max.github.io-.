export const TAU = Math.PI * 2;

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function saturate(v) {
  return clamp(v, 0, 1);
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function wrap01(t) {
  t %= 1;
  return t < 0 ? t + 1 : t;
}

export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(edge0, edge1, x) {
  const t = saturate((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function randRange(a, b) {
  return a + Math.random() * (b - a);
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--.---";
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

export function formatDelta(seconds) {
  if (!Number.isFinite(seconds)) return "--.---";
  const sign = seconds > 0 ? "+" : "";
  return `${sign}${seconds.toFixed(3)}`;
}

export function kmh(ms) {
  return ms * 3.6;
}

export function approach(current, target, rate, dt) {
  if (current < target) return Math.min(target, current + rate * dt);
  return Math.max(target, current - rate * dt);
}
