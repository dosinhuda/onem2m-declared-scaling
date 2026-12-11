#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08 (sau B0H): MR16 nguyên khối 16 tenant (B0P, B0H, B0s, B0c, cửa sổ dời như MR, 10 vòng);
# E5 cho B0P ở S3 16 tenant (dsi 0.5 0.75 1.5 2, liar; B0c lệch lịch 5s và 30s; 5 vòng); B0 tĩnh 4 lõi ở S3 16 tenant (5 lần).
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
PF=$R/ES-S3-T16-B0H-r5/ctrl.jsonl
m "BẮT ĐẦU pha MR16, E5M và B0C4"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
K=(6 2 8 0 5 9 3 7 1 4)
for r in $(seq 1 10); do
  F=$((15 + 10 * ${K[$((r-1))]})); W="$F:$((F+30))"
  for c in B0P B0H B0s B0c; do run "MR16-$c-r$r" CFG=$c SC=S3 TENANTS=16 WIN=$W CRON_WIN=15:45 PROFILE=$PF; done
done
m "PHA MR16 xong"
for r in $(seq 1 5); do
  for v in 0.5 0.75 1.5 2; do run "E5M-dsi$v-r$r" CFG=B0P SC=S3 TENANTS=16 DSI_SCALE=$v; done
  run "E5M-liar-r$r" CFG=B0P SC=S3 TENANTS=16 LIAR=1
  for v in 5 30; do run "E5M-cron$v-r$r" CFG=B0c SC=S3 TENANTS=16 CRON_SHIFT=$v; done
  run "ES-S3-T16-B0c4-r$r" CFG=B0 SC=S3 TENANTS=16 CPU_MONO=4
done
m "PHA E5M B0C4 xong"; m "P1V2H DONE"
