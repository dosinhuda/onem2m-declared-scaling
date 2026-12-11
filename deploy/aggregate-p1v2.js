// SPDX-License-Identifier: AGPL-3.0-or-later
// Gộp kết quả vòng 2 của bài báo 1 (results-p1v2, chuỗi p1/p1v2-chain.sh). Tên lần chạy <ô>-r<n> (E7-<cfg> không có -r).
// Mỗi lần chạy, theo nhóm tenant và thao tác: p50, p95, p99, tỷ lệ lỗi, tỷ lệ vi phạm SLO (CIN, REG, RET 100 ms; NOTIFY 50 ms;
//   DIS 200 ms), trên cả lần chạy [15, DUR) s và trong đợt tải [W0, W1 + 5) s (cửa sổ từ tệp win, mặc định 15:45) (S2, S3, S4*, N1, E4, E5, ES; mốc t0 chung).
// Nhóm: all; N1: noisy (t0) và others; S4a: silent (t3) và others; ES với 8, 16 tenant giữ all.
// Dung lượng giữ trước (core-s): tổng giới hạn CPU của mọi CNF theo thời gian trong [t0, t0+DUR), dựng lại từ resize (p1v2-controller)
//   (B0: số lõi lấy từ mono_cpu trong setup.log, mặc định 1)
//   hoặc scale (s4-controller, B2); B0 là 1 lõi. CPU dùng thật: tổng cpu_ms của các CNF từ metrics.jsonl (gồm cả lúc khởi động).
// Điều khiển: thời điểm nâng DMR (hoặc dmrsub) và SUBNOT đầu tiên so với lúc đợt tải bắt đầu (âm là đi trước); số lần resize.
// Qua các lần chạy: trung bình, trung vị, CI 95% bootstrap của trung bình (10000 lần lấy lại theo lần chạy).
// Dùng: node aggregate-p1v2.js <results-p1v2> [tiền tố ô, ví dụ S3-] > aggregate-p1v2.json
'use strict';
const fs = require('fs'); const path = require('path');
const D = process.argv[2], PFX = process.argv[3] || '';
const SLO = { REG: 100, NOTIFY: 50, CIN: 100, RET: 100, DIS: 200 };
const OPS = ['CIN', 'NOTIFY', 'REG', 'RET', 'DIS'];
const BASE = { split: { regsec: 0.2, subnot: 0.3, dmr: 0.3, dmg: 0.1, misc: 0.1 }, pool: { regsec: 0.2, dmrsub: 0.6, dmg: 0.1, misc: 0.1 }, mono: { mono: 1 } };
const q = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : NaN;
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
function agg(v) {
  v = v.filter(Number.isFinite); const n = v.length; if (!n) return null;
  const s = [...v].sort((a, b) => a - b), mean = v.reduce((a, b) => a + b, 0) / n;
  const bs = []; for (let i = 0; i < 10000; i++) { let t = 0; for (let j = 0; j < n; j++) t += v[Math.floor(rnd() * n)]; bs.push(t / n); }
  bs.sort((a, b) => a - b); const r = x => +x.toFixed(4);
  return { n, mean: r(mean), median: r(q(s, 0.5)), lo: r(bs[249]), hi: r(bs[9749]) };
}
const readJl = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean) : [];
const ok = r => r.ms >= 0 && r.st >= 200 && r.st < 300;
function stats(sel) {
  const o = {};
  for (const op of OPS) {
    const s = sel.filter(r => r.op === op); if (!s.length) continue;
    const okv = s.filter(ok).map(r => r.ms).sort((x, y) => x - y);
    o[op] = { n: s.length, p50: q(okv, 0.5), p95: q(okv, 0.95), p99: q(okv, 0.99), fail: (s.length - okv.length) / s.length, viol: s.filter(r => !ok(r) || r.ms > SLO[op]).length / s.length };
  }
  return o;
}
function run(dir, name) {
  const t0 = +fs.readFileSync(path.join(dir, 't0_ms'), 'utf8');
  const setup = fs.existsSync(path.join(dir, 'setup.log')) ? fs.readFileSync(path.join(dir, 'setup.log'), 'utf8') : '';
  const m = setup.match(/CSE (\w+) .*DUR (\d+), tenant (\d+)/); const mode = m ? m[1] : 'split', DUR = m ? +m[2] : 180;
  const rows = [];
  for (const f of fs.readdirSync(dir).filter(f => /^t\d+\.csv$/.test(f)))
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) { if (!l || l.startsWith('t_')) continue; const p = l.split(','); rows.push({ t: +p[0], op: p[1], ten: p[2], ms: +p[3], st: +p[4] }); }
  const tok = name.split('-')[0]; const sc = name.includes('-N1-') || tok === 'N1' || tok === 'NF' ? 'N1' : tok === 'S4a' ? 'S4a' : tok;
  const G = { all: null }; if (sc === 'N1') { G.noisy = ['t0']; G.others = null; } if (sc === 'S4a') { G.silent = ['t3']; G.others = null; }
  const inG = (g, r) => g === 'all' || (G[g] ? G[g].includes(r.ten) : !Object.values(G).some(x => x && x.includes(r.ten)));
  const rel = r => (r.t - t0) / 1000;
  const wf = path.join(dir, "win"); const [W0, W1] = fs.existsSync(wf) ? fs.readFileSync(wf, "utf8").trim().split(":").map(Number) : [15, 45];
  const o = { mode, DUR, tenants: new Set(rows.map(r => r.ten)).size };
  const burst = !/^(S1|L1|E7)/.test(name) && !name.includes('-S1-');
  for (const g of Object.keys(G)) {
    o[`${g}|run`] = stats(rows.filter(r => inG(g, r) && rel(r) >= 15 && rel(r) < DUR));
    if (burst) o[`${g}|burst`] = stats(rows.filter(r => inG(g, r) && rel(r) >= W0 && rel(r) < W1 + 5));
  }
  // core-s
  const ev = readJl(path.join(dir, 'ctrl.jsonl')); const cur = Object.assign({}, BASE[mode] || BASE.split); const ch = [];
  const mc = setup.match(/mono_cpu ([\d.]+)/); if (mode === 'mono' && mc) cur.mono = +mc[1];
  for (const e of ev) {
    if (e.ev === 'resize' && !e.err) ch.push([e.t + (e.ms || 0), e.cnf, +e.to]);
    if (e.ev === 'scale') ch.push([e.t + (e.cgroup_ms || e.applied_ms || 0), e.cnf, +e.to]);
  }
  ch.sort((a, b) => a[0] - b[0]);
  let cs = 0, t = t0; const T1 = t0 + DUR * 1000; const sum = () => Object.values(cur).reduce((a, b) => a + b, 0);
  for (const [tc, k, v] of ch) { if (tc > T1) break; if (tc > t) { cs += sum() * (tc - t) / 1000; t = tc; } cur[k] = v; }
  cs += sum() * (T1 - t) / 1000; o.core_s = +cs.toFixed(2); o.resizes = ch.filter(c => c[0] >= t0 && c[0] < T1).length;
  if (burst) {
    const b = t0 + W0 * 1000; const B = BASE[mode] || BASE.split;
    const first = k => { const c = ch.find(x => x[1] === k && x[0] >= b - 15000 && x[0] < b + 30000 && x[2] > B[k]); return c ? (c[0] - b) / 1000 : NaN; };
    if (mode === 'pool') o.lead_dmr = first('dmrsub'); else if (mode === 'split') { o.lead_dmr = first('dmr'); o.lead_subnot = first('subnot'); } else if (mode === 'mono') o.lead_dmr = first('mono');
  }
  const mt = readJl(path.join(dir, 'metrics.jsonl')).filter(j => j.m);
  o.cpu_s = +(mt.reduce((a, j) => a + j.m.cpu_ms, 0) / 1000).toFixed(2);
  const h = ev.filter(e => e.ev === 'hints'); if (h.length) { o.hint_ms = agg(h.map(e => e.ms)); }
  return o;
}
const per = {};
for (const d of fs.readdirSync(D).sort()) {
  if (!d.startsWith(PFX) || d.includes('-failed-') || d.startsWith('_') || !fs.existsSync(path.join(D, d, 'summary.txt'))) continue;
  const cell = d.replace(/-r\d+$/, '');
  try { (per[cell] = per[cell] || []).push(run(path.join(D, d), d)); } catch (e) { console.error(d, e.message); }
}
const res = {};
for (const [cell, list] of Object.entries(per)) {
  const o = { runs: list.length, mode: list[0].mode, DUR: list[0].DUR, tenants: list[0].tenants };
  for (const k of Object.keys(list[0]).filter(k => k.includes('|'))) {
    o[k] = {}; for (const op of [...new Set(list.flatMap(x => Object.keys(x[k] || {})))]) {
      o[k][op] = {}; for (const f of ['p50', 'p95', 'p99', 'viol', 'fail', 'n']) o[k][op][f] = agg(list.map(x => x[k] && x[k][op] ? x[k][op][f] : NaN));
    }
  }
  for (const f of ['core_s', 'cpu_s', 'resizes', 'lead_dmr', 'lead_subnot']) o[f] = agg(list.map(x => x[f]));
  const hm = list.filter(x => x.hint_ms).map(x => x.hint_ms.mean); if (hm.length) o.hint_ms = agg(hm);
  res[cell] = o;
}
console.log(JSON.stringify(res, null, 1));
