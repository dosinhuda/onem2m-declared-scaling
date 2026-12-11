#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha F20 (người dùng chọn 2026-11-09 "Thêm đường dự phòng cho B0X"): B0XF = B0X cộng pod dự phòng cse-shard-s (Burstable,
# chép dần trạng thái tenant lẻ, chuyển sang khi A bão hoà mà chưa chia). node2 phải bật lại CPU manager static và route tạm.
# Ô: MX16 (10 cửa sổ dời), lạnh C, nóng W30 (gấp 30), DW05, DW025, DL5, có hàng xóm HC và HW30; 3 vòng (MX16 10 vòng).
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

m "BẮT ĐẦU pha F20 (B0XF, đường dự phòng của B0X)"
SAT=${SAT:-0.7}; EX="CPU_GUAR=1 CPU_MONO=1 LEAD=10 SHARD_SAT=$SAT"
K=(6 2 8 0 5 9 3 7 1 4)
for r in $(seq 1 10); do
  F=$((15 + 10 * ${K[$((r-1))]})); W="$F:$((F+30))"
  run "MX16-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=$W CGSTAT=1 $EX
done
for r in 1 2 3; do
  hxdown
  run "F20C-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $EX
  run "F20W30-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=95:125 BURST=30 CGSTAT=1 $EX
  run "DW05-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 DSI_SCALE=0.5 $EX
  run "DW025-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 DSI_SCALE=0.25 $EX
  run "DL5-B0XF-r$r" CFG=B0XF SC=S4b TENANTS=16 WIN=15:45 CGSTAT=1 $EX
  hxup || { m "LỖI: hx-noisy không lên"; continue; }
  run "F20HC-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $EX
  run "F20HW30-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=95:125 BURST=30 CGSTAT=1 $EX
done
m "PHA F20 xong"; m "P1V2F DONE"
