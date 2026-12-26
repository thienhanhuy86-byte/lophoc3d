import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Room, RoomEvent } from 'livekit-client';

const $ = id => document.getElementById(id);
let ws, lk, me, state, epoch = 0;
const send = m => ws?.readyState === 1 && ws.send(JSON.stringify(m));

// Cảnh 3D
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#173b34');
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200); camera.position.set(0, 11, 19);
const controls = new OrbitControls(camera, renderer.domElement); controls.target.set(0, 2, -2);
controls.maxPolarAngle = 1.5; controls.maxDistance = 35;
scene.add(new THREE.HemisphereLight('#ffffff', '#665544', 2.2));
const mat = c => new THREE.MeshLambertMaterial({ color: c });
function box(w, h, d, c, x, y, z, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), c.isMaterial ? c : mat(c));
  m.position.set(x, y, z); parent.add(m); return m;
}
const floorMat = mat('#b98a5a'), wallMat = mat('#dbe7e4');
box(26, .2, 28, floorMat, 0, -.1, 0);
box(26, 12, .2, wallMat, 0, 6, -13);
box(.2, 12, 28, wallMat, -13, 6, 0);
box(14, .8, 4, '#7a5234', 0, .4, -9.5); // bục giảng
box(14.4, 7.6, .1, '#22332e', 0, 6, -12.8);
const boardMat = new THREE.MeshBasicMaterial({ color: '#2d5a4a', toneMapped: false });
const board = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.2), boardMat);
board.position.set(0, 6, -12.7); scene.add(board);
const seatPos = i => new THREE.Vector3((i % 9 - 4) * 2.5, 0, -4 + Math.floor(i / 9) * 2.8);
const seats = [...Array(45).keys()].map(i => {
  const p = seatPos(i), m = box(1.7, .1, .9, '#8d8478', p.x, .9, p.z);
  m.userData.seat = i; box(.15, .9, .15, '#555555', p.x, .45, p.z); return m;
});

// Video: mỗi track chỉ tạo một texture
const videos = new Map();
function videoTex(track) {
  if (!videos.has(track.sid)) {
    const el = track.attach(); el.muted = true; el.play().catch(() => {});
    const tex = new THREE.VideoTexture(el); tex.colorSpace = THREE.SRGBColorSpace;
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
    else { g.position.copy(seatPos(u.seat)); box(1.75, .12, .95, u.color, 0, .97, 0, g); }
    const z = u.teacher ? 0 : .8;
    box(.7, 1, .4, u.teacher ? '#c0473a' : '#3d6fa5', 0, .9, z, g);
    let face;
    for (const pub of parts.find(p => p.identity === u.id)?.trackPublications.values() || []) {
      if (!pub.track || pub.isMuted || pub.track.kind !== 'video') continue;
      live.add(pub.track.sid);
      if (pub.source === 'screen_share') screen = videoTex(pub.track); else face = videoTex(pub.track);
    }
    box(1, .75, .1, face ? new THREE.MeshBasicMaterial({ map: face }) : mat('#e8b996'), 0, 1.85, z, g);
    const n = label((u.hand ? '✋ ' : '') + u.name); n.position.set(0, 2.5, z); g.add(n);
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
    $(id).textContent = on ? a : b; $(id).classList.toggle('on', !!on);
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
  const hit = ray.intersectObjects(seats.filter(s => s.visible))[0];
  if (hit) send({ t: 'seat', seat: hit.object.userData.seat });
};
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
