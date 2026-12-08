# R14 independent verification of the rc2 candidate: gazebo_web_viewer

Independent Claude verification of the rc2 candidate against the Isaac repos themselves (isaac, omniverse_web_viewer, isaac_physics_test). This file holds the part of the verdict about this repo plus the cross-repo summary. Evidence: [`evidence/r14-claude/`](evidence/r14-claude/).

## gazebo_web_viewer (rc2 = 1d594ee)

| Check | Result | Evidence |
|---|---|---|
| Published `0.1.0-rc2` pulled by the sim default flow | PASS, digest `sha256:705cca7a…`, label revision 1d594ee | `rc2-image.json` |
| Framing fix (#13, d525d22) in rc2 | PASS (ancestor of the tag); pendulum swing clearly visible | `pendulum-screenshot.png` |
| Live rate with hardware WebGL | rAF 60.0/s, WS 58.3/s, distinct canvas renders 56.8/s, lossless changed 55.2/s, mpdecimate 53.5/s | `pendulum-analysis.json`, `pendulum-timeline.png` |
| Release-gate clip (#14, claimed 40.7 distinct/s) | reproduced; 30–50 mpdecimate per 0.5 s bin, no zero bin. Verdict: lossy encode + mpdecimate threshold on a small motion that is slow at the turning points, not dropped frames | `pr14-live-picture-clip-bins.json` |
| Real-producer release gate | FIXED (source read): `chromium-e2e` runs `script/ci/e2e.sh --require-live-picture` against a real `gz sim` + gz-launch WebsocketServer producer (`test/e2e/producer.sh`) and asserts motion; `publish-image` needs `chromium-e2e`. The CI producer is the repo's own test image, not the gazebo stream image, and no picture artifact is uploaded (omniverse_web_viewer uploads and checks one in `require-picture-evidence`) | `.github/workflows/main.yaml` |
| Status transitions | PRESENT: `test/e2e/mock.mjs` asserts stalled → ended | source read |
| Tag-shape check, changed-scope selection, release-blocked report | STILL OPEN | workflow |
| Final `v0.1.0` | not cut (tags `v0.1.0-rc1`, `v0.1.0-rc2`) | `git tag` |

![pendulum](evidence/r14-claude/pendulum-screenshot.png)

![pendulum timeline](evidence/r14-claude/pendulum-timeline.png)

[`pendulum-r14.mp4`](evidence/r14-claude/pendulum-r14.mp4) is a lossy H.264 (yuv420p) viewing copy. The 55.2 exact changes/s and 53.5 mpdecimate frames/s in [`pendulum-analysis.json`](evidence/r14-claude/pendulum-analysis.json) come from the original lossless x11grab capture, which is absent from this checkout. Running the clip analysis on the viewing copy gives 59.9 exact changes/s and 53.8 mpdecimate frames/s.

### Rerun the pendulum measurements

Use a running Gazebo pendulum stream served by the rc2 viewer. In the simulator checkout, set `GZ_WORLD=/opt/gazebo/example/worlds/pendulum.sdf` in `.env.local`, run `just docker run -t stream -d`, then run `just docker exec -t stream gz-up stream`. The example below uses the default viewer URL. Use Node.js and npm, Playwright Chromium with its Linux system dependencies, Python 3, and FFmpeg with `x11grab`, `libx264rgb` and `ffprobe` available. Run on a host with hardware GL available to Chromium (the original run used `/dev/dri`) and a dedicated 800×600 X11 display. For example, start `Xvfb :99 -screen 0 800x600x24` in another terminal and set `DISPLAY=:99`. Check the probe's reported renderer for hardware acceleration.

From the viewer checkout root, run the following in Bash. [`probe.mjs`](evidence/r14-claude/probe.mjs) takes `<url> <outDir> <label> [seconds] [warm]`. Both durations are in seconds and default to 10 and 12, respectively. The probe writes the ready marker when sampling starts, then writes the raw JSON after sampling ends.

```bash
npm ci
npx playwright install chromium
export DISPLAY=:99
evidence=doc/verification/evidence/r14-claude
out=$(mktemp -d)
node "$evidence/probe.mjs" http://127.0.0.1:5173/ "$out" pendulum 10 12 &
probe_pid=$!
while [ ! -f "$out/pendulum-ready" ] && kill -0 "$probe_pid" 2>/dev/null; do
  sleep 0.05
done
if [ -f "$out/pendulum-ready" ]; then
  date +%s%3N > "$out/pendulum-grab-start"
  ffmpeg -f x11grab -framerate 60 -video_size 800x600 -i "$DISPLAY" \
    -t 10 -c:v libx264rgb -qp 0 -preset ultrafast -r 60 "$out/pendulum-lossless.mkv"
fi
wait "$probe_pid"
```

[`analyze.py`](evidence/r14-claude/analyze.py) takes `<raw.json> <video> <grab_start_ms> <label> [windows-json]`. The capture-start argument is the Unix epoch time in milliseconds recorded immediately before launching FFmpeg. The script uses it to align the 60 fps capture with the probe clock. Pass the optional windows as one JSON argument containing `[name, start, end]` rows in seconds relative to probe start. Without it, the script uses one window ending at the last canvas sample. This command measures a fresh run in the same windows as the published analysis.

```bash
python3 "$evidence/analyze.py" "$out/pendulum-raw.json" "$out/pendulum-lossless.mkv" \
  "$(cat "$out/pendulum-grab-start")" pendulum '[["0-5s",0,5],["5-10s",5,10],["all",0,10]]' \
  > "$out/pendulum-analysis.json"
```

[`clipbins.py`](evidence/r14-claude/clipbins.py) takes `<video>` (a 60 fps clip) and writes video-only rates in 0.5 s bins. It can also be used on the downloaded #14 release-gate clip by passing its local path.

```bash
python3 "$evidence/clipbins.py" "$evidence/pendulum-r14.mp4" > "$out/pendulum-viewing-copy-bins.json"
```

The timeline plots browser and WebSocket measurements in 0.5 s bins. Its original [raw probe JSON](evidence/r14-claude/pendulum-raw.json) and [plotted data](evidence/r14-claude/pendulum-timeline.json) are included. [`timelinebins.py`](evidence/r14-claude/timelinebins.py) takes `<raw.json> <seconds>` and reproduces the plotted data using the canvas sample timestamps and counting hash changes within each bin.

```bash
python3 "$evidence/timelinebins.py" "$evidence/pendulum-raw.json" 10 > "$out/pendulum-timeline.json"
diff -u "$evidence/pendulum-timeline.json" "$out/pendulum-timeline.json"
```

## Cross-repo summary (R14, Claude verifier)

Reference: `isaac` @ fd987ab, `omniverse_web_viewer` @ 364b39a, `isaac_physics_test` @ 9c08bed (main, includes the shared difference record).
Targets (main at the time of the check): gazebo @ f7f9055, mujoco @ 334778f, gazebo_web_viewer @ 1d594ee (= tag `v0.1.0-rc2`), mujoco_web_viewer @ 2d1aee5 (= tag `v0.1.0-rc2`), gazebo_physics_test @ f2b1f7c, mujoco_physics_test @ 8ccfb92.
Hosts: core.cyc-nuc-001 (Gazebo), core.cyc-nuc-002 (MuJoCo). Browser: Playwright Chromium, headed on Xvfb, hardware WebGL through `/dev/dri` (plus a SwiftShader lane on MuJoCo). PRESENT/FIXED means I ran it on a NUC unless marked "source read". False PASS is treated as worse than false FAIL.

| Area | gazebo | mujoco | Verdict |
|---|---|---|---|
| Default flow, no viewer override (rc2 removed first, real pull) | PASS: digest `sha256:705cca7a…` (label rev 1d594ee) | PASS: digest `sha256:46232ddd…` (label rev 2d1aee5) | `just docker run -t stream -d`, up, browser motion, warehouse_pushback driven by `/cmd_vel`, `just docker stop` leaves nothing |
| Viewer pull failure | FIXED: rc 1, both images named, no container left | FIXED: rc 1, stream stopped (Exited 143); the stopped container stays until `just docker stop` | |
| Pendulum framing | FIXED: swing clearly visible | FIXED | |
| warehouse_pushback driven by `/cmd_vel` | FIXED: robot y −1.150 → −0.080 m, pallet_0 +0.140 m | FIXED: robot 2.847 m, floor pallet x 1.45 → 3.425 m; requires `MJ_IO_PLUGIN=mjviz.ros:setup_ros`, documented only in `example/README.md` | |
| Physics re-run (A-212, B-218, D1, load, planar `/cmd_vel`, C-221 artic) | PASS, measurement blocks bit-identical to committed | PASS, identical apart from timestamps | B-218 carried/failed brackets sit below √(2μgL) = 2.078 / 3.285 m/s: Gazebo [1.974, 2.026] and [3.039, 3.121] (2.5–7.5 % low), MuJoCo [1.922, 1.974] and [3.039, 3.121] (5–7.5 % low); both pass only on the 10 % tolerance |
| `record_demo` 60 fps | FIXED: 60/1, every frame distinct | FIXED; REPRODUCE §3 `--video` commands fail without `imageio_ffmpeg` in the image | |
| Low distinct-fps clips | static/slow scene + mpdecimate threshold, **not dropped frames** | same, with hardware WebGL; **SwiftShader does drop frames** (31–42 rAF/s vs 58 states/s) | see "Low distinct-frame clips" below |
| SIM_DIFFERENCES.md | byte-identical in all three repos (sha256 `e61300ee…`), 101 pinned links resolve | | **incomplete/inaccurate**: D1 rows mis-aligned, MuJoCo planar `/cmd_vel` missing, uncovered Isaac items absent, sync check not enforced |
| Process (36 PRs since R11) | all linked to an issue, noreply author/committer, 0 added code comments | same | mujoco_physics_test #64 (C-221 artic) has no result video |

### Low distinct-frame clips: verdict with source-level evidence

Method (both engines): a Playwright init script runs before page scripts, forces `preserveDrawingBuffer`, hashes a downsampled canvas readback inside every `requestAnimationFrame` callback and logs rAF timestamps; it wraps `WebSocket` and counts messages whose pose/qpos payload changed (Gazebo: protobuf header removed before hashing). In parallel x11grab records lossless 60 fps; exact per-frame `framemd5` and `mpdecimate` are binned per window.

Gazebo warehouse_pushback, README drive (live, rc2):

| Window | rAF/s | WS msgs/s | pose changes/s | distinct canvas/s | lossless changed/s | mpdecimate/s |
|---|---:|---:|---:|---:|---:|---:|
| idle before command | 60 | 54 | 0 | 0 | 0 | 0–2 |
| driving | 54–62 | 44–56 | 40–54 | 34–52 | 40–54 | 28–46 |
| pushing pallets | 60 | 48–58 | 44–56 | 0–8 (half-res) | 24–46 | 0 |
| idle after zero Twist | 60 | ~54 | 0 | 0 | 0 | 0 |
| whole clip | 59.6 | 53.4 | 24.1 | 8.9 | 19.1 | 6.1 |

MuJoCo warehouse_pushback, hardware WebGL:

| Window | rAF/s | WS msgs/s | distinct canvas/s | lossless distinct/s | mpdecimate/s |
|---|---:|---:|---:|---:|---:|
| idle start | 59.9 | 58.3 | 0.0 | 0.7 | 0.4 |
| driving | 60.0 | 58.4 | 58.0 | 58.2 | 43.8 |
| idle end | 59.9 | 58.5 | 0.4 | 0.0 | 0.0 |
| whole clip | 59.9 | 58.4 | 18.0 | 18.0 | 13.5 |

- **warehouse_pushback, Gazebo 11.0 and MuJoCo 17.3 distinct/s: static scene, not dropped frames.** The published clips binned per 0.5–1 s show 0 before the command, 34–60 while driving and 0 after the stop (gazebo #32: 0 for 2 s, 12/60/56/56/34, then 0 for 5.5 s; mujoco #33 per second 1, 0, 18, 36, 36, 37, 18). In the live runs the canvas changes at the source state rate whenever the state changes. In Gazebo the pallet push itself is a few pixels at the default camera distance, so `mpdecimate` drops it (0/s) while exact hashes still change 24–46/s.
- **Viewer release-gate clips (gazebo_web_viewer #14 40.7/s, mujoco_web_viewer #12 16.2/s): mpdecimate threshold artifact on a small or decaying pendulum swing.** Live with the same rc2 images: Gazebo 56.8 distinct canvas renders/s (WS 58.3/s, rAF 60.0/s, lossless 55.2/s); MuJoCo canvas changes 57–58/s throughout while the mean per-pixel change falls from 0.214 to 0.027 and mpdecimate falls from 45.4 to 11.4/s. All 360 frames of the mujoco #12 clip are exactly distinct.
- The renderer ceiling is the WebSocket state rate (about 54–58/s), not 60.
- **Dropped frames do occur with software WebGL**: MuJoCo with SwiftShader managed 42 rAF/s without the probe (31–36 with it) against 58 states/s. The mujoco #33 evidence was recorded on llvmpipe.
- Physics law clips: every frame is distinct because the on-screen telemetry text changes every frame, so the distinct-frame metric cannot detect a frozen scene there. Measure on a crop without the HUD.

### SIM_DIFFERENCES.md (shared record) state

- Merged in all three repos (gazebo_physics_test #69–#71, mujoco_physics_test #69–#71, isaac_physics_test #43–#45); byte-identical (sha256 `e61300eeef218fc3bd5a86b9794550424b4a6231b6dbe66706d8b3a82c3d31e2`); README and COMPARISON link the three copies; all 101 pinned evidence links resolve; `tools/check_sim_differences.py` passes in all three.
- **Not enforced:** the peer comparison step runs with `continue-on-error: true`, and the `sim-differences-sync` job is not in `ci-rollup` `needs` in any of the three repos. A diverging copy merges green.
- **D1 rows compare different cases.** Rows are matched by index, but Gazebo's `D1.json` interleaves noFF/FF per stiffness while MuJoCo lists the four noFF cases first. `control_lag_1` therefore puts Gazebo 10 kN/m FF (1.4e−12, law "< 0.08") next to MuJoCo 100 kN/m noFF (2.53) and Isaac 100 kN/m (2.40). Rows `control_lag_1..6`, `backoff_1..6` and `cube_travel_1..6` are not cross-engine comparisons. Fix: key rows by (stiffness, lane).
- **MuJoCo planar `/cmd_vel` is missing.** The record pins MuJoCo c973e30, before mujoco_physics_test #65 merged the ROS lane inside `exp_planar_drive.py`. The `planar-cmd-vel` row shows MuJoCo N/A, and no MuJoCo result file exists for it to cite.
- **Isaac items with no counterpart are not recorded at all**: `verify_decomp_pocket`, `verify_real_pallet_insertion`, `verify_pallet_entry_map`, `verify_real_asset_collision`, `verify_collision_import`, `verify_import_fidelity`, `verify_urdf_mesh_collision_path`, `velocity_test.py` (Model B wheel), `exp_modela_usd_stability.py`, the OpenBase `cmd_vel_planar_*` scripts as a dynamic-contact lane, and warehouse_pushback. Each needs a row saying "no counterpart" with the reason.

**Re-read after the check (current main, gazebo_physics_test cea6e90, mujoco_physics_test a5496fa, isaac_physics_test 64f540e):** the record was updated while this verification ran (R15B/R16 PRs). The three copies are again byte-identical (sha256 `78710a2711e26beede43737d8f944bf86d17eb7c03fbf01c9c0cadc9350789a3`); `sim-differences-sync` is now in `ci-rollup` `needs` in all three repos (enforced); the `planar-cmd-vel` row now carries MuJoCo PASS from a MuJoCo ROS trace (e2b94c3). Still open on current main: the D1 rows remain index-matched (`control_lag_1` still compares Gazebo FF 1.4e−12 with MuJoCo/Isaac noFF), and the uncovered Isaac items above still have no rows.

### Safety finding: default ROS/Gazebo isolation

On both NUCs, `/cmd_vel` traffic crossed between unrelated stacks on the shared subnet. On core.cyc-nuc-001 the warehouse robot had already been driven (y = −0.086 m, pallet_0 at 0.634 m) before I published anything; on core.cyc-nuc-002 a foreign `ros_gz_bridge` subscriber appeared on `/cmd_vel`, so my first 6 s publish on domain 0 probably reached another machine's Gazebo robot. Source: both sims run the container on the host network (`setup.toml` `[network] mode = "host"`, gazebo line 133, mujoco line 35), and no file in either repo sets a default `ROS_DOMAIN_ID`, `ROS_AUTOMATIC_DISCOVERY_RANGE` or `GZ_PARTITION` (in the running stream containers they were unset/0, SUBNET and unset). gazebo `README.md:51` asks for a distinct partition and domain only for multiple instances; the mujoco ROS example uses a fixed `ROS_DOMAIN_ID=37`. `checkout_identity.sh isolate` only isolates image and project names. Any warehouse evidence recorded on this shared network around the same time (including other verifiers' runs) may have been driven by a foreign publisher and should be cross-checked. After setting a private domain and partition no foreign motion appeared. Fix: have `isolate` write a unique `ROS_DOMAIN_ID`/`GZ_PARTITION` (or `ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST`) into `.env.local`, and say so in the quick start and in the example drive commands.

### R11 gaps, re-checked

| # | R11 gap | Status | Evidence |
|---|---|---|---|
| 1 | Default viewer pin not published | FIXED (rc2; final `v0.1.0` still not cut) | default-flow runs |
| 2 | Failed viewer pull leaves the sim running | FIXED | rollback logs |
| 3 | GPU/WebGL and host `curl` undocumented | FIXED (gazebo README 88–90, mujoco README 10–12) | source read |
| 4 | Pendulum motion barely visible | FIXED | pendulum clips |
| 5 | Warehouse robot not drivable / 24 fps clips | FIXED (MuJoCo needs the IO-plugin line) | warehouse clips |
| 6 | `record_demo` and #45/#47 clips not 60 fps | FIXED | physics video table |
| 7 | MuJoCo experiment ImportError | FIXED; REPRODUCE §3 `--video` still fails (`imageio_ffmpeg`) | mujoco physics logs |
| 8 | Planar chassis without ROS `/cmd_vel` | PARTIAL: Gazebo body hangs 25 mm above the ground with gravity off (no contact); MuJoCo publishes and subscribes in one process on a P-P-R chain with floor collision off. Isaac drops OpenBase onto the ground and is driven by an external 10 Hz publisher | source read + re-run |
| 9 | C-221 artic never run | FIXED (Gazebo informational, MuJoCo PASS, Isaac ERROR) | re-run |
| 10 | Frame lacks `physics_step`/`stamp_estimated` | MuJoCo FIXED; Gazebo PARTIAL: fields exist, but sensor frames always carry `physics_step=None`, no in-repo loop passes a step, and untimed readers without a step are accepted (Isaac raises, `output_hub.py:142-143`) | source read |
| 11 | Viewer release not gated on a real producer | FIXED: gazebo `chromium-e2e --require-live-picture` with real `gz sim` producer gates `publish-image`; mujoco builds a real stream image, but pinned to mujoco 065da2a (parity-r2), not current main | source read |
| 12 | `script/test`, pre-push, scope groups, GUI runtime test, upstream tracking bot, release-tree check, UID matrix, linters, CONTRIBUTING/PR template/dependabot | STILL OPEN (out of R12 scope) | source read |
| 13 | Docs: differences from official image, stopping a driver, cache table, physics ADRs/CONTEXT | STILL OPEN | source read |
| 14 | Docker `base` UID-probe stage | STILL OPEN | Dockerfile |
| 15 | Viewer tag-shape check, changed-scope selection, release-blocked report | STILL OPEN | workflows |
| 16 | Viewer status-transition e2e | PRESENT (gazebo `mock.mjs` stalled→ended, mujoco `scene.mjs` stalled) | source read |
| 17 | mujoco_web_viewer arm64 runtime | PRESENT, and already present at R11 (f16d2ce): the R11 Claude claim was a false FAIL | workflow |
| 18 | Collision approximation / fork insertion experiments | STILL OPEN (asset layer, out of scope) | — |
| 19 | A-212/D1 time series in result JSON; load `payload_gap` metric; experiments in CI; mujoco integration tests; Model B wheel | STILL OPEN | result JSON, ci.yaml |
| 20 | Codex: Isaac B-218 pitch, aligned D1 traces, timed planar trajectory | STILL OPEN (no new Isaac runs) | isaac_physics_test |
| 21 | Process: PRs without issue, non-60 fps screen PRs | FIXED for all PRs since R11, except mujoco_physics_test #64 without video | PR audit |
| 22 | Codex: host override, two isolated instances and stop in the published-image integration job | STILL OPEN: `stream_visual_e2e.sh` runs one instance with the pinned image | source read |
| 23 | Codex: per-example canvas/state checks in CI (camera_bot, warehouse actuation) | STILL OPEN: CI visual e2e uses the pendulum only; warehouse actuation checked only in PR evidence and here | source read |
| 24 | Codex: D1-viz media paired with simulation timestamps | PARTIAL: law clips now render one frame per 1/60 s of simulated time with an on-screen sim-time HUD; no separate timestamp track | physics clips |
| 25 | Claude: MuJoCo D1 back-off at k = 1e7 noise-dominated | STILL OPEN: contact back-off 0.000607 mm vs predicted 0.000499 mm (+22 %), passes via the absolute allowance | MuJoCo `D1.json` |
| 26 | Claude: PR #52 cites Harmonic "8.15.0" | not a repo defect; repo docs and results say gz-sim 8.11.0 (re-run: 8.11.0 / gz-physics 7.6.0) | result JSON |
| 27 | Claude: MuJoCo viewer checker floor texture and one 404 per page load | STILL OPEN: no viewer code change since R11 except the release gate (no builtin-texture support in `apps/`/`packages/`); not re-checked visually | git log, source read |

No gap was found REGRESSED.

Ranked open items (fix first at the top)
1. Default ROS/Gazebo isolation (cross-host `/cmd_vel` leakage) in both sims.
2. SIM_DIFFERENCES: re-key D1 rows, add the MuJoCo planar `/cmd_vel` result, add "no counterpart" rows, make the sync job required.
3. Planar `/cmd_vel` lanes in contact with the ground and driven by an external publisher, like Isaac.
4. Gazebo `Frame.physics_step` filled from the simulation iteration.
5. MuJoCo: document `MJ_IO_PLUGIN=mjviz.ros:setup_ros` in the top-level README; ship `imageio_ffmpeg` (or document the venv) for REPRODUCE §3.
6. Gazebo warehouse_pushback default camera framing (the push is a few pixels).
7. mujoco_web_viewer real-producer gate pinned to an old simulator commit.
8. The CI/hygiene/docs parity items (#12–#15, #19).
