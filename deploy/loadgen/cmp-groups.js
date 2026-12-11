// SPDX-License-Identifier: AGPL-3.0-or-later
// node cmp.js <from_s> <to_s> dir1 dir2 ... : gộp các lần chạy cùng nhãn (tên thư mục bỏ -rN), tách t0 và t1-t3
const fs = require('fs'), path = require('path');
const [from, to, ...dirs] = process.argv.slice(2);
const G = {};
for (const d of dirs) {
  const lab = path.basename(d).replace(/-r\d+$/, '');
  for (const f of fs.readdirSync(d).filter(x => /^t\d\.csv$/.test(x))) {
    const L = fs.readFileSync(path.join(d, f), 'utf8').trim().split('\n').map(l => l.split(','));
    const t0 = Math.min(...L.map(r => +r[0]).filter(Number.isFinite));
    for (const [ts, op, ten, ms] of L) {
      const rel = (+ts - t0) / 1000; if (!(rel >= +from && rel < +to)) continue;
      const k = `${lab}|${ten === 't0' ? 't0' : 'others'}|${op}`; (G[k] = G[k] || []).push(+ms);
    }
  }
}
const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
const rows = Object.entries(G).filter(([k]) => /\|(CIN|NOTIFY|REG|RET|DISF|CINF|FW)$/.test(k)).sort().map(([k, v]) => {
  const ok = v.filter(x => x >= 0).sort((a, b) => a - b); const [lab, who, op] = k.split('|');
  return { lab, who, op, n: v.length, p50: ok.length ? q(ok, .5) : null, p95: ok.length ? q(ok, .95) : null, fail: +((v.length - ok.length) / v.length).toFixed(3) };
});
console.table(rows);
