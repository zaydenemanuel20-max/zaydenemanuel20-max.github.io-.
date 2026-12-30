import * as THREE from "three";
import {
  TEAMS, DRIVERS, TRACKS, POINTS, DIFFICULTY,
  teamById, driverById, trackById, driversForTeam,
} from "./data.js";
import { buildTrack, gridPose } from "./track.js";
import { createEntrant, placeOnGrid, stepCar, resolveCollisions, updateSlipstream } from "./physics.js";
import { aiControls } from "./ai.js";
import { createWorld, buildTrackWorld, spawnCarMeshes, setStartLights, setRacingLineVisible, updateCamera } from "./world.js";
import { syncCarMesh } from "./carMesh.js";
import { createInput } from "./input.js";
import { createAudio } from "./audio.js";
import { createHud } from "./hud.js";
import { clamp, wrap01, formatTime } from "./math.js";

const canvas = document.getElementById("view");
const ui = {
  menu: document.getElementById("menu"),
  setup: document.getElementById("setup"),
  how: document.getElementById("how"),
  hud: document.getElementById("hud"),
  pause: document.getElementById("pause"),
  results: document.getElementById("results"),
  standings: document.getElementById("standings"),
  error: document.getElementById("error"),
};

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch {
  ui.error.classList.remove("hidden");
  throw new Error("WebGL unavailable");
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const world = createWorld(renderer);
const input = createInput();
const audio = createAudio();
const hud = createHud(document);
input.bindTouch(document);

const SAVE_KEY = "apex-gp-save-v1";
const settings = {
  mode: "quick",
  teamId: "apex",
  driverId: "vale",
  trackId: "velocita",
  laps: 5,
  difficulty: "rookie",
  weather: "dry",
  compound: "medium",
  fuel: 70,
  assists: { ...DIFFICULTY.rookie.assists },
};

let track = null;
let race = null;
let cameraMode = "chase";
let paused = false;
let menuAngle = 0;
let championship = loadChamp();
const clock = new THREE.Clock();

function loadChamp() {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY)) || null;
  } catch {
    return null;
  }
}

function saveChamp() {
  if (championship) localStorage.setItem(SAVE_KEY, JSON.stringify(championship));
}

function show(name) {
  for (const [key, el] of Object.entries(ui)) {
    if (key === "hud") continue;
    el.classList.toggle("hidden", key !== name);
  }
  ui.hud.classList.toggle("hidden", name !== "race");
}

function wetnessFromWeather(weather) {
  if (weather === "wet") return 0.75;
  if (weather === "mixed") return 0.32;
  return 0;
}

function fillSetup() {
  const teamList = document.getElementById("team-list");
  const driverList = document.getElementById("driver-list");
  const trackList = document.getElementById("track-list");
  teamList.innerHTML = TEAMS.map((t) => `
    <button class="choice ${t.id === settings.teamId ? "active" : ""}" data-team="${t.id}">
      <span><i class="swatch" style="background:${t.color}"></i> ${t.name}</span>
      <small>${t.short}</small>
    </button>`).join("");
  const drivers = driversForTeam(settings.teamId);
  if (!drivers.some((d) => d.id === settings.driverId)) settings.driverId = drivers[0].id;
  driverList.innerHTML = drivers.map((d) => `
    <button class="choice ${d.id === settings.driverId ? "active" : ""}" data-driver="${d.id}">
      <span>${d.number} ${d.name}</span><small>${d.code}</small>
    </button>`).join("");
  trackList.innerHTML = TRACKS.map((t) => `
    <button class="choice ${t.id === settings.trackId ? "active" : ""}" data-track="${t.id}">
      <span>${t.name}</span><small>${t.type}</small>
    </button>`).join("");
  document.getElementById("setup-title").textContent =
    settings.mode === "championship" ? "Championship" :
    settings.mode === "weekend" ? "Grand Prix Weekend" :
    settings.mode === "timetrial" ? "Time Trial" : "Quick Race";
  document.getElementById("laps").value = settings.laps;
  document.getElementById("laps-val").textContent = settings.laps;
  document.getElementById("fuel").value = settings.fuel;
  document.getElementById("fuel-val").textContent = `${settings.fuel} kg`;
  document.getElementById("difficulty").value = settings.difficulty;
  document.getElementById("weather").value = settings.weather;
  document.getElementById("compound").value = settings.compound;
  document.getElementById("assist-tc").checked = settings.assists.tc;
  document.getElementById("assist-abs").checked = settings.assists.abs;
  document.getElementById("assist-gear").checked = settings.assists.autoGear;
  document.getElementById("assist-line").checked = settings.assists.line;
}

