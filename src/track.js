// 賽道：由彎道序列積分出中心線，並提供最近點與地形高度查詢。
// 座標：Y 向上；航向 psi=0 時朝 -Z，左轉為正。橫向距離 d 以右側為正。
import { rng, noise2, clamp, lerp, smooth } from './math.js';

export const DS = 2, HALF = 3.0;
const RAD = { 6: 150, 5: 95, 4: 62, 3: 42, 2: 27 };
const ANG = { 6: [14, 32], 5: [24, 46], 4: [34, 66], 3: [45, 84], 2: [65, 105] };

export const STAGES = [
  { id: 'fog', name: '안개 숲', sub: '젖은 아스팔트, 중·고속 코너', seed: 4127, len: 3300, forest: 0.30, tight: 0.30, dusk: 0, rain: 1.0, fog: 0.0046, autumn: 0.35 },
  { id: 'moor', name: '황야 능선', sub: '시야가 탁 트이고 고갯마루가 이어짐', seed: 902, len: 4000, forest: -0.22, tight: 0.18, dusk: 0, rain: 0.75, fog: 0.0036, autumn: 0.75 },
  { id: 'dusk', name: '황혼의 빗길', sub: '해가 저물고 길이 좁으며 코너가 급함', seed: 7331, len: 3600, forest: 0.45, tight: 0.55, dusk: 1, rain: 1.35, fog: 0.0062, autumn: 0.5 },
];

export function buildTrack(st) {
  const R = rng(st.seed), kRaw = [], notes = [];
  const push = (len, k) => { const n = Math.max(1, Math.round(len / DS)); for (let i = 0; i < n; i++) kRaw.push(k); };
  push(150, 0);
  let psi = 0, last = 0;
  while (kRaw.length * DS < st.len + 60) {
    let sev = R() < st.tight ? (R() < 0.45 ? 2 : 3) : (R() < 0.4 ? 4 : R() < 0.55 ? 5 : 6);
    const [a0, a1] = ANG[sev]; let ang = lerp(a0, a1, R()) * Math.PI / 180;
    let dir = R() < 0.68 ? -last || 1 : last || 1;
    if (Math.abs(psi + dir * ang) > 1.35) dir = -dir;
    if (Math.abs(psi + dir * ang) > 1.35) { ang = Math.max(0.3, 1.35 - Math.abs(psi)); }
    const rad = RAD[sev] * lerp(0.88, 1.15, R()), len = ang * rad, s0 = kRaw.length * DS;
    push(len, dir / rad);
    psi += dir * ang; last = dir;
    notes.push({ s: s0, end: s0 + len, dir, sev, long: ang > (a0 + (a1 - a0) * 0.72) * Math.PI / 180 });
    push(R() < 0.35 ? lerp(14, 34, R()) : lerp(45, 150, R() * R() + 0.1), 0);
  }
  push(260, 0);
  const n = kRaw.length;
  const box = (a, w) => a.map((_, i) => { let t = 0; for (let j = -w; j <= w; j++) t += a[clamp(i + j, 0, n - 1)]; return t / (2 * w + 1); });
  const K = Float32Array.from(box(box(kRaw, 3), 3));
  const X = new Float32Array(n), Z = new Float32Array(n), Y = new Float32Array(n), P = new Float32Array(n);
  let x = 0, z = 0, p = 0; const sd = st.seed * 0.37;
  for (let i = 0; i < n; i++) {
    X[i] = x; Z[i] = z; P[i] = p;
    const s = i * DS;
    Y[i] = 24 * noise2(s / 430, sd) + 6.5 * noise2(s / 135, sd + 9) + 1.5 * noise2(s / 52, sd + 21);
    p += K[i] * DS; x -= Math.sin(p) * DS; z -= Math.cos(p) * DS;
  }
  const length = (n - 1) * DS, start = 60, finish = length - 230;
  // 坡頂標記
  for (let i = 40; i < n - 120; i++) {
    const c = (Y[i + 12] + Y[i - 12] - 2 * Y[i]);
    if (c < -1.55 && c <= (Y[i + 13] + Y[i - 11] - 2 * Y[i + 1]) && c < (Y[i + 11] + Y[i - 13] - 2 * Y[i - 1])) {
      if (!notes.some(q => q.crest && Math.abs(q.s - i * DS) < 120)) notes.push({ s: i * DS, end: i * DS + 8, crest: true, dir: 0, sev: 0 });
    }
  }
  notes.sort((a, b) => a.s - b.s);

  const T = { st, n, X, Y, Z, P, K, length, start, finish, notes };
  T.at = s => {
    const f = clamp(s / DS, 0, n - 1.001), i = f | 0, t = f - i;
    return { x: lerp(X[i], X[i + 1], t), y: lerp(Y[i], Y[i + 1], t), z: lerp(Z[i], Z[i + 1], t), psi: lerp(P[i], P[i + 1], t), k: lerp(K[i], K[i + 1], t) };
  };
  T.near = (px, pz, hint, win = 24) => {
    let a = 0, b = n - 1; if (hint >= 0) { a = Math.max(0, hint - win); b = Math.min(n - 1, hint + win); }
    let bi = a, bd = 1e18;
    for (let i = a; i <= b; i++) { const dx = px - X[i], dz = pz - Z[i], q = dx * dx + dz * dz; if (q < bd) { bd = q; bi = i; } }
    const sp = Math.sin(P[bi]), cp = Math.cos(P[bi]), dx = px - X[bi], dz = pz - Z[bi];
    const along = -dx * sp - dz * cp, s = clamp(bi * DS + along, 0, length);
    const c = T.at(s), rx = Math.cos(c.psi), rz = -Math.sin(c.psi);
    const side = (px - c.x) * rx + (pz - c.z) * rz;
    return { i: bi, s, d: Math.sign(side || 1) * Math.hypot(px - c.x, pz - c.z), y: c.y, k: c.k, psi: c.psi };
  };
  T.height = (px, pz, q) => {
    const ad = Math.abs(q.d);
    let road = q.y - 0.018 * Math.min(ad, 4) + clamp(q.k * 1.3, -0.06, 0.06) * clamp(q.d, -5, 5);
    road += 0.012 * noise2(px * 0.7, pz * 0.7);
    if (ad < 3.4) return road;
    let W = 0, H = 0; const c = q.i;
    for (let j = Math.max(0, c - 120); j <= Math.min(n - 1, c + 120); j += 4) {
      const dx = px - X[j], dz = pz - Z[j], r = dx * dx + dz * dz + 4, w = 1 / (r * r); W += w; H += w * Y[j];
    }
    const big = smooth(6, 48, ad), sm = smooth(3.6, 8, ad);
    let h = H / W + big * (15 * noise2(px / 130 + sd, pz / 130) + 3) + sm * (1.5 * noise2(px / 24, pz / 24 + sd) + 0.35 * noise2(px / 5, pz / 5) + 0.35);
    h -= 0.32 * Math.exp(-((ad - 4.6) ** 2) / 0.5);
    return lerp(road, h, smooth(3.4, 7, ad));
  };
  // 森林密度 0..1
  T.forest = (s, side) => smooth(-0.35, 0.35, noise2(s / 150, side * 7 + sd) + 0.5 * noise2(s / 48, side * 3 + sd + 50) + st.forest);
  return T;
}
