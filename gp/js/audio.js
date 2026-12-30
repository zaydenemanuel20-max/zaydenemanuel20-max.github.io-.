export function createAudio() {
  let ctx = null;
  let engine = null;
  let engineGain = null;
  let filter = null;
  let wind = null;
  let windGain = null;
  let started = false;
  let volume = 0.7;

  function ensure() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    engine = ctx.createOscillator();
    engine.type = "sawtooth";
    filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 800;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engine.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engine.start();

    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    wind = ctx.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 900;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ctx.destination);
    wind.start();
  }

  return {
    async start() {
      ensure();
      if (ctx.state === "suspended") await ctx.resume();
      started = true;
    },
    setVolume(v) {
      volume = v;
    },
    update(car, racing) {
      if (!started || !ctx) return;
      const rpm = car?.rpm ?? 4000;
      const speed = car?.speed ?? 0;
      engine.frequency.setTargetAtTime(70 + rpm * 0.018, ctx.currentTime, 0.03);
      filter.frequency.setTargetAtTime(400 + rpm * 0.12, ctx.currentTime, 0.04);
      const eg = racing ? (0.03 + (car?.throttle ?? 0) * 0.07 + speed * 0.0004) * volume : 0;
      engineGain.gain.setTargetAtTime(eg, ctx.currentTime, 0.05);
      windGain.gain.setTargetAtTime(racing ? Math.min(0.08, speed * 0.0011) * volume : 0, ctx.currentTime, 0.08);
    },
    beep(freq = 880, dur = 0.12) {
      if (!started || !ctx) return;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = freq;
      g.gain.value = 0.05 * volume;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.stop(ctx.currentTime + dur);
    },
  };
}
