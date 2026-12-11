#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha bổ sung MR của bài báo 1 vòng 2 (thêm 2026-11-06 sau khi xem kết quả M3): cửa sổ tải S3 dời ngẫu nhiên giữa các lần chạy,
# bắt đầu ở giây 15 + 10k (k từ dãy cố định theo vòng), dài 30 s, gấp 25. Bc giữ lịch danh định 15:45 (người vận hành không biết
# trước sự kiện không lặp lại); Bs dùng hồ sơ của lần chạy S3 trước; P, Pq đọc khai báo. Cấu hình B0 B3 Bc Bs P Pq, 10 vòng.
# Chạy sau p1v2-chain.sh (đợi "P1V2 DONE"). Chạy tiếp được như chuỗi chính. Nhật ký chung chain.log.
set -u
cd ~/csf-testbed/deploy; R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%T) $*" >> $L; }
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
until grep -q "P1V2 DONE" $L; do sleep 300; done
m "BẮT ĐẦU pha MR"
K=(6 2 8 0 5 9 3 7 1 4)
for r in $(seq 1 10); do
  F=$((15 + 10 * ${K[$((r-1))]})); W="$F:$((F+30))"
  for c in B0 B3 Bc Bs P Pq; do run "MR-$c-r$r" CFG=$c SC=S3 WIN=$W CRON_WIN=15:45; done
done
m "PHA MR xong"
m "P1V2B DONE"
