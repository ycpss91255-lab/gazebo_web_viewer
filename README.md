# Gazebo Web Viewer

[English](README.md) · [繁體中文](doc/README.zh-TW.md) · [简体中文](doc/README.zh-CN.md) · [日本語](doc/README.ja.md)

A browser sidecar for Gazebo Harmonic. Open the page and it connects automatically. The viewer container serves static files. gzweb renders the scene with WebGL on the browser's device.

## How it works

```mermaid
flowchart LR
    Browser -->|HTTP :5173| App[Static scene-only app]
    Browser <-->|ws://host:9002| WS[Gazebo WebsocketServer]
    WS <-->|Gazebo Transport| Sim[Gazebo Harmonic]
```

The browser receives the scene, assets, and pose updates directly from the simulator's WebsocketServer. The viewer retries a failed connection up to five times, waiting two seconds between attempts. Neither the viewer container nor a video encoder needs a GPU.
For the image stages and simulator integration, see the [viewer architecture decision](doc/adr/0001-viewer-sidecar.md).


## Prerequisites

- A Docker host that supports host networking for the container commands below.
- A running Gazebo Harmonic simulation and its gz-launch WebsocketServer. The ROS 2 Jazzy setup below uses `ros-jazzy-gz-launch-vendor`.
- A WebGL-capable browser that can reach both the viewer's HTTP endpoint and the Gazebo WebSocket endpoint.
- Install `just` and have Docker Compose available if you use the base wrappers.

## Quick start

1. Run Gazebo Harmonic with ROS 2 Jazzy and the `ros-jazzy-gz-launch-vendor` package. In separate terminals with the ROS environment sourced, generate the checkerboard world from the repository root with `python3 test/e2e/render_world.py > /tmp/viewer-pendulum.sdf`, then run `gz sim -s -r /tmp/viewer-pendulum.sdf` and `gz launch viewer.gzlaunch` using the file below. For a containerized producer, use host networking and give both processes the same `GZ_PARTITION`.
2. Start the viewer from this repository.

```bash
docker build --target runtime -t gazebo-web-viewer:local .
docker run --rm --init --network host gazebo-web-viewer:local
```

3. Open `http://127.0.0.1:5173`. For a remote browser, use the viewer host's HTTP address and configure a WebSocket hostname the browser can reach.

```xml
<gz version="1.0">
  <plugin name="gz::launch::WebsocketServer" filename="gz-launch-websocket-server">
    <port>9002</port>
  </plugin>
</gz>
```

When both processes run in ROS containers, use the same Gazebo resource paths in both. For a packaged URDF mesh, include the parent directory of the package in `GZ_SIM_RESOURCE_PATH` so the WebsocketServer can serve the corresponding `model://` URI.

With the base wrappers, apply the setup and start the runtime with these commands.

```sh
just docker setup apply
just docker build
just docker run -t runtime -d
```

## Released image

Once the maintainer publishes the release, start the pinned image with a browser-reachable Gazebo host.

```sh
docker run --rm -d --init --network host -e GZ_WS_HOST=192.0.2.10 ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0
```

