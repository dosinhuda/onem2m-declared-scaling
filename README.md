# Declaration-driven tenant sharding for a oneM2M CSE

Testbed scripts, controller, measurement data and analysis for the manuscript "Knowing the Load Before It Arrives: Declaration-Driven Tenant Sharding for a oneM2M Common Services Entity" (Do Sinh, ver 4.2). Version 4.2 was submitted to the Journal of Telecommunications and Information Technology on 11 December 2026 (submission 3248).

A oneM2M application entity (AE) can declare its future traffic with activityPatternElements (schedules and dataSizeIndicator) and with the subscriptions on its containers. The controller reads these declarations and turns them into processor demand. Before a declared burst it starts a second CSE instance B on its own dedicated core, warms it, copies the records of half of the tenants and moves their Kubernetes Services. A spare instance S (Burstable, warmed once) takes these tenants when instance A saturates before the move. This configuration is called B0XF in the manuscript.

## Layout

| Path | Content |
|---|---|
| `deploy/csf-cse/` | oneM2M CSE in Node.js (`ROLE=mono` for the monolithic CSE used here), with `/export`, `/import`, `/release` and `/claim` for tenant sharding; manifest generators `csf-cse.sh`, `csf-cse8.sh` |
| `deploy/loadgen/` | oneM2M HTTP load generator with declared windows, `--replay` of recorded CIN times and `--decl-rate`; CSV analyzer |
| `deploy/controller/p1v2-controller.js` | Controller: modes hint, history (Holt), seasonal and cron; `--shard` (B0X), `--shard-spare` (B0XF), `--spare-idle`, `--ml` (B0XM, learned forecaster) |
| `deploy/p1/run-p1v2.sh` | One run of 180s; the configuration is chosen with `CFG` (B0, B0n, B0b, B0P, B0H, B0s, B0c, B0X, B0XF, B0XM) and the burst with `SC`, `WIN`, `BURST` |
| `deploy/p1/p1v2-chain*.sh` | Series of runs, one script per measurement phase; `p1v2-chain22.sh` and `p1v2-chain22i.sh` are the last ones |
| `deploy/p1/shard-svc.sh` | One Service per tenant, used to move tenants between instances |
| `deploy/p1/shard-bench.*`, `m19-shard-timing.js` | Copy-time benchmark and timing of each move from the controller log |
| `deploy/p1/e6m.sh`, `aegen.js` | Cost of reading declarations for 50 to 1000 AEs created from node 3 |
| `deploy/p1/hx-noisy*.yaml` | Neighbour pod with 28 spinning threads on node 2 |
| `deploy/p1/trace-intel.js`, `trace-intel-0316/` | Replay workload built from the Intel Lab Data (see below) |
| `deploy/p1/ml-train.js`, `ml-model-*.json` | Training of the forecaster used by B0XM and the two trained models |
| `deploy/aggregate-p1v2.js`, `cgstat-p1v2.js` | Aggregation of runs (late requests, percentiles, reserved core-seconds, bootstrap intervals) and cgroup sampling (cpu.stat, cpu.pressure) |
| `deploy/onramp/` | Aether OnRamp inventory, variables and changes used on the testbed |
| `results/aggregate-p1v2-*.json` | Aggregates per phase and cell |
| `results/N22/` | Aggregates, move timing and reserved capacity of phases N22 and N22I |
| `results/E6M/`, `results/cgstat-p1v2-*.jsonl`, `results/bench-shard-*` | Reading cost, cgroup samples, copy-time benchmark |
| `results/fig-p1v3/`, `results/figdata-p1v3.json` | Figures 1 to 6 (SVG and PNG) and the data behind them |
| `tools/` | Figure generator `p1v3-charts.js`, SVG to PNG converter (macOS JXA), reserved-capacity and cgroup-window scripts |
| `data/*.tar.gz` | Raw runs, one archive per phase prefix; `SHA256SUMS` lists their checksums |

## Raw data

Each archive holds one directory per run. A run directory contains one CSV per tenant (`t<i>.csv`: send time, operation, tenant, latency in ms, status), the controller log `ctrl.jsonl`, cgroup samples `cgstat.jsonl`, CSE metrics, pod placement and the summary. `npm run unpack` extracts every archive into `data/raw/`. Account names and home paths of the lab machines were replaced by `<user>`.

