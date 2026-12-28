import * as THREE from 'three';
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
let mode = 'class', yaw = 0, pitch = 0;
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
for (const x of [11]) {
  mesh(new THREE.CylinderGeometry(.55, .4, 1, 20), '#c56f4a', x, .5, -11.3);
  for (let i = 0; i < 6; i++) ball(.55, i % 2 ? '#3f8f5a' : '#57a86b', x + Math.sin(i * 2) * .4, 1.3 + i * .28, -11.3 + Math.cos(i * 2) * .3);
}
box(14, .8, 6, '#7a5234', 0, .4, -8.5);
box(14.6, 7.8, .2, '#8a6344', 0, 5.6, -12.8);
const boardMat = new THREE.MeshBasicMaterial({ color: '#2d5a4a', toneMapped: false });
const board = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.2), boardMat);
board.position.set(0, 5.6, -12.65); scene.add(board);
const teacherPos = i => new THREE.Vector3([-10, 10, -10, 10, -10][i % 5], 0, [-10.3, -8, -7.5, -5, -4.5][i % 5]);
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
const grad = new THREE.DataTexture(new Uint8Array([130, 200, 255]), 3, 1, THREE.RedFormat); grad.needsUpdate = true;
const toon = c => new THREE.MeshToonMaterial({ color: c, gradientMap: grad });
const faces = {};
const faceTex = ({ ec, ey, mo }) => faces[ec + ey + mo] ||= canvasTex(256, 256, g => {
  const oval = (x, y, rx, ry, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
  for (const x of [78, 178]) {
    g.save(); g.translate(x, 118);
    g.rotate(ey === 'sharp' ? (x < 128 ? .25 : -.25) : 0); g.scale(1, ey === 'round' ? 1 : ey === 'sharp' ? .7 : .55);
    oval(0, -4, 25, 33, '#241a2e'); oval(0, 0, 21, 29, '#fff'); oval(0, 3, 17, 25, ec); oval(0, 6, 8, 13, '#141018');
    oval(-7, -11, 7, 9, '#fff'); oval(0, -34, 29, ey === 'round' ? 5 : 9, '#241a2e'); g.restore();
    oval(x + (x < 128 ? -20 : 20), 162, 17, 8, '#ff7a9050');
  }
  g.strokeStyle = '#8a3f4f'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath();
  if (mo === 'smile') g.arc(128, 166, 12, .6, 2.5);
  if (mo === 'flat') { g.moveTo(118, 176); g.lineTo(138, 176); }
  if (mo === 'cat') { g.arc(119, 170, 9, .2, 2.9); g.moveTo(146, 172); g.arc(137, 170, 9, .2, 2.9); }
  g.stroke();
  if (mo === 'open') oval(128, 178, 9, 12, '#8a3f4f');
});
function avatar(parent, l, z, front, raised) {
  // tóc quá tối sẽ thành một khối đen, nên nâng nhẹ độ sáng
  const tone = new THREE.Color(l.hc), hsl = tone.getHSL({}, THREE.SRGBColorSpace);
  if (hsl.l < .2) tone.setHSL(hsl.h || .7, Math.max(hsl.s, .18), .2, THREE.SRGBColorSpace);
  l = { ...l, hc: '#' + tone.getHexString(THREE.SRGBColorSpace) };
  const g = new THREE.Group(); g.position.z = z; g.rotation.y = front ? 0 : Math.PI; parent.add(g);
  const add = (geo, c, x, y, zz) => mesh(geo, toon(c), x, y, zz, g);
  const orb = (r, c, x, y, zz) => add(new THREE.SphereGeometry(r, 24, 18), c, x, y, zz);
  const cap = (r, len, c, x, y, zz) => add(new THREE.CapsuleGeometry(r, len, 6, 14), c, x, y, zz);
  const cone = (r, len, c, x, y, zz) => add(new THREE.ConeGeometry(r, len, 8), c, x, y, zz);
  const line = m => { const o = new THREE.Mesh(m.geometry.clone(), new THREE.MeshBasicMaterial({ color: '#1b1324', side: THREE.BackSide })); o.scale.setScalar(1.07); m.add(o); };
  const skin = '#ffdcc4', stand = raised === undefined, o = l.outfit, dress = o === 'dress';
  const skirt = !dress && (l.bottom === 'pleated' || l.bottom === 'long');
  line(cap(.26, .3, l.oc, 0, 1.2, 0));
  for (const s of [-1, 1]) {
    if (raised && s === 1) {
      const arm = new THREE.Group(); arm.position.set(.32, 1.36, 0); arm.userData.wave = true;
      arm.add(cap(.09, .46, l.oc, 0, .3, 0), orb(.12, skin, 0, .68, 0)); g.add(arm);
    } else { cap(.09, .36, l.oc, s * .35, 1.2, 0).rotation.z = s * .3; orb(.095, skin, s * .44, .9, 0); }
    const leg = l.bottom === 'pants' && !dress ? l.bc : skin, x = s * .14;
    if (stand) { cap(.11, .5, leg, x, .55, 0); if (leg === skin) cap(.115, .2, l.kc, x, .32, 0); orb(.14, l.sc, x, .14, .06).scale.set(1, .7, 1.4); }
    else {
      cap(.11, .3, leg, x, .74, .2).rotation.x = Math.PI / 2; cap(.1, .42, leg, x, .43, .42);
      if (leg === skin) cap(.108, .18, l.kc, x, .3, .42); orb(.13, l.sc, x, .1, .48).scale.set(1, .7, 1.4);
    }
    if (l.bottom === 'shorts' && !dress) stand ? cap(.135, .12, l.bc, x, .76, 0) : (cap(.135, .14, l.bc, x, .74, .1).rotation.x = Math.PI / 2);
  }
  if (l.bottom === 'pants' && !dress) cap(.25, .02, l.bc, 0, .9, 0).scale.y = .6;
  if (skirt || dress) {
    const len = l.bottom === 'long' && !dress ? .7 : .46;
    const geo = new THREE.CylinderGeometry(.26, .48, len, 14).toNonIndexed(); geo.computeVertexNormals();
    const k = add(geo, dress ? l.oc : l.bc, 0, stand ? .98 - len / 2 : .84, stand ? 0 : .16); if (!stand) k.rotation.x = -1.1;
  }
  line(orb(.5, skin, 0, 2.02, 0));
  const f = new THREE.Mesh(new THREE.SphereGeometry(.507, 32, 24, Math.PI / 2 - .9, 1.8, .9, 1.6), new THREE.MeshBasicMaterial({ map: faceTex(l), transparent: true }));
  f.position.y = 2.02; g.add(f);
  // lọn tóc cong, thuôn nhọn ở đuôi; y tính từ tâm đầu
  const lock = (pts, r) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, zz]) => new THREE.Vector3(x, y + 2.02, zz ?? Math.sqrt(Math.max(.02, .31 - x * x - y * y)))));
    const geo = new THREE.TubeGeometry(curve, 14, r, 8), p = geo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i <= 14; i++) {
      const c = curve.getPointAt(i / 14), k = 1 - .9 * (i / 14) ** 2;
      for (let j = 0; j <= 8; j++) { const n = i * 9 + j; v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c); p.setXYZ(n, v.x, v.y, v.z); }
    }
    return add(geo, l.hc, 0, 0, 0);
  };
  const top = add(new THREE.SphereGeometry(.575, 32, 16, 0, Math.PI * 2, 0, 1.2), l.hc, 0, 2.05, 0); top.rotation.x = -.35; line(top);
  orb(.54, l.hc, 0, 2.05, -.11);
  const H = l.hair, B = l.bg;
  if (B === 'soft') for (const x of [-.3, -.19, -.08, .04, .16, .28]) lock([[x * .4, .48], [x * .9, .32], [x * 1.08, .13]], .065);
  if (B === 'round') for (let i = -5; i <= 5; i++) lock([[i * .045, .49], [i * .075, .32], [i * .068, .14]], .075);
  if (B === 'side') {
    for (let i = 0; i < 6; i++) lock([[-.14, .5], [.04 + i * .05, .37 - i * .025], [.2 + i * .05, .2 - i * .07]], .085);
    for (const s of [-1, 1]) lock([[s * .2, .46], [s * .44, .12], [s * .47, -.2], [s * .39, -.5]], .1);
  }
  if (B === 'curtain') for (const s of [-1, 1]) for (let j = 0; j < 4; j++) lock([[s * .02, .5], [s * (.15 + j * .05), .37 - j * .03], [s * (.34 + j * .04), .14 - j * .1]], .08);
  if (B === 'mmessy') for (let i = -3; i <= 3; i++) lock([[i * .07, .49], [i * .11 + .05, .35], [i * .12 + (i % 2 ? .08 : -.04), .19]], .09);
  if (B === 'mside') for (let i = 0; i < 6; i++) lock([[-.26, .46], [-.02 + i * .06, .39 - i * .012], [.22 + i * .045, .25 - i * .025]], .09);
  if (B === 'mmid') for (const s of [-1, 1]) for (let j = 0; j < 3; j++) lock([[s * .03, .5], [s * (.18 + j * .08), .39], [s * (.3 + j * .08), .19 - j * .05]], .095);
  // mảng tóc sau gáy liền mượt, pts là [bán kính, độ cao tính từ tâm đầu]
  const back = (pts, from = .5, span = 1) => {
    const curve = new THREE.SplineCurve(pts.map(p => new THREE.Vector2(...p)));
    const m = add(new THREE.LatheGeometry(curve.getPoints(24), 32, Math.PI * from, Math.PI * span), l.hc, 0, 2.02, -.03);
    m.material.side = THREE.DoubleSide; m.scale.z = .85; return m;
  };
  if (H === 'long') back([[.56, .05], [.62, -.4], [.57, -.75], [.6, -1], [.5, -1.08]]);
  if (H === 'wavy') back([[.56, .05], [.7, -.25], [.56, -.5], [.72, -.76], [.6, -.94], [.66, -1.1]]);
  if (H === 'short' || H === 'spiky') back([[.575, .08], [.53, -.14], [.4, -.28]], .58, .84);
  if (H === 'twoblock') back([[.57, .1], [.52, 0], [.46, -.06]], .6, .8);
  if (H === 'wolf') back([[.575, .08], [.5, -.18], [.46, -.36], [.62, -.5]], .56, .88);
  if ((H === 'long' || H === 'wavy') && B !== 'side') for (const s of [-1, 1]) lock([[s * .3, .4], [s * .48, -.05], [s * .44, -.45], [s * .4, -.75]], .09);
  if (H === 'bob') for (let i = -4; i <= 4; i++) { const t = i * .48, x = Math.sin(t), zz = -Math.cos(t); lock([[x * .4, .34, zz * .4], [x * .65, -.1, zz * .6], [x * .42, -.42, zz * .38]], .19); }
  if (H === 'twin') for (const s of [-1, 1]) { for (const d of [-.1, .1]) lock([[s * .48, .2, -.15], [s * (.82 + d), -.2, -.1], [s * (.7 + d), -.95, d]], .17); orb(.12, l.tc, s * .52, 2.24, -.15); }
  if (H === 'pony') { for (const d of [-.14, 0, .14]) lock([[0, .42, -.42], [d, .4, -.86], [d * 2, -.2, -.82], [d, -.85, -.58]], .18); orb(.14, l.tc, 0, 2.46, -.47); }
  if (H === 'twoblock') orb(.45, l.hc, 0, 2.38, -.04).scale.set(1.15, .65, 1.15);
  if (H === 'spiky') for (let i = -3; i <= 3; i++) cone(.2, .48, l.hc, i * .14, 2.6 - Math.abs(i) * .07, -.08).rotation.z = -i * .3;
  if (l.outfit === 'aodai') { for (const s of [1, -1]) box(.38, .85, .05, l.oc, 0, .75, s * .26, g); add(new THREE.CylinderGeometry(.16, .18, .14, 16), l.oc, 0, 1.55, 0); }
  if (l.outfit === 'vest') { box(.22, .4, .05, '#ffffff', 0, 1.3, .25, g); box(.07, .3, .04, '#1b1324', 0, 1.26, .29, g); for (const s of [-1, 1]) box(.1, .46, .05, '#252a3d', s * .14, 1.3, .27, g).rotation.z = -s * .2; }
  if (l.outfit === 'sport') { box(.46, .09, .06, '#ffffff', 0, 1.34, .25, g); box(.06, .5, .06, '#ffffff', 0, 1.18, .27, g); for (const s of [-1, 1]) add(new THREE.TorusGeometry(.1, .025, 6, 16), '#ffffff', s * .39, 1.08, 0).rotation.x = 1.57; }
  if (l.outfit === 'dress') { add(new THREE.ConeGeometry(.48, .6, 24), l.oc, 0, .9, 0); box(.45, .08, .08, '#ffffff', 0, 1.14, .23, g); }
  if (l.acc === 'glasses') { for (const s of [-1, 1]) add(new THREE.TorusGeometry(.13, .018, 8, 24), '#1b1324', s * .18, 2.01, .53); box(.1, .025, .025, '#1b1324', 0, 2.03, .54, g); }
  if (l.acc === 'cat') for (const s of [-1, 1]) { cone(.18, .34, l.hc, s * .32, 2.62, 0).rotation.z = -s * .35; cone(.09, .2, '#ff9db0', s * .32, 2.61, .1).rotation.z = -s * .35; }
  if (l.acc === 'cap') { add(new THREE.SphereGeometry(.6, 32, 12, 0, Math.PI * 2, 0, 1), '#d63f55', 0, 2.1, -.03); box(.5, .05, .35, '#d63f55', 0, 2.43, .55, g); }
  if (l.acc === 'bow') { for (const s of [-1, 1]) cone(.13, .28, '#ff5d7a', .3 + s * .13, 2.54, .18).rotation.z = s * 1.57; orb(.07, '#d63f55', .3, 2.54, .2); }
  if (o === 'blazer' || o === 'cardigan') {
    box(.2, .34, .04, '#ffffff', 0, 1.34, .25, g); for (const s of [-1, 1]) box(.09, .4, .05, l.oc, s * .13, 1.34, .28, g).rotation.z = -s * .25;
    for (let i = 0; i < (o === 'blazer' ? 2 : 3); i++) orb(.028, '#e0d6c4', 0, 1.14 - i * .1, .27);
  }
  if (o === 'shirt' || o === 'blazer' || o === 'cardigan') for (const s of [-1, 1]) box(.13, .08, .05, '#ffffff', s * .09, 1.51, .26, g).rotation.z = s * .4;
  if (o === 'gakuran') { add(new THREE.CylinderGeometry(.17, .2, .14, 16), l.oc, 0, 1.55, 0); for (let i = 0; i < 4; i++) orb(.03, '#d9b45a', 0, 1.42 - i * .13, .27); }
  if (l.nk === 'tie') { box(.08, .3, .04, l.tc, 0, 1.3, .31, g); box(.1, .07, .05, l.tc, 0, 1.47, .31, g); }
  if (l.nk === 'bow') { for (const s of [-1, 1]) cone(.08, .18, l.tc, s * .09, 1.43, .32).rotation.z = s * 1.57; orb(.04, l.tc, 0, 1.43, .34); }
  if (l.outfit === 'sailor') { box(.5, .2, .08, '#ffffff', 0, 1.42, .23, g); box(.5, .05, .09, '#24345c', 0, 1.36, .24, g); for (const s of [-1, 1]) cone(.08, .2, '#e8455f', s * .09, 1.28, .3).rotation.z = s * 1.57; }
  if (l.outfit === 'hoodie') { add(new THREE.TorusGeometry(.2, .08, 8, 24), l.oc, 0, 1.48, -.02).rotation.x = 1.57; box(.32, .16, .06, '#ffffff', 0, 1.1, .25, g); }
}
const STYLES = {
  f: { hair: { long: 'Dài thẳng', wavy: 'Dài xoăn', bob: 'Bob cúp', twin: 'Hai bím', pony: 'Đuôi ngựa' }, bg: { side: 'Side bangs', soft: 'Mái thưa', round: 'Mái ngố cong', curtain: 'Mái bay', none: 'Không mái' } },
  m: { hair: { short: 'Ngắn', twoblock: 'Two block', wolf: 'Wolf cut', spiky: 'Dựng' }, bg: { mmessy: 'Mái rối', mside: 'Mái lệch', mmid: 'Rẽ ngôi', none: 'Không mái' } } };
