# Tests

| Suite | Command | Coverage |
| --- | --- | --- |
| Core unit | `npm test` | Default and explicit targets, port/host/key validation, error messages |
| Entrypoint and bundle | `docker build --target devel-test .` | Bats checks invalid values, repeated rendering, host-file precedence, and the absence of the dev query override in the built bundle |
| Image smoke | `docker build --target runtime-test .` | Starts the production entrypoint and static server, then fetches the app index and rendered JS |
| Embedded example boot | `bash script/ci/example_boot.sh` | Builds and boots the example image on an OS-assigned host port, fetches the page with curl, and checks the panel canvas in Chromium |
| ARM64 runtime | `docker build --platform linux/arm64 --target runtime-test .` | Runs the lean image and service smoke checks on a native ARM64 CI runner |
| Harmonic browser E2E | `bash script/ci/e2e.sh --require-live-picture` | Real pendulum over gz-launch, automatic connection, a painted canvas with visible motion, zero browser errors, and ignored query overrides |

`main.yaml` runs the two image test stages through base's build worker. If the local `test-tools:v0.43.0-rc9` image is absent, pass `--build-arg TEST_TOOLS_IMAGE=ghcr.io/ycpss91255-lab/test-tools:v0.43.0-rc9` to the `devel-test` build. To run Bats directly, run `npm ci` and `npm run build` first, then `bats test/bats/entrypoint.bats`.

The E2E script builds the viewer and Gazebo fixture, starts them using host networking with an isolated `GZ_PARTITION`, and uses Playwright 1.52.0's Chromium with software WebGL. It removes the two containers on exit and prints their logs if a check fails. For prebuilt images use `VIEWER_RUNTIME_IMAGE` and `VIEWER_PRODUCER_IMAGE`. Use `E2E_WS_PORT` or `E2E_SERVE_PORT` to override the randomly selected ports.

## CI, evidence, and releases

Run `node --test test/ci/workflow.test.mjs` after `npm ci` to exercise the CI rollup and tag-release gates locally.

The `chromium-e2e` job runs on pull requests, merge groups, pushes, and manual runs. Its failure artifact contains output from the Chromium assertions and Gazebo and viewer container logs. `ci-rollup` requires the build, attribution, runtime boot, real and mocked Chromium, example boot, ARM64 runtime, and tag validation jobs to succeed.

### Demo recording

Both `script/ci/e2e.sh` and `script/ci/record_demo.sh` accept these optional settings. Leave them unset to keep the CI commands unchanged.

| Variable | Effect |
| --- | --- |
| `VIEWER_E2E_BUILDER` | Build with `docker buildx build --builder NAME --load` so the local daemon can run the images. |
| `VIEWER_E2E_LABELS` | Add space-separated `key=value` pairs such as `ws=demo job=viewer` to each image built and container started, including the FFmpeg fallback. Values cannot contain whitespace. |
| `VIEWER_E2E_OWNER` | Override the owner label for all builds and runs. The defaults are `gazebo_web_viewer-r1` for E2E and `gazebo_web_viewer` for the media fallback. |
| `VIEWER_E2E_IMAGE_PREFIX` | Replace `gazebo-web-viewer` with a repository name such as `local/viewer`. Generated tags stay unique. Explicit runtime and producer images still take precedence. |
| `VIEWER_E2E_WSL_GPU` | Set to `1` to mount `/usr/lib/wsl` read-only in the browser container and set `LD_LIBRARY_PATH=/usr/lib/wsl/lib` and `GALLIUM_DRIVER=d3d12`. For WSL2 recording, also set `VIEWER_E2E_RENDER_DEVICE=/dev/dxg`. |