function loadTrack(id) {
  const def = trackById(id);
  track = buildTrack(def);
  buildTrackWorld(world, track);
  hud.setTrack(track);
}

function makeField(solo) {
  const playerDriver = driverById(settings.driverId);
  const playerTeam = teamById(settings.teamId);
  const wet = wetnessFromWeather(settings.weather);
  const startCompound = wet > 0.55 ? "wet" : wet > 0.25 ? "inter" : settings.compound;
  const cars = [];
  const player = createEntrant({
    driver: playerDriver,
    team: playerTeam,
    isPlayer: true,
    grid: 0,
    compound: startCompound,
    fuel: settings.mode === "timetrial" || settings.mode === "quali" ? 20 : settings.fuel,
    difficulty: settings.difficulty,
  });
  cars.push(player);
  if (!solo) {
    for (const driver of DRIVERS) {
      if (driver.id === playerDriver.id) continue;
      const team = teamById(driver.team);
      cars.push(createEntrant({
        driver,
        team,
        isPlayer: false,
        grid: cars.length,
        compound: startCompound === "medium" ? (driver.skill > 0.94 ? "soft" : "medium") : startCompound,
        fuel: settings.fuel,
        difficulty: settings.difficulty,
      }));
    }
  }
  return cars;
}

function placeGrid(cars, order) {
  order.forEach((car, i) => {
    car.grid = i;
    car.position = i + 1;
    placeOnGrid(car, gridPose(track, i));
    const hit = track.project(car.x, car.z, null);
    car.hint = hit.index;
    car.t = hit.t;
    car.lastT = hit.t;
    car.lap = 0;
    car.completedLaps = 0;
    car.crossedStart = false;
    car.lapStart = 0;
    car.bestLap = Infinity;
    car.finished = false;
    car.locked = true;
    car.raceDist = -((i * 8) / track.length);
  });
}

function startSession(kind) {
  audio.start();
  paused = false;
  const solo = kind === "timetrial" || kind === "quali";
  loadTrack(settings.trackId);
  const cars = makeField(solo);
  spawnCarMeshes(world, cars);
  const totalLaps = kind === "timetrial" ? 3 : kind === "quali" ? 2 : settings.laps;
  race = {
    kind,
    mode: kind,
    cars,
    player: cars[0],
    totalLaps,
    clock: 0,
    phase: kind === "race" ? "lights" : "flying",
    light: 0,
    lightTimer: 0,
    wetness: wetnessFromWeather(settings.weather),
    drsEnabled: kind !== "race",
    message: "",
    dt: 0,
    lapsLeft(car) { return Math.max(0, totalLaps - (car.completedLaps || 0)); },
  };
  if (kind === "race") {
    const order = [...cars];
    if (settings.mode === "quick") {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    } else {
      order.sort((a, b) => a.grid - b.grid);
    }
    placeGrid(cars, order);
    race.phase = "lights";
    hud.message("LIGHTS OUT AND AWAY WE GO", 0.1);
  } else {
    placeOnGrid(cars[0], track.pointAt(0.0, 0));
    cars[0].locked = false;
    cars[0].hint = 0;
    cars[0].t = 0;
    cars[0].lastT = 0.0;
    cars[0].lap = 0;
    cars[0].completedLaps = 0;
    cars[0].crossedStart = true;
    hud.message(kind === "quali" ? "QUALIFYING — TWO LAPS" : "TIME TRIAL — THREE LAPS");
  }
  cameraMode = "chase";
  setRacingLineVisible(world, !!settings.assists.line);
  snapCamera(race.player);
  show("race");
  ui.pause.classList.add("hidden");
}

