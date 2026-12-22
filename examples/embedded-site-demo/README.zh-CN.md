# 嵌入 Gazebo 场景

[English](README.md)

此页面在面板内挂载 gz-core 场景。按照[快速入门](../../README.md#quick-start)启动棋盘地面的摆锤世界和 Gazebo WebsocketServer 后，从仓库根目录构建并运行。

```sh
docker build --target example -t gazebo-web-viewer:example .
docker run --rm --init --network host -e EXAMPLE_PORT=8080 gazebo-web-viewer:example
```

打开 http://127.0.0.1:8080，按模拟器配置 `GZ_WS_HOST` / `GZ_WS_PORT` / `GZ_WS_AUTH_KEY`
