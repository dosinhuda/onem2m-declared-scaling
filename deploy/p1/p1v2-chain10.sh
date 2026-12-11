#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08 18:40 (người dùng chọn): WB50 quá tải ở mọi cấu hình sau 2 đến 3 vòng, nên dừng chuỗi 9 sau lần đang chạy;
# tìm điểm gãy khi nóng: 16 tenant, cửa sổ 95:125, đợt gấp 30 và 40, B0 1 lõi và B0P, 3 vòng (tên WK30-, WK40-).
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
for p in $(pgrep -f "bash p1/p1v2-chain9.sh"); do kill $p; done
m "GHI CHÚ: dừng chuỗi 9 giữa WB50 (quá tải ở mọi cấu hình, người dùng chọn tìm điểm gãy); lần WB50 đang chạy để chạy hết"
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
m "BẮT ĐẦU pha WK (điểm gãy)"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
for r in $(seq 1 3); do for b in 30 40; do for c in B0 B0P; do run "WK$b-T16-$c-r$r" CFG=$c SC=S3 TENANTS=16 WIN=95:125 BURST=$b; done; done; done
m "PHA WK xong"; m "P1V2J DONE"
