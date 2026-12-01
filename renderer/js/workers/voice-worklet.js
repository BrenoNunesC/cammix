// Processadores de voz do CamMix (rodam na thread de áudio, sem travar a interface)

// Mudança de tom por linha de atraso com duas leituras cruzadas + afinação automática opcional
class PitchProcessor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = o.processorOptions || {};
    this.N = 1 << 15; this.buf = new Float32Array(this.N); this.w = 0;
    this.phase = 0;
    this.set(p);
    this.tuneRatio = 1; this.vibPh = 0;
    // análise de tom (afinação automática)
    this.an = new Float32Array(2048); this.anW = 0; this.anCount = 0; this.x = new Float32Array(1024); this.d = new Float32Array(512);
    this.port.onmessage = e => this.set(e.data);
  }
  set(p) {
    this.semi = p.semi ?? this.semi ?? 0;
    this.win = Math.max(256, Math.round((p.win ?? this.winMs ?? 45) * sampleRate / 1000)); this.winMs = p.win ?? this.winMs ?? 45;
    this.tune = p.tune ?? this.tune ?? false;
    this.key = p.key ?? this.key ?? 0;
    this.scale = p.scale ?? this.scale ?? 'chromatic';
    this.speed = p.speed ?? this.speed ?? .6;
    this.fix = p.fix ?? this.fix ?? -1;
    this.vibRate = p.vibRate ?? this.vibRate ?? 0;
    this.vibDepth = p.vibDepth ?? this.vibDepth ?? 0;
  }
  detect() {
    // autocorrelação normalizada (YIN simplificado) em 2:1
    const a = this.an, n = a.length, W = this.anW, half = 512;
    const x = this.x;
    for (let i = 0; i < half * 2; i++) { const k = (W - half * 4 + i * 2 + n * 4) % n; x[i] = a[k]; }
    const sr = sampleRate / 2, minLag = Math.floor(sr / 1000), maxLag = Math.min(half - 1, Math.floor(sr / 70));
    let energy = 0; for (let i = 0; i < half; i++) energy += x[i] * x[i];
    if (energy < 1e-4) return 0;
    let best = -1, bestV = 1, run = 0;
    const d = this.d;
    for (let lag = 1; lag <= maxLag; lag++) {
      let s = 0; for (let i = 0; i < half; i++) { const v = x[i] - x[i + lag]; s += v * v; }
      run += s; d[lag] = run ? s * lag / run : 1;
      if (lag >= minLag && d[lag] < .15 && d[lag] < bestV) { bestV = d[lag]; best = lag; }
      else if (best > 0 && d[lag] > bestV) break;
    }
    return best > 0 ? sr / best : 0;
  }
  target(midi) {
    if (this.fix >= 0) { // nota fixa (voz robótica monótona): oitava mais próxima
      let t = this.fix; while (t < midi - 6) t += 12; while (t > midi + 6) t -= 12; return t;
    }
    const SC = { chromatic: [0,1,2,3,4,5,6,7,8,9,10,11], major: [0,2,4,5,7,9,11], minor: [0,2,3,5,7,8,10], penta: [0,3,5,7,10] }[this.scale] || [0,1,2,3,4,5,6,7,8,9,10,11];
    let best = midi, bd = 99;
    const base = Math.floor(midi);
    for (let o = base - 2; o <= base + 2; o++) {
      const pc = ((o - this.key) % 12 + 12) % 12;
      if (SC.includes(pc) && Math.abs(o - midi) < bd) { bd = Math.abs(o - midi); best = o; }
    }
    return best;
  }
  process(inputs, outputs) {
    const inp = inputs[0][0], out = outputs[0][0];
    if (!out) return true;
    const N = this.N, buf = this.buf, W = this.win;
    const n = out.length;
    if (this.tune || this.fix >= 0) {
      for (let i = 0; i < n; i++) { this.an[this.anW] = inp ? inp[i] : 0; this.anW = (this.anW + 1) % this.an.length; }
      this.anCount += n;
      if (this.anCount >= 512) {
        this.anCount = 0;
        const f = this.detect();
        if (f > 0) {
          const midi = 69 + 12 * Math.log2(f / 440), t = this.target(midi);
          const want = Math.pow(2, (t - midi) / 12);
          this.tuneRatio += (want - this.tuneRatio) * Math.min(1, .15 + this.speed * .85);
        } else this.tuneRatio += (1 - this.tuneRatio) * .1;
      }
    } else this.tuneRatio = 1;
    for (let i = 0; i < n; i++) {
      buf[this.w] = inp ? inp[i] : 0;
      let semi = this.semi;
      if (this.vibDepth) { this.vibPh += this.vibRate / sampleRate; if (this.vibPh > 1) this.vibPh -= 1; semi += Math.sin(this.vibPh * 6.283185) * this.vibDepth; }
      const ratio = Math.pow(2, semi / 12) * this.tuneRatio;
      if (ratio === 1 && !this.tune) { out[i] = buf[this.w]; this.w = (this.w + 1) & (N - 1); continue; }
      this.phase += (1 - ratio) / W;
      this.phase -= Math.floor(this.phase);
      let s = 0;
      for (let k = 0; k < 2; k++) {
        const ph = (this.phase + k * .5) % 1;
        const d = ph * W + 2, r = this.w - d;
        const ri = Math.floor(r), fr = r - ri;
        const a = buf[(ri + N) & (N - 1)], b = buf[(ri + 1 + N) & (N - 1)];
        s += (a + (b - a) * fr) * (.5 - .5 * Math.cos(ph * 6.283185));
      }
      out[i] = s;
      this.w = (this.w + 1) & (N - 1);
    }
    return true;
  }
}
registerProcessor('cm-pitch', PitchProcessor);

