// SPDX-License-Identifier: AGPL-3.0-or-later
// CSE oneM2M tách theo nhóm CSF (bài báo 3, giai đoạn 2). Cùng một mã chạy theo hai cách:
//   ROLE=mono                     một tiến trình giữ mọi nhóm CSF, lời gọi giữa các CSF là gọi hàm
//   ROLE=regsec|subnot|dmr|dmg|misc  mỗi nhóm một CNF, lời gọi giữa các CSF đi qua giao diện CSF (HTTP/JSON, cổng INT_PORT)
// Phần CSE hỗ trợ đủ cho bộ sinh tải: AE (ty 2), container (ty 3), contentInstance (ty 4), subscription (ty 23),
// đọc 'la', discovery (fu=1, ty, lim) và tải ảnh phần mềm của DMG (GET /cse-in/fw/<byte>).
//
// Giao diện CSF (đề xuất cho oneM2M; thân là JSON, mọi thông điệp mang tenant = service subscriber):
//   POST /csf/access    Security -> CSF bất kỳ: {orig, op, target} -> {ok, ae, ttl}   (kết quả được lưu đệm ttl giây)
//   POST /csf/policy    Security -> mọi CSF: {ae, op: "delete"}                     (xoá đệm khi AE bị xoá)
//   POST /csf/event     CSF giữ tài nguyên -> Subscription and Notification: {ri, pi, ty, op, rep, eid, ts}
//   POST /csf/query     Discovery -> CSF giữ tài nguyên: {base, ty, lim} -> {uril}
//   POST /csf/get       CSF bất kỳ -> CSF giữ tài nguyên: {ri} -> {ty, rep} hoặc 404
//   POST /csf/ae        CSF bất kỳ -> Registration: {ae} -> {aei, poa}
// Biến môi trường: ROLE, PORTS (mono: "8001,8002,8003,8004,8005"; CNF: một cổng), INT_PORT (9100),
//   REGSEC_URL, SUBNOT_URL, DMR_URL, DMG_URL, MISC_URL (URL giao diện CSF của các CNF khác), CSE_ID (/cse-in),
//   JOURNAL (tệp ghi nối tiếp các tài nguyên đã tạo, để trống thì không ghi).
// Vòng 2 (S7, cô lập lỗi): mỗi nhóm ghi journal phần trạng thái nó giữ (k: ae, deae, cnt, cin, sub) và đọc lại khi khởi động,
//   nên tiến trình chết rồi chạy lại (cùng pod, journal nằm trong emptyDir) vẫn giữ AE, container, CIN và subscription.
//   POST /fault trên cổng INT_PORT làm tiến trình dừng ngay (process.abort), để gây lỗi trong S7.
// Vòng 2 (S6, giới hạn theo tenant trong SUBNOT): NOTIFY_FAIR=1 thì thông báo vào hàng đợi riêng của từng tenant (khoá là AE gốc
//   của tài nguyên, mỗi tenant một AE ứng dụng trong testbed); bộ phát lấy lần lượt từng tenant, tối đa NOTIFY_INFLIGHT thông báo
//   đang gửi (16), mỗi tenant tối đa NOTIFY_RATE thông báo mỗi giây (0: không giới hạn) và NOTIFY_QMAX thông báo chờ (1000, quá thì bỏ).
// Vòng 3:
//   ROLE=dmrsub giữ DMR và SUBNOT trong một tiến trình (chế độ pool); sự kiện DMR -> SUBNOT là gọi hàm.
//   CSF_TRANSPORT=tcp: giao diện CSF đi qua kết nối TCP giữ lâu tới cổng INT_PORT+1, mỗi thông điệp một khung
//   (4 byte độ dài + JSON {i, k, m}), thay cho một yêu cầu HTTP mỗi lời gọi. CSF_BATCH=1: sự kiện tài nguyên gom trong
//   một vòng lặp sự kiện rồi gửi một lần (/csf/events, {list: [...]}).
//   Migration: GET /state trên INT_PORT trả journal; STATE_FROM=<url giao diện CSF của pod cũ> thì pod mới tải journal
//   đó khi khởi động rồi đọc lại, trước khi mở cổng.
// Bài 1, hướng kết hợp (2026-11-09): chia tenant giữa nhiều bản CSE nguyên khối, mỗi bản một lõi riêng.
//   GET /export?ae=a,b&since=ms trên INT_PORT trả các bản ghi journal của các AE đó từ mốc since (header X-Now là đồng hồ bản này);
//   POST /import (NDJSON) áp các bản ghi đó và ghi vào journal của bản này; POST /release?ae=a,b đánh dấu các AE đã chuyển đi:
//   yêu cầu Mca của chúng được trả lời kèm Connection: close để client mở kết nối mới (đi theo Service mới); POST /claim?ae=a,b bỏ đánh dấu.
//   SHARD_ID (mặc định pid) làm hậu tố của ri để hai bản không sinh trùng ri.
'use strict';
const http = require('http');
const fs = require('fs');
const net = require('net');

