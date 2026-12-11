// SPDX-License-Identifier: AGPL-3.0-or-later
// B0n (cpu.max "max") ghi dòng có dấu phẩy thừa, sửa trước khi parse.
// psi_some_ms, psi_full_ms: thời gian chờ CPU (cpu.pressure) trong khoảng, có từ 2026-11-09.
// Throttling của cgroup trong đợt tải [W0, W1+5) và cả lần chạy [15, DUR), từ cgstat.jsonl
const fs=require('fs'),path=require('path');const D=process.argv[2],PFX=process.argv[3];
for (const d of fs.readdirSync(D).filter(x=>x.startsWith(PFX)&&!x.includes('failed')).sort()){
  const p=path.join(D,d); if(!fs.existsSync(p+'/cgstat.jsonl'))continue;
  const t0=+fs.readFileSync(p+'/t0_ms','utf8'); const [W0,W1]=fs.readFileSync(p+'/win','utf8').trim().split(':').map(Number);
  const s=fs.readFileSync(p+'/cgstat.jsonl','utf8').trim().split('\n').map(l=>{try{return JSON.parse(l.replace(/,\s*}/,"}"))}catch(e){return null}}).filter(x=>x&&x.nr_periods!=null);
  const at=sec=>{const T=t0+sec*1000;let b=s[0];for(const x of s){if(x.t<=T)b=x;else break;}return b;};
  const dl=(a,b)=>({per:b.nr_periods-a.nr_periods,thr:b.nr_throttled-a.nr_throttled,thr_ms:(b.throttled_usec-a.throttled_usec)/1000,use_ms:(b.usage_usec-a.usage_usec)/1000,dt:(b.t-a.t)/1000,psi_some_ms:a.psi_some!=null?(b.psi_some-a.psi_some)/1000:null,psi_full_ms:a.psi_full!=null?(b.psi_full-a.psi_full)/1000:null});
  const B=dl(at(W0),at(W1+5));
  // khe 5s đầu đợt tải
  const F=dl(at(W0),at(W0+5));
  console.log(JSON.stringify({run:d,burst:B,first5:F}));
}
