# ADR 0001 — Deliver the Gazebo viewer as a static sidecar

## Status

Accepted.

## Context

Gazebo Harmonic produces the scene, assets and pose updates through the gz-launch WebsocketServer. A browser with WebGL can render those messages with gzweb. The Gazebo simulator and viewer therefore have separate build and deployment lifecycles.

## Decision

The viewer builds the standalone scene app in `scene-build` and serves its static bundle from `runtime`. At container startup the entrypoint injects the configured WebSocket target into the bundle. The browser opens a direct connection to that target. Its device performs the rendering, so the sidecar can run without GPU access.

The `devel` stage provides the Vite development server. The `example` stage serves an embedded scene panel using the same client and boot-time configuration, with its own `EXAMPLE_PORT`. The `devel-test`, `runtime-test` and `e2e-test` stages exercise development checks, static service and browser behavior.

The companion Gazebo repo owns the producer and its network protocol in the `stream` stage. This repo owns the browser integration with that protocol. Changes at the protocol boundary need verification with the real Harmonic producer as well as the browser fixture.

The viewer release workflow publishes the AMD64 `runtime` image to GHCR. The Gazebo post-run hook starts the viewer for a detached `stream` container using the pinned `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` image reference. Operators can use `GZ_VIEWER_IMAGE` to select a different image. The hook supplies the stream and viewer ports, uses host networking, and mounts the host YAML read-only when present. The post-stop hook removes that project's sidecar.

## Consequences

The browser needs network access to both the HTTP viewer and the simulator's WebSocket endpoint. Each simulator instance can supply its own viewer and stream ports. Upgrading a simulator's default viewer requires updating its image pin after verifying interoperability.
