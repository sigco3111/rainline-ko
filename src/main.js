import * as THREE from 'three';
import { clamp, lerp, damp, smooth, noise2 } from './math.js';
import { STAGES, buildTrack } from './track.js';
import { createCar, autopilot } from './car.js';
import { bakeTiles } from './textures.js';
import { createWorldKit, buildWorld } from './world.js';
import { createGlass } from './glass.js';
import { createCabin } from './cabin.js';
import { createPipeline } from './pipeline.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';

const $ = q => document.querySelector(q), store = { get(k, d) { try { return JSON.parse(localStorage.getItem('rainline.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('rainline.' + k, JSON.stringify(v)); } catch { } } };
const MEDAL = { fog: [139, 150, 170], moor: [159, 172, 194], dusk: [160, 173, 196] };
const isTouch = matchMedia('(pointer:coarse)').matches; if (isTouch) document.body.classList.add('touch');
const QUAL = [
  { n: '낮음', px: .62, max: 900, ms: 0, view: 260, lod: 45, small: 90, grass: .4 }, { n: '중간', px: .85, max: 1300, ms: 2, view: 360, lod: 75, small: 150, grass: .75 }, { n: '높음', px: 1, max: 2000, ms: 4, view: 470, lod: 120, small: 210, grass: 1 },
];
let ql = clamp(store.get('q', isTouch ? 0 : 2), 0, 2), Q = QUAL[ql];
const fmt = t => { const s = Math.max(0, t); return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0'); };

let renderer; try { renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: false, powerPreference: 'high-performance' }); } catch { $('#lt').textContent = '이 브라우저에서는 WebGL 2를 쓸 수 없습니다. 하드웨어 가속을 켜거나 다른 브라우저를 사용해 주세요.'; throw new Error('no webgl2'); }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.setClearColor(0, 1); renderer.info.autoReset = false;
const frame = () => new Promise(r => setTimeout(r, 30)); await frame();
const tiles = bakeTiles(renderer), kit = createWorldKit(renderer, tiles), U = kit.U;
const shared = { tWorld: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNoise: { value: tiles.noise }, uLampI: U.uLamp, uClay: { value: 0 }, uTime: U.uTime, uVP: { value: new THREE.Matrix4() }, uC2W: { value: new THREE.Matrix3() }, uSky: { value: new THREE.Color() }, uForest: { value: 1 }, uDist: { value: 0 }, uCamL: { value: new THREE.Vector3() } };
$('#lt').textContent = '차량을 조립하는 중'; await frame();
const glass = createGlass(shared), cabin = createCabin(renderer, tiles, glass, shared), pipe = createPipeline(renderer, shared, U), audio = createAudio();
const wc = new THREE.PerspectiveCamera(42, 1, .35, 2600), cc = new THREE.PerspectiveCamera(42, 1, .03, 12);

let track, world, car, stage, state = 'menu', cam = 0, mode = 0, T = 0, clock = 0, count = 0, pen = 0, splits = [], sIdx = 0, best = null, noteI = 0, hud = 0, shake = 0, offT = 0, filmT = 0, msgT = 0, light = 1, exp_ = 1, selected = clamp(store.get('stage', 0), 0, 2);
const CAMS = ['차내', '운전자', '범퍼'], trackCache = {}; const getTrack = i => trackCache[i] ??= buildTrack(STAGES[i]);

function loadStage(i) {
  if (world) world.dispose(); stage = STAGES[i]; track = getTrack(i); world = buildWorld(kit, track); car = createCar(track); car.place(track.start); best = store.get('best.' + stage.id, null);
  const D = stage.dusk; U.uSkyT.value.set(...(D ? [.055, .085, .135] : [.46, .55, .62])); U.uSkyH.value.set(...(D ? [.20, .215, .245] : [1.12, 1.17, 1.18])); U.uFogC.value.set(...(D ? [.085, .108, .132] : [.72, .79, .81])); U.uFogD.value = stage.fog; U.uLamp.value = D ? 1 : 0; U.uSunAz.value = getTrack(i).at(900).psi * -1 + .3;
  shared.uSky.value.copy(U.uSkyH.value); pipe.fin.uE.value = D ? 1.7 : 1.0; pipe.rm.uA.value = clamp(stage.rain, .3, 1.4); glass.reset(); pipe.cut(); physAcc = 0;
}
function resize() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2), s = Math.min(Q.px * dpr, Q.max / Math.min(w, h * 1.9), 2560 / w); const W = Math.max(2, Math.round(w * s)), H = Math.max(2, Math.round(h * s)); renderer.setPixelRatio(1); renderer.setSize(W, H, false); pipe.resize(W, H, Q.ms); wc.aspect = cc.aspect = w / h;
}
let physAcc = 0, dbg = null;

// ---------- 鏡頭 ----------
const eC = new THREE.Vector3(), rotC = new THREE.Euler(0, 0, 0, 'YXZ'), qCar = new THREE.Quaternion(), pCar = new THREE.Vector3(), mCar = new THREE.Matrix4(), m1 = new THREE.Matrix4(); let camLag = { x: 0, y: 0, z: 0, yaw: 0 };
function setCams(dt) {
  shake = Math.max(0, shake - dt * 2.4); const sp = clamp(car.speed / 40), n = (a, f) => noise2(clock * f, a), rough = (.35 + Math.abs(car.bump) * 4) * sp;
  camLag.x = damp(camLag.x, clamp(-car.ay * -.0016, -.02, .02), 7, dt); camLag.z = damp(camLag.z, clamp(-car.ax * .0018, -.02, .02), 7, dt); camLag.y = damp(camLag.y, -car.heave * .3, 9, dt); camLag.yaw = damp(camLag.yaw, clamp(car.r * .16, -.11, .11), 3, dt);
  let fov, asp = wc.aspect; const jx = n(1, 11) * .0016 * rough + n(4, 24) * .02 * shake, jy = n(2, 13) * .0022 * rough + n(5, 27) * .02 * shake;
  if (cam === 0) { eC.set(.17 + camLag.x + jx, 1.225 + camLag.y + jy, .60 + camLag.z); rotC.set(-.098 + jy * .6, .150 + camLag.yaw * .22, 0); fov = 44; if (asp < 1.5) { fov = 2 * Math.atan(.735 / asp) * 57.3; fov = Math.min(fov, 72); } }
  else if (cam === 1) { eC.set(-.365 + camLag.x + jx, 1.225 + camLag.y + jy, .13 + camLag.z); rotC.set(-.125 + jy, camLag.yaw * 1.1, clamp(car.ay * -.003, -.03, .03)); fov = 60; }
  else { eC.set(0, .78 + jy, -1.9); rotC.set(-.03 + jy, camLag.yaw * .3, 0); fov = 62; }
  if (dbg) { eC.set(dbg[0], dbg[1], dbg[2]); rotC.set(dbg[3], dbg[4], 0); fov = dbg[5]; }
  pCar.set(car.x, car.y + car.heave + .02, car.z); qCar.setFromEuler(new THREE.Euler(car.pitch, car.psi, -car.roll, 'YXZ')); mCar.compose(pCar, qCar, new THREE.Vector3(1, 1, 1));
  cc.position.copy(eC); cc.rotation.copy(rotC); cc.fov = wc.fov = fov; cc.updateProjectionMatrix(); wc.updateProjectionMatrix(); cc.updateMatrixWorld(); m1.multiplyMatrices(mCar, cc.matrixWorld); m1.decompose(wc.position, wc.quaternion, wc.scale); wc.updateMatrixWorld();
  U.uCam.value.copy(wc.position); shared.uCamL.value.copy(eC); shared.uC2W.value.setFromMatrix4(mCar); U.uLampP.value.set(0, .85, -1.9).applyMatrix4(mCar); U.uLampD.value.set(0, -.045, -1).transformDirection(mCar);
}

// ---------- 路書 ----------
const noteText = n => n.crest ? '고갯마루' : `${n.dir > 0 ? '왼쪽' : '오른쪽'} ${n.sev}${n.long ? ' 길게' : ''}`;
const noteSvg = n => { if (n.crest) return '<svg viewBox="0 0 60 60"><path d="M6 44Q30 6 54 44"/></svg>'; const a = [0, 0, 105, 80, 58, 38, 20][n.sev] * Math.PI / 180, s = n.dir > 0 ? -1 : 1, R = 26 / Math.max(a, .5) * .75, x0 = 30 - s * (n.sev < 4 ? 12 : 6), P = []; for (let i = 0; i <= 10; i++) { const b = a * i / 10; P.push([x0 + s * R * (1 - Math.cos(b)), 40 - R * Math.sin(b)]); } const e = P[10], q = 14, X = e[0] + s * Math.sin(a) * q, Y = e[1] - Math.cos(a) * q, h = (o) => `${X + s * Math.sin(a + o) * -11},${Y + Math.cos(a + o) * 11}`; return `<svg viewBox="0 0 60 60"><path d="M${x0} 55L${P.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}L${X} ${Y}M${h(.7)}L${X} ${Y}L${h(-.7)}"/></svg>`; };
let lastHtml = '', said = -1;
function notes() {
  const N = track.notes; while (noteI < N.length && car.s > (N[noteI].crest ? N[noteI].s : lerp(N[noteI].s, N[noteI].end, .55))) noteI++;
  const list = N.slice(noteI, noteI + 3).filter(n => n.s - car.s < 330 && n.s < track.finish), h = list.map((n, i) => { const d = Math.round(Math.max(0, n.s - car.s) / 10) * 10; return `<div class="n${i === 0 && n.sev && n.sev <= 3 && d < 90 ? ' hot' : ''}">${noteSvg(n)}<span>${noteText(n)}</span><u>${d ? d + ' m' : '지금'}</u></div>`; }).join(''); if (h !== lastHtml) $('#note').innerHTML = lastHtml = h;
  const k = Math.max(said + 1, noteI), nx = N[k]; if (nx && nx.s < track.finish && nx.s - car.s < Math.max(55, car.speed * 3.6)) { let t = noteText(nx); said = k; const f = N[k + 1]; if (f && f.s < track.finish) { const g = f.s - nx.end; if (g < 42) { t += ', 이어서 ' + noteText(f); said = k + 1; } } audio.say(t); }
}
const say = (t, d = 2.2) => { $('#msg').textContent = t; $('#msg').hidden = false; msgT = d; };

// ---------- 流程 ----------
const setUI = () => { $('#menu').hidden = state !== 'menu'; $('#hud').hidden = !(state === 'count' || state === 'run'); $('#panel').hidden = !(state === 'pause' || state === 'done'); document.body.classList.toggle('play', state === 'count' || state === 'run'); $('#touch').style.visibility = state === 'run' || state === 'count' ? 'visible' : 'hidden'; };
function begin() { audio.start(); audio.pause(false); car.place(track.start); pipe.cut(); T = 0; pen = 0; splits = []; sIdx = 0; noteI = 0; said = -1; count = 3.6; offT = 0; state = 'count'; cam = store.get('cam', 0); lastHtml = ''; $('#note').innerHTML = ''; $('#delta').textContent = ''; $('#best').textContent = best ? '최고 기록 ' + fmt(best.t) : '기록 없음'; $('#msg').hidden = true; drawProg(); setUI(); document.activeElement?.blur(); }
function menu() { state = 'menu'; audio.hush(); car.place(track.start + 200); pipe.cut(); cam = 0; mode = 0; drawStages(); setUI(); }
const SP = [.25, .5, .75], sAt = f => lerp(track.start, track.finish, f);
function drawProg() { $('#prog').innerHTML = SP.map(f => `<s style="bottom:${f * 100}%"></s>`).join('') + '<i id="dot"></i>'; }
function finish() {
  state = 'done'; audio.hush(); audio.beep(880, .5); const m = MEDAL[stage.id], i = m.findIndex(x => T <= x), nb = !best || T < best.t, old = best; if (nb) { best = { t: T, sp: splits.slice() }; store.set('best.' + stage.id, best); }
  $('#panel .in').innerHTML = `<h2>${fmt(T)}</h2><div class="sub">${stage.name} · ${i < 0 ? '동메달까지 ' + (T - m[2]).toFixed(1) + '초' : ['금메달', '은메달', '동메달'][i]}${nb && old ? ' · 개인 최고 기록 경신' : ''}</div><table>${splits.map((s, k) => `<tr><td>구간 ${k + 1}</td><td>${fmt(s)}</td><td class="${old ? (s <= old.sp[k] ? 'up' : 'dn') : ''}">${old ? (s - old.sp[k] >= 0 ? '+' : '−') + Math.abs(s - old.sp[k]).toFixed(1) : ''}</td></tr>`).join('')}<tr><td>페널티(초)</td><td>${pen}</td><td></td></tr><tr><td>금 / 은 / 동</td><td colspan="2">${m.map(fmt).join('　')}</td></tr></table><div class="row"><button class="go" data-a="again">다시 달리기</button><button class="sec" data-a="menu">코스 선택</button></div>`; setUI(); $('#panel .go').focus();
}
function pause() { if (state !== 'run' && state !== 'count') return; pause.from = state; state = 'pause'; audio.hush(); audio.pause(true); $('#panel .in').innerHTML = `<h2>일시 정지</h2><div class="sub">${stage.name} · ${fmt(T)}</div><div class="keys k"><span><kbd>↑</kbd><kbd>W</kbd></span><span>가속</span><span><kbd>↓</kbd><kbd>S</kbd></span><span>브레이크, 정차 후 후진</span><span><kbd>스페이스</kbd></span><span>핸드브레이크, 급커브에서 드리프트</span><span><kbd>R</kbd></span><span>코스 복귀 (+3초)</span><span><kbd>C</kbd> <kbd>V</kbd></span><span>시점 변경 / 음성 코스 안내</span><span><kbd>B</kbd></span><span>렌더링 보기: 단색 모델, 법선, 젖은 정도</span></div><div class="row"><button class="go" data-a="res">계속하기</button><button class="sec" data-a="again">다시 시작</button><button class="sec" data-a="menu">코스 선택</button></div>`; setUI(); $('#panel .go').focus(); }
const resume = () => { state = pause.from; audio.pause(false); setUI(); document.activeElement?.blur(); };
$('#panel').addEventListener('click', e => { const a = e.target.dataset?.a; if (a === 'res') resume(); if (a === 'again') begin(); if (a === 'menu') { audio.pause(false); menu(); } });
function drawStages() {
  $('#stages').innerHTML = STAGES.map((s, i) => { const t = getTrack(i), xs = [], zs = []; for (let k = 30; k < t.n - 110; k += 8) { xs.push(-t.Z[k]); zs.push(t.X[k]); } const a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...zs), d = Math.max(...zs), sc = Math.min(82 / (b - a), 50 / (d - c)); const p = xs.map((x, k) => ((x - a) * sc + (86 - (b - a) * sc) / 2).toFixed(1) + ' ' + ((zs[k] - c) * sc + (56 - (d - c) * sc) / 2).toFixed(1)).join('L'), r = store.get('best.' + s.id, null); return `<button class="stage${i === selected ? ' on' : ''}" data-i="${i}"><svg viewBox="0 0 86 56"><path d="M${p}"/></svg><span><b>${s.name}</b><i>${s.sub}</i></span><em>${((t.finish - t.start) / 1000).toFixed(1)} km<br>${r ? '<b>' + fmt(r.t) + '</b>' : '금메달 ' + fmt(MEDAL[s.id][0])}</em></button>`; }).join('');
}
$('#stages').addEventListener('click', e => { const b = e.target.closest('.stage'); if (!b) return; const i = +b.dataset.i; if (i === selected) return begin(); selected = i; store.set('stage', i); loadStage(i); car.place(track.start + 200); drawStages(); });
$('#go').onclick = begin; $('#pbtn').onclick = pause; $('#film').onclick = () => { state = 'film'; filmT = 4; audio.start(); audio.pause(false); say('자동 주행 중 · 아무 키나 누르면 돌아갑니다', 4); setUI(); $('#hud').hidden = false; ['#note', '#time', '#prog', '#big'].forEach(q => $(q).style.visibility = 'hidden'); };
const endFilm = () => { ['#note', '#time', '#prog', '#big'].forEach(q => $(q).style.visibility = ''); menu(); };
let mute = store.get('mute', false); const lab = () => { $('#qual').textContent = '화질: ' + Q.n; $('#snd').textContent = '소리: ' + (mute ? '끔' : '켬'); }; audio.mute(mute); lab();
$('#qual').onclick = () => { ql = (ql + 1) % 3; Q = QUAL[ql]; store.set('q', ql); lab(); resize(); }; $('#snd').onclick = () => { mute = !mute; store.set('mute', mute); audio.mute(mute); lab(); };
addEventListener('pointerdown', () => { if (state === 'film' && filmT <= 3) endFilm(); });
const input = createInput((code) => {
  if (code === 'blur') return pause(); if (state === 'film' && code !== 'KeyC' && code !== 'KeyB') return endFilm();
  if (code === 'KeyC' && state !== 'menu') { cam = (cam + 1) % 3; if (state !== 'film') store.set('cam', cam); pipe.cut(); say('시점: ' + CAMS[cam], 1.2); }
  if (code === 'KeyB') { mode = (mode + 1) % 4; if (state !== 'menu') say(['일반 화면', '단색 모델 보기', '표면 법선 보기', '습윤도와 반사율 보기'][mode], 1.6); }
  if (code === 'KeyV') { audio.voiceOn = !audio.voiceOn; if (!audio.voiceOn) audio.hush(); say('음성 코스 안내: ' + (audio.voiceOn ? '켬' : '끔'), 1.2); }
  if (code === 'KeyR' && state === 'run') reset(); if (code === 'Escape' || code === 'KeyP') { if (state === 'pause') resume(); else pause(); }
  if (state === 'menu' && (code === 'ArrowDown' || code === 'ArrowUp')) { const i = (selected + (code === 'ArrowDown' ? 1 : 2)) % 3; $('#stages').children[i].click(); } if (code === 'Enter' && state === 'menu' && !(document.activeElement instanceof HTMLButtonElement)) begin();
});
function reset() { const s = car.s; car.place(clamp(s - 4, track.start, track.finish - 10)); T += 3; pen += 3; offT = 0; pipe.cut(); say('코스 복귀 (+3초)'); }

const IDLE = { steer: 0, gas: 0, brake: 0, hand: 0 }; let auto = false;
function tick(dt) {
  clock += dt; let inp = IDLE;
  if (state === 'menu' || state === 'film') { if (car.s > track.finish - 60) { car.place(track.start + 40); pipe.cut(); } }
  else if (state === 'count') { inp = { ...input(), hold: true }; const a = Math.ceil(count); count -= dt; const b = Math.ceil(count); if (b !== a && b <= 3) audio.beep(b > 0 ? 440 : 880, b > 0 ? .14 : .45); $('#big').textContent = count > 3 ? '' : count > 0 ? Math.ceil(count) : ''; if (count <= 0) { state = 'run'; $('#big').textContent = '출발'; hud = 0; } }
  else if (state === 'run') { inp = auto ? autopilot(car, track, .9) : input(); T += dt; if (T > .9 && $('#big').textContent) $('#big').textContent = ''; }
  else if (state === 'done') inp = { ...IDLE, steer: autopilot(car, track, .6).steer, brake: car.u > 2 ? .55 : 0, hold: car.u < 1, analog: true };
  physAcc += dt; const h = 1 / 120, tr = world.trunksNear(car.s); let hit = 0, land = 0; while (physAcc >= h) { physAcc -= h; if (state === 'menu' || state === 'film') inp = autopilot(car, track, .72); else if (auto && state === 'run') inp = autopilot(car, track, .9); car.land = 0; car.step(h, inp, tr); hit = Math.max(hit, car.hit); land = Math.max(land, car.land); } car.hit = hit; car.land = land; shake = Math.max(shake, clamp(hit / 8), clamp(land / 9));
  if (state === 'run') {
    while (sIdx < 3 && car.s >= sAt(SP[sIdx])) { splits.push(T); const o = best?.sp?.[sIdx], d = o != null ? T - o : null; $('#delta').textContent = d == null ? fmt(T) : (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1); $('#delta').className = d == null ? '' : d <= 0 ? 'up' : 'dn'; sIdx++; }
    if (Math.abs(car.d) > 6 && car.speed < 3) { offT += dt; if (offT > 1.5) { say(isTouch ? '움직일 수 없어 3초 뒤 코스로 돌아갑니다' : '움직일 수 없나요? R을 누르면 코스로 돌아갑니다', .3); if (isTouch && offT > 4.5) reset(); } } else offT = 0;
    if (Math.abs(car.d) < 3 && car.speed > 4 && Math.cos(car.psi - track.at(car.s).psi) < -.3) say('역주행 중', .3);
    if (car.s >= track.finish) finish(); hud -= dt; if (hud <= 0 && state === 'run') { hud = .05; $('#clk').textContent = fmt(T); notes(); $('#dot').style.bottom = clamp((car.s - track.start) / (track.finish - track.start)) * 100 + '%'; }
  }
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) $('#msg').hidden = true; } if (filmT > 0) filmT -= dt;
  audio.update(car, stage.rain, glass.vel || 0, state !== 'menu', dt);
}
function draw(dt) {
  U.uTime.value = clock; U.uMode.value = mode; shared.uClay.value = mode ? 1 : 0; setCams(dt); const F = (track.forest(car.s + 12, 1) + track.forest(car.s + 12, -1)) / 2; light = damp(light, lerp(1.12, .72, F) + .10 * noise2(car.s / 9, 3) * F, 4, dt); shared.uForest.value = F; shared.uDist.value = car.s;
  world.update(car.s, Q); const inside = cam < 2; if (inside) glass.update(renderer, dt, car.speed || 0, stage.rain); const vsp = pipe.rm.uVel.value; vsp.set(-Math.sin(car.psi) * car.u, car.vy, -Math.cos(car.psi) * car.u); pipe.rm.uOff.value.x = (pipe.rm.uOff.value.x + wc.position.x * 0 - 1.2 * dt + 2200) % 22; pipe.rm.uOff.value.y = (clock * 9) % 12; const o = pipe.rm.uOff.value; o.x = ((wc.position.x - clock * 1.2) % 22 + 22) % 22; o.y = ((wc.position.y + clock * 9) % 12 + 12) % 12; o.z = ((wc.position.z - clock * .4) % 22 + 22) % 22;
  if (inside) { const look = -(-track.at(car.s + 14 + car.speed * .75).psi + car.psi); cabin.update(dt, car, look, light * (stage.dusk ? .17 : 1), mode, U.uSkyH.value.clone().multiplyScalar(stage.dusk ? 2.6 : .85)); cabin.setDriver(cam === 0); }
  pipe.fin.uHit.value = shake; renderer.info.reset(); pipe.render(world.scene, wc, cabin, cc, dt, inside);
}
let last = 0, slow = 0, manual = false; function loop(t) { requestAnimationFrame(loop); if (manual) return; const dt = clamp((t - last) / 1000, .001, .05); last = t; if (state !== 'pause') { tick(dt); draw(dt); } else draw(.001); }
addEventListener('resize', resize); document.addEventListener('visibilitychange', () => document.hidden && pause());
$('#lt').textContent = '숲을 만드는 중'; await frame(); loadStage(selected); resize(); menu(); for (let i = 0; i < 90; i++) tick(1 / 60); draw(1 / 60); requestAnimationFrame(loop); $('#load').style.opacity = 0; setTimeout(() => $('#load').remove(), 650);
// 測試用掛鉤
window.__rl = { get s() { return { state, T, s: car.s, d: car.d, kmh: car.u * 3.6, gear: car.gear, hits: car.hits, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, w: shared.uRes.value.x, h: shared.uRes.value.y }; }, get car() { return car; }, begin, loadStage(i) { selected = i; loadStage(i); menu(); }, auto(v) { auto = v; }, cam(v) { cam = v; pipe.cut(); }, eye(v) { dbg = v; }, mode(v) { mode = v; }, warp(s) { car.place(s); pipe.cut(); }, manual(v) { manual = v; }, run(sec, d = 1 / 60) { for (let t = 0; t < sec; t += d) tick(d); for (let i = 0; i < 40; i++) { tick(d); draw(d); } } };
