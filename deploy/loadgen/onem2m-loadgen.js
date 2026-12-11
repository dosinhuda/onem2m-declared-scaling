// SPDX-License-Identifier: AGPL-3.0-or-later
// Bộ sinh tải oneM2M (HTTP binding) cho testbed thật. Chạy trong không gian mạng của một UE (nsenter -n).
// Mỗi thao tác gửi tới cổng của nhóm CSF tương ứng, để UPF phân loại được theo cổng (Bảng II):
//   REG -> REGSEC, SUB -> SUBNOT, CIN và RET -> DMR, DIS -> MISC.
// Dùng:
//   node onem2m-loadgen.js --host 192.168.250.1 --tenant t0 --bind 192.168.100.2 --dur 40 --out t0.csv
//     [--ports reg=30081,sub=30082,dmr=30083,dmg=30084,misc=30085] [--scale 1]
//     [--flood 64 --flood-from 10]   # thêm 64 luồng tạo CIN vòng kín từ giây thứ 10 (kịch bản S2)
//     [--flood-op DIS --flood-rate 12 --flood-lim 100 --flood-from 10]   # vòng 2, S6: thêm luồng vòng hở (Poisson, 12 yêu cầu/giây)
//                    # của thao tác DIS (discovery fu=1 ty=4, lim 100) hoặc CIN từ giây 10; ghi là DISF hoặc CINF
//     [--cse om2m]   # OM2M 1.5.0: RET đọc 'la' theo ID container (đường dẫn phân cấp tới 'la' trả 404 ở bản này)
//   [--no-keepalive]   # mỗi yêu cầu một kết nối TCP mới (bài báo 2, thí nghiệm A2)
//   [--subs 3]         # số subscription trên container dữ liệu (mặc định 1); xem phần setup
//   [--burst 60:4:10]  # tải dồn dập ở ranh giới kỳ (bài báo 2): trong W=4 giây quanh mỗi bội số của P=60 giây theo đồng hồ,
//                      # tốc độ mọi thao tác nhân M=10 (Poisson không thuần nhất, lấy mẫu bằng phương pháp thinning)
//   [--update 20:1048576:10]  # bài báo 3, S3: từ giây 10 mở 20 lượt tải song song ảnh phần mềm 1 MiB từ DMG (GET /cse-in/fw/<byte>),
//                             # ghi thời gian hoàn tất của mỗi lượt là thao tác FW
//   [--window 15:45:25]  # bài báo 3, S4: tốc độ CIN nhân 25 trong khoảng giây 15 đến 45 kể từ lúc bắt đầu
//   [--t0 <epoch ms>]   # bài báo 1: mọi tenant bắt đầu tải đúng thời điểm này (đồng bộ giữa các UE)
//   [--announce]        # bài báo 1: khai báo đợt tải trước trong activityPatternElements (ape) của AE:
//                       # lịch "sce" 7 trường theo UTC (TS-0004 bảng 7.4.9.1-4) và dsi = byte nội dung dự kiến mỗi cửa sổ
//   [--hint-shift 5]    # gợi ý sai: lịch khai báo lệch so với tải thật (giây, dương là khai muộn)
//   [--replay t3.json]  # bài báo 1 bản 3.0: phát lại vết thật: mảng thời điểm (giây kể từ t0) gửi CIN, thay vòng Poisson của CIN
//   [--decl-rate 19.2]  # tốc độ CIN (yêu cầu/giây) dùng để tính dsi khai báo, thay RATE.CIN x SCALE (dùng với --replay)
//   [--dsi-scale 1.5]   # bài báo 1 vòng 2: dsi khai báo bằng dsi đúng nhân hệ số này (khai thừa, khai thiếu, gian lận)
//   [--size 1024]       # bài báo 1 vòng 2: nội dung mỗi CIN dài đúng số byte này (mặc định chuỗi ts=<13 chữ số>, 16 byte)
//   [--late-subs 4:20]  # bài báo 1 vòng 2: thêm 4 subscription ở giây 20, sau lần đọc khai báo trước đợt tải (fan-out đổi giữa chừng)
// CSV: t_send_ms,op,tenant,latency_ms (-1 nếu lỗi),status
// Viết cho Node 12 trở lên.
'use strict';
const http = require('http');
const fs = require('fs');

