// CAPTAIN AIRLINE — ตัวเชื่อมไลฟ์ TikTok → หน้าเกม
// ใช้: node server.mjs <ชื่อผู้ใช้ TikTok ไม่ต้องมี @>
// แล้วเปิด http://localhost:3000 ใน TikTok LIVE Studio / OBS (Browser Source)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { WebcastPushConnection } from 'tiktok-live-connector/legacy';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const USERNAME = (process.argv[2] || process.env.TIKTOK_USERNAME || '').replace(/^@/, '');

// ---------- เว็บเซิร์ฟเวอร์สำหรับหน้าเกม ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const PUBLIC = path.join(DIR, 'public');

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.normalize(path.join(PUBLIC, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });
let lastStatus = { type: 'status', state: USERNAME ? 'connecting' : 'no-username', username: USERNAME };

function broadcast(msg) {
  const s = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(s);
}
function setStatus(state, extra = {}) {
  lastStatus = { type: 'status', state, username: USERNAME, ...extra };
  broadcast(lastStatus);
  console.log(`[สถานะ] ${state}`, extra.message || '');
}
wss.on('connection', ws => ws.send(JSON.stringify(lastStatus)));

server.listen(PORT, () => {
  console.log(`\n✈  หน้าเกม: http://localhost:${PORT}`);
  console.log(`   โหมดทดลอง (บอทจำลอง): http://localhost:${PORT}/?demo=1\n`);
});

// ---------- เชื่อมไลฟ์ TikTok ----------
const user = d => ({
  id: d.uniqueId || d.userId || d.nickname || 'unknown',
  name: d.nickname || d.uniqueId || 'ผู้โดยสาร',
  handle: d.uniqueId || '',
  avatar: d.profilePictureUrl || '',
});

if (!USERNAME) {
  console.log('ยังไม่ได้ใส่ชื่อผู้ใช้ TikTok — ใช้ได้เฉพาะโหมดทดลอง (?demo=1)');
  console.log('ตัวอย่าง: node server.mjs ชื่อไลฟ์ของคุณ\n');
} else {
  const conn = new WebcastPushConnection(USERNAME, { processInitialData: false });
  let retry = 0;

  const connect = async () => {
    setStatus('connecting');
    try {
      const st = await conn.connect();
      retry = 0;
      setStatus('connected', { roomId: st.roomId });
    } catch (e) {
      retry++;
      const wait = Math.min(60, 5 * retry);
      setStatus('error', { message: `${e?.message || e} — ลองใหม่ใน ${wait} วิ (ไลฟ์เปิดอยู่หรือยัง?)` });
      setTimeout(connect, wait * 1000);
    }
  };

  conn.on('chat', d => broadcast({ type: 'chat', user: user(d), text: d.comment || '' }));
  conn.on('gift', d => {
    // ของขวัญแบบกดรัว (giftType 1) จะส่งมาหลายครั้ง — นับเฉพาะตอนจบชุด
    if (d.giftType === 1 && !d.repeatEnd) return;
    broadcast({ type: 'gift', user: user(d), gift: d.giftName || 'ของขวัญ', count: d.repeatCount || 1, diamonds: (d.diamondCount || 0) * (d.repeatCount || 1) });
  });
  conn.on('follow', d => broadcast({ type: 'follow', user: user(d) }));
  conn.on('like', d => broadcast({ type: 'like', user: user(d), count: d.likeCount || 1 }));
  conn.on('streamEnd', () => setStatus('ended', { message: 'ไลฟ์จบแล้ว' }));
  conn.on('disconnected', () => { setStatus('disconnected'); setTimeout(connect, 5000); });
  conn.on('error', e => console.log('[error]', e?.info || e?.message || e));

  connect();
}
