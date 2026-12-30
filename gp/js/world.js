import * as THREE from "three";
import { createCarMesh } from "./carMesh.js";

function hex(c) {
  return new THREE.Color(c);
}

export function createWorld(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 4000);
  const hemi = new THREE.HemisphereLight(0xe8f3ff, 0x6a7a55, 1.15);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.85);
  sun.position.set(180, 260, 90);
  sun.castShadow = false;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 700;
  sun.shadow.camera.left = -220;
  sun.shadow.camera.right = 220;
  sun.shadow.camera.top = 220;
  sun.shadow.camera.bottom = -220;
  scene.add(hemi, sun);
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  return { scene, camera, sun, hemi, trackRoot: null, cars: [] };
}

export function buildTrackWorld(world, track) {
  if (world.trackRoot) {
    world.scene.remove(world.trackRoot);
    disposeObject(world.trackRoot);
  }
  const root = new THREE.Group();
  const def = track.def;
  world.scene.background = hex(def.sky[1]);
  world.scene.fog = new THREE.Fog(def.fog, 180, 1400);

  root.add(makeSky(def));
  root.add(makeTerrain(track));
  root.add(makeTrackMesh(track));
  root.add(makeKerbs(track));
  root.add(makeLines(track));
  root.add(makeRacingLine(track));
  root.add(makeBarriers(track));
  root.add(makePitLane(track));
  root.add(makeStartGantry(track));
  root.add(makeGrandstand(track));
  root.add(makeTrees(track));
  if (def.id === "harbour") root.add(makeHarbourWater(track));

  world.scene.add(root);
  world.trackRoot = root;
  return root;
}

function makeSky(def) {
  const geo = new THREE.SphereGeometry(1800, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      top: { value: hex(def.sky[0]) },
      bot: { value: hex(def.sky[1]) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 top;
      uniform vec3 bot;
      void main() {
        float h = clamp(normalize(vPos).y * 0.5 + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(mix(bot, top, pow(h, 0.85)), 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function makeTerrain(track) {
  const b = track.bounds;
  const pad = 220;
  const w = b.maxX - b.minX + pad * 2;
  const d = b.maxZ - b.minZ + pad * 2;
  const segX = 90;
  const segZ = 90;
  const geo = new THREE.PlaneGeometry(w, d, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const z = pos.getZ(i) + cz;
    const hit = track.project(x, z, null);
    const dist = Math.abs(hit.lateral);
    const edge = hit.width * 0.5 + track.def.runoff + 8;
    let y = hit.y - 0.08;
    if (dist > edge) y -= Math.min(10, (dist - edge) * 0.035);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: track.def.grass });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function ribbon(track, innerFn, outerFn, yOff, material) {
  const n = track.count;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const inner = innerFn(s);
    const outer = outerFn(s);
    positions.push(
      s.x + s.nx * inner, s.y + yOff, s.z + s.nz * inner,
      s.x + s.nx * outer, s.y + yOff, s.z + s.nz * outer,
    );
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, i / n, 1, i / n);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

function makeTrackMesh(track) {
  const mat = new THREE.MeshBasicMaterial({ color: "#5c6168", side: THREE.DoubleSide });
  return ribbon(track, (s) => s.width * 0.5, (s) => -s.width * 0.5, 0.03, mat);
}

function makeKerbs(track) {
  const group = new THREE.Group();
  const red = new THREE.MeshBasicMaterial({ color: "#c4161c", side: THREE.DoubleSide });
  const white = new THREE.MeshBasicMaterial({ color: "#f0f0f0", side: THREE.DoubleSide });
  const n = track.count;
  for (let i = 0; i < n; i++) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) < 0.008) continue;
    const side = s.curvature > 0 ? 1 : -1;
    const next = track.samples[(i + 1) % n];
    const geo = new THREE.BufferGeometry();
    const inner = side * (s.width * 0.5);
    const outer = side * (s.width * 0.5 + 1.15);
    const positions = new Float32Array([
      s.x + s.nx * inner, s.y + 0.05, s.z + s.nz * inner,
      s.x + s.nx * outer, s.y + 0.05, s.z + s.nz * outer,
      next.x + next.nx * inner, next.y + 0.05, next.z + next.nz * inner,
      next.x + next.nx * outer, next.y + 0.05, next.z + next.nz * outer,
    ]);
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setIndex([0, 1, 2, 1, 3, 2]);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, i % 2 === 0 ? red : white);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function makeLines(track) {
  const mat = new THREE.MeshBasicMaterial({ color: "#f4f4f4", side: THREE.DoubleSide });
  const left = ribbon(track, (s) => s.width * 0.5 - 0.08, (s) => s.width * 0.5 - 0.28, 0.045, mat);
  const right = ribbon(track, (s) => -s.width * 0.5 + 0.28, (s) => -s.width * 0.5 + 0.08, 0.045, mat);
  const group = new THREE.Group();
  group.add(left, right);
  const s = track.samples[0];
  const line = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, s.width), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
  line.position.set(s.x, s.y + 0.06, s.z);
  line.rotation.y = -s.heading;
  group.add(line);
  return group;
}

function makeRacingLine(track) {
  const n = track.count;
  const positions = [];
  const colors = [];
  const indices = [];
  const half = 0.2;
  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const ahead = track.samples[(i + 16) % n];
    const tighter = Math.abs(ahead.curvature) > Math.abs(s.curvature) + 0.0015;
    const brake = tighter && Math.abs(ahead.curvature) > 0.0055;
    const lift = !brake && Math.abs(ahead.curvature) > 0.0038;
    const col = brake ? [0.92, 0.16, 0.12] : lift ? [0.95, 0.78, 0.16] : [0.25, 0.86, 0.38];
    const lat = s.racing;
    positions.push(
      s.x + s.nx * (lat - half), s.y + 0.058, s.z + s.nz * (lat - half),
      s.x + s.nx * (lat + half), s.y + 0.058, s.z + s.nz * (lat + half),
    );
    colors.push(...col, ...col);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  }));
  mesh.visible = false;
  mesh.userData.racingLine = true;
  return mesh;
}

