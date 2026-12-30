import { COMPOUNDS } from "./data.js";
import { clamp, wrapAngle, wrap01, lerp } from "./math.js";

const MASS_DRY = 798;
const WHEELBASE = 3.6;
const RHO = 1.225;
const GEAR_RATIOS = [0, 3.15, 2.38, 1.9, 1.56, 1.32, 1.14, 1.0, 0.88];
const FINAL_DRIVE = 3.4;
const WHEEL_RADIUS = 0.36;

export function createEntrant({ driver, team, isPlayer, grid, compound, fuel, difficulty }) {
  return {
    id: driver.id,
    driver,
    team,
    isPlayer,
    grid,
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    speed: 0,
    yawRate: 0,
    steer: 0,
    throttle: 0,
    brake: 0,
    gear: 1,
    rpm: 4000,
    fuel,
    ers: 4,
    ersMode: "balanced",
    drsOpen: false,
    drsAvailable: false,
    compound,
    tireWear: 0.02,
    tireTemp: 78,
    damage: 0,
    hint: 0,
    t: 0,
    lateral: 0,
    lap: 0,
    sector: 0,
    lastT: 0,
    lapStart: 0,
    lastLap: 0,
    bestLap: Infinity,
    sectorTimes: [0, 0, 0],
    currentSectorStart: 0,
    finished: false,
    finishTime: 0,
    inPit: false,
    pitRequested: false,
    pitTimer: 0,
    pitDone: false,
    pits: 0,
    gapAhead: Infinity,
    position: grid + 1,
    raceDist: 0,
    slipstream: 0,
    offTrack: false,
    wrongWay: false,
    shiftTimer: 0,
    drsTimer: 0,
    steerCmd: 0,
    locked: true,
    aiSkill: driver.skill,
    difficulty,
    mesh: null,
  };
}

export function placeOnGrid(car, pose) {
  car.x = pose.x;
  car.y = pose.y;
  car.z = pose.z;
  car.heading = pose.heading;
  car.speed = 0;
  car.yawRate = 0;
  car.steerCmd = 0;
  car.t = 0;
  car.lastT = 0.99;
  car.hint = 0;
}

function tireGrip(car, wetness) {
  const c = COMPOUNDS[car.compound];
  const wear = 1 - car.tireWear * 0.38;
  const temp = car.tireTemp;
  let tempGrip = 1;
  if (temp < 80) tempGrip = lerp(0.86, 1, (temp - 55) / 25);
  else if (temp > 115) tempGrip = lerp(1, 0.84, (temp - 115) / 30);
  const wetGrip = lerp(1, c.wet, wetness);
  const dryPenalty = wetness > 0.25 && (car.compound === "soft" || car.compound === "medium" || car.compound === "hard")
    ? lerp(1, 0.55, wetness)
    : 1;
  return c.grip * wear * clamp(tempGrip, 0.8, 1.05) * wetGrip * dryPenalty * (1 - car.damage * 0.25);
}

function autoGear(car) {
  if (car.shiftTimer > 0) return;
  if (car.rpm > 11200 && car.gear < 8) {
    car.gear += 1;
    car.shiftTimer = 0.06;
  } else if (car.rpm < 7200 && car.gear > 1 && car.speed > 8) {
    car.gear -= 1;
    car.shiftTimer = 0.08;
  }
}

