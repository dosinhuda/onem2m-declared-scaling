#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Vòng 2 của bài báo 1: một lần chạy trên cụm ba máy (CSE từ csf-cse8.sh, bộ điều khiển p1v2-controller.js). Không dùng luật
# fabric (như bài báo 1 bản 2.x), để chỉ CPU của CSE là nút thắt. Kết quả ~/csf-testbed/results-p1v2/<tên>.
# Dùng: CFG=<cấu hình> SC=<kịch bản> [DUR=180] [TENANTS=4] [SIZE=16] [biến của từng phép thử] ./p1/run-p1v2.sh <tên>
#   Cấu hình: B0 CSE nguyên khối 1 lõi, không điều khiển; B1 split dự phòng tĩnh (dmr 1, subnot 1, misc 0.3);
#     B2 split, bộ điều khiển phản ứng của bài báo 3 (s4-controller.js); B3 split, Holt + bảo vệ; Bc split, lịch cron;
#     Bv split, theo mục tiêu CPU (kiểu VPA); Bs split, Holt-Winters (S1: mùa 10 s; còn lại: hồ sơ lần chạy trước);
#     P split, Holt + khai báo + bảo vệ; Pq CSE gộp DMR và SUBNOT với binding khung (pool + tcp), Holt + khai báo + bảo vệ;
#     Q CSE gộp với binding khung, không điều khiển; PM như P nhưng đọc dsi sai;
#     B0P nguyên khối 1 lõi ban đầu, co giãn dọc theo Holt + khai báo + bảo vệ (--wtab mono, trần MAXC lõi, mặc định 4);
#     B0H như B0P nhưng không đọc khai báo (Holt + bảo vệ); B0s nguyên khối Holt-Winters theo hồ sơ PROFILE (ctrl.jsonl của một lần
#     nguyên khối trước); B0c nguyên khối lịch cron, đặt CRON_MONO lõi (mặc định 4) trong cửa sổ CRON_WIN.
#   Nguyên khối, thêm 2026-11-09: CPU_NOLIMIT=1 bỏ limit (chỉ request); CPU_BURST=<us> ghi cpu.max.burst; CGSTAT=1 ghi cgstat.jsonl (từ 2026-11-09 có thêm psi_some, psi_full: total của cpu.pressure, micro giây).
#   Kịch bản (t0 là mốc chung của mọi tenant): S1 tải dồn quanh mỗi bội số của 10 s (gấp 15 trong 2 s); S2 CIN gấp 10 từ giây
#     15 đến 45, ba subscription mỗi tenant; S3 CIN gấp 25 từ 15 đến 45; S4a như S3, t3 không khai; S4b như S3, khai muộn 5 s;
#     N1 tenant t0 đẩy thông báo trong SLA (CIN gấp 3 tức 9/s, 40 subscription, từ giây 10, có khai báo) cùng lúc t1..t3 có đợt CIN gấp 10
#     (15 đến 45, có khai báo); L1 tải dồn 10 s gấp 10 đầu mỗi phút, suốt DUR (lần chạy 1 giờ, E7).
#   Biến: DSI_SCALE (khai báo nhân hệ số), LIAR (tenant khai gấp 4, chỉ t0), LATE_SUBS (N:giây), RHO, LEAD, TAU, CRON_SHIFT,
#     PROFILE (ctrl.jsonl của lần chạy trước cho Bs), CONC (số yêu cầu song song khi đọc AE), WIN (cửa sổ tải F:T, mặc định 15:45),
#     CRON_WIN (lịch của Bc, mặc định bằng WIN; pha MR giữ lịch danh định 15:45 khi cửa sổ thật dời ngẫu nhiên).
set -euo pipefail
NAME=${1:?tên}; CFG=${CFG:?}; SC=${SC:?}; DUR=${DUR:-180}; TENANTS=${TENANTS:-4}; SIZE=${SIZE:-16}
D=~/csf-testbed; R=$D/results-p1v2; DIR=$R/$NAME; mkdir -p "$DIR"; cd $D/deploy/csf-cse
case $CFG in
  B0|B0P|B0H|B0s|B0c|B0X|B0XF|B0XM) MODE=mono;; Pq|Q) MODE=pool; export CSF_TRANSPORT=tcp CSF_BATCH=1;; *) MODE=split;;
