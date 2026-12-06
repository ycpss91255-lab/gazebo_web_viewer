FROM osrf/ros:jazzy-desktop-full
RUN apt-get update \
    && apt-get install -y --no-install-recommends ros-jazzy-gz-launch-vendor \
    && rm -rf /var/lib/apt/lists/*
