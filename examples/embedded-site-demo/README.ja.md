# Gazebo シーンの埋め込み

[English](README.md)

gz-core のシーンをページ内のパネルに表示します。[クイックスタート](../../README.md#quick-start)に従って、市松模様の振り子ワールドと Gazebo WebsocketServer を起動し、リポジトリのルートでビルドして実行します。

```sh
docker build --target example -t gazebo-web-viewer:example .
docker run --rm --init --network host -e EXAMPLE_PORT=8080 gazebo-web-viewer:example
```

http://127.0.0.1:8080 を開き、シミュレーターに合わせて設定します。 `GZ_WS_HOST` / `GZ_WS_PORT` / `GZ_WS_AUTH_KEY`
