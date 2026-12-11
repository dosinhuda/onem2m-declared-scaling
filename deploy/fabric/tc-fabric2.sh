#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Fabric giai đoạn 2 (bài báo 3) bằng tc trên giao diện N6 (core): mô phỏng đường fabric dùng chung như trong mô hình
# (LINK, mặc định 20 Mbit/s mỗi chiều, bộ đệm 1000 gói) và các mục của Algorithm 1.
# Dùng: sudo ./tc-fabric2.sh on|off     (on = cấu hình P; off = B0, B2: cùng đường LINK, một hàng FIFO)
# on, đường xuống (máy chủ -> UPF): HTB ba lớp ưu tiên dưới cùng một trần LINK.
#   1:10 lớp 0: trả lời của REGSEC, SUBNOT (cổng nguồn 30081, 30082) và thông báo tới AE (cổng đích NOTIFY_PORT)
#   1:20 lớp 1, 2: MISC, DMR (30085, 30083)
#   1:30 lớp 3 và phần còn lại: DMG (30084), mỗi tenant một policer DL3 (mặc định 4 Mbit/s, theo QER lớp 3 của Bảng IV)
# on, đường lên (UPF -> máy chủ): mỗi (tenant, lớp) một policer như giai đoạn 1; UL_SCALE nhân tốc độ (S4: SLA tăng theo đợt tải).
# Ở giai đoạn 1 thông báo của CSE dùng chung không khớp cổng nào nên rơi vào băng thấp nhất; giai đoạn 2 xếp chúng vào lớp 0.
# Vòng 3: DMG_MODE=police (mặc định, như vòng 2) | police-ack | shape. police-ack: policer đường lên của lớp DMG có thêm
# ACK_KBIT (mặc định 96 kbit/s) cho ACK của các lượt tải xuống. shape: như police-ack, và đường xuống của DMG không dùng
# policer mà mỗi tenant một lớp HTB con của 1:30 (rate = ceil = DL3) với hàng fq_codel, gói vượt tốc độ phải chờ thay vì bị bỏ.
# TENANTS (mặc định 4): số UE ue-t0.. ue-t<N-1>.
set -euo pipefail
DMG_MODE=${DMG_MODE:-police}; ACK_KBIT=${ACK_KBIT:-96}; TENANTS=${TENANTS:-4}
IF=${IF:-core}; LINK=${LINK:-20mbit}; DL3=${DL3:-4mbit}; NPORT=${NOTIFY_PORT:-9000}
declare -A PORTS=( [0]="30081 30082" [1]="30085" [2]="30083" [3]="30084" )
US=${UL_SCALE:-1}
declare -A ULRATE=( [0]=$((64*US)) [1]=$((32*US)) [2]=$((48*US)) [3]=$((16*US)) )
if [ "$DMG_MODE" != police ]; then ULRATE[3]=$((16*US+ACK_KBIT)); fi
declare -A CLS=( [0]=10 [1]=20 [2]=20 [3]=30 )

tc qdisc del dev "$IF" ingress 2>/dev/null || true
tc qdisc del dev "$IF" root 2>/dev/null || true
[ "${1:-on}" = clear ] && { echo "fabric2: gỡ hết trên $IF"; exit 0; }

if [ "${1:-on}" = off ]; then
  tc qdisc add dev "$IF" root handle 1: htb default 10
  tc class add dev "$IF" parent 1: classid 1:10 htb rate "$LINK" ceil "$LINK" quantum 1514
  tc qdisc add dev "$IF" parent 1:10 handle 10: pfifo limit 1000
  echo "fabric2: tắt QoS, một hàng FIFO $LINK trên $IF"; exit 0
fi

UEIPS=()
for i in $(seq 0 $((TENANTS-1))); do
  U=ue-t$i; [ "$i" -ge 4 ] && U=ue-x$i   # tenant 4 trở đi: ue-x<i> (ue-extra.sh)
  P=$(docker inspect -f '{{.State.Pid}}' $U)
  UEIPS+=("$(nsenter -t "$P" -n ip -4 -o addr show uesimtun0 | awk '{print $4}' | cut -d/ -f1)")
done

