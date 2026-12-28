import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'crypto';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';

const { LIVEKIT_URL: URL_, LIVEKIT_API_KEY: KEY, LIVEKIT_API_SECRET: SECRET, TEACHER_KEY, PORT = 3000 } = process.env;
if (!URL_ || !KEY || !SECRET || !TEACHER_KEY) throw new Error('Thiếu cấu hình (biến môi trường)');
const svc = new RoomServiceClient(URL_.replace(/^ws/, 'http'), KEY, SECRET);
const app = express(); app.get('/', (q, s) => s.sendFile('index.html', { root: process.cwd() }));
app.get('/app.js', (q, s) => s.sendFile('app.js', { root: process.cwd() }));
const http = createServer(app);
const wss = new WebSocketServer({ server: http, maxPayload: 4096 });
const rooms = new Map();
const MAX = 46, ITEMS = ['none', 'flower', 'books', 'lamp', 'cat', 'tea', 'laptop', 'bear', 'globe', 'cake'];
const color = c => /^#[0-9a-f]{6}$/i.test(c);
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const cast = (r, m) => r.users.forEach(u => send(u.ws, m));
const sync = r => r.users.forEach(me => send(me.ws, { t: 'state', lobby: r.lobby, pending: me.teacher ? [...r.pending.values()].map(({ id, name }) => ({ id, name })) : [], limit: r.limit, wall: r.wall, floor: r.floor, deco: r.deco,
  users: [...r.users.values()].map(({ ws, ...u }) => u) }));
const freeSeat = r => [...Array(45).keys()].find(i => ![...r.users.values()].some(u => u.seat === i));

async function token(r, u) {
  const at = new AccessToken(KEY, SECRET, { identity: u.id, name: u.name, ttl: '6h' });
  const src = [TrackSource.CAMERA, TrackSource.MICROPHONE];
  if (u.teacher) src.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  at.addGrant({ roomJoin: true, room: r.name, canPublishSources: src });
  send(u.ws, { t: 'token', url: URL_, token: await at.toJwt() });
}

const full = (r, teacher) => r.users.size >= r.limit - (teacher || [...r.users.values()].some(x => x.teacher) ? 0 : 1);
async function enter(r, u) {
  r.pending.delete(u.id);
  u.seat = u.teacher ? null : freeSeat(r); r.users.set(u.id, u);
  send(u.ws, { t: 'welcome', id: u.id }); sync(r); await token(r, u);
}

