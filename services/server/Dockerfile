# The server image: the bundle that npm ships, on Bun's slim image. It is for an impz host, since the
# container has no Docker to make machines with. The build's context is the root of the repo.

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build

WORKDIR /repo

COPY . .

# the hooks that the prepare script installs need git
RUN bun install --frozen-lockfile --ignore-scripts \
 && bun run --cwd services/server build

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d

LABEL org.opencontainers.image.source="https://github.com/zgeoff/stickybeak"
LABEL org.opencontainers.image.licenses="MIT"

COPY --from=build /repo/services/server/dist /app
COPY --from=build /repo/LICENSE /app/LICENSE

# the database's folder, and the one folder the server writes
RUN mkdir /data && chown bun:bun /data
VOLUME /data

# the bun user, by number, so a host can tell it is not root
USER 1000:1000
WORKDIR /data

EXPOSE 8417

# the config's apiListen must keep port 8417
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --start-interval=1s \
  CMD ["bun", "-e", "process.exit((await fetch('http://127.0.0.1:8417/health')).ok ? 0 : 1)"]

ENTRYPOINT ["bun", "/app/stickybeak-server.js"]
