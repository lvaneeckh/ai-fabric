# Back-end Network

The back-end is the fabric that matters for AI: it carries **GPU-to-GPU RoCEv2
traffic** and nothing else. It is a **routed IPv6 leaf–spine**, rail-optimized,
built from two stripes joined by two spines. This page covers its topology,
cabling, addressing and routing. The congestion control that makes it *lossless*
is a chapter of its own. See **[QoS & Congestion Control](../../qos.md)**.

## Topology at a glance

{{ diagram(path="../images/backend-topology.drawio", title="Back-end Fabric Topology") }}

- **8 leaves**, four per stripe. Within a stripe, each leaf is a **rail**.
- **2 spines**, each connected to **every** leaf in **both** stripes. They are
  the stripe connectors and the only inter-stripe path.
- **Servers** attach only to the leaves of their own stripe.

## How a GPU server attaches

Each server has 8 back-end NICs (`eth1`–`eth8`). They are spread across the four
leaves of the server's stripe, **two NICs per leaf**, so the server touches every
rail. On the leaf side, each server consumes one physical 400G port broken into
two logical sub-ports:

| Server NIC | Lands on leaf | Leaf sub-port |
| --- | --- | --- |
| `eth1` | leaf1 (rail 0) | `e1-N/1` |
| `eth5` | leaf1 (rail 0) | `e1-N/2` |
| `eth2` | leaf2 (rail 1) | `e1-N/1` |
| `eth6` | leaf2 (rail 1) | `e1-N/2` |
| `eth3` | leaf3 (rail 2) | `e1-N/1` |
| `eth7` | leaf3 (rail 2) | `e1-N/2` |
| `eth4` | leaf4 (rail 3) | `e1-N/1` |
| `eth8` | leaf4 (rail 3) | `e1-N/2` |

…where `N` is the server index within the stripe (server1 → `e1-1`, server2 →
`e1-2`, …). So on `be-stripe1-leaf1`, server1's two rail-0 NICs land on
`ethernet-1/1/1` and `ethernet-1/1/2`.

/// note | Two NICs per leaf ≠ a bond on the back-end
Unlike the front-end, the back-end host links are **not** bonded. Each NIC is an
independent routed endpoint that gets its own IPv6 address by SLAAC. NCCL/RCCL
picks the NIC; the network just routes. Bonding would hide paths from ECMP and
the collective library.
///

## Leaf port budget & non-blocking 1:1 subscription

Each leaf is provisioned so that **downlink capacity equals uplink capacity**,
the definition of a non-blocking fabric:

| Direction | Physical ports | Broken out to | Logical 400G links |
| --- | --- | --- | --- |
| **Downlinks** (to servers) | `e1-1 … e1-4` (4) | ×2 | **8** |
| **Uplinks** (to spines) | `e1-61 … e1-64` (4) | ×2 | **8** |

`e1-61`, `e1-62` go to **be-spine1**; `e1-63`, `e1-64` go to **be-spine2**. That
is 4 logical uplinks to each spine, 8 total, exactly matching the 8 logical
downlinks. No leaf can oversubscribe its spine uplinks, so a rail can never be a
bottleneck.

```srl
# every 400G port is broken into two logical sub-ports
set / interface ethernet-1/1 breakout-mode breakout-port-speed 400G
set / interface ethernet-1/1 breakout-mode num-breakout-ports 2
```

On the **spine** side, 16 physical ports (`e1-1 … e1-16`) each break into two,
for 32 logical ports, 4 per leaf × 8 leaves. Ports `e1-1 … e1-8` face stripe 1,
`e1-9 … e1-16` face stripe 2.

## Addressing: IPv6 only

The back-end is **IPv6-only** and deliberately avoids hand-assigned point-to-point
subnets on the fabric.

### Server-facing downlinks: SLAAC

Each leaf downlink is a `/64` with the leaf as the router. The leaf advertises
the prefix and the server auto-configures (SLAAC), with no per-host addressing to
maintain:

```srl
set / interface ethernet-1/1/1 subinterface 0 ipv6 address fd00:0101:1:1::1/64
set / interface ethernet-1/1/1 subinterface 0 ipv6 router-advertisement \
    router-role prefix fd00:0101:1:1::/64
```