esac
case $MODE in
  mono) want=cse-mono; other="regsec subnot dmr dmg misc dmrsub"; ROLES=dmr;;
  pool) want="regsec dmrsub dmg misc"; other="cse-mono subnot dmr"; ROLES="regsec dmrsub dmg misc";;
  *) want="regsec subnot dmr dmg misc"; other="cse-mono dmrsub"; ROLES="regsec subnot dmr dmg misc";;
esac
kubectl -n onem2m delete deploy $other --ignore-not-found --wait=true >/dev/null 2>&1 || true
CPU_MONO=${CPU_MONO:-1} MODE=$MODE PLACE="${PLACE:-}" ./csf-cse8.sh | kubectl apply -f - >/dev/null
for d in $want; do kubectl -n onem2m rollout restart deploy $d >/dev/null; done
for d in $want; do kubectl -n onem2m rollout status deploy $d --timeout=300s >/dev/null; done
for k in $(seq 1 60); do
  c=$(curl -s -m 3 -o /dev/null -w '%{http_code}' http://192.168.250.1:30083/cse-in -H 'X-M2M-Origin: CAdmin' -H 'X-M2M-RI: r' -H 'X-M2M-RVI: 3' -H 'Accept: application/json' || true)
  [ "$c" = 200 ] && break; sleep 1
done
sudo $D/deploy/fabric/tc-fabric2.sh clear > "$DIR/setup.log"
echo "CSE $MODE (HTTP $c), $CFG, $SC, DUR $DUR, tenant $TENANTS, size $SIZE, tcp ${CSF_TRANSPORT:-http}, mono_cpu ${CPU_MONO:-1}" >> "$DIR/setup.log"
# B0X (thêm 2026-11-09, bài 1 hướng kết hợp): chia tenant giữa pod cse-mono (shard=a) và pod cse-shard-b do bộ điều khiển tạo;
#   mỗi tenant một Service cse-t<i> (NodePort 31100+i), bộ sinh tải của tenant i gửi mọi thao tác tới cổng đó.
# B0XF (thêm 2026-11-09): như B0X, thêm pod dự phòng cse-shard-s do bộ điều khiển tạo lúc đầu (--shard-spare).
if [ "$CFG" = B0X ] || [ "$CFG" = B0XF ] || [ "$CFG" = B0XM ]; then
  kubectl -n onem2m delete pod cse-shard-b cse-shard-s --ignore-not-found --wait=true >/dev/null 2>&1 || true
  kubectl -n onem2m label pod "$(kubectl -n onem2m get pod -l app=cse-mono -o jsonpath="{.items[0].metadata.name}")" shard=a --overwrite >/dev/null
  bash $D/deploy/p1/shard-svc.sh "$TENANTS" | kubectl apply -f - >/dev/null
  echo "shard: Service cse-t0..$((TENANTS-1)) về shard=a" >> "$DIR/setup.log"
fi
kubectl -n onem2m get pods -o wide > "$DIR/pods.txt"
# CPU_BURST (micro giây, tối đa bằng quota): ghi cpu.max.burst của cgroup pod cse-mono và container của nó (thêm 2026-11-09)
if [ -n "${CPU_NOLIMIT:-}" ]; then echo "cpu nolimit" >> "$DIR/setup.log"; fi
if [ "$MODE" = mono ] && [ -n "${CPU_BURST:-}" ]; then
  U=$(kubectl -n onem2m get pod -l app=cse-mono -o jsonpath="{.items[0].metadata.uid}"); G=$(ls -d /sys/fs/cgroup/kubepods.slice/kubepods-*/kubepods-*pod${U//-/_}.slice)
  for c in "$G" "$G"/cri-containerd-*.scope; do if [ "$(cut -d" " -f1 "$c/cpu.max")" != max ]; then echo "$CPU_BURST" | sudo tee "$c/cpu.max.burst" >/dev/null; fi; done
  echo "cpu burst $(cat "$G/cpu.max.burst") $(cat "$G"/cri-containerd-*.scope/cpu.max.burst | tr "\n" " ")" >> "$DIR/setup.log"
fi
csfurl() { local s=$1; [ "$s" = dmrsub ] && s=dmr; echo "http://$(kubectl -n onem2m get svc "$s-csf" -o jsonpath='{.spec.clusterIP}'):9100"; }
for r in $ROLES; do curl -s "$(csfurl $r)/reset" >/dev/null || true; done
case $MODE in
  pool) CN="regsec=$(csfurl regsec),dmrsub=$(csfurl dmrsub),misc=$(csfurl misc)"; WTAB=poolT;;
  split) CN=""; for r in regsec subnot dmr misc; do CN="$CN,$r=$(csfurl $r)"; done; CN=${CN#,}; WTAB=split;;
  *) CN="mono=$(csfurl dmr)"; WTAB=mono;;
esac
T0=$(( $(date +%s%3N) + 8000 )); echo "$T0" > "$DIR/t0_ms"
CTL=$D/deploy/controller/p1v2-controller.js
COMMON="--cnf $CN --wtab $WTAB --t0 $T0 --cs $SIZE --dur $((DUR+10)) --out $DIR/ctrl.jsonl ${RHO:+--rho $RHO} ${LEAD:+--lead $LEAD} ${TAU:+--tau $TAU} ${CONC:+--conc $CONC}"
MCA="--mca http://192.168.250.1:30083"
WIN=${WIN:-15:45}; CWIN=${CRON_WIN:-$WIN}; echo "$WIN" > "$DIR/win"
case $SC in S1) CRON="--cron-period 10:2";; L1) CRON="--cron-period 60:10";; *) CRON="--cron-win $CWIN";; esac
# Đo throttling của cgroup (thêm 2026-11-08): đọc cpu.stat và cpu.max của pod cse-mono mỗi 0.5s, ghi cgstat.jsonl
SP=
if [ "$MODE" = mono ] && [ -n "${CGSTAT:-}" ]; then
  MP=$(kubectl -n onem2m get pod -l app=cse-mono -o jsonpath="{.items[0].metadata.name}")
  ( E=$(( $(date +%s) + DUR + 15 )); while [ $(date +%s) -lt $E ]; do
      v=$(kubectl -n onem2m exec $MP -- cat /sys/fs/cgroup/cpu.stat /sys/fs/cgroup/cpu.pressure /sys/fs/cgroup/cpu.max 2>/dev/null | awk "\$1~/^(some|full)\$/{split(\$5,a,\"=\");printf \"\\\"psi_%s\\\":%s,\", \$1, a[2]} NF==2&&\$1~/^[a-z_]+\$/{printf \"\\\"%s\\\":%s,\", \$1, \$2} NF==2&&\$1~/^[0-9]+\$/{printf \"\\\"max\\\":%s,\\\"period\\\":%s\", \$1, \$2}")
      echo "{\"t\":$(date +%s%3N),$v}"; sleep 0.5; done > "$DIR/cgstat.jsonl" ) & SP=$!
