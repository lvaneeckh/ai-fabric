---
hide:
  - navigation
---

# AI Fabrics

Welcome to **AI Fabrics**: a deep dive into the network **fabrics that
interconnect GPUs** inside modern AI data centers. Each chapter pairs a
plain-language walkthrough of the *why* and the *how* with a
[Containerlab](https://containerlab.dev) topology you can spin up on a single
machine and break things in.

The goal is a growing tour of the AI-networking landscape. We
start with one of the most common building blocks, a **rail-optimized design
with two stripes**, and more designs (rail-only, multi-plane, …) will follow.

## What is an "AI fabric"?

Training and inference for large models spread a single job across hundreds or
thousands of GPUs. Those GPUs constantly exchange gradients and activations
using collective operations (all-reduce, all-to-all, …). The network that
carries that traffic is the **back-end fabric**, and it looks very different
from a classic enterprise or cloud data-center network:

- **East–west, not north–south.** Almost all traffic is GPU-to-GPU. A slow or
  lossy link doesn't just hurt one flow: it stalls the *entire* collective and
  leaves expensive accelerators idle.
- **RDMA over Ethernet (RoCEv2).** GPUs talk directly to each other's memory,
  bypassing the CPU. This demands a **lossless or near-lossless** network built
  from PFC, ECN and DCQCN rather than TCP's tolerance for drops.
- **Elephant flows.** A handful of very large, long-lived flows must be spread
  perfectly across every available path, so **load balancing and a
  non-blocking topology** matter far more than raw port count.
- **A separate front-end.** Storage, management, in-band telemetry and
  general-purpose tenant traffic ride a second, more conventional
  EVPN/VXLAN fabric so they never contend with the GPU back-end.

Getting these properties right (topology, addressing, routing, and above all
**congestion control**) is what this project is about.

## The reference architecture

The lab that accompanies these docs is a fully-configured, rail-optimized fabric
built entirely from [Nokia SR Linux](https://learn.srlinux.dev) nodes and Linux
"GPU server" stand-ins, orchestrated by Containerlab.

=== "Rail-optimized design"
    {{ clab_topology(clab="assets/lab/rail-optimized.clab.yml", annotations="assets/lab/rail-optimized.clab.yml.annotations.json", title="Rail-optimized reference topology: RoCEv2 back-end (two stripes) and EVPN/VXLAN front-end", height="720px") }}


=== "Rail-only design"
    /// info | Coming soon!
    
    ///

=== "Multi-plane design"
    /// info | Coming soon!
    
    ///

At a glance the topology contains:

| Plane | Role | Nodes |
| --- | --- | --- |
| **Back-end** | RoCEv2 GPU fabric | 2 spines + 8 leaves (2 stripes × 4 leaves) |
| **Front-end** | EVPN/VXLAN storage & tenant fabric | 2 spines + 2 leaves |
| **Compute** | GPU-server stand-ins | 8 Linux hosts (4 per stripe) |

Every switch is a Nokia 7220 IXR (H5 / D5), every back-end link runs at 400G,
and the whole thing boots from the startup configs in this repository.

## How to use these docs

The material is meant to be read **and** run. A good path through it:

1. **[Getting Started with the Lab](rail-optimized-design/lab.md)**: deploy the
   topology, verify the fabric, generate traffic, and explore the configuration responsible for congestion control.
2. **[Network Design](rail-optimized-design/design/index.md)**: what
   "rail-optimized" and "stripes" actually mean, how the front-end and back-end
   planes divide the work, and the topology, addressing and eBGP routing of the
   [back-end](rail-optimized-design/design/backend.md) and
   [front-end](rail-optimized-design/design/frontend.md) fabrics.
3. **[QoS & Congestion Control](qos.md)**: the heart of any RoCE fabric,
   whatever its topology: PFC, ECN, and how they combine into **DCQCN**, walked
   through on the real SR Linux config.

/// tip | New to the topic?
Deploy the lab first, then read the design and QoS chapters with the running
fabric open side-by-side: every configuration snippet in the theory maps
directly to a `set` command you can inspect on a running node.
///

## Feedback

Spotted an error, or is there a design or topic you'd like covered? Open an
issue on [GitHub](https://github.com/lvaneeckh/ai-fabrics).
