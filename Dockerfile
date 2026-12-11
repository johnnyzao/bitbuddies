# syntax=docker/dockerfile:1
FROM node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS client
WORKDIR /app
COPY package.json package-lock.json ./
COPY bitbuddies-frontend/package.json ./bitbuddies-frontend/package.json
RUN npm ci --no-audit --no-fund
COPY tsconfig.json LICENSE ./
COPY bitbuddies-frontend ./bitbuddies-frontend
COPY shared ./shared
COPY identity ./identity
COPY circuit/scene ./circuit/scene
COPY circuit/motion-core.mjs ./circuit/motion-core.mjs
COPY scripts/build-circuit-scene.mjs ./scripts/build-circuit-scene.mjs
ARG VITE_CIRCUIT_ENTRY_URL
RUN npm run build:client \
    && cmp LICENSE bitbuddies-frontend/dist/BITBUDDIES-LICENSE.txt \
    && cmp LICENSE bitbuddies-frontend/dist/circuit/assets/BITBUDDIES-LICENSE.txt

FROM client AS gallery-build
COPY tools/build-identity-gallery.mjs ./tools/build-identity-gallery.mjs
COPY LICENSE ./LICENSE
RUN npm run build:gallery

FROM rust:bookworm AS server
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock package.json LICENSE ./
COPY bitbuddies-backend ./bitbuddies-backend
COPY shared/bitbuddies-human-cast.json ./shared/bitbuddies-human-cast.json
COPY shared/bitbuddies-account-palette.json ./shared/bitbuddies-account-palette.json
ARG BITBUDDIES_PUBLIC_DOT_RELAY_URL
ARG BITBUDDIES_PUBLIC_DOT_PLUGIN_URL
ARG BITBUDDIES_MANAGED_OFFICE_ORIGIN
ARG BITBUDDIES_MANAGED_OFFICE_DOMAIN
ARG BITBUDDIES_MANAGED_CIRCUIT_ORIGIN
RUN set -eu; \
    target="$(rustc -vV | sed -n 's/^host: //p')"; \
    cargo fetch --locked --target "$target"; \
    cargo build --locked --release; \
    printf '%s\n' "$target" > /app/target/bitbuddies-cargo-target; \
    cargo metadata --locked --offline --format-version 1 --filter-platform "$target" > /app/target/bitbuddies-cargo-metadata.json

FROM node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS rust-notices
WORKDIR /app
COPY Cargo.lock ./
COPY tools/inventory-rust-licenses.mjs ./tools/inventory-rust-licenses.mjs
COPY tools/rust-license-overrides ./tools/rust-license-overrides
COPY --from=server /app/target/bitbuddies-cargo-target /app/target/bitbuddies-cargo-metadata.json ./metadata/
RUN --mount=from=server,source=/usr/local/cargo/registry/src,target=/usr/local/cargo/registry/src \
    --mount=from=server,source=/app/target/release/bitbuddies-backend,target=/tmp/bitbuddies-backend \
    node tools/inventory-rust-licenses.mjs --target-file metadata/bitbuddies-cargo-target \
      --metadata metadata/bitbuddies-cargo-metadata.json --binary /tmp/bitbuddies-backend --package /app/rust-notices > /tmp/inventory.json

FROM cloudflare/cloudflared@sha256:cfe98613e211b393c5dd7dfd7adc4d302a16d87d7601b5f193edf343cc1e0254 AS tunnel-client

FROM debian:bookworm-slim AS office
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 1000 --create-home bitbuddies \
    && mkdir /data \
    && chown 1000:1000 /data
ENV BITBUDDIES_IN_DOCKER=1 BITBUDDIES_HOST=0.0.0.0 BITBUDDIES_PORT=4747 BITBUDDIES_DATA_DIR=/data BITBUDDIES_USAGE_DIR=/usage
WORKDIR /app
COPY --from=server /app/LICENSE ./LICENSE
COPY --from=client /app/bitbuddies-frontend/dist ./bitbuddies-frontend/dist
COPY --from=rust-notices /app/rust-notices/ ./bitbuddies-frontend/dist/THIRD-PARTY-NOTICES/rust/
COPY --from=server /app/target/release/bitbuddies-backend /usr/local/bin/bitbuddies-backend
COPY --from=tunnel-client /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ADD --chmod=0644 --checksum=sha256:58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd https://raw.githubusercontent.com/cloudflare/cloudflared/2026.12.0/LICENSE /usr/share/doc/cloudflared/LICENSE
USER 1000:1000
EXPOSE 4747 4748
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s CMD ["curl", "--fail", "--silent", "--max-time", "4", "http://127.0.0.1:4747/api/health"]
ENTRYPOINT ["/usr/local/bin/bitbuddies-backend"]

FROM office AS with-gallery
COPY --from=gallery-build /app/dist/gallery/identity /app/bitbuddies-frontend/dist/identity

FROM office AS runtime