export function stepCar(car, input, track, dt, env) {
  const hit = track.project(car.x, car.z, car.hint);
  car.hint = hit.index;
  car.t = hit.t;
  car.lateral = hit.lateral;
  car.y = hit.y + 0.02;

  const half = hit.width * 0.5;
  const runoff = track.def.runoff;
  const absLat = Math.abs(hit.lateral);
  car.offTrack = absLat > half + 0.35;
  const onKerb = absLat > half - 0.4 && absLat <= half + 1.15;
  const onGrass = absLat > half + 1.15 && absLat < half + runoff;
  const wallLimit = half + runoff + (track.def.wall ? 0.4 : 1.2);

  const mass = MASS_DRY + car.fuel;
  const wetness = env.wetness;
  let mu = tireGrip(car, wetness) * car.team.handling;
  if (onKerb) mu *= 0.92;
  if (onGrass) mu *= 0.64;
  if (car.offTrack && !onKerb && !onGrass) mu *= 0.4;
  if (car.inPit) mu *= 0.95;

  const speed = Math.max(car.speed, 0);
  const drs = car.drsOpen ? 1 : 0;
  const cd = lerp(0.92, 0.7, drs) * (1 - car.slipstream * 0.28);
  const cl = lerp(3.15, 2.35, drs);
  const downforce = 0.5 * RHO * cl * 1.55 * speed * speed;
  const drag = 0.5 * RHO * cd * 1.45 * speed * speed;
  const gripForce = mu * (mass * 9.81 + downforce);

  let throttle = car.locked ? 0 : clamp(input.throttle, 0, 1);
  let brake = car.locked ? 0 : clamp(input.brake, 0, 1);
  let steerIn = car.locked ? 0 : clamp(input.steer, -1, 1);

  if (env.assists?.steer) {
    const target = track.pointAt(wrap01(car.t + 18 / track.length), hit.racing);
    const desired = Math.atan2(target.z - car.z, target.x - car.x);
    const err = wrapAngle(desired - car.heading);
    steerIn = clamp(steerIn + err * env.assists.steer * 1.6, -1, 1);
  }

  if (env.assists?.tc && throttle > 0.2) {
    const latLoad = Math.abs(car.yawRate) * speed;
    if (latLoad > 18) throttle *= 0.72;
  }
  if (env.assists?.abs && brake > 0.85 && speed > 20) brake = 0.86;

  car.throttle = throttle;
  car.brake = brake;
  car.steerCmd = lerp(car.steerCmd || 0, steerIn, 1 - Math.exp(-16 * dt));
  steerIn = car.steerCmd;
  car.steer = steerIn;

  if (env.assists?.autoGear !== false) autoGear(car);
  else {
    if (input.shiftUp && car.gear < 8 && car.shiftTimer <= 0) {
      car.gear += 1;
      car.shiftTimer = 0.09;
    }
    if (input.shiftDown && car.gear > 1 && car.shiftTimer <= 0) {
      car.gear -= 1;
      car.shiftTimer = 0.09;
    }
  }
  car.shiftTimer = Math.max(0, car.shiftTimer - dt);

  const gear = GEAR_RATIOS[car.gear] * FINAL_DRIVE;
  car.rpm = clamp((speed / WHEEL_RADIUS) * gear * 60 / (Math.PI * 2) * 0.92, 3500, 13500);
  if (speed < 2) car.rpm = 4000 + throttle * 4000;

  const power = (735000 * car.team.power) * (car.rpm / 12000);
  let drive = 0;
  if (car.shiftTimer <= 0 && speed < 92) {
    drive = (power / Math.max(speed, 12)) * throttle * 1.15;
  }
  const ersDeploy = input.ers && car.ers > 0.05 && throttle > 0.7 && !car.inPit;
  if (ersDeploy) {
    drive += 120000 / Math.max(speed, 10);
    car.ers = Math.max(0, car.ers - 0.55 * dt);
  } else if (brake > 0.2) {
    car.ers = Math.min(4, car.ers + 0.42 * dt);
  } else {
    car.ers = Math.min(4, car.ers + 0.08 * dt);
  }

  const brakeForce = brake * gripForce * 0.92;
  const roll = 220 + (onGrass ? 420 : 0) + (car.inPit ? 80 : 0);
  const longForce = drive - brakeForce - drag - roll;
  let accel = longForce / mass;
  if (speed < 0.4 && brake > 0 && throttle === 0) accel = 0;
  car.speed = Math.max(0, Math.min(94, car.speed + accel * dt));

  if (car.inPit) car.speed = Math.min(car.speed, 22.2);

  const speedSteer = 1 / (1 + car.speed * 0.028);
  const steerAngle = steerIn * 0.34 * speedSteer;
  const desiredYaw = car.speed * Math.tan(steerAngle) / WHEELBASE;
  const maxLat = (gripForce / mass) * 1.02;
  const maxYaw = maxLat / Math.max(car.speed, 6);
  let targetYaw = clamp(desiredYaw, -maxYaw, maxYaw);

  const overdriving = throttle > 0.85 && Math.abs(desiredYaw) > maxYaw * 0.92 && car.speed > 22;
  if (overdriving && !env.assists?.tc) targetYaw *= 1.12;

  car.yawRate = lerp(car.yawRate, targetYaw, 1 - Math.exp(-11 * dt));
  car.heading = wrapAngle(car.heading + car.yawRate * dt);

  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  car.x += fx * car.speed * dt;
  car.z += fz * car.speed * dt;

  const after = track.project(car.x, car.z, car.hint);
  car.hint = after.index;
  const limit = after.width * 0.5 + track.def.runoff + (track.def.wall ? 0.15 : 0.35);
  if (Math.abs(after.lateral) > limit) {
    const sign = Math.sign(after.lateral) || 1;
    const push = Math.abs(after.lateral) - limit;
    car.x -= after.nx * sign * push;
    car.z -= after.nz * sign * push;
    const impact = car.speed;
    const along = Math.cos(car.heading) * after.tx + Math.sin(car.heading) * after.tz;
    car.heading = wrapAngle(lerp(car.heading, after.heading, impact > 18 ? 0.28 : 0.55));
    car.yawRate *= 0.25;
    if (along >= 0.35) car.speed *= 0.985;
    else if (along >= 0) car.speed *= track.def.wall ? 0.7 : 0.82;
    else car.speed *= 0.4;
    car.damage = clamp(car.damage + Math.min(0.035, impact * 0.00035), 0, 1);
  }

  const slip = Math.abs(car.yawRate) * car.speed * 0.015 + Math.abs(steerIn) * car.speed * 0.004;
  const wearRate = (0.00055 + slip * 0.00008 + brake * 0.0004) * COMPOUNDS[car.compound].wear * (car.isPlayer ? 1 : 0.82);
  car.tireWear = clamp(car.tireWear + wearRate * dt * (0.6 + car.speed / 70), 0, 1);
  const heatTarget = 72 + throttle * 18 + brake * 22 + Math.abs(car.yawRate) * 40 + car.speed * 0.12;
  car.tireTemp = lerp(car.tireTemp, heatTarget - wetness * 18, 1 - Math.exp(-0.35 * dt));

  car.fuel = Math.max(0, car.fuel - (0.018 + throttle * 0.028) * dt * (car.speed / 50 + 0.3));

  const headingErr = wrapAngle(car.heading - after.heading);
  car.wrongWay = Math.abs(headingErr) > 2.2 && car.speed > 8;

  car.drsAvailable = !car.inPit && track.inDrs(car.t) && car.speed > 40 && env.drsEnabled && (env.freeDrs || car.gapAhead < 1.05);
  if (!input.drs) car.drsOpen = false;
  if (input.drs && car.drsAvailable) car.drsOpen = true;
  if (!car.drsAvailable) car.drsOpen = false;

  if (car.speed < 1.2 && throttle === 0) car.speed = 0;
  return after;
}

