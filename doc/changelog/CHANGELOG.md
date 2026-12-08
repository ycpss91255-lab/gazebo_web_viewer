# Changelog

## Unreleased

- Added the Gazebo Harmonic scene viewer with gzweb 3.0.2, automatic connection, and retry status.
- Added boot-time WebSocket configuration, a static runtime image, and host networking without GPU or GUI access.
- Added unit, entrypoint, runtime smoke, and Chromium rendering tests.
- Added merge-queue CI, commit attribution checking, and organization setup instructions.
- Restored tag-triggered GitHub releases and added versioned GHCR runtime publishing after CI.
- Added a required headless Chromium rendering check for PRs and merge groups, with logs on failure.
- Added locally verifiable MP4 and GIF recordings and an inline PR video attachment.
- Updated the WebSocket protobuf and SDF XML parser dependencies within the pinned gzweb integration.
- Added Gazebo stall recovery and terminal authentication errors.
- Added the embedded example, mocked Chromium tests, deployment smoke and shell coverage.
- Added release ancestry and manual republish guards.
- Added required example-image boot and native ARM64 runtime checks, a browser handshake-timeout regression test, and a viewer architecture decision record.
- Added prerequisites to the four viewer READMEs and strengthened the runtime environment documentation and CI shell coverage checks.
