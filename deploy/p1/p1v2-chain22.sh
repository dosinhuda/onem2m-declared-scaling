#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha N22 (người dùng yêu cầu 2026-11-10): đo bổ sung cho B0XF trên node2 (CPU manager static, route tạm).
# A) Nguyên nhân hai ô lạnh của B0XF kém B0X: lạnh 15:45, B0XF, B0XF không chép dần (SHARD_PRESYNC rất lớn), B0X; 5 vòng xen kẽ.
# B) Quét ngưỡng bản dự phòng SHARD_SAT 0.5 và 0.9 (0.7 có ở F20) trên DW025 và lạnh; C) LEAD 5 và 15 (10 có ở F20) trên lạnh và DL5.
# D) Khai thừa dsi x2, x4 (lạnh); không có đợt tải (BURST=1): khai trung thực và t0 gian lận khai x400.
# T) Vết thật Intel Berkeley Lab, B0XF, B0X, B0P, B0 (xem cuối tệp).
# E) Baseline học máy B0XM: mô hình học trên lịch cố định 15:45 (ml-model-fixed) ở lạnh và 10 cửa sổ dời; mô hình học trên lịch sử trộn (ml-model-mixed) ở lạnh.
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

m "BẮT ĐẦU pha N22 (đo bổ sung B0XF)"
EX="CPU_GUAR=1 CPU_MONO=1 LEAD=10"; FX="$EX SHARD_SAT=0.7"; M=$PWD/p1
hxdown
for r in 1 2 3 4 5; do
  run "N22A-C-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $FX
  run "N22A-C-B0XFnp-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $FX SHARD_PRESYNC=100000000
  run "N22A-C-B0X-r$r" CFG=B0X SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $EX
done
for r in 1 2 3; do
  for s in 05 09; do
    run "N22S$s-DW025-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 DSI_SCALE=0.25 $EX SHARD_SAT=0.${s#0}
    run "N22S$s-C-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $EX SHARD_SAT=0.${s#0}
  done
  for l in 05 15; do
    run "N22L$l-C-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 CPU_GUAR=1 CPU_MONO=1 LEAD=$((10#$l)) SHARD_SAT=0.7
    run "N22L$l-DL5-B0XF-r$r" CFG=B0XF SC=S4b TENANTS=16 WIN=15:45 CGSTAT=1 CPU_GUAR=1 CPU_MONO=1 LEAD=$((10#$l)) SHARD_SAT=0.7
  done
  run "N22O2-C-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 DSI_SCALE=2 $FX
  run "N22O4-C-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 DSI_SCALE=4 $FX
  run "N22NB-honest-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 BURST=1 CGSTAT=1 $FX
  run "N22NB-liar-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 BURST=1 CGSTAT=1 LIAR=1 LIAR_K=400 $FX
  run "N22M-C-fixed-B0XM-r$r" CFG=B0XM SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $FX ML_MODEL=$M/ml-model-fixed.json
  run "N22M-C-mixed-B0XM-r$r" CFG=B0XM SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $FX ML_MODEL=$M/ml-model-mixed.json
done
K=(6 2 8 0 5 9 3 7 1 4)
for r in $(seq 1 10); do
  F=$((15 + 10 * ${K[$((r-1))]})); W="$F:$((F+30))"
  run "MX16-B0XM-r$r" CFG=B0XM SC=S3 TENANTS=16 WIN=$W CGSTAT=1 $FX ML_MODEL=$M/ml-model-fixed.json
done
# T) Vết thật Intel Berkeley Lab (16/03/2004 13:00 đến 14:00, 16 mote, nén 20 lần, 40 CIN mỗi bản đọc; tools/trace-intel.js); khai tốc độ trung bình, đợt tăng không khai.
TR=$M/trace-intel-0316
for r in 1 2 3; do
  run "TR-B0XF-r$r" CFG=B0XF SC=S3 TENANTS=16 WIN=0:180 BURST=1 CGSTAT=1 REPLAY=$TR $FX
  run "TR-B0X-r$r" CFG=B0X SC=S3 TENANTS=16 WIN=0:180 BURST=1 CGSTAT=1 REPLAY=$TR $EX
  run "TR-B0P-r$r" CFG=B0P SC=S3 TENANTS=16 WIN=0:180 BURST=1 CGSTAT=1 REPLAY=$TR
  run "TR-B0-r$r" CFG=B0 SC=S3 TENANTS=16 WIN=0:180 BURST=1 CGSTAT=1 REPLAY=$TR
done
m "PHA N22 xong"; m "P1V2N DONE"
