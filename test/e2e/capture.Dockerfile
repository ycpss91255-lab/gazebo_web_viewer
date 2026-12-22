ARG BROWSER_IMAGE
FROM ${BROWSER_IMAGE}
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg xauth \
    && rm -rf /var/lib/apt/lists/*