function snapCamera(car) {
  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  world.camera.position.set(car.x - fx * 12.4, car.y + 4.3, car.z - fz * 12.4);
  world.camera.lookAt(car.x + fx * 18, car.y + 0.8, car.z + fz * 18);
}

function startWeekend() {
  settings.mode = settings.mode === "championship" ? "championship" : "weekend";
  startSession("quali");
}

function simulateQualiTimes(playerTime) {
  const base = track.length / 62;
  return DRIVERS.map((d) => {
    if (d.id === settings.driverId) return { id: d.id, time: playerTime };
    const team = teamById(d.team);
    const noise = 0.985 + Math.random() * 0.03;
    return { id: d.id, time: base * team.pace * (2 - d.skill) * noise * DIFFICULTY[settings.difficulty].aiPace };
  }).sort((a, b) => a.time - b.time);
}

function beginRaceFromQuali(playerBest) {
  const times = simulateQualiTimes(playerBest);
  const cars = makeField(false);
  for (const car of cars) {
    const row = times.find((t) => t.id === car.id);
    car.qualiTime = row?.time ?? 999;
  }
  cars.sort((a, b) => a.qualiTime - b.qualiTime);
  race.cars = cars;
  race.player = cars.find((c) => c.isPlayer);
  spawnCarMeshes(world, cars);
  placeGrid(cars, cars);
  race.kind = "race";
  race.mode = "race";
  race.totalLaps = settings.laps;
  race.clock = 0;
  race.phase = "lights";
  race.light = 0;
  race.lightTimer = 0;
  race.drsEnabled = false;
  showQualiResults(times, () => {
    show("race");
    snapCamera(race.player);
    hud.message("FORM GRID SET");
  });
}

function showQualiResults(times, next) {
  ui.results.classList.remove("hidden");
  ui.hud.classList.add("hidden");
  document.getElementById("results-title").textContent = "Qualifying";
  document.getElementById("results-list").innerHTML = times.map((row, i) => {
    const d = driverById(row.id);
    return `<li>P${i + 1} ${d.name} — ${formatTime(row.time)}</li>`;
  }).join("");
  const btn = document.getElementById("results-next");
  btn.textContent = "Start race";
  btn.onclick = () => {
    ui.results.classList.add("hidden");
    next();
  };
}

function updateTiming(car, dt) {
  const t = car.t;
  const prev = car.lastT;
  if (prev > 0.9 && t < 0.1 && car.speed > 8) {
    if (race.kind === "race" && !car.crossedStart) {
      car.crossedStart = true;
      car.lapStart = race.clock;
      car.sector = 0;
    } else {
      const lapTime = race.clock - car.lapStart;
      car.lastLap = lapTime;
      if (lapTime < car.bestLap && lapTime > 20) car.bestLap = lapTime;
      if (car.isPlayer) hud.message(`LAP ${formatTime(lapTime)}`);
      car.completedLaps = (car.completedLaps || 0) + 1;
      car.lap = car.completedLaps;
      car.lapStart = race.clock;
      car.sector = 0;
      if (car.completedLaps >= race.totalLaps && !car.finished) {
        car.finished = true;
        car.finishTime = race.clock;
      }
    }
  } else if (prev < 0.33 && t >= 0.33 && t < 0.5) car.sector = 1;
  else if (prev < 0.66 && t >= 0.66 && t < 0.8) car.sector = 2;
  car.lastT = t;
  const beforeLine = race.kind === "race" && !car.crossedStart;
  car.raceDist = (car.completedLaps || 0) + (beforeLine ? t - 1 : t);
}

function updatePositions() {
  const order = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.raceDist - a.raceDist;
  });
  order.forEach((c, i) => { c.position = i + 1; });
}

function recover(car) {
  const pose = track.pointAt(car.t, 0);
  car.x = pose.x;
  car.z = pose.z;
  car.y = pose.y;
  car.heading = pose.heading;
  car.speed = Math.min(car.speed, 18);
  car.yawRate = 0;
}

