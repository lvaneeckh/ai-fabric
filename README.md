# AI Fabrics

A deep dive into **AI back-end networking fabrics** — the data-center networks
that interconnect GPUs. Each chapter pairs a plain-language
walkthrough (architecture, QoS, DCQCN, …) with a [Containerlab](https://containerlab.dev)
topology you can deploy and experiment with.

The first design covered is a **rail-optimized fabric with two stripes**: a
lossless RoCEv2 back-end plus an EVPN/VXLAN front-end, built entirely from Nokia
SR Linux nodes.

📖 **Docs:** <https://lvaneeckh.github.io/ai-fabrics>

## Repository layout

Every lab lives in its own folder under `labs/`. Today there is one:

| Path | What it is |
| --- | --- |
| `labs/rail-optimized/rail-optimized.clab.yml` | The Containerlab reference topology |
| `labs/rail-optimized/rail-optimized.clab.yml.annotations.json` | VS Code Containerlab TopoViewer layout (node positions, regions) |
| `labs/rail-optimized/configs/fabric/` | SR Linux startup configs (front-end + back-end) |
| `labs/rail-optimized/configs/servers/` | GPU-server stand-in bootstrap scripts |
| `labs/rail-optimized/rail-optimized.grafana.json`, `…flow_panel.yaml` | Grafana dashboard + flow panel for traffic visualization |
| `documentation/` | The documentation site (Zensical) |

## Run the lab

```bash
sudo containerlab deploy -t labs/rail-optimized/rail-optimized.clab.yml
```

Nodes come up named `rail-optimized-<node>` (e.g. `rail-optimized-be-stripe1-leaf1`).

See the [Getting Started with the Lab](https://lvaneeckh.github.io/ai-fabrics/rail-optimized-design/lab.html)
chapter for the full walkthrough.