fi
CP=
case $CFG in
  B1) node $CTL --mode static --static "regsec=0.2,subnot=1,dmr=1,misc=0.3" $COMMON & CP=$! ;;
  B2) node $D/deploy/controller/s4-controller.js --cnf "$CN" --to 1 --dur $((DUR+10)) --out "$DIR/ctrl.jsonl" & CP=$! ;;
  B3) node $CTL --mode history $COMMON & CP=$! ;;
  Bc) node $CTL --mode cron $CRON --cron-set "subnot=1,dmr=1,misc=0.3" ${CRON_SHIFT:+--cron-shift $CRON_SHIFT} $COMMON & CP=$! ;;
  Bv) node $CTL --mode vpa $COMMON & CP=$! ;;
  Bs) SEA=; if [ "$SC" = S1 ]; then SEA="--season 10"; elif [ "$SC" = L1 ]; then SEA="--season 60"; else
        PF=${PROFILE:-$(ls -t $R/${SC}-Bs-r*/ctrl.jsonl $R/${SC}-B3-r*/ctrl.jsonl 2>/dev/null | grep -v "/$NAME/" | head -1 || true)}
        [ -n "$PF" ] && SEA="--profile $PF"; echo "profile $PF" >> "$DIR/setup.log"; fi
      node $CTL --mode seasonal $SEA $COMMON & CP=$! ;;
  B0P) sleep 4; node $CTL --mode hint --max ${MAXC:-4} $MCA $COMMON & CP=$! ;;
  B0X) sleep 4; node $CTL --mode hint --shard ${IDLE_S:+--spare-idle} ${SHARD_TH:+--shard-th $SHARD_TH} --max ${MAXC:-4} $MCA $COMMON & CP=$! ;;
  B0XF) sleep 4; node $CTL --mode hint --shard --shard-spare ${SHARD_TH:+--shard-th $SHARD_TH} ${SHARD_SAT:+--shard-sat $SHARD_SAT} ${SHARD_PRESYNC:+--shard-presync $SHARD_PRESYNC} --max ${MAXC:-4} $MCA $COMMON & CP=$! ;;
  # B0XM (thêm 2026-11-10): như B0XF nhưng không đọc khai báo; dự báo bằng mô hình học máy ML_MODEL (tools/ml-train.js).
  B0XM) sleep 4; node $CTL --mode history --ml ${ML_MODEL:?mô hình} --shard --shard-spare ${SHARD_SAT:+--shard-sat $SHARD_SAT} --max ${MAXC:-4} $MCA $COMMON & CP=$! ;;
  B0H) node $CTL --mode history --max ${MAXC:-4} $COMMON & CP=$! ;;
  B0s) echo "profile $PROFILE" >> "$DIR/setup.log"; node $CTL --mode seasonal --profile ${PROFILE:?hồ sơ} --max ${MAXC:-4} $COMMON & CP=$! ;;
  B0c) node $CTL --mode cron $CRON --cron-set "mono=${CRON_MONO:-4}" ${CRON_SHIFT:+--cron-shift $CRON_SHIFT} --max ${MAXC:-4} $COMMON & CP=$! ;;
  P|Pq) sleep 4; node $CTL --mode hint $MCA $COMMON & CP=$! ;;
  PM) sleep 4; node $CTL --mode hint --misread $MCA $COMMON & CP=$! ;;