const ROLE = process.env.ROLE || 'mono';
const MONO = ROLE === 'mono';
const HAS = new Set(MONO ? ['regsec', 'subnot', 'dmr', 'dmg', 'misc'] : ROLE === 'dmrsub' ? ['dmr', 'subnot'] : [ROLE]);
const TCP = process.env.CSF_TRANSPORT === 'tcp', BATCH = process.env.CSF_BATCH === '1';
const PORTS = (process.env.PORTS || (MONO ? '8001,8002,8003,8004,8005' : '8001')).split(',').map(Number);
const INT_PORT = +(process.env.INT_PORT || 9100);
const BASE = process.env.CSE_ID || '/cse-in';
const PEER = { regsec: process.env.REGSEC_URL, subnot: process.env.SUBNOT_URL, dmr: process.env.DMR_URL, dmg: process.env.DMG_URL, misc: process.env.MISC_URL };
const JF = process.env.JOURNAL;
let journal = null;   // mở khi ghi lần đầu, sau khi đã tải trạng thái (STATE_FROM)
const jw = o => { if (!JF) return; if (!journal) journal = fs.createWriteStream(JF, { flags: 'a' }); journal.write(JSON.stringify({ t: Date.now(), ...o }) + '\n'); };
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
const notifyAgent = new http.Agent({ keepAlive: false, maxSockets: 1024 });
let seq = 0;
const now = () => Date.now();
const ts = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');
const SID = process.env.SHARD_ID || process.pid.toString(36);
const newRi = p => `${p}${(++seq).toString(36)}${SID}`;
const moved = new Set(); const servers = [];
// Yêu cầu thuộc AE đã chuyển: theo đường dẫn (/cse-in/<ae>/...) hoặc theo originator của bộ sinh tải (C<tenant>-lg, C<tenant>d<n> ứng với AE ae-<tenant>).
const isMoved = rq => { if (moved.has(rq.url.split('?')[0].split('/')[2])) return true; const m = String(rq.headers['x-m2m-origin'] || '').match(/^C(t\d+)[-d]/); return !!(m && moved.has('ae-' + m[1])); };

// Thống kê cho hiệu chỉnh: số thao tác, thời gian CPU, số lời gọi CSF và thời gian của chúng, độ trễ phục vụ theo giây.
const stats = { ops: {}, calls: {}, served: [], lag: [], evq: 0, evqMax: 0, started: now() };
const cnt = (o, k, v = 1) => { o[k] = (o[k] || 0) + v; };
const callStat = (k, ms) => { const c = stats.calls[k] || (stats.calls[k] = { n: 0, ms: 0 }); c.n++; c.ms += ms; };

// ---------- Các nhóm CSF: trạng thái riêng của từng nhóm ----------
const reg = { aes: new Map() };            // REGSEC: rn -> {ri, rn, aei, api, poa, ct}
const dmr = { res: new Map() };            // DMR: đường dẫn -> {ty, ri, rn, pi, rep, kids:[]}; CIN giữ tối đa mni bản
const sub = { byTarget: new Map() };       // SUBNOT: đường dẫn đích -> [{ri, rn, nu, net, nct, path}]
const FAIR = process.env.NOTIFY_FAIR === '1', NINF = +(process.env.NOTIFY_INFLIGHT || 16), NRATE = +(process.env.NOTIFY_RATE || 0), NQMAX = +(process.env.NOTIFY_QMAX || 1000);
const nq = new Map(), nOrder = []; let nInf = 0, nRr = 0, nTimer = null;   // hàng đợi thông báo theo tenant
const accessCache = new Map();             // mỗi CNF: `${orig}|${ae}` -> hết hạn (ms)

