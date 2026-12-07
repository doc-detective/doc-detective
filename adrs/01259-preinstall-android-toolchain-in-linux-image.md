---
status: accepted
date: 2026-12-06
decision-makers: hawkeyexl
---

# Preinstall the Android toolchain in the Linux container image

## Context and Problem Statement

The official Linux image (`docdetective/docdetective:linux`) preinstalls browsers and drivers with
`doc-detective install all`. That command leaves out the Android toolchain on purpose, because the
download is several GB (ADR 01024). A run inside the image that targets `android` installs the
toolchain on first use: a portable JRE if needed, the command-line tools, platform-tools, the
emulator, a system image, and the default AVD (ADRs 01025 and 01026).

A container is usually thrown away after one run. So every containerized Android run paid that
multi-GB download again, which made the image a poor home for Android tests.

The emulator also needs hardware acceleration. On Linux that's `/dev/kvm`, which a container sees
only when it's started with `--device /dev/kvm`. Without it, Android tests resolve to `SKIPPED`
through the existing host-capability gate.

A probe of the emulator package (37.4.2) in `node:24-slim` with the image's existing apt list found
no unresolved system libraries. The browser dependencies the image already carries cover the
emulator's needs for a headless (`-no-window -gpu swiftshader_indirect`) boot.

Should the image ship the Android toolchain?

## Decision Drivers

* An Android run in the image starts without a multi-GB download.
* Users opt in to the emulator with a standard Docker flag, not a new image or tag.
* The arm64 image doesn't grow for a toolchain it can't run.
* The image stays one tag per OS, as ADR 00140 defines.
* The build fails loudly if the toolchain install breaks.

## Considered Options

* **A. Install the toolchain with `doc-detective install android --yes` in the amd64 build**
  (chosen).
* **B. Add only the emulator's system libraries, and document `--device /dev/kvm`.** The runner
  still downloads the toolchain on first use.
* **C. A separate `:linux-android` tag.**
* **D. Status quo.**

## Decision Outcome

Chosen option: **A**. The Linux Dockerfile runs `doc-detective install android --yes` when the
build's `TARGETARCH` is `amd64`. That installs, under the image's cache directory
(`DOC_DETECTIVE_CACHE_DIR=/opt/doc-detective`):

- `/opt/doc-detective/android-sdk`: command-line tools, platform-tools (`adb`), the emulator, and the
  newest Google APIs `x86_64` system image available when the image was built.
- The default AVD, `doc-detective`, in `/root/.android/avd`.

The image already has a Java runtime (`default-jre`), so no portable JRE downloads. Older
`doc-detective` versions without the `install android` subcommand skip the step, as the
`install all` pre-warm does. A failing `install android` fails the build.

The `linux/arm64` image doesn't get the toolchain. Google publishes no Linux arm64 emulator package,
so the arm64 image can't run an Android emulator.

### User-facing interface

No config keys, flags, environment variables, or messages change. The image gains preinstalled
content, and the docs gain the `--device /dev/kvm` flag.

Invocation ladder:

1. Run Android tests with the emulator. The device boots from the preinstalled AVD, and nothing
   downloads:

   ```bash
   docker run --device /dev/kvm -v .:/app docdetective/docdetective:linux --input /app/android.spec.json
   ```

2. The same command without `--device /dev/kvm`. The container has no hardware acceleration, so each
   Android test is skipped with the existing reason, and the run exits `0`:

   ```text
   Skipped: this host can't run the Android emulator (no KVM/HVF/WHPX hardware acceleration detected, and no emulator is already running). Android tests run on hosts with virtualization enabled, such as a Linux CI runner with KVM.
   ```

3. A CI system that moves `HOME`, such as a GitHub `container:` job. The AVD in `/root/.android/avd`
   isn't found, so the runner creates the default AVD at test time from the preinstalled system
   image. That takes seconds and downloads nothing.

4. The `linux/arm64` image. There's no toolchain. On a host without KVM, Android tests are skipped as
   in rung 2.

### Consequences

* Good, because a containerized Android run no longer downloads the SDK and a system image.
* Good, because opting in is one standard Docker flag.
* Bad, because the amd64 image grows by about 5.7 GB uncompressed.
* Bad, because the system image is whatever was newest at build time. The image tag pins it, as it
  pins the browsers.
* Neutral, because each fresh container still cold-boots the AVD once to take the clean boot
  snapshot (ADR 01106). The snapshot needs KVM, which an image build doesn't have.

### Confirmation

[src/container/test/runTests.test.cjs](../src/container/test/runTests.test.cjs) checks, on the amd64
image, that the emulator, `adb`, an `x86_64` system image, and the default AVD are present. When the
host has `/dev/kvm`, it also runs
[src/container/test/android/android.spec.json](../src/container/test/android/android.spec.json) in the
image with `--device /dev/kvm`, which boots the emulator and opens Settings, and requires it to pass.
GitHub's Linux amd64 runners expose `/dev/kvm` to Docker, so the boot test runs in the image job
of [.github/workflows/docker-build.yml](../.github/workflows/docker-build.yml). That job frees disk
space first, because it can build the larger image twice.

Measured locally: the toolchain layer is 5.7 GB uncompressed, and the boot test took 75 s with it
against 293 s without it, when the run downloaded the toolchain.

## Pros and Cons of the Options

### A. Install the toolchain in the amd64 build

* Good, because Android runs start warm.
* Good, because it reuses `install android`, which every other host uses.
* Bad, because the image is about 5.7 GB larger for users who never test Android.

### B. Libraries and docs only

* Good, because the image stays small.
* Bad, because every container run downloads the toolchain again.
* Neutral, because the probe found no missing libraries, so this option would add only docs.

### C. A separate Android tag

* Good, because users who don't test Android keep a small image.
* Bad, because it doubles the Linux build and publish matrix, and departs from one tag per OS
  (ADR 00140).

### D. Status quo

* Bad, because Android in the container meant a multi-GB download on every run, and nothing told
  users they needed `--device /dev/kvm`.