const HALF_LEN = 2.45;
const HALF_WID = 1.02;

function obbAxes(car) {
  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  return { fx, fz, rx: -fz, rz: fx };
}

function projectObb(car, axes, ax, az) {
  return Math.abs(axes.fx * ax + axes.fz * az) * HALF_LEN + Math.abs(axes.rx * ax + axes.rz * az) * HALF_WID;
}

export function resolveCollisions(cars) {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i];
        const b = cars[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        if (dx * dx + dz * dz > 36) continue;
        const aa = obbAxes(a);
        const ba = obbAxes(b);
        const axes = [
          [aa.fx, aa.fz],
          [aa.rx, aa.rz],
          [ba.fx, ba.fz],
          [ba.rx, ba.rz],
        ];
        let minOverlap = Infinity;
        let nx = 0;
        let nz = 0;
        let separated = false;
        for (const [ax, az] of axes) {
          const dist = dx * ax + dz * az;
          const overlap = projectObb(a, aa, ax, az) + projectObb(b, ba, ax, az) - Math.abs(dist);
          if (overlap <= 0) {
            separated = true;
            break;
          }
          if (overlap < minOverlap) {
            minOverlap = overlap;
            const sign = dist < 0 ? -1 : 1;
            nx = ax * sign;
            nz = az * sign;
          }
        }
        if (separated || minOverlap === Infinity) continue;
        const push = minOverlap * 0.5 + 0.01;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
        const rel = (b.speed - a.speed) * (nx * Math.cos(a.heading) + nz * Math.sin(a.heading));
        if (rel < 0) {
          a.speed = Math.max(0, a.speed + rel * 0.08);
          b.speed = Math.max(0, b.speed - rel * 0.08);
        }
        a.damage = clamp(a.damage + 0.00012, 0, 1);
        b.damage = clamp(b.damage + 0.00012, 0, 1);
      }
    }
  }
}

export function updateSlipstream(cars) {
  for (const car of cars) {
    car.slipstream = 0;
    car.gapAhead = Infinity;
    const fx = Math.cos(car.heading);
    const fz = Math.sin(car.heading);
    for (const other of cars) {
      if (other === car) continue;
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const along = dx * fx + dz * fz;
      const lat = Math.abs(-dx * fz + dz * fx);
      if (along > 2 && along < 38 && lat < 3.4) {
        car.slipstream = Math.max(car.slipstream, 1 - along / 38);
        const gap = along / Math.max(car.speed, 8);
        car.gapAhead = Math.min(car.gapAhead, gap);
      }
    }
  }
}

export function gearLabel(car) {
  return String(car.gear);
}