| Source tag | Container tag |
| --- | --- |
| `v0.1.0` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` |

The Gazebo stream hook launches the pinned image in detached stream mode with host networking and a per-project container name. Set `GZ_VIEWER_IMAGE` to use a local image. The hook mounts `config/host.yaml` read-only when present and removes the sidecar on stop. Use `GZ_SKIP_STREAM_POST_RUN=1` to skip the sidecar or `POST_RUN_DRYRUN=1` to print the launch command.

## Configuration

| Variable | Default | Accepted value |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket hostname or IPv4 address, using `A-Za-z0-9.-`. Uses the default when empty |
| `GZ_WS_PORT` | `9002` | Integer 1–65535 without a leading zero. Uses the default when empty |
| `GZ_WS_AUTH_KEY` | Empty | Optional WebsocketServer key, using `A-Za-z0-9._~-`. Up to 256 characters |
| `SERVE_PORT` | `5173` | Runtime only. Port as above or `tcp://<host>:<port>` |
| `EXAMPLE_PORT` | `8080` | HTTP port for the embedded example only. Ignored by the runtime |
| `VIEWER_EXAMPLE` | `0` | Internal flag set to `1` by the example image to select `EXAMPLE_PORT` |
| `VIEWER_HOST_CONFIG` | `/etc/host.yaml` | Path to the host configuration |
| `VIEWER_APP_DIR` | `/app` | Application directory override for smoke tests |
| `HOME` | `/home/user` | Container user home set by the base image stage |
| `PLAYWRIGHT_BROWSERS_PATH` | `/ms-playwright` | Browser installation directory inside the browser test image |
| `NO_UPDATE_CHECK` | `1` | Disables the static server update check |
| `GZ_VIEWER_IMAGE` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` | Gazebo stream hook image override |

To share the public WebSocket hostname across containers, copy [the example](config/host.yaml.example) to `config/host.yaml` and mount it with `--mount "type=bind,source=$PWD/config/host.yaml,target=/etc/host.yaml,readonly"`. A nonempty `network.public_ip` overrides `GZ_WS_HOST`. Port settings come from the environment. Invalid values exit with status 1.

Startup renders the public JS from its original templates on every boot. A configured auth key is readable by anyone who can fetch the app. Production builds ignore URL query overrides so a link cannot redirect the connection. The Vite dev server accepts `host`, `port`, and `authKey` query parameters.

## Multi-instance

Assign each viewer a distinct `SERVE_PORT`. For separate Gazebo worlds, also assign distinct WebsocketServer ports and `GZ_PARTITION` values, and point each viewer at its producer. For base-managed Compose, use a different `[project].name` in each instance's `setup.local.toml`.

## Compatibility

| Producer | Web client | Status |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic (gz-sim 8, gz-launch 7) | gzweb 3.0.2, Chromium with WebGL | Verified |
| Other Gazebo releases | gzweb 3.0.2 | Untested |
The runtime image is published to GHCR for Linux AMD64. On Linux ARM64, build locally with `docker build --platform linux/arm64 --target runtime .`. CI runs the `runtime-test` stage on native ARM64.


## Known limitations

Harmonic is the verified producer and the browser needs WebGL. A configured authentication key is readable in the JS bundle. The simulator and WebsocketServer must share `GZ_PARTITION`.

## Troubleshooting

For connection refused or timeouts, check that the WebSocket server is listening and reachable from the browser. For remote browsers, set `network.public_ip` to a reachable IP or hostname. Invalid environment values or host YAML make the runtime exit with status 1. Press F12 and filter the browser console by `[gazebo]` for connection status changes and errors. Use `docker logs` for startup errors. After five seconds without scene or pose updates, the viewer shows a waiting message. A new scene or resumed updates clear the warning and reset the retry budget. A rejected key stops retries immediately. Correct the key and reload.

If no scene appears within 120 seconds of the first attempt, the viewer shows `no video from the source -- it never started. Check that it is running, then reload.` If a scene was visible and the connection drops or the waiting message appears, the viewer allows up to 120 seconds for recovery before showing `stream ended -- the source is gone. Reload once it is back.` Retries never extend either deadline. If the fifth reconnect fails sooner, the viewer shows the corresponding message immediately. Both messages stay visible until reload, with no further attempts.

## Smoke Tests

The runtime tests check the served bundle and lean image. The browser tests cover the mocked handshake, stall recovery, a rejected key, and a real Harmonic render. Run these from the repository root.

```sh
docker build --target runtime-test .
docker build --target e2e-test .
bash script/ci/runtime_boot_smoke.sh
bash script/ci/example_boot.sh
bash script/ci/e2e.sh
```

## Examples

The embedded-site example renders the scene inside a page panel and defaults to port 8080. [↗](examples/embedded-site-demo/README.md)

## CI and releases

Every PR and merge-queue run renders the real Harmonic `pendulum.sdf` world in headless Chromium with software WebGL.

For a PR that changes user-visible behavior, run `bash script/ci/record_demo.sh` locally to generate and verify the MP4 and GIF in `.demo-artifacts/`. Attach the MP4 with `gh pr create --attach .demo-artifacts/demo.mp4` or `gh pr edit <number> --attach .demo-artifacts/demo.mp4`.

A release tag such as `v1.2.3` runs the same CI, creates a GitHub Release, and publishes the runtime image as `ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3`.

## Development and tests

Use Node.js 24 and npm 11. Run `npm ci`, `npm run dev`, or `npm run build`. See [tests](doc/test/TEST.md), [changelog](doc/changelog/CHANGELOG.md), and [organization setup](doc/ORG_SETUP.md).