function handlePlayerPit(player, dt) {
  if (input.consumePit()) {
    player.pitRequested = !player.pitRequested;
    hud.message(player.pitRequested ? "PIT THIS LAP — KEEP RIGHT" : "PIT CANCELLED");
  }
  if (player.pitRequested && (player.t > 0.91 || player.t < 0.05) && player.lateral > 0.8) {
    player.inPit = true;
  }
  if (player.inPit) {
    if (player.t > 0.025 && player.t < 0.075 && player.speed < 4) {
      player.pitTimer += dt;
      if (player.pitTimer > 2.5) {
        player.tireWear = 0.02;
        player.tireTemp = 80;
        const wet = race.wetness;
        player.compound = wet > 0.55 ? "wet" : wet > 0.25 ? "inter" : (player.compound === "soft" ? "medium" : "hard");
        player.pits += 1;
        player.pitRequested = false;
        player.pitTimer = 0;
        player.pitDone = true;
        hud.message("PIT STOP COMPLETE");
      }
    }
    if (player.t > 0.11 && player.pitDone) {
      player.inPit = false;
      player.pitDone = false;
    }
  }
}

function updateRace(dt) {
  if (!race || paused) return;
  race.dt = dt;
  const player = race.player;
  const sample = input.sample();

  if (input.consumePause()) {
    paused = true;
    ui.pause.classList.remove("hidden");
    return;
  }
  if (input.consumeCamera()) {
    cameraMode = cameraMode === "chase" ? "cockpit" : cameraMode === "cockpit" ? "tv" : "chase";
  }
  if (input.consumeReset()) recover(player);

  if (race.phase === "lights") {
    race.lightTimer += dt;
    const n = Math.min(5, Math.floor(race.lightTimer / 0.7) + 1);
    if (n !== race.light) {
      race.light = n;
      hud.showLights(n, false);
      setStartLights(world, n, false);
      audio.beep(420, 0.08);
    }
    if (race.lightTimer > 4.2) {
      race.phase = "racing";
      race.clock = 0;
      for (const car of race.cars) {
        car.locked = false;
        car.lapStart = 0;
      }
      hud.showLights(5, true);
      setStartLights(world, 5, true);
      audio.beep(880, 0.2);
      hud.message("GO");
    }
  } else {
    race.clock += dt;
  }

  if (race.kind === "race" && race.clock > 8 && race.cars.every((c) => c.crossedStart)) {
    if (!race.drsEnabled) {
      race.drsEnabled = true;
      hud.message("DRS ENABLED");
    }
  }

  const env = {
    wetness: race.wetness,
    assists: settings.assists,
    drsEnabled: race.drsEnabled || race.kind !== "race",
    quali: race.kind !== "race",
    freeDrs: race.kind !== "race",
  };

  updateSlipstream(race.cars);
  handlePlayerPit(player, dt);

  for (const car of race.cars) {
    const controls = car.isPlayer ? sample : aiControls(car, track, race.cars, race);
    if (car.finished) {
      controls.throttle *= 0.2;
      controls.brake = car.speed > 20 ? 0.3 : 0;
    }
    stepCar(car, controls, track, dt, car.isPlayer ? env : { ...env, assists: { tc: true, abs: true, autoGear: true, steer: 0 } });
    if (race.phase !== "lights") updateTiming(car, dt);
    syncCarMesh(car);
  }
  if (race.phase !== "lights") resolveCollisions(race.cars);
  updatePositions();

  if (player.wrongWay) hud.message("WRONG WAY");
  if (player.offTrack && player.speed > 20) hud.message("TRACK LIMITS", 0.6);
  if (settings.difficulty === "rookie" && race.phase !== "lights") {
    const curv = track.lookaheadCurvature(player.t, 42 + player.speed * 1.35);
    const corner = Math.sqrt(Math.max(16, 16 / Math.max(curv, 0.0013)));
    if (player.speed > corner + 7) hud.message("BRAKE", 0.35);
  }
  if (player.offTrack && player.speed < 2.5) {
    player.stuckFor = (player.stuckFor || 0) + dt;
    if (player.stuckFor > 2.4) {
      recover(player);
      player.stuckFor = 0;
      hud.message("RECOVERED");
    }
  } else player.stuckFor = 0;

  hud.update(dt, race, player);
  audio.update(player, true);
  updateCamera(world.camera, player, cameraMode, dt);

  const done = player.finished || (race.kind !== "race" && (player.completedLaps || 0) >= race.totalLaps);
  if (done) finishSession();
}

