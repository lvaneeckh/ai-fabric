(function () {
  "use strict";

  var mermaidLoaded = false;
  var mermaidLoading = null;

  function loadMermaid() {
    if (mermaidLoaded) return Promise.resolve();
    if (mermaidLoading) return mermaidLoading;
    mermaidLoading = new Promise(function (resolve) {
      var script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";
      script.onload = function () {
        mermaidLoaded = true;
        resolve();
      };
      document.head.appendChild(script);
    });
    return mermaidLoading;
  }

  function render() {
    // Only touch blocks that are still raw source, never re-touch rendered ones.
    var nodes = document.querySelectorAll(
      "pre.mermaid:not([data-mermaid-done]) > code"
    );
    if (!nodes.length) return;

    nodes.forEach(function (code) {
      var pre = code.parentElement;
      pre.textContent = code.textContent;
      pre.setAttribute("data-mermaid-done", "true"); // mark before async run
    });

    var dark = document.body.getAttribute("data-md-color-scheme") === "slate";
    window.mermaid.initialize({
      startOnLoad: false,
      theme: dark ? "dark" : "neutral",
      flowchart: { htmlLabels: true, curve: "basis" },
    });
    window.mermaid.run({
      nodes: document.querySelectorAll("pre.mermaid[data-mermaid-done]"),
    });
  }

  function init() {
    loadMermaid().then(render);
  }

  // Re-run on every Material instant-navigation page swap, and once initially.
  if (window.document$) {
    window.document$.subscribe(init);
  } else {
    init();
  }
})();