/* Zvukový engine (Web Audio): ekvalizér, VU meter a spektrálny analyzátor. */
(function () {
  'use strict';

  /** Predvolené frekvencie 10-pásmového parametrického ekvalizéra (každé pásmo sa dá posunúť). */
  const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

  const Engine = {
    audio: null, audioB: null, ctx: null, src: null, filters: [], analyser: null, anL: null, anR: null,
    rgA: null, fadeA: null, rgB: null, fadeB: null, pre: null,
    built: false,
    attach(audio, audioB) { this.audio = audio; this.audioB = audioB || null; },
    /** Plynulá zmena hlasitosti uzla (prelínanie, vyrovnanie hlasitosti). */
    ramp(node, value, seconds, from) {
      if (!node || !this.ctx) return false;
      const g = node.gain, t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(typeof from === 'number' ? from : g.value, t);
      if (seconds > 0) g.linearRampToValueAtTime(value, t + seconds); else g.setValueAtTime(value, t);
      return true;
    },
    supported() { return !!(window.AudioContext || window.webkitAudioContext); },
    /** Vytvorí audio graf (len raz – prvok audio potom ide cez Web Audio). */
    ensure() {
      if (!this.built) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC || !this.audio) return false;
        this.ctx = new AC();
        this.src = this.ctx.createMediaElementSource(this.audio);
        // hlavný prvok: vyrovnanie hlasitosti (ReplayGain) -> prelínanie -> ekvalizér
        this.rgA = this.ctx.createGain(); this.fadeA = this.ctx.createGain();
        this.src.connect(this.rgA); this.rgA.connect(this.fadeA);
        // predzosilnenie ekvalizéra (aby zosilnené pásma neskresľovali)
        this.pre = this.ctx.createGain();
        // vstup pred ekvalizérom – sem sa vkladá karaoke (potlačenie spevu)
        this.kIn = this.ctx.createGain();
        this.fadeA.connect(this.kIn); this.kIn.connect(this.pre);
        let node = this.pre;
        this.filters = EQ_BANDS.map((f, i) => {
          const b = this.ctx.createBiquadFilter();
          b.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
          b.frequency.value = f; b.Q.value = 1; b.gain.value = 0;
          node.connect(b); node = b; return b;
        });
        // druhý prvok dohráva koniec predchádzajúcej skladby pri prelínaní
        if (this.audioB) {
          try {
            const srcB = this.ctx.createMediaElementSource(this.audioB);
            this.rgB = this.ctx.createGain(); this.fadeB = this.ctx.createGain();
            srcB.connect(this.rgB); this.rgB.connect(this.fadeB); this.fadeB.connect(this.kIn);
          } catch (e) { this.rgB = this.fadeB = null; }
        }
        // hlavná hlasitosť pre plynulé stíšenie (fade-out) a budík – za ekvalizérom
        this.mst = this.ctx.createGain();
        node.connect(this.mst); node = this.mst;
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 4096;
        node.connect(this.analyser);
        // výstup do reproduktorov – pri prehrávaní cez Chromecast/AirPlay sa stíši, vizualizácia beží ďalej
        this.out = this.ctx.createGain();
        this.analyser.connect(this.out);
        this.out.connect(this.ctx.destination);
        // mono nahrávky rozšírime na 2 kanály, aby VU meter ukazoval L aj P
        const up = this.ctx.createGain();
        up.channelCount = 2; up.channelCountMode = 'explicit'; up.channelInterpretation = 'speakers';
        node.connect(up);
        const split = this.ctx.createChannelSplitter(2);
        up.connect(split);
        this.anL = this.ctx.createAnalyser(); this.anR = this.ctx.createAnalyser();
        this.anL.fftSize = this.anR.fftSize = 2048;
        split.connect(this.anL, 0); split.connect(this.anR, 1);
        this.built = true;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      if (!this.ctx.onstatechange) {
        // Bluetooth sa odpojil/pripojil, telefonát, systém uspal zvuk: kým hudba hrá, zvukový graf musí bežať
        this.ctx.onstatechange = () => { if (this.ctx.state !== 'running' && this.ctx.state !== 'closed' && this.audio && !this.audio.paused) setTimeout(() => this.wake(), 250); };
      }
      return true;
    },
    /** Prebudí zvukový graf (po zmene výstupu, uspatí systémom…). Bez neho by prvok audio „hral“ potichu. */
    wake() {
      if (!this.built || !this.ctx || this.ctx.state === 'running' || this.ctx.state === 'closed') return Promise.resolve();
      return this.ctx.resume().catch(() => {});
    },
    semis: 0, pitchNode: null, pitchLoading: null,
    /**
     * Transpozícia o poltóny bez zmeny tempa (AudioWorklet – posuvná oneskorovacia linka s prelínaním).
     * 0 = obíde sa úplne (žiadne oneskorenie ani zmena zvuku).
     */
    async pitch(semis) {
      if (!this.ensure()) return false;
      semis = Math.max(-12, Math.min(12, +semis || 0));
      this.semis = semis;
      if (semis && !this.pitchNode) {
        if (!this.ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
        if (!this.pitchLoading) this.pitchLoading = this.ctx.audioWorklet.addModule((window.Player ? window.Player.BASE : '') + 'assets/js/pitch-worklet.js');
        try { await this.pitchLoading; } catch (e) { this.pitchLoading = null; return false; }
        if (!this.pitchNode) this.pitchNode = new AudioWorkletNode(this.ctx, 'pitch-shift', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      }
      if (this.semis !== semis) return true; // medzitým sa zmenilo
      const first = this.filters[0];
      try { this.pre.disconnect(); } catch (e) { /* ignore */ }
      if (this.pitchNode) { try { this.pitchNode.disconnect(); } catch (e) { /* ignore */ } }
      if (semis && this.pitchNode) {
        this.pitchNode.parameters.get('ratio').setValueAtTime(Math.pow(2, semis / 12), this.ctx.currentTime);
        this.pre.connect(this.pitchNode); this.pitchNode.connect(first);
      } else this.pre.connect(first);
      return true;
    },
    karaokeOn: false,
    /**
     * Karaoke: spev býva v strede (rovnako v ľavom aj pravom kanáli), takže rozdiel L − P ho potlačí.
     * Basy (tiež v strede) sa vrátia cez dolnopriepustný filter, aby hudba neostala „prázdna“.
     */
    karaoke(on, strength = 1) {
      if (!this.ensure()) return false;
      const c = this.ctx;
      if (!this.kara) {
        const split = c.createChannelSplitter(2), l = c.createGain(), r = c.createGain(), diff = c.createGain();
        r.gain.value = -1;
        split.connect(l, 0); split.connect(r, 1); l.connect(diff); r.connect(diff);
        diff.channelCount = 1; diff.channelCountMode = 'explicit';
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 160;
        diff.connect(hp);
        const lp1 = c.createBiquadFilter(), lp2 = c.createBiquadFilter(); lp1.type = lp2.type = 'lowpass'; lp1.frequency.value = lp2.frequency.value = 160;
        lp1.connect(lp2);
        const wet = c.createGain(), dry = c.createGain(), out = c.createGain();
        hp.connect(wet); lp2.connect(out); wet.connect(out);
        this.kara = { split, lp1, wet, dry, out };
      }
      const k = this.kara;
      try { this.kIn.disconnect(); } catch (e) { /* ignore */ }
      try { k.out.disconnect(); } catch (e) { /* ignore */ }
      if (on) {
        k.wet.gain.value = 1;
        this.kIn.connect(k.split); this.kIn.connect(k.lp1);
        // „sila“ < 1 primieša trochu pôvodného zvuku (spev tichší, nie úplne preč)
        if (strength < 1) { k.dry.gain.value = 1 - strength; this.kIn.connect(k.dry); k.dry.connect(this.pre); }
        k.out.connect(this.pre);
      } else {
        try { k.dry.disconnect(); } catch (e) { /* ignore */ }
        this.kIn.connect(this.pre);
      }
      this.karaokeOn = !!on;
      return true;
    }
  };

  // ------------------------------------------------------------------ farby
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  const SCHEMES = {
    accent: { name: 'Farba aplikácie', stops: () => [[0, cssVar('--pl-accent', '#7c5cff')], [1, cssVar('--pl-accent-2', '#22d3ee')]] },
    classic: { name: 'Klasická (zelená–červená)', stops: () => [[0, '#22c55e'], [0.6, '#a3e635'], [0.78, '#facc15'], [0.92, '#ef4444'], [1, '#ef4444']] },
    rainbow: { name: 'Dúha', rainbow: true },
    fire: { name: 'Oheň', stops: () => [[0, '#b91c1c'], [0.45, '#f97316'], [0.8, '#facc15'], [1, '#fef9c3']] },
    ice: { name: 'Ľad', stops: () => [[0, '#1d4ed8'], [0.5, '#06b6d4'], [1, '#e0f2fe']] },
    neon: { name: 'Neón', stops: () => [[0, '#7c3aed'], [0.5, '#ec4899'], [1, '#fde047']] },
    mono: { name: 'Jednofarebná', stops: () => [[0, cssVar('--pl-accent', '#7c5cff')], [1, cssVar('--pl-accent', '#7c5cff')]] },
    white: { name: 'Biela / čierna', stops: () => { const c = document.documentElement.getAttribute('data-bs-theme') === 'light' ? '#1d1f27' : '#f1f3f7'; return [[0, c], [1, c]]; } }
  };
  function gradient(g, scheme, x0, y0, x1, y1) {
    const sc = SCHEMES[scheme] || SCHEMES.accent;
    if (sc.rainbow) return null;
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    sc.stops().forEach(([o, c]) => gr.addColorStop(o, c));
    return gr;
  }
  const rainbow = (t, a = 1) => `hsla(${Math.round(t * 300)}, 90%, 58%, ${a})`;

  // ------------------------------------------------------------------ dáta
  let freqBuf = null, timeBuf = null, timeL = null, timeR = null;

  function spectrum(cfg, n) {
    const an = Engine.analyser;
    const want = n > 64 ? 8192 : 4096;
    if (an.fftSize !== want) an.fftSize = want;
    an.smoothingTimeConstant = Math.min(0.95, Math.max(0, cfg.smooth));
    an.maxDecibels = -10 - (cfg.sens - 50) * 0.3;
    an.minDecibels = an.maxDecibels - 75;
    if (!freqBuf || freqBuf.length !== an.frequencyBinCount) freqBuf = new Uint8Array(an.frequencyBinCount);
    an.getByteFrequencyData(freqBuf);
    const rate = Engine.ctx.sampleRate, bins = freqBuf.length, out = new Array(n);
    const fMin = 30, fMax = Math.min(18000, rate / 2);
    for (let i = 0; i < n; i++) {
      let f0, f1;
      if (cfg.scale === 'linear') { f0 = fMin + (fMax - fMin) * i / n; f1 = fMin + (fMax - fMin) * (i + 1) / n; }
      else { f0 = fMin * Math.pow(fMax / fMin, i / n); f1 = fMin * Math.pow(fMax / fMin, (i + 1) / n); }
      let b0 = Math.floor(f0 / (rate / 2) * bins), b1 = Math.max(b0 + 1, Math.ceil(f1 / (rate / 2) * bins));
      let m = 0;
      for (let b = b0; b < b1 && b < bins; b++) if (freqBuf[b] > m) m = freqBuf[b];
      out[i] = m / 255;
    }
    return out;
  }

  function waveform() {
    const an = Engine.analyser;
    if (!timeBuf || timeBuf.length !== an.fftSize) timeBuf = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(timeBuf);
    return timeBuf;
  }

  function channelLevel(an, which) {
    let buf = which === 'L' ? timeL : timeR;
    if (!buf || buf.length !== an.fftSize) { buf = new Float32Array(an.fftSize); if (which === 'L') timeL = buf; else timeR = buf; }
    if (an.getFloatTimeDomainData) an.getFloatTimeDomainData(buf);
    else { const b = new Uint8Array(an.fftSize); an.getByteTimeDomainData(b); for (let i = 0; i < b.length; i++) buf[i] = (b[i] - 128) / 128; }
    let sum = 0, peak = 0;
    for (let i = 0; i < buf.length; i++) { const v = buf[i]; sum += v * v; const a = Math.abs(v); if (a > peak) peak = a; }
    const rms = Math.sqrt(sum / buf.length);
    return { rms, peak };
  }

  // ------------------------------------------------------------------ kreslenie
  function fit(c) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return { g: c.getContext('2d'), w, h, dpr };
  }

  const dbNorm = (lin, range = 48) => { const db = lin > 0 ? 20 * Math.log10(lin) : -100; return Math.max(0, Math.min(1, (db + range) / range)); };

  /** Stav VU metra pre každý canvas (balistika: rýchly nábeh, pomalý pokles, držanie špičky). */
  function vuState(c) {
    if (!c._vu) c._vu = { l: 0, r: 0, pl: 0, pr: 0, hl: 0, hr: 0 };
    return c._vu;
  }

  function updateVu(c, active) {
    const s = vuState(c);
    let l = 0, r = 0, pl = 0, pr = 0;
    if (active && Engine.built) {
      const L = channelLevel(Engine.anL, 'L'), R = channelLevel(Engine.anR, 'R');
      l = dbNorm(L.rms * 1.41); r = dbNorm(R.rms * 1.41); pl = dbNorm(L.peak); pr = dbNorm(R.peak);
    }
    const now = performance.now();
    s.l = l > s.l ? s.l + (l - s.l) * 0.6 : Math.max(l, s.l - 0.02);
    s.r = r > s.r ? s.r + (r - s.r) * 0.6 : Math.max(r, s.r - 0.02);
    if (pl >= s.pl) { s.pl = pl; s.hl = now; } else if (now - s.hl > 900) s.pl = Math.max(0, s.pl - 0.012);
    if (pr >= s.pr) { s.pr = pr; s.hr = now; } else if (now - s.hr > 900) s.pr = Math.max(0, s.pr - 0.012);
    return s.l > 0.001 || s.r > 0.001 || s.pl > 0.001 || s.pr > 0.001;
  }

  function drawVu(c, style, scheme) {
    const { g, w, h, dpr } = fit(c);
    const s = vuState(c);
    g.clearRect(0, 0, w, h);
    const fg = cssVar('--bs-secondary-color', '#888');
    const vertical = (c.dataset.orient === 'v' && style !== 'needle') || h > w * 1.15;
    if (style === 'needle') return drawNeedles(g, w, h, dpr, s, scheme, fg, vertical);
    if (vertical) return drawVuVertical(g, w, h, dpr, s, style, scheme, fg);
    const label = w > 160 * dpr;
    const lx = label ? 14 * dpr : 0;
    const gap = Math.max(2, 3 * dpr), rowH = (h - gap) / 2;
    const segW = 5 * dpr, segGap = 2 * dpr;
    [[s.l, s.pl, 'L'], [s.r, s.pr, 'P']].forEach(([v, p, name], k) => {
      const y = k * (rowH + gap), W = w - lx;
      if (label) { g.fillStyle = fg; g.font = `${Math.round(Math.min(rowH, 11 * dpr))}px system-ui, sans-serif`; g.textBaseline = 'middle'; g.fillText(name, 0, y + rowH / 2); }
      g.fillStyle = 'rgba(127,127,127,.18)';
      g.fillRect(lx, y, W, rowH);
      const gr = gradient(g, scheme === 'accent' ? 'classic' : scheme, lx, 0, lx + W, 0);
      if (style === 'led') {
        const n = Math.floor(W / (segW + segGap));
        for (let i = 0; i < n; i++) {
          const t = i / n;
          if (t > v) break;
          g.fillStyle = gr || rainbow(t);
          g.fillRect(lx + i * (segW + segGap), y, segW, rowH);
        }
      } else {
        g.fillStyle = gr || rainbow(v);
        g.fillRect(lx, y, W * v, rowH);
      }
      if (p > 0.01) { g.fillStyle = p > 0.97 ? '#ef4444' : (gr || '#fff'); g.fillRect(lx + W * p - 2 * dpr, y, 2 * dpr, rowH); }
    });
  }

  /** Zvislý VU meter: dva stĺpce (L a P), uprostred stupnica v dB, dole popisky. */
  function drawVuVertical(g, w, h, dpr, s, style, scheme, fg) {
    const labelH = h > 70 * dpr ? 14 * dpr : 0;
    const scaleW = w > 40 * dpr ? Math.min(24 * dpr, w * 0.34) : 0;
    const gap = scaleW ? 0 : Math.max(2, 3 * dpr);
    const colW = (w - scaleW - gap) / 2;
    const H = h - labelH;
    const segH = Math.max(2, (H > 120 * dpr ? 4 : 3) * dpr), segGap = Math.max(1, 2 * dpr);
    const gr = gradient(g, scheme === 'accent' ? 'classic' : scheme, 0, H, 0, 0);
    const n = Math.max(4, Math.floor((H + segGap) / (segH + segGap)));
    [[s.l, s.pl, 'L'], [s.r, s.pr, 'P']].forEach(([v, p, name], k) => {
      const x = k ? colW + scaleW + gap : 0;
      if (style === 'led') {
        for (let i = 0; i < n; i++) {
          const t = (i + 1) / n, y = H - (i + 1) * (segH + segGap) + segGap;
          g.globalAlpha = t <= v + 0.5 / n ? 1 : 0.13;
          g.fillStyle = gr || rainbow(t);
          if (g.globalAlpha < 1 && !gr) g.fillStyle = 'rgba(127,127,127,1)';
          g.fillRect(x, y, colW, segH);
        }
        g.globalAlpha = 1;
      } else {
        g.fillStyle = 'rgba(127,127,127,.16)';
        g.fillRect(x, 0, colW, H);
        g.fillStyle = gr || rainbow(v);
        const r = Math.min(colW / 2, 3 * dpr), bh = H * v;
        if (bh > 0.5) { g.beginPath(); if (g.roundRect) g.roundRect(x, H - bh, colW, bh, [r, r, 0, 0]); else g.rect(x, H - bh, colW, bh); g.fill(); }
      }
      if (p > 0.01) { g.fillStyle = p > 0.97 ? '#ef4444' : cssVar('--bs-body-color', '#fff'); g.fillRect(x, H - H * p - dpr, colW, 2 * dpr); }
      if (labelH) { g.fillStyle = fg; g.font = `600 ${Math.round(10 * dpr)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(name, x + colW / 2, h); }
    });
    if (scaleW) {
      const big = H > 80 * dpr;
      g.fillStyle = fg; g.strokeStyle = fg; g.lineWidth = Math.max(1, dpr * 0.8);
      g.font = `${Math.round(8.5 * dpr)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      [0, -6, -12, -20, -30, -40].forEach(db => {
        const y = H - H * ((db + 48) / 48);
        if (big) g.fillText(db === 0 ? '0' : String(-db), colW + scaleW / 2, Math.max(5 * dpr, y));
        else { g.beginPath(); g.moveTo(colW + scaleW * 0.3, y); g.lineTo(colW + scaleW * 0.7, y); g.stroke(); }
      });
      if (labelH) { g.font = `${Math.round(8 * dpr)}px system-ui, sans-serif`; g.textBaseline = 'bottom'; g.fillText('dB', colW + scaleW / 2, h); }
    }
    g.textAlign = 'start'; g.textBaseline = 'alphabetic';
  }

  function drawNeedles(g, w, h, dpr, s, scheme, fg, vertical) {
    [[s.l, s.pl, 'L'], [s.r, s.pr, 'P']].forEach(([v, p, name], k) => {
      const cw = vertical ? w : w / 2, ch = vertical ? h / 2 : h, ox = vertical ? 0 : cw * k, oy = vertical ? ch * k : 0;
      const cx = ox + cw / 2, cy = oy + ch * 0.92, R = Math.min(cw * 0.46, ch * 0.82);
      const a0 = Math.PI * 1.2, a1 = Math.PI * 1.8;
      g.lineWidth = Math.max(1, 2 * dpr);
      g.strokeStyle = 'rgba(127,127,127,.35)';
      g.beginPath(); g.arc(cx, cy, R, a0, a1); g.stroke();
      g.strokeStyle = '#ef4444';
      g.beginPath(); g.arc(cx, cy, R, a0 + (a1 - a0) * 0.85, a1); g.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = a0 + (a1 - a0) * i / 10;
        g.strokeStyle = i >= 9 ? '#ef4444' : fg;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.88, cy + Math.sin(a) * R * 0.88); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
      }
      const a = a0 + (a1 - a0) * v;
      g.strokeStyle = SCHEMES[scheme] && !SCHEMES[scheme].rainbow ? SCHEMES[scheme].stops().slice(-1)[0][1] : cssVar('--pl-accent', '#7c5cff');
      if (scheme === 'accent' || scheme === 'classic') g.strokeStyle = cssVar('--bs-body-color', '#fff');
      g.lineWidth = Math.max(1.5, 2.5 * dpr);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R * 1.02, cy + Math.sin(a) * R * 1.02); g.stroke();
      g.fillStyle = fg; g.beginPath(); g.arc(cx, cy, 3 * dpr, 0, Math.PI * 2); g.fill();
      if (R > 30 * dpr) { g.font = `${Math.round(10 * dpr)}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText(name, cx, cy - R * 0.4); g.textAlign = 'start'; }
      if (p > 0.97) { g.fillStyle = '#ef4444'; g.beginPath(); g.arc(cx + R * 0.7, cy - R * 0.75, 3 * dpr, 0, Math.PI * 2); g.fill(); }
    });
  }

  function drawSpectrum(c, cfg, active) {
    const { g, w, h, dpr } = fit(c);
    g.clearRect(0, 0, w, h);
    const n = Math.max(8, Math.min(256, cfg.bars | 0));
    if (!c._sp || c._sp.length !== n) { c._sp = new Array(n).fill(0); c._pk = new Array(n).fill(0); }
    let vals;
    if (active && Engine.built) vals = spectrum(cfg, n);
    else vals = c._sp.map(v => Math.max(0, v - 0.04));
    c._sp = vals;
    const peaks = c._pk;
    for (let i = 0; i < n; i++) peaks[i] = vals[i] >= peaks[i] ? vals[i] : Math.max(0, peaks[i] - 0.008);
    const gr = gradient(g, cfg.colors, 0, h, 0, 0);
    const gap = cfg.gap ? Math.max(1, Math.round(cfg.gap * dpr)) : 0;

    if (cfg.style === 'wave') {
      const wv = active && Engine.built ? waveform() : null;
      g.lineWidth = Math.max(1.5, 2 * dpr);
      g.strokeStyle = gradient(g, cfg.colors, 0, 0, w, 0) || rainbow(0.5);
      g.beginPath();
      const len = wv ? wv.length : 2;
      for (let i = 0; i < len; i++) {
        const x = i / (len - 1) * w, y = wv ? (wv[i] / 255) * h : h / 2;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      return vals.some(v => v > 0.001);
    }

    if (cfg.style === 'circle') {
      const cx = w / 2, cy = h / 2, r0 = Math.min(w, h) * 0.22, rMax = Math.min(w, h) * 0.48 - r0;
      g.lineWidth = Math.max(1, (2 * Math.PI * r0 / n) * 0.6);
      g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + i / n * Math.PI * 2, v = vals[i];
        g.strokeStyle = gr ? (SCHEMES[cfg.colors].stops().map(s => s[1])[Math.min(SCHEMES[cfg.colors].stops().length - 1, Math.floor(v * SCHEMES[cfg.colors].stops().length))]) : rainbow(i / n);
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * (r0 + 2 + v * rMax), cy + Math.sin(a) * (r0 + 2 + v * rMax)); g.stroke();
      }
      g.strokeStyle = 'rgba(127,127,127,.35)'; g.lineWidth = dpr;
      g.beginPath(); g.arc(cx, cy, r0 - 3 * dpr, 0, Math.PI * 2); g.stroke();
      return vals.some(v => v > 0.001);
    }

    if (cfg.style === 'line' || cfg.style === 'area') {
      g.beginPath();
      const pts = vals.map((v, i) => [i / (n - 1) * w, h - v * h * 0.96]);
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        g.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      }
      g.lineTo(w, pts[pts.length - 1][1]);
      if (cfg.style === 'area') {
        g.lineTo(w, h); g.lineTo(0, h); g.closePath();
        g.globalAlpha = 0.85; g.fillStyle = gr || gradient(g, 'neon', 0, h, 0, 0); g.fill(); g.globalAlpha = 1;
      } else {
        g.lineWidth = Math.max(1.5, 2.5 * dpr); g.strokeStyle = gradient(g, cfg.colors, 0, 0, w, 0) || gradient(g, 'neon', 0, 0, w, 0); g.stroke();
      }
      return vals.some(v => v > 0.001);
    }

    // stĺpce: bars, led, mirror
    const bw = (w - gap * (n - 1)) / n;
    const mirror = cfg.style === 'mirror';
    const segH = Math.max(3, 4 * dpr), segGap = Math.max(1, 2 * dpr);
    for (let i = 0; i < n; i++) {
      const v = vals[i], x = i * (bw + gap);
      const fill = gr || rainbow(i / n);
      g.fillStyle = fill;
      if (mirror) {
        const bh = v * h * 0.98;
        g.fillRect(x, (h - bh) / 2, bw, bh);
        if (cfg.peaks && peaks[i] > 0.01) { const ph = peaks[i] * h * 0.98; g.fillRect(x, (h - ph) / 2 - 2 * dpr, bw, 2 * dpr); g.fillRect(x, (h + ph) / 2, bw, 2 * dpr); }
      } else if (cfg.style === 'led') {
        const segs = Math.floor(v * h / (segH + segGap));
        for (let k = 0; k < segs; k++) g.fillRect(x, h - (k + 1) * (segH + segGap) + segGap, bw, segH);
        if (cfg.peaks && peaks[i] > 0.01) { const k = Math.floor(peaks[i] * h / (segH + segGap)); g.fillRect(x, h - (k + 1) * (segH + segGap) + segGap, bw, segH); }
      } else {
        const bh = v * h;
        const r = Math.min(bw / 2, 3 * dpr);
        if (bh > 0.5) {
          g.beginPath();
          if (g.roundRect) g.roundRect(x, h - bh, bw, bh, [r, r, 0, 0]); else g.rect(x, h - bh, bw, bh);
          g.fill();
        }
        if (cfg.peaks && peaks[i] > 0.01) g.fillRect(x, h - peaks[i] * h - 3 * dpr, bw, 2 * dpr);
      }
    }
    return vals.some(v => v > 0.001) || peaks.some(v => v > 0.001);
  }

  // ------------------------------------------------------------------ slučka
  let raf = 0, getCfg = () => ({}), isPlaying = () => false;
  function frame() {
    raf = 0;
    const playing = isPlaying();
    const cfg = getCfg();
    let alive = false;
    document.querySelectorAll('canvas[data-vis]').forEach(c => {
      if (!c.offsetParent && c.getClientRects().length === 0) return;
      if (c.dataset.vis === 'vu') {
        if (cfg.vu === 'off') return;
        alive = updateVu(c, playing) || alive;
        drawVu(c, cfg.vu, cfg.vuColors);
      } else {
        const sc = Object.assign({}, cfg.an, c.dataset.bars ? { bars: +c.dataset.bars } : {});
        alive = drawSpectrum(c, sc, playing) || alive;
      }
    });
    if (playing || alive) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  window.PlayerAudio = {
    Engine, EQ_BANDS, SCHEMES, kick,
    configure(cfgFn, playingFn) { getCfg = cfgFn; isPlaying = playingFn; }
  };
})();