| Archive prefix | Phase | Section of ver 4.2 |
|---|---|---|
| `VC`, `VW30` | Fixed limit, no limit, cpu.max.burst and in-place resize on node 1 | 6.1, 6.2 |
| `R2C`, `R2W30`, `H2C`, `H2W30`, `R3C`, `R3W30`, `H3C`, `H3W30` | Node 2 without and with the neighbour (R and H) | 6.3 |
| `R4*`, `H4*` | One and two dedicated cores | 6.4 |
| `R5*`, `H5*` | B0X, sharding without spare | 6.4 |
| `R6*`, `H6*` | B0 with a quota of one core on node 2 | 6.4 |
| `F20C`, `F20W30`, `F20HC`, `F20HW30` | B0XF in the four cells (MX16 and wrong declarations of B0XF are in `MX16`, `DW05`, `DW025`, `DL5`) | 6.4 to 6.6 |
| `MX16`, `DW05`, `DW025`, `DL5`, `BENCH` | Shifted windows, wrong declarations, copy-time benchmark | 6.5, 6.6, 6.10 |
| `MR16`, `MRfix` | Shifted windows on node 1 (B0P, B0s, B0c, B0H) | 6.5 |
| `N22A`, `N22I` | Cause of the cold cell (B0XF without copy, B0X with idle spare) | 6.4 |
| `N22S05`, `N22S09`, `N22L05`, `N22L15` | Trigger and lead-time sweep | 6.7 |
| `N22O2`, `N22O4`, `N22NB` | Inflated declarations and a dishonest tenant | 6.8 |
| `N22M` (and `MX16-B0XM-*` in `MX16`) | Learned forecaster B0XM | 6.5 |
| `TR` | Replay of the Intel Lab Data | 6.9 |
| `E6M`, `_e6m`, `E7fix` | Cost of reading declarations | 6.11 |
| `ES`, `WS3`, `WK30`, `WK40`, `WT30`, `WTC`, `WB50` | 8 and 16 tenants, warm bursts, breaking point | 6.1, 7 |
| `S1` to `S4b`, `S3fix`, `N1`, `NF`, `E4`, `E5`, `E5M`, `E7`, `MR`, `SMK*`, `_smoke`, `_dbg`, `_toplevel-logs` | Earlier rounds with a split CSE and test runs, kept for completeness | not used |

## Testbed

Three machines, each with one Intel Xeon E5-2680 v4 (14 cores, 28 threads) and 31GiB of memory, form one Kubernetes cluster (RKE2 v1.36.4). Node 1 runs SD-Core with UERANSIM, 16 UEs (one per tenant), the load generators and the controller. Node 2 runs the CSE. For dedicated cores, the kubelet of node 2 uses the static CPU manager policy with CPUs 0 and 14 reserved. Node 3 creates synthetic AEs for the reading-cost runs. The scripts need Node.js 12 or later and expect this repository at `~/csf-testbed`.

1. Install SD-Core and UERANSIM with Aether OnRamp, using `deploy/onramp/` as a reference. Replace `<user>` in `hosts.ini`.
2. Start the UEs with `deploy/ue-restart.sh` and `deploy/ue-extra.sh up 16`. Node 2 needs a route to the UE subnet through node 1.
3. One run: `CFG=B0XF SC=S3 TENANTS=16 WIN=15:45 CPU_GUAR=1 CPU_MONO=1 LEAD=10 SHARD_SAT=0.7 PLACE=cse-mono=node2 ./deploy/p1/run-p1v2.sh test-run`.
4. Aggregate runs with a common prefix: `node deploy/aggregate-p1v2.js results-p1v2 <prefix>`.

## Intel Lab Data

The replay workload in `deploy/p1/trace-intel-0316/` was derived from the Intel Lab Data (http://db.csail.mit.edu/labdata/labdata.html), collected by Peter Bodik, Wei Hong, Carlos Guestrin, Sam Madden, Mark Paskin and Romain Thibaux in the Intel Berkeley Research lab in 2004. The original file is not included; `trace-intel.js` rebuilds the workload from it. The authors of the data grant permission to use or reproduce it and ask that published work acknowledge their efforts.

## Main results (ver 4.2, node 2, 16 tenants, late notifications during the burst)

| Cell | B0XF | In-place resize (B0P) | One core, quota (B0) |
|---|---|---|---|
| Cold burst, 25-fold | 0.40% | 0.18% | 8.76% |
| Cold burst beside a busy neighbour | 1.37% | 19.61% | 83.05% |
| Warm burst, 30-fold, beside a busy neighbour | 0.28% | 79.71% | 86.47% |
| Declaration 5s late, lead time 15s | 0.22% | 3.04% | not run |
| Reserved core-seconds per run of 180s | 246 to 248 | 272 to 290 | 180 |

## Known limitations

Three machines and 16 tenants; a CSE written for the experiments; synthetic workloads except one replayed sensor trace, whose declarations the testbed computed. Contents of 16 bytes. Runs of 180s with the CSE restarted before each run.

## License

Copyright (C) 2026 Do Sinh

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. <!-- qtv:bo-qua -->

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License in [LICENSE](LICENSE) for more details. <!-- qtv:bo-qua -->

SPDX-License-Identifier: AGPL-3.0-or-later

The following files come from other projects and stay under the license of those projects, not the AGPL. The license texts are in [LICENSES](LICENSES).

- `deploy/onramp/hosts.ini`: modified from hosts.ini of Aether OnRamp, Apache License 2.0
- `deploy/onramp/onramp-changes.diff`: changes to Aether OnRamp, Apache License 2.0
- `deploy/onramp/ue-t0.yaml`: modified from deps/ueransim/config/custom-ue.yaml of Aether OnRamp, Apache License 2.0
- `deploy/onramp/vars-main.yml`: modified from vars/main.yml of Aether OnRamp, Apache License 2.0
