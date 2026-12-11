#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha X5 (người dùng chọn cách 1, hướng kết hợp, 2026-11-09): B0X = CSE nguyên khối 1 lõi riêng (Guaranteed, node2 bật CPU manager static
# và feature gate InPlacePodVerticalScalingExclusiveCPUs), cộng chia tenant theo khai báo: trước đợt tải bộ điều khiển tạo bản thứ hai
# (1 lõi riêng), làm nóng 3s, chuyển tenant lẻ qua Service cse-t<i>; sau đợt tải chuyển về và xoá. LEAD=10.
# Mỗi vòng: R5 (không hàng xóm) rồi H5 (có hx-noisy); lạnh gấp 25 và nóng gấp 30; 3 vòng; CGSTAT=1.
# Gốc từ chuỗi 15: Bản 1 (chuỗi 14, hx-noisy trên node1) làm chậm cả đường dữ liệu nên bỏ.
# CSE đặt trên node2 (PLACE=cse-mono=node2). Mỗi vòng: không hàng xóm (R2) rồi có hx-noisy trên node2 (H2).
# Sửa 07:50: node2 không có route tới mạng UE 192.168.100.0/24 nên NOTIFY không tới; chuỗi route qua node1 (192.168.1.36) và kiểm NOTIFY sau mỗi lần.
# Ô: lạnh (15:45, gấp 25) và nóng (95:125, gấp 30); B0n và B0P; 3 vòng; CGSTAT=1.
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
hxu() { kubectl exec -n onem2m hx-noisy -- cat /sys/fs/cgroup/cpu.stat 2>/dev/null | awk '/usage_usec/{print $2}'; }
hxdown() { kubectl delete pod -n onem2m hx-noisy --ignore-not-found --wait=true --timeout=120s >/dev/null 2>&1; }
hxup() { kubectl apply -f p1/hx-noisy2.yaml >> $L 2>&1; kubectl wait -n onem2m --for=condition=Ready pod/hx-noisy --timeout=120s >> $L 2>&1 || return 1
  sleep 20; local a=$(hxu); sleep 10; local b=$(hxu); m "hx-noisy (node2) dùng $(LC_ALL=C awk -v a=$a -v b=$b 'BEGIN{printf "%.2f", (b-a)/1e7}') lõi (đo 10s)"; }
# Route trên node2 đặt tay từ máy Mac (ssh lab2, không bền qua khởi động lại); lab không ssh được sang node2. Kiểm NOTIFY sau mỗi lần thay cho kiểm route.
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
m "BẮT ĐẦU pha X5 (lõi riêng cộng chia tenant theo khai báo)"
for r in $(seq 1 3); do
  for k in R5 H5; do
    if [ $k = H5 ]; then hxup || { m "LỖI: hx-noisy không lên"; continue; }; else hxdown; fi
    for w in C W30; do if [ $w = C ]; then WW="WIN=15:45"; else WW="WIN=95:125 BURST=30"; fi
      run "$k$w-T16-B0X-r$r" CFG=B0X SC=S3 TENANTS=16 $WW CGSTAT=1 CPU_GUAR=1 CPU_MONO=1 LEAD=10
    done
  done
done
m "PHA X5 xong"; m "P1V2M DONE"
