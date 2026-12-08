# Install packages and dependencies
FROM node:24-slim AS runtime
ARG PACKAGE_VERSION=latest

# The cache dir is pinned to /opt/doc-detective so the pre-warm step at image
# build time isn't lost to a per-boot /tmp wipe at runtime. Auto-update is off
# because the image is the authoritative version-bump signal — image releases
# bump doc-detective, not runtime self-update. SKIP_BROWSER_UPDATE does the same
# for the pre-installed browsers (ADR 01209).
#
# The image's own defaults live in a user config, the lowest config layer, so
# any project config, environment variable, or flag overrides them (ADR 01165).
# XDG_CONFIG_HOME is pinned so the file is still found when a CI system moves
# HOME, as GitHub `container:` jobs do. The only default: the container is the
# sandbox, so steps marked unsafe run.
ENV DEBIAN_FRONTEND=noninteractive \
    XDG_CONFIG_HOME=/etc/doc-detective-xdg \
    DOC_DETECTIVE_CACHE_DIR=/opt/doc-detective \
    DOC_DETECTIVE_SKIP_AUTO_UPDATE=1 \
    DOC_DETECTIVE_SKIP_BROWSER_UPDATE=1

RUN mkdir -p /etc/doc-detective-xdg/doc-detective \
    && echo '{"allowUnsafeSteps": true}' > /etc/doc-detective-xdg/doc-detective/config.json

LABEL authors="Doc Detective" \
    description="The official Docker image for Doc Detective. Keep your docs accurate with ease." \
    version=$PACKAGE_VERSION \
    maintainer="manny@doc-detective.com" \
    license="AGPL-3.0" \
    homepage="https://www.doc-detective.com" \
    repository="https://github.com/doc-detective/doc-detective" \
    source="https://github.com/doc-detective/doc-detective" \
    documentation="https://www.doc-detective.com" \
    vendor="Doc Detective"

