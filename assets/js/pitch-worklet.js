/*
 * Transpozícia (zmena výšky tónu bez zmeny tempa) – AudioWorklet.
 * Dve čítacie hlavy idú po oneskorovacej linke inou rýchlosťou ako zápis a striedavo sa prelínajú
 * (Hannovo okno – súčet oboch váh je vždy 1). Jednoduché, s malým oneskorením (~35 ms), vhodné na ±12 poltónov.
 */
class PitchShift extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.win = Math.max(256, Math.round(sampleRate * 0.07));
    this.len = this.win * 2 + 4;
    this.buf = [new Float32Array(this.len), new Float32Array(this.len)];
    this.w = 0;
    this.ph = 0;
  }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0];
    if (!out || !out.length) return true;
    const n = out[0].length;
    const r = params.ratio[0];
    const N = this.win, L = this.len, inc = (1 - r) / N;
    const chs = out.length;
    for (let c = 0; c < chs; c++) {
      const src = inp && inp.length ? inp[Math.min(c, inp.length - 1)] : null;
      const buf = this.buf[c & 1], dst = out[c];
      let w = this.w, p = this.ph;
      for (let i = 0; i < n; i++) {
        buf[w] = src ? src[i] : 0;
        let y = 0;
        for (let k = 0; k < 2; k++) {
          let pk = p + k * 0.5; if (pk >= 1) pk -= 1;
          const d = pk * N + 1;
          let rp = w - d; if (rp < 0) rp += L;
          const i0 = Math.floor(rp), fr = rp - i0, i1 = i0 + 1 >= L ? 0 : i0 + 1;
          y += (buf[i0] + (buf[i1] - buf[i0]) * fr) * (0.5 - 0.5 * Math.cos(2 * Math.PI * pk));
        }
        dst[i] = y;
        w = w + 1 >= L ? 0 : w + 1;
        p += inc; p -= Math.floor(p);
      }
      if (c === chs - 1) { this.w = w; this.ph = p; }
    }
    return true;
  }
}
registerProcessor('pitch-shift', PitchShift);
