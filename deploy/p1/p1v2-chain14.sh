#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha hàng xóm (người dùng chọn 2026-11-09): B0n (không limit) và B0P khi pod hx-noisy trên node1 dùng hết CPU còn lại.
# HC (lạnh, 15:45, gấp 25) và HW30 (nóng, 95:125, gấp 30); 3 vòng; CGSTAT=1. CPU của hx-noisy ghi trước và sau mỗi lần vào chain.log.
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
hxu() { kubectl exec -n onem2m hx-noisy -- cat /sys/fs/cgroup/cpu.stat 2>/dev/null | awk '/usage_usec/{print $2}'; }
cleanup() { kubectl delete pod -n onem2m hx-noisy --wait=false >/dev/null 2>&1; m "hx-noisy đã xóa"; }
trap cleanup EXIT
ues() { bash ue-restart.sh >> $L 2>&1; ./ue-extra.sh up 16 >> $L 2>&1; }
reach() { local n=0; for U in ue-t0 ue-t1 ue-t2 ue-t3 $(seq -f "ue-x%g" 4 15); do P=$(sudo docker inspect -f '{{.State.Pid}}' $U)
  c=$(sudo nsenter -t "$P" -n curl -s -m 3 -o /dev/null -w "%{http_code}" --interface uesimtun0 http://192.168.250.1:30083/cse-in -H "X-M2M-Origin: CAdmin" -H "X-M2M-RI: r" -H "X-M2M-RVI: 3" -H "Accept: application/json" || true)
  [ "$c" = 200 ] && n=$((n+1)) || m "UE $U không tới CSE (HTTP $c)"; done; echo $n; }
n=$(reach); m "UE tới được CSE: $n trên 16"
[ "$n" = 16 ] || { ues; n=$(reach); m "UE tới được CSE sau khi khởi động lại: $n trên 16"; }
[ "$n" = 16 ] || { m "LỖI: không đủ 16 UE, dừng"; m "P1V2M DONE"; exit 1; }
kubectl apply -f p1/hx-noisy.yaml >> $L 2>&1
kubectl wait -n onem2m --for=condition=Ready pod/hx-noisy --timeout=120s >> $L 2>&1 || { m "LỖI: hx-noisy không Ready"; m "P1V2M DONE"; exit 1; }
sleep 20; a=$(hxu); sleep 10; b=$(hxu); m "hx-noisy dùng $(awk -v a=$a -v b=$b 'BEGIN{printf "%.2f", (b-a)/1e7}') lõi (đo 10s)"
run() {
  local name=$1; shift
  [ -f "$R/$name/summary.txt" ] && [ -s "$R/$name/summary.txt" ] && return 0
  for try in 1 2; do
    m "$name $* (lần $try)"; local u0=$(hxu) t0=$(date +%s)
    env "$@" ./p1/run-p1v2.sh "$name" > $R/.last.out 2>&1 && [ -s "$R/$name/summary.txt" ] && {
      local u1=$(hxu) t1=$(date +%s); echo "$u0 $u1 $t0 $t1" > $R/$name/hx-usage.txt
      m "$name hx-noisy trung bình $(awk -v a=$u0 -v b=$u1 -v s=$t0 -v e=$t1 'BEGIN{printf "%.2f", (b-a)/1e6/(e-s)}') lõi"; return 0; }
    m "LỖI $name: $(tail -2 $R/.last.out | tr '\n' ' ')"
    [ -d "$R/$name" ] && mv "$R/$name" "$R/$name-failed-$try"
    grep -q "chưa gắn" $R/.last.out && ues
  done
}
m "BẮT ĐẦU pha hàng xóm (H)"
for r in $(seq 1 3); do for w in HC HW30; do if [ $w = HC ]; then WW="WIN=15:45"; else WW="WIN=95:125 BURST=30"; fi
  run "$w-T16-B0n-r$r" CFG=B0 SC=S3 TENANTS=16 $WW CGSTAT=1 CPU_NOLIMIT=1
  run "$w-T16-B0P-r$r" CFG=B0P SC=S3 TENANTS=16 $WW CGSTAT=1
done; done
m "PHA H xong"; m "P1V2M DONE"
