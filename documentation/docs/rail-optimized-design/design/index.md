# Network Design

This is the first design in the AI Fabrics journey: a **rail-optimized back-end
fabric with two stripes**, paired with a conventional **EVPN/VXLAN front-end**.
This page explains the vocabulary (*rails*, *stripes*, *front-end* vs
*back-end*), then covers what the two planes have in common: the hardware, the
full node inventory and the shared routing choices. The per-plane engineering
detail splits into two pages:

- **[Back-end Network →](backend.md)**: the routed IPv6 RoCEv2 fabric that
  carries GPU-to-GPU traffic.
- **[Front-end Network →](frontend.md)**: the EVPN/VXLAN fabric for storage,
  management and tenant traffic.

The congestion control that makes the back-end lossless is shared by every
back-end design and lives in the dedicated [QoS & Congestion
Control](../../qos.md) chapter.

## GPU servers, NICs and rails

A modern AI server (think DGX/HGX-class) holds **8 GPUs**, and each GPU is paired
with its own high-speed NIC dedicated to the back-end fabric. That gives every
server **8 back-end NICs**, one per GPU, plus a couple of ordinary NICs for the
front-end (storage, management).

A **rail** is the set of links that connect the *same NIC position* on every
server up to *one* leaf switch. In other words:

- GPU 0 / NIC 0 on **every** server connects to **leaf 1** → that's *rail 0*.
- GPU 1 / NIC 1 on every server connects to **leaf 2** → *rail 1*.
- …and so on, one rail per NIC index.

/// note | Why "rail-optimized"?
Collective libraries (NCCL/RCCL) are rail-aware: a GPU prefers to send traffic
out of its *own* NIC to its *own* rail. When two GPUs at the **same rail index**
on different servers talk, their traffic reaches a common leaf in a **single
hop** and never has to climb to the spine. The spine is only needed for the
less-common cross-rail traffic. Aligning GPUs, NICs and leaves into rails is
what keeps the majority of collective traffic fast and local.
///

{{ diagram(path="../images/rails.drawio", title="Backend Rail Concept") }}


/// info | The lab uses the industry standard Scalable Unit Enterprise Reference Architecture
Typically GPU servers are grouped in scalable units (SU) of 4. In this topology, each leaf switch supports 2 rails. Therefore, per stripe, there are 4 leaf switches, each supporting 2 rails (0+4, 1+5, 2+6, 3+7)
The exact port map is in shown above, and detailed on the [back-end page](backend.md).
{{ diagram(path="../images/reference-architecture.drawio", title="Backend Rail Concept - Enterprise Reference Architecture") }}
///

## Stripes: scaling past one rail set

One set of rails (one leaf per NIC index) can only host as many servers as a
leaf has downlink ports. To grow the cluster you replicate the entire leaf set
into another **stripe**, a self-contained group of leaves serving its own set
of servers.

- **Stripe 1**: leaves `be-stripe1-leaf1..4` serving `server1..4`.
- **Stripe 2**: leaves `be-stripe2-leaf1..4` serving `server5..8`.

Within a stripe, same-rail traffic stays one hop away. To reach a GPU in
*another* stripe, or a different rail in the same stripe, traffic goes
**up to a shared spine and back down**. The spines are the **stripe connectors**
that glue the pods together into one fabric.

{{ clab_topology(clab="assets/lab/rail-optimized.clab.yml", annotations="assets/lab/rail-optimized.clab.yml.annotations.json", title="Rail-optimized reference architeture: RoCEv2 back-end (two stripes) and EVPN/VXLAN front-end", height="720px") }}

## Two Fabrics: front-end and back-end

A production AI cluster runs **two independent fabrics**, and this lab models
both:

| | Back-end fabric | Front-end fabric |
| --- | --- | --- |
| **Purpose** | GPU-to-GPU RDMA (training/inference collectives) | Storage, management, tenant east-west / north-south |
| **Transport** | RoCEv2, lossless | Standard IP, TCP-tolerant |
| **Topology** | Rail-optimized, 2 stripes, non-blocking | Leaf–spine |
| **Data plane** | Routed IPv6 (L3 to the host) | EVPN/VXLAN (L2 + L3 overlay) |
| **Host attach** | 8 NICs, two per rail | 2 NICs, LACP bond (ESI multihoming) |
| **Congestion control** | PFC + ECN + DCQCN | none required |

