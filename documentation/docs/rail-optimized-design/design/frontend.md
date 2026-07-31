# Front-end Network

/// note | Front-end Design
This project focuses on **back-end fabrics**. The front-end shown here is a
conventional EVPN/VXLAN leaf-spine (2 leaves, 2 spines) with a few sample
services: two tenants, an L2 storage network, and northbound external access.
///

The front-end is the cluster's **general-purpose** fabric: storage, management,
and tenant east-west traffic. It never carries GPU RDMA, so it needs none of the
lossless machinery of the back-end. Instead it's a conventional, feature-rich
**EVPN/VXLAN leaf–spine** that gives hosts L2 adjacency and L3 gateways with
all-active multihoming.

## Topology

{{ diagram(path="../images/frontend-topology.drawio", title="Front-end Fabric Topology") }}

- **2 spines** (`7220-IXR-H5-64O`) form the EVPN core, AS **100**.
- **2 leaves** (`7220-IXR-D5`), AS **101** and **102**, provide host access.
- Every server dual-homes into **both** leaves with an LACP bond.

## Host attachment: LACP bond + EVPN multihoming

Each server bonds its two front-end NICs (`eth9`, `eth10`), one to each leaf,
into an 802.3ad LAG:

```bash
# configs/servers/serverN.sh
ip link add bond0 type bond mode 802.3ad
ip link set dev bond0 type bond xmit_hash_policy layer3+4
ip link set eth9  master bond0        # → fe-leaf1
ip link set eth10 master bond0        # → fe-leaf2
ip link set dev bond0 type bond lacp_rate fast
```

Because the two leaves are physically separate switches, they present a *single*
logical LAG to the server using **EVPN all-active multihoming**. Each LAG is an
**Ethernet Segment** with a shared ESI; both leaves are Designated-Forwarder
candidates and both forward simultaneously:

```srl
set / interface lag1 lag lag-type lacp
set / interface lag1 lag lacp lacp-mode ACTIVE
set / system network-instance protocols evpn ethernet-segments bgp-instance 1 \
    ethernet-segment leaf-01-leaf-02-lag1 esi 00:FE:2F:AA:00:00:02:00:00:00
set / system network-instance protocols evpn ethernet-segments bgp-instance 1 \
    ethernet-segment leaf-01-leaf-02-lag1 multi-homing-mode all-active
```

The result: the server sees one bond with both links active, and traffic is
load-balanced across both leaves, with sub-second convergence if a leaf or link
fails.

## Underlay + overlay routing

The front-end uses the classic two-tier BGP model:

| Layer | Protocol | Purpose |
| --- | --- | --- |
| **Underlay** | eBGP IPv4 (+IPv6 next-hops) | reach every switch loopback (`11.0.0.0/8`) |
| **Overlay** | eBGP EVPN (AF `evpn`) | distribute MAC/IP + type-1,2,3,4,5 routes |

```srl
set / network-instance default protocols bgp autonomous-system 101
set / network-instance default protocols bgp afi-safi evpn admin-state enable
set / network-instance default protocols bgp afi-safi evpn multipath ebgp maximum-paths 64
set / network-instance default protocols bgp group bgpgroup-ebgp-dc1 failure-detection enable-bfd true
```

BFD accelerates failure detection, and EVPN multipath (64-way) plus BGP
`allow-multiple-as` enable **EVPN aliasing**: remote leaves load-balance toward
a multihomed host across both of its leaves.

## Services: tenants, bridge domains and gateways

The overlay carries several service types, all as VXLAN-backed network-instances
on the leaves:

{{ diagram(path="../images/frontend-services.drawio", title="Front-end Overlay Services") }}


- **Tenants**: `tenant-1` and `tenant-2` are IP-VRFs, each with two bridge
  domains (mac-vrfs). Stripe-1 servers use VLANs 110/120 (tenant-1); stripe-2
  servers use VLANs 210/220 (tenant-2).
- **Anycast gateway**: an `irb0` sub-interface per bridge domain gives every
  leaf the *same* gateway IP and MAC (`anycast-gw`), so a host is always one hop
  from its default gateway regardless of which leaf it lands on:

    ```srl
    set / interface irb0 subinterface 3 ipv4 address 10.10.1.1/24 anycast-gw true
    ```

- **Storage**: a dedicated **untagged** `mac-vrf-storage` (VLAN 4096 on the
  bond), isolating storage traffic on its own L2
  domain. This is the plane that keeps checkpoint/dataset traffic off the GPU
  back-end.
- **External**: `external-bd-1000` + `external-router` (VLAN 1000) provide the
  north-bound / default-route path (`10.100.0.1`) that the servers use to leave
  the fabric.

Each service is stitched with its own VXLAN VNI, EVI and route-targets:

```srl
set / network-instance tenant-1-bridge-domain-110 vxlan-interface vxlan0.501
set / network-instance tenant-1-bridge-domain-110 protocols bgp-evpn bgp-instance 1 evi 100
set / network-instance tenant-1-bridge-domain-110 protocols bgp-vpn bgp-instance 1 \
    route-target export-rt target:1:100
```

## How a server sees it

From a server's point of view (`configs/servers/serverN.sh`), the single bond
carries several VLANs plus native storage:

| Interface | VLAN | Purpose | Example addr (server1) |
| --- | --- | --- | --- |
| `bond0` | untagged | storage | `192.168.100.11/24` |
| `bond0.110` / `.210` | 110 / 210 | tenant subnet A | `10.10.1.11/24` |
| `bond0.120` / `.220` | 120 / 220 | tenant subnet B | `10.10.2.11/24` |
| `bond0.1000` | 1000 | external / default route | `10.100.0.11/24` |

The default route points at the anycast gateway `10.100.0.1`, so any traffic not
destined for the local fabric exits via `external-router`.

## Front-end vs back-end, one more time

The front-end deliberately uses everything the back-end avoids (L2 overlays,
MAC learning, multihoming, anycast gateways) because its traffic is ordinary IP
that benefits from flexibility and mobility, and it is **decoupled** from the GPU
fabric so the two never contend.