export function setRacingLineVisible(world, visible) {
  const line = world.trackRoot?.children.find((child) => child.userData?.racingLine);
  if (line) line.visible = !!visible;
}

function makeBarriers(track) {
  const wall = track.def.wall;
  const mat = new THREE.MeshLambertMaterial({ color: wall ? "#d9dde2" : "#d5dbe2" });
  const geo = new THREE.BoxGeometry(wall ? 3.2 : 3.5, wall ? 1.3 : 1.15, wall ? 0.45 : 0.9);
  const mesh = new THREE.InstancedMesh(geo, mat, track.count * 2);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let i = 0; i < track.count; i++) {
    const s = track.samples[i];
    const dist = s.width * 0.5 + track.def.runoff + 1.85;
    for (const side of [1, -1]) {
      dummy.position.set(s.x + s.nx * dist * side, s.y + (wall ? 0.65 : 0.55), s.z + s.nz * dist * side);
      dummy.rotation.set(0, -s.heading, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

function makePitLane(track) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: "#6d7278", side: THREE.DoubleSide });
  const n = track.count;
  const positions = [];
  const indices = [];
  let v = 0;
  for (let i = 0; i < n; i++) {
    const s = track.samples[i];
    const t = s.t;
    const inPit = t > 0.9 || t < 0.12;
    if (!inPit) continue;
    const inner = (s.width * 0.5 + 3.2) * track.pitSide;
    const outer = (s.width * 0.5 + 11.5) * track.pitSide;
    positions.push(
      s.x + s.nx * inner, s.y + 0.035, s.z + s.nz * inner,
      s.x + s.nx * outer, s.y + 0.035, s.z + s.nz * outer,
    );
    if (v >= 2) {
      const a = v - 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    v += 2;
  }
  if (positions.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, mat));
  }
  const wallMat = new THREE.MeshStandardMaterial({ color: "#e8e8e8", roughness: 0.6 });
  for (let k = 0; k < 10; k++) {
    const p = track.pointAt(0.02 + k * 0.006, (track.def.width * 0.5 + 13.2) * track.pitSide);
    const box = new THREE.Mesh(new THREE.BoxGeometry(6, 3.2, 4), wallMat);
    box.position.set(p.x, p.y + 1.6, p.z);
    box.rotation.y = -p.heading;
    box.castShadow = true;
    group.add(box);
  }
  return group;
}

function makeStartGantry(track) {
  const s = track.samples[0];
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: "#22262c", metalness: 0.6, roughness: 0.35 });
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), metal);
  const right = left.clone();
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, s.width + 4), metal);
  left.position.set(s.x + s.nx * (s.width * 0.5 + 1.6), s.y + 3.5, s.z + s.nz * (s.width * 0.5 + 1.6));
  right.position.set(s.x - s.nx * (s.width * 0.5 + 1.6), s.y + 3.5, s.z - s.nz * (s.width * 0.5 + 1.6));
  beam.position.set(s.x, s.y + 7, s.z);
  beam.rotation.y = -s.heading;
  group.add(left, right, beam);
  const lights = [];
  for (let i = 0; i < 5; i++) {
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshStandardMaterial({ color: "#330000", emissive: "#220000", emissiveIntensity: 0.4 }),
    );
    lamp.position.set(s.x + s.tx * 0.4, s.y + 6.5, s.z + s.tz * 0.4);
    lamp.position.x += s.nx * ((i - 2) * 0.7);
    lamp.position.z += s.nz * ((i - 2) * 0.7);
    group.add(lamp);
    lights.push(lamp);
  }
  group.userData.lights = lights;
  return group;
}

