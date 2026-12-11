#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-08 (người dùng chọn sau khi thấy hiệu ứng khởi động lạnh): đợi MR16 xong rồi dừng chuỗi 8 trước E5M;
# kiểm tra nóng: S3 với cửa sổ 95:125 (tiến trình đã chạy khoảng 100s), B0 1 lõi, B0P, Pq, P ở 8 và 16 tenant, 5 vòng (tên WS3-);
# tải nặng hơn khi nóng: 16 tenant, đợt gấp 50 (BURST=50), B0, B0H, B0P, Pq, 5 vòng (tên WB50-).
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
until grep -q "PHA MR16 xong" $L; do sleep 20; done
for p in $(pgrep -f "bash p1/p1v2-chain8.sh"); do kill $p; done
m "GHI CHÚ: dừng chuỗi 8 sau MR16, bỏ E5M và B0C4 (người dùng chọn kiểm tra nóng); lần E5M đang chạy (nếu có) để chạy hết, không dùng"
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
m "BẮT ĐẦU pha WS3 và WB50"
[ -x ./ue-extra.sh ] && ./ue-extra.sh up 16 >> $L 2>&1
for r in $(seq 1 5); do for n in 8 16; do for c in B0 B0P Pq P; do run "WS3-T$n-$c-r$r" CFG=$c SC=S3 TENANTS=$n WIN=95:125; done; done; done
m "PHA WS3 xong"
for r in $(seq 1 5); do for c in B0 B0H B0P Pq; do run "WB50-T16-$c-r$r" CFG=$c SC=S3 TENANTS=16 WIN=95:125 BURST=50; done; done
m "PHA WB50 xong"; m "P1V2I DONE"