const fill = () => { for (const k of ['hair', 'bg']) $(k).replaceChildren(...Object.entries(STYLES[$('sex').value][k]).map(([v, n]) => new Option(n, v))); };
fill();
const myLook = () => Object.fromEntries(['sex', 'bg', 'ey', 'mo', 'hair', 'outfit', 'bottom', 'nk', 'acc', 'hc', 'ec', 'oc', 'tc', 'bc', 'kc', 'sc'].map(k => [k, $(k).value]));
const festive = new THREE.Group(); scene.add(festive);
let theme = 'none';
function decorate(kind) {
  if (kind === theme) return;
  theme = kind; festive.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); festive.clear();
  const b = (w, h, d, c, x, y, z) => box(w, h, d, c, x, y, z, festive), o = (r, c, x, y, z) => ball(r, c, x, y, z, festive);
  const cone = (r, h, c, x, y, z) => mesh(new THREE.ConeGeometry(r, h, 16), c, x, y, z, festive);
  const colors = ['#e8455f', '#f2c14e', '#3d8fd1', '#57a86b'];
  if (kind === 'party') {
    b(24, .04, .04, '#ffffff', 0, 10.5, -12.75);
    for (let i = 0; i < 24; i++) cone(.3, .6, colors[i % 4], -11.5 + i, 10.2, -12.7).rotation.x = Math.PI;
    for (const x of [-9, 9]) for (let i = 0; i < 5; i++) { const px = x + Math.sin(i * 2) * .8, py = 6 + (i % 3) * .8; o(.55, colors[i % 4], px, py, -12 + i * .1).scale.y = 1.2; b(.02, 1.5, .02, '#ffffff', px, py - 1.4, -12 + i * .1); }
  }
  if (kind === 'noel') {
    b(.4, 1, .4, '#7a5234', 8.8, .5, -11);
    for (let i = 0; i < 3; i++) cone(1.5 - i * .35, 1.6, '#2f7a4a', 8.8, 1.7 + i * .9, -11);
    for (let i = 0; i < 12; i++) { const t = i * 2.4, r = 1.15 - i * .075; o(.13, colors[i % 3], 8.8 + Math.sin(t) * r, 1.3 + i * .24, -11 + Math.cos(t) * r); }
    o(.25, '#ffd84a', 8.8, 4.55, -11);
    for (let i = 0; i < 25; i++) o(.12, colors[i % 4], -12 + i, 10.4 - Math.abs(Math.sin(i * .8)) * .35, -12.7);
  }
  if (kind === 'tet') {
    for (const x of [-8.8, -5.5, 5.5, 8.8]) { b(.03, .7, .03, '#f2c14e', x, 10.65, -12.5); o(.55, '#d62f2f', x, 9.9, -12.4).scale.y = .8; b(.5, .1, .5, '#f2c14e', x, 10.33, -12.4); b(.08, .5, .08, '#f2c14e', x, 9.2, -12.4); }
    b(1, .9, 1, '#a8432f', 8.8, .45, -11); b(.18, 2, .18, '#6b4a38', 8.8, 1.8, -11);
    for (let i = 0; i < 40; i++) o(.14, '#ffd21f', 8.8 + Math.sin(i * 2.4) * (i % 7) * .2, 2 + i * .065, -11 + Math.cos(i * 2.4) * (i % 5) * .2);
  }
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
    if (u.teacher) {
      g.position.copy(teacherPos(t++)); desk('#8a5a3a', 0, 0, g).scale.x = 1.35;
      box(.85, .12, .7, '#7d2f3a', 0, .55, -.85, g); box(.85, .9, .12, '#7d2f3a', 0, 1.05, -1.2, g);
    }
    else { g.position.copy(seatPos(u.seat)); desk(u.color, 0, 0, g); }
    const z = u.teacher ? -.8 : .8;
    const own = mode === 'me' && u.id === me;
    if (!own) avatar(g, u.look, z, u.teacher, u.hand);
    let face;
    for (const pub of parts.find(p => p.identity === u.id)?.trackPublications.values() || []) {
      if (!pub.track || pub.isMuted || pub.track.kind !== 'video') continue;
      live.add(pub.track.sid);
      if (pub.source === 'screen_share') screen = videoTex(pub.track); else face = videoTex(pub.track);
    }
    if (face && !own) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: face, alphaMap: circle, transparent: true, toneMapped: false }));
      s.scale.set(1.3, 1.3, 1); u.teacher ? s.position.set(-1.6, 2.3, z) : s.position.set(0, 3.85, z); g.add(s);
    }
    const n = label((u.hand ? '✋ ' : '') + u.name); n.position.set(0, 2.95, z); if (!own) g.add(n);
    const cone = (r, h, c, x, y, zz) => mesh(new THREE.ConeGeometry(r, h, 16), c, x, y, zz, g);
    if (u.item === 'cat') { ball(.2, '#f0a95a', .55, 1.22, 0, g); ball(.15, '#f0a95a', .55, 1.47, .05, g); for (const s of [-1, 1]) { cone(.06, .12, '#f0a95a', .55 + s * .09, 1.62, .05); ball(.025, '#222222', .55 + s * .06, 1.49, .19, g); } }
    if (u.item === 'tea') { mesh(new THREE.CylinderGeometry(.14, .11, .36, 16), '#d9a873', .6, 1.23, 0, g); box(.3, .05, .3, '#ffffff', .6, 1.43, 0, g); box(.035, .25, .035, '#d63f55', .63, 1.55, 0, g); }
    if (u.item === 'laptop') { box(.65, .04, .45, '#9aa3ad', 0, 1.07, -.05, g); box(.65, .42, .04, '#9aa3ad', 0, 1.29, -.29, g); box(.57, .34, .02, '#6fc3ff', 0, 1.29, -.26, g); }
    if (u.item === 'bear') { ball(.19, '#a8713f', .58, 1.22, 0, g); ball(.15, '#a8713f', .58, 1.47, 0, g); for (const s of [-1, 1]) { ball(.065, '#a8713f', .58 + s * .12, 1.6, 0, g); ball(.022, '#222222', .58 + s * .055, 1.5, .14, g); } ball(.06, '#e8c9a0', .58, 1.43, .14, g); }
    if (u.item === 'globe') { box(.26, .05, .26, '#7a5234', .6, 1.08, 0, g); box(.04, .14, .04, '#7a5234', .6, 1.17, 0, g); ball(.2, '#3d8fd1', .6, 1.42, 0, g); ball(.09, '#57a86b', .66, 1.49, .12, g); ball(.08, '#57a86b', .52, 1.36, .14, g); }
    if (u.item === 'cake') { mesh(new THREE.CylinderGeometry(.24, .24, .2, 20), '#ffd1dc', .55, 1.15, 0, g); mesh(new THREE.CylinderGeometry(.25, .25, .05, 20), '#ffffff', .55, 1.27, 0, g); ball(.06, '#d63f55', .55, 1.34, 0, g); }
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
  const p = lk?.localParticipant;
  if (!p) return alert('Chưa kết nối được âm thanh và hình ảnh. Hãy rời lớp rồi vào lại.');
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
  $('access').value = state.lobby ? 'review' : 'open';
  $('panel').classList.toggle('on', state.pending.length > 0);
  $('waiting').replaceChildren(...state.pending.map(p => {
    const row = document.createElement('div'), n = document.createElement('span'); row.className = 'row';
    n.textContent = p.name + ' đang chờ'; row.append(n);
    for (const [t, text] of [['admit', 'Duyệt'], ['deny', 'Từ chối']]) {
      const b = document.createElement('button'); b.textContent = text; b.onclick = () => send({ t, id: p.id }); row.append(b);
    }
    return row;
  }));
  $('limit').value = state.limit; $('wall').value = state.wall; $('floor').value = state.floor;
  wallMat.color.set(state.wall); floorMat.color.set(state.floor);
  $('deco').value = state.deco || 'none'; decorate($('deco').value);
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
  s.onopen = () => send({ t: 'join', name: $('name').value, room: $('room').value, key: teaching() ? $('key').value : '', look: myLook() });
  s.onmessage = async ({ data }) => {
    const m = JSON.parse(data);
    if (m.t === 'welcome') { me = m.id; $('join').hidden = true; $('bar').hidden = false; view(false); }
    if (m.t === 'state') { state = m; ui(); draw(); aim(); }
    if (m.t === 'token') media(m).catch(x => alert('Lỗi kết nối âm thanh/hình: ' + x.message));
    if (m.t === 'wait') $('err').textContent = 'Đang chờ giáo viên duyệt…';
    if (m.t === 'react') react(m);
    if (m.t === 'warn') alert(m.text);
    if (m.t === 'chat') $('log').append(`${m.name}: ${m.text}\n`);
    if (m.t === 'mute') { await lk?.localParticipant.setMicrophoneEnabled(false); buttons(); }
    if (m.t === 'error') { reason = m.text; s.close(); }
  };
  s.onclose = () => {
    if (s !== ws) return;
    epoch++; lk?.disconnect(); lk = state = null; dispose(); $('tray').hidden = $('views').hidden = true;
    $('join').hidden = false; $('bar').hidden = $('side').hidden = true; $('err').textContent = reason; view(true);
  };
};
$('leave').onclick = () => ws.close();
$('hand').onclick = () => send({ t: 'hand' });
$('panel').onclick = () => $('side').hidden = !$('side').hidden;
$('color').onchange = $('item').onchange = () => send({ t: 'decor', color: $('color').value, item: $('item').value });
$('access').onchange = () => send({ t: 'lobby', on: $('access').value === 'review' });
$('limit').onchange = () => send({ t: 'limit', limit: $('limit').value });
$('wall').onchange = $('floor').onchange = $('deco').onchange = () => send({ t: 'room', wall: $('wall').value, floor: $('floor').value, deco: $('deco').value });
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
const teaching = () => $('join').elements.role.value === 't';
let spin = 0, preview;
function view(choosing) {
  const w = innerWidth, h = innerHeight, tall = h > w;
  if (choosing) {
    camera.fov = 55; camera.zoom = 1; dispose(); const g = new THREE.Group(); g.position.set(0, .8, -9); people.add(g); avatar(g, myLook(), 0, true); g.rotation.y = spin; preview = g;
    camera.position.set(0, 3, -2.8); camera.lookAt(0, 2.1, -9);
    camera.setViewOffset(w, h, tall ? 0 : -Math.min(150, w * .25), tall ? h * .25 : 0, w, h);
  } else { camera.clearViewOffset(); yaw = pitch = 0; aim(); }
}
// Vị trí đứng yên, người dùng chỉ xoay đầu trong giới hạn
const limits = { board: [.35, .2], class: [.6, .25], me: [1.8, .5] };
function aim() {
  const u = state?.users.find(x => x.id === me); if (!u) return;
  let from = new THREE.Vector3(0, 9, 16), to = new THREE.Vector3(0, 2, -3);
  camera.fov = 55;
  if (mode === 'board') {
    from.set(0, 5.6, 0); to.set(0, 5.6, -12.7);
    camera.fov = Math.max(35, THREE.MathUtils.radToDeg(2 * Math.atan(7.6 / 12.7 / camera.aspect)));
  }
  if (mode === 'me') {
    if (u.teacher) { const i = state.users.filter(x => x.teacher).indexOf(u); from = teacherPos(i).add(new THREE.Vector3(0, 2.2, -.9)); to.set(0, 1, 3); }
    else { from = seatPos(u.seat).add(new THREE.Vector3(0, 2.4, 1)); to.set(from.x * .5, 4, -12.7); }
  }
  const d = to.sub(from).normalize(), [maxY, maxP] = limits[mode];
  const extra = (1 - 1 / Math.max(1, camera.zoom)) * .6;
  yaw = THREE.MathUtils.clamp(yaw, -maxY - extra, maxY + extra); pitch = THREE.MathUtils.clamp(pitch, -maxP - extra, maxP + extra);
  const y = Math.atan2(d.x, d.z) + yaw, p = Math.asin(d.y) + pitch;
  camera.position.copy(from);
  camera.lookAt(from.x + Math.sin(y) * Math.cos(p), from.y + Math.sin(p), from.z + Math.cos(y) * Math.cos(p));
  camera.updateProjectionMatrix();
  for (const b of $('views').children) b.classList.toggle('on', b.dataset.v === mode);
}
const touches = new Map(), el = renderer.domElement;
const gap = () => { const [p, q] = [...touches.values()]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
const zoomBy = k => { camera.zoom = THREE.MathUtils.clamp(camera.zoom * k, 1, 3.5); aim(); };
el.addEventListener('pointerdown', e => {
  el.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size > 1) down = null;
});
el.addEventListener('pointermove', e => {
  const old = touches.get(e.pointerId); if (!old) return;
  if (!state) {
    spin += (e.clientX - old[0]) * .012; if (preview) preview.rotation.y = spin;
    touches.set(e.pointerId, [e.clientX, e.clientY]); return;
  }
  const before = touches.size === 2 && gap();
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (before) return zoomBy(gap() / before);
  if (touches.size > 1) return;
  yaw += (e.clientX - old[0]) * .004 / camera.zoom; pitch += (e.clientY - old[1]) * .003 / camera.zoom; aim();
});
for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, e => touches.delete(e.pointerId));
el.addEventListener('wheel', e => { e.preventDefault(); if (state) zoomBy(Math.exp(-e.deltaY * .001)); }, { passive: false });
$('angle').onclick = () => { $('views').hidden = !$('views').hidden; $('tray').hidden = true; };
$('views').onclick = e => { const v = e.target.dataset.v; if (!v) return; mode = v; yaw = pitch = 0; camera.zoom = 1; $('views').hidden = true; draw(); aim(); };
$('join').oninput = e => {
  if (e.target.id === 'sex') fill();
  $('key').hidden = !teaching(); $('key').required = teaching();
  try { localStorage.look = JSON.stringify(myLook()); } catch {}
  if (!$('join').hidden && !state) view(true);
};
try { const saved = JSON.parse(localStorage.look); $('sex').value = saved.sex || 'f'; fill(); for (const [k, v] of Object.entries(saved)) $(k).value = v; } catch {}
for (const s of $('join').querySelectorAll('select')) if (s.selectedIndex < 0) s.selectedIndex = 0;
addEventListener('resize', () => !$('join').hidden ? view(true) : aim());
view(true);
const flying = [];
function react({ id, name, e }) {
  const d = document.createElement('div'), n = document.createElement('small');
  d.className = 'fly'; d.textContent = e; n.textContent = name; d.append(n);
  d.style.left = 5 + Math.random() * 25 + '%'; d.onanimationend = () => d.remove(); document.body.append(d);
  const u = state?.users.find(x => x.id === id); if (!u) return;
  const teachers = state.users.filter(x => x.teacher);
  const p = u.teacher ? teacherPos(teachers.indexOf(u)).add(new THREE.Vector3(0, 0, -.8)) : seatPos(u.seat).add(new THREE.Vector3(0, 0, .8));
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(128, 128, g => { g.font = '96px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 70); }), transparent: true, depthTest: false }));
  s.position.set(p.x, p.y + 3.3, p.z); scene.add(s); flying.push({ s, t: performance.now() });
}
$('react').onclick = () => $('tray').hidden = !$('tray').hidden;
$('tray').onclick = e => { const b = e.target.closest('button'); if (b) { send({ t: 'react', e: b.textContent }); $('tray').hidden = true; } };
renderer.setAnimationLoop(now => {
  people.traverse(o => { if (o.userData.wave) o.rotation.z = -.6 + Math.sin(now / 160) * .25; });
  for (let i = flying.length - 1; i >= 0; i--) {
    const { s, t } = flying[i], k = (performance.now() - t) / 2500;
    s.position.y += .012; s.scale.setScalar(Math.min(1, k * 6)); s.material.opacity = Math.min(1, 2 - 2 * k);
    if (k >= 1) { scene.remove(s); s.material.map.dispose(); s.material.dispose(); flying.splice(i, 1); }
  } renderer.render(scene, camera); });
