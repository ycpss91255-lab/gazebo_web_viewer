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

浏览器直接接收场景、资源和位姿更新。页面显示连接状态，并以最长 16 秒的指数退避重试。查看器容器无需 GPU。

## 快速开始

1. 在 ROS 2 Jazzy 环境中安装 `ros-jazzy-gz-launch-vendor`。加载 ROS 环境后，在两个终端中分别运行 `gz sim -s -r shapes.sdf` 和 `gz launch viewer.gzlaunch`。启动文件见[英文版](../README.md#quick-start)。仿真器在容器中运行时，使用 host 网络，并让两个进程使用相同的 `GZ_PARTITION`。
2. 在此仓库中构建并启动查看器。

```bash
docker build --target runtime -t gazebo-web-viewer:local .
docker run --rm --init --network host gazebo-web-viewer:local
```

3. 打开 `http://127.0.0.1:5173`。远程访问时，使用查看器主机的 HTTP 地址，并设置浏览器可访问的 WebSocket 主机名。

若 URDF 网格来自软件包，请将软件包的上级目录加入两个 Gazebo 进程的 `GZ_SIM_RESOURCE_PATH`，使 WebsocketServer 可以提供 `model://` 资源。

## 配置

| 环境变量 | 默认值 | 可用值 |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket 主机名或 IPv4，字符 `A-Za-z0-9.-` |
| `GZ_WS_PORT` | `9002` | 1–65535 的整数，无前导零 |
| `GZ_WS_AUTH_KEY` | 空字符串 | 可选的服务器密钥，字符 `A-Za-z0-9._~-` |
| `SERVE_PORT` | `5173` | 同上列端口格式，或 `tcp://<host>:<port>` |

将[示例](../config/host.yaml.example)复制到 `config/host.yaml` 后，可只读挂载到容器内的 `/etc/host.yaml`。非空的 `network.public_ip` 优先于 `GZ_WS_HOST`。端口由环境变量设置。无效配置会以状态码 1 退出。

每次启动都从原始模板生成公开的 JS。能够读取页面的人也能读取配置的密钥。生产版本忽略 URL 查询参数，防止链接更改连接目标。Vite 开发服务器支持 `host`、`port` 和 `authKey`。

## 多实例

每个查看器使用不同的 `SERVE_PORT`。各 Gazebo 实例使用不同的 WebSocket 端口和 `GZ_PARTITION`，并将查看器指向对应实例。使用 base 管理的 Compose 时，在各自的 `setup.local.toml` 中设置不同的 `[project].name`。

## 兼容性

| 仿真器 | Web 客户端 | 状态 |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic（gz-sim 8、gz-launch 7） | gzweb 3.0.2、支持 WebGL 的 Chromium | 已验证 |
| 其他 Gazebo 版本 | gzweb 3.0.2 | 尚未测试 |

## CI 与发布

每个 PR 和合并队列都会使用 headless Chromium 的软件 WebGL 绘制 Harmonic 的 `shapes.sdf` 场景。

提交 PR 前，请先在本地运行 `bash script/ci/record_demo.sh`，在 `.demo-artifacts/` 中生成并验证 MP4 和 GIF。使用 `gh pr create --attach .demo-artifacts/demo.mp4` 或 `gh pr edit <number> --attach .demo-artifacts/demo.mp4` 附上 MP4。

像 `v1.2.3` 的发布标签会运行相同的 CI、创建 GitHub Release，并发布 `ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3` 镜像。

## 开发与测试

使用 Node.js 24 和 npm 11。运行 `npm ci`、`npm run dev` 或 `npm run build`。另见[测试](test/TEST.md)、[变更记录](changelog/CHANGELOG.md)和[组织设置](ORG_SETUP.md)。
