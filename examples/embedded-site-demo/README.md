# Embedded Gazebo scene

[繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

The example page mounts the same gz-core scene client inside a panel. Start the checkerboard pendulum and its Gazebo WebsocketServer using the [quick start](../../README.md#quick-start). Build and serve the example from the repository root.

```sh
docker build --target example -t gazebo-web-viewer:example .
docker run --rm --init --network host -e EXAMPLE_PORT=8080 gazebo-web-viewer:example
```

Open http://127.0.0.1:8080 and use the viewer's `GZ_WS_HOST`, `GZ_WS_PORT` and `GZ_WS_AUTH_KEY` settings for your producer.
