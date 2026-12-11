#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08 21:40 (người dùng chọn): đo throttling của cgroup (CGSTAT=1, ghi cgstat.jsonl) cho B0 1 lõi và B0P ở 16 tenant;
# WT30: nóng, cửa sổ 95:125, đợt gấp 30; WTC: lạnh, cửa sổ 15:45, đợt gấp 25; 3 vòng.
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
m "BẮT ĐẦU pha WT (throttling)"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
for r in $(seq 1 3); do for c in B0 B0P; do run "WT30-T16-$c-r$r" CFG=$c SC=S3 TENANTS=16 WIN=95:125 BURST=30 CGSTAT=1; run "WTC-T16-$c-r$r" CFG=$c SC=S3 TENANTS=16 WIN=15:45 CGSTAT=1; done; done
m "PHA WT xong"; m "P1V2K DONE"
