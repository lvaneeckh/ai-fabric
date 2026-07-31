import type { Root } from "react-dom/client";

import { mountScopedViewer } from "./mountScopedViewer";
import { applyEmbedTheme, clearDocumentThemeVars } from "./themeScope";

import "./chrome.css";

interface EmbedState {
  root: Root;
  clabUrl: string;
  annotationsUrl: string;
  theme: "light" | "dark";
}

const mounted = new WeakMap<Element, EmbedState>();
const mountGeneration = new WeakMap<Element, number>();
const mounting = new WeakSet<Element>();

function siteRootUrl(): string {
  const script = document.querySelector(
    'script[src*="clab-ui-viewer/embed.js"]',
  ) as HTMLScriptElement | null;
  if (script?.src) {
    return new URL("../../", script.src).href;
  }
  return new URL("./", window.location.href).href;
}

function resolveUrl(relative: string): string {
  if (relative.startsWith("http://") || relative.startsWith("https://")) {
    return relative;
  }
  return new URL(relative, siteRootUrl()).href;
}

function currentTheme(): "light" | "dark" {
  const scheme = document.documentElement.getAttribute("data-md-color-scheme");
  return scheme === "slate" ? "dark" : "light";
}

function embedIsRendered(container: HTMLElement): boolean {
  return container.querySelector('[data-testid="topoviewer-app"]') !== null;
}

function allEmbedsReady(): boolean {
  const nodes = document.querySelectorAll<HTMLElement>(".clab-ui-embed");
  if (nodes.length === 0) return true;
  for (const node of nodes) {
    if (!node.dataset.clab) continue;
    if (!embedIsRendered(node)) return false;
  }
  return true;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }
  return response.text();
}

async function mountEmbed(container: HTMLElement): Promise<void> {
  const clabRel = container.dataset.clab;
  if (!clabRel) return;

  if (mounting.has(container)) return;

  const annotationsRel = container.dataset.annotations ?? "";
  const clabUrl = resolveUrl(clabRel);
  const annotationsUrl = annotationsRel ? resolveUrl(annotationsRel) : "";
  const theme = currentTheme();

  const existing = mounted.get(container);
  if (
    existing &&
    existing.clabUrl === clabUrl &&
    existing.annotationsUrl === annotationsUrl &&
    existing.theme === theme &&
    embedIsRendered(container)
  ) {
    return;
  }

  mounting.add(container);
  const generation = (mountGeneration.get(container) ?? 0) + 1;
  mountGeneration.set(container, generation);

  try {
    if (existing) {
      existing.root.unmount();
      mounted.delete(container);
    }

    container.replaceChildren();
    container.classList.add("clab-ui-embed", "clab-ui-embed-root");
    container.setAttribute("role", "img");
    container.setAttribute("aria-label", "Containerlab topology viewer");

    const [yaml, annotations] = await Promise.all([
      fetchText(clabUrl),
      annotationsUrl ? fetchText(annotationsUrl) : Promise.resolve(undefined),
    ]);

    if (mountGeneration.get(container) !== generation) return;

    const root = mountScopedViewer(container, {
      yaml,
      annotations,
      theme,
    });

    if (mountGeneration.get(container) !== generation) {
      root.unmount();
      return;
    }

    mounted.set(container, { root, clabUrl, annotationsUrl, theme });
  } finally {
    mounting.delete(container);
  }
}

function updateEmbedThemes(): void {
  const theme = currentTheme();
  clearDocumentThemeVars();
  for (const container of document.querySelectorAll<HTMLElement>(".clab-ui-embed")) {
    const state = mounted.get(container);
    if (!state || state.theme === theme) continue;
    applyEmbedTheme(container, theme);
    state.theme = theme;
  }
}

let mountAllScheduled = false;

function mountAll(): void {
  if (allEmbedsReady()) return;

  if (mountAllScheduled) return;
  mountAllScheduled = true;

  window.requestAnimationFrame(() => {
    mountAllScheduled = false;
    if (allEmbedsReady()) return;

    clearDocumentThemeVars();
    const nodes = document.querySelectorAll<HTMLElement>(".clab-ui-embed");
    for (const node of nodes) {
      void mountEmbed(node).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        node.replaceChildren();
        const errorNode = document.createElement("p");
        errorNode.className = "clab-ui-embed-error";
        errorNode.textContent = `Failed to load topology: ${message}`;
        node.append(errorNode);
        console.error("clab-ui embed mount failed", error);
      });
    }
  });
}

function remountAll(): void {
  for (const node of document.querySelectorAll<HTMLElement>(".clab-ui-embed")) {
    mountGeneration.set(node, (mountGeneration.get(node) ?? 0) + 1);
    mounting.delete(node);
    const state = mounted.get(node);
    if (state) {
      state.root.unmount();
      mounted.delete(node);
    }
  }
  clearDocumentThemeVars();
  mountAll();
}

declare global {
  interface Window {
    ClabUiEmbed?: {
      mountAll: () => void;
      remountAll: () => void;
    };
  }
}

window.ClabUiEmbed = { mountAll, remountAll };

const themeObserver = new MutationObserver(() => {
  updateEmbedThemes();
});
themeObserver.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-md-color-scheme"],
});
