# What the films are made with (online-copy/make-films/README.md): Debian's own Chromium, its Mesa for Intel graphics, ffmpeg, Python for the page's service, and Node. All from Docker's and Debian's own places.
FROM node:24-bookworm-slim AS node
FROM debian:trixie-slim
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends chromium ffmpeg python3 python3-numpy ca-certificates \
      libgl1-mesa-dri libegl1 libgles2 mesa-vulkan-drivers mesa-utils-bin fonts-inter fonts-dejavu-core fonts-liberation2 && rm -rf /var/lib/apt/lists/*
