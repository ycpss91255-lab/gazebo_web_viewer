# Gazebo Web Viewer

[English](../README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Gazebo Harmonic 的浏览器查看器。打开页面后自动连接。容器提供静态文件，gzweb 在浏览器设备上通过 WebGL 绘制场景。

## 工作原理

```mermaid
flowchart LR
    B[浏览器] -->|HTTP :5173| A[静态 scene-only 应用]
    B <-->|ws://host:9002| W[Gazebo WebsocketServer]
    W <-->|Gazebo Transport| S[Gazebo Harmonic]
```

浏览器直接接收场景、资源和位姿更新。连接失败后，每隔 2 秒重试一次，最多重试 5 次。查看器容器无需 GPU。
镜像阶段和模拟器集成方式请参阅[查看器架构决策](adr/0001-viewer-sidecar.md)。


## 先决条件

- 支持主机网络模式的 Docker 主机，用于运行下方的容器命令。
- 正在运行的 Gazebo Harmonic 仿真和 gz-launch WebsocketServer。下方的 ROS 2 Jazzy 配置使用 `ros-jazzy-gz-launch-vendor`。
- 支持 WebGL 的浏览器，且可以访问查看器的 HTTP 端点和 Gazebo 的 WebSocket 端点。
- 如果使用 base 封装命令，请安装 `just` 并准备好 Docker Compose。

## 快速开始

1. 在 ROS 2 Jazzy 环境中安装 `ros-jazzy-gz-launch-vendor`。在仓库根目录运行 `python3 test/e2e/render_world.py > /tmp/viewer-pendulum.sdf` 生成棋盘地面世界。加载 ROS 环境后，在两个终端中分别运行 `gz sim -s -r /tmp/viewer-pendulum.sdf` 和 `gz launch viewer.gzlaunch`。启动文件见[英文版](../README.md#quick-start)。仿真器在容器中运行时，使用 host 网络，并让两个进程使用相同的 `GZ_PARTITION`。
2. 在此仓库中构建并启动查看器。

```bash
docker build --target runtime -t gazebo-web-viewer:local .
docker run --rm --init --network host gazebo-web-viewer:local
```

3. 打开 `http://127.0.0.1:5173`。远程访问时，使用查看器主机的 HTTP 地址，并设置浏览器可访问的 WebSocket 主机名。

若 URDF 网格来自软件包，请将软件包的上级目录加入两个 Gazebo 进程的 `GZ_SIM_RESOURCE_PATH`，使 WebsocketServer 可以提供 `model://` 资源。

使用 base 工具时，先应用配置，然后构建并启动 runtime。

```sh
just docker setup apply
just docker build
just docker run -t runtime -d
```

## 发布镜像

维护者发布版本后，用浏览器可访问的 Gazebo 主机启动固定版本镜像。

```sh
docker run --rm -d --init --network host -e GZ_WS_HOST=192.0.2.10 ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0
```

| 来源标签 | 容器标签 |
| --- | --- |
| `v0.1.0` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` |

Gazebo 的 stream 启动钩子在后台使用主机网络和项目专属容器名启动固定版本。可用 `GZ_VIEWER_IMAGE` 指定本地镜像。如果存在 `config/host.yaml`，会以只读方式挂载，停止时会移除 viewer 容器。`GZ_SKIP_STREAM_POST_RUN=1` 可跳过启动，`POST_RUN_DRYRUN=1` 可打印启动命令。

## 配置

| 环境变量 | 默认值 | 可用值 |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket 主机名或 IPv4，字符 `A-Za-z0-9.-`。留空时使用默认值 |
| `GZ_WS_PORT` | `9002` | 1–65535 的整数，无前导零。留空时使用默认值 |
| `GZ_WS_AUTH_KEY` | 空字符串 | 可选的服务器密钥，字符 `A-Za-z0-9._~-`。最多 256 个字符 |
| `SERVE_PORT` | `5173` | 仅用于运行时。同上列端口格式，或 `tcp://<host>:<port>` |
| `EXAMPLE_PORT` | `8080` | 仅用于嵌入式示例的 HTTP 端口，运行时忽略此设置 |
| `VIEWER_EXAMPLE` | `0` | 内部标志，示例镜像将其设为 `1` 以使用 `EXAMPLE_PORT` |
| `VIEWER_HOST_CONFIG` | `/etc/host.yaml` | 主机配置文件路径 |
| `VIEWER_APP_DIR` | `/app` | 冒烟测试覆盖应用目录 |
| `HOME` | `/home/user` | 基础镜像阶段设置的容器用户主目录 |
| `PLAYWRIGHT_BROWSERS_PATH` | `/ms-playwright` | 浏览器测试镜像的浏览器安装路径 |
| `NO_UPDATE_CHECK` | `1` | 关闭静态服务器的版本检查 |
| `GZ_VIEWER_IMAGE` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` | Gazebo stream 钩子的镜像覆盖 |

将[示例](../config/host.yaml.example)复制到 `config/host.yaml` 后，可只读挂载到容器内的 `/etc/host.yaml`。非空的 `network.public_ip` 优先于 `GZ_WS_HOST`。端口由环境变量设置。无效配置会以状态码 1 退出。

每次启动都从原始模板生成公开的 JS。能够读取页面的人也能读取配置的密钥。生产版本忽略 URL 查询参数，防止链接更改连接目标。Vite 开发服务器支持 `host`、`port` 和 `authKey`。

## 多实例

每个查看器使用不同的 `SERVE_PORT`。各 Gazebo 实例使用不同的 WebSocket 端口和 `GZ_PARTITION`，并将查看器指向对应实例。使用 base 管理的 Compose 时，在各自的 `setup.local.toml` 中设置不同的 `[project].name`。

## 兼容性

| 仿真器 | Web 客户端 | 状态 |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic（gz-sim 8、gz-launch 7） | gzweb 3.0.2、支持 WebGL 的 Chromium | 已验证 |
| 其他 Gazebo 版本 | gzweb 3.0.2 | 尚未测试 |
GHCR 发布 Linux AMD64 运行镜像。在 Linux ARM64 上可使用 `docker build --platform linux/arm64 --target runtime .` 在本地构建。CI 在原生 ARM64 上运行 `runtime-test` 阶段。


## 已知限制

已验证 Gazebo Harmonic。浏览器需要 WebGL。配置的认证密钥可从 JS 包中读取。模拟器与 WebsocketServer 必须使用相同的 `GZ_PARTITION`。

## 故障排查

连接被拒或超时时，检查浏览器能否访问 WebSocket。远程浏览器需要可达的 `network.public_ip`。环境变量或 host YAML 无效时，容器以状态码 1 退出。按 F12 打开浏览器控制台，筛选 `[gazebo]` 查看连接状态变化和错误。用 `docker logs` 查看启动错误。场景或位姿更新中断 5 秒后会显示等待消息。场景出现或更新恢复时，警告消失，重试次数归零。认证被拒后立即停止重试，请修正密钥并重新加载页面。

首次连接尝试后 120 秒内没有显示场景时，状态为 `never-started`。如果曾显示场景，断线或进入等待状态后 120 秒内未恢复，状态为 `ended`。重试不会延长期限。如果第 5 次重连在期限前失败，查看器会立即显示相应的消息。两种情况下均停止重试，消息保留到重新加载页面为止。

## 冒烟测试

测试覆盖 HTTP 包、模拟握手、更新中断、认证错误及实际 Harmonic 画面。从仓库根目录运行。

```sh
docker build --target runtime-test .
docker build --target e2e-test .
bash script/ci/runtime_boot_smoke.sh
bash script/ci/example_boot.sh
bash script/ci/e2e.sh
```

## 示例

嵌入式网站示例将场景显示在网页面板中，默认使用 8080 端口。 [↗](../examples/embedded-site-demo/README.zh-CN.md)

## CI 与发布

每个 PR 和合并队列都会使用 headless Chromium 的软件 WebGL 绘制 Harmonic 的 `pendulum.sdf` 场景。

若 PR 改变用户可见的行为，请在本地运行 `bash script/ci/record_demo.sh`，在 `.demo-artifacts/` 中生成并验证 MP4 和 GIF。使用 `gh pr create --attach .demo-artifacts/demo.mp4` 或 `gh pr edit <number> --attach .demo-artifacts/demo.mp4` 附上 MP4。

像 `v1.2.3` 的发布标签会运行相同的 CI、创建 GitHub Release，并发布 `ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3` 镜像。

## 开发与测试

使用 Node.js 24 和 npm 11。运行 `npm ci`、`npm run dev` 或 `npm run build`。另见[测试](test/TEST.md)、[变更记录](changelog/CHANGELOG.md)和[组织设置](ORG_SETUP.md)。
