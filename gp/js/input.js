export function createInput() {
  const keys = new Set();
  const touch = { steer: 0, throttle: 0, brake: 0, drs: false, ers: false };
  let steerAxis = 0;

  function approachSteer(target) {
    const dt = 1 / 60;
    const reversing = target !== 0 && Math.sign(target) !== Math.sign(steerAxis) && steerAxis !== 0;
    const rate = target === 0 || reversing ? 7.2 : 3.4;
    if (steerAxis < target) steerAxis = Math.min(target, steerAxis + rate * dt);
    else steerAxis = Math.max(target, steerAxis - rate * dt);
    if (Math.abs(steerAxis) < 0.012 && target === 0) steerAxis = 0;
  }
  let shiftUp = false;
  let shiftDown = false;
  let pausePressed = false;
  let cameraPressed = false;
  let pitPressed = false;
  let resetPressed = false;

  const down = (e) => {
    keys.add(e.code);
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    if (e.code === "KeyE") shiftUp = true;
    if (e.code === "KeyQ") shiftDown = true;
    if (e.code === "Escape" || e.code === "KeyP") pausePressed = true;
    if (e.code === "KeyC") cameraPressed = true;
    if (e.code === "KeyB") pitPressed = true;
    if (e.code === "KeyR") resetPressed = true;
  };
  const up = (e) => keys.delete(e.code);
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);

  function bindTouch(root) {
    const setBtn = (id, on, off) => {
      const el = root.querySelector(id);
      if (!el) return;
      const start = (e) => { e.preventDefault(); on(); };
      const end = (e) => { e.preventDefault(); off(); };
      el.addEventListener("pointerdown", start);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointerleave", end);
      el.addEventListener("pointercancel", end);
    };
    setBtn("#touch-left", () => { touch.steer = -1; }, () => { if (touch.steer < 0) touch.steer = 0; });
    setBtn("#touch-right", () => { touch.steer = 1; }, () => { if (touch.steer > 0) touch.steer = 0; });
    setBtn("#touch-gas", () => { touch.throttle = 1; }, () => { touch.throttle = 0; });
    setBtn("#touch-brake", () => { touch.brake = 1; }, () => { touch.brake = 0; });
    setBtn("#touch-drs", () => { touch.drs = true; }, () => { touch.drs = false; });
    setBtn("#touch-ers", () => { touch.ers = true; }, () => { touch.ers = false; });
  }

  function gamepad() {
    const pads = navigator.getGamepads?.() ?? [];
    const gp = pads[0];
    if (!gp) return null;
    const steer = Math.abs(gp.axes[0]) > 0.08 ? gp.axes[0] : 0;
    const throttle = gp.buttons[7]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
    const brake = gp.buttons[6]?.value ?? (gp.buttons[1]?.pressed ? 1 : 0);
    return {
      steer,
      throttle,
      brake,
      drs: gp.buttons[2]?.pressed,
      ers: gp.buttons[3]?.pressed,
      shiftUp: gp.buttons[5]?.pressed,
      shiftDown: gp.buttons[4]?.pressed,
    };
  }

  return {
    bindTouch,
    sample() {
      const gp = gamepad();
      const steerKeys = (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) + (keys.has("ArrowLeft") || keys.has("KeyA") ? -1 : 0);
      const throttle = keys.has("ArrowUp") || keys.has("KeyW") ? 1 : 0;
      const brake = keys.has("ArrowDown") || keys.has("KeyS") ? 1 : 0;
      approachSteer(steerKeys || touch.steer);
      const padSteer = gp && Math.abs(gp.steer) > 0.08 ? gp.steer : 0;
      const state = {
        steer: padSteer || steerAxis,
        throttle: Math.max(gp?.throttle ?? 0, throttle, touch.throttle),
        brake: Math.max(gp?.brake ?? 0, brake, touch.brake),
        drs: keys.has("Space") || touch.drs || !!gp?.drs,
        ers: keys.has("ShiftLeft") || keys.has("ShiftRight") || touch.ers || !!gp?.ers,
        shiftUp: shiftUp || !!gp?.shiftUp,
        shiftDown: shiftDown || !!gp?.shiftDown,
      };
      shiftUp = false;
      shiftDown = false;
      return state;
    },
    consumePause() {
      const v = pausePressed;
      pausePressed = false;
      return v;
    },
    consumeCamera() {
      const v = cameraPressed;
      cameraPressed = false;
      return v;
    },
    consumePit() {
      const v = pitPressed;
      pitPressed = false;
      return v;
    },
    consumeReset() {
      const v = resetPressed;
      resetPressed = false;
      return v;
    },
  };
}
