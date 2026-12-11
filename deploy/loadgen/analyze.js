// SPDX-License-Identifier: AGPL-3.0-or-later
// Tóm tắt CSV của onem2m-loadgen.js. Dùng: node analyze.js [--from giây] [--to giây] a.csv b.csv ...
// In theo (tenant, thao tác): số mẫu, thông lượng thành công (/s), p50, p95, p99 (ms), tỷ lệ lỗi.
// Mốc thời gian 0 là mẫu sớm nhất trong tất cả các file.
'use strict';
const fs = require('fs');
const args = process.argv.slice(2);
let from = 0, to = Infinity; const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--from') from = +args[++i]; else if (args[i] === '--to') to = +args[++i]; else files.push(args[i]);
}
const rows = [];
for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n').slice(1)) {
  if (!l) continue; const [t, op, ten, ms, st] = l.split(','); rows.push({ t: +t, op, ten, ms: +ms, st: +st });
}
const t0 = rows.reduce((m, r) => r.t < m ? r.t : m, Infinity);
const sel = rows.filter(r => (r.t - t0) / 1000 >= from && (r.t - t0) / 1000 < to);
const span = Math.max(1e-9, (Math.min(to, (sel.reduce((m, r) => r.t > m ? r.t : m, -Infinity) - t0) / 1000) - from));
const q = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : NaN;
const groups = {};
for (const r of sel) (groups[`${r.ten}|${r.op}`] = groups[`${r.ten}|${r.op}`] || []).push(r);
const out = [];
for (const k of Object.keys(groups).sort()) {
  const g = groups[k]; const ok = g.filter(r => r.ms >= 0 && r.st >= 200 && r.st < 300).map(r => r.ms).sort((x, y) => x - y);
  const [ten, op] = k.split('|');
  out.push({ tenant: ten, op, n: g.length, okPerSec: +(ok.length / span).toFixed(1), p50: +q(ok, 0.5).toFixed(1), p95: +q(ok, 0.95).toFixed(1), p99: +q(ok, 0.99).toFixed(1), fail: +((g.length - ok.length) / g.length).toFixed(4) });
}
if (process.stdout.isTTY || !process.env.JSON) console.table(out); else console.log(JSON.stringify(out));