Keeping them separate means a storage checkpoint burst can never steal buffer
from a gradient all-reduce, and the two planes can be engineered, scaled and
troubleshooted independently.

## Design goals recap

Everything in this design serves four goals, revisited throughout the chapter:

1. **Non-blocking**: 1:1 subscription so no leaf can be a bottleneck.
2. **Lossless**: RoCEv2 needs PFC + ECN + DCQCN to avoid drops under load.
3. **Perfectly load-balanced**: ECMP across all spine paths for the elephant
   flows.
4. **Operationally simple**: eBGP everywhere, IPv6 unnumbered fabric links,
   SLAAC to the hosts, minimal per-node state.

## Hardware

Every switch in the lab is a **Nokia 7220 IXR** fixed platform running SR Linux
`26.3.1`, emulated in Containerlab using the SRL docker image `ghcr.io/nokia/srlinux:26.3.1`:

| Role | Platform | Notes |
| --- | --- | --- |
| Back-end spine | `7220-IXR-H5-64O` | 64 × 800G |
| Back-end leaf | `7220-IXR-H5-64O` | 64 × 800G |
| Front-end spine | `7220-IXR-H5-64O` | 64 × 800G |
| Front-end leaf | `7220-IXR-D5` | 32 × 400G access leaf |

The eight "GPU servers" are `ghcr.io/srl-labs/network-multitool` Linux
containers. Each has **8 back-end NICs** (`eth1`–`eth8`) and **2 front-end NICs**
(`eth9`, `eth10`).

## Node inventory

| Node | Mgmt IPv4 | Fabric | Role |
| --- | --- | --- | --- |
| `fe-spine1` / `fe-spine2` | .14 / .15 | Front-end | Spine |
| `fe-leaf1` / `fe-leaf2` | .16 / .17 | Front-end | Leaf (ESI multihoming) |
| `be-spine1` / `be-spine2` | .18 / .19 | Back-end | Spine / stripe connector |
| `be-stripe1-leaf1..4` | .20–.23 | Back-end | Stripe 1 leafs (rails 0–3) |
| `be-stripe2-leaf1..4` | .24–.27 | Back-end | Stripe 2 leafs (rails 0–3) |
| `server1..8` | .28–.35 | Both | GPU-server stand-ins |

(Management addresses are on the `172.20.20.0/24` Containerlab bridge.)

## Common design choices

Both planes are built as **eBGP leaf–spine** fabrics, but they differ in what
they carry. The shared principles:

### eBGP everywhere, unique AS per device

There is no IGP. Every device runs eBGP and owns a unique private ASN, so the AS
path itself encodes the fabric topology and prevents loops. The back-end uses
one AS block, the front-end another (see each page for the exact numbering).

### Dynamic BGP neighbors

Rather than hand-configuring dozens of peers, each fabric interface uses
**BGP dynamic neighbors** with an `allowed-peer-as` range. A leaf accepts any
spine that shows up in the spine AS; a spine accepts any leaf whose AS falls in
the leaf range. Adding a leaf is then just cabling plus a startup config. No
spine-side edits.

```srl
# back-end spine: accept any leaf in the stripe-leaf AS range on every fabric port
set / network-instance default protocols bgp dynamic-neighbors interface ethernet-1/1/1.0 \
    peer-group leafs allowed-peer-as [ 65111..65124 ]
```

### ECMP for the elephant flows

AI collectives produce a few enormous flows. With multiple equal-cost spine
paths, BGP multipath spreads them across every uplink. The back-end relies on
L3 ECMP across spine paths.

### 400G breakout links

Back-end 400G ports are broken out (`breakout-mode`) so a single physical port
presents two logical 400G sub-ports. This is how each leaf reaches a
**1:1, non-blocking** ratio of downlink to uplink capacity, detailed on the
[back-end page](backend.md#leaf-port-budget-non-blocking-11-subscription).

Next: **[Back-end Network →](backend.md)**
