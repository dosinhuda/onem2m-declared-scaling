#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha Q21 (người dùng chọn 2026-11-09 "Chạy đo B0 1 lõi trên node2 luôn"): B0 1 lõi có quota (Burstable, request = limit = 1 lõi,
# CPU manager của node2 đã về policy none (người dùng khôi phục), cùng điều kiện với H2, H3 (B0n, B0P); so với B0g1, B0X, B0XF (policy static) khác ở policy.
# Ô: lạnh C, nóng W30 (gấp 30), có hàng xóm HC và HW30; 3 vòng.
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
hxu() { kubectl exec -n onem2m hx-noisy -- cat /sys/fs/cgroup/cpu.stat 2>/dev/null | awk '/usage_usec/{print $2}'; }
hxdown() { kubectl delete pod -n onem2m hx-noisy --ignore-not-found --wait=true --timeout=120s >/dev/null 2>&1; }
hxup() { kubectl apply -f p1/hx-noisy2.yaml >> $L 2>&1; kubectl wait -n onem2m --for=condition=Ready pod/hx-noisy --timeout=120s >> $L 2>&1 || return 1
  sleep 20; local a=$(hxu); sleep 10; local b=$(hxu); m "hx-noisy (node2) dùng $(LC_ALL=C awk -v a=$a -v b=$b 'BEGIN{printf "%.2f", (b-a)/1e7}') lõi (đo 10s)"; }
# Route trên node2 đặt tay từ máy Mac (ssh lab2, không bền qua khởi động lại); lab không ssh được sang node2. Kiểm NOTIFY sau mỗi lần thay cho kiểm route.
hxdown
trap 'hxdown; m "hx-noisy đã xóa"' EXIT
ues() { bash ue-restart.sh >> $L 2>&1; ./ue-extra.sh up 16 >> $L 2>&1; }
run() {
  local name=$1; shift
  [ -f "$R/$name/summary.txt" ] && [ -s "$R/$name/summary.txt" ] && return 0
  for try in 1 2; do
    m "$name $* (lần $try)"; local u0=$(hxu) t0=$(date +%s)
    env PLACE=cse-mono=node2 "$@" ./p1/run-p1v2.sh "$name" > $R/.last.out 2>&1 && [ -s "$R/$name/summary.txt" ] && grep -q NOTIFY "$R/$name"/t0.csv && {
      local u1=$(hxu) t1=$(date +%s); echo "$u0 $u1 $t0 $t1" > $R/$name/hx-usage.txt
      [ -n "$u0" ] && m "$name hx-noisy trung bình $(LC_ALL=C awk -v a=$u0 -v b=$u1 -v s=$t0 -v e=$t1 'BEGIN{printf "%.2f", (b-a)/1e6/(e-s)}') lõi"
      kubectl get pod -n onem2m -l app=cse-mono -o jsonpath='{.items[0].spec.nodeName}' > $R/$name/cse-node.txt; kubectl -n onem2m exec $(kubectl -n onem2m get pod -l app=cse-mono -o jsonpath='{.items[0].metadata.name}') -- sh -c 'cat /sys/fs/cgroup/cpuset.cpus.effective /sys/fs/cgroup/cpu.max' > $R/$name/cpuset.txt 2>&1; return 0; }
    m "LỖI $name: $(tail -2 $R/.last.out | tr '\n' ' ') $(grep -q NOTIFY "$R/$name"/t0.csv 2>/dev/null || echo "không có NOTIFY")"
    [ -d "$R/$name" ] && mv "$R/$name" "$R/$name-failed-$try"
    grep -q "chưa gắn" $R/.last.out && ues
  done
}

m "BẮT ĐẦU pha Q21 (B0 1 lõi có quota trên node2)"
for r in 1 2 3; do
  hxdown
  run "R6C-T16-B0-r$r" CFG=B0 SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1
  run "R6W30-T16-B0-r$r" CFG=B0 SC=S3 TENANTS=16 WIN=95:125 BURST=30 CGSTAT=1
  hxup || { m "LỖI: hx-noisy không lên"; continue; }
  run "H6C-T16-B0-r$r" CFG=B0 SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1
  run "H6W30-T16-B0-r$r" CFG=B0 SC=S3 TENANTS=16 WIN=95:125 BURST=30 CGSTAT=1
done
m "PHA Q21 xong"; m "P1V2Q DONE"
