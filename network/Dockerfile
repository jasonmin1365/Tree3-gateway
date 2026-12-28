FROM ghcr.io/metacubex/metacubexd-server:v1.281.1@sha256:fca7166417ba70250cccee1c0ed904780c77bacddd96e8be8468e71d0cc8b0f3 AS base

FROM base AS kernel
RUN test "$(uname -m)" = x86_64 && \
    wget -q -O /tmp/kernel.gz https://github.com/MetaCubeX/mihomo/releases/download/v1.19.36/mihomo-linux-amd64-compatible-v1.19.36.gz && \
    echo 'fd5dffb1d8b3a9428fc63b42dc31c7620165cb46a76e0fe313eb1d41ef4d0f69  /tmp/kernel.gz' | sha256sum -c - && \
    gzip -dc /tmp/kernel.gz > /tree3-mihomo && chmod 755 /tree3-mihomo && /tree3-mihomo -v

FROM base
WORKDIR /app/tree3
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=kernel /tree3-mihomo /usr/local/bin/tree3-mihomo
COPY --chmod=755 mihomo.sh /usr/local/bin/tree3-kernel
COPY lib ./lib
COPY public ./public
ENV MIHOMO_BIN=/usr/local/bin/tree3-kernel MIXED_PORT=0
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "lib/server.mjs"]
