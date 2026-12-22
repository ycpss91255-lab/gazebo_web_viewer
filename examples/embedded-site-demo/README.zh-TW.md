# 嵌入 Gazebo 場景

[English](README.md)

此頁在面板內掛載 gz-core 場景。依照[快速入門](../../README.md#quick-start)啟動棋盤地板的單擺世界與 Gazebo WebsocketServer 後，從儲存庫根目錄建置及執行。

```sh
docker build --target example -t gazebo-web-viewer:example .
docker run --rm --init --network host -e EXAMPLE_PORT=8080 gazebo-web-viewer:example
```

開啟 http://127.0.0.1:8080，依模擬器設定 `GZ_WS_HOST` / `GZ_WS_PORT` / `GZ_WS_AUTH_KEY`