const a = {};
const av = process.argv.slice(2);
for (let i = 0; i < av.length; i++) if (av[i].startsWith('--')) { const nx = av[i + 1]; a[av[i].slice(2)] = nx && !nx.startsWith('--') ? (i++, nx) : true; }
const HOST = a.host || '192.168.250.1';
const TEN = a.tenant || 't0', DUR = +(a.dur || 40), SCALE = +(a.scale || 1), BIND = a.bind;
const PORT = { reg: 30081, sub: 30082, dmr: 30083, dmg: 30084, misc: 30085 };
if (a.ports) a.ports.split(',').forEach(kv => { const [k, v] = kv.split('='); PORT[k] = +v; });
const RATE = { CIN: 50, RET: 20, REG: 1, DIS: 2 };
// --rates CIN=3,RET=1.2,REG=0.5,DIS=0.1 đặt tốc độ từng thao tác (yêu cầu/giây), trước khi nhân --scale.
if (a.rates) a.rates.split(',').forEach(kv => { const [k, v] = kv.split('='); RATE[k] = +v; });
const NPORT = +(a['notify-port'] || 9000);
const SIZE = +(a.size || 16);
const out = fs.createWriteStream(a.out || `${TEN}.csv`); out.write('t_send_ms,op,tenant,latency_ms,status\n');
const agent = new http.Agent({ keepAlive: !a['no-keepalive'], maxSockets: 256, localAddress: BIND });
let rid = 0, lastBody = '', cntRi = '';

function req(group, method, path, ty, body, origin, base) {
  return new Promise(res => {
    const t0 = process.hrtime.bigint();
    const h = { 'X-M2M-Origin': origin || `C${TEN}-lg`, 'X-M2M-RI': `${TEN}-${++rid}`, 'X-M2M-RVI': '3', Accept: 'application/json' };
    const data = body ? JSON.stringify(body) : null;
    if (data) { h['Content-Type'] = `application/json;ty=${ty}`; h['Content-Length'] = Buffer.byteLength(data); }
    let done = false;
    const fin = (ms, st) => { if (!done) { done = true; res({ ms, st }); } };
    const r = http.request({ host: HOST, port: PORT[group], path: (base || '/cse-in') + path, method, headers: h, agent }, resp => {
      let b = ''; resp.on('data', d => { if (b.length < 4096) b += d; });
      resp.on('end', () => { done || (lastBody = b); fin(Number(process.hrtime.bigint() - t0) / 1e6, resp.statusCode); });
    });
    r.on('error', () => fin(-1, 0));
    r.setTimeout(5000, () => { r.destroy(); fin(-1, 0); });
    if (data) r.write(data);
    r.end();
  });
}
const log = (op, t, x) => out.write(`${t},${op},${TEN},${x.ms < 0 ? -1 : x.ms.toFixed(3)},${x.st}\n`);

// Máy nhận thông báo (SUB đặt nct = 1 để thông báo kèm toàn bộ CIN; OM2M mặc định không kèm): nội dung CIN mang thời điểm gửi; độ trễ thông báo = lúc nhận - lúc gửi CIN.
http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
    const now = Date.now(); const m = b.match(/ts=(\d+)/);
    if (m && b.indexOf('m2m:sgn') >= 0) out.write(`${m[1]},NOTIFY,${TEN},${now - +m[1]},200\n`);
    rs.writeHead(200, { 'X-M2M-RSC': '2000', 'X-M2M-RI': rq.headers['x-m2m-ri'] || '' }); rs.end();
  });
}).listen(NPORT, BIND);

const AE = `ae-${TEN}`;
const ops = {
  CIN: () => { const c = `ts=${Date.now()}`; return req('dmr', 'POST', `/${AE}/data`, 4, { 'm2m:cin': { con: SIZE > c.length ? c + 'x'.repeat(SIZE - c.length) : c, cnf: 'text/plain:0' } }); },
  // OM2M: '/cse-ri' được CNF đổi thành '/~/in-cse', tức địa chỉ theo ID tài nguyên.
  RET: () => cntRi ? req('dmr', 'GET', `/${cntRi}/la`, null, null, null, '/cse-ri') : req('dmr', 'GET', `/${AE}/data/la`),
  // Mỗi lần đăng ký là một thiết bị mới, với originator riêng.
  REG: () => { const id = `C${TEN}d${rid + 1}`; return req('reg', 'POST', '', 2, { 'm2m:ae': { rn: id, api: `N${TEN}dev`, rr: false, srv: ['3'] } }, id); },
  DIS: (lim = 10) => req('misc', 'GET', `/${AE}?fu=1&ty=4&lim=${lim}`),
};

