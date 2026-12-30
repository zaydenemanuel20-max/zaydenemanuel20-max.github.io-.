import { COMPOUNDS } from "./data.js";
import { formatTime, formatDelta, kmh } from "./math.js";

export function createHud(root) {
  const els = {
    hud: root.querySelector("#hud"),
    pos: root.querySelector("#hud-pos"),
    lap: root.querySelector("#hud-lap"),
    time: root.querySelector("#hud-time"),
    delta: root.querySelector("#hud-delta"),
    speed: root.querySelector("#hud-speed"),
    gear: root.querySelector("#hud-gear"),
    rpm: root.querySelector("#hud-rpm"),
    drs: root.querySelector("#hud-drs"),
    ers: root.querySelector("#hud-ers"),
    fuel: root.querySelector("#hud-fuel"),
    tire: root.querySelector("#hud-tire"),
    wear: root.querySelector("#hud-wear"),
    tower: root.querySelector("#hud-tower"),
    msg: root.querySelector("#hud-msg"),
    lights: root.querySelector("#hud-lights"),
    map: root.querySelector("#minimap"),
    sector: root.querySelector("#hud-sector"),
  };
  const ctx = els.map.getContext("2d");
  let msgTimer = 0;
  let mapTrack = null;

  function setTrack(track) {
    mapTrack = track;
  }

  function message(text, seconds = 2.4) {
    els.msg.textContent = text;
    els.msg.classList.add("show");
    msgTimer = seconds;
  }

  function update(dt, race, player) {
    if (!race || !player) return;
    els.pos.textContent = `P${player.position}`;
    const shownLap = Math.min((player.completedLaps || 0) + 1, race.totalLaps);
    els.lap.textContent = `LAP ${shownLap}/${race.totalLaps}`;
    els.time.textContent = formatTime(race.clock);
    const best = player.bestLap;
    els.delta.textContent = player.lastLap && Number.isFinite(best)
      ? formatDelta(player.lastLap - best)
      : "--.---";
    els.speed.textContent = String(Math.round(kmh(player.speed)));
    els.gear.textContent = player.gear;
    els.rpm.style.width = `${Math.min(100, (player.rpm / 13000) * 100)}%`;
    els.drs.textContent = player.drsOpen ? "DRS OPEN" : player.drsAvailable ? "DRS READY" : "DRS";
    els.drs.classList.toggle("on", player.drsOpen || player.drsAvailable);
    els.ers.style.width = `${(player.ers / 4) * 100}%`;
    els.fuel.textContent = `${player.fuel.toFixed(1)} kg`;
    const compound = COMPOUNDS[player.compound];
    els.tire.textContent = compound.short;
    els.tire.style.background = compound.color;
    els.tire.style.color = compound.id === "hard" || compound.id === "medium" ? "#111" : "#fff";
    els.wear.style.width = `${player.tireWear * 100}%`;
    els.sector.textContent = `S${player.sector + 1}`;

    const order = [...race.cars].sort((a, b) => a.position - b.position);
    els.tower.innerHTML = order.slice(0, 10).map((c) => {
      const gap = c.position === 1 ? "LEADER" : `+${Math.max(0, (order[0].raceDist - c.raceDist) / Math.max(c.speed, 20)).toFixed(1)}`;
      return `<li class="${c.isPlayer ? "me" : ""}"><span>${c.position}</span><b>${c.driver.code}</b><em>${c.finished ? formatTime(c.finishTime) : gap}</em></li>`;
    }).join("");

    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer <= 0) els.msg.classList.remove("show");
    }

    drawMap(race, player);
  }

  function drawMap(race, player) {
    const w = els.map.width;
    const h = els.map.height;
    ctx.clearRect(0, 0, w, h);
    if (!mapTrack) return;
    const b = mapTrack.bounds;
    const pad = 10;
    const sx = (w - pad * 2) / Math.max(1, b.maxX - b.minX);
    const sz = (h - pad * 2) / Math.max(1, b.maxZ - b.minZ);
    const s = Math.min(sx, sz);
    const ox = (w - (b.maxX - b.minX) * s) / 2;
    const oz = (h - (b.maxZ - b.minZ) * s) / 2;
    const X = (x) => ox + (x - b.minX) * s;
    const Z = (z) => oz + (z - b.minZ) * s;
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    mapTrack.samples.forEach((p, i) => {
      if (i === 0) ctx.moveTo(X(p.x), Z(p.z));
      else ctx.lineTo(X(p.x), Z(p.z));
    });
    ctx.closePath();
    ctx.stroke();
    for (const car of race.cars) {
      ctx.fillStyle = car.isPlayer ? "#ffe14a" : car.team.color;
      ctx.beginPath();
      ctx.arc(X(car.x), Z(car.z), car.isPlayer ? 3.4 : 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function showLights(n, go) {
    els.lights.hidden = false;
    els.lights.querySelectorAll("i").forEach((lamp, i) => {
      lamp.classList.toggle("on", !go && i < n);
      lamp.classList.toggle("go", go);
    });
    if (go) setTimeout(() => { els.lights.hidden = true; }, 700);
  }

  function hideLights() {
    els.lights.hidden = true;
  }

  return { els, setTrack, update, message, showLights, hideLights };
}
