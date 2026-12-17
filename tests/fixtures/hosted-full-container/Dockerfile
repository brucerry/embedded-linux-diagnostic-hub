FROM ubuntu:jammy-20261214.1@sha256:9040fa528ca1bf83869d9572c53fa2047335e980ac5606774b369d3363d97591 AS packed-observer
RUN apt-get -o Acquire::Retries=0 update && apt-get -o Acquire::Retries=0 install -y --no-install-recommends gcc make libzstd-dev=1.4.8+dfsg-3build1
COPY squashfs-source/ /audit-source/
RUN make -C /audit-source/squashfs-tools -j2 COMP_DEFAULT=zstd GZIP_SUPPORT=0 ZSTD_SUPPORT=1 XZ_SUPPORT=0 LZO_SUPPORT=0 LZ4_SUPPORT=0 XATTR_SUPPORT=0 unsquashfs
FROM ubuntu:jammy-20261214.1@sha256:9040fa528ca1bf83869d9572c53fa2047335e980ac5606774b369d3363d97591
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get -o Acquire::Retries=0 update && apt-get -o Acquire::Retries=0 install -y --no-install-recommends gcc-11=11.4.0-1ubuntu1~22.04.5 cpp-11=11.4.0-1ubuntu1~22.04.5 gcc-11-base=11.4.0-1ubuntu1~22.04.5 libgcc-11-dev=11.4.0-1ubuntu1~22.04.5 libc6=2.35-0ubuntu3.19 libc6-dev=2.35-0ubuntu3.19 libc-dev-bin=2.35-0ubuntu3.19 binutils=2.38-4ubuntu2.14 binutils-x86-64-linux-gnu=2.38-4ubuntu2.14 xz-utils python3 file ca-certificates
RUN if [ ! -e /usr/bin/cc ] && [ ! -L /usr/bin/cc ]; then ln -s gcc-11 /usr/bin/cc; fi && test "$(readlink -f /usr/bin/cc)" = /usr/bin/x86_64-linux-gnu-gcc-11
COPY node.tar.xz /tmp/node.tar.xz
RUN printf '%s  %s\n' fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6 /tmp/node.tar.xz | sha256sum -c --status - && mkdir -m 755 /opt/node && tar -xJf /tmp/node.tar.xz --strip-components=1 --no-same-owner --no-same-permissions -C /opt/node && rm /tmp/node.tar.xz
COPY --chown=10001:10001 source/ /case/product/
COPY --chown=10001:10001 compiler.sha256 /case/compiler.sha256
COPY --chown=10001:10001 check.sh /case/check.sh
COPY --chown=10001:10001 observe/ /case/observe/
RUN install -d -m 700 -o 10001 -g 10001 /case/scratch
COPY --from=packed-observer /audit-source/squashfs-tools/unsquashfs /opt/hub-unsquashfs
RUN ldd /opt/hub-unsquashfs | tee /tmp/observer-ldd && ! grep -q "not found" /tmp/observer-ldd && rm /tmp/observer-ldd
USER 10001:10001
ENTRYPOINT ["/bin/bash","/case/check.sh"]
