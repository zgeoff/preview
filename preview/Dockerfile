# The server with fake hosts and sample previews, as compose.yaml runs it. The build's context is the
# root of the repo.
FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d

WORKDIR /repo

COPY . .

# the hooks that the prepare script installs need git
RUN bun install --frozen-lockfile --ignore-scripts \
 && mkdir /data

ENV STICKYBEAK_DIR=/data

CMD ["bun", "services/server/src/test-utils/run-preview-server.ts"]
