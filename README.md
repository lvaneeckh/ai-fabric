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

## Build the docs

The documentation is built with [Zensical](https://zensical.org), the successor
to MkDocs / Material for MkDocs. It runs from the official `zensical/zensical`
container image, so all you need is Docker:

```bash
cd documentation
make serve   # live preview on http://localhost:8000
make build   # render the static site into ./site
```

Under the hood these mount the `documentation/` directory into the container:

```bash
# serve with live reload
docker run --rm -it -p 8000:8000 -v $(pwd):/docs zensical/zensical
# build the static site into ./site
docker run --rm -it -v $(pwd):/docs zensical/zensical build
```

### Embedding draw.io diagrams

Pages can embed interactive [draw.io](https://www.drawio.com/) diagrams through
the `diagram()` macro defined in `documentation/main.py` (wired up via the
`macros` plugin in `mkdocs.yml`, same approach as the
[containerlab docs](https://github.com/srl-labs/containerlab/blob/main/macros/main.py)):

```jinja
{{ diagram(url="images/topology.drawio", page=0, title="The topology") }}
```

- `url` — a path relative to `documentation/docs/` (the file content is
  inlined into the page), a full http(s) URL, or a GitHub shorthand like
  `owner/repo/branch/diagrams/topology.drawio`.
- `page` — which page of a multi-page `.drawio` file to show (0-based).
- `title` — optional figure caption.
- `zoom` — initial zoom level (default `2`).

The diagrams are rendered client-side by the diagrams.net viewer, so they are
pannable/zoomable and multi-page diagrams get page navigation. A minimal
example file lives at `documentation/docs/images/sample-fabric.drawio`.

### Interactive topology (clab-ui)

The lab topology is rendered interactively in the docs using
[`@srl-labs/clab-ui`](https://github.com/srl-labs/clab-ui) in view-only mode —
the same canvas as the VS Code Containerlab extension. Layout comes from
`labs/rail-optimized/rail-optimized.clab.yml.annotations.json`; link facts come from `labs/rail-optimized/rail-optimized.clab.yml`.

**Workflow after editing the lab layout in VS Code:**

1. Save the topology and annotations from Containerlab TopoViewer.
2. From `documentation/`, run `make sync-clab-ui-viewer` (also runs automatically
   before `make serve` and `make build`).
3. Preview at `http://localhost:8000`.

The sync step copies the lab sources into `documentation/docs/assets/lab/` and
rebuilds the vendored clab-ui embed bundle under
`documentation/docs/assets/clab-ui-viewer/`.

**Requirements for rebuilding the embed** (not needed for Docker-only doc builds
when vendored assets are already committed):

- Node.js `>= 24`
- `@srl-labs/clab-ui` via GitHub Packages (`GITHUB_TOKEN` with `read:packages`) or
  a local clone at `../clab-ui` (see `clab-ui-viewer/package.json`)

Pages embed the diagram via the `clab_topology()` macro in `documentation/main.py`:

```jinja
{{ clab_topology(clab="assets/lab/rail-optimized.clab.yml", annotations="assets/lab/rail-optimized.clab.yml.annotations.json", title="Rail-optimized reference topology", height="720px") }}
```

- `clab` / `annotations` — paths relative to `documentation/docs/`.
- `height` — embed canvas height (CSS value).

## License

Released under the BSD 3-Clause License.
