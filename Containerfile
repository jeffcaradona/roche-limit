# Pinned to an exact version. "latest", or just "22", can change underneath you,
# and then two runs of the experiment would not be running the same Node.
FROM docker.io/library/node:22.24.0-bookworm-slim

WORKDIR /app

# Copy the package files first. Container builds reuse finished steps, so npm
# only reinstalls when these two files change, not on every code edit.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

# OpenShift ignores this and picks a random user id with group 0. We still set
# it so that plain Podman or Docker doesn't run the app as root. The sessions
# folder is group-writable so that both cases work.
RUN mkdir /sessions && chgrp 0 /sessions && chmod 770 /sessions && chown 1000 /sessions
ENV SESSION_DIR=/sessions
USER 1000

EXPOSE 8080

# Start node directly, not through "npm start". npm would sit in between and
# may not pass on the shutdown signal.
CMD ["node", "src/main.js"]
