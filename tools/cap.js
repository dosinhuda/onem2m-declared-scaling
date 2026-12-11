// SPDX-License-Identifier: AGPL-3.0-or-later
// Dung lượng giữ trước (core-s) của B0X/B0XF/B0XM: A 180 (lõi riêng) + thời gian sống của B × 1 lõi + request 0.1 lõi của S × thời gian chạy.
const fs=require('fs');const DUR=180;const out={};
for(const d of process.argv.slice(2)){const t0=+fs.readFileSync(d+'/t0_ms');const ev=fs.readFileSync(d+'/ctrl.jsonl','utf8').trim().split('\n').map(l=>{try{return JSON.parse(l)}catch(e){return{}}});
 const spare=ev.some(e=>e.ev==='spare-ready');let bLife=0,bStart=null,nOut=0,nS=0;
 for(const e of ev){if(e.ev==='shard-out'){nOut++;if(e.st&&e.st.create!=null&&e.st.switch!=null)bStart=e.t+e.st.create;else if(e.st&&e.st.create!=null){bLife+=(e.ms-e.st.create)/1000;}}
  if(e.ev==='spare-out')nS++;
  if(e.ev==='shard-in'&&e.st&&e.st.from==='b'&&bStart!=null){bLife+=(e.t+e.ms-bStart)/1000;bStart=null;}}
 if(bStart!=null)bLife+=Math.max(0,(t0+DUR*1000-bStart)/1000);
 const cs=180+bLife+(spare?0.1*DUR:0);const k=d.replace(/-r\d+$/,'');(out[k]=out[k]||[]).push({cs,bLife,nOut,nS});}
for(const [k,a] of Object.entries(out)){const m=f=>(a.reduce((s,x)=>s+x[f],0)/a.length);console.log(k.padEnd(22),'core-s',m('cs').toFixed(1),'['+Math.min(...a.map(x=>x.cs)).toFixed(1)+','+Math.max(...a.map(x=>x.cs)).toFixed(1)+']','B sống',m('bLife').toFixed(1)+'s','lần tạo B',m('nOut').toFixed(1),'lần sang S',m('nS').toFixed(1));}
