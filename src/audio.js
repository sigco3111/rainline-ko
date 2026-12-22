// 全部即時合成：引擎（四缸點火脈衝）、直齒變速箱嘯叫、胎噪、雨、雨刷、碰撞。
import { clamp, lerp, smooth } from './math.js';
export function createAudio() {
  let ac = null, n = {}, master, muted = false; const S = { ready: false };
  const noiseBuf = (sec, f) => { const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0); f(d); return b; };
  function engineBuf(rpm, load) { // 16 個工作循環，首尾相接
    const sr = ac.sampleRate, cyc = 120 / rpm, N = Math.round(cyc * 16 * sr), b = ac.createBuffer(1, N, sr), d = b.getChannelData(0), fire = N / 64;
    for (let k = 0; k < 64; k++) { const amp = [1, .84, .95, .78][k % 4] * (1 + (Math.random() - .5) * .16), at = Math.round(k * fire + (Math.random() - .5) * fire * .03); for (let i = 0; i < fire * 5; i++) { const t = i / sr, e = Math.exp(-t * (load ? 95 : 150)); d[(at + i) % N] += amp * e * (Math.sin(6.283 * 118 * t) * .9 + Math.sin(6.283 * 236 * t + .6) * .5 + Math.sin(6.283 * 520 * t) * .28 * load + (Math.random() - .5) * (load ? .75 : .3) * Math.exp(-t * 260)); } }
    let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); for (let i = 0; i < N; i++) d[i] = Math.tanh(d[i] / m * 1.9) * .7; return b;
  }
  S.start = () => {
    if (ac) { ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    master = ac.createGain(); master.gain.value = muted ? 0 : .8; const cp = ac.createDynamicsCompressor(); cp.threshold.value = -14; cp.ratio.value = 4; master.connect(cp).connect(ac.destination);
    const G = (v, to = master) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; }, F = (t, f, q, to) => { const b = ac.createBiquadFilter(); b.type = t; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }, L = (buf, to, r = 1) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = r; s.connect(to); s.start(); return s; };
    const eb = G(.0), lp = F('lowpass', 1800, .7, eb); n.eg = eb; n.elp = lp; n.eng = [[2600, 1], [5600, 1], [3600, 0]].map(([r, l]) => { const g = G(0, lp); return { r, l, g, s: L(engineBuf(r, l), g) }; });
    const white = noiseBuf(3, d => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }); S.white = white;
    const drops = noiseBuf(4, d => { for (let k = 0; k < 900; k++) { const a = Math.random() * d.length | 0, v = Math.random() ** 3 * .9, f = 900 + Math.random() * 2600; for (let i = 0; i < 700; i++) d[(a + i) % d.length] += v * Math.exp(-i / 70) * Math.sin(i / ac.sampleRate * 6.283 * f); } });
    n.rainG = G(0); L(white, F('bandpass', 5200, .4, n.rainG), .9); n.dropG = G(0); L(drops, n.dropG); n.windG = G(0); n.windF = F('bandpass', 500, .5, n.windG); L(white, n.windF, .7); n.tyreG = G(0); n.tyreF = F('bandpass', 900, .6, n.tyreG); L(white, n.tyreF, 1.1); n.gravG = G(0); L(noiseBuf(2, d => { for (let k = 0; k < 1500; k++) { const a = Math.random() * d.length | 0, v = Math.random() ** 2; for (let i = 0; i < 160; i++) d[(a + i) % d.length] += v * (Math.random() * 2 - 1) * Math.exp(-i / 34); } }), F('bandpass', 1500, .5, n.gravG)); n.slipG = G(0); L(white, F('bandpass', 1250, 2.2, n.slipG), .8);
    n.whG = G(0); n.wh = ac.createOscillator(); n.wh.type = 'sawtooth'; n.wh.connect(F('bandpass', 1400, 1.2, n.whG)); n.wh.start(); n.lp = 0; S.ready = true;
  };
  S.shot = (f, dur, vol, type = 'lowpass') => { if (!ac) return; const s = ac.createBufferSource(), g = ac.createGain(), b = ac.createBiquadFilter(); s.buffer = S.white; b.type = type; b.frequency.value = f; g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(.0008, ac.currentTime + dur); s.connect(b).connect(g).connect(master); s.start(0, Math.random() * 2); s.stop(ac.currentTime + dur); };
  S.beep = (f, d = .12, v = .22) => { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d); o.connect(g).connect(master); o.start(); o.stop(ac.currentTime + d); };
  let shifts = 0, wv = 0, off = 0;
  S.update = (c, rain, wiperVel, active, dt) => {
    if (!S.ready) return; const t = ac.currentTime, k = .04, set = (p, v) => p.setTargetAtTime(v, t, k), sp = c.speed || 0, th = c.throttle, cut = c.shiftT > 0 ? .35 : 1;
    const hi = smooth(3000, 6000, c.rpm); n.eng.forEach(e => { set(e.s.playbackRate, c.rpm / e.r); set(e.g.gain, (e.l ? th * (e.r > 4000 ? hi : 1 - hi) : (1 - th) * .7 + .1) * cut); }); set(n.elp.frequency, lerp(700, 4200, th * .6 + hi * .4)); set(n.eg.gain, active ? .46 : .0);
    set(n.wh.frequency, 60 + Math.abs(c.u) * 38); set(n.whG.gain, active ? .02 * smooth(5, 30, sp) * (.5 + .5 * th) : 0);
    set(n.rainG.gain, .022 * rain); set(n.dropG.gain, .10 * rain * (1 + sp / 40)); set(n.windG.gain, .10 * smooth(8, 45, sp)); set(n.windF.frequency, 260 + sp * 14); set(n.tyreG.gain, .16 * smooth(2, 32, sp) * (c.surface ? .4 : 1)); set(n.tyreF.frequency, 500 + sp * 28); set(n.gravG.gain, (c.surface === 1 ? .5 : c.surface === 2 ? .3 : .05) * smooth(1, 16, sp)); set(n.slipG.gain, .20 * smooth(.09, .4, c.slip + (c.wheelspin || 0) * .5) * (c.surface ? .5 : 1));
    if (c.shiftCount !== shifts) { shifts = c.shiftCount; if (active) S.shot(1400, .07, .22); } off = th > .6 ? .5 : Math.max(0, off - dt); if (active && th < .1 && off > 0 && c.rpm > 4800 && Math.random() < dt * 14) S.shot(700, .09, .42);
    if (Math.sign(wiperVel) !== wv) { wv = Math.sign(wiperVel); S.shot(260, .09, .10); } if (c.hit > .8) S.shot(420, .4, clamp(c.hit / 9, .15, .9)); if (c.land > 1.2) S.shot(190, .22, clamp(c.land / 7, .1, .6));
  };
  S.mute = m => { muted = m; if (master) master.gain.value = m ? 0 : .8; }; S.pause = p => { if (ac) p ? ac.suspend() : ac.resume(); };
  // 語音路書（瀏覽器內建語音，한국어 음성이 없으면 화면 안내만 표시）
  let voice = null; const pick = () => { if (!window.speechSynthesis) return; const v = speechSynthesis.getVoices(); voice = v.find(x => /^ko[-_]KR$/i.test(x.lang)) || v.find(x => /^ko(?:[-_]|$)/i.test(x.lang)) || null; }; pick(); if (window.speechSynthesis) speechSynthesis.onvoiceschanged = pick;
  S.voiceOn = true; S.say = t => { if (!S.voiceOn || muted || !voice) return; const u = new SpeechSynthesisUtterance(t); u.voice = voice; u.lang = voice.lang; u.rate = 1.2; u.volume = 1; if (speechSynthesis.pending) speechSynthesis.cancel(); speechSynthesis.speak(u); }; S.hush = () => window.speechSynthesis && speechSynthesis.cancel();
  return S;
}
