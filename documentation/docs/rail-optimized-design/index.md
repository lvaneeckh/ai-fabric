# Getting Started with the Lab

Everything in the design and QoS chapters is running configuration on the nodes
in this repository. This page gets the fabric up on your own machine and walks
you through verifying it, generating traffic, and inspecting the QoS machinery.

/// warning | This is a big lab
This lab deploys 22 containers: 14 Nokia SR Linux nodes and 8 Linux
client nodes.

**Minimum** :fontawesome-solid-microchip: 8 :fontawesome-solid-memory: 24 GB
&nbsp;&nbsp;·&nbsp;&nbsp;
**Recommended** :fontawesome-solid-microchip: 16 :fontawesome-solid-memory: 32 GB

It runs fine on a single well-specced server or cloud VM.
///

## Prerequisites

- **Docker** (the container runtime Containerlab drives).
- **[Containerlab](https://containerlab.dev/install/)** `0.60+`.
- Access to the **Nokia SR Linux** image `ghcr.io/nokia/srlinux:26.3.1` and
  `ghcr.io/srl-labs/network-multitool` (both public on GHCR, no license required).

```bash
# pull the images ahead of time (optional; deploy will do it too)
docker pull ghcr.io/nokia/srlinux:26.3.1
docker pull ghcr.io/srl-labs/network-multitool
```

- Have this repo cloned

/// tab | HTTPS
```bash
git clone https://github.com/lvaneeckh/ai-fabrics.git
```
///
/// tab | SSH
```bash
git clone git@github.com:lvaneeckh/ai-fabrics.git
```
///

## Step 1: Deploy the topology

From the repository root:

/// tab | deploy
```bash
sudo containerlab deploy -t labs/rail-optimized/rail-optimized.clab.yml
```
///
/// tab | destroy
```bash
sudo containerlab destroy -t labs/rail-optimized/rail-optimized.clab.yml --cleanup
```
///

Containerlab boots every node from its startup config in `labs/rail-optimized/configs/fabric/`, wires
the links, and runs each server's `bond0.sh`. Nodes come up named
`rail-optimized-<node>` (e.g. `rail-optimized-be-stripe1-leaf1`).

{{ clab_topology(clab="assets/lab/rail-optimized.clab.yml", annotations="assets/lab/rail-optimized.clab.yml.annotations.json", title="Lab topology (from rail-optimized.clab.yml)", height="520px") }}

The topology file lives at [`labs/rail-optimized/`](https://github.com/lvaneeckh/ai-fabrics/blob/main/labs/rail-optimized/rail-optimized.clab.yml).

## Step 2: Inspect what's running

```bash
sudo containerlab inspect -t labs/rail-optimized/rail-optimized.clab.yml
```

You should see all nodes `running` with their management IPs on
`172.20.20.0/24`:

```{ .text .clab-output }
16:19:45 INFO Parsing & checking topology file=rail-optimized.clab.yml
╭─────────────────────────────────┬────────────────────────────────────┬─────────┬────────────────────╮
│               Name              │             Kind/Image             │  State  │   IPv4/6 Address   │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-spine1        │ nokia_srlinux                      │ running │ 172.20.20.18       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::7  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-spine2        │ nokia_srlinux                      │ running │ 172.20.20.19       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::2  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe1-leaf1 │ nokia_srlinux                      │ running │ 172.20.20.20       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::d  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe1-leaf2 │ nokia_srlinux                      │ running │ 172.20.20.21       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::4  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe1-leaf3 │ nokia_srlinux                      │ running │ 172.20.20.22       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::9  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe1-leaf4 │ nokia_srlinux                      │ running │ 172.20.20.23       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::c  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe2-leaf1 │ nokia_srlinux                      │ running │ 172.20.20.24       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::b  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe2-leaf2 │ nokia_srlinux                      │ running │ 172.20.20.25       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::8  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe2-leaf3 │ nokia_srlinux                      │ running │ 172.20.20.26       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::13 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-be-stripe2-leaf4 │ nokia_srlinux                      │ running │ 172.20.20.27       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::a  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-fe-leaf1         │ nokia_srlinux                      │ running │ 172.20.20.16       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::12 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-fe-leaf2         │ nokia_srlinux                      │ running │ 172.20.20.17       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::6  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-fe-spine1        │ nokia_srlinux                      │ running │ 172.20.20.14       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::14 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-fe-spine2        │ nokia_srlinux                      │ running │ 172.20.20.15       │
│                                 │ ghcr.io/nokia/srlinux:26.3.1       │         │ 3fff:172:20:20::3  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server1          │ linux                              │ running │ 172.20.20.28       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::5  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server2          │ linux                              │ running │ 172.20.20.29       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::17 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server3          │ linux                              │ running │ 172.20.20.30       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::10 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server4          │ linux                              │ running │ 172.20.20.31       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::15 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server5          │ linux                              │ running │ 172.20.20.32       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::16 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server6          │ linux                              │ running │ 172.20.20.33       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::11 │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server7          │ linux                              │ running │ 172.20.20.34       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::f  │
├─────────────────────────────────┼────────────────────────────────────┼─────────┼────────────────────┤
│ rail-optimized-server8          │ linux                              │ running │ 172.20.20.35       │
│                                 │ ghcr.io/srl-labs/network-multitool │         │ 3fff:172:20:20::e  │
╰─────────────────────────────────┴────────────────────────────────────┴─────────┴────────────────────╯
```

### Logging in

/// tab | SR Linux switch
```bash
ssh admin@rail-optimized-be-stripe1-leaf1     # password: NokiaSrl1!
```
///
/// tab | GPU-server stand-in
```bash
docker exec -it rail-optimized-server1 bash
```
///

## Step 3: Verify the back-end fabric

Log into a back-end leaf and confirm its eBGP sessions to **both** spines are
`established`. Recall the leaf uses [dynamic neighbors](design/backend.md#routing-ebgp-with-dynamic-neighbors),
so peers appear automatically over the unnumbered uplinks:

```srl
# on rail-optimized-be-stripe1-leaf1
show network-instance default protocols bgp neighbor
```

You should see two sessions (one per spine, both in AS 65100), exchanging IPv4
and IPv6 unicast routes. Check the routing table has learned the other stripes'
server prefixes:

```srl
show network-instance default ipv6 route all
```

Then confirm each server actually got its **SLAAC** addresses from the leaf RAs:

```bash
# inside rail-optimized-server1: one address per back-end NIC eth1..eth8
ip -6 addr show | grep -E 'eth[1-8]|inet6 fd00'
```

## Step 4: Verify ECMP load-balancing

The point of two equal-cost spines is that traffic to a remote stripe is spread
across **both** uplinks. Look at a route toward a stripe-2 prefix from a stripe-1
leaf and confirm it resolves over multiple next-hops (both spine uplinks):

```srl
# on rail-optimized-be-stripe1-leaf1: expect multiple ECMP next-hops
show network-instance default route-table ipv6-unicast prefix fd00:0201:1:1::/64
```

Two next-hops (the link-locals of `be-spine1` and `be-spine2`) means ECMP is
active. Reachability across stripes:

```bash
# from server1 (stripe 1) to a server5 (stripe 2) eth1 address you looked up
docker exec -it rail-optimized-server1 ping6 -c3 <server5-eth1-address>
```

## Step 5: Inspect the congestion-control configuration

This is where the [QoS chapter](../qos.md) becomes more tangible, with one important
caveat: the Containerlab nodes are **simulated**, so the QoS datapath is not
emulated. What this step gives you is confirmation that the ECN, PFC and
scheduling configuration is present and correctly applied. It will not show you
ECN marking, CNP generation or PFC pausing actually happening.

Start by inspecting the QoS **state** on a fabric interface. The ECN profile,
PFC settings and per-queue structure are all in the state tree:

```srl
# ECN / WRED profile bound to the RoCE data queue
info from state qos interfaces interface ethernet-1/61/1 output queues queue unicast-3

# PFC status and pause-frame counters
info from state qos interfaces interface ethernet-1/61/1 pfc
```

What to check here:

- the `ecn-slope` queue-management profile is bound to `unicast-3`,
- the min/max thresholds match the 20/80 curve from the QoS chapter,
- the PFC mapping profile is attached and `pfc-enable` is `true` on the
  interface,
- the scheduler policy `rocev2-sched-pol` is applied on egress.

You can also generate background load between GPU servers to confirm forwarding
and ECMP behave as expected. The server images ship `iperf3`:

/// tab | receiver (server5)
```bash
docker exec -it rail-optimized-server5 iperf3 -s
```
///
/// tab | sender (server1)
```bash
docker exec -it rail-optimized-server1 iperf3 -c <server5-address> -P 8 -t 30
```
///

This exercises **routing and ECMP**, which the lab does model. Don't expect the
`unicast-3` ECN counters to move: ordinary host traffic lands in the default
class (`fc0`), and even traffic classified into `fc3` won't produce realistic
marking behavior on emulated nodes.

/// note | Emulation reality check
Containerlab nodes have no real RDMA NICs and no real forwarding ASIC, so the
QoS mechanisms described in the [QoS chapter](../qos.md), meaning WRED/ECN
marking, DCQCN rate reaction, PFC `PAUSE` generation and headroom accounting,
are **not emulated**. Queue-depth-driven behavior, pause-frame counters and
ECN-marked packet counts will not reflect what real hardware does under
congestion.

What the lab *is* good for: proving that your QoS intent is expressed
correctly, that profiles exist, thresholds are right, classes and queues are
wired as intended, and the configuration is accepted by the node. Validating
actual congestion-control behavior requires physical hardware with real RoCEv2
endpoints.
///

## Step 6: Explore the front-end

The [front-end fabric](design/frontend.md) is worth a look too. On a front-end
leaf, confirm the EVPN sessions and the multihoming Ethernet Segments:

```srl
# on rail-optimized-fe-leaf1
show network-instance default protocols bgp neighbor
show system network-instance protocols evpn ethernet-segments summary
```

From a server, the bond should be up with both members active, carrying the
tenant VLANs and native storage:

```bash
docker exec -it rail-optimized-server1 sh -c 'cat /proc/net/bonding/bond0; ip -br addr'
```

## Where to go next

- Re-read the [QoS chapter](../qos.md) with the running config side-by-side.
  Every `set` command maps to `info from state` output on a node.
- Add a **DSCP classifier** to steer marked traffic into `fc3` and watch ECN do
  its thing.
- Break a spine uplink (`sudo containerlab ... ` or shut an interface) and watch
  BGP + ECMP reconverge.
- Tighten the permissive `all` [routing policy](design/backend.md#policy) into
  something you'd actually run in production.

When you're done, tear it down:

```bash
sudo containerlab destroy -t labs/rail-optimized/rail-optimized.clab.yml --cleanup
```
