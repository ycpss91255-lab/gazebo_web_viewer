# R11 independent verification against the Isaac repos: Gazebo web viewer

> The Gazebo viewer timings below describe the audited revision. Since #41, the [viewer](../../README.md) retries up to five times at two-second intervals and stops with a persistent message when the fifth retry fails or 120 seconds elapse without startup or recovery, whichever happens first.

The reference for this check is the Isaac repos themselves (isaac, omniverse_web_viewer, isaac_physics_test), not the earlier parity spec. This file holds the part of the verdict about this repo plus the cross-repo summary. Evidence is in [`evidence/r11-claude/`](evidence/r11-claude/).

## Cross-repo summary (R11, Claude verifier)

Reference: `ycpss91255-lab/isaac` @ fd987abf, `omniverse_web_viewer` @ 364b39a, `isaac_physics_test` @ 30e8324.
Targets at the time of the check: gazebo @ a06b061, mujoco @ b5acbc6, gazebo_web_viewer @ 81ab61c, mujoco_web_viewer @ 5542927, gazebo_physics_test @ b0af414, mujoco_physics_test @ ec197b7.
Hosts: core.cyc-nuc-001 (Gazebo), core.cyc-nuc-002 (MuJoCo). PRESENT means I ran it on a NUC. CODE means the code exists but I only read it. False PASS is treated as worse than false FAIL.

