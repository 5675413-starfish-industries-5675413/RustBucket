# Controlled Linux host: preparation gate

Status: **blocked — no prepared host available**, confirmed by the user on
November 29, 2026. Nothing in this document is evidence of a Linux benchmark.
GitHub CI has passed correctness checks, but hosted CI timing must not be used as
performance evidence. Existing Mac results remain exploratory and separate.

Before remote work can start, supply an authorized SSH alias/hostname, account,
working directory and access constraints for a dedicated Linux x86_64 machine.
Provisioning, spending, public exposure or privileged system changes are not
implied by this checklist.

The first remote inspection must record:

- OS/kernel, CPU model/topology, memory and virtualization/shared-host status;
- storage device/filesystem/mount options and free space for all independent DBs,
  raw ledgers, build outputs and archives; size the actual local raw artifacts
  before reserving capacity rather than relying on compressed ZIP sizes;
- available toolchain/build prerequisites and exact Node/npm/Rust/k6/Python pins;
- current power/governor/thermal state and competing load, plus the controls that
  can actually remain stable during matched repetitions;
- service/generator placement, loopback or fixed network route, process-inspection
  permission, and sufficient generator/sampler headroom;
- a reserved uninterrupted collection window and durable evidence destination.

After access is established, first run the unchanged correctness/recovery/interop
suite. Build the frozen A and B sources on that host, record actual binary hashes,
compiler/native SQLite versions and compile flags, and review Linux provenance.
Do not bypass the existing Mac-specific binary hash checks or overwrite their
evidence. A versioned provenance mechanism is a prerequisite for Linux collection.

Then calibrate the generator and sampler, choose/predeclare rates and SLOs,
review and commit a Linux-specific protocol, and only then collect interleaved
replications with independent DB verification. The existing Mac controller is
intentionally platform/power-specific; do not relabel its plan as a Linux plan.

M1 and M2 are distinct maintenance implementations. Decide explicitly whether a
later experiment asks A/B, B/M2 or another question; never mix maintenance with frozen B
measurements or carry a Mac capacity ranking onto the new host. No claim follows
until that host's preparation, calibration and measurement gates actually pass.