esac
LG=$D/deploy/loadgen/onem2m-loadgen.js; pids=()
for i in $(seq 0 $((TENANTS-1))); do
  U=ue-t$i; [ "$i" -ge 4 ] && U=ue-x$i
  PID=$(sudo docker inspect -f '{{.State.Pid}}' $U)
  IP=$(sudo nsenter -t "$PID" -n ip -4 -o addr show uesimtun0 2>/dev/null | awk '{print $4}' | cut -d/ -f1)
  [ -n "$IP" ] || { echo "LỖI: $U chưa gắn vào mạng 5G"; exit 1; }
  sudo nsenter -t "$PID" -n ip route replace 192.168.250.0/24 dev uesimtun0
  # Kiểm UE tới được CSE trước khi chạy (thêm 2026-11-09: ue-t1 từng có IP mà không tới CSE, tenant đó không gửi tải)
  rc=$(sudo nsenter -t "$PID" -n curl -s -m 3 -o /dev/null -w "%{http_code}" --interface uesimtun0 http://192.168.250.1:30083/cse-in -H "X-M2M-Origin: CAdmin" -H "X-M2M-RI: r" -H "X-M2M-RVI: 3" -H "Accept: application/json" || true)
  [ "$rc" = 200 ] || { echo "LỖI: $U chưa gắn vào mạng 5G (không tới CSE, HTTP $rc)"; exit 1; }
  X="--t0 $T0 --size $SIZE"
  if [ "$CFG" = B0X ] || [ "$CFG" = B0XF ] || [ "$CFG" = B0XM ]; then P=$((31100+i)); X="$X --ports reg=$P,sub=$P,dmr=$P,dmg=$P,misc=$P"; fi
  case $SC in
    S1) X="$X --burst 10:2:15 --announce" ;;
    S2) X="$X --window $WIN:10 --subs 3 --announce" ;;
    S3) X="$X --window $WIN:${BURST:-25} --announce" ;;
    L1) X="$X --burst 60:10:10 --announce" ;;
    S4a) X="$X --window $WIN:25"; [ $i -ne 3 ] && X="$X --announce" ;;
    S4b) X="$X --window $WIN:25 --announce --hint-shift 5" ;;
    N1) if [ $i = 0 ]; then X="$X --subs 40 --window 10:$DUR:3 --announce"; else X="$X --window $WIN:10 --announce"; fi ;;
  esac
  [ -n "${DSI_SCALE:-}" ] && X="$X --dsi-scale $DSI_SCALE"
  [ -n "${LIAR:-}" ] && [ $i = 0 ] && X="$X --dsi-scale ${LIAR_K:-4}"
  # REPLAY (thêm 2026-11-10): thư mục có t<i>.json (thời điểm gửi CIN của tenant i) và decl.txt (tốc độ khai báo của từng tenant, mỗi dòng một số);
  # bỏ vòng Poisson của CIN; khai báo một cửa sổ cả lần chạy với tốc độ trung bình (đợt tăng của vết không được khai).
  if [ -n "${REPLAY:-}" ]; then X="$X --rates CIN=0,RET=1.2,REG=0.5,DIS=0.1 --replay $REPLAY/t$i.json --decl-rate $(sed -n "$((i+1))p" $REPLAY/decl.txt)"; fi
  [ -n "${LATE_SUBS:-}" ] && X="$X --late-subs $LATE_SUBS"
  sudo nsenter -t "$PID" -n node "$LG" --host 192.168.250.1 --tenant t$i --bind "$IP" --dur "$DUR" --rates CIN=3,RET=1.2,REG=0.5,DIS=0.1 $X --out "$DIR/t$i.csv" 2>>"$DIR/setup.log" &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p" || true; done
