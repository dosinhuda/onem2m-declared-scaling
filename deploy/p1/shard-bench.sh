#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bài 1, hướng kết hợp (2026-11-09): đo chép trạng thái theo số tenant. Mỗi ô (N tenant, C CIN mỗi tenant): CSE A mới (Guaranteed 1 lõi
# trên node2), nạp dữ liệu, rồi 3 lần: tạo pod B mới (chép spec của A), xuất tenant lẻ từ A, nhập vào B, xoá B. Kết quả: results-p1v2/BENCH-shard/bench.jsonl
cd ~/csf-testbed/deploy
O=~/csf-testbed/results-p1v2/BENCH-shard; mkdir -p $O; L=~/csf-testbed/results-p1v2/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
newB() {
  kubectl -n onem2m delete pod cse-bench-b --ignore-not-found --wait=true >/dev/null 2>&1
  kubectl -n onem2m get pod "$1" -o json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const sp=JSON.parse(s).spec;delete sp.nodeName;sp.containers[0].env=(sp.containers[0].env||[]).concat([{name:"SHARD_ID",value:"b"}]);console.log(JSON.stringify({apiVersion:"v1",kind:"Pod",metadata:{name:"cse-bench-b",namespace:"onem2m",labels:{app:"cse-bench-b"}},spec:sp}))})' | kubectl create -f - >/dev/null
  kubectl -n onem2m wait --for=condition=Ready pod/cse-bench-b --timeout=60s >/dev/null && kubectl -n onem2m get pod cse-bench-b -o jsonpath='{.status.podIP}'
}
m "BẮT ĐẦU đo chép trạng thái (BENCH-shard)"
for N in 16 32 64 128; do for C in 1000 3000; do
  (cd csf-cse && CPU_GUAR=1 CPU_MONO=1 MODE=mono PLACE=cse-mono=node2 ./csf-cse8.sh | kubectl apply -f - >/dev/null)
  kubectl -n onem2m rollout restart deploy cse-mono >/dev/null; kubectl -n onem2m rollout status deploy cse-mono --timeout=120s >/dev/null
  AP=$(kubectl -n onem2m get pod -l app=cse-mono -o jsonpath='{.items[0].metadata.name}'); AI=$(kubectl -n onem2m get pod $AP -o jsonpath='{.status.podIP}')
  sleep 2; node p1/shard-bench.js --mode load --a http://$AI:9100 --tenants $N --cin $C >> $O/load.jsonl
  for r in 1 2 3; do BI=$(newB $AP); [ -n "$BI" ] || { m "LỖI bench: B không Ready (N=$N C=$C r=$r)"; continue; }
    node p1/shard-bench.js --mode copy --a http://$AI:9100 --b http://$BI:9100 --tenants $N --cin $C --rep $r --out $O/bench.jsonl > /dev/null; done
  kubectl -n onem2m delete pod cse-bench-b --ignore-not-found --wait=false >/dev/null 2>&1
  m "bench N=$N C=$C xong"
done; done
m "BENCH-shard xong"