DEF=30; if [ "$DMG_MODE" = shape ]; then DEF=399; fi
tc qdisc add dev "$IF" root handle 1: htb default $DEF
tc class add dev "$IF" parent 1: classid 1:1 htb rate "$LINK" ceil "$LINK" quantum 1514
tc class add dev "$IF" parent 1:1 classid 1:10 htb rate 4mbit ceil "$LINK" prio 0 quantum 1514
tc class add dev "$IF" parent 1:1 classid 1:20 htb rate 8mbit ceil "$LINK" prio 1 quantum 1514
tc class add dev "$IF" parent 1:1 classid 1:30 htb rate 1mbit ceil "$LINK" prio 2 quantum 1514
for c in 10 20; do tc qdisc add dev "$IF" parent 1:$c handle $c: pfifo limit 1000; done
if [ "$DMG_MODE" = shape ]; then
  for i in $(seq 0 $((TENANTS-1))); do
    tc class add dev "$IF" parent 1:30 classid 1:$((300+i)) htb rate "$DL3" ceil "$DL3" prio 2 quantum 1514
    tc qdisc add dev "$IF" parent 1:$((300+i)) handle $((300+i)): fq_codel limit 1000
  done
  tc class add dev "$IF" parent 1:30 classid 1:399 htb rate 1mbit ceil "$LINK" prio 2 quantum 1514   # phần còn lại của lớp 3
  tc qdisc add dev "$IF" parent 1:399 handle 399: pfifo limit 1000
  tc filter add dev "$IF" parent 1:30 protocol ip prio 9 u32 match u32 0 0 flowid 1:399
else
  tc qdisc add dev "$IF" parent 1:30 handle 30: pfifo limit 1000
fi
n=0
for i in $(seq 0 $((TENANTS-1))); do
  UE=${UEIPS[$i]}
  tc filter add dev "$IF" parent 1: protocol ip prio 1 u32 match ip dst "$UE"/32 match ip protocol 6 0xff match ip dport "$NPORT" 0xffff flowid 1:10
  for k in 0 1 2 3; do
    for port in ${PORTS[$k]}; do
      if [ "$k" = 3 ] && [ "$DMG_MODE" = shape ]; then
        tc filter add dev "$IF" parent 1: protocol ip prio 1 u32 match ip dst "$UE"/32 match ip protocol 6 0xff match ip sport "$port" 0xffff flowid 1:$((300+i))
      elif [ "$k" = 3 ]; then
        tc filter add dev "$IF" parent 1: protocol ip prio 1 u32 match ip dst "$UE"/32 match ip protocol 6 0xff match ip sport "$port" 0xffff \
          flowid 1:30 action police index $((500+i)) rate "$DL3" burst 64k conform-exceed drop/ok
      else
        tc filter add dev "$IF" parent 1: protocol ip prio 1 u32 match ip dst "$UE"/32 match ip protocol 6 0xff match ip sport "$port" 0xffff flowid 1:${CLS[$k]}
      fi
      n=$((n+1))
    done
  done
done

tc qdisc add dev "$IF" handle ffff: ingress
idx=100
for i in $(seq 0 $((TENANTS-1))); do
  for k in 0 1 2 3; do
    idx=$((idx+1)); first=1
    for port in ${PORTS[$k]}; do
      if [ $first = 1 ]; then
        tc filter add dev "$IF" parent ffff: protocol ip prio 10 u32 match ip src "${UEIPS[$i]}"/32 match ip protocol 6 0xff match ip dport "$port" 0xffff \
          action police index $idx rate "${ULRATE[$k]}"kbit burst 3k conform-exceed drop/ok
        first=0
      else
        tc filter add dev "$IF" parent ffff: protocol ip prio 10 u32 match ip src "${UEIPS[$i]}"/32 match ip protocol 6 0xff match ip dport "$port" 0xffff action police index $idx
      fi
    done
  done
done
echo "fabric2: bật P trên $IF, $TENANTS tenant, đường xuống $LINK với 3 lớp HTB và $n bộ lọc, DMG $DL3 mỗi tenant ($DMG_MODE); đường lên $((TENANTS*4)) policer, DMG ${ULRATE[3]} kbit/s"