(async () => {
  // Chuẩn bị: AE và container của tenant (xoá AE cũ nếu có), đăng ký thông báo.
  await req('reg', 'DELETE', `/${AE}`);
  const T0 = a.t0 ? +a.t0 : 0;
  const ape = a.announce ? announce(T0 || Date.now() + 3000) : null;
  const r1 = await req('reg', 'POST', '', 2, { 'm2m:ae': Object.assign({ rn: AE, api: `N${TEN}app`, rr: true, srv: ['3'], poa: [`http://${BIND}:${NPORT}`] }, ape ? { ape } : {}) });
  const r2 = await req('dmr', 'POST', `/${AE}`, 3, { 'm2m:cnt': { rn: 'data', mni: 100 } });
  if (a.cse === 'om2m') { const m = lastBody.match(/"ri"\s*:\s*"\/[^/"]+\/([^"]+)"/); cntRi = m ? m[1] : ''; }
  const r3 = await req('sub', 'POST', `/${AE}/data`, 23, { 'm2m:sub': { rn: 'sub', nu: [`http://${BIND}:${NPORT}`], enc: { net: [3] }, nct: 1 } });
  // --subs K (bài báo 2, bản 1.3): thêm K-1 subscription trên cùng container với kiểu nội dung khác (nct 3: chỉ tham chiếu,
  // nct 1: toàn bộ), để mỗi CIN sinh K thông báo có kích thước khác nhau theo tài nguyên.
  for (let i = 2; i <= +(a.subs || 1); i++)
    await req('sub', 'POST', `/${AE}/data`, 23, { 'm2m:sub': { rn: 'sub' + i, nu: [`http://${BIND}:${NPORT}`], enc: { net: [3] }, nct: i % 2 ? 1 : 3 } });
  console.error(`[${TEN}] setup AE ${r1.st}, CNT ${r2.st}, SUB ${r3.st}${cntRi ? ', CNT ri ' + cntRi : ''}${ape ? ', ape ' + JSON.stringify(ape) : ''}`);
  if (T0) while (Date.now() < T0) await new Promise(r => setTimeout(r, 5));
  const t0 = T0 || Date.now(), end = t0 + DUR * 1000;
  const [BP, BW, BMb] = a.burst ? a.burst.split(':').map(Number) : [0, 0, 1];
  const [WF, WT, WM] = a.window ? a.window.split(':').map(Number) : [0, 0, 1];
  const BM = Math.max(BMb, WM);
  const mult = (t, op) => {
    if (WM > 1) return op === 'CIN' && t >= t0 + WF * 1000 && t < t0 + WT * 1000 ? WM : 1;
    if (!BP) return 1; const ph = t % (BP * 1000); return ph < BW * 500 || ph >= BP * 1000 - BW * 500 ? BM : 1;
  };
  for (const op of Object.keys(RATE)) {
    const lam = RATE[op] * SCALE * BM;
    if (!(lam > 0)) continue;
    const loop = () => { if (Date.now() > end) return; const t = Date.now(); if (Math.random() < mult(t, op) / BM) ops[op]().then(x => log(op, t, x)); setTimeout(loop, -Math.log(1 - Math.random()) * 1000 / lam); };
    setTimeout(loop, -Math.log(1 - Math.random()) * 1000 / lam);
  }
  // Phát lại vết thật (--replay): mỗi thời điểm trong tệp là một CIN, gửi vòng hở đúng lúc.
  if (a.replay) { const offs = JSON.parse(fs.readFileSync(a.replay, 'utf8')); for (const o of offs) { const at = t0 + o * 1000; if (at > end) continue; setTimeout(() => { const t = Date.now(); ops.CIN().then(x => log('CIN', t, x)); }, Math.max(0, at - Date.now())); } }
  // Dồn tải: các luồng vòng kín tạo CIN liên tục, ghi là CINF để tách khỏi CIN danh định.
  if (a.flood) {
    const from = t0 + 1000 * +(a['flood-from'] || 10);
    const worker = async () => { while (Date.now() < from) await new Promise(r => setTimeout(r, 50)); while (Date.now() < end) { const t = Date.now(); const x = await ops.CIN(); log('CINF', t, x); } };
    for (let i = 0; i < +a.flood; i++) worker();
  }
  // Dồn tải vòng hở trong SLA (S6): tốc độ cố định, không chờ trả lời, nên tải không tự giảm khi CSE chậm.
  if (a['flood-rate']) {
    const from = t0 + 1000 * +(a['flood-from'] || 10), lam = +a['flood-rate'], op = a['flood-op'] || 'CIN', lim = +(a['flood-lim'] || 100);
    const fire = () => { if (Date.now() > end) return; const t = Date.now(); (op === 'DIS' ? ops.DIS(lim) : ops.CIN()).then(x => log(op + 'F', t, x)); setTimeout(fire, -Math.log(1 - Math.random()) * 1000 / lam); };
    setTimeout(fire, Math.max(0, from - Date.now()));
  }
  if (a['late-subs']) {
    const [N, AT] = String(a['late-subs']).split(':').map(Number);
    setTimeout(async () => { for (let i = 0; i < N; i++) await req('sub', 'POST', `/${AE}/data`, 23, { 'm2m:sub': { rn: 'late' + i, nu: [`http://${BIND}:${NPORT}`], enc: { net: [3] }, nct: 1 } }); }, Math.max(0, t0 + AT * 1000 - Date.now()));
  }
  // Cập nhật phần mềm: N lượt tải song song, mỗi lượt có thời hạn 120 giây.
  if (a.update) {
    const [N, SIZE, FROM] = a.update.split(':').map(Number);
    const dl = () => new Promise(res => {
      const t = Date.now(); let got = 0;
      const r = http.request({ host: HOST, port: PORT.dmg, path: `/cse-in/fw/${SIZE}`, method: 'GET', agent,
        headers: { 'X-M2M-Origin': `C${TEN}-lg`, 'X-M2M-RI': `${TEN}-${++rid}`, 'X-M2M-RVI': '3' } }, resp => {
        resp.on('data', d => { got += d.length; });
        resp.on('end', () => { log('FW', t, { ms: got === SIZE ? Date.now() - t : -1, st: resp.statusCode }); res(); });
      });
      r.on('error', () => { log('FW', t, { ms: -1, st: 0 }); res(); });
      r.setTimeout(120000, () => r.destroy()); r.end();
    });
    setTimeout(() => { for (let i = 0; i < N; i++) dl(); }, FROM * 1000);
  }
  setTimeout(() => { out.end(() => process.exit(0)); }, DUR * 1000 + (a.update ? 60000 : 6000));
})();

// Bài báo 1: activityPatternElements cho đợt tải của lần chạy. Mỗi cửa sổ tải là một khoảng giây liên tục; lịch chia theo phút
// thành các dòng "giây phút giờ ngày tháng thứ năm" (UTC). dsi là số byte nội dung CIN dự kiến trong mỗi cửa sổ:
// tốc độ CIN trong cửa sổ x độ dài cửa sổ x kích thước nội dung (chuỗi "ts=<13 chữ số>", 16 byte).
function announce(t0) {
  const CS = SIZE, shift = 1000 * +(a['hint-shift'] || 0), base = a['decl-rate'] ? +a['decl-rate'] : RATE.CIN * SCALE, K = +(a['dsi-scale'] || 1);
  if (a.window) {
    const [F, T, M] = a.window.split(':').map(Number);
    const from = t0 + F * 1000 + shift, to = t0 + T * 1000 + shift;
    const sce = [];
    for (let m = Math.floor(from / 60000) * 60000; m < to; m += 60000) {
      const s0 = Math.max(0, Math.ceil((from - m) / 1000)), s1 = Math.min(59, Math.ceil((to - m) / 1000) - 1);
      if (s1 < s0) continue;
      const d = new Date(m);
      sce.push(`${s0}-${s1} ${d.getUTCMinutes()} ${d.getUTCHours()} ${d.getUTCDate()} ${d.getUTCMonth() + 1} * ${d.getUTCFullYear()}`);
    }
    return [{ se: { sce }, dsi: Math.round(base * M * (T - F) * CS * K) }];
  }
  if (a.burst) {   // tải dồn dập quanh mỗi bội số của P giây theo đồng hồ (giống mult() ở trên), làm tròn theo giây
    const [P, W, M] = a.burst.split(':').map(Number); const secs = [];
    for (let s = 0; s < 60; s++) { const ph = ((s * 1000 - shift) % (P * 1000) + P * 1000) % (P * 1000); if (ph < W * 500 || ph >= P * 1000 - W * 500) secs.push(s); }
    return [{ se: { sce: [`${secs.join(',')} * * * * * *`] }, dsi: Math.round(base * M * W * CS * K) }];
  }
  return null;
}