// Security: quyết định truy cập. Chủ AE (aei) và CAdmin được phép trên cây con của AE.
function accessDecide(m) {
  const ae = reg.aes.get(m.target);
  if (!ae) return { ok: false, code: 404 };
  return { ok: m.orig === 'CAdmin' || m.orig === ae.aei, ae: ae.rn, ttl: 30 };
}
function aeInfo(m) { const ae = reg.aes.get(m.ae); return ae ? { aei: ae.aei, poa: ae.poa } : null; }
// Bài báo 1: biểu diễn đầy đủ của AE (kèm activityPatternElements, "ape") và danh sách AE cho discovery tại CSEBase.
const aeRep = ae => ({ rn: ae.rn, ri: ae.ri, aei: ae.aei, api: ae.api, poa: ae.poa, ty: 2, ct: ae.ct, ...(ae.ape ? { ape: ae.ape } : {}) });
function aeGet(m) { const ae = reg.aes.get(m.ae); return ae ? { code: 200, rep: { 'm2m:ae': aeRep(ae) } } : { code: 404 }; }
function aeList() { return { uril: [...reg.aes.keys()].map(rn => `${BASE}/${rn}`) }; }

// DMR: tạo và đọc tài nguyên dữ liệu; mỗi CIN sinh một sự kiện tài nguyên gửi cho SUBNOT.
function dmrCreate(path, ty, body, orig) {
  const parent = dmr.res.get(path);
  const segs = path.split('/');
  if (!parent && !(segs.length === 3 && ty === 3)) return { code: 404 };
  if (ty === 3) {
    const c = body['m2m:cnt'] || {};
    const p = `${path}/${c.rn}`;
    if (dmr.res.has(p)) return { code: 409 };
    const r = { ty: 3, ri: newRi('cnt'), rn: c.rn, pi: path, mni: c.mni || 100, kids: [], rep: { rn: c.rn, ty: 3, ct: ts(), mni: c.mni || 100 } };
    r.rep.ri = r.ri; dmr.res.set(p, r);
    jw({ k: 'cnt', p, r: { ty: 3, ri: r.ri, rn: r.rn, pi: r.pi, mni: r.mni, rep: r.rep } });
    return { code: 201, rep: { 'm2m:cnt': r.rep } };
  }
  if (ty === 4) {
    if (!parent || parent.ty !== 3) return { code: 400 };
    const c = body['m2m:cin'] || {};
    const rn = `cin_${newRi('')}`;
    const rep = { rn, ri: newRi('cin'), ty: 4, pi: parent.ri, ct: ts(), cnf: c.cnf, con: c.con, cs: (c.con || '').length };
    parent.kids.push(rep);
    if (parent.kids.length > parent.mni) parent.kids.shift();
    jw({ k: 'cin', p: path, rep });
    return { code: 201, rep: { 'm2m:cin': rep }, event: { ri: rep.ri, pi: path, ty: 4, op: 'create', rep: { 'm2m:cin': rep }, eid: rep.ri, ts: now() } };
  }
  return { code: 400 };
}
function dmrGet(path) {
  if (path.endsWith('/la')) { const c = dmr.res.get(path.slice(0, -3)); const l = c && c.kids[c.kids.length - 1]; return l ? { code: 200, rep: { 'm2m:cin': l } } : { code: 404 }; }
  const r = dmr.res.get(path); return r ? { code: 200, rep: { [`m2m:${r.ty === 3 ? 'cnt' : 'cin'}`]: r.rep } } : { code: 404 };
}
function dmrQuery(m) {
  const out = [];
  for (const [p, r] of dmr.res) {
    if (!p.startsWith(m.base + '/')) continue;
    if (m.ty === 3 || !m.ty) out.push(p);
    if (m.ty === 4 || !m.ty) for (const k of r.kids) out.push(`${p}/${k.rn}`);
    if (out.length >= m.lim) break;
  }
  return { uril: out.slice(0, m.lim) };
}
function dmrDeleteAe(ae) { for (const p of [...dmr.res.keys()]) if (p === ae || p.startsWith(ae + '/')) dmr.res.delete(p); }

