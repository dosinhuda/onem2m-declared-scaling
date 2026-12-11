#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Lập lại phiên PDU cho 4 UE (rule QoS của SD-Core chỉ áp cho phiên mới), rồi in địa chỉ UE.
# UE huỷ đăng ký trước khi dừng; nếu dừng thẳng, SMF giữ phiên cũ và đẩy rule thừa xuống UPF.
set -euo pipefail
for i in 0 1 2 3; do
  sudo docker exec ue-t$i sh -c 'for u in $(nr-cli -d); do timeout 5 nr-cli "$u" -e "deregister switch-off"; done' >/dev/null 2>&1 || true
done
sleep 3
for i in 0 1 2 3; do sudo docker restart ue-t$i >/dev/null; done
for i in 0 1 2 3; do
  P=$(sudo docker inspect -f '{{.State.Pid}}' ue-t$i)
  # Chờ tối đa 60 giây cho UE gắn vào mạng 5G.
  for k in $(seq 1 30); do sudo nsenter -t "$P" -n ip link show uesimtun0 >/dev/null 2>&1 && break; sleep 2; done
  sudo nsenter -t "$P" -n ip link show uesimtun0 >/dev/null 2>&1 || { echo "LỖI: ue-t$i không gắn được vào mạng 5G"; exit 1; }
  sudo nsenter -t "$P" -n ip route replace 192.168.250.0/24 dev uesimtun0
  echo "ue-t$i $(sudo nsenter -t "$P" -n ip -4 -o addr show uesimtun0 | awk '{print $4}')"
done
