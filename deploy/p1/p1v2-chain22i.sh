#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha N22I (2026-11-10): tách nguyên nhân ô lạnh của B0XF. B0X kèm pod S đứng không (IDLE_S=1, bộ điều khiển --spare-idle: tạo và làm nóng S như B0XF, không chép dần, không dùng) so với B0X thường; lạnh 15:45, 5 vòng xen kẽ.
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

m "BẮT ĐẦU pha N22I (B0X kèm S đứng không)"
EX="CPU_GUAR=1 CPU_MONO=1 LEAD=10"
hxdown
for r in 1 2 3 4 5; do
  run "N22I-C-B0Xs-r$r" CFG=B0X SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $EX IDLE_S=1
  run "N22I-C-B0X-r$r" CFG=B0X SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1 $EX
done
m "PHA N22I xong"; m "P1V2I DONE"