wss.on('connection', ws => {
  let r, u;
  ws.on('message', async raw => {
    try {
      const m = JSON.parse(raw);
      if (!u) {
        if (m.t !== 'join') return;
        const name = String(m.name || '').trim().slice(0, 30), id = String(m.room || '').trim().slice(0, 30);
        if (!name || !id) return send(ws, { t: 'error', text: 'Hãy nhập tên và mã phòng.' });
        if (m.key && m.key !== TEACHER_KEY) return send(ws, { t: 'error', text: 'Sai mật khẩu giáo viên.' });
        r = rooms.get(id) || { name: id, limit: MAX, wall: '#dbe7e4', floor: '#b98a5a', deco: 'none', users: new Map(), pending: new Map(), lobby: false };
        const teacher = !!m.key;
        const hasTeacher = [...r.users.values()].some(x => x.teacher);
        // giữ sẵn 1 chỗ cho giáo viên
        if (r.users.size >= r.limit - (teacher || hasTeacher ? 0 : 1)) return send(ws, { t: 'error', text: 'Phòng đã đầy.' });
        u = { ws, id: randomUUID(), name, teacher, seat: teacher ? null : freeSeat(r), color: '#c99a63', item: 'none', hand: false };
        const l = m.look || {}, pick = (v, a) => a.includes(v) ? v : a[0];
        u.look = { bg: pick(l.bg, ['soft','round','side','curtain','none','mmessy','mside','mmid']), ey: pick(l.ey, ['round', 'sleepy', 'sharp']), mo: pick(l.mo, ['smile', 'flat', 'open', 'cat']), hair: pick(l.hair, ['long','wavy','bob','twin','pony','short','spiky','twoblock','wolf']), outfit: pick(l.outfit, ['blazer', 'cardigan', 'shirt', 'gakuran', 'hoodie', 'sailor', 'vest', 'aodai', 'sport', 'dress']), bottom: pick(l.bottom, ['pleated', 'long', 'pants', 'shorts']), nk: pick(l.nk, ['tie', 'bow', 'none']), acc: pick(l.acc, ['none', 'glasses', 'cat', 'cap', 'bow']),
          hc: color(l.hc) ? l.hc : '#2b2326', ec: color(l.ec) ? l.ec : '#5a6b8c', oc: color(l.oc) ? l.oc : '#2f3a45', tc: color(l.tc) ? l.tc : '#a83242', bc: color(l.bc) ? l.bc : '#343d49', kc: color(l.kc) ? l.kc : '#f2f2f2', sc: color(l.sc) ? l.sc : '#6b4a38' };
        rooms.set(id, r);
        if (r.lobby && !teacher) {
          if (r.pending.size >= 60) { u = null; return send(ws, { t: 'error', text: 'Phòng chờ đã đầy.' }); }
          r.pending.set(u.id, u); send(ws, { t: 'wait' }); return sync(r);
        }
        return await enter(r, u);
      }
      if (!r.users.has(u.id)) return;
      if (m.t === 'seat' && !u.teacher && Number.isInteger(m.seat) && m.seat >= 0 && m.seat < 45
          && ![...r.users.values()].some(x => x.seat === m.seat)) u.seat = m.seat;
      else if (m.t === 'decor' && color(m.color) && ITEMS.includes(m.item)) { u.color = m.color; u.item = m.item; }
      else if (m.t === 'hand') u.hand = !u.hand;
      else if (m.t === 'react') return ['👍', '❤️', '😂', '😮', '👏', '🎉'].includes(m.e) && cast(r, { t: 'react', id: u.id, name: u.name, e: m.e });
      else if (m.t === 'chat') return cast(r, { t: 'chat', name: u.name, text: String(m.text).slice(0, 500) });
      else if (u.teacher) {
        const x = r.users.get(m.id);
        if (m.t === 'room' && color(m.wall) && color(m.floor)) { r.wall = m.wall; r.floor = m.floor; if (['none', 'party', 'noel', 'tet'].includes(m.deco)) r.deco = m.deco; }
        else if (m.t === 'lobby') {
          r.lobby = !!m.on;
          if (!r.lobby) for (const p of [...r.pending.values()]) if (!full(r, false)) await enter(r, p);
        } else if (m.t === 'admit' && r.pending.has(m.id)) {
          if (full(r, false)) return send(ws, { t: 'warn', text: 'Lớp đã đầy.' });
          return await enter(r, r.pending.get(m.id));
        } else if (m.t === 'deny' && r.pending.has(m.id)) {
          const p = r.pending.get(m.id); r.pending.delete(m.id);
          send(p.ws, { t: 'error', text: 'Giáo viên chưa cho bạn vào lớp.' }); p.ws.close();
        }
        else if (m.t === 'limit') r.limit = Math.max(2, r.users.size, Math.min(MAX, Number(m.limit) | 0));
        else if (m.t === 'role' && x && x !== u) {
          x.teacher = !x.teacher; x.seat = x.teacher ? null : freeSeat(r); await token(r, x);
        } else if (m.t === 'mute' && x) send(x.ws, { t: 'mute' });
        else if (m.t === 'kick' && x && x !== u) {
          await svc.removeParticipant(r.name, x.id).catch(() => {});
          send(x.ws, { t: 'error', text: 'Bạn đã được mời ra khỏi lớp.' }); x.ws.close();
        } else return;
      } else return;
      sync(r);
    } catch (e) { console.error(e.message); send(ws, { t: 'warn', text: 'Máy chủ gặp lỗi: ' + e.message }); }
  });
  ws.on('close', () => {
    if (!u) return;
    r.users.delete(u.id); r.pending.delete(u.id);
    if (r.users.size) return sync(r);
    if (rooms.get(r.name) !== r) return;
    rooms.delete(r.name);
    r.pending.forEach(p => { send(p.ws, { t: 'error', text: 'Lớp đã đóng.' }); p.ws.close(); });
  });
});
http.listen(PORT, () => console.log(`http://localhost:${PORT}`));