| Area | gazebo | mujoco | Verdict |
|---|---|---|---|
| README default flow (`just docker run -t stream -d` with no override) | FAIL | FAIL | Both pin `<engine>_web_viewer:0.1.0`, which is not on GHCR. Only `0.1.0-rc1` exists. |
| README flow with `*_VIEWER_IMAGE=…:0.1.0-rc1` (run, up, browser motion, stop) | PARTIAL: run, up and stop pass. The pendulum renders, but its swing is only a few pixels in the default view. With a GPU browser: rAF 60 fps, ffprobe 60/1, mpdecimate 23 distinct fps. Software GL: 8–11 fps | PASS | MuJoCo with a GPU browser: WebSocket ~58 Hz, rAF 58 fps, 38 distinct fps by mpdecimate. Software GL gives 23 distinct fps. |
| Example scenes incl. warehouse_pushback in the browser | PARTIAL: warehouse_pushback loads (DiffDrive on /cmd_vel) but was not captured in the browser. camera_bot NOT RUN | renders, static | The MuJoCo push-back robot has no actuators. |
| Physics laws re-run (A-212, B-218, D1, planar, load) | PASS, bit-identical to the committed results | PASS, bit-identical | Recomputed from the raw series. B-218 brackets are 3.7–6.25 % below √(2μgL) and pass only on the 10 % tolerance. |
| Effect consistency with Isaac | B-218, load, D1 push: yes. A-212, D1 back-off, planar: partial. D1 lag at k=1e4: no | same | The planar item has no `/cmd_vel` input in either repo. |
| 60 fps real-time videos | #52 PASS. #45, #47, D1-viz and `record_demo.sh` FAIL | #51 PASS. #45 (2× slow motion, no label), #47 and `record_demo.sh` FAIL | |
| Process rules (sims #8+, viewers #6+, physics #11+) | 2 PRs with no issue; #11 video 7 distinct fps | 2 PRs with no issue; #11 video 3.6 distinct fps | Viewers: 3 PRs with no issue. gazebo_physics_test #53 is a roll-up from an unmerged preview. No added code comments anywhere. |

Ranked gaps across repos (fix first at the top)
1. **Publish viewer `v0.1.0` or pin `0.1.0-rc1` in both sims' `script/hooks/post/run.sh`.** Add a CI step that runs `docker manifest inspect` on the pinned tag. Also, MuJoCo leaves the stream container running when the viewer pull fails.
2. **Re-record the screen PRs that are not 60 fps** (gazebo #11, mujoco #11, viewer evidence PRs, physics #45 and #47 in both repos). Make `record_demo.sh` in both physics repos produce 60 fps and fail when ffprobe ≠ 60/1.
3. **The planar chassis does not match Isaac's capability.** Add a live ROS 2 `/cmd_vel` lane with a per-step velocity overwrite on a free body in contact with the ground.
4. **Collision approximation and fork insertion are missing in both engines** (`verify_decomp_pocket`, `verify_real_pallet_insertion`, `verify_pallet_entry_map`). This is the largest untested difference for MuJoCo, whose meshes are convex only.
5. **Give the MuJoCo warehouse_pushback robot actuators wired to `/cmd_vel`.** Isaac's OpenBase is holonomic; Gazebo's robot is diff-drive.
6. **The C-221 artic variant is never run.**
7. **Frame has no `physics_step` or `stamp_estimated`.**
8. **The viewer release is not gated on a real-producer picture.** mujoco_web_viewer's e2e uses a mock server.
9. **Isaac CI and hygiene items are missing:**
   - `script/test`, the pre-push hook and scope groups
   - GUI runtime test
   - upstream tracking bot
   - release-tree check
   - UID matrix
   - linters
   - CONTRIBUTING and the PR template
10. **Docs:**
    - "Differences from official image" table
    - "Stopping a driver" section
    - cache table
    - physics ADRs and CONTEXT glossary
    - `curl` as a host prerequisite for the MuJoCo smoke scripts


## Gazebo README flow (new user, core.cyc-nuc-001, gazebo main a06b061)

Clone: `~/verify-r11-claude/readme-gz` (fresh clone). Viewer under test: `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0-rc1` (labels: revision d778a0d). Browser: Playwright 1.55.1 Chromium in `mcr.microsoft.com/playwright:v1.55.1-noble`, Xvfb, headed, `/dev/dri` (AMD Polaris), ANGLE gl-egl.

| Step | Command | Result | Evidence | Notes |
|---|---|---|---|---|
| 1 isolate | `./script/checkout_identity.sh isolate` | PASS | - | wrote setup.local.toml, identity `gazebo-readme-gz-ddf236cd`. `show` printed "no .env.generated yet; run ./script/setup.sh apply" (harmless, but confusing for a new user). |
| 2 build | `just docker build -t stream` | PASS | - | rc=0, 12 min 33 s on a cold cache (osrf/ros:jazzy-desktop-full pull dominates). |
| 3a run, default pin | `just docker run -t stream -d` (no `GZ_VIEWER_IMAGE`) | **FAIL** | excerpt below | Pinned `gazebo_web_viewer:0.1.0` does not exist on GHCR. `run` exits 1, but the sim container `gazebo-readme-gz-ddf236cd-stream-1` stays **Up** (half-started state). `just docker stop` cleans it. |
| 3b run, rc1 | `GZ_VIEWER_IMAGE=...:0.1.0-rc1 just docker run -t stream -d` | PASS | - | sim + viewer containers start. Viewer is labelled `org.gazebo.viewer.project=...`, port 5173. |
| 4 launch | `just docker exec -t stream gz-up stream` (GZ_WORLD=pendulum in .env.local) | PASS | `evidence/r11-claude/gz-up-stream.log` | gz-launch listens on 9002, world `/world/pendulum` served. |
| 5 browser shows motion | Chromium -> `http://127.0.0.1:5173/` | **PARTIAL** | `evidence/r11-claude/pendulum-frames.png`, `pendulum-cdp60.mp4`, `pendulum-result.json` | The scene renders (ground, pendulum, shadow). Frames differ: 286 of 299 screencast frames are distinct by hash, and the first and last frames differ. But the visible swing is only a few pixels, because the pendulum hangs nearly vertical and small in the default camera view. A human would hardly see "motion". |
| 5b fps | rAF + CDP screencast + ffprobe/mpdecimate | PASS (GPU) / FAIL (no GPU) | `pendulum-result.json` | GPU: rAF 60.1 fps, screencast 60.2 fps, 57.6 distinct fps by hash. Re-encoded clip: ffprobe avg_frame_rate=60/1, 298 frames, 4.97 s (real time). mpdecimate keeps 114 frames = 23/s, because the per-frame change is below the mpdecimate threshold (tiny motion). Software GL (swiftshader, no `/dev/dri`) gave only **8 to 11 fps**. The README does not say that a GPU or hardware WebGL is needed for a smooth viewer. |
| 6 scene warehouse_pushback (stream) | `GZ_SCENE_STAGE=stream just run scene example/warehouse_pushback.yaml` | PARTIAL | `evidence/r11-claude/gz-scene-wpb.log` | The world `warehouse_pushback` loads, DiffDrive subscribes to /cmd_vel, and world controls are served. The run is long-lived, so it was ended by my 60 s timeout (rc=124). **Not captured in the browser** (time limit). |
| 6b scene warehouse_pushback (headless) | `just run scene ...` with GZ_SCENE_STAGE=headless | NOT RUN | - | needs a headless-stage container/build. |
| 6c scene camera_bot | `just run scene example/camera_bot.yaml` | NOT RUN | - | time limit |
| 7 stop | `just docker stop` | PASS | - | rc=0, the sim container is removed and the viewer is removed by the post-stop hook. `docker ps -a` shows no leftovers (my label filter is empty too). |
| 8 headless / gui builds | `just docker build -t headless` / `-t gui` | NOT RUN | - | time limit |
| 9 smoke tests | `just docker build -t test`, `script/ci/unit.sh`, `stream_smoke.sh` | NOT RUN | - | time limit |

Default-pin failure, as the user sees it (step 3a):

```
 Container gazebo-readme-gz-ddf236cd-stream-1  Started
Error response from daemon: failed to resolve reference "ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0": ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0: not found
[gazebo] Could not pull viewer image ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0 (pinned image: ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0). Set GZ_VIEWER_IMAGE to an available viewer image.
error: recipe `run` failed on line 93 with exit code 1
(docker ps) gazebo-readme-gz-ddf236cd-stream-1 ... Up
```

Gaps (ranked):
1. The README default flow is broken. It pins `gazebo_web_viewer:0.1.0`, which is not published. Fix: either publish v0.1.0, or pin `0.1.0-rc1` until the release exists, and add a CI check that the pinned tag resolves (`docker manifest inspect`).
2. A failed viewer pull leaves the sim container running while `run` reports failure. Fix: on a pull failure the post-run hook should roll back (stop the stream service), or the message should say the sim is still up.
3. The viewer needs hardware WebGL to reach 60 fps: software GL gave 8 to 11 fps. Fix: document it in the README Browser viewer section.
4. In the default pendulum view the motion is barely visible. Fix: a camera pose or initial angle that makes the swing obvious, so "browser shows motion" can be judged by eye.


# Inventory: omniverse_web_viewer -> gazebo_web_viewer, mujoco_web_viewer (static read)

Reference: `omniverse_web_viewer` @ 364b39a, tags v0.3.0 and rc1-rc3. Targets:

- `gazebo_web_viewer` @ 81ab61c, tag **v0.1.0-rc1 only**
- `mujoco_web_viewer` @ 5542927, tag **v0.1.0-rc1 only**

Status codes are as in inventory-sim.md: CODE means the code exists but I did not run it.

## 1. Docker structure

| Item | owv | gazebo_web_viewer | mujoco_web_viewer |
|---|---|---|---|
| Base image | `ubuntu:24.04` | CODE `node:24-bookworm-slim` | CODE `node:24-bookworm-slim` |
| Org base layering | base v0.43.0-rc9 workers | CODE (`test-tools:v0.43.0-rc9`) | CODE |
| Stages | sys -> devel-base -> {stream-only-build, runtime, devel, example}; runtime-test, e2e-test, devel-test, kcov-builder, ctx-listing, test-tools-stage | CODE sys -> devel-base -> scene-build -> {devel, example-build}; server-deps, runtime, example, kcov-builder, devel-test, runtime-test, e2e-test, browser-binaries | CODE (same plus `example-test`) |
| Lean runtime (static dist + serve only) | yes | CODE | CODE |
| Build-context listing guard (`ctx-listing`) | yes | MISSING (low) | MISSING (low) |

## 2. Commands and config

| Item | owv | gzv | mjv |
|---|---|---|---|
| just base/docker/template recipes | yes | CODE identical | CODE identical |
| `just docker run -t runtime -d` quick start | yes | CODE | CODE |
| Env vars: target host/port, media port, `SERVE_PORT` | `SIGNALING_SERVER/PORT`, `MEDIA_PORT`, `SERVE_PORT` | CODE `GZ_WS_HOST/PORT`, `GZ_WS_AUTH_KEY`, `SERVE_PORT` | CODE `MJ_WS_HOST/PORT`, auth, `SERVE_PORT` |
| `config/host.yaml` `network.public_ip` read at boot (`read-host-config.mjs`) | yes | CODE | CODE |
| Boot-time sentinel re-render (`*.js.tmpl` -> `*.js`, idempotent) | yes | CODE (`__GZ_VIEWER_HOST__` sentinels) | CODE |
| Entrypoint rejects invalid port or host, and the container exits | yes | CODE | PARTIAL (only 1 file validates 1..65535; check host validation) |
| No-store caching (`serve.json`) | n/a | CODE extra | CODE extra |
| `serve` is PID-1 child (parentage) | `serve_parentage.sh` | CODE | CODE |

## 3. Viewer features

| Feature | owv | gzv | mjv |
|---|---|---|---|
| Core kernel separated from app (`stream-core`) | yes | CODE `packages/gz-core` (target, liveness) | CODE `packages/mj-core` (protocol) |
| Full-screen auto-connect app | `apps/stream-only` | CODE `apps/scene-only` | CODE `apps/scene-only` |
| Status readout: connecting / connected / stalled ("stream stopped -- waiting") / ended ("source gone") / error | yes | CODE `connecting, connected, scene-ready, stalled, ended, auth-rejected, error, disconnected` | CODE (status dataset + dropped-frame counter) |
| Auto reconnect with backoff | yes | CODE (1 s -> 16 s) | CODE |
| Producer-loss detection (lib silent -> watchdog) | `tier-b-producer-loss` | CODE `liveness.js` | CODE (`mj-core/index.mjs` stall timer max(5 s, 50/rate_hz) then end timer) |
| Dev-only `?server=&port=` override, ignored in built bundle | `resolveTarget.js` | CODE (`import.meta.env.DEV` query) | CODE (verify) |
| Embedded site demo (example stage on `EXAMPLE_PORT` 8080, i18n README) | yes | CODE (single index.html) | CODE |
| Multi-instance (one viewer per producer, iframe embed) | yes | CODE doc | CODE doc |
| Multi-client | owv 1 client (NVIDIA limit) | N/A-acc: gz WebsocketServer multi-client | N/A-acc |
| Arch | amd64 published | CODE extra `arm64-runtime` job | MISSING arm64 check |

## 4. Release / CI gates

| Gate | owv | gzv | mjv |
|---|---|---|---|
| Tag -> GitHub Release + GHCR image pair, version derived from tag, no `:latest` | yes | CODE (`release_version.sh`) | CODE |
| **A final release exists** | v0.3.0 | **MISSING: only v0.1.0-rc1 is published, but both sims pin `:0.1.0`** | **MISSING** (same) |
| verify-tag-shape | yes | MISSING | MISSING |
| verify-tag-on-main | yes | CODE | CODE |
| Release blocked on **real-producer visual e2e** (GPU tier-b, picture evidence + attestation) | `tier-b-visual-e2e`, `require-picture-evidence`, `verify_tier_b_attestation.py` | PARTIAL: `chromium-e2e` renders real Harmonic `shapes.sdf` in CI, but there is no attestation and no picture-evidence requirement on release | PARTIAL: `chromium-e2e` uses `test/fake-server.mjs` (mock mjviz.v1), **not a real MuJoCo producer**. Release is not gated on a real picture |
| runtime-boot (deployed setup.toml -> setup.sh -> runtime) | yes | CODE | CODE |
| Warm-up / boot-phase / VRAM / GPU diagnostics | yes | N/A-acc (no GPU, no NVENC) | N/A-acc |
| Release-blocked report | yes | MISSING (low) | MISSING (low) |
| Changed-scope selection (`changes`, `ci_scope`) | yes | MISSING | MISSING |
| JS + shell + python coverage gates | yes | CODE (shell_coverage, kcov) | CODE (`check_shell_coverage.py`, coverage_gate.bats) |
| Config-dial e2e (browser dials configured host/port) | `config-dial.spec.ts` | PARTIAL (scene.mjs) | PARTIAL |
| Status loopback e2e (8 status transitions in the browser) | `status-loopback.spec.ts` | PARTIAL (`gz-core/test/liveness.test.js` unit) | PARTIAL |
| Test depth | ~620 bats + 150 node + 11 Playwright | thin | thin |

## 5. Docs

| Section | owv | gzv | mjv |
|---|---|---|---|
| How it works, Prerequisites, Quick start, Released image, Env vars/Configuration, Multi-instance, Compatibility, Known limitations, Troubleshooting, Examples, Smoke tests | yes | CODE all | CODE all |
| i18n READMEs | yes | CODE | CODE |
| ADR stage topology | 0001 | CODE 0001 sidecar | CODE 0001 |
| TEST.md test-level mapping (five org levels) | yes | PARTIAL | PARTIAL |

## Ranked gaps (viewer)

1. **No final release.** Both sims default to `:0.1.0`, which does not exist on GHCR; only `0.1.0-rc1` exists.
   Fix: tag `v0.1.0` (with an rc-tree-identity check), or have the sim hooks pin `0.1.0-rc1`.
2. **The mujoco viewer CI e2e uses a mock producer.**
   Fix: add a CI job that starts the `mujoco` stream stage (or a minimal mjviz producer image) and asserts that the canvas shows motion. Gate `publish-image` on it.
3. **The release is not gated on picture evidence.** owv blocks publication on a verified real-picture e2e with an attestation.
   Fix: make `publish-image` need a real-producer browser job that uploads a frame and checks it.
4. **No tag-shape check, no changed-scope selection, no release-blocked report.** Fix: port `verify-tag-shape` and `changed_scope.py`.
5. **No browser status-transition e2e.** Fix: a Playwright spec that kills the producer and asserts stalled -> ended -> reconnect texts.
6. **mujoco_web_viewer has no arm64 runtime check.** Fix: add an `arm64-runtime` job, as gazebo_web_viewer has.


## Process rules on recent PRs (step 4)

Range: sims #8 onward, viewers #6 onward, physics #11 onward (all states). Sources: `gh pr list --json closingIssuesReferences,body`, `gh api pulls/N/commits`, `gh pr diff` filtered for added comment lines in code files (md/json/yaml/sdf/xml/evidence excluded, shebang/SPDX excluded). Videos downloaded from the PR bodies and checked on core.cyc-nuc-001 with `ffprobe` (`avg_frame_rate`) and `ffmpeg -vf mpdecimate` (default thresholds).

| Repo | PR | Linked issue | Commits | Added code comments | Video on PR | 60 fps proof | Tables + charts | Verdict |
|---|---|---|---:|---:|---|---|---|---|
| gazebo | #8 archive verification | none | 1 | 0 | n/a (docs) | n/a | n/a | FAIL: no issue |
| gazebo | #9 verify viewer RC1 | none | 2 | 0 | yes | none | n/a | FAIL: no issue |
| gazebo | #11 warehouse push-back | #10 | 2 | 0 | yes | **no**: measured 25/1, 84 distinct frames in 12.0 s = **7.0 distinct fps** | n/a | FAIL: video not 60 fps |
| gazebo | #13 viewer fps probe | #12 | 6 | 0 | yes | 60/1, 502 distinct / 10 s = 50.2 fps (PR reports the same) | yes | PASS |
| mujoco | #8 archive verification | none | 1 | 0 | n/a (docs) | n/a | n/a | FAIL: no issue |
| mujoco | #9 verify viewer RC1 | none | 2 | 0 | yes | none | n/a | FAIL: no issue |
| mujoco | #11 warehouse push-back | #10 | 4 | 0 | yes | **no**: measured 24/1, 46 distinct frames in 12.75 s = **3.6 distinct fps** | n/a | FAIL: video not 60 fps |
| mujoco | #13 viewer fps probe | #12 | 6 | 0 | yes (2 clips) | 60/1; 46.6 distinct fps default (clip 1), lossless clip 3.1 default / 57.2 zero-threshold (explained in PR) | yes | PASS |
| gazebo_web_viewer | #6 license | none | 1 | 0 | n/a (license) | n/a | n/a | FAIL: no issue |
| gazebo_web_viewer | #7 verification evidence | none | 1 | 0 | yes | **no**: 24/1, 36 distinct / 9.96 s = 3.6 fps | n/a | FAIL: no issue, video not 60 fps |
| mujoco_web_viewer | #6 verification archive | none | 1 | 0 | yes | **no**: 24/1, 61 distinct / 9.96 s = 6.1 fps | n/a | FAIL: no issue, video not 60 fps |
| gazebo_physics_test | #11..#43 (17 per-item doc PRs) | each one | 1-2 | 0 | yes (pre-R10 clips) | none in body | table + charts yes | PARTIAL: clips predate the 60 fps rule, superseded by #52 |
| gazebo_physics_test | #45 load precision | #44 | 4 | 0 | yes | none in body | yes | PARTIAL: no fps proof |
| gazebo_physics_test | #47 planar chassis | #46 | 4 | 0 | yes | none in body | yes | PARTIAL: no fps proof |
| gazebo_physics_test | #49 A-212 live viewer | #48 | 2 | 0 | yes (12 s) | none in body | chart yes | PARTIAL: no fps proof |
| gazebo_physics_test | #52 60 fps law clips | #51 | 7 | 0 | yes | yes | yes | PASS |
| gazebo_physics_test | #53 "sync COMMISON roll-up" | #50 | 1 | 0 | none | none | **no table/chart in body** | FAIL: roll-up rewrite (+1167/-1203) outside a milestone PR, body says the comparison was synced from an unmerged MuJoCo merge preview ("final comparison pending"), typo in title |
| mujoco_physics_test | #11..#43 (17 per-item doc PRs) | each one | 1-2 | 0 | yes (pre-R10 clips) | none in body | yes | PARTIAL: superseded by #51 |
| mujoco_physics_test | #45 load precision | #44 | 5 | 0 | yes | none in body | yes | PARTIAL: no fps proof |
| mujoco_physics_test | #47 planar chassis | #46 | 5 | 0 | yes | none in body | yes | PARTIAL: no fps proof |
| mujoco_physics_test | #49 A-212 stream | #48 | 2 | 0 | yes | none in body | yes | PARTIAL: no fps proof |
| mujoco_physics_test | #51 60 fps law clips | #50 | 5 | 0 | yes | yes | yes | PASS |

Findings
- No PR in range added code comments; commits are small, test-first (`test:` then `feat:`/`fix:`), with TDD logs in the bodies.
- 7 PRs have no linked issue (gazebo #8 #9, mujoco #8 #9, gazebo_web_viewer #6 #7, mujoco_web_viewer #6).
- The screen-related warehouse push-back PRs (gazebo #11, mujoco #11) and the viewer evidence PRs carry 24-25 fps clips with 3.6-7 distinct frames/s. They break the 60 fps real-time rule and should be re-recorded with the #13 probe method.
- gazebo_physics_test #53 is a 1-commit roll-up rewrite of the comparison, copied from an unmerged MuJoCo merge preview, with no table or chart in the body: it violates "only milestone PRs aggregate" and "physics PRs carry tables + charts".


## Evidence

![pendulum-frames.png](evidence/r11-claude/pendulum-frames.png)

![pendulum-screenshot.png](evidence/r11-claude/pendulum-screenshot.png)

Other files: [`gz-scene-wpb.log`](evidence/r11-claude/gz-scene-wpb.log), [`gz-up-stream.log`](evidence/r11-claude/gz-up-stream.log), [`pendulum-cdp60.mp4`](evidence/r11-claude/pendulum-cdp60.mp4), [`pendulum-result.json`](evidence/r11-claude/pendulum-result.json)