// SUBNOT: subscription và gửi thông báo. Thông báo đi thẳng từ CNF này tới AE (nu), mỗi thông báo một kết nối.
function subCreate(path, body) {
  const s = body['m2m:sub'] || {};
  const list = sub.byTarget.get(path) || [];
  if (list.some(x => x.rn === s.rn)) return { code: 409 };
  const x = { ri: newRi('sub'), rn: s.rn, nu: s.nu || [], net: (s.enc && s.enc.net) || [3], nct: s.nct || 1, path: `${path}/${s.rn}` };
  list.push(x); sub.byTarget.set(path, list); jw({ k: 'sub', p: path, x });
  for (const u of x.nu) sendNotify(u, { 'm2m:sgn': { vrq: true, sur: x.path } });   // yêu cầu xác minh
  return { code: 201, rep: { 'm2m:sub': { rn: x.rn, ri: x.ri, ty: 23, nu: x.nu, enc: { net: x.net }, nct: x.nct, ct: ts() } } };
}
function subEvent(e) {
  if (e.ts && stats.lag.length < 200000) stats.lag.push(now() - e.ts);   // trễ từ lúc tạo tài nguyên tới lúc SUBNOT xử lý sự kiện
  const list = sub.byTarget.get(e.pi); if (!list) return 0;
  let n = 0;
  for (const x of list) {
    if (!x.net.includes(3) || e.op !== 'create') continue;
    const rep = x.nct === 3 ? { 'm2m:uri': e.pi + '/' + e.rep['m2m:cin'].rn } : e.rep;
    for (const u of x.nu) { queueNotify(e.pi.split('/')[2], u, { 'm2m:sgn': { nev: { rep, net: 3 }, sur: x.path } }); n++; }
  }
  return n;
}
function subQuery(m) { const l = sub.byTarget.get(m.base) || []; return { uril: l.slice(0, m.lim || 100).map(x => x.path) }; }
function subDeleteAe(ae) { for (const p of [...sub.byTarget.keys()]) if (p === ae || p.startsWith(ae + '/')) sub.byTarget.delete(p); }
function queueNotify(ten, u, body) {
  if (!FAIR) return sendNotify(u, body);
  let t = nq.get(ten);
  if (!t) { t = { q: [], tok: NRATE, last: now() }; nq.set(ten, t); nOrder.push(ten); }
  if (t.q.length >= NQMAX) return cnt(stats.ops, 'NOTIFY_DROP');
  t.q.push([u, body]); pumpNotify();
}
// Lấy lần lượt từng tenant còn thông báo chờ và còn hạn mức; dừng khi đủ NOTIFY_INFLIGHT thông báo đang gửi.
function pumpNotify() {
  while (nInf < NINF) {
    let t = null;
    for (let k = 0; k < nOrder.length; k++) {
      const c = nq.get(nOrder[(nRr + k) % nOrder.length]);
      if (!c.q.length) continue;
      if (NRATE) { const n = now(); c.tok = Math.min(NRATE, c.tok + (n - c.last) * NRATE / 1000); c.last = n; if (c.tok < 1) continue; c.tok--; }
      t = c; nRr = (nRr + k + 1) % nOrder.length; break;
    }
    if (!t) { if (NRATE && !nTimer && nOrder.some(x => nq.get(x).q.length)) nTimer = setTimeout(() => { nTimer = null; pumpNotify(); }, 10); return; }
    const [u, body] = t.q.shift(); nInf++;
    sendNotify(u, body, () => { nInf--; pumpNotify(); });
  }
}
function sendNotify(u, body, done) {
  cnt(stats.ops, 'NOTIFY_SENT');
  const url = new URL(u); const data = JSON.stringify(body);
  const r = http.request({ host: url.hostname, port: url.port, path: url.pathname || '/', method: 'POST', agent: notifyAgent,
    headers: { 'X-M2M-Origin': BASE, 'X-M2M-RI': `n${++seq}`, 'X-M2M-RVI': '3', 'Content-Type': 'application/json;ty=0', 'Content-Length': Buffer.byteLength(data) } },
  res => res.resume());
  r.on('error', () => cnt(stats.ops, 'NOTIFY_ERR')); if (done) r.on('close', done); r.setTimeout(5000, () => r.destroy()); r.end(data);
}

