#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08 (sau B0C2): B0P nguyên khối co giãn theo khai báo (S3 4 tenant 10 lần, MR 10 lần, ES S3 8 và 16 tenant 5 lần);
# chạy lại P bằng bản sửa loadHints (MRfix 10 lần, ES S3 8 và 16 tenant 5 lần, tên Pfix).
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
m "BẮT ĐẦU pha B0P và PFIX"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
K=(6 2 8 0 5 9 3 7 1 4)
for r in $(seq 1 10); do
  F=$((15 + 10 * ${K[$((r-1))]})); W="$F:$((F+30))"
  run "S3-B0P-r$r" CFG=B0P SC=S3
  run "MR-B0P-r$r" CFG=B0P SC=S3 WIN=$W CRON_WIN=15:45
  run "MRfix-P-r$r" CFG=P SC=S3 WIN=$W CRON_WIN=15:45
  if [ $r -le 5 ]; then for n in 8 16; do
    run "ES-S3-T$n-B0P-r$r" CFG=B0P SC=S3 TENANTS=$n
    run "ES-S3-T$n-Pfix-r$r" CFG=P SC=S3 TENANTS=$n
  done; fi
done
m "PHA B0P PFIX xong"; m "P1V2F DONE"
