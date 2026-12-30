import * as THREE from "three";

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: extras.metalness ?? 0.35,
    roughness: extras.roughness ?? 0.42,
    emissive: extras.emissive ?? 0x000000,
    emissiveIntensity: extras.emissiveIntensity ?? 0,
  });
}

function box(w, h, d, material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function wheel(radius, width, rubber, rim) {
  const group = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 18), rubber);
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, width + 0.02, 12), rim);
  hub.rotation.x = Math.PI / 2;
  group.add(tire, hub);
  group.userData.spin = tire;
  return group;
}

export function createCarMesh(team, driver) {
  const root = new THREE.Group();
  const body = mat(team.color, { metalness: 0.48, roughness: 0.32 });
  const accent = mat(team.accent, { metalness: 0.4, roughness: 0.35 });
  const carbon = mat("#141414", { metalness: 0.2, roughness: 0.55 });
  const dark = mat("#0c0c0c", { metalness: 0.15, roughness: 0.7 });
  const rubber = mat("#1a1a1a", { metalness: 0.05, roughness: 0.92 });
  const rim = mat("#cfd3d8", { metalness: 0.8, roughness: 0.25 });
  const visor = mat("#111820", { metalness: 0.7, roughness: 0.15 });
  const light = mat("#ff2a2a", { emissive: 0x550000, emissiveIntensity: 0.4, roughness: 0.3 });

  root.add(box(4.6, 0.12, 1.7, carbon, 0.1, 0.16, 0));
  root.add(box(1.5, 0.28, 0.55, body, 1.85, 0.34, 0));
  root.add(box(2.2, 0.38, 1.15, body, 0.15, 0.42, 0));
  root.add(box(1.3, 0.32, 1.55, body, -0.15, 0.4, 0));
  root.add(box(0.9, 0.42, 0.7, body, -1.15, 0.5, 0));
  root.add(box(0.55, 0.55, 0.42, body, -0.55, 0.78, 0));
  root.add(box(1.7, 0.08, 1.85, carbon, 2.35, 0.22, 0));
  root.add(box(0.08, 0.28, 1.9, accent, 2.55, 0.32, 0));
  root.add(box(0.7, 0.06, 0.18, carbon, 2.2, 0.18, 0.95));
  root.add(box(0.7, 0.06, 0.18, carbon, 2.2, 0.18, -0.95));

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.035, 8, 18, Math.PI), dark);
  halo.rotation.z = Math.PI / 2;
  halo.rotation.y = Math.PI / 2;
  halo.position.set(0.15, 0.78, 0);
  halo.castShadow = true;
  root.add(halo);
  root.add(box(0.08, 0.28, 0.08, dark, 0.42, 0.62, 0));

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), accent);
  helmet.position.set(0.05, 0.78, 0);
  helmet.castShadow = true;
  root.add(helmet);
  root.add(box(0.18, 0.08, 0.2, visor, 0.16, 0.78, 0));

  const rearWing = new THREE.Group();
  rearWing.add(box(0.18, 0.06, 1.35, carbon, 0, 0, 0));
  const flap = box(0.22, 0.05, 1.28, accent, 0.02, 0.12, 0);
  rearWing.add(flap);
  rearWing.add(box(0.08, 0.38, 0.06, carbon, 0, 0.08, 0.68));
  rearWing.add(box(0.08, 0.38, 0.06, carbon, 0, 0.08, -0.68));
  rearWing.position.set(-2.15, 0.78, 0);
  root.add(rearWing);

  const brakeLight = box(0.06, 0.08, 0.18, light, -2.28, 0.42, 0);
  root.add(brakeLight);

  const wheels = [];
  const positions = [
    [1.55, 0.36, 0.82, 0.33, 0.32],
    [1.55, 0.36, -0.82, 0.33, 0.32],
    [-1.45, 0.36, 0.86, 0.34, 0.4],
    [-1.45, 0.36, -0.86, 0.34, 0.4],
  ];
  for (const [x, y, z, r, w] of positions) {
    const wh = wheel(r, w, rubber, rim);
    wh.position.set(x, y, z);
    root.add(wh);
    wheels.push(wh);
  }

  const number = makeNumberSprite(driver.number, team.accent);
  number.position.set(0.2, 0.62, 0.58);
  root.add(number);

  root.userData = { wheels, flap, brakeLight, team, driver };
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return root;
}

function makeNumberSprite(num, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(0,0,0,0.0)";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = color;
  ctx.font = "bold 40px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(num), 32, 34);
  const tex = new THREE.CanvasTexture(canvas);
  const matSprite = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(matSprite);
  sprite.scale.set(0.45, 0.45, 0.45);
  return sprite;
}

export function syncCarMesh(car) {
  const mesh = car.mesh;
  if (!mesh) return;
  mesh.position.set(car.x, car.y, car.z);
  mesh.rotation.y = -car.heading;
  mesh.rotation.z = THREE.MathUtils.clamp(-car.yawRate * 0.08, -0.08, 0.08);
  const spin = car.speed * 0.18;
  for (const w of mesh.userData.wheels) {
    w.rotation.z -= spin;
  }
  mesh.userData.wheels[0].rotation.y = car.steer * 0.4;
  mesh.userData.wheels[1].rotation.y = car.steer * 0.4;
  mesh.userData.flap.rotation.z = car.drsOpen ? -0.45 : 0;
  mesh.userData.brakeLight.material.emissiveIntensity = car.brake > 0.1 ? 2.2 : 0.25;
}
