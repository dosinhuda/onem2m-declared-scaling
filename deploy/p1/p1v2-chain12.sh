#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-09 (người dùng chọn): baseline bỏ throttling không cần khai báo, nguyên khối 1 lõi: B0n không đặt limit (CPU_NOLIMIT=1, request 1 lõi),
# B0b có cpu.max.burst 100000us (CPU_BURST); ở WTC (lạnh, 15:45, gấp 25) và WT30 (nóng, 95:125, gấp 30), 16 tenant, 3 vòng, CGSTAT=1.
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
while pgrep -f "p1/run-p1v2.sh" >/dev/null; do sleep 10; done
run() {
  local name=$1; shift
  [ -f "$R/$name/summary.txt" ] && [ -s "$R/$name/summary.txt" ] && return 0
  for try in 1 2; do
    m "$name $* (lần $try)"
    env "$@" ./p1/run-p1v2.sh "$name" > $R/.last.out 2>&1 && [ -s "$R/$name/summary.txt" ] && return 0
    m "LỖI $name: $(tail -2 $R/.last.out | tr '\n' ' ')"
    [ -d "$R/$name" ] && mv "$R/$name" "$R/$name-failed-$try"
    grep -q "chưa gắn" $R/.last.out && bash ue-restart.sh >> $L 2>&1
  done
}
m "BẮT ĐẦU pha WN (bỏ limit, burst)"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
for r in $(seq 1 3); do for w in WTC WT30; do if [ $w = WTC ]; then WW="WIN=15:45"; else WW="WIN=95:125 BURST=30"; fi; run "$w-T16-B0n-r$r" CFG=B0 SC=S3 TENANTS=16 $WW CGSTAT=1 CPU_NOLIMIT=1; run "$w-T16-B0b-r$r" CFG=B0 SC=S3 TENANTS=16 $WW CGSTAT=1 CPU_BURST=100000; done; done
m "PHA WN xong"; m "P1V2L DONE"
