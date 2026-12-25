# The machine image for impz: impz's base image, which holds Ubuntu and the Docker engine, plus Docker
# Compose. Nothing else belongs here.

FROM ghcr.io/zgeoff/imp-base:9.0.0-rc.12@sha256:712de6f997b264ce8977ffd45c8fb5fc49bfbb3fbbb8c8979861372dd6998732

LABEL org.opencontainers.image.source="https://github.com/zgeoff/stickybeak"

# the exact version, from the Docker apt source that the base sets up
ARG DOCKER_COMPOSE_VERSION=5.8.1-1~ubuntu.26.04~resolute

RUN apt-get update \
 && apt-get install -y --no-install-recommends "docker-compose-plugin=$DOCKER_COMPOSE_VERSION" \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/*
