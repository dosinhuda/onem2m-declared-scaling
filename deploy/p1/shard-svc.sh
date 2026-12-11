#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bài 1, hướng kết hợp (2026-11-09): mỗi tenant một Service NodePort cse-t<i> (cổng 31100+i, tới cổng Mca 8003 của CSE nguyên khối),
# chọn pod theo nhãn shard (a là pod cse-mono). Bộ điều khiển --shard đổi selector của tenant được chuyển sang shard=b.
# Dùng: bash shard-svc.sh <số tenant> | kubectl apply -f -
N=${1:-16}
for i in $(seq 0 $((N-1))); do cat <<Y
---
apiVersion: v1
kind: Service
metadata: { name: cse-t$i, namespace: onem2m, labels: { p1: shard } }
spec: { type: NodePort, externalTrafficPolicy: Cluster, selector: { shard: a }, ports: [{ port: 8003, targetPort: 8003, nodePort: $((31100+i)) }] }
Y
done
