// SPDX-License-Identifier: AGPL-3.0-or-later
// Gộp kết quả testbed vòng 3 của bài báo 3 (results3): bản sửa của aggregate-vong2.js. Tên lần chạy <ô>-r<n>, ô = phần trước -r<n>,
// ví dụ S4-Q, S3-P-shape, L4-B3, SM-P-dmr, S6-E2, S2-P-T16; kịch bản lấy từ tiền tố (L2, L4, L8 tính như S1). Nhóm tenant lập theo số tệp
// t<i>.csv thực có (8, 16 tenant). SM: thời gian gián đoạn và số yêu cầu lỗi từ lúc bắt đầu migration (mig.json) tới 30 s sau.
// Không có hiệu ứng 2x2 (vòng 3 so sánh từng ô).
// Phần dưới giữ chú thích của vòng 2:
// Mỗi lần chạy: p50, p95, tỷ lệ lỗi và tỷ lệ vi phạm SLO theo (kịch bản, cấu hình, nhóm tenant, thao tác), số mẫu.
// Qua các lần chạy: trung vị, IQR, khoảng tin cậy 95% bootstrap của trung bình (10000 lần lấy lại theo lần chạy).
// S4: thêm tỷ lệ vi phạm trong đợt tải (giây 15 tới 60) và chuỗi p95 theo giây. S7: thời gian gián đoạn mỗi thao tác sau lỗi
// (khoảng trống dài nhất giữa hai yêu cầu thành công trong 30 s sau lỗi, theo thời điểm gửi) và số yêu cầu lỗi trong 30 s đó.
// Hiệu ứng 2x2 trên log p95: tách (P - B3, B2 - B0), QoS mạng (B3 - B0, P - B2), tương tác (P - B3) - (B2 - B0).
// S8: đặt chức năng ở edge hoặc cloud, cấu hình B3e, B3c, Pe, Ph, tải như S3; thêm CPU dùng ở edge (node1) và ở cloud (node2).
// Dùng: node aggregate-vong2.js <thư mục kết quả vòng 2> > aggregate-vong2.json
'use strict';
const fs = require('fs'); const path = require('path');
const D = process.argv[2];
const SLO = { REG: 100, NOTIFY: 50, CIN: 100, RET: 100, DIS: 200 };
const OPS = ['REG', 'CIN', 'RET', 'DIS', 'NOTIFY', 'CINF'];
const ALL = ['t0', 't1', 't2', 't3'];
const GROUPS = { S1: { all: ALL }, S2: { others: ['t1', 't2', 't3'], flooder: ['t0'] }, S3: { updated: ['t0', 't1'], others: ['t2', 't3'] },
  S4: { all: ALL }, S6: { others: ['t1', 't2', 't3'], flooder: ['t0'] }, S7: { all: ALL }, S8: { updated: ['t0', 't1'], others: ['t2', 't3'] } };
