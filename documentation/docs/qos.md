---
hide:
  - navigation
---

# QoS & Congestion Control

Topology is only half the story of an AI back-end fabric. Whatever the design
([rail-optimized](rail-optimized-design/design/index.md), rail-only, multi-plane), GPUs
move data with **RoCEv2** (RDMA over Converged Ethernet), and RoCEv2 assumes an
essentially **lossless** network. The QoS machinery that delivers losslessness
is therefore common to *every* back-end design, which is why it gets its own
chapter. This page explains *why* the fabric must not drop, goes in depth on
the three mechanisms that prevent it (**PFC**, **ECN** and **DCQCN**), and
walks through how they are configured on the SR Linux nodes in the lab.

/// info | Follow along on a live node
Every `set` command below is taken verbatim from `labs/rail-optimized/configs/fabric/be/*.srl.cfg`
in the [rail-optimized lab](rail-optimized-design/index.md), so you can match the
theory to a running node line-for-line. The same QoS policy applies unchanged
to any other back-end topology.
///

## Why RoCEv2 needs a lossless fabric

RDMA lets one GPU read/write another GPU's memory directly, with the NIC, not
the CPU, handling the transfer. RoCEv2 encapsulates this in **UDP/IP**, so it
rides any routed Ethernet fabric.

The catch: classic RoCE recovery is **go-back-N**. A *single* dropped packet
forces retransmission of everything sent after it. On a fabric moving terabits
of gradient data, even a 0.1% drop rate collapses throughput. And because a
collective operation moves at the pace of its slowest participant, one lossy
link stalls *every* GPU in the job. TCP shrugs off loss; RoCE does not. So the
fabric must avoid drops in the first place. That is the entire job of QoS
here.

Three mechanisms cooperate to do it:

```mermaid
flowchart LR
    ECN["<b>ECN</b><br/>mark early<br/>(end-to-end)"] --> DCQCN["<b>DCQCN</b><br/>NIC lowers rate<br/>on CNP"]
    PFC["<b>PFC</b><br/>pause the link<br/>(hop-by-hop)"] -.last resort.-> NoDrop((no drops))
    DCQCN --> NoDrop
```

- **ECN** marks packets *before* buffers fill, so senders slow down gently and
  early. It is the **primary, fine-grained** control.
- **DCQCN** is the algorithm on the GPU NICs that reacts to those marks.
- **PFC** is the hop-by-hop **safety net**: if a buffer is about to overflow
  anyway, pause the upstream link rather than drop.

The whole design is tuned so **ECN does the work and PFC almost never fires**.

## Watch it happen

The animation below shows a switch queue under increasing load, end to end:
packets flow from a sender NIC through a switch egress queue to a receiver. As
the offered load rises, the **buffer fills**; past the ECN threshold packets
get **CE-marked** (amber), the receiver returns **CNPs** (violet) and DCQCN
throttles the sender. Then a **second sender** wakes up and pours traffic into
the *same* egress queue, a classic **incast**. When that combined burst
outruns the feedback loop and the queue approaches its headroom limit, the
switch sends a **PFC PAUSE** (red) upstream and the senders stop entirely until
the queue drains: congestion handled, nothing dropped.

<div id="qos-anim" class="qos-anim"><noscript>Enable JavaScript to see the animated ECN / PFC congestion-control walkthrough.</noscript></div>

Things to notice while it runs:

- Marking starts **long before** the buffer is in trouble. That early, gentle
  feedback is what keeps the queue oscillating in the low band most of the
  time.