function finishSession() {
  const player = race.player;
  audio.update(player, false);
  if (race.kind === "quali") {
    const best = Number.isFinite(player.bestLap) ? player.bestLap : race.clock;
    beginRaceFromQuali(best);
    race.phase = "hold";
    return;
  }
  if (race.kind === "timetrial") {
    showResults("Time Trial", race.cars, false);
    return;
  }
  for (const car of race.cars) {
    if (!car.finished) {
      car.finished = true;
      const remain = Math.max(0, race.totalLaps - car.raceDist) * track.length;
      car.finishTime = race.clock + remain / Math.max(car.speed, 28);
    }
  }
  updatePositions();
  showResults("Grand Prix", race.cars, settings.mode === "championship");
}

function showResults(title, cars, champ) {
  const order = [...cars].sort((a, b) => a.position - b.position);
  ui.results.classList.remove("hidden");
  ui.hud.classList.add("hidden");
  document.getElementById("results-title").textContent = title;
  document.getElementById("results-list").innerHTML = order.map((c) => {
    const pts = POINTS[c.position - 1] ?? 0;
    return `<li>P${c.position} ${c.driver.name} — ${c.finished || race.kind !== "race" ? formatTime(c.finishTime || c.bestLap) : "Running"} ${champ ? `(${pts} pts)` : ""}</li>`;
  }).join("");
  const next = document.getElementById("results-next");
  next.textContent = champ ? "Standings" : "Menu";
  next.onclick = () => {
    ui.results.classList.add("hidden");
    if (champ) applyChampionship(order);
    else {
      race = null;
      show("menu");
    }
  };
  race.phase = "finished";
}

function applyChampionship(order) {
  if (!championship) {
    championship = { round: 0, points: {}, player: settings.driverId };
    for (const d of DRIVERS) championship.points[d.id] = 0;
  }
  for (const car of order) {
    championship.points[car.id] = (championship.points[car.id] || 0) + (POINTS[car.position - 1] ?? 0);
  }
  championship.round += 1;
  saveChamp();
  const rows = Object.entries(championship.points).sort((a, b) => b[1] - a[1]);
  ui.standings.classList.remove("hidden");
  document.getElementById("standings-list").innerHTML = rows.slice(0, 12).map(([id, pts], i) => {
    const d = driverById(id);
    return `<li>${i + 1}. ${d.name} — ${pts}</li>`;
  }).join("");
  const btn = document.getElementById("standings-next");
  if (championship.round >= TRACKS.length) {
    btn.textContent = "Finish championship";
    btn.onclick = () => {
      ui.standings.classList.add("hidden");
      championship = null;
      localStorage.removeItem(SAVE_KEY);
      race = null;
      show("menu");
    };
  } else {
    settings.trackId = TRACKS[championship.round].id;
    btn.textContent = `Next: ${TRACKS[championship.round].name}`;
    btn.onclick = () => {
      ui.standings.classList.add("hidden");
      startWeekend();
    };
  }
}

function updateMenuCamera(dt) {
  if (!track) return;
  menuAngle += dt * 0.07;
  const p = track.pointAt(wrap01(menuAngle * 0.02), 0);
  world.camera.position.set(p.x + Math.cos(menuAngle) * 28, p.y + 12, p.z + Math.sin(menuAngle) * 28);
  world.camera.lookAt(p.x, p.y + 1, p.z);
  world.camera.fov = 60;
  world.camera.updateProjectionMatrix();
  audio.update(null, false);
}

