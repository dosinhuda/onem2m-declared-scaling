// SPDX-License-Identifier: AGPL-3.0-or-later
// Bài 1 bản 3.0, baseline học máy (B0XM): huấn luyện MLP một lớp ẩn dự báo tốc độ CIN của mọi tenant sau LEAD giây.
// Dữ liệu: các lần chạy trước trong results-p1v2 (t*.csv của bộ sinh tải, thời điểm gửi từng CIN), mẫu 0.5s.
// Đầu vào: 20 mẫu tốc độ gần nhất (chia SCALE) và thời điểm trong lần chạy (chia TSCALE); đầu ra: tốc độ sau LEAD giây.
// Huấn luyện Adam, sai số bình phương; tách 20% lần chạy để kiểm tra (theo tên lần chạy, cố định bằng hạt giống).
// Dùng: node ml-train.js <results-p1v2> <tiền tố,...> <ra.json> [LEAD=10] [HIDDEN=16] [EPOCHS=30]
'use strict';
const fs = require('fs'), path = require('path');
const [R, PFX, OUT] = process.argv.slice(2); const LEAD = +(process.argv[5] || 10), HID = +(process.argv[6] || 16), EP = +(process.argv[7] || 30);
const N = 20, DT = 0.5, SCALE = 1200, TSCALE = 180, K = Math.round(LEAD / DT);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const runs = fs.readdirSync(R).filter(d => PFX.split(',').some(p => d.startsWith(p)) && !/failed|crashed|noroute|nonotify/.test(d) && fs.existsSync(path.join(R, d, 't0_ms'))).sort();
function series(d) {
  const t0 = +fs.readFileSync(path.join(R, d, 't0_ms')); const n = new Array(Math.ceil(190 / DT)).fill(0);
  for (const f of fs.readdirSync(path.join(R, d)).filter(f => /^t\d+\.csv$/.test(f)))
    for (const l of fs.readFileSync(path.join(R, d, f), 'utf8').split('\n').slice(1)) { const c = l.split(','); if (c[1] !== 'CIN') continue; const i = Math.floor((+c[0] - t0) / 1000 / DT); if (i >= 0 && i < n.length) n[i]++; }
  return n.map(x => x / DT);
}
const train = [], test = [];
for (const d of runs) { const s = series(d); const dst = rnd() < 0.2 ? test : train;
  for (let i = N - 1; i + K < s.length; i++) dst.push([s.slice(i - N + 1, i + 1).map(v => v / SCALE).concat([(i * DT) / TSCALE]), s[i + K] / SCALE]); }
