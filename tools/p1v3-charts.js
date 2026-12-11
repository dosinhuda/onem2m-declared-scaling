// SPDX-License-Identifier: AGPL-3.0-or-later
// Hình cho bài 1 (bản 3.0 trở đi). Ra SVG trong results/fig-p1v3/, đổi sang PNG bằng svg2png.js.
// Dữ liệu: results/cgstat-p1v2-V.jsonl (pha V), results/figdata-p1v3.json (F20, M19), results/bench-shard-p1v2-M19.jsonl,
// bảng khe 5s của H3 (chép từ analysis/paper1-ket-qua-vong2.md, mục Pha H3).
// Màu Okabe-Ito, mỗi chuỗi có thêm kiểu nét hoặc dấu để không phụ thuộc màu.
// Dùng: node p1v3-charts.js
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', 'results'), OUT = path.join(R, 'fig-p1v3');
fs.mkdirSync(OUT, { recursive: true });
const C = { blue: '#0072B2', orange: '#D55E00', green: '#009E73', pink: '#CC79A7', gray: '#666666', ink: '#222222', grid: '#DDDDDD' };
const F = 'font-family="Helvetica, Arial, sans-serif"';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const txt = (x, y, s, o = '') => `<text x="${x}" y="${y}" ${F} ${/font-size/.test(o) ? '' : 'font-size="11"'} fill="${C.ink}" ${o}>${esc(s)}</text>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;
const save = (n, s) => fs.writeFileSync(path.join(OUT, n), s);

// Trục: trả về hàm đổi toạ độ và chuỗi SVG lưới, nhãn.
function axes(x0, y0, w, h, xmin, xmax, ymin, ymax, xt, yt, xl, yl, yfmt = v => v) {
  const X = v => x0 + (v - xmin) / (xmax - xmin) * w, Y = v => y0 + h - (v - ymin) / (ymax - ymin) * h;
  let s = '';
  for (const v of yt) s += `<line x1="${x0}" x2="${x0 + w}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/>` + txt(x0 - 6, Y(v) + 4, yfmt(v), 'text-anchor="end"');
  for (const v of xt) s += txt(X(v), y0 + h + 15, v, 'text-anchor="middle"');
  s += `<line x1="${x0}" x2="${x0 + w}" y1="${y0 + h}" y2="${y0 + h}" stroke="${C.ink}"/>`;
  s += txt(x0 + w / 2, y0 + h + 32, xl, 'text-anchor="middle"');
  s += `<text transform="translate(${x0 - 40},${y0 + h / 2}) rotate(-90)" ${F} font-size="11" fill="${C.ink}" text-anchor="middle">${esc(yl)}</text>`;
  return { X, Y, s };
}
const line = (pts, col, dash = '', w = 2) => `<polyline fill="none" stroke="${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" points="${pts.map(p => p.join(',')).join(' ')}"/>`;
const legend = (x, y, items) => items.map((it, i) => `<line x1="${x}" x2="${x + 22}" y1="${y + i * 16}" y2="${y + i * 16}" stroke="${it[1]}" stroke-width="2" ${it[2] ? `stroke-dasharray="${it[2]}"` : ''}/>` + txt(x + 28, y + i * 16 + 4, it[0])).join('');

