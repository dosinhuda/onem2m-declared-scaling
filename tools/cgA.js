// SPDX-License-Identifier: AGPL-3.0-or-later
const fs=require('fs');const D=process.argv[2];
const res={};
for(const d of fs.readdirSync(D).sort()){const cfg=d.replace(/-r\d+$/,'');const t0=+fs.readFileSync(`${D}/${d}/t0_ms`);
 const rows=fs.readFileSync(`${D}/${d}/cgstat.jsonl`,'utf8').trim().split('\n').map(l=>JSON.parse(l.replace(/,}$/,'}')));
 const at=s=>{let best=rows[0];for(const r of rows)if(r.t<=t0+s*1000)best=r;return best};
 const w=(a,b)=>{const x=at(a),y=at(b);const dt=(y.t-x.t)*1000;return {use:(y.usage_usec-x.usage_usec)/dt,psi:(y.psi_some-x.psi_some)/dt,sys:(y.system_usec-x.system_usec)/dt}};
 const o={pre:w(5,12),sw:w(12,15),b:w(15,20),post:w(25,45)};
 (res[cfg]=res[cfg]||[]).push(o);
 console.log(d.padEnd(20),cpu=fs.readFileSync(`${D}/${d}/cpuset.txt`,'utf8').trim(),Object.entries(o).map(([k,v])=>`${k} use ${v.use.toFixed(2)} psi ${v.psi.toFixed(2)}`).join(' | '));
}
for(const [c,a] of Object.entries(res)){const m=(k,f)=>(a.reduce((s,o)=>s+o[k][f],0)/a.length).toFixed(3);console.log(c,['pre','sw','b','post'].map(k=>`${k} use ${m(k,'use')} psi ${m(k,'psi')} sys ${m(k,'sys')}`).join(' | '))}
