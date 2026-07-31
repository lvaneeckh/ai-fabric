"""Macros for the AI Fabrics documentation.

Loaded by Zensical's built-in mkdocs-macros compatibility (the `macros`
plugin in mkdocs.yml). Modeled after the containerlab macros module:
https://github.com/srl-labs/containerlab/blob/main/macros/main.py

The emitted `<div class="mxgraph">` is rendered client-side by the
diagrams.net viewer, loaded via extra_javascript in mkdocs.yml.

Containerlab topology embeds use `@srl-labs/clab-ui` in view-only mode:
vendored embed JS/CSS plus a `clab_topology()` macro that emits mount HTML.
"""

import hashlib
import html
import json
import posixpath
from pathlib import Path

DOCS_DIR = Path(__file__).parent / "docs"


def _relative_url(from_docs_path: str, target_path: Path) -> str:
    """Return a URL path relative to the rendered page location."""
    from_dir = DOCS_DIR / Path(from_docs_path).parent
    try:
        rel = target_path.relative_to(from_dir)
    except ValueError:
        rel = target_path.relative_to(DOCS_DIR)
    return rel.as_posix()

def _normalize_path(path, env):
    """Turn a path relative to the current markdown file into a URL relative to the built HTML.

    With ``use_directory_urls``, ``page.md`` becomes ``page/index.html`` while
    ``section/index.md`` stays ``section/index.html``.  Raw HTML in macros is not
    rewritten like Markdown image URLs, so the correct relative URL must be derived
    from ``File.dest_path`` for the page and the asset.
    """
    if not path:
        return path
    if path.startswith(("http://", "https://", "/", "#")):
        return path

    # Under Zensical's mkdocs-macros compat, ``env.page`` / ``env.page.file`` and
    # the ``files`` collection are not always populated at render time.  If any of
    # that is missing we must NOT raise: an unhandled exception here makes
    # mkdocs-macros fall back to emitting the page's *raw* markdown, which leaks
    # every ``{{ ... }}`` on the page verbatim.  Returning the original path is a
    # safe default because (with ``use_directory_urls = false``) a page-relative
    # asset path already resolves correctly against the built HTML location.
    page_file = getattr(getattr(env, "page", None), "file", None)
    if page_file is None:
        return path

    try:
        page_src_dir = posixpath.dirname(page_file.src_path)
        resolved_src = posixpath.normpath(posixpath.join(page_src_dir, path))
        # mkdocs-macros attaches MkDocs' Files collection in on_nav (see plugin on_nav).
        files = env.variables["files"]
        asset = files.get_file_from_path(resolved_src)
        if asset is None:
            return path
        page_dest_dir = posixpath.dirname(page_file.dest_path) or "."
        rel = posixpath.relpath(asset.dest_path, page_dest_dir)
    except (TypeError, KeyError, AttributeError, ValueError):
        return path

    return rel.replace("\\", "/")

def define_env(env):
    """Register macros usable as {{ name(...) }} inside markdown pages."""

    @env.macro
    def diagram(url="", path="", page=0, title="", zoom=2):
        """
        Diagram macro. URL can be a local file `path` that starts with a ./ (dot) or ../ (dot-dot) prefix
        or a remote URL `url` that starts with http or https or a shorthand syntax for drawio files kept in a GitHub repo.
        """

        _location = ""

        # to allow shorthand syntax for drawio URLs, like:
        # srl-labs/srlinux-getting-started/main/diagrams/topology.drawio
        # we will append the missing prefix to it if it doesn't start with http already
        if not url.startswith("http"):
            _location = "https://raw.githubusercontent.com/" + url

        if path:
            _location = _normalize_path(path, env)

        diagram_tmpl = f"""
<figure>
    <div class='mxgraph'
            style='max-width:100%;border:1px solid transparent;margin:0 auto; display:block; box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1); border-radius: 0.25rem;'
            data-mxgraph='{{"url":"{_location}","page":{page},"zoom":{zoom},"highlight":"#0000ff","nav":true,"resize":true,"edit":"_blank","dark-mode":false}}'>
    </div>
    {f"<figcaption>{title}</figcaption>" if title else ""}
</figure>
"""

        return diagram_tmpl

    @env.macro
    def clab_topology(
        clab,
        annotations=None,
        title="",
        height="720px",
        width="100%",
    ):
        """Embed a read-only Containerlab topology viewer (clab-ui).

        `clab` and `annotations` are paths relative to `docs/`.
        """
        page_path = ""
        if hasattr(env, "page") and env.page and hasattr(env.page, "file") and env.page.file:
            page_path = env.page.file.src_path
        clab_path = DOCS_DIR / clab
        annotations_path = DOCS_DIR / annotations if annotations else None

        if not clab_path.is_file():
            return f"<!-- clab_topology: missing clab file {clab} -->"

        clab_url = _relative_url(page_path, clab_path)
        annotations_url = (
            _relative_url(page_path, annotations_path)
            if annotations_path and annotations_path.is_file()
            else ""
        )

        seed = f"{page_path}:{clab}:{annotations}:{title}"
        embed_id = f"clab-ui-{hashlib.sha1(seed.encode()).hexdigest()[:10]}"

        attributes = [
            f'id="{embed_id}"',
            'class="clab-ui-embed"',
            f'data-clab="{html.escape(clab_url, quote=True)}"',
            f'style="height: {html.escape(str(height), quote=True)};"',
        ]
        if annotations_url:
            attributes.append(
                f'data-annotations="{html.escape(annotations_url, quote=True)}"'
            )

        caption = (
            f'<figcaption class="clab-ui-title">{html.escape(title)}</figcaption>'
            if title
            else ""
        )
        embed_div = f'<div {" ".join(attributes)}></div>'
        return (
            f'<figure class="clab-ui-figure" style="--clab-ui-width: {html.escape(str(width), quote=True)};">'
            f"{caption}"
            f"{embed_div}"
            "</figure>"
        )