The ULA prefix encodes the topology, `fd00:0{stripe}0{leaf}:{port}:{subport}::/64`:

| Field | Meaning | Example (`fd00:0101:1:2`) |
| --- | --- | --- |
| `01` | stripe number | stripe 1 |
| `01` | leaf number | leaf 1 |
| `1` | leaf downlink port (= server index) | server 1 |
| `2` | sub-port / connector | second NIC of the pair |

### Fabric links: unnumbered

Leaf↔spine links carry **no global IPv6 address at all**. They enable IPv6 with
router advertisements (`router-role`) so each side learns the other's
**link-local** address, and BGP peers over that. This is *BGP unnumbered*: zero
IP addressing to plan on the fabric, and it composes perfectly with dynamic
neighbors.

```srl
set / interface ethernet-1/61/1 subinterface 0 ipv6 admin-state enable
set / interface ethernet-1/61/1 subinterface 0 ipv6 router-advertisement \
    router-role admin-state enable
```

## Routing: eBGP with dynamic neighbors

A single `default` network-instance runs eBGP end to end. There is **no EVPN and
no VXLAN** on the back-end. Pure IP routing keeps the data path lean and every
path visible to ECMP.

### AS numbering

| Device | ASN |
| --- | --- |
| `be-spine1`, `be-spine2` | **65100** (shared) |
| `be-stripe1-leaf1 … 4` | 65111 – 65114 |
| `be-stripe2-leaf1 … 4` | 65121 – 65124 |

Both spines share AS 65100. A leaf therefore sees the two spines as the same AS,
and the AS-path length to any destination is identical via either spine, which
is exactly what keeps the two spine paths **equal-cost** for ECMP.

### Leaf configuration

A leaf peers *up* to the spines. It uses dynamic neighbors on each uplink,
constrained to the spine AS, and advertises both IPv4 and IPv6 unicast:

```srl
set / network-instance default protocols bgp autonomous-system 65111
set / network-instance default protocols bgp afi-safi ipv4-unicast admin-state enable
set / network-instance default protocols bgp afi-safi ipv6-unicast admin-state enable
set / network-instance default protocols bgp group spines peer-as 65100
set / network-instance default protocols bgp dynamic-neighbors interface ethernet-1/61/1.0 \
    peer-group spines allowed-peer-as [ 65100 ]
```

### Spine configuration

A spine peers *down* to any leaf whose AS is in the stripe-leaf range, on every
fabric port:

```srl
set / network-instance default protocols bgp autonomous-system 65100
set / network-instance default protocols bgp dynamic-neighbors interface ethernet-1/1/1.0 \
    peer-group leafs allowed-peer-as [ 65111..65124 ]
```

### Policy

The fabric runs a permissive `all` policy (accept in/out), appropriate for a
closed, single-purpose GPU fabric where every prefix should be reachable
everywhere. Tightening this is an easy exercise once the lab is up.

```srl
set / routing-policy policy all default-action policy-result accept
```

## Traffic paths

Putting it together, three cases:

- **Same rail, same stripe** (e.g. two GPUs both on rail 0): server → leaf1 →
  server. **One hop**, never touches a spine. This is the fast path collectives
  are optimized to use.
- **Different rail, same stripe**: server → leafA → **spine** → leafB → server.
  Two hops via either spine, ECMP-balanced.
- **Across stripes**: server → stripe1-leaf → **spine** → stripe2-leaf → server.
  Also via the shared spines.

Because both spines are equal-cost, the many large collective flows are hashed
across all uplinks; see [ECMP in the design overview](index.md#ecmp-for-the-elephant-flows)
and verify it live in the [lab](../index.md#step-4-verify-ecmp-load-balancing).

## Why this shape?

| Choice | Reason |
| --- | --- |
| Routed L3 to the host (no L2) | Every path is visible to ECMP; no MAC scale, no flooding, no spanning tree |
| IPv6 SLAAC + unnumbered | Near-zero addressing to plan; add a leaf by cabling + startup config |
| eBGP, unique AS/device | AS-path encodes topology and prevents loops; trivial multipath |
| Shared spine AS | Guarantees equal AS-path length → clean ECMP over both spines |
| 1:1 non-blocking | A rail can never be the bottleneck for a collective |
