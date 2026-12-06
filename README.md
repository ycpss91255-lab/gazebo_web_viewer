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

The browser receives the scene, assets, and pose updates directly from the simulator's WebsocketServer. The page shows connection status and retries with exponential backoff up to 16 seconds. Neither the viewer container nor a video encoder needs a GPU.

## Quick start

1. Run Gazebo Harmonic with ROS 2 Jazzy and the `ros-jazzy-gz-launch-vendor` package. In separate terminals with the ROS environment sourced, run `gz sim -s -r shapes.sdf` and `gz launch viewer.gzlaunch` using the file below. For a containerized producer, use host networking and give both processes the same `GZ_PARTITION`.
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

## Configuration

| Variable | Default | Accepted value |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket hostname or IPv4 address, using `A-Za-z0-9.-` |
| `GZ_WS_PORT` | `9002` | Integer 1–65535 without a leading zero |
| `GZ_WS_AUTH_KEY` | Empty | Optional WebsocketServer key, using `A-Za-z0-9._~-` |
| `SERVE_PORT` | `5173` | Port as above or `tcp://<host>:<port>` |

To share the public WebSocket hostname across containers, copy [the example](config/host.yaml.example) to `config/host.yaml` and mount it with `--mount "type=bind,source=$PWD/config/host.yaml,target=/etc/host.yaml,readonly"`. A nonempty `network.public_ip` overrides `GZ_WS_HOST`. Port settings come from the environment. Invalid values exit with status 1.

Startup renders the public JS from its original templates on every boot. A configured auth key is readable by anyone who can fetch the app. Production builds ignore URL query overrides so a link cannot redirect the connection. The Vite dev server accepts `host`, `port`, and `authKey` query parameters.

## Multi-instance

Assign each viewer a distinct `SERVE_PORT`. For separate Gazebo worlds, also assign distinct WebsocketServer ports and `GZ_PARTITION` values, and point each viewer at its producer. For base-managed Compose, use a different `[project].name` in each instance's `setup.local.toml`.

## Compatibility

| Producer | Web client | Status |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic (gz-sim 8, gz-launch 7) | gzweb 3.0.2, Chromium with WebGL | Verified |
| Other Gazebo releases | gzweb 3.0.2 | Untested |

## CI and releases

Every PR and merge-queue run renders the real Harmonic `shapes.sdf` world in headless Chromium with software WebGL. Same-repository PRs attach a ten-second MP4 in the PR and retain both the MP4 and GIF as workflow artifacts. Fork PRs need a same-repository branch from a maintainer to satisfy the video check.

Use `bash script/ci/record_demo.sh` to generate and verify both files locally in `.demo-artifacts/`. A release tag such as `v1.2.3` runs the same CI, creates a GitHub Release, and publishes the runtime image as `ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3`.

## Development and tests

Use Node.js 24 and npm 11. Run `npm ci`, `npm run dev`, or `npm run build`. See [tests](doc/test/TEST.md), [changelog](doc/changelog/CHANGELOG.md), and [organization setup](doc/ORG_SETUP.md).
