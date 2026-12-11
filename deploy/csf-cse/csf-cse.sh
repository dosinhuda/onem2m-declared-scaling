#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# In manifest của CSE tách CSF (giai đoạn 2). Dùng: MODE=mono|split ./csf-cse.sh | kubectl apply -f -
# Tạo trước: kubectl create configmap csf-cse-code -n onem2m --from-file=csf-cse.js
# Cổng Mca và NodePort giữ như giai đoạn 1 (30081 đến 30085), nên luật fabric theo cổng không đổi.
# mono: một pod nghe cả năm cổng, CPU tổng CPU_MONO. split: năm CNF, mỗi CNF một giới hạn CPU riêng
# và một Service nội bộ <tên>-csf (cổng 9100) cho giao diện CSF.
# Vòng 2: NOTIFY_FAIR, NOTIFY_INFLIGHT, NOTIFY_RATE, NOTIFY_QMAX (giới hạn thông báo theo tenant, xem csf-cse.js) truyền vào mọi pod.
set -euo pipefail
MODE=${MODE:-split}
CPU_MONO=${CPU_MONO:-1}
declare -A CPU=( [regsec]=${CPU_REGSEC:-200m} [subnot]=${CPU_SUBNOT:-300m} [dmr]=${CPU_DMR:-300m} [dmg]=${CPU_DMG:-100m} [misc]=${CPU_MISC:-100m} )
ROWS="regsec 8001 30081
subnot 8002 30082
dmr 8003 30083
dmg 8004 30084
misc 8005 30085"
peers() { for r in regsec subnot dmr dmg misc; do echo -n "{ name: ${r^^}_URL, value: \"http://$r-csf:9100\" }, "; done; }
dep() { # tên, vai trò, cổng, cpu
cat <<Y
---
apiVersion: apps/v1
kind: Deployment
metadata: { name: $1, namespace: onem2m, labels: { app: $1, stage: "2" } }
spec:
  replicas: 1
  strategy: { type: Recreate }
  selector: { matchLabels: { app: $1 } }
  template:
    metadata: { labels: { app: $1, stage: "2" } }
    spec:
      containers:
        - name: cse
          image: node:20-alpine
          command: ["node", "/app/csf-cse.js"]
          env: [{ name: ROLE, value: "$2" }, { name: PORTS, value: "$3" }, $(peers){ name: JOURNAL, value: /data/journal.jsonl }, { name: NOTIFY_FAIR, value: "${NOTIFY_FAIR:-0}" }, { name: NOTIFY_INFLIGHT, value: "${NOTIFY_INFLIGHT:-16}" }, { name: NOTIFY_RATE, value: "${NOTIFY_RATE:-0}" }, { name: NOTIFY_QMAX, value: "${NOTIFY_QMAX:-1000}" }]
          resources: { requests: { cpu: "$4" }, limits: { cpu: "$4" } }
          resizePolicy: [{ resourceName: cpu, restartPolicy: NotRequired }]
          readinessProbe: { tcpSocket: { port: 9100 }, periodSeconds: 1 }
          volumeMounts: [{ name: app, mountPath: /app }, { name: data, mountPath: /data }]
      volumes: [{ name: app, configMap: { name: csf-cse-code } }, { name: data, emptyDir: {} }]
Y
}
if [ "$MODE" = mono ]; then dep cse-mono mono 8001,8002,8003,8004,8005 "$CPU_MONO"; fi
while read -r name port np; do
  sel=$name; [ "$MODE" = mono ] && sel=cse-mono
  [ "$MODE" = split ] && dep "$name" "$name" "$port" "${CPU[$name]}"
cat <<Y
---
apiVersion: v1
kind: Service
metadata: { name: $name, namespace: onem2m }
spec: { type: NodePort, externalTrafficPolicy: Cluster, selector: { app: $sel }, ports: [{ port: $port, targetPort: $port, nodePort: $np }] }
---
apiVersion: v1
kind: Service
metadata: { name: $name-csf, namespace: onem2m }
spec: { selector: { app: $sel }, ports: [{ port: 9100, targetPort: 9100 }] }
Y
done <<< "$ROWS"
