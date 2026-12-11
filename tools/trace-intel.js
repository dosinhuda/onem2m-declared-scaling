// SPDX-License-Identifier: AGPL-3.0-or-later
// Bài 1 bản 3.0: dựng tải phát lại từ vết thật Intel Berkeley Lab (data.txt.gz, 54 mote, mỗi mote đọc mỗi 31s, 28/02 đến 05/04/2004).
// Lấy MIN phút từ thời điểm START của ngày DATE, 16 mote cho trước; mỗi mote là một tenant. Nén thời gian FACTOR lần, đặt vào
// lần chạy từ giây OFF; mỗi bản đọc sinh K CIN rải đều trong SPREAD giây sau thời điểm của nó.
// Ra: <out>/t<i>.json (mảng thời điểm, giây) và decl.txt (tốc độ CIN trung bình của từng tenant trong cửa sổ, dùng để khai báo).
// Dùng: zcat data.txt.gz | node trace-intel.js <out> DATE START MIN FACTOR K OFF SPREAD mote1,mote2,...
'use strict';
const fs = require('fs'), path = require('path'), rl = require('readline');
const [OUT, DATE, START, MIN, FACTOR, K, OFF, SPREAD, MOTES] = process.argv.slice(2);
const motes = MOTES.split(',').map(Number); const t0 = Date.parse(`${DATE}T${START}:00Z`), t1 = t0 + 60000 * +MIN;
const per = motes.map(() => []);
rl.createInterface({ input: process.stdin }).on('line', l => {
  const c = l.trim().split(/\s+/); if (c.length < 4 || c[0] !== DATE) return;
  const t = Date.parse(`${c[0]}T${c[1].slice(0, 12)}Z`); if (!(t >= t0 && t < t1)) return;
  const i = motes.indexOf(+c[3]); if (i < 0) return; per[i].push(t);
}).on('close', () => {
  fs.mkdirSync(OUT, { recursive: true }); const decl = [], span = (t1 - t0) / 1000 / +FACTOR;
  per.forEach((ts, i) => {
    ts.sort((x, y) => x - y); const offs = [];
    for (const t of ts) { const b = +OFF + (t - t0) / 1000 / +FACTOR; for (let j = 0; j < +K; j++) offs.push(+(b + (j / +K) * +SPREAD).toFixed(3)); }
    fs.writeFileSync(path.join(OUT, `t${i}.json`), JSON.stringify(offs)); decl.push((offs.length / span).toFixed(2));
  });
  fs.writeFileSync(path.join(OUT, 'decl.txt'), decl.join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ source: 'Intel Berkeley Lab data.txt.gz', DATE, START, MIN: +MIN, FACTOR: +FACTOR, K: +K, OFF: +OFF, SPREAD: +SPREAD, motes, readings: per.map(x => x.length) }));
  console.log('readings per mote', per.map(x => x.length).join(' '), 'decl', decl.join(' '));
});
