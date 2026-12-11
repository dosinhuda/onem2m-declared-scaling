// SPDX-License-Identifier: AGPL-3.0-or-later
// Bộ điều khiển vòng kín cho S4 trên testbed (bài báo 3, giai đoạn 2). Mỗi giây đọc /metrics (giao diện CSF, cổng 9100)
// của từng CNF được theo dõi, lấy chỉ số trễ là max(p95 thời gian phục vụ Mca, p95 trễ xử lý sự kiện tài nguyên).
// CNF nào vượt ngưỡng lần đầu thì được tăng giới hạn CPU bằng thay đổi kích thước tại chỗ (in-place resize,
// không khởi động lại pod); mỗi CNF tăng một lần. Ghi các mốc: detect, patched (API trả về), applied (trạng thái pod
// báo giới hạn mới), cgroup (cpu.max trong pod đổi).
// Ngưỡng theo CNF bằng mục tiêu SLO của thao tác chính: subnot 50 ms (NOTIFY), dmr 100 (CIN), regsec 100 (REG), misc 200 (DIS);
// --th đặt một ngưỡng chung thay cho bảng này.
// Dùng: node s4-controller.js --cnf dmr=http://<ip>:9100,subnot=... --to 1 --dur 70 --out ctrl.jsonl [--th 50] [--observe]
'use strict';
const http = require('http'); const { execFileSync } = require('child_process'); const fs = require('fs');
const a = {}; const av = process.argv.slice(2);
for (let i = 0; i < av.length; i++) if (av[i].startsWith('--')) { const nx = av[i + 1]; a[av[i].slice(2)] = nx && !nx.startsWith('--') ? (i++, nx) : true; }
// Vòng 3: --to nhận thêm mức riêng theo CNF, ví dụ --to 1,dmrsub=1.3 (chế độ pool: dmrsub tăng 0.7 lõi như DMR ở split).
const out = fs.createWriteStream(a.out || 'ctrl.jsonl'); const TOS = String(a.to || '1').split(',');
const TO_DEF = TOS.find(x => !x.includes('=')) || '1'; const TO_MAP = Object.fromEntries(TOS.filter(x => x.includes('=')).map(x => x.split('=')));
const toOf = app => TO_MAP[app] || TO_DEF;
const THS = { subnot: 50, dmr: 100, regsec: 100, misc: 200, 'cse-mono': 50, dmrsub: 50 };
const thOf = app => a.th ? +a.th : (THS[app] || 100);
const CNF = Object.fromEntries(a.cnf.split(',').map(kv => kv.split('=')));
const kc = args => execFileSync('kubectl', ['-n', 'onem2m', ...args], { encoding: 'utf8' });
const get = url => new Promise(res => { http.get(url + '/metrics', r => { let b = ''; r.on('data', d => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { res(null); } }); }).on('error', () => res(null)); });
const podOf = app => kc(['get', 'pod', '-l', `app=${app}`, '-o', 'jsonpath={.items[0].metadata.name}']).trim();
const cpuMax = pod => { try { return kc(['exec', pod, '--', 'cat', '/sys/fs/cgroup/cpu.max']).trim(); } catch (e) { return ''; } };
const limit = pod => { try { return kc(['get', 'pod', pod, '-o', 'jsonpath={.status.containerStatuses[0].resources.limits.cpu}']).trim(); } catch (e) { return ''; } };
const scaled = {}; const t0 = Date.now(); const end = t0 + 1000 * +(a.dur || 70);
async function scale(app) {
  const pod = podOf(app); const before = cpuMax(pod); const td = Date.now();
  const patch = JSON.stringify({ spec: { containers: [{ name: 'cse', resources: { requests: { cpu: toOf(app) }, limits: { cpu: toOf(app) } } }] } });
  kc(['patch', 'pod', pod, '--subresource', 'resize', '--patch', patch]);
  const tp = Date.now(); let ta = 0, tc = 0;
  while ((!ta || !tc) && Date.now() - td < 30000) {
    if (!ta) { const l = limit(pod); const T = toOf(app); if (l === T || l === `${Math.round(+T * 1000)}m`) ta = Date.now(); }
    if (!tc) { const c = cpuMax(pod); if (c && c !== before) tc = Date.now(); }
  }
  out.write(JSON.stringify({ t: td, ev: 'scale', cnf: app, pod, to: toOf(app), before, after: cpuMax(pod), patched_ms: tp - td, applied_ms: ta ? ta - td : null, cgroup_ms: tc ? tc - td : null }) + '\n');
}
(async function loop() {
  while (Date.now() < end) {
    const t = Date.now();
    for (const [app, url] of Object.entries(CNF)) {
      const m = await get(url); if (!m) continue;
      const lat = Math.max(m.served.p95, (m.lag || {}).p95 || 0);
      out.write(JSON.stringify({ t, ev: 'tick', cnf: app, n: m.served.n, p95: m.served.p95, lag95: (m.lag || {}).p95, cpu_ms: m.cpu_ms }) + '\n');
      if (!a.observe && !scaled[app] && lat > thOf(app)) { scaled[app] = true; out.write(JSON.stringify({ t: Date.now(), ev: 'detect', cnf: app, lat }) + '\n'); scale(app); }
    }
    await new Promise(r => setTimeout(r, Math.max(0, 1000 - (Date.now() - t))));
  }
  setTimeout(() => out.end(), 3000);
})();
