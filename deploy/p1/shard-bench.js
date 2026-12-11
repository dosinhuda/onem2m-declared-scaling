// SPDX-License-Identifier: AGPL-3.0-or-later
// Bài 1, hướng kết hợp (2026-11-09): đo thời gian chép trạng thái tenant giữa hai bản CSE nguyên khối (B0X), không có tải.
// Dùng (trên lab, Node 12): node shard-bench.js --mode load --a http://<ip A>:9100 --tenants 64 --cin 1000
//   nạp vào A: mỗi tenant một AE ae-b<k>, container data (mni 100), một subscription (nu về cổng CSF của A, trả 404), rồi --cin CIN.
// node shard-bench.js --mode copy --a ... --b http://<ip B>:9100 --tenants 64 --cin 1000 --rep <r> --out bench.jsonl
//   một lần đo: xuất các tenant lẻ từ A (since 0), nhập vào B (B mới tạo); ghi số bản ghi, KB, ms xuất, ms nhập.
'use strict';
const http = require('http'); const fs = require('fs');
const a = {}; const av = process.argv.slice(2);
for (let i = 0; i < av.length; i++) if (av[i].startsWith('--')) { a[av[i].slice(2)] = av[i + 1]; i++; }
const N = +(a.tenants || 16), C = +(a.cin || 1000), REP = +(a.rep || 3);
const agent = new http.Agent({ keepAlive: true, maxSockets: 32 });
function rq(base, method, path, ty, body, orig) {
  return new Promise(res => { const u = new URL(base + path); const d = body ? JSON.stringify(body) : '';
    const h = { 'X-M2M-Origin': orig || 'CAdmin', 'X-M2M-RI': 'b', 'X-M2M-RVI': '3', Accept: 'application/json' };
    if (body && ty) h['Content-Type'] = `application/json;ty=${ty}`; if (d) h['Content-Length'] = Buffer.byteLength(d);
    const r = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: h, agent }, rs => { let b = ''; rs.on('data', x => { b += x; }); rs.on('end', () => res({ code: rs.statusCode, h: rs.headers, b })); });
    r.on('error', e => res({ code: 0, b: '', h: {} })); r.end(d); });
}
(async () => {
  const A = a.a, B = a.b, mA = A.replace(':9100', ':8003'); const out = fs.createWriteStream(a.out || 'bench.jsonl', { flags: 'a' });
  const t0 = Date.now();
  if (a.mode === 'load') {
  for (let k = 0; k < N; k++) {
    const ae = `ae-b${k}`, o = `Cb${k}`;
    await rq(mA, 'POST', '/cse-in', 2, { 'm2m:ae': { rn: ae, api: 'Nb', rr: true } }, o);
    await rq(mA, 'POST', `/cse-in/${ae}`, 3, { 'm2m:cnt': { rn: 'data', mni: 100 } }, o);
    await rq(mA, 'POST', `/cse-in/${ae}/data`, 23, { 'm2m:sub': { rn: 'sub', nu: ['http://127.0.0.1:9100/sink'], enc: { net: [3] }, nct: 1 } }, o);
  }
  let i = 0; const total = N * C;
  const w = async () => { while (i < total) { const k = i++ % N; await rq(mA, 'POST', `/cse-in/ae-b${k}/data`, 4, { 'm2m:cin': { cnf: 'text/plain:0', con: 'x'.repeat(16) } }, `Cb${k}`); } };
  await Promise.all(Array.from({ length: 16 }, w));
  console.log(JSON.stringify({ load_ms: Date.now() - t0, tenants: N, cin: C })); return setTimeout(() => process.exit(0), 200); }
  const aes = []; for (let k = 1; k < N; k += 2) aes.push(`ae-b${k}`);
  { const r = +(a.rep || 1);
    const e0 = Date.now(); const e = await rq(A, 'GET', `/export?ae=${aes.join(',')}&since=0`); const e1 = Date.now();
    const i0 = Date.now(); const r2 = await new Promise(res => { const u = new URL(B + '/import'); const q = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', agent, headers: { 'Content-Length': Buffer.byteLength(e.b) } }, rs => { let b = ''; rs.on('data', x => { b += x; }); rs.on('end', () => res(b)); }); q.end(e.b); }); const i1 = Date.now();
    const rec = { t: Date.now(), tenants: N, moved: aes.length, cin: C, rep: r, n: +(e.h['x-n'] || 0), kb: Math.round(e.b.length / 1024), export_ms: e1 - e0, import_ms: i1 - i0, total_ms: i1 - e0, imported: (JSON.parse(r2 || '{}').n) || 0, exportedOk: e.code };
    out.write(JSON.stringify(rec) + '\n'); console.log(JSON.stringify(rec));
  }
  setTimeout(() => process.exit(0), 200);
})();
