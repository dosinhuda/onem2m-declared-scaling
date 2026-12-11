#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08 (sau B0P): B0H nguyên khối co giãn theo Holt + bảo vệ, không đọc khai báo, S3 8 và 16 tenant, 5 vòng.
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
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
m "BẮT ĐẦU pha B0H"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
for r in $(seq 1 5); do for n in 8 16; do run "ES-S3-T$n-B0H-r$r" CFG=B0H SC=S3 TENANTS=$n; done; done
m "PHA B0H xong"; m "P1V2G DONE"