// Fig. 2: chu kỳ bị cắt trong đợt tải, pha V (trung bình 3 lần, vạch là thấp nhất, cao nhất).
{
  const rows = fs.readFileSync(path.join(R, 'cgstat-p1v2-V.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const g = {}; for (const r of rows) { const m = r.run.match(/^V(C|W30)-T16-(B0\w*)-r/); const k = m[1] + '|' + m[2]; (g[k] = g[k] || []).push(r.burst.thr); }
  const cfg = [['B0', '1 core, quota', C.orange], ['B0b', 'quota + cpu.max.burst', C.pink], ['B0P', 'declaration-driven resize', C.blue]];
  const W = 540, H = 260, a = axes(60, 20, 430, 180, 0, 2, 0, 150, [], [0, 30, 60, 90, 120, 150], '', 'Throttled periods in the burst');
  let b = a.s;
  ['C', 'W30'].forEach((w, gi) => {
    cfg.forEach(([k, lab, col], ci) => {
      const v = g[w + '|' + k] || [0]; const m = v.reduce((x, y) => x + y, 0) / v.length;
      const x = 60 + gi * 215 + 30 + ci * 52, y = a.Y(m), hh = a.Y(0) - y;
      b += `<rect x="${x}" y="${y}" width="40" height="${Math.max(hh, 0.5)}" fill="${col}"/>`;
      b += `<line x1="${x + 20}" x2="${x + 20}" y1="${a.Y(Math.min(...v))}" y2="${a.Y(Math.max(...v))}" stroke="${C.ink}"/>`;
      b += txt(x + 44, y - 4, m.toFixed(0), 'text-anchor="start"');
    });
    b += txt(60 + gi * 215 + 108, 218, w === 'C' ? 'Cold, 25-fold burst' : 'Warm, 30-fold burst', 'text-anchor="middle"');
  });
  b += legend(70, 245, []) + cfg.map(([k, lab, col], i) => `<rect x="${20 + i * 170}" y="236" width="10" height="10" fill="${col}"/>` + txt(34 + i * 170, 245, `${k}: ${lab}`, 'font-size="10"')).join('');
  save('fig2-throttling.svg', svg(W, H, b));
}

// Fig. 3: B0P với pod hàng xóm, vi phạm NOTIFY và thời gian chờ CPU theo khe 5s (H3).
{
  const slot = [0, 5, 10, 15, 20, 25];
  const cold = { v: [58.8, 27.0, 5.2, 3.9, 5.9, 17.9], w: [523, 298, 287, 273, 220, 278] };
  const warm = { v: [54.9, 69.5, 73.1, 94.1, 93.8, 95.1], w: [346, 281, 309, 245, 230, 255] };
  const quiet = { v: [1.6, 0.3, 0.0, 0.0, 0.0, 0.0], w: [11, 11, 13, 13, 14, 13] };
  const W = 560, H = 250; let b = '';
  const a1 = axes(60, 20, 200, 160, 0, 25, 0, 100, slot, [0, 25, 50, 75, 100], 'Seconds into the burst (5 s slots)', 'NOTIFY late (%)');
  const p = (o, a) => slot.map((s, i) => [a.X(s), a.Y(o[i])]);
  b += a1.s + line(p(cold.v, a1), C.blue) + line(p(warm.v, a1), C.orange, '6 3') + line(p(quiet.v, a1), C.gray, '2 3');
  const a2 = axes(340, 20, 200, 160, 0, 25, 0, 600, slot, [0, 150, 300, 450, 600], 'Seconds into the burst (5 s slots)', 'CPU wait per slot (ms)');
  b += a2.s + line(p(cold.w, a2), C.blue) + line(p(warm.w, a2), C.orange, '6 3') + line(p(quiet.w, a2), C.gray, '2 3');
  b += legend(70, 222, [['Cold, with neighbour', C.blue]]) + legend(230, 222, [['Warm, with neighbour', C.orange, '6 3']]) + legend(400, 222, [['Warm, no neighbour', C.gray, '2 3']]);
  save('fig3-neighbour-wait.svg', svg(W, H, b));
}

const FD = JSON.parse(fs.readFileSync(path.join(R, 'figdata-p1v3.json'), 'utf8'));

// Fig. 4: một lần B0XF, ô lạnh khai đúng (F20C-B0XF-r1): CPU của A, nhu cầu khai báo, mốc chia và thu về, vi phạm mỗi giây.
// Nhãn mốc viết dọc, ngắn (1 đến 4), đặt sát vạch ở vùng trống giữa đường nhu cầu (khoảng 2 lõi) và đường CPU của A.
{
  const tl = FD.tl2, W = 560, H = 300; let b = '';
  const a = axes(60, 20, 460, 150, 0, 60, 0, 2.5, [0, 10, 20, 30, 40, 50, 60], [0, 0.5, 1, 1.5, 2, 2.5], '', 'Cores');
  b += a.s;
  b += `<rect x="${a.X(15)}" y="20" width="${a.X(45) - a.X(15)}" height="150" fill="${C.orange}" fill-opacity="0.08"/>` + txt(a.X(30), 34, 'declared burst window', 'text-anchor="middle"');
  b += line(tl.use.map(u => [a.X(u[0]), a.Y(Math.min(u[2], 2.5))]), C.gray, '6 3');
  b += line(tl.use.map(u => [a.X(u[0]), a.Y(u[1])]), C.blue);
  const vt = (t, s, side, dash) => { const x = a.X(t); return `<line x1="${x}" x2="${x}" y1="56" y2="170" stroke="${C.green}" ${dash ? 'stroke-dasharray="2 2"' : ''}/>` + `<text transform="translate(${x + (side < 0 ? -14 : 11)},${a.Y(0.75)}) rotate(-90)" ${F} font-size="10" fill="${C.ink}">${esc(s)}</text>`; };
  for (const e of tl.ev) {
    if (e[1] === 'shard-out') { const s0 = e[0]; b += vt(s0, '1 create B', -1, true) + vt(s0 + e[3].ready / 1000, '2 B ready', 1, true) + vt(s0 + e[3].switch / 1000, '3 move', 1, false); }
    if (e[1] === 'shard-in') b += vt(e[0], '4 merge', -1, false);
  }
  const a2 = axes(60, 200, 460, 60, 0, 60, 0, 20, [0, 10, 20, 30, 40, 50, 60], [0, 10, 20], 'Seconds since start of run', 'Late (%)');
  b += a2.s + tl.viol.map((v, i) => v == null ? '' : `<rect x="${a2.X(i) + 1}" y="${a2.Y(Math.min(100 * v, 20))}" width="5" height="${a2.Y(0) - a2.Y(Math.min(100 * v, 20))}" fill="${C.orange}"/>`).join('');
  b += legend(200, 72, [['CPU used by A', C.blue], ['Declared demand (cores)', C.gray, '6 3']]);
  save('fig4-b0xf-timeline.svg', svg(W, H, b));
}

// Fig. 5: khai thiếu ×0.25, vi phạm NOTIFY mỗi giây (trung bình 3 lần), giây 10 đến 40.
{
  const W = 520, H = 250; let b = '';
  const a = axes(60, 20, 430, 170, 10, 40, 0, 100, [10, 15, 20, 25, 30, 35, 40], [0, 25, 50, 75, 100], 'Seconds since start of run (burst starts at 15 s)', 'NOTIFY late (%)');
  b += a.s + `<line x1="${a.X(15)}" x2="${a.X(15)}" y1="20" y2="190" stroke="${C.ink}" stroke-dasharray="2 2"/>`;
  const mean = arr => arr[0].map((_, i) => { const v = arr.map(r => r[i]).filter(x => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; });
  const S = [['B0XF', C.blue, ''], ['B0X', C.orange, '6 3'], ['B0P', C.green, '2 3']];
  for (const [k, col, d] of S) b += line(mean(FD[k]).map((v, i) => [a.X(10 + i + 0.5), a.Y(100 * v)]), col, d);
  b += legend(330, 40, [['B0XF (with spare)', C.blue], ['B0X (no spare)', C.orange, '6 3'], ['B0P (in-place resize)', C.green, '2 3']]);
  save('fig5-underdeclared.svg', svg(W, H, b));
}

// Fig. 6: thời gian chép trạng thái theo số bản ghi (M19, không tải).
{
  const rows = fs.readFileSync(path.join(R, 'bench-shard-p1v2-M19.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const W = 520, H = 240; let b = '';
  const a = axes(60, 20, 430, 160, 0, 200, 0, 5, [0, 50, 100, 150, 200], [0, 1, 2, 3, 4, 5], 'Records copied (thousands)', 'Copy time (s)');
  b += a.s;
  for (const r of rows) {
    const col = r.n % 3 === 0 && false ? C.orange : C.blue;
    b += `<circle cx="${a.X(r.n / 1000)}" cy="${a.Y(r.total_ms / 1000)}" r="4" fill="none" stroke="${col}" stroke-width="1.5"/>`;
  }
  b += txt(a.X(186), a.Y(4.6), '128 tenants × 3000 CIN', 'text-anchor="end"') + txt(a.X(14), a.Y(0.15), '16 tenants × 1000 CIN');
  save('fig6-copy-time.svg', svg(W, H, b));
}

// Fig. 1: kiến trúc. Đường nối đi ngang hoặc dọc (gấp khúc), đầu mũi tên vẽ bằng tam giác. Chữ trong khối căn giữa
// theo cả hai chiều. Kiểm tra tự động (lỗi thì dừng): mỗi đường bắt đầu và kết thúc trên viền một khối; không đoạn nối nào
// cắt qua khối khác; không nhãn nào đè lên khối hay đoạn nối; chữ cách viền khối ít nhất 8px (ước 6.0px mỗi ký tự cỡ 10,
// 6.6px cỡ 11 đậm).
{
  const W = 760, H = 340; let b = '';
  const B = {
    ae: [10, 20, 170, 76, 'Tenant AEs', ['activityPatternElements', 'data size, subscriptions']],
    ext: [215, 20, 160, 76, 'Hint extractor', ['retrieve and discovery', 'every 10 s']],
    ctl: [420, 20, 220, 76, 'Controller', ['declared CPU demand', 'shard at 1.05 cores', 'spare at 0.7 cores used']],
    dev: [10, 244, 170, 56, 'Devices (UEs)', ['over SD-Core 5G']],
    rtr: [215, 124, 130, 202, 'Router', ['one Service', 'per tenant']],
    a: [400, 124, 210, 52, 'CSE A', ['1 dedicated core, all tenants'], C.blue],
    b: [400, 196, 210, 52, 'CSE B', ['1 dedicated core, odd tenants'], C.green],
    s: [400, 268, 210, 58, 'Spare CSE S', ['Burstable, warm,', 'state copied every 5 s'], C.orange],
  };
  const LH = 14;
  for (const k in B) {
    const [x, y, w, h, t, sub, col] = B[k]; const n = 1 + sub.length, y0 = y + (h - n * LH) / 2 + 11;
    b += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#F4F7FB" stroke="${col || C.ink}" stroke-width="1.4"/>`
      + txt(x + w / 2, y0, t, 'text-anchor="middle" font-weight="bold"')
      + sub.map((s2, i) => txt(x + w / 2, y0 + (i + 1) * LH, s2, 'text-anchor="middle" font-size="10"')).join('');
  }
  // Đoạn nối: [điểm..., nét, nhãn, toạ độ nhãn]. create, copy và fallback ra từ cạnh phải của Controller.
  const E = [
    [[[180, 58], [215, 58]], '', 'ape', [197, 52, 'middle']],
    [[[375, 58], [420, 58]], '', 'rates', [397, 52, 'middle']],
    [[[640, 72], [670, 72], [670, 222], [610, 222]], '4 3', 'create, copy', [664, 190, 'end']],
    [[[640, 44], [712, 44], [712, 297], [610, 297]], '4 3', 'fallback', [706, 262, 'end']],
    [[[610, 150], [626, 150], [626, 96]], '2 2', 'metrics', [620, 113, 'end']],
    [[[180, 272], [215, 272]], '', '', null],
    [[[345, 150], [400, 150]], '', '', null],
    [[[345, 222], [400, 222]], '', '', null],
    [[[345, 297], [400, 297]], '2 2', '', null],
  ];
  const head = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L; const bx = q[0] - 8 * ux, by = q[1] - 8 * uy; return `<polygon points="${q[0]},${q[1]} ${bx - 4 * uy},${by + 4 * ux} ${bx + 4 * uy},${by - 4 * ux}" fill="${C.ink}"/>`; };
  for (const [pts, dash, lab, lp] of E) {
    b += `<polyline fill="none" stroke="${C.ink}" stroke-width="1.2" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts.map(q => q.join(',')).join(' ')}"/>` + head(pts[pts.length - 2], pts[pts.length - 1]);
    if (lab) b += txt(lp[0], lp[1], lab, `text-anchor="${lp[2]}" font-size="10"`);
  }
  const inside = (x, y, r, m = 0) => x > r[0] + m && x < r[0] + r[2] - m && y > r[1] + m && y < r[1] + r[3] - m;
  const onEdge = (p, r) => (Math.abs(p[0] - r[0]) < 0.5 || Math.abs(p[0] - r[0] - r[2]) < 0.5) && p[1] >= r[1] && p[1] <= r[1] + r[3]
    || (Math.abs(p[1] - r[1]) < 0.5 || Math.abs(p[1] - r[1] - r[3]) < 0.5) && p[0] >= r[0] && p[0] <= r[0] + r[2];
  const bad = [];
  for (const [pts] of E) for (const p of [pts[0], pts[pts.length - 1]]) if (!Object.values(B).some(r => onEdge(p, r))) bad.push(`đầu mút ${JSON.stringify(p)} không nằm trên viền khối nào`);
  for (const [pts] of E) for (let i = 0; i + 1 < pts.length; i++) for (let t = 0.02; t < 0.98; t += 0.02) {
    const x = pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), y = pts[i][1] + t * (pts[i + 1][1] - pts[i][1]);
    for (const k in B) if (inside(x, y, B[k], 0)) bad.push(`đoạn ${JSON.stringify(pts)} cắt khối ${k}`);
  }
  for (const [pts, , lab, lp] of E) { if (!lab) continue; const w = lab.length * 6.0, x0 = lp[2] === 'middle' ? lp[0] - w / 2 : lp[2] === 'end' ? lp[0] - w : lp[0], r = [x0, lp[1] - 9, w, 11];
    if (x0 < 0 || x0 + w > W) bad.push(`nhãn ${lab} ra ngoài hình`);
    for (const k in B) { const q = B[k]; if (r[0] < q[0] + q[2] && r[0] + r[2] > q[0] && r[1] < q[1] + q[3] && r[1] + r[3] > q[1]) bad.push(`nhãn ${lab} đè khối ${k}`); }
    for (const [p2] of E) for (let i = 0; i + 1 < p2.length; i++) for (let t = 0; t <= 1; t += 0.02) { const x = p2[i][0] + t * (p2[i + 1][0] - p2[i][0]), y = p2[i][1] + t * (p2[i + 1][1] - p2[i][1]); if (inside(x, y, r)) { bad.push(`nhãn ${lab} đè đoạn ${JSON.stringify(p2)}`); break; } } }
  for (const k in B) { const q = B[k]; if (q[4].length * 6.6 > q[2] - 16) bad.push(`tiêu đề khối ${k} sát viền`); for (const t of q[5]) if (t.length * 6.0 > q[2] - 16) bad.push(`chữ '${t}' sát viền khối ${k}`); if ((1 + q[5].length) * LH > q[3] - 12) bad.push(`khối ${k} thấp quá`); }
  if (bad.length) throw new Error('Fig. 1: ' + [...new Set(bad)].join('; '));
  save('fig1-architecture.svg', svg(W, H, b));
}
console.log('ok', fs.readdirSync(OUT).join(' '));
