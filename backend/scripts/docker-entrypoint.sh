#!/bin/sh
set -eu

# Railway mounts volumes as root. Prepare only the upload directory, then drop privileges.
if [ "$(id -u)" = "0" ]; then
    mkdir -p "${UPLOAD_DIR:-/app/uploads}"
    chown node:node "${UPLOAD_DIR:-/app/uploads}"
    exec su-exec node "$@"
fi

exec "$@"