if grep -q "setup AE 0" "$DIR/setup.log"; then echo "LỖI: có tenant chưa gắn (setup AE 0)"; exit 1; fi
[ -n "$CP" ] && wait "$CP" || true
if [ "$CFG" = B0X ] || [ "$CFG" = B0XF ] || [ "$CFG" = B0XM ]; then kubectl -n onem2m get pod cse-shard-b cse-shard-s -o wide >> "$DIR/setup.log" 2>&1 || true; kubectl -n onem2m delete pod cse-shard-b cse-shard-s --ignore-not-found --wait=false >/dev/null 2>&1 || true; fi
[ -n "$SP" ] && kill $SP 2>/dev/null || true
for r in $ROLES; do echo "{\"role\":\"$r\",\"m\":$(curl -s "$(csfurl $r)/metrics" || echo null)}"; done > "$DIR/metrics.jsonl"
kubectl -n onem2m get pods -o custom-columns=N:.metadata.name,NODE:.spec.nodeName,CPU:.status.containerStatuses[0].resources.limits.cpu > "$DIR/pods-end.txt" 2>&1 || true
node $D/deploy/loadgen/analyze.js --from 15 --to "$DUR" "$DIR"/t*.csv > "$DIR/summary.txt" 2>&1 || true
tail -3 "$DIR/setup.log"