// Redução de bits e de taxa (voz de videogame antigo)
class CrushProcessor extends AudioWorkletProcessor {
  constructor(o) { super(); const p = o.processorOptions || {}; this.bits = p.bits ?? 6; this.down = p.down ?? 4; this.h = 0; this.c = 0; this.port.onmessage = e => { if (e.data.bits != null) this.bits = e.data.bits; if (e.data.down != null) this.down = e.data.down; }; }
  process(inputs, outputs) {
    const inp = inputs[0][0], out = outputs[0][0]; if (!out) return true;
    const q = Math.pow(2, this.bits - 1), dn = Math.max(1, Math.round(this.down));
    for (let i = 0; i < out.length; i++) {
      if (this.c++ % dn === 0) this.h = Math.round((inp ? inp[i] : 0) * q) / q;
      out[i] = this.h;
    }
    return true;
  }
}
registerProcessor('cm-crush', CrushProcessor);

// Portão de ruído: corta o chiado quando você não está falando
class GateProcessor extends AudioWorkletProcessor {
  constructor(o) { super(); const p = o.processorOptions || {}; this.thr = Math.pow(10, (p.thr ?? -50) / 20); this.env = 0; this.g = 0; this.hold = 0; this.port.onmessage = e => { if (e.data.thr != null) this.thr = Math.pow(10, e.data.thr / 20); }; }
  process(inputs, outputs) {
    const inp = inputs[0][0], out = outputs[0][0]; if (!out) return true;
    const att = 1 - Math.exp(-1 / (sampleRate * .002)), rel = 1 - Math.exp(-1 / (sampleRate * .12));
    for (let i = 0; i < out.length; i++) {
      const x = inp ? inp[i] : 0, a = Math.abs(x);
      this.env += (a - this.env) * (a > this.env ? att : rel);
      if (this.env > this.thr) this.hold = sampleRate * .15; else if (this.hold > 0) this.hold--;
      const want = this.hold > 0 ? 1 : 0;
      this.g += (want - this.g) * (want ? .01 : .0006);
      out[i] = x * this.g;
    }
    return true;
  }
}
registerProcessor('cm-gate', GateProcessor);
