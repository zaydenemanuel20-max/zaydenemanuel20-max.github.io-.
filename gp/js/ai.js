import { clamp, wrapAngle, wrap01 } from "./math.js";
import { DIFFICULTY } from "./data.js";

export function aiControls(car, track, cars, race) {
  const diff = DIFFICULTY[car.difficulty] ?? DIFFICULTY.pro;
  const lookM = 18 + car.speed * 0.62;
  const lookT = wrap01(car.t + lookM / track.length);
  let lateral = track.sampleAt(lookT).racing;
  if (car.offTrack) lateral *= 0.15;

  const ahead = nearestAhead(car, cars);
  if (ahead && ahead.dist < 18 && Math.abs(ahead.lat) < 3.2) {
    const side = car.lateral >= ahead.car.lateral ? 1 : -1;
    lateral += side * 2.4 * diff.aggression;
  }

  if (car.pitRequested && (car.t > 0.9 || car.t < 0.08)) {
    car.inPit = true;
  }
  if (car.inPit) {
    lateral = (track.sampleAt(lookT).width * 0.5 + 7.2) * track.pitSide;
    if (car.t > 0.03 && car.t < 0.07 && car.speed < 3) {
      car.pitTimer += race.dt;
      if (car.pitTimer > 2.6) {
        car.tireWear = 0.03;
        car.compound = nextCompound(car, race.wetness);
        car.pits += 1;
        car.pitRequested = false;
        car.pitTimer = 0;
        car.pitDone = true;
      }
    }
    if (car.t > 0.1 && car.pitDone) {
      car.inPit = false;
      car.pitDone = false;
    }
  }

  const target = track.pointAt(lookT, lateral);
  const desired = Math.atan2(target.z - car.z, target.x - car.x);
  const err = wrapAngle(desired - car.heading);
  const steer = clamp(err * (car.offTrack ? 2.4 : 1.8), -1, 1);

  const curv = track.lookaheadCurvature(car.t, 52 + car.speed * 1.25);
  const mu = 1.28 * (1 - car.tireWear * 0.3);
  const vmaxCorner = Math.sqrt(Math.max(8, (mu * 15) / Math.max(curv, 0.0012)));
  const pace = car.team.pace * (2 - car.aiSkill) * diff.aiPace * (1 + car.tireWear * 0.08) * (1 + car.damage * 0.12);
  let targetSpeed = Math.min(86 * car.team.power, vmaxCorner) / pace;
  if (car.inPit) targetSpeed = Math.min(targetSpeed, 20);
  if (car.offTrack) targetSpeed = Math.min(targetSpeed, 24);
  if (race.wetness > 0.3) targetSpeed *= 0.86;
  if (ahead && Math.abs(ahead.lat) < 3.6) {
    const closing = car.speed - ahead.car.speed;
    const safe = 9 + car.speed * 0.42 + Math.max(0, closing) * 0.55;
    if (ahead.dist < safe) targetSpeed = Math.min(targetSpeed, Math.max(7, ahead.car.speed - 0.8));
  }

  let throttle = 0;
  let brake = 0;
  if (car.speed < targetSpeed - 1.2) throttle = clamp((targetSpeed - car.speed) / 8, 0.25, 1);
  else if (car.speed > targetSpeed + 1.2) brake = clamp((car.speed - targetSpeed) / 6, 0.35, 1);

  const drs = car.drsAvailable && car.speed > 45 && Math.abs(steer) < 0.25;
  const ers = throttle > 0.85 && Math.abs(steer) < 0.2 && car.ers > 0.4 && !car.inPit;

  if (!car.pitRequested && car.lap >= 1 && car.tireWear > 0.58 && race.lapsLeft(car) > 1) {
    car.pitRequested = true;
  }

  return { throttle, brake, steer, drs, ers, shiftUp: false, shiftDown: false };
}

function nearestAhead(car, cars) {
  let best = null;
  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  for (const other of cars) {
    if (other === car || other.finished) continue;
    const dx = other.x - car.x;
    const dz = other.z - car.z;
    const along = dx * fx + dz * fz;
    const lat = -dx * fz + dz * fx;
      if (along > 1 && along < 62) {
      if (!best || along < best.dist) best = { car: other, dist: along, lat };
    }
  }
  return best;
}

function nextCompound(car, wetness) {
  if (wetness > 0.55) return "wet";
  if (wetness > 0.25) return "inter";
  if (car.compound === "soft") return "medium";
  if (car.compound === "medium") return "hard";
  return "medium";
}
