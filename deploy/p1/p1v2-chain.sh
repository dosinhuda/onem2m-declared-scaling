#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Chuỗi đo vòng 2 của bài báo 1 trên cụm ba máy (run-p1v2.sh, 180 s mỗi lần trừ E7). Chạy tiếp được: lần nào đã có summary.txt
# thì bỏ qua; lần lỗi thử lại một lần, lần hỏng đổi tên -failed-<n>. PHASES chọn pha. Nhật ký ~/csf-testbed/results-p1v2/chain.log.
#   M3  S3: B0 B1 B2 B3 Bc Bv Bs P Pq, 10 vòng (các cấu hình xen kẽ trong mỗi vòng; B3 trước Bs để Bs có hồ sơ lần trước)
#   MN  N1 (tenant ồn trong SLA và đợt tải đã khai báo): B0 Q B2 P Pq, 10 vòng
#   M1  S1: B0 B2 B3 Bc Bs P Pq, 5 vòng
#   M2  S2: B0 B2 B3 P Pq, 5 vòng
#   M4  S4a, S4b: B3 P, 5 vòng
#   E4  P ở S3: RHO 0.4, 0.8; LEAD 0.5, 5; TAU 0.25, 1; 5 vòng
#   E5  P ở S3: DSI_SCALE 0.5 0.75 1.25 1.5 2, LIAR; P ở S2 với LATE_SUBS 4:20; Bc ở S3 lệch lịch 5 s và 30 s; 5 vòng
#   ES  8 và 16 tenant như bài báo 3 (UE ue-x4 đến ue-x15): S3 và N1 với B0 B2 B3 P Pq; payload 1 KB và 4 KB ở S3: B3 P; PM ở S3; 5 vòng
#   E7  lần chạy 1 giờ (S1 với chu kỳ 60 s): B3 Bs P, mỗi cấu hình 1 lần
set -u
cd ~/csf-testbed/deploy; R=~/csf-testbed/results-p1v2; L=$R/chain.log; mkdir -p $R
PHASES=${PHASES:-"M3 MN M1 M2 M4 E4 E5 ES E7"}
m() { echo "$(date +%T) $*" >> $L; }
run() { # tên, rồi các biến môi trường
  local name=$1; shift
  [ -f "$R/$name/summary.txt" ] && [ -s "$R/$name/summary.txt" ] && return 0
  for try in 1 2; do
    m "$name $* (lần $try)"
    env "$@" ./p1/run-p1v2.sh "$name" > $R/.last.out 2>&1 && [ -s "$R/$name/summary.txt" ] && return 0
    m "LỖI $name: $(tail -2 $R/.last.out | tr '\n' ' ')"
    [ -d "$R/$name" ] && mv "$R/$name" "$R/$name-failed-$try"
    grep -q "chưa gắn" $R/.last.out && { bash ue-restart.sh >> $L 2>&1; [ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1; }
  done
}
m "BẮT ĐẦU chuỗi bài 1 vòng 2: $PHASES"
for ph in $PHASES; do
  case $ph in
    M3) for r in $(seq 1 10); do for c in B0 B1 B2 B3 Bc Bv Bs P Pq; do run "S3-$c-r$r" CFG=$c SC=S3; done; done;;
    MN) for r in $(seq 1 10); do for c in B0 Q B2 P Pq; do run "N1-$c-r$r" CFG=$c SC=N1; done; done;;
    M1) for r in $(seq 1 5); do for c in B0 B2 B3 Bc Bs P Pq; do run "S1-$c-r$r" CFG=$c SC=S1; done; done;;
    M2) for r in $(seq 1 5); do for c in B0 B2 B3 P Pq; do run "S2-$c-r$r" CFG=$c SC=S2; done; done;;
    M4) for r in $(seq 1 5); do for s in S4a S4b; do for c in B3 P; do run "$s-$c-r$r" CFG=$c SC=$s; done; done; done;;
    E4) for r in $(seq 1 5); do
          for v in 0.4 0.8; do run "E4-rho$v-r$r" CFG=P SC=S3 RHO=$v; done
          for v in 0.5 5; do run "E4-lead$v-r$r" CFG=P SC=S3 LEAD=$v; done
          for v in 0.25 1; do run "E4-tau$v-r$r" CFG=P SC=S3 TAU=$v; done
        done;;
    E5) for r in $(seq 1 5); do
          for v in 0.5 0.75 1.25 1.5 2; do run "E5-dsi$v-r$r" CFG=P SC=S3 DSI_SCALE=$v; done
          run "E5-liar-r$r" CFG=P SC=S3 LIAR=1
          run "E5-latesubs-r$r" CFG=P SC=S2 LATE_SUBS=4:20
          for v in 5 30; do run "E5-cron$v-r$r" CFG=Bc SC=S3 CRON_SHIFT=$v; done
        done;;
    ES) [ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
        for r in $(seq 1 5); do
          for n in 8 16; do for s in S3 N1; do for c in B0 B2 B3 P Pq; do run "ES-$s-T$n-$c-r$r" CFG=$c SC=$s TENANTS=$n; done; done; done
          for z in 1024 4096; do for c in B3 P; do run "ES-Z$z-$c-r$r" CFG=$c SC=S3 SIZE=$z; done; done
          run "ES-PM-r$r" CFG=PM SC=S3
        done;;
    E7) for c in B3 Bs P; do run "E7-$c" CFG=$c SC=L1 DUR=3600; done;;
  esac
  m "PHA $ph xong"
done
m "P1V2 DONE"
