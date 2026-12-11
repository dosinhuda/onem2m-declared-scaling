#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Pha bổ sung NF của bài báo 1 vòng 2 (thêm 2026-11-06 sau khi xem kết quả MN): N1 với hàng đợi thông báo công bằng theo tenant
# (NOTIFY_FAIR=1 của csf-cse.js, cơ chế của bài báo 3). Ở MN, SUBNOT giữ chung tối đa NOTIFY_INFLIGHT=16 thông báo đang gửi cho mọi
# tenant, nên tenant ồn (360 thông báo/s) chiếm hàng đợi; nâng giới hạn CPU không sửa được. Cấu hình B0 B2 P Pq, 10 vòng.
# Chạy sau p1v2-chain2.sh (đợi "P1V2B DONE"). Nhật ký chung chain.log.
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
until grep -q "P1V2B DONE" $L; do sleep 300; done
m "BẮT ĐẦU pha NF"
for r in $(seq 1 10); do for c in B0 B2 P Pq; do run "NF-$c-r$r" CFG=$c SC=N1 NOTIFY_FAIR=1; done; done
m "PHA NF xong"
m "P1V2C DONE"
