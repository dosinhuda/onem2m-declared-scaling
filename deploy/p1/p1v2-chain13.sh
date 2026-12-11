#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bổ sung 2026-11-09 (người dùng chọn): ue-t1 hỏng từ WB50, nên WK, WT, WN chỉ có 15 tenant hoạt động. Dừng chuỗi 12 sau lần đang chạy,
# khởi động lại mọi UE, kiểm 16 UE tới được CSE, chạy lại WT và WN với 16 tenant: VC (lạnh, 15:45, gấp 25) và VW30 (nóng, 95:125, gấp 30);
# B0 1 lõi, B0P, B0n (không limit), B0b (cpu.max.burst 100000us); 3 vòng, CGSTAT=1. run-p1v2.sh nay kiểm UE tới CSE và báo lỗi khi có "setup AE 0".
cd ~/csf-testbed/deploy
R=~/csf-testbed/results-p1v2; L=$R/chain.log
m() { echo "$(date +%H:%M:%S) $*" >> $L; }
for p in $(pgrep -f "bash p1/p1v2-chain12.sh"); do kill $p; done
m "GHI CHÚ: dừng chuỗi 12 (ue-t1 hỏng, 15 tenant hoạt động); lần đang chạy để chạy hết; chạy lại WT và WN sau khi sửa"
while pgrep -f "p1/run-p1v2.sh" >/dev/null; do sleep 10; done
ues() { bash ue-restart.sh >> $L 2>&1; ./ue-extra.sh up 16 >> $L 2>&1; }
reach() { local n=0; for U in ue-t0 ue-t1 ue-t2 ue-t3 $(seq -f "ue-x%g" 4 15); do P=$(sudo docker inspect -f '{{.State.Pid}}' $U)
  c=$(sudo nsenter -t "$P" -n curl -s -m 3 -o /dev/null -w "%{http_code}" --interface uesimtun0 http://192.168.250.1:30083/cse-in -H "X-M2M-Origin: CAdmin" -H "X-M2M-RI: r" -H "X-M2M-RVI: 3" -H "Accept: application/json" || true)
  [ "$c" = 200 ] && n=$((n+1)) || m "UE $U không tới CSE (HTTP $c)"; done; echo $n; }
ues; n=$(reach); m "UE tới được CSE: $n trên 16"
[ "$n" = 16 ] || { ues; n=$(reach); m "UE tới được CSE sau lần khởi động lại thứ hai: $n trên 16"; }
[ "$n" = 16 ] || { m "LỖI: không đủ 16 UE, dừng"; m "P1V2M DONE"; exit 1; }
run() {
  local name=$1; shift
  [ -f "$R/$name/summary.txt" ] && [ -s "$R/$name/summary.txt" ] && return 0
  for try in 1 2; do
    m "$name $* (lần $try)"
    env "$@" ./p1/run-p1v2.sh "$name" > $R/.last.out 2>&1 && [ -s "$R/$name/summary.txt" ] && return 0
    m "LỖI $name: $(tail -2 $R/.last.out | tr '\n' ' ')"
    [ -d "$R/$name" ] && mv "$R/$name" "$R/$name-failed-$try"
    grep -q "chưa gắn" $R/.last.out && ues
  done
}
m "BẮT ĐẦU pha V (WT và WN với 16 tenant)"
for r in $(seq 1 3); do for w in VC VW30; do if [ $w = VC ]; then WW="WIN=15:45"; else WW="WIN=95:125 BURST=30"; fi
  run "$w-T16-B0-r$r" CFG=B0 SC=S3 TENANTS=16 $WW CGSTAT=1
  run "$w-T16-B0P-r$r" CFG=B0P SC=S3 TENANTS=16 $WW CGSTAT=1
  run "$w-T16-B0n-r$r" CFG=B0 SC=S3 TENANTS=16 $WW CGSTAT=1 CPU_NOLIMIT=1
  run "$w-T16-B0b-r$r" CFG=B0 SC=S3 TENANTS=16 $WW CGSTAT=1 CPU_BURST=100000
done; done
m "PHA V xong"; m "P1V2M DONE"