For a PR that changes user-visible behavior, run `VIEWER_E2E_RENDER_DEVICE=/dev/dri bash script/ci/record_demo.sh` on a Docker host with hardware WebGL. Install Node.js on the host for automatic port selection, or set both `E2E_WS_PORT` and `E2E_SERVE_PORT` to distinct unused ports. To build the real stream stage, use a Gazebo main checkout at `../gazebo` or set `GAZEBO_SRC` to the checkout. The recorder streams the viewer’s generated checkerboard pendulum world at normal simulation speed. Its SceneBroadcaster publishes dynamic poses at up to 120 Hz and the WebSocket server caps forwarding at 240 Hz. That headroom lets Chromium render fresh poses at 60 Hz despite variations in pose arrival. You can reuse a locally built stream image by setting `VIEWER_PRODUCER_IMAGE`. Chromium runs under Xvfb during recording. The device setting passes the host GPU devices into Chromium’s capture container. Software WebGL (SwiftShader or llvmpipe) fell below the recording cadence gate. The recipe requires both timely pose delivery and browser rendering. If a recording fails the gate, check the reported renderer, WebSocket message counts, and rAF counts for the failing seconds. The hosted Chromium smoke check verifies live rendering and liveness without recording a demo. Starting at scene-ready, Chromium records ten seconds by sending one canvas frame and its animation timestamp to WebCodecs for each callback. FFmpeg exports a 640-pixel-wide 60 fps H.264 MP4 and a 10 fps GIF. The recipe checks capture cadence, reports the MP4 frame rate and strict duplicate-frame count, and enforces the 9.5 MB and 5 MB size limits. The viewer renders poses received from Gazebo as they arrive. The recorder also hashes the full canvas on every browser animation frame and requires at least 55 distinct hashes in each of the ten motion seconds. It saves those timestamps and hashes in `.demo-artifacts/canvas.csv` and the decoded intermediate VP8 frame hashes in `.demo-artifacts/source.framemd5`. Run `bash test/e2e/demo-rate.sh` with FFmpeg and ffprobe installed to verify the export rate and rejection of a low-rate capture or repeated canvas frames. It uses local FFmpeg and ffprobe when available and otherwise uses the pinned encoder container. Successful runs leave `.demo-artifacts/demo.mp4` and `.demo-artifacts/demo.gif`. Attach the MP4 with `gh pr create --attach .demo-artifacts/demo.mp4` or `gh pr edit <number> --attach .demo-artifacts/demo.mp4`.

After the rollup succeeds on a version tag, `call-release` creates the GitHub Release and `publish-image` builds and publishes the versioned runtime.

### Demo recording under load

Hold the machine-wide exclusive lock for performance measurements from the first recording through the last. Record the one-minute load average before and after each run.

The gates are load-sensitive. On a shared WSL2 host with hardware WebGL and viewer main (`c71b6eb`), 10 of 10 consecutive runs passed at starting loads of 13.11–19.40 with Gazebo `fc980d5`. In an earlier series with Gazebo `3a42524`, 5 of 10 passed. Starting loads ranged from 22.38 to 36.61 overall and from 23.43 to 32.72 for passes. Both runs starting at 35 or above failed. These samples establish no safe cutoff.

For a source cadence failure, check the VP8 frame count and duration. A 60 fps export can hide missed callbacks. For a hash failure, compare the failing second’s animation callbacks (rAF) with its distinct canvases. Fewer than 55 callbacks cannot produce 55 distinct full-canvas hashes. Near 60 callbacks with too few hashes means frames repeated. Check WebSocket pose delivery, confirm hardware rendering and retry under lighter load before diagnosing a regression.

## Dependency audit

All five originally flagged packages contribute code to the browser bundle, as checked with a local Vite source map. The source map is an audit aid and stays out of the shipped build.

| Package | Reachability in the viewer | Disposition |
| --- | --- | --- |
| `gzweb` | Direct scene and WebSocket entry point | Kept at 3.0.2. The remaining audit entry follows its particle dependency. |
| `protobufjs` | Parses schema text and decodes messages received over the configured WebSocket | Overridden to 7.6.6. The Harmonic browser test exercises schema parsing and scene decoding. |
| `fast-xml-parser` | Present through gzweb's SDF XML loaders. The normal scene path constructs objects from decoded protobuf messages. | Overridden to 5.12.1. Unit coverage verifies the parser's SDF attributes and entity handling. |
| `three-nebula` | The gzweb scene constructs the particle engine, including its ID helper | Kept at 10.0.3. The remaining audit entry follows its UUID dependency. |
| `uuid` | The bundled particle ID helper calls the legacy `uuid/v1` entry point without arguments | Kept at 3.4.0. The reported buffer advisory concerns v3/v5/v6, and that path is absent from the bundle. Modern UUID releases remove the legacy import used by three-nebula. |

`npm audit --omit=dev` reports three moderate entries for the remaining dependency chain.

The deployment smoke, `bash script/ci/runtime_boot_smoke.sh`, creates an isolated base setup
and checks the served index, environment, restart count, init parentage and SIGTERM.
`docker build --target e2e-test .` runs the mocked handshake, checks production URL handling,
uses the Playwright clock to check both 120-second deadlines, disconnects, all five retries, immediate terminal messages on exhaustion, stall recovery and wrong-key handling, and asserts that the embedded example mounts its canvas
inside its panel. `docker build --target devel-test .` runs the shell suite under kcov with minimum line coverage of 85% for the entrypoint and 27% for CI scripts.
For a visual change, attach the verified MP4 inline in the PR body.
