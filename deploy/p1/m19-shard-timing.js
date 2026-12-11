// SPDX-License-Identifier: AGPL-3.0-or-later
const fs=require("fs");
for(const p of process.argv.slice(2)){
 const t0=+fs.readFileSync(p+"/t0_ms");const [W0,W1]=fs.readFileSync(p+"/win","utf8").trim().split(":").map(Number);
 const ev=fs.readFileSync(p+"/ctrl.jsonl","utf8").trim().split("\n").map(l=>{try{return JSON.parse(l)}catch(e){return{}}});
 let s=[];let firstWant=null;
 for(const e of ev){
  if(e.ev==="shard-out")s.push(`out ${((e.t-t0)/1000).toFixed(1)}→${((e.t+e.ms-t0)/1000).toFixed(1)}s sw@${((e.t+e.st.switch-t0)/1000).toFixed(1)} snapN=${e.st.snapN}`);
  if(e.ev==="spare-out")s.push(`S ${((e.t-t0)/1000).toFixed(1)}→${((e.t+e.ms-t0)/1000).toFixed(1)}s sw@${((e.t+e.st.switch-t0)/1000).toFixed(1)} snapN=${e.st.snapN} why=${e.why}`);
  if(e.ev==="hurry")s.push(`hurry ${((e.t-t0)/1000).toFixed(1)}s`);
  if(e.ev==="shard-in")s.push(`in ${((e.t-t0)/1000).toFixed(1)}s`);
  if(e.ev==="resize"||e.ev==="scale")s.push(`rs ${((e.t-t0)/1000).toFixed(1)}s→${e.to||e.want||e.cpu||""}`);
 }
 const g={even:{n:0,v:0},odd:{n:0,v:0}};const sl={};
 for(let i=0;i<16;i++){for(const l of fs.readFileSync(`${p}/t${i}.csv`,"utf8").split("\n").slice(1)){const c=l.split(",");if(c[1]!=="NOTIFY")continue;const t=+c[0];if(t<t0+W0*1000||t>t0+(W1+5)*1000)continue;const o=g[i%2?"odd":"even"];o.n++;const bad=+c[3]>50||c[3]==="-1";if(bad)o.v++;const k=Math.floor((t-t0)/5000)*5;sl[k]=sl[k]||{n:0,v:0};sl[k].n++;if(bad)sl[k].v++;}}
 const slots=Object.keys(sl).map(Number).sort((a,b)=>a-b).map(k=>`${k}:${(100*sl[k].v/sl[k].n).toFixed(1)}`).join(" ");
 console.log(p.split("/").pop(),`W=${W0}:${W1}`,`chẵn ${(100*g.even.v/g.even.n).toFixed(2)}% lẻ ${(100*g.odd.v/g.odd.n).toFixed(2)}%`,"|",s.join("; "),"|",slots);
}
