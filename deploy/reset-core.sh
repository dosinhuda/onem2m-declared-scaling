#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Đưa lõi 5G về trạng thái sạch với một cấu hình slice, rồi gắn lại 4 UE.
# Dùng: ./reset-core.sh <file-slice.json>
# Trình tự: UE huỷ đăng ký, nạp slice qua webui, khởi động lại SMF và UPF (xoá phiên cũ), gắn lại UE.
set -euo pipefail
SLICE=${1:?file slice json}
D=$(dirname "$0")
for i in 0 1 2 3; do
  sudo docker exec ue-t$i sh -c 'for u in $(nr-cli -d); do timeout 5 nr-cli "$u" -e "deregister switch-off"; done' >/dev/null 2>&1 || true
done
sleep 3
IP=$(kubectl -n aether-5gc get svc webui -o jsonpath='{.spec.clusterIP}')
curl -s -m 20 -X PUT -H 'Content-Type: application/json' -d @"$SLICE" "http://$IP:5000/config/v1/network-slice/default" -o /dev/null -w "slice $(basename "$SLICE"): HTTP %{http_code}\n"
kubectl -n aether-5gc delete pod -l app=smf --wait=false >/dev/null
kubectl -n aether-5gc delete pod upf-0 --wait=false >/dev/null
sleep 10
kubectl -n aether-5gc wait --for=condition=Ready pod -l app=smf --timeout=180s >/dev/null
kubectl -n aether-5gc wait --for=condition=Ready pod/upf-0 --timeout=180s >/dev/null
sleep 15
"$D/ue-restart.sh"
