#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Vòng 3 (bài báo 3, 8 và 16 tenant): tạo hoặc khởi động lại UE tenant 4 đến N-1 tên ue-x<i>, IMSI 0010101000075<i> (7504 trở đi,
# đã có trong nhóm user-group1 của SD-Core). Cấu hình chép từ /opt/csf-testbed/ue/t0.yaml, chỉ đổi supi. Tên ue-t4 để dành cho UE xe
# của bài báo 4 (IMSI 7590, slice 010204). Dùng: ./ue-extra.sh up N | down N
set -euo pipefail
ACT=${1:-up}; N=${2:-16}
IMG=$(sudo docker inspect ue-t0 -f '{{.Config.Image}}')
for i in $(seq 4 $((N-1))); do
  C=ue-x$i; F=/opt/csf-testbed/ue/x$i.yaml; IMSI=$(printf '0010101000075%02d' "$i")
  if [ "$ACT" = down ]; then
    sudo docker exec $C sh -c 'for u in $(nr-cli -d); do timeout 5 nr-cli "$u" -e "deregister switch-off"; done' >/dev/null 2>&1 || true
    sudo docker rm -f $C >/dev/null 2>&1 || true; continue
  fi
  [ -f "$F" ] || sudo sh -c "sed \"s/^supi: .*/supi: 'imsi-$IMSI'/\" /opt/csf-testbed/ue/t0.yaml > $F"
  if sudo docker inspect $C >/dev/null 2>&1; then sudo docker restart $C >/dev/null
  else sudo docker run -d --name $C --network uenet --cap-add NET_ADMIN --device /dev/net/tun -v $F:/ue.yaml:ro "$IMG" nr-ue -c /ue.yaml >/dev/null; fi
done
[ "$ACT" = down ] && { echo "đã gỡ ue-x4 đến ue-x$((N-1))"; exit 0; }
for i in $(seq 4 $((N-1))); do
  C=ue-x$i; P=$(sudo docker inspect -f '{{.State.Pid}}' $C); ip=""
  for k in $(seq 1 60); do ip=$(sudo nsenter -t "$P" -n ip -4 -o addr show uesimtun0 2>/dev/null | awk '{print $4}'); [ -n "$ip" ] && break; sleep 1; done
  sudo nsenter -t "$P" -n ip route replace 192.168.250.0/24 dev uesimtun0 2>/dev/null || true
  echo "$C ${ip:-CHƯA GẮN}"
done