// ---------- Giao diện CSF: gọi hàm khi mono, HTTP khi tách ----------
const LOCAL = {
  access: accessDecide, ae: aeInfo, aeget: aeGet, aelist: aeList, subq: subQuery,
  policy: m => { for (const k of [...accessCache.keys()]) if (k.endsWith('|' + m.ae)) accessCache.delete(k); if (!MONO && ROLE !== 'regsec') jw({ k: 'deae', rn: m.ae }); if (HAS.has('dmr')) dmrDeleteAe(`${BASE}/${m.ae}`); if (HAS.has('subnot')) subDeleteAe(`${BASE}/${m.ae}`); return {}; },
  event: m => ({ sent: subEvent(m) }),
  events: m => ({ sent: (m.list || []).reduce((a, e) => a + subEvent(e), 0) }),
  query: dmrQuery,
  get: m => dmrGet(m.ri),
};
const OWNER = { access: 'regsec', ae: 'regsec', aeget: 'regsec', aelist: 'regsec', subq: 'subnot', event: 'subnot', events: 'subnot', query: 'dmr', get: 'dmr', policy: null };
// Đường TCP: một kết nối giữ lâu tới mỗi CNF đích, khung = 4 byte độ dài (big-endian) + JSON.
const tcpPeers = new Map(); let tcpId = 0;
function frameReader(sock, onMsg) {
  let buf = Buffer.alloc(0);
  sock.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 4) { const n = buf.readUInt32BE(0); if (buf.length < 4 + n) break; const j = JSON.parse(buf.subarray(4, 4 + n)); buf = buf.subarray(4 + n); onMsg(j); } });
}
const frame = o => { const b = Buffer.from(JSON.stringify(o)); const h = Buffer.alloc(4); h.writeUInt32BE(b.length); return Buffer.concat([h, b]); };
function tcpPeer(owner) {
  let p = tcpPeers.get(owner); if (p && !p.dead) return p;
  const url = new URL(PEER[owner]); p = { wait: new Map(), dead: false };
  p.sock = net.connect(+url.port + 1, url.hostname); p.sock.setNoDelay(true);
  frameReader(p.sock, j => { const w = p.wait.get(j.i); if (w) { p.wait.delete(j.i); w(j.r); } });
  const fail = () => { p.dead = true; for (const w of p.wait.values()) w({ code: 502 }); p.wait.clear(); };
  p.sock.on('error', fail); p.sock.on('close', fail);
  tcpPeers.set(owner, p); return p;
}
function csfCallTcp(kind, msg, owner) {
  const t0 = process.hrtime.bigint(); const p = tcpPeer(owner); const i = ++tcpId;
  return new Promise(res => {
    const tm = setTimeout(() => { if (p.wait.delete(i)) res({ code: 502 }); }, 5000);
    p.wait.set(i, r => { clearTimeout(tm); callStat(`${kind}->${owner}`, Number(process.hrtime.bigint() - t0) / 1e6); res(r); });
    p.sock.write(frame({ i, k: kind, m: msg }));
  });
}
// Gom sự kiện: các sự kiện sinh trong cùng một vòng lặp sự kiện đi chung một lời gọi /csf/events.
let evBatch = null;
function sendEvent(e) {
  if (!BATCH || HAS.has('subnot')) return csfCall('event', e);
  if (!evBatch) { const b = evBatch = { list: [], done: null }; b.p = new Promise(r => { b.done = r; }); setImmediate(() => { evBatch = null; csfCall('events', { list: b.list }).then(b.done); }); }
  evBatch.list.push(e); return evBatch.p;
}
function csfCall(kind, msg, to) {
  const owner = to || OWNER[kind];
  if (HAS.has(owner)) return Promise.resolve(LOCAL[kind](msg));
  if (TCP) return csfCallTcp(kind, msg, owner);
  const t0 = process.hrtime.bigint(); const data = JSON.stringify(msg); const url = new URL(PEER[owner]);
  return new Promise(res => {
    const r = http.request({ host: url.hostname, port: url.port, path: `/csf/${kind}`, method: 'POST', agent,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, rs => {
      let b = ''; rs.on('data', d => { b += d; }); rs.on('end', () => { callStat(`${kind}->${owner}`, Number(process.hrtime.bigint() - t0) / 1e6); try { res(JSON.parse(b)); } catch (e) { res({ code: 500 }); } });
    });
    r.on('error', () => { cnt(stats.calls, `${kind}_err`); res({ code: 502 }); });
    r.setTimeout(5000, () => r.destroy()); r.end(data);
  });
}
async function checkAccess(orig, ae) {
  const k = `${orig}|${ae}`; const e = accessCache.get(k);
  if (e && e > now()) return { ok: true };
  const d = await csfCall('access', { orig, op: 'any', target: ae });
  if (d.ok) accessCache.set(k, now() + 1000 * (d.ttl || 30));
  return d;
}
const broadcastPolicy = ae => { if (MONO) return LOCAL.policy({ ae }); for (const r of ['dmr', 'subnot', 'misc', 'dmg']) if (PEER[r]) csfCall('policy', { ae, op: 'delete' }, r); };

// ---------- Mca: HTTP binding ----------
const RSC = { 200: 2000, 201: 2001, 202: 2002, 400: 4000, 403: 4103, 404: 4004, 409: 4105, 500: 5000, 502: 5000 };
function reply(res, rq, code, rep) {
  const data = rep ? JSON.stringify(rep) : '';
  res.writeHead(code, { 'X-M2M-RSC': RSC[code] || 5000, 'X-M2M-RI': rq.headers['x-m2m-ri'] || '', 'X-M2M-RVI': '3', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}
const FW = Buffer.alloc(4 << 20, 0x5a);    // ảnh phần mềm mẫu, tối đa 4 MiB

async function mca(rq, res, body) {
  const u = new URL(rq.url, 'http://x'); const path = u.pathname.replace(/\/$/, ''); const orig = rq.headers['x-m2m-origin'] || '';
  const ty = +((rq.headers['content-type'] || '').match(/ty=(\d+)/) || [])[1];
  const segs = path.split('/');                     // ['', 'cse-in', ae, cnt, ...]
  const aeRn = segs[2];
  // Tải ảnh phần mềm (DMG): GET /cse-in/fw/<byte>
  if (aeRn === 'fw' && rq.method === 'GET') {
    cnt(stats.ops, 'FW'); const n = Math.min(+segs[3] || 1 << 20, FW.length);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': n, 'X-M2M-RSC': 2000 }); return res.end(FW.subarray(0, n));
  }
  if (path === BASE && rq.method === 'GET' && u.searchParams.get('fu') !== '1') return reply(res, rq, 200, { 'm2m:cb': { ri: 'id-in', rn: BASE.slice(1), csi: '/id-in', ty: 5 } });
  // Đăng ký AE (Registration)
  if (path === BASE && rq.method === 'POST' && ty === 2) {
    cnt(stats.ops, 'REG');
    const a = body['m2m:ae'] || {};
    if (reg.aes.has(a.rn)) return reply(res, rq, 409);
    const ae = { ri: newRi('ae'), rn: a.rn, aei: orig || `C${newRi('')}`, api: a.api, poa: a.poa || [], ct: ts(), ape: a.ape };
    reg.aes.set(a.rn, ae); jw({ k: 'ae', ae });
    return reply(res, rq, 201, { 'm2m:ae': { ...aeRep(ae), rr: !!a.rr } });
  }
  if (segs.length === 3 && rq.method === 'DELETE') {
    cnt(stats.ops, 'DEREG');
    const ae = reg.aes.get(aeRn); if (!ae) return reply(res, rq, 404);
    if (orig !== ae.aei && orig !== 'CAdmin') return reply(res, rq, 403);
    reg.aes.delete(aeRn); jw({ k: 'deae', rn: aeRn }); broadcastPolicy(aeRn); return reply(res, rq, 200);
  }
  // Discovery tại CSEBase (CAdmin): danh sách AE, để bộ trích gợi ý đọc activityPatternElements.
  if (path === BASE && rq.method === 'GET' && u.searchParams.get('fu') === '1' && +u.searchParams.get('ty') === 2) {
    if (orig !== 'CAdmin') return reply(res, rq, 403);
    cnt(stats.ops, 'DIS'); const q = await csfCall('aelist', {}); return reply(res, rq, 200, { 'm2m:uril': q.uril || [] });
  }
  if (!aeRn) return reply(res, rq, 400);
  const acc = await checkAccess(orig, aeRn);
  if (!acc.ok) return reply(res, rq, acc.code === 404 ? 404 : 403);
  // Discovery
  if (rq.method === 'GET' && u.searchParams.get('fu') === '1') {
    cnt(stats.ops, 'DIS');
    const dty = +u.searchParams.get('ty') || 0, lim = +u.searchParams.get('lim') || 100;
    const q = await csfCall(dty === 23 ? 'subq' : 'query', { base: path, ty: dty, lim });
    return reply(res, rq, 200, { 'm2m:uril': q.uril || [] });
  }
  if (rq.method === 'GET' && segs.length === 3) { cnt(stats.ops, 'RET'); const r = await csfCall('aeget', { ae: aeRn }); return reply(res, rq, r.code || 200, r.rep); }
  if (rq.method === 'GET') { cnt(stats.ops, 'RET'); const r = HAS.has('dmr') ? dmrGet(path) : await csfCall('get', { ri: path }); return reply(res, rq, r.code, r.rep); }
  if (rq.method === 'POST' && ty === 23) {
    cnt(stats.ops, 'SUB');
    const t = HAS.has('dmr') ? dmrGet(path) : await csfCall('get', { ri: path });
    if (t.code !== 200) return reply(res, rq, 404);
    const r = subCreate(path, body); return reply(res, rq, r.code, r.rep);
  }
  if (rq.method === 'POST' && (ty === 3 || ty === 4)) {
    cnt(stats.ops, ty === 3 ? 'CNT' : 'CIN');
    const r = dmrCreate(path, ty, body, orig);
    reply(res, rq, r.code, r.rep);
    // sự kiện tài nguyên, gửi sau khi đã trả lời AE; evq đếm sự kiện đã gửi mà chưa được SUBNOT trả lời (bài báo 1)
    if (r.event) { stats.evq++; if (stats.evq > stats.evqMax) stats.evqMax = stats.evq; Promise.resolve(sendEvent(r.event)).then(() => { stats.evq--; }); }
    return;
  }
  return reply(res, rq, 400);
}

// Một bản ghi journal; cnt đã có thì giữ nguyên (không xoá CIN), CIN trùng ri thì bỏ qua.
function applyRec(j) {
  if (j.k === 'ae') reg.aes.set(j.ae.rn, j.ae);
  else if (j.k === 'deae') { reg.aes.delete(j.rn); dmrDeleteAe(`${BASE}/${j.rn}`); subDeleteAe(`${BASE}/${j.rn}`); }
  else if (j.k === 'cnt') { if (!dmr.res.has(j.p)) dmr.res.set(j.p, { ...j.r, kids: [] }); }
  else if (j.k === 'cin') { const c = dmr.res.get(j.p); if (c && !c.kids.some(k => k.ri === j.rep.ri)) { c.kids.push(j.rep); if (c.kids.length > c.mni) c.kids.shift(); } }
  else if (j.k === 'sub') { const list = sub.byTarget.get(j.p) || []; if (!list.some(x => x.rn === j.x.rn)) list.push(j.x); sub.byTarget.set(j.p, list); }
  else return false;
  return true;
}
const recAe = j => j.k === 'ae' ? j.ae.rn : j.k === 'deae' ? j.rn : String(j.p || '').split('/')[2];
// Đọc lại journal: áp các bản ghi của nhóm này (mono: mọi bản ghi), bỏ bản ghi kiểu cũ (không có k).
function replay() {
  if (!JF || !fs.existsSync(JF)) return;
  const t0 = now(); let n = 0;
  for (const l of fs.readFileSync(JF, 'utf8').split('\n')) {
    let j; try { j = JSON.parse(l); } catch (e) { continue; }
    if (applyRec(j)) n++;
  }
  seq += 2 * n;   // ri mới không trùng ri đã đọc lại (mỗi bản ghi dùng tối đa hai số thứ tự)
  stats.replay = { n, ms: now() - t0 };
  console.log(`journal: đọc lại ${n} bản ghi trong ${stats.replay.ms} ms`);
}
function readBody(rq, cb) { let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => { let j = {}; try { j = b ? JSON.parse(b) : {}; } catch (e) { j = null; } cb(j); }); }

function listenAll() {
for (const p of PORTS) servers.push(http.createServer((rq, res) => {
  const t0 = process.hrtime.bigint();
  if (moved.size && isMoved(rq)) res.setHeader('Connection', 'close');
  res.on('finish', () => { if (stats.served.length < 200000) stats.served.push(Number(process.hrtime.bigint() - t0) / 1e6); });
  readBody(rq, j => { if (j === null) return reply(res, rq, 400); mca(rq, res, j).catch(e => { console.error(e); reply(res, rq, 500); }); });
}).listen(p));

// Giao diện CSF và số liệu
http.createServer((rq, res) => {
  const kind = rq.url.replace(/^\/csf\//, '');
  if (rq.url === '/metrics') {
    const s = stats.served.splice(0).sort((a, b) => a - b); const q = x => s.length ? s[Math.min(s.length - 1, Math.floor(x * s.length))] : 0;
    const l = stats.lag.splice(0).sort((a, b) => a - b); const ql = x => l.length ? l[Math.min(l.length - 1, Math.floor(x * l.length))] : 0;
    const c = process.cpuUsage(); const m = process.memoryUsage();
    const d = JSON.stringify({ role: ROLE, t: now(), ops: stats.ops, calls: stats.calls, cpu_ms: (c.user + c.system) / 1000, rss_mb: m.rss / 1048576, served: { n: s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99) }, lag: { n: l.length, p50: ql(0.5), p95: ql(0.95) }, evq: stats.evq, evqMax: stats.evqMax, replay: stats.replay || null, migrate: stats.migrate || null, nq: FAIR ? Object.fromEntries(nOrder.map(x => [x, nq.get(x).q.length])) : null, up_s: (now() - stats.started) / 1000 });
    stats.evqMax = stats.evq;
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(d);
  }
  if (rq.url === '/fault' && rq.method === 'POST') { console.error('fault: dừng tiến trình theo yêu cầu (S7)'); process.abort(); }
  if (rq.url === '/state') { res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); return JF && fs.existsSync(JF) ? fs.createReadStream(JF).pipe(res) : res.end(); }
  const iu = new URL(rq.url, 'http://x'); const aes = new Set((iu.searchParams.get('ae') || '').split(',').filter(Boolean));
  if (iu.pathname === '/export') {
    const since = +(iu.searchParams.get('since') || 0); const t = now(); let out = '', n = 0;
    if (JF && fs.existsSync(JF)) for (const l of fs.readFileSync(JF, 'utf8').split('\n')) { let j; try { j = JSON.parse(l); } catch (e) { continue; } if (j.t >= since && aes.has(recAe(j))) { out += l + '\n'; n++; } }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Now': String(t), 'X-N': String(n) }); return res.end(out);
  }
  if (iu.pathname === '/import' && rq.method === 'POST') {
    let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => { let n = 0; for (const l of b.split('\n')) { let j; try { j = JSON.parse(l); } catch (e) { continue; } if (applyRec(j)) { const { t, ...o } = j; jw(o); n++; } } const d = JSON.stringify({ n, t: now() }); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(d); });
    return;
  }
  if (iu.pathname === '/release') { for (const x of aes) moved.add(x); for (const sv of servers) if (sv.closeIdleConnections) sv.closeIdleConnections(); res.writeHead(200); return res.end(JSON.stringify({ moved: [...moved] })); }
  if (iu.pathname === '/claim') { for (const x of aes) moved.delete(x); res.writeHead(200); return res.end(JSON.stringify({ moved: [...moved] })); }
  if (rq.url === '/reset') { stats.ops = {}; stats.calls = {}; stats.served = []; stats.lag = []; res.writeHead(200); return res.end(); }
  if (!LOCAL[kind]) { res.writeHead(404); return res.end(); }
  readBody(rq, j => { const r = LOCAL[kind](j || {}); const d = JSON.stringify(r || {}); res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) }); res.end(d); });
}).listen(INT_PORT, () => console.log(`csf-cse ${ROLE} Mca ${PORTS.join(',')} CSF ${INT_PORT}${TCP ? ' tcp ' + (INT_PORT + 1) : ''}${BATCH ? ' batch' : ''}`));
// Giao diện CSF qua TCP (CSF_TRANSPORT=tcp ở phía gọi); phía nhận luôn mở cổng INT_PORT+1.
net.createServer(sock => { sock.setNoDelay(true); frameReader(sock, j => { const r = LOCAL[j.k] ? LOCAL[j.k](j.m || {}) : { code: 404 }; sock.write(frame({ i: j.i, r: r || {} })); }); sock.on('error', () => {}); }).listen(INT_PORT + 1);
}
// Khởi động: tải trạng thái từ pod cũ (migration) nếu có STATE_FROM, đọc lại journal, rồi mới mở cổng.
(async () => {
  if (process.env.STATE_FROM && JF) {
    const t0 = now();
    await new Promise(res => http.get(process.env.STATE_FROM.replace(/\/$/, '') + '/state', r => { const w = fs.createWriteStream(JF); r.pipe(w); w.on('finish', res); }).on('error', e => { console.error('STATE_FROM:', e.message); res(); }));
    stats.migrate = { ms: now() - t0, bytes: fs.existsSync(JF) ? fs.statSync(JF).size : 0 };
    console.log(`state: tải ${stats.migrate.bytes} byte trong ${stats.migrate.ms} ms`);
  }
  replay(); listenAll();
})();
