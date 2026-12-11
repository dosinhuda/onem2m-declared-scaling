#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Chạy lại sau khi sửa loadHints (2026-11-08): S3-P 180s ba lần để so với M3, rồi E7-P 1 giờ.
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
m "BẮT ĐẦU pha FIX (loadHints tăng dần)"
for r in 1 2 3; do run "S3fix-P-r$r" CFG=P SC=S3; done
run "E7fix-P" CFG=P SC=L1 DUR=3600
m "PHA FIX xong"; m "P1V2D DONE"
