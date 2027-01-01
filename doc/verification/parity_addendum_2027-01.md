# Viewer parity addendum, January 2027

This source review compares `omniverse_web_viewer` (OWV) at `278038b` with
`gazebo_web_viewer` main at `58219fc`. Unprefixed references are relative to
the Gazebo repository at that commit. Finding numbers follow the alignment
audit. **N/A-OK** means the OWV requirement depends on a mechanism Gazebo
doesn't use. The original verification rounds retain their historical verdicts.

## Findings

### #1 Connection API

**N/A-OK.** OWV passes `onStart`, `onStop`, `onTerminate` and `onGaveUp` to
`connectStream`, which returns a `connected` promise and `terminate()`
(`278038b:apps/stream-only/src/main.ts:105-110`,
`278038b:packages/stream-core/src/connectStream.js:69-71`).
Gazebo's `connect(target, canvasEl)` returns `onStatus(listener)` and `dispose()`.
Subscribers can distinguish transport connection from scene readiness, and
disposal removes the local viewport (`packages/gz-core/src/index.js:9-10`,
`packages/gz-core/src/index.js:19`, `packages/gz-core/src/index.js:106-127`).

### #2 Media port and SDP

**N/A-OK.** OWV negotiates the media port via SDP unless `MEDIA_PORT` pins it
(`278038b:README.md:56`). Gazebo uses a single WebSocket target for scene data,
so it needs neither SDP nor a separate media port
(`packages/gz-core/src/target.js:4-14`, `doc/verification/r11-codex.md:34`).

### #3 Environment variables and template sentinels

**Renamed.** The settings describe the engine's endpoint and viewer image.
OWV's `SIGNALING_SERVER`, `SIGNALING_PORT` (49100) and `OWV_IMAGE` correspond
to `GZ_WS_HOST`, `GZ_WS_PORT` (9002) and `GZ_VIEWER_IMAGE`. Gazebo also accepts
`GZ_WS_AUTH_KEY`. The injected placeholders follow the same distinction,
`__OWV_*__` and `__GZ_VIEWER_*__` respectively.

The environment tables document the defaults and image overrides
(`278038b:README.md:125-126`, `278038b:README.md:78`, `README.md:75-77`,
`README.md:85`). The templates show the exact placeholders
(`278038b:apps/stream-only/src/streamTarget.json:2-5`, `apps/scene-only/src/main.ts:9`).

### #7 Development query parameters

**Renamed.** OWV reads `?server=&port=&media=` in development
(`278038b:apps/stream-only/src/resolveTarget.js:46-48`,
`278038b:apps/stream-only/src/main.ts:31-39`). Gazebo reads
`?host=&port=&authKey=` to match its WebSocket target. Both built apps
ignore these overrides. The Gazebo browser test deliberately supplies
invalid query values (`apps/scene-only/src/main.ts:5-9`, `test/e2e/scene.mjs:53-54`).

### #10 Camera input

**N/A-OK.** OWV forwards keyboard, mouse, wheel and touch input to Kit
(`278038b:apps/stream-only/src/resolveTarget.js:13`). Gazebo mounts gzweb's
`SceneManager` in the browser. Its OrbitControls move the local camera, so the
viewer doesn't forward these controls to the simulator
(`packages/gz-core/src/index.js:26-31`, `package-lock.json:1478-1481`).

### #13 Producer liveness

**N/A-OK.** OWV watches the remote video for five consecutive one-second
samples without frame progress (`278038b:apps/stream-only/src/main.ts:80-84`,
`278038b:apps/stream-only/src/streamStatus.js:261-262`). A local canvas can
keep drawing after the producer stops. Gazebo therefore watches scene and
dynamic pose messages, reporting `stalled` after five seconds of silence
and `ended` after fifteen (`packages/gz-core/src/index.js:45-53`,
`packages/gz-core/src/liveness.js:19-23`).

### #16 Audio

