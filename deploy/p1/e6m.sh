#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Bài 1 bản 3.0, E6 trên CSE nguyên khối (sửa từ e6.sh, vốn cho CSE tách CSF; 2026-11-09, người dùng: "Chạy E6 trên lab3 luôn").
# Với mỗi N: pod trên node3 (lab3) tạo N AE có ape (mỗi AE một container và một subscription); bộ điều khiển chế độ history
# có --hints-only đọc khai báo mỗi 10s trong 60s; đo thời gian mỗi lần đọc (sự kiện hints, trường ms), CPU của CSE (cpu_ms
# trong /metrics) và CPU của tiến trình bộ điều khiển (/usr/bin/time); rồi xoá các AE. CSE rảnh (không có bộ sinh tải).
# Dùng: ./p1/e6m.sh "50 200 500 1000" [REPS] [CONC]; kết quả ~/csf-testbed/results-p1v2/E6M/
set -euo pipefail
D=~/csf-testbed; OUT=$D/results-p1v2/E6M; mkdir -p $OUT; REPS=${2:-3}; CONC=${3:-8}
kubectl -n onem2m create configmap p1-aegen --from-file=$D/deploy/p1/aegen.js --dry-run=client -o yaml | kubectl apply -f - >/dev/null
CFG=B0P SC=S3 DUR=10 TENANTS=16 $D/deploy/p1/run-p1v2.sh _e6m-base > $OUT/base.log 2>&1 || true   # dựng CSE nguyên khối sạch (node1)
kubectl -n onem2m get pod -l app=cse-mono -o wide --no-headers > $OUT/cse-pod.txt
DMR="http://$(kubectl -n onem2m get svc dmr -o jsonpath="{.spec.clusterIP}"):8003"
INT="http://$(kubectl -n onem2m get svc dmr-csf -o jsonpath="{.spec.clusterIP}"):9100"
gen() {   # act N
  kubectl -n onem2m delete pod p1-aegen --ignore-not-found --wait=true >/dev/null 2>&1
  kubectl -n onem2m run p1-aegen --image=node:20-alpine --restart=Never --overrides="{\"spec\":{\"nodeSelector\":{\"kubernetes.io/hostname\":\"node3\"},\"tolerations\":[{\"key\":\"testbed.role/edge\",\"operator\":\"Exists\",\"effect\":\"NoSchedule\"}],\"volumes\":[{\"name\":\"g\",\"configMap\":{\"name\":\"p1-aegen\"}}],\"containers\":[{\"name\":\"g\",\"image\":\"node:20-alpine\",\"command\":[\"node\",\"/g/aegen.js\",\"$1\",\"$2\",\"$DMR\",\"$DMR\",\"$DMR\"],\"volumeMounts\":[{\"name\":\"g\",\"mountPath\":\"/g\"}]}]}}" >/dev/null
  kubectl -n onem2m wait --for=jsonpath="{.status.phase}"=Succeeded pod/p1-aegen --timeout=900s >/dev/null || true
  kubectl -n onem2m logs p1-aegen
}
for r in $(seq 1 $REPS); do for N in $1; do
  gen create $N > $OUT/create-$N-r$r.json
  curl -s "$INT/metrics" > $OUT/before-$N-r$r.json
  /usr/bin/time -f "{\"user_s\":%U,\"sys_s\":%S,\"maxrss_kb\":%M,\"wall_s\":%e}" -o $OUT/ctltime-$N-r$r.json \
    node $D/deploy/controller/p1v2-controller.js --mode history --hints-only --conc $CONC --mca http://192.168.250.1:30083 --cnf "mono=$INT" --wtab mono --dur 60 --out $OUT/ctrl-$N-r$r.jsonl
  curl -s "$INT/metrics" > $OUT/after-$N-r$r.json
  gen delete $N > $OUT/delete-$N-r$r.json
  echo "$(date +%H:%M:%S) N=$N r$r $(cat $OUT/create-$N-r$r.json) $(grep "\"ev\":\"hints\"" $OUT/ctrl-$N-r$r.jsonl | sed "s/.*\"aes\":\([0-9]*\),\"read\":\([0-9]*\),\"ms\":\([0-9]*\).*/aes=\1 read=\2 ms=\3/" | tr "\n" " ")" | tee -a $OUT/summary.txt
done; done
kubectl -n onem2m delete pod p1-aegen --ignore-not-found >/dev/null 2>&1
echo "E6M DONE" >> $OUT/summary.txt
