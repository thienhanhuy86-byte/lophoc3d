import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Room, RoomEvent } from 'livekit-client';

const $ = id => document.getElementById(id);
let ws, lk, me, state, epoch = 0;
const send = m => ws?.readyState === 1 && ws.send(JSON.stringify(m));

// Cảnh 3D
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#16242f');
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200); camera.position.set(0, 9, 16);
const controls = new OrbitControls(camera, renderer.domElement); controls.target.set(0, 2, -3);
controls.enableDamping = true; controls.maxPolarAngle = 1.5; controls.maxDistance = 30;
scene.add(new THREE.HemisphereLight('#fff6e8', '#5a6478', 1.8));
const sun = new THREE.DirectionalLight('#ffe2b8', 2); sun.position.set(-9, 16, 8); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.001;
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18 }); scene.add(sun);
const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: .7 });
function mesh(geo, c, x, y, z, parent = scene) {
  const m = new THREE.Mesh(geo, c.isMaterial ? c : mat(c));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
const box = (w, h, d, c, x, y, z, p) => mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * .3), c, x, y, z, p);
const ball = (r, c, x, y, z, p) => mesh(new THREE.SphereGeometry(r, 20, 16), c, x, y, z, p);
const pill = (r, l, c, x, y, z, p) => mesh(new THREE.CapsuleGeometry(r, l, 6, 14), c, x, y, z, p);
function canvasTex(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const wood = canvasTex(256, 256, g => {
  for (let i = 0; i < 8; i++) {
    g.fillStyle = `hsl(0 0% ${82 + i * 5 % 17}%)`; g.fillRect(i * 32, 0, 32, 256);
    g.fillStyle = '#0003'; g.fillRect(i * 32, 0, 1, 256); g.fillRect(i * 32, i * 71 % 256, 32, 1);
  }
});
wood.wrapS = wood.wrapT = THREE.RepeatWrapping; wood.repeat.set(4, 4);
const floorMat = mat('#b98a5a'), wallMat = mat('#dbe7e4'); floorMat.map = wood;
box(26, .2, 28, floorMat, 0, -.1, 0);
box(26, 11, .2, wallMat, 0, 5.5, -13); box(.2, 11, 28, wallMat, -13, 5.5, 0);
box(26, 1.4, .1, '#8a6344', 0, .7, -12.85); box(.1, 1.4, 28, '#8a6344', -12.85, .7, 0);
const glow = new THREE.MeshBasicMaterial({ color: '#bfe3ff' });
for (const z of [-7, 0, 7]) {
  box(.15, 4.4, 4.4, '#f4efe4', -12.85, 5.4, z); box(.1, 4, 4, glow, -12.74, 5.4, z);
  box(.12, 4, .12, '#f4efe4', -12.66, 5.4, z); box(.12, .12, 4, '#f4efe4', -12.66, 5.4, z);
}
for (const x of [-11, 11]) {
  mesh(new THREE.CylinderGeometry(.55, .4, 1, 20), '#c56f4a', x, .5, -11.3);
  for (let i = 0; i < 6; i++) ball(.55, i % 2 ? '#3f8f5a' : '#57a86b', x + Math.sin(i * 2) * .4, 1.3 + i * .28, -11.3 + Math.cos(i * 2) * .3);
}
box(14, .8, 4, '#7a5234', 0, .4, -9.5);
box(14.6, 7.8, .2, '#8a6344', 0, 5.6, -12.8);
const boardMat = new THREE.MeshBasicMaterial({ color: '#2d5a4a', toneMapped: false });
const board = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.2), boardMat);
board.position.set(0, 5.6, -12.65); scene.add(board);
const seatPos = i => new THREE.Vector3((i % 9 - 4) * 2.5, 0, -4 + Math.floor(i / 9) * 2.8);
function desk(color, x, z, parent) {
  const top = box(1.8, .14, 1, color, x, .98, z, parent);
  for (const dx of [-.75, .75]) box(.09, .95, .7, '#2f3a45', dx, -.5, 0, top);
  return top;
}
const seats = [...Array(45).keys()].map(i => {
  const p = seatPos(i), m = desk('#c9a57a', p.x, p.z); m.userData.seat = i;
  box(.85, .12, .7, '#33506b', p.x, .55, p.z + .85); box(.85, .8, .12, '#33506b', p.x, 1, p.z + 1.2);
  box(.1, .5, .1, '#2f3a45', p.x, .25, p.z + .85); return m;
});