const IN = N + 1; const W1 = Array.from({ length: HID }, () => Array.from({ length: IN }, () => (rnd() - 0.5) * 0.4)), b1 = new Array(HID).fill(0), W2 = Array.from({ length: HID }, () => (rnd() - 0.5) * 0.4); let b2 = 0;
// Nhánh tuyến tính (nối tắt), khởi đầu bằng trung bình 4 mẫu cuối: mạng chỉ học phần chênh so với cách giữ nguyên tốc độ.
const WL = new Array(IN).fill(0); for (let i = N - 4; i < N; i++) WL[i] = 0.25;
const P = [W1, b1, W2]; const m = {}, v = {}; let step = 0;
const fwd = x => { const h = W1.map((w, j) => Math.tanh(w.reduce((a, wi, i) => a + wi * x[i], b1[j]))); return [h, h.reduce((a, hj, j) => a + hj * W2[j], b2) + WL.reduce((a, w, i) => a + w * x[i], 0)]; };
const mae = set => set.reduce((a, [x, y]) => a + Math.abs(fwd(x)[1] - y), 0) / set.length * SCALE;
const lr = +(process.env.LR || 0.0005), B1 = 0.9, B2 = 0.999, EPS = 1e-8;
function adam(key, g, arr, i) { m[key] = B1 * (m[key] || 0) + (1 - B1) * g; v[key] = B2 * (v[key] || 0) + (1 - B2) * g * g; const mh = m[key] / (1 - B1 ** step), vh = v[key] / (1 - B2 ** step); arr[i] -= lr * mh / (Math.sqrt(vh) + EPS); }
for (let ep = 0; ep < EP; ep++) {
  for (let i = train.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [train[i], train[j]] = [train[j], train[i]]; }
  for (let s0 = 0; s0 < train.length; s0 += 64) {
    const batch = train.slice(s0, s0 + 64); const gW1 = W1.map(r => r.map(() => 0)), gb1 = b1.map(() => 0), gW2 = W2.map(() => 0), gWL = WL.map(() => 0); let gb2 = 0;
    for (const [x, y] of batch) { const [h, o] = fwd(x); const e = 2 * (o - y) / batch.length; gb2 += e; for (let i = 0; i < IN; i++) gWL[i] += e * x[i];
      for (let j = 0; j < HID; j++) { gW2[j] += e * h[j]; const dh = e * W2[j] * (1 - h[j] * h[j]); gb1[j] += dh; for (let i = 0; i < IN; i++) gW1[j][i] += dh * x[i]; } }
    step++; for (let j = 0; j < HID; j++) { adam('w2' + j, gW2[j], W2, j); adam('b1' + j, gb1[j], b1, j); for (let i = 0; i < IN; i++) adam(`w1${j}_${i}`, gW1[j][i], W1[j], i); }
    const o = [b2]; adam('b2', gb2, o, 0); b2 = o[0]; for (let i = 0; i < IN; i++) adam('wl' + i, gWL[i], WL, i);
  }
  if (ep % 5 === 4 || ep === EP - 1) console.log(`epoch ${ep + 1}: MAE train ${mae(train).toFixed(1)}/s, test ${mae(test).toFixed(1)}/s`);
}
// RMSE và tỉ lệ báo trước: với mỗi lần bắt đầu đợt (tốc độ hiện tại vượt 600/s ngay sau mẫu dưới 200/s), dự báo có vượt
// TH (mặc định 370/s, mức làm nhu cầu vượt ngưỡng chia) ở ít nhất một mẫu từ LEAD đến 2s trước lúc bắt đầu không.
const TH = +(process.env.TH || 370);
const rmse = (set, f) => Math.sqrt(set.reduce((acc, [x, y]) => acc + (f(x) - y) ** 2, 0) / set.length) * SCALE;
const mdl = x => fwd(x)[1], per = x => x[N - 1];
const onset = f => { let hit = 0, tot = 0; for (let o = K; o < test.length; o++) { if (test[o][0][N - 1] * SCALE < 600 || test[o - 1][0][N - 1] * SCALE >= 200) continue; tot++; let ok = false; for (let jj = o - K; jj <= o - 4; jj++) if (f(test[jj][0]) * SCALE >= TH) ok = true; if (ok) hit++; } return tot ? (hit + '/' + tot) : '0/0'; };
console.log('RMSE test: mô hình ' + rmse(test, mdl).toFixed(1) + '/s, giữ nguyên ' + rmse(test, per).toFixed(1) + '/s; báo trước đợt: mô hình ' + onset(mdl) + ', giữ nguyên ' + onset(per));
const naive = test.reduce((a, [x, y]) => a + Math.abs(x[N - 1] - y), 0) / test.length * SCALE;
const model = { n: N, dt: DT, lead: LEAD, scale: SCALE, tscale: TSCALE, W1, b1, W2, b2, WL, runs: runs.length, samples: { train: train.length, test: test.length }, mae_test: +mae(test).toFixed(2), mae_naive_test: +naive.toFixed(2) };
fs.writeFileSync(OUT, JSON.stringify(model)); console.log(`runs ${runs.length}, train ${train.length}, test ${test.length}, MAE test ${model.mae_test}/s, naive (persistence) ${model.mae_naive_test}/s`);