const WIN = { S1: [15, 180], S2: [15, 180], S3: [10, 180], S4: [5, 180], S6: [15, 180], S7: [15, 180], S8: [10, 180], SM: [15, 120] };
const q = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : NaN;
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
function agg(v) {
  v = v.filter(Number.isFinite); const n = v.length; if (!n) return null;
  const s = [...v].sort((a, b) => a - b), mean = v.reduce((a, b) => a + b, 0) / n;
  const bs = []; for (let i = 0; i < 10000; i++) { let t = 0; for (let j = 0; j < n; j++) t += v[Math.floor(rnd() * n)]; bs.push(t / n); }
  bs.sort((a, b) => a - b);
  const r = x => +x.toFixed(3);
  return { n, mean: r(mean), median: r(q(s, 0.5)), q1: r(q(s, 0.25)), q3: r(q(s, 0.75)), lo: r(bs[249]), hi: r(bs[9749]) };
}
function readRun(dir) {
  const rows = [];
  for (const f of fs.readdirSync(dir).filter(f => /^t\d+\.csv$/.test(f)))
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) { if (!l || l.startsWith('t_')) continue; const [t, op, ten, ms, st] = l.split(','); rows.push({ t: +t, op, ten, ms: +ms, st: +st }); }
  return rows;
}
const ok = r => r.ms >= 0 && r.st >= 200 && r.st < 300;
function runStats(sc, rows, dir) {
  const t0 = rows.reduce((m, r) => r.op !== 'NOTIFY' && r.t < m ? r.t : m, Infinity); const [a, b] = WIN[sc];
  const sel = rows.filter(r => (r.t - t0) / 1000 >= a && (r.t - t0) / 1000 < b);
  const out = { t0 };
  const tens = [...new Set(rows.map(r => r.ten))].sort();
  const G = sc === 'SM' ? { all: tens } : sc === 'S1' ? { all: tens } : sc === 'S2' ? { others: tens.filter(t => t !== 't0'), flooder: ['t0'] } : GROUPS[sc];
  for (const [g, ts] of Object.entries(G)) for (const op of OPS) {
    const s = sel.filter(r => r.op === op && ts.includes(r.ten)); if (!s.length) continue;
    const okv = s.filter(ok).map(r => r.ms).sort((x, y) => x - y), lim = SLO[op === 'CINF' ? 'CIN' : op];
    out[`${g}|${op}`] = { n: s.length, p50: q(okv, 0.5), p95: q(okv, 0.95), p99: q(okv, 0.99), fail: (s.length - okv.length) / s.length,
      viol: s.filter(r => !ok(r) || r.ms > lim).length / s.length };
  }
  if (sc === 'S3' || sc === 'S8') {
    const fw = rows.filter(r => r.op === 'FW'); const d = fw.filter(r => r.ms >= 0).map(r => r.ms);
    out['updated|FW'] = { n: fw.length, done: d.length / Math.max(1, fw.length), mean_s: d.length ? d.reduce((x, y) => x + y, 0) / d.length / 1000 : NaN };
  }
  if (sc === 'S4') {
    const burst = rows.filter(r => (r.op === 'CIN' || r.op === 'NOTIFY') && (r.t - t0) / 1000 >= 15 && (r.t - t0) / 1000 < 60);
    for (const op of ['CIN', 'NOTIFY']) { const s = burst.filter(r => r.op === op); out[`burst|${op}`] = { n: s.length, viol: s.filter(r => !ok(r) || r.ms > SLO[op]).length / Math.max(1, s.length) }; }
    const sec = {}; for (const r of rows.filter(r => r.op === 'CIN')) { const k = Math.floor((r.t - t0) / 1000); (sec[k] = sec[k] || []).push(ok(r) ? r.ms : 5000); }
    out.series = Object.keys(sec).map(Number).sort((x, y) => x - y).map(k => [k, q(sec[k].sort((x, y) => x - y), 0.95), sec[k].length]);
  }
  if (sc === 'S7') {
    const fj = path.join(dir, 'fault.json'); if (fs.existsSync(fj)) {
      const tf = JSON.parse(fs.readFileSync(fj, 'utf8')).t; out.fault_s = (tf - t0) / 1000;
      for (const op of ['REG', 'CIN', 'RET', 'NOTIFY', 'FW']) {
        const s = rows.filter(r => r.op === op && r.t >= tf - 2000 && r.t < tf + 30000).sort((x, y) => x.t - y.t); if (!s.length) continue;
        const good = s.filter(ok).map(r => r.t); let gap = 0;
        for (let i = 1; i < good.length; i++) gap = Math.max(gap, good[i] - good[i - 1]);
        if (good.length) gap = Math.max(gap, good[0] - (tf - 2000));
        out[`fault|${op}`] = { n: s.length, gap_s: gap / 1000, failed: s.filter(r => !ok(r)).length, fail: s.filter(r => !ok(r)).length / s.length };
      }
      const pa = path.join(dir, 'pods-after.txt');
      if (fs.existsSync(pa)) out.restarts = fs.readFileSync(pa, 'utf8').split('\n').slice(1).filter(Boolean).map(l => l.trim().split(/\s+/)).map(c => `${c[0].split('-')[0]}:${c[3]}`);
    }
  }
  if (sc === 'SM') {
    const mjf = path.join(dir, 'mig.json'); if (fs.existsSync(mjf)) {
      const mg = JSON.parse(fs.readFileSync(mjf, 'utf8')); out.mig = { ready_ms: mg.ready_ms, old_gone_ms: mg.old_gone_ms, from: mg.from, to: mg.to, at_s: (mg.t0 - t0) / 1000 };
      for (const op of ['REG', 'CIN', 'RET', 'DIS', 'NOTIFY']) {
        const s = rows.filter(r => r.op === op && r.t >= mg.t0 - 2000 && r.t < mg.t0 + 30000).sort((x, y) => x.t - y.t); if (!s.length) continue;
        const good = s.filter(ok); let gap = 0; for (let i = 1; i < good.length; i++) gap = Math.max(gap, (good[i].t + good[i].ms) - (good[i - 1].t + good[i - 1].ms));
        const okv = good.map(r => r.ms).sort((x, y) => x - y);
        out[`mig|${op}`] = { n: s.length, gap_s: gap / 1000, failed: s.length - good.length, fail: (s.length - good.length) / s.length, p95: q(okv, 0.95), max: okv.length ? okv[okv.length - 1] : NaN };
      }
      const lost = rows.filter(r => r.op === 'RET' && r.t >= mg.t0 && r.t < mg.t0 + 30000 && r.st === 404).length; out['mig|RET404'] = { n: lost };
    }
  }
  const mj = path.join(dir, 'metrics.jsonl');
  const pt = path.join(dir, 'pods.txt');
  if (fs.existsSync(mj)) out.cpu = Object.fromEntries(fs.readFileSync(mj, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(j => j.m).map(j => [j.role, +(j.m.cpu_ms / 1000).toFixed(2)]));
  if (out.cpu && fs.existsSync(pt)) {
    const node = {}; for (const l of fs.readFileSync(pt, 'utf8').split('\n').slice(1).filter(Boolean)) { const c = l.trim().split(/\s+/); node[c[0].split('-')[0]] = c[6]; }
    out.cpu_node = {}; for (const [role, v] of Object.entries(out.cpu)) { const n = node[role] || node.cse || '?'; out.cpu_node[n] = +((out.cpu_node[n] || 0) + v).toFixed(2); }
  }
  return out;
}
// Thư mục ...-failed-1 có khi chỉ bước phân tích của run-exp2.sh lỗi (analyze.js tràn ngăn xếp với tệp t0 lớn ở S2):
// số liệu thô vẫn đủ, nên dùng lần thử đầu khi không có thư mục sạch.
const all = fs.readdirSync(D), runs = [];
for (const d of all) {
  if (!/^(S[1-8]|L\d+|SM)-.+-r\d+$/.test(d)) continue;   // bỏ thư mục -failed-<n>
  runs.push(d);
}
const per = {};
for (const d of runs) {
  const cell = d.replace(/-r\d+$/, ''); const tok = cell.split('-')[0]; const sc = /^L\d+$/.test(tok) ? 'S1' : tok; const cfg = cell.slice(tok.length + 1); const name = d; const rows = readRun(path.join(D, d)); if (!rows.length) continue;
  const st = runStats(sc, rows, path.join(D, d));
  const ctl = path.join(D, d, 'ctrl.jsonl');
  if (fs.existsSync(ctl)) {
    const ev = fs.readFileSync(ctl, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
    st.ctrl = ev.filter(e => e.ev === 'scale').map(e => ({ cnf: e.cnf, at_s: (e.t - st.t0) / 1000, applied_ms: e.applied_ms }));
  }
  ((per[tok] = per[tok] || {})[cfg] = per[tok][cfg] || []).push({ run: name, src: d, st });
}
const res = {};
for (const [sc, cfgs] of Object.entries(per)) {
  res[sc] = {};
  for (const [cfg, list] of Object.entries(cfgs)) {
    const keys = [...new Set(list.flatMap(x => Object.keys(x.st)))].filter(k => k.includes('|'));
    const o = { runs: list.length };
    for (const k of keys) { o[k] = {}; for (const f of Object.keys(list.find(x => x.st[k]).st[k])) o[k][f] = agg(list.map(x => x.st[k] ? x.st[k][f] : NaN)); }
    o.cpu_node = {}; for (const n of [...new Set(list.flatMap(x => Object.keys(x.st.cpu_node || {})))]) o.cpu_node[n] = agg(list.map(x => (x.st.cpu_node || {})[n] || 0));
    o.cpu = {}; for (const role of [...new Set(list.flatMap(x => Object.keys(x.st.cpu || {})))]) o.cpu[role] = agg(list.map(x => (x.st.cpu || {})[role]));
    if (sc === 'S4') { o.series = list.map(x => x.st.series); o.ctrl = list.map(x => x.st.ctrl || []); }
    if (sc === 'S7') { o.fault_s = agg(list.map(x => x.st.fault_s)); o.restarts = list.map(x => x.st.restarts); }
    if (sc === 'SM') { o.mig_ready_ms = agg(list.map(x => x.st.mig ? x.st.mig.ready_ms : NaN)); o.mig_old_gone_ms = agg(list.map(x => x.st.mig ? x.st.mig.old_gone_ms : NaN)); o.mig_to = list.map(x => x.st.mig ? x.st.mig.to : null); }
    res[sc][cfg] = o;
  }
  // hiệu ứng 2x2 trên log p95 (trung bình qua các lần chạy)
  const C = res[sc]; if (!(C.B0 && C.B2 && C.B3 && C.P)) continue;
  const eff = {};
  for (const k of Object.keys(C.P).filter(k => k.includes('|') && C.P[k].p95)) {
    const L = c => C[c][k] && C[c][k].p95 && C[c][k].p95.mean > 0 ? Math.log10(C[c][k].p95.mean) : NaN;
    const [b0, b2, b3, p] = ['B0', 'B2', 'B3', 'P'].map(L);
    if ([b0, b2, b3, p].every(Number.isFinite)) eff[k] = { split_with_qos: +(p - b3).toFixed(3), split_without_qos: +(b2 - b0).toFixed(3), qos_mono: +(b3 - b0).toFixed(3), qos_split: +(p - b2).toFixed(3), interaction: +((p - b3) - (b2 - b0)).toFixed(3) };
  }
  res[sc].effects_log10_p95 = eff;
}
console.log(JSON.stringify(res, null, 1));