// Video: mỗi track chỉ tạo một texture
const videos = new Map();
function videoTex(track) {
  if (!videos.has(track.sid)) {
    const el = track.attach(); el.muted = true; el.play().catch(() => {});
    const tex = new THREE.VideoTexture(el); tex.colorSpace = THREE.SRGBColorSpace;
    if (track.source === 'camera') el.onloadedmetadata = el.onresize = () => {
      const k = el.videoWidth / el.videoHeight || 1;
      tex.repeat.set(Math.min(1, 1 / k), Math.min(1, k));
      tex.offset.set((1 - tex.repeat.x) / 2, (1 - tex.repeat.y) / 2);
    };
    videos.set(track.sid, { track, el, tex });
  }
  return videos.get(track.sid).tex;
}
function label(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const g = c.getContext('2d'); g.fillStyle = '#173b34'; g.fillRect(0, 0, 256, 48);
  g.fillStyle = '#fff'; g.font = '24px system-ui'; g.textAlign = 'center'; g.fillText(text, 128, 32, 248);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  s.scale.set(2, .38, 1); return s;
}
const circle = canvasTex(128, 128, g => { g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff'; g.arc(64, 64, 62, 0, 7); g.fill(); });
const hash = s => [...s].reduce((n, c) => n + c.charCodeAt(0), 0);
const people = new THREE.Group(); scene.add(people);
function dispose() {
  people.traverse(o => { o.geometry?.dispose(); o.material?.map?.isCanvasTexture && o.material.map.dispose(); o.material?.dispose(); });
  people.clear();
}
function draw() {
  if (!state) return;
  dispose(); let screen, t = 0;
  const parts = lk ? [lk.localParticipant, ...lk.remoteParticipants.values()] : [];
  const live = new Set();
  for (const u of state.users) {
    const g = new THREE.Group(); people.add(g);
    if (u.teacher) { g.position.set([0, -3, 3, -5.5, 5.5][t % 5], .8, -9); t++; }
    else { g.position.copy(seatPos(u.seat)); desk(u.color, 0, 0, g); }
    const z = u.teacher ? 0 : .8;
    const k = hash(u.id), shirt = u.teacher ? '#b8434e' : ['#3d6fa5', '#3f8f7a', '#7a5ea8', '#d08a3e'][k % 4];
    const skin = ['#f1c7a3', '#dca67d', '#f6d3b5'][k % 3], hair = ['#2b1d16', '#5a3a22', '#1d1d24'][k % 3];
    pill(.34, .45, shirt, 0, 1.15, z, g);
    for (const s of [-1, 1]) { pill(.11, .45, shirt, s * .43, 1.18, z, g).rotation.z = s * .25; ball(.11, skin, s * .52, .82, z, g); }
    if (u.teacher) for (const s of [-.16, .16]) pill(.13, .35, '#2f3a45', s, .3, z, g);
    ball(.36, skin, 0, 1.97, z, g);
    ball(.39, hair, 0, 2.1, z - (u.teacher ? .1 : -.1), g).scale.y = .82;
    for (const s of [-.12, .12]) ball(.04, '#222222', s, 1.98, z + (u.teacher ? .34 : -.34), g);
    let face;
    for (const pub of parts.find(p => p.identity === u.id)?.trackPublications.values() || []) {
      if (!pub.track || pub.isMuted || pub.track.kind !== 'video') continue;
      live.add(pub.track.sid);
      if (pub.source === 'screen_share') screen = videoTex(pub.track); else face = videoTex(pub.track);
    }
    if (face) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: face, alphaMap: circle, transparent: true, toneMapped: false }));
      s.scale.set(1.3, 1.3, 1); s.position.set(0, 3.4, z); g.add(s);
    }
    const n = label((u.hand ? '✋ ' : '') + u.name); n.position.set(0, 2.65, z); g.add(n);
    if (u.item === 'flower') { box(.25, .2, .25, '#a5522f', .6, 1.13, 0, g); box(.35, .35, .35, '#3f8f4e', .6, 1.4, 0, g); }
    if (u.item === 'books') ['#c0473a', '#3d6fa5', '#f2c14e'].forEach((c, i) => box(.45, .08, .35, c, .55, 1.07 + i * .08, 0, g));
    if (u.item === 'lamp') { box(.06, .45, .06, '#333333', .65, 1.25, 0, g); box(.3, .18, .3, '#ffe27a', .65, 1.55, 0, g); }
  }
  for (const [sid, v] of videos) if (!live.has(sid)) { v.track.detach(v.el); v.tex.dispose(); videos.delete(sid); }
  if (boardMat.map !== (screen || null)) { boardMat.map = screen || null; boardMat.color.set(screen ? '#ffffff' : '#2d5a4a'); boardMat.needsUpdate = true; }
  seats.forEach((s, i) => s.visible = !state.users.some(u => u.seat === i));
}

