// SPDX-License-Identifier: AGPL-3.0-or-later
// Bài báo 1 vòng 2, E6: tạo (hoặc xoá) N AE có khai báo activityPatternElements, mỗi AE một container và một subscription,
// để đo bộ trích khai báo với số AE lớn. Chạy trong pod trên node3 (Node 20). Cửa sổ khai báo: giây 0 đến 9 của mỗi phút.
// Dùng: node aegen.js <create|delete> <N> <http://host:port của REGSEC> <http://host:port của DMR> <http://host:port của SUBNOT>
'use strict';
const http = require('http');
const [act, N, REG, DMR, SUB] = process.argv.slice(2);
const agent = new http.Agent({ keepAlive: true, maxSockets: 16 });
function rq(base, m, p, ty, body, orig) {
  return new Promise(res => {
    const u = new URL(base); const d = body ? JSON.stringify(body) : null;
    const h = { 'X-M2M-Origin': orig, 'X-M2M-RI': 'g' + Math.random().toString(36).slice(2), 'X-M2M-RVI': '3', Accept: 'application/json' };
    if (d) { h['Content-Type'] = `application/json;ty=${ty}`; h['Content-Length'] = Buffer.byteLength(d); }
    const r = http.request({ host: u.hostname, port: u.port, path: p, method: m, headers: h, agent }, rs => { rs.resume(); rs.on('end', () => res(rs.statusCode)); });
    r.on('error', () => res(0)); r.setTimeout(10000, () => r.destroy()); if (d) r.write(d); r.end();
  });
}
(async () => {
  const t = Date.now(); let ok = 0; let i = 0;
  const work = async () => {
    while (i < +N) {
      const k = i++; const ae = `ae-g${k}`, orig = `Cg${k}`;
      if (act === 'delete') { if (await rq(REG, 'DELETE', `/cse-in/${ae}`, null, null, orig) < 300) ok++; continue; }
      const ape = [{ se: { sce: ['0-9 * * * * * *'] }, dsi: 480 }];
      const s1 = await rq(REG, 'POST', '/cse-in', 2, { 'm2m:ae': { rn: ae, api: 'Ngen', rr: true, srv: ['3'], poa: ['http://127.0.0.1:9'], ape } }, orig);
      const s2 = await rq(DMR, 'POST', `/cse-in/${ae}`, 3, { 'm2m:cnt': { rn: 'data', mni: 10 } }, orig);
      const s3 = await rq(SUB, 'POST', `/cse-in/${ae}/data`, 23, { 'm2m:sub': { rn: 'sub', nu: ['http://127.0.0.1:9'], enc: { net: [3] }, nct: 1 } }, orig);
      if (s1 === 201 && s2 === 201 && s3 === 201) ok++;
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  console.log(JSON.stringify({ act, n: +N, ok, ms: Date.now() - t }));
})();