function bindUi() {
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.mode = btn.dataset.mode;
      if (settings.mode === "championship") {
        championship = championship || { round: 0, points: Object.fromEntries(DRIVERS.map((d) => [d.id, 0])), player: settings.driverId };
        settings.trackId = TRACKS[championship.round % TRACKS.length].id;
      }
      fillSetup();
      show("setup");
    });
  });
  document.getElementById("how-btn").onclick = () => show("how");
  document.querySelectorAll("[data-back]").forEach((btn) => {
    btn.onclick = () => show(btn.dataset.back);
  });
  document.getElementById("setup").addEventListener("click", (e) => {
    const team = e.target.closest("[data-team]");
    const driver = e.target.closest("[data-driver]");
    const tr = e.target.closest("[data-track]");
    if (team) { settings.teamId = team.dataset.team; fillSetup(); }
    if (driver) { settings.driverId = driver.dataset.driver; fillSetup(); }
    if (tr) { settings.trackId = tr.dataset.track; fillSetup(); }
  });
  document.getElementById("laps").oninput = (e) => {
    settings.laps = Number(e.target.value);
    document.getElementById("laps-val").textContent = settings.laps;
  };
  document.getElementById("fuel").oninput = (e) => {
    settings.fuel = Number(e.target.value);
    document.getElementById("fuel-val").textContent = `${settings.fuel} kg`;
  };
  document.getElementById("difficulty").onchange = (e) => {
    settings.difficulty = e.target.value;
    settings.assists = { ...DIFFICULTY[settings.difficulty].assists };
    fillSetup();
  };
  document.getElementById("weather").onchange = (e) => { settings.weather = e.target.value; };
  document.getElementById("compound").onchange = (e) => { settings.compound = e.target.value; };
  document.getElementById("assist-tc").onchange = (e) => { settings.assists.tc = e.target.checked; };
  document.getElementById("assist-abs").onchange = (e) => { settings.assists.abs = e.target.checked; };
  document.getElementById("assist-gear").onchange = (e) => { settings.assists.autoGear = e.target.checked; };
  document.getElementById("assist-line").onchange = (e) => { settings.assists.line = e.target.checked; };
  document.getElementById("start-session").onclick = () => {
    if (settings.mode === "timetrial") startSession("timetrial");
    else if (settings.mode === "quick") startSession("race");
    else startWeekend();
  };
  document.getElementById("resume-btn").onclick = () => {
    paused = false;
    ui.pause.classList.add("hidden");
  };
  document.getElementById("quit-btn").onclick = () => {
    paused = false;
    setRacingLineVisible(world, false);
    race = null;
    ui.pause.classList.add("hidden");
    show("menu");
  };
  document.getElementById("results-menu").onclick = () => {
    ui.results.classList.add("hidden");
    race = null;
    show("menu");
  };
}

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  world.camera.aspect = window.innerWidth / window.innerHeight;
  world.camera.updateProjectionMatrix();
});
world.camera.aspect = window.innerWidth / window.innerHeight;
world.camera.updateProjectionMatrix();

bindUi();
loadTrack("velocita");
show("menu");

let accumulator = 0;
const STEP = 1 / 60;

function frame() {
  const realDt = clamp(clock.getDelta(), 0, 0.45);
  accumulator += realDt;
  let steps = 0;
  while (accumulator >= STEP && steps < 28) {
    if (race && race.phase !== "finished" && race.phase !== "hold") updateRace(STEP);
    else if (!race || (ui.menu && !ui.menu.classList.contains("hidden"))) updateMenuCamera(STEP);
    else if (race?.player) {
      syncCarMesh(race.player);
      updateCamera(world.camera, race.player, cameraMode, STEP);
    }
    accumulator -= STEP;
    steps += 1;
  }
  if (steps === 28) accumulator = 0;
  renderer.render(world.scene, world.camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__APEX__ = {
  get race() { return race; },
  get track() { return track; },
  world,
  settings,
  startQuick() {
    settings.mode = "quick";
    settings.laps = 3;
    startSession("race");
  },
};
