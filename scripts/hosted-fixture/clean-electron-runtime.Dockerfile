FROM docker.io/library/ubuntu@sha256:0d5255be560e2d2ddcfbfda88549e9e815ef29e7cd7fc62183d5709e6e2963c6

SHELL ["/bin/bash", "-o", "pipefail", "-c"]
# Only the official signed Ubuntu archive participates; no PPA or third-party package.
RUN printf '%s\n' \
      'Types: deb' \
      'URIs: http://archive.ubuntu.com/ubuntu/' \
      'Suites: resolute resolute-updates resolute-security' \
      'Components: main' \
      'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg' \
      > /tmp/diagnostic-ubuntu.sources \
    && apt-get -o Dir::Etc::sourcelist=/tmp/diagnostic-ubuntu.sources -o Dir::Etc::sourceparts=- \
        -o Acquire::AllowInsecureRepositories=false -o APT::Get::AllowUnauthenticated=false \
        -o Acquire::Retries=1 -o Acquire::http::Timeout=15 -o APT::Update::Error-Mode=any update \
    && DEBIAN_FRONTEND=noninteractive apt-get -y --no-install-recommends \
        -o Dir::Etc::sourcelist=/tmp/diagnostic-ubuntu.sources -o Dir::Etc::sourceparts=- \
        -o Acquire::AllowInsecureRepositories=false -o APT::Get::AllowUnauthenticated=false \
        -o Acquire::Retries=1 -o Acquire::http::Timeout=15 install \
        libglib2.0-0t64 libnspr4 libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 \
        libcups2t64 libdbus-1-3 libcairo2 libgtk-3-0t64 libpango-1.0-0 \
        libx11-6 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxrandr2 libgbm1 \
        python3 libexpat1 libxcb1 libxkbcommon0 libudev1 libasound2t64 libatspi2.0-0t64 \
    && dpkg-query -W -f='${binary:Package}\t${Version}\n' | LC_ALL=C sort > /usr/share/diagnostic-runtime-packages.tsv \
    && sha256sum /usr/share/diagnostic-runtime-packages.tsv > /usr/share/diagnostic-runtime-packages.sha256
USER 65532:65532
