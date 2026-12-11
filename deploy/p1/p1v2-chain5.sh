#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08: S3fix-P r4..r10 (đủ 10 lần với bản sửa loadHints); B0 2 lõi (CPU_MONO=2) ở S3 và N1, 8 và 16 tenant, 5 vòng.
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
run() {
  local name=$1; shift
  [ -f "$R/$name/summary.txt" ] && [ -s "$R/$name/summary.txt" ] && return 0
  for try in 1 2; do
    m "$name $* (lần $try)"
    env "$@" ./p1/run-p1v2.sh "$name" > $R/.last.out 2>&1 && [ -s "$R/$name/summary.txt" ] && return 0
    m "LỖI $name: $(tail -2 $R/.last.out | tr n  )"
    [ -d "$R/$name" ] && mv "$R/$name" "$R/$name-failed-$try"
    grep -q "chưa gắn" $R/.last.out && bash ue-restart.sh >> $L 2>&1
  done
}
m "BẮT ĐẦU pha FIX2 và B0C2"
for r in $(seq 4 10); do run "S3fix-P-r$r" CFG=P SC=S3; done
m "PHA FIX2 xong"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
for r in $(seq 1 5); do for n in 8 16; do for s in S3 N1; do run "ES-$s-T$n-B0c2-r$r" CFG=B0 SC=$s TENANTS=$n CPU_MONO=2; done; done; done
m "PHA B0C2 xong"; m "P1V2E DONE"