- CNPs travel against the congestion, which is why they get their own
  strict-priority queue ([scheduling](#scheduling-protect-the-signal-serve-the-data)).
- PFC only fires when the queue races up faster than the end-to-end loop can
  react, and while the sender is paused, the queue *drains* instead of
  dropping.

## Traffic classification

Everything starts by sorting traffic into **forwarding classes** and **queues**.
SR Linux defines eight of each; the config wires forwarding class *fcN* to
unicast queue *N*:

```srl
set / qos queues queue unicast-3 queue-index 3
set / qos forwarding-classes forwarding-class fc3 output unicast-queue unicast-3
```

Two queues matter for RoCE:

| Class / queue | Carries | Treatment |
| --- | --- | --- |
| **`fc3` / `unicast-3`** | RoCEv2 data (RDMA) | lossless: ECN-marked + PFC-protected |
| **`fc6` / `unicast-6`** | CNP (congestion notifications) | strict-priority, never delayed |

Priority **3** is the conventional RoCE data class; **CNPs**, the feedback that
makes DCQCN work, get their own high-priority class so congestion signals are
never stuck behind the very congestion they're reporting.

## ECN: mark early, drop never

**Explicit Congestion Notification** lets a switch signal congestion by setting
the `CE` (Congestion Experienced) codepoint in the IP header *instead of*
dropping the packet. The sender marks its RoCE traffic ECN-capable (`ECT`), and
every switch along the path may flip `ECT` → `CE` on egress when its queue is
deep. On SR Linux this is a **WRED profile with ECN enabled**, applied to the
RoCE data queue.

```srl
set / qos buffer-management queue-management-profile ecn-slope weight-factor 0
set / qos buffer-management queue-management-profile ecn-slope wred wred-slope all \
    drop-probability all enable-ecn true min-threshold-percent 20
set / qos buffer-management queue-management-profile ecn-slope wred wred-slope all \
    drop-probability all enable-ecn true max-threshold-percent 80
set / qos buffer-management queue-management-profile ecn-slope wred wred-slope all \
    drop-probability all enable-ecn true max-drop-probability-percent 100
```

Read this as a marking curve on queue depth:

| Queue fill | Action |
| --- | --- |
| below **20 %** | no marking (plenty of buffer) |
| **20 – 80 %** | mark a rising fraction of packets `CE` (probability climbs to 100 %) |
| above **80 %** | mark (approaching) every packet `CE` |

Marking starts at just 20% depth, *long* before the buffer is in danger, which
is what keeps PFC dormant. The profile is bound to `unicast-3` on every fabric
interface:

```srl
set / qos interfaces interface ethernet-1/1/1 output queues queue unicast-3 \
    queue-management-profile ecn-slope
```

Globally, ECN is switched on with:

```srl
set / qos explicit-congestion-notification
```

### Tuning the marking curve

The two thresholds (often called *K~min~* / *K~max~* in the DCQCN literature)
are the main knobs a fabric operator actually turns, and they trade **latency
against throughput**:

- A **lower `min-threshold`** reacts earlier → shallower queues, lower
  latency, but senders get throttled sooner and may not fill the pipe.
- A **higher `min-threshold`** absorbs bursts without complaint → better
  utilization, but deeper standing queues and a smaller margin before PFC has
  to step in.
- The **gap between min and max** sets how *gradual* the feedback is. A narrow
  band behaves like an on/off signal and makes sender rates oscillate; a wide
  band gives DCQCN a smooth gradient to settle on.

The right values depend on link speed, RTT and buffer size, which is exactly
why they are per-profile configuration and not hard-coded. The 20/80 curve here
is a solid starting point for a small-RTT, 400G leaf–spine fabric.

## DCQCN: the endpoint reaction

ECN only *marks*; something has to *react*. That something is **DCQCN**
(Data Center Quantized Congestion Notification), the congestion-control
algorithm that runs on the **GPU NICs**, not the switches. DCQCN names three
roles: the **congestion point** (the switch queue doing the marking), the
**notification point** (the receiving NIC that turns `CE` marks into CNPs) and
the **reaction point** (the sending NIC that adjusts its rate). The closed
loop:

```mermaid
sequenceDiagram
    participant S as Sender NIC (reaction point)
    participant SW as Switch (congestion point)
    participant R as Receiver NIC (notification point)
    S->>SW: RoCEv2 data (ECT)
    Note over SW: queue > 20% → mark CE (ecn-slope)
    SW->>R: data, CE = 1
    R-->>S: CNP (fc6, strict priority)
    Note over S: DCQCN lowers injection rate
    Note over S: no CNPs → gradually raise rate
```

1. A switch marks `CE` on the data via the `ecn-slope` profile.
2. The **receiver** NIC notices and shoots a **CNP** (Congestion Notification
   Packet) back to the sender, at most one per flow per interval (typically
   ~50 µs), so the feedback is *quantized* rather than one CNP per mark.
3. The **sender** NIC **cuts its rate multiplicatively**. It maintains an
   estimate of how congested the path is (the *α* parameter in the DCQCN
   papers): every CNP pushes α up and the rate down; every quiet interval
   decays α back toward zero.
4. When CNPs stop, the sender recovers in stages: *fast recovery* back toward
   the rate it had before the cut, then cautious *additive increase*, then
   aggressive *hyper increase* if the path stays quiet, probing for the new
   fair share without instantly re-congesting the queue.

The switch's role is twofold: **mark accurately** (the WRED curve above) and
**expedite CNPs** so the feedback loop is fast, which is why CNPs ride the
strict-priority queue (next section). The loop's reaction time is one fabric
RTT plus the CNP interval; everything in this design (early marking, expedited
CNPs, PFC headroom) is sized around that delay.

## Scheduling: protect the signal, serve the data

The scheduler decides who transmits when. `rocev2-sched-pol` gives CNPs
**strict priority** and lets RoCE data take the lion's share of the rest:

```srl
set / qos scheduler-policies scheduler-policy rocev2-sched-pol scheduler 0 priority strict
set / qos scheduler-policies scheduler-policy rocev2-sched-pol scheduler 0 input q6 queue-name unicast-6
set / qos scheduler-policies scheduler-policy rocev2-sched-pol scheduler 0 input q6 peak-rate-percent 10
set / qos scheduler-policies scheduler-policy rocev2-sched-pol scheduler 1 input q3 queue-name unicast-3
set / qos scheduler-policies scheduler-policy rocev2-sched-pol scheduler 1 input q3 peak-rate-percent 100
set / qos scheduler-policies scheduler-policy rocev2-sched-pol scheduler 1 input q3 weight 50
```

- **Scheduler 0 (strict priority)**: CNP queue `unicast-6`, capped at 10% so it
  can never starve data, but always served first. Fast feedback = tight DCQCN
  loop.
- **Scheduler 1 (weighted)**: RoCE data `unicast-3` (and best-effort `unicast-0`)
  share the remaining bandwidth, data allowed up to 100%.

Applied per interface:

```srl
set / qos interfaces interface ethernet-1/1/1 output scheduler scheduler-policy rocev2-sched-pol
```

## PFC: the hop-by-hop safety net

If a queue somehow keeps filling despite ECN, **Priority Flow Control**
(IEEE 802.1Qbb) stops the *upstream* device from sending **that one priority**:
a `PAUSE` frame for class 3 only, leaving other classes flowing. The pause
frame carries a per-priority timer (in units of 512 bit-times, the *pause
quanta*); the upstream neighbor stops transmitting that class until the timer
expires or a follow-up frame with quanta 0 says "resume". This is what makes
"lossless" literally true. The mapping profile ties priority 3 ↔ queue 3 ↔ PFC:

```srl
set / qos pfc-mapping-profile my-pfc-profile pfc-priority 3 pfc-enable true
set / qos pfc-mapping-profile my-pfc-profile received-traffic unicast-mapping pfc-queue pfc3 forwarding-class fc3
set / qos pfc-mapping-profile my-pfc-profile received-traffic unicast-mapping pfc-queue pfc3 pfc-pause-frame-priority 3
```

Per interface, PFC is enabled and, crucially, legacy link-level pause is
**disabled** (`flow-control receive false`) so only the *priority-aware* PFC is
in play:

```srl
set / interface ethernet-1/1/1 ethernet flow-control receive false
set / qos interfaces interface ethernet-1/1/1 pfc pfc-mapping-profile my-pfc-profile
set / qos interfaces interface ethernet-1/1/1 pfc pfc-enable true
set / qos interfaces interface ethernet-1/1/1 input pfc-buffer-allocation-profile my-pfc-buffer
```

### Headroom: why PFC needs reserved buffer

A `PAUSE` is not instantaneous. Between the moment the ingress buffer crosses
its threshold and the moment the upstream port actually stops, the switch must
still absorb:

- packets already **in flight on the wire** (link length × speed; at 400G
  even a few meters of fiber holds real data),
- the frame the neighbor was **mid-transmission** on (up to one MTU),
- the **processing delay** on both ends before the pause takes effect.

That worst-case in-flight volume is the **PFC headroom**, and it must be
*reserved* per lossless queue: buffer that ordinary traffic can never touch.
Size it too small and PFC drops the very packets it exists to protect; size it
too large and it steals shared buffer from burst absorption. This is why the
config below dedicates explicit ingress buffer to `pfc3`.

### Why PFC is the last resort, not the mechanism

If PFC alone can guarantee zero loss, why bother with ECN and DCQCN at all?
Because PFC is a **blunt** instrument with real failure modes:

- **Head-of-line blocking.** A pause stops *every* flow in the class on that
  link, including flows headed somewhere entirely uncongested. One victim
  flow can collateral-damage a whole rail.
- **Congestion spreading.** The paused upstream switch now fills *its own*
  buffer, pauses *its* upstream, and the backpressure ripples outward. A
  single hot port can freeze a widening cone of the fabric (a *PFC storm*).
- **Deadlock.** Worst case, pauses propagate around a cyclic buffer
  dependency and a ring of switches ends up waiting on each other forever.

ECN has none of these problems: it slows down exactly the flows causing the
congestion, end to end. Hence the layering: **ECN as the mechanism, PFC as the
insurance policy**.

### PFC deadlock / watchdog

Because deadlock can wedge the fabric permanently, a **watchdog** detects a
queue that has been paused abnormally long and forcibly drains it, trading a
few drops for keeping the fabric alive:

```srl
set / qos pfc-mapping-profile my-pfc-profile received-pfc-pause-frames deadlock enable true
set / qos pfc-mapping-profile my-pfc-profile received-pfc-pause-frames queue unicast-3 pfc-pause-frame-priority 3
```

## Buffers

Lossless behavior only works if the buffers behind these mechanisms are sized
right. Two allocation profiles are applied, one on egress for the ECN-marked
data queue, one on ingress reserved for PFC:

```srl
set / qos buffer-management buffer-allocation-profile be-ecn-buffer queues queue unicast-3 \
    maximum-burst-size 52110640
set / qos buffer-management buffer-allocation-profile my-pfc-buffer queues pfc-queue pfc3 \
    maximum-pfc-reserved-share-percentage 100
set / qos linecard 1 forwarding-complex 0 input pfc-buffer-reservation 1
```

- **`be-ecn-buffer`** (egress) gives the RoCE data queue enough burst headroom
  (~52 MB) that the WRED curve, not tail-drop, governs it.
- **`my-pfc-buffer`** (ingress) reserves headroom so a `PAUSE` can take effect
  *before* the buffer overruns. The in-flight packets after a pause is sent
  still have somewhere to land (see [headroom](#headroom-why-pfc-needs-reserved-buffer)).

```srl
set / qos interfaces interface ethernet-1/1/1 output buffer-allocation-profile be-ecn-buffer
```

## How it all fits together

Under rising load on the RoCE data queue (`fc3` / `unicast-3`), the mechanisms
engage in order, gentlest first:

```mermaid
flowchart TB
    A[Queue &lt; 20%] --> B[20–80%: ECN marks CE<br/>→ CNP → DCQCN lowers rate]
    B --> C{Still filling?}
    C -- rarely --> D[Ingress fills → PFC PAUSE class 3<br/>upstream stops, no drop]
    C -- no --> A
    D --> E{Paused too long?}
    E -- yes --> F[Watchdog drains queue<br/>avoid deadlock]
    E -- no --> A
```

1. **ECN (20–80%)** marks early → DCQCN throttles senders. Handles ~all
   congestion.
2. **PFC** pauses the link only if ingress buffers are genuinely about to
   overflow. Rare by design.
3. **Watchdog** breaks any PFC deadlock as an absolute last resort.

That layering (fine-grained end-to-end control first, blunt hop-by-hop
backpressure second, deadlock-breaker last) is exactly what people mean when
they say **"DCQCN"** as shorthand for a well-tuned lossless RoCE fabric.

/// note | Strictly lossless is a choice, not a law
Some large operators run their RoCE fabrics **ECN-only** (no PFC), accepting
rare drops in exchange for immunity to PFC storms and deadlocks, betting on
deep buffers, aggressive early marking and modern NICs with selective-repeat
retransmission. Newer transports (e.g. the Ultra Ethernet Consortium's work)
push further in that direction. The PFC + ECN + DCQCN triad documented here
remains the de-facto standard deployment, but "how lossless is lossless" is a
live design consideration, not a settled one.
///

## Try it in the lab

Every profile above is applied on the running nodes of the
[rail-optimized lab](rail-optimized-design/index.md#step-5-inspect-the-congestion-control-configuration),
where you can validate that the configuration itself is correct.

Keep in mind that this is a simulated lab: it can only test the configuration,
not the actual QoS behavior. Some QoS features (such as ECN marking, CNP
generation, and PFC `PAUSE` handling) are not emulated the way they would work
on real hardware, so counters like ECN-marked packets, CNP counts, or PFC
`PAUSE` events won't necessarily reflect real fabric behavior. Use the lab to
confirm your profiles and policies apply as intended, validate actual
congestion-control behavior on physical hardware.
