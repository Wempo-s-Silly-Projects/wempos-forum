# Copyright 2026 ItsWempo
#
# This file is part of Wempo's Forum.
#
# Wempo's Forum is free software: you can redistribute it and/or modify it
# under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful, but
# WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the
# GNU Affero General Public License along with this program.  If not,
# see <https://www.gnu.org/licenses/>.
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 ItsWempo
#
# The self-hosted forum as a container image. Same runtime as install.sh:
# Node from nodejs.org, pnpm, and the Anubis CAPTCHA built from source with
# Go, each checked against a published or pinned checksum (deploy/versions.env).
#
#   cd deploy && docker compose up -d --build     (forum + Caddy for HTTPS)
#
# Data lives in the volume at /var/lib/wempos-forum. Owner commands:
#   docker compose exec forum forumctl help       (see docs/self-hosting.md)

# Build stage only. Override it to use a mirror; the runtime stage below is
# always the pinned image.
ARG BUILD_BASE=debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979

FROM ${BUILD_BASE} AS build
ARG TARGETARCH
SHELL ["/bin/bash", "-Eeuo", "pipefail", "-c"]
RUN apt-get update -qq \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends ca-certificates curl xz-utils libatomic1 >/dev/null \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY deploy/versions.env ./versions.env
# The same downloads and checksum checks as install.sh.
RUN . ./versions.env \
  && case "${TARGETARCH:-amd64}" in amd64) ARCH=x64; GOARCH=amd64 ;; arm64) ARCH=arm64; GOARCH=arm64 ;; *) echo "unsupported arch $TARGETARCH" >&2; exit 1 ;; esac \
  && fetch() { curl -fsSL --retry 3 --retry-delay 2 -o "$2" "$1"; } \
  && file="node-v$NODE_VERSION-linux-$ARCH.tar.xz" \
  && fetch "https://nodejs.org/dist/v$NODE_VERSION/$file" "$file" \
  && fetch "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" node.sums \
  && grep " $file\$" node.sums | sha256sum -c --quiet - \
  && mkdir -p /opt/node && tar -xJf "$file" -C /opt/node --strip-components=1 && rm "$file" \
  && want="$([ "$ARCH" = x64 ] && echo "$PNPM_SHA256_X64" || echo "$PNPM_SHA256_ARM64")" \
  && fetch "https://github.com/pnpm/pnpm/releases/download/v$PNPM_VERSION/pnpm-linux-$ARCH.tar.gz" pnpm.tgz \
  && echo "$want  pnpm.tgz" | sha256sum -c --quiet - \
  && mkdir -p /opt/pnpm && tar -xzf pnpm.tgz -C /opt/pnpm && rm pnpm.tgz \
  && file="go$GO_VERSION.linux-$GOARCH.tar.gz" \
  && fetch "https://go.dev/dl/$file" "$file" \
  && want="$(curl -fsSL "https://go.dev/dl/?mode=json&include=all" | /opt/node/bin/node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const r of JSON.parse(s))for(const f of r.files)if(f.filename===process.argv[1]){console.log(f.sha256);return}})' "$file")" \
  && [ -n "$want" ] && echo "$want  $file" | sha256sum -c --quiet - \
  && mkdir -p /opt/go && tar -xzf "$file" -C /opt/go --strip-components=1 && rm "$file"
ENV PATH=/opt/node/bin:/opt/pnpm:/opt/go/bin:$PATH
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.mjs ./
RUN CI=1 pnpm install --prod --frozen-lockfile --ignore-scripts >/dev/null
COPY . .
RUN GOCACHE=/tmp/go-build GOPATH=/tmp/go GOFLAGS=-modcacherw node --no-warnings scripts/build-anubis.js >/dev/null \
  && test -s anubis/build/anubis.wasm \
  && rm -rf node_modules/.cache /tmp/go-build /tmp/go
# Shown by /api/version, and how an update knows the new build is the one
# answering: docker compose build --build-arg COMMIT=$(git rev-parse HEAD)
ARG COMMIT=""
RUN printf '%s\n' "$COMMIT" > COMMIT && node --no-warnings scripts/app-pack.js >/dev/null

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update -qq \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends ca-certificates libatomic1 tzdata >/dev/null \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 10001 forum \
  && useradd --system --uid 10001 --gid forum --home-dir /var/lib/wempos-forum --no-create-home --shell /usr/sbin/nologin forum \
  && mkdir -p /var/lib/wempos-forum/backups \
  && chown -R forum:forum /var/lib/wempos-forum && chmod 750 /var/lib/wempos-forum
COPY --from=build /opt/node /opt/node
COPY --from=build /app /app
COPY --chmod=0755 deploy/container/forumctl.sh /usr/local/bin/forumctl
ENV PATH=/opt/node/bin:$PATH \
    NODE_ENV=production \
    FORUM_APP=/app \
    FORUM_DATA=/var/lib/wempos-forum \
    LISTEN_HOST=0.0.0.0 \
    PORT=8787
USER forum
WORKDIR /var/lib/wempos-forum
VOLUME ["/var/lib/wempos-forum"]
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=4 CMD ["forumctl", "health"]
STOPSIGNAL SIGTERM
ENTRYPOINT ["forumctl"]
CMD ["serve"]