function makeGrandstand(track) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: "#8b9098", roughness: 0.7 });
  const seat = new THREE.MeshStandardMaterial({ color: "#b4232a", roughness: 0.65 });
  for (let i = 0; i < 8; i++) {
    const p = track.pointAt(0.02 + i * 0.012, -(track.def.width * 0.5 + track.def.runoff + 10));
    const stand = new THREE.Mesh(new THREE.BoxGeometry(16, 6, 8), mat);
    stand.position.set(p.x, p.y + 3, p.z);
    stand.rotation.y = -p.heading;
    stand.castShadow = true;
    group.add(stand);
    const crowd = new THREE.Mesh(new THREE.BoxGeometry(15, 0.4, 7), seat);
    crowd.position.set(p.x, p.y + 6.1, p.z);
    crowd.rotation.y = -p.heading;
    group.add(crowd);
  }
  return group;
}

function makeTrees(track) {
  const group = new THREE.Group();
  if (track.def.wall) return group;
  const trunkMat = new THREE.MeshStandardMaterial({ color: "#5a3b22", roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: "#2d5a2a", roughness: 0.85 });
  const n = track.count;
  for (let i = 0; i < n; i += 10) {
    const s = track.samples[i];
    for (const side of [1, -1]) {
      if ((i + side) % 20 === 0) continue;
      const dist = s.width * 0.5 + track.def.runoff + 16 + ((i * 13) % 18);
      const x = s.x + s.nx * dist * side;
      const z = s.z + s.nz * dist * side;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6), trunkMat);
      trunk.position.set(x, s.y + 1.1, z);
      const leaves = new THREE.Mesh(new THREE.ConeGeometry(2.1, 5.2, 7), leafMat);
      leaves.position.set(x, s.y + 4.4, z);
      trunk.castShadow = true;
      leaves.castShadow = true;
      group.add(trunk, leaves);
    }
  }
  return group;
}

function makeHarbourWater(track) {
  const b = track.bounds;
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({ color: "#1d6f99", roughness: 0.25, metalness: 0.35 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set((b.minX + b.maxX) / 2, -1.4, (b.minZ + b.maxZ) / 2);
  return water;
}

export function spawnCarMeshes(world, cars) {
  for (const mesh of world.cars) world.scene.remove(mesh);
  world.cars = [];
  for (const car of cars) {
    const mesh = createCarMesh(car.team, car.driver);
    car.mesh = mesh;
    world.scene.add(mesh);
    world.cars.push(mesh);
  }
}

export function setStartLights(world, count, go) {
  const gantry = world.trackRoot?.children.find((c) => c.userData?.lights);
  if (!gantry) return;
  gantry.userData.lights.forEach((lamp, i) => {
    const on = !go && i < count;
    lamp.material.color.set(go ? "#113311" : on ? "#ff2020" : "#330000");
    lamp.material.emissive.set(go ? "#22aa44" : on ? "#ff2020" : "#220000");
    lamp.material.emissiveIntensity = go || on ? 2.4 : 0.3;
  });
}

export function updateCamera(camera, car, mode, dt) {
  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  let desired;
  let look;
  if (mode === "cockpit") {
    desired = new THREE.Vector3(car.x - fx * 0.15, car.y + 1.12, car.z - fz * 0.15);
    look = new THREE.Vector3(car.x + fx * 22, car.y + 0.85, car.z + fz * 22);
    camera.position.copy(desired);
    camera.lookAt(look);
    camera.fov = 74;
    camera.updateProjectionMatrix();
    if (car.mesh) car.mesh.visible = false;
    return;
  }
  if (car.mesh) car.mesh.visible = true;
  if (mode === "tv") {
    desired = new THREE.Vector3(car.x - fx * 4 + 10, car.y + 8, car.z - fz * 4);
    look = new THREE.Vector3(car.x + fx * 10, car.y + 0.6, car.z + fz * 10);
  } else {
    const back = 12.4 + Math.min(2.6, car.speed * 0.016);
    desired = new THREE.Vector3(car.x - fx * back, car.y + 4.3, car.z - fz * back);
    look = new THREE.Vector3(car.x + fx * 18, car.y + 0.8, car.z + fz * 18);
  }
  if (camera.position.distanceTo(desired) > 22) camera.position.copy(desired);
  else camera.position.lerp(desired, 1 - Math.exp(-12 * dt));
  camera.lookAt(look);
  const targetFov = 66 + Math.min(10, car.speed * 0.08);
  camera.fov += (targetFov - camera.fov) * 0.08;
  camera.updateProjectionMatrix();
}

function disposeObject(obj) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  });
}
