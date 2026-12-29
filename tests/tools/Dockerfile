# 測試專用映像，由 test.sh 建立。以 core 的測試映像為基礎（../core/tests/tools/Dockerfile）。
ARG PHP=8.5
FROM matrix-core-test:${PHP} AS unit
COPY --from=node:22-bullseye-slim /usr/local/bin/node /usr/local/bin/node

FROM unit AS browser
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-noto-cjk \
 && rm -rf /var/lib/apt/lists/*
COPY composer.json /opt/adminlte/
RUN composer update -q --no-interaction -d /opt/adminlte
ENV ADMINLTE_VENDOR=/opt/adminlte/vendor/almasaeed2010/adminlte