// Âm thanh, camera, chia sẻ màn hình
function buttons() {
  const p = lk?.localParticipant;
  for (const [id, on, a, b] of [['mic', p?.isMicrophoneEnabled, 'Tắt mic', 'Bật mic'], ['cam', p?.isCameraEnabled, 'Tắt camera', 'Bật camera'], ['share', p?.isScreenShareEnabled, 'Dừng chia sẻ', 'Chia sẻ màn hình']]) {
    $(id).title = on ? a : b; $(id).setAttribute('aria-label', $(id).title); $(id).classList.toggle('on', !!on);
  }
}
async function media({ url, token }) {
  const mine = ++epoch; await lk?.disconnect();
  const room = new Room({ videoCaptureDefaults: { resolution: { width: 320, height: 180, frameRate: 15 } }, publishDefaults: { simulcast: false } });
  const refresh = () => { if (room === lk) { draw(); buttons(); } };
  for (const e of ['TrackUnsubscribed', 'TrackMuted', 'TrackUnmuted', 'LocalTrackPublished', 'LocalTrackUnpublished', 'ParticipantDisconnected'])
    room.on(RoomEvent[e], refresh);
  room.on(RoomEvent.TrackSubscribed, track => {
    if (track.kind === 'audio') document.body.append(track.attach());
    refresh();
  }).on(RoomEvent.TrackUnsubscribed, track => track.kind === 'audio' && track.detach().forEach(e => e.remove()));
  await room.connect(url, token);
  if (mine !== epoch) return room.disconnect();
  lk = room; room.startAudio().catch(() => {}); refresh();
}
async function toggle(kind) {
  const p = lk?.localParticipant; if (!p) return;
  try {
    lk.startAudio();
    if (kind === 'mic') await p.setMicrophoneEnabled(!p.isMicrophoneEnabled);
    if (kind === 'cam') await p.setCameraEnabled(!p.isCameraEnabled);
    if (kind === 'share') await p.setScreenShareEnabled(!p.isScreenShareEnabled, { audio: true });
  } catch (e) { alert('Không bật được: ' + e.message); }
  draw(); buttons();
}
for (const k of ['mic', 'cam', 'share']) $(k).onclick = () => toggle(k);

// Giao diện
function ui() {
  const self = state.users.find(u => u.id === me); if (!self) return;
  $('admin').hidden = $('share').hidden = !self.teacher;
  $('hand').classList.toggle('on', self.hand);
  $('limit').value = state.limit; $('wall').value = state.wall; $('floor').value = state.floor;
  wallMat.color.set(state.wall); floorMat.color.set(state.floor);
  $('people').replaceChildren(...state.users.map(u => {
    const row = document.createElement('div'), n = document.createElement('span'); row.className = 'row';
    n.textContent = (u.hand ? '✋ ' : '') + u.name + (u.teacher ? ' (giáo viên)' : ''); row.append(n);
    if (self.teacher && u.id !== me) for (const [t, text] of [['role', u.teacher ? 'Hạ vai' : 'Lên bục'], ['mute', 'Tắt mic'], ['kick', 'Mời ra']]) {
      const b = document.createElement('button'); b.textContent = text; b.onclick = () => send({ t, id: u.id }); row.append(b);
    }
    return row;
  }));
}
$('join').onsubmit = e => {
  e.preventDefault(); $('err').textContent = 'Đang vào lớp…';
  ws?.close();
  const s = ws = new WebSocket(location.origin.replace(/^http/, 'ws'));
  let reason = 'Mất kết nối. Hãy vào lại.';
  s.onopen = () => send({ t: 'join', name: $('name').value, room: $('room').value, key: $('key').value });
  s.onmessage = async ({ data }) => {
    const m = JSON.parse(data);
    if (m.t === 'welcome') { me = m.id; $('join').hidden = true; $('bar').hidden = false; }
    if (m.t === 'state') { state = m; ui(); draw(); }
    if (m.t === 'token') media(m).catch(x => alert('Lỗi kết nối âm thanh/hình: ' + x.message));
    if (m.t === 'chat') $('log').append(`${m.name}: ${m.text}\n`);
    if (m.t === 'mute') { await lk?.localParticipant.setMicrophoneEnabled(false); buttons(); }
    if (m.t === 'error') { reason = m.text; s.close(); }
  };
  s.onclose = () => {
    if (s !== ws) return;
    epoch++; lk?.disconnect(); lk = state = null; dispose();
    $('join').hidden = false; $('bar').hidden = $('side').hidden = true; $('err').textContent = reason;
  };
};
$('leave').onclick = () => ws.close();
$('hand').onclick = () => send({ t: 'hand' });
$('panel').onclick = () => $('side').hidden = !$('side').hidden;
$('color').onchange = $('item').onchange = () => send({ t: 'decor', color: $('color').value, item: $('item').value });
$('limit').onchange = () => send({ t: 'limit', limit: $('limit').value });
$('wall').onchange = $('floor').onchange = () => send({ t: 'room', wall: $('wall').value, floor: $('floor').value });
$('chat').onsubmit = e => { e.preventDefault(); if ($('text').value.trim()) send({ t: 'chat', text: $('text').value }); $('text').value = ''; };

let down;
renderer.domElement.onpointerdown = e => down = [e.clientX, e.clientY];
renderer.domElement.onpointerup = e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera);
  const hit = ray.intersectObjects(seats.filter(s => s.visible), false)[0];
  if (hit) send({ t: 'seat', seat: hit.object.userData.seat });
};
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