**N/A-OK.** OWV routes remote audio to its `remote-audio` element
(`278038b:packages/stream-core/src/buildStreamConfig.js:48`,
`278038b:apps/stream-only/index.html:33`). Gazebo receives scene, asset and
pose data without a WebRTC audio track. The app mounts a scene and status
display only (`README.md:16`, [`apps/scene-only/index.html`:17-19](../../apps/scene-only/index.html#L17-L19)).

### #17 Resolution and frame rate

**N/A-OK.** OWV requests 1920×1080 video at 60 fps
(`278038b:packages/stream-core/src/buildStreamConfig.js:93-95`). Gazebo sizes
the scene to the viewport and gzweb draws on `requestAnimationFrame` because
the browser renders the picture (`packages/gz-core/src/index.js:26-31`,
`package-lock.json:1478-1481`). Measuring 60 fps is a separate acceptance
question (`doc/verification/r14-codex.md:13`).

### #18 WebRTC statistics

**N/A-OK.** OWV's Tier B test samples `getStats()` for decoded frames,
freezes, packet loss and quantization parameters
(`278038b:test/e2e/tier-b-visual.spec.ts:242`,
`278038b:test/e2e/tier-b-webrtc-stats.mjs:65-85`). Gazebo has no inbound
video decoder or WebRTC peer to query. Its demo samples browser animation
frames instead (`README.md:5-16`, `test/e2e/capture-demo.mjs:109-122`).

### #25 GPU verification lane

**N/A-OK.** OWV's GPU job runs an Isaac Sim producer, warms up the camera,
uses NVENC and samples VRAM (`278038b:script/ci/tier_b_visual_e2e.sh:108`,
`278038b:script/ci/tier_b_visual_e2e.sh:190`,
`278038b:script/ci/tier_b_visual_e2e.sh:510`,
`278038b:script/ci/tier_b_visual_e2e.sh:558`). Gazebo's static sidecar needs
no video encoder. Producer GPU warm-up and VRAM checks therefore don't apply
(`README.md:5-16`, `doc/verification/r11-claude.md:140`).

### #36 Embedded example

**Shared implementation.** OWV gives the example its own package, target
resolver, tests and lint command (`278038b:examples/embedded-site-demo/package.json:2-12`,
`278038b:examples/embedded-site-demo/src/main.ts:6`).
Gazebo imports the scene-only entry point directly, keeping connection
logic in one place. The example still has build and boot checks
([`examples/embedded-site-demo/index.html`:27](../../examples/embedded-site-demo/index.html#L27), `Dockerfile:62-65`,
`.github/workflows/main.yaml:97`).

### #37 Client and browser restrictions

**N/A-OK.** OWV documents one interactive client per Kit instance and
Firefox incompatibility (`278038b:README.md:154-155`). Neither Kit restriction
carries over to Gazebo's WebSocket and WebGL stack. Firefox compatibility
and concurrent client capacity still need independent testing
(`README.md:24`, `doc/verification/r11-codex.md:25`).

### #47 Static server port

**Decided.** Both viewers default to `SERVE_PORT=5173` for HTTP. The change
in simulator transport affects the producer endpoint only
(`278038b:setup.toml:53`, `setup.toml:206`, `script/entrypoint.sh:33`).

### #48 Sidecar container name

**Pending a decision-log entry.** OWV documents starting the sidecar from
the Isaac checkout (`278038b:README.md:67-78`). The Gazebo audit reports
`-viewer` and flags conflicting naming guidance
(`doc/verification/parity_claude.md:351`). The launch instructions and
observed name do not establish a required container-name token.

### #49 Model reload

**N/A-OK.** OWV connects to Kit and displays the rendered stream
(`278038b:README.md:9`, `278038b:apps/stream-only/src/main.ts:105-110`).
Gazebo receives scene and pose updates through gzweb, so it needs no
separate model-reload message (`packages/gz-core/src/index.js:45-53`,
`doc/verification/parity_codex.md:195`).

## Record corrections

- **Status transitions.** The “STILL OPEN” assessment in
  `doc/verification/r14-codex.md:35` is stale. The browser test checks timeout,
  stall, recovery, end and reconnection (`test/e2e/mock.mjs:59-63`,
  `test/e2e/mock.mjs:76-83`). Only an explicit socket-close case remains.
  The required `mock-browser` job runs these cases through the `e2e-test`
  stage (`test/e2e/run-mock.sh:25-29`, `Dockerfile:125`,
  `.github/workflows/main.yaml:86-95`, `.github/workflows/main.yaml:156`,
  `.github/workflows/main.yaml:167-175`).
- **Coverage gates.** Read Gazebo's CODE verdict in
  `doc/verification/r11-claude.md:143` as **PARTIAL**. Only shell line coverage
  has enforced thresholds. Python reads the shell report and JavaScript
  tests run without a coverage threshold (`Dockerfile:104`,
  `script/ci/shell_coverage.sh:4-22`, `package.json:12`).
- **Development override.** In the Gazebo rows of
  `doc/verification/parity_codex.md:186` and `doc/verification/r11-claude.md:124`,
  read `?host=` in place of OWV's `?server=`. The development-only scope is
  correct (`apps/scene-only/src/main.ts:5-9`, `test/e2e/scene.mjs:53-54`).