# Install essential dependencies for building Node.js packages
RUN apt-get update \
    && apt-get install -y --no-install-recommends software-properties-common curl xz-utils unzip \
    ca-certificates fonts-liberation libasound2 libatk-bridge2.0-0 \
    libatk1.0-0 libcairo2 libcups2 libdbus-1-3 libexpat1 libfontconfig1 libgbm1 libglib2.0-0 \
    libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 libx11-6 libx11-xcb1 libxcb1 \
    libxcomposite1 libxcursor1 libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 libxss1 \
    libxtst6 ffmpeg xvfb wget xdg-utils \
    default-jre \
    python3 python3-pip python3-venv \
    && update-ca-certificates \
    && apt-get autoclean -y \
    && apt-get autoremove -y \
    && rm -rf /var/lib/apt/lists/*

# Install Doc Detective from NPM. By default its postinstall pre-installs the
# heavy deps (browsers, ffmpeg, webdriverio, appium, sharp) into
# DOC_DETECTIVE_CACHE_DIR (set above), so this `npm install -g` already warms
# the cache. The follow-up `doc-detective install all` is then an idempotent
# safety net — and the cache pre-warm path for older versions whose postinstall
# predates the auto-install.
#
# Detect whether the installed CLI has the new `install <subcommand>`
# surface by grepping for it in the root `--help` output. Older versions
# exit 0 from `--help` regardless of whether a subcommand exists, so
# `install --help` isn't a useful availability probe; matching the
# command line in root help text IS reliable. Real `install all`
# failures (transient npm errors, partial cache writes) then propagate
# normally and fail the build instead of being swallowed.
#
# A CI build of a pull request has nothing to gain from installing the last
# PUBLISHED package — that image can't show whether the change under review
# works. `scripts/build.cjs --local-package=<tarball>` stages a locally packed
# tarball into `.local-package/`, and the install below prefers it when it's
# there. The directory is always present (a committed `.gitkeep`, plus
# `ensureLocalPackageDir`) because COPY fails on a missing source, and a build
# that wasn't asked for a local package clears it so a registry build stays a
# registry build. See src/container/scripts/localPackage.cjs and ADR 01097.
COPY .local-package/ /tmp/local-package/

RUN if ls /tmp/local-package/*.tgz >/dev/null 2>&1; then \
      echo "[build] installing the locally packed $(ls /tmp/local-package/*.tgz) instead of doc-detective@$PACKAGE_VERSION"; \
      npm install -g /tmp/local-package/*.tgz; \
    else \
      npm install -g doc-detective@$PACKAGE_VERSION; \
    fi \
    && if doc-detective --help 2>&1 | grep -qE "^[[:space:]]*(doc-detective(\.js)? )?install "; then \
         doc-detective install all --yes; \
       else \
         echo "[postinstall] doc-detective install all unavailable in $(doc-detective --version 2>/dev/null || echo 'unknown'); skipping cache pre-warm."; \
       fi

# Every built-in language's pinned toolchain, so `runCode` runs with no
# download (ADR 01260). Its own layer, so it's cached apart from the npm
# install. A version without `install languages` skips it.
RUN if doc-detective install --help 2>&1 | grep -qE "^[[:space:]]*languages([[:space:]]|$)"; then \
      doc-detective install languages --yes; \
    else \
      echo "[build] doc-detective install languages unavailable in $(doc-detective --version 2>/dev/null || echo 'unknown'); skipping."; \
    fi

# Repair a sharp/libvips version mismatch in the installed tree. Some published
# versions pin `@img/sharp-libvips-linux-*` at a newer release than `sharp`'s
# own platform package needs; npm hoists the newer libvips to the top level,
# the prebuilt `sharp-linux-*.node` RPATH resolves to it, and the load fails
# with "libvips-cpp.so.<ver>: cannot open shared object file" — crashing any run
# that touches an image step. Detect the broken load and pin the top-level
# libvips back to the version `@img/sharp-linux-<arch>` declares, then re-verify.
# Guarded on a present-but-unloadable sharp, so it is a no-op both when sharp is
# healthy and when it is deferred to the lazy runtime cache (not installed here).
RUN DD=/usr/local/lib/node_modules/doc-detective; \
    if [ -d "$DD/node_modules/sharp" ] && ! ( cd "$DD" && node -e "require('sharp')" ) >/dev/null 2>&1; then \
      case "$(uname -m)" in x86_64) CPU=x64 ;; aarch64) CPU=arm64 ;; *) CPU="" ;; esac; \
      if [ -z "$CPU" ]; then \
        echo "[sharp] ERROR: unsupported architecture $(uname -m); supported: x86_64, aarch64" >&2; \
        exit 1; \
      fi; \
      LV="@img/sharp-libvips-linux-$CPU"; \
      REQ="$(node -p "require('$DD/node_modules/@img/sharp-linux-$CPU/package.json').optionalDependencies['$LV']")"; \
      echo "[sharp] libvips mismatch detected; pinning $LV@$REQ for linux/$CPU"; \
      npm install --prefix "$DD" --no-save --include=optional --os=linux --cpu="$CPU" --libc=glibc "$LV@$REQ"; \
      ( cd "$DD" && node -e "const s=require('sharp'); console.log('[sharp] verified OK, libvips', s.versions.vips)" ); \
    fi

# Preinstall the Android toolchain on amd64: SDK, emulator, the newest Google
# APIs x86_64 system image, and the default AVD (ADR 01261). Users boot it with
# `docker run --device /dev/kvm`. Google publishes no Linux arm64 emulator, so
# arm64 skips it, as do older versions without `install android`.
ARG TARGETARCH
RUN if [ "$TARGETARCH" != "amd64" ]; then \
      echo "[android] no Linux $TARGETARCH emulator; skipping the Android toolchain."; \
    elif doc-detective install --help 2>&1 | grep -qE "^[[:space:]]*android"; then \
      doc-detective install android --yes \
        && ls /opt/doc-detective/android-sdk/system-images/*/*/x86_64/system.img \
        && test -f /root/.android/avd/doc-detective.ini; \
    else \
      echo "[android] doc-detective install android unavailable in $(doc-detective --version 2>/dev/null || echo 'unknown'); skipping."; \
    fi

# Install DITA-OT
ARG DITA_OT_VERSION=4.3.4
RUN curl -fSL https://github.com/dita-ot/dita-ot/releases/download/${DITA_OT_VERSION}/dita-ot-${DITA_OT_VERSION}.zip -o /tmp/dita-ot.zip \
    && unzip /tmp/dita-ot.zip -d /opt \
    && mv /opt/dita-ot-${DITA_OT_VERSION} /opt/dita-ot \
    && rm /tmp/dita-ot.zip

# Add DITA-OT to PATH
ENV PATH="/opt/dita-ot/bin:${PATH}"

# Check versions of installed packages
RUN node -v \
    && npm -v \
    && java -version \
    && python3 --version \
    && pip3 --version \
    && dita --version

# Create app directory
WORKDIR /app

# Default entrypoint runs the doc-detective CLI directly so `docker run`
# users get the existing behavior. The doc-detective.com platform
# overrides this to `doc-detective runner` via the Fly
# Machine `init.entrypoint` field.
ENTRYPOINT [ "npx", "doc-detective" ]

# Set default command
CMD []
