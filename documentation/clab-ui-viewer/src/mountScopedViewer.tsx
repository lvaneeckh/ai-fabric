import type { Root } from "react-dom/client";
import { mountViewer, type MountViewerOptions } from "@srl-labs/clab-ui/viewer";

import { applyEmbedTheme, clearDocumentThemeVars } from "./themeScope";

export type MountScopedViewerOptions = MountViewerOptions;

/**
 * Wraps clab-ui's mountViewer but scopes VS Code theme variables to the embed
 * container instead of polluting the documentation page shell.
 */
export function mountScopedViewer(
  container: HTMLElement,
  options: MountScopedViewerOptions,
): Root {
  const theme = options.theme ?? "dark";

  clearDocumentThemeVars();
  applyEmbedTheme(container, theme);

  const root = mountViewer(container, options);

  // mountViewer calls applyThemeVars(documentElement): undo that leak.
  clearDocumentThemeVars();
  applyEmbedTheme(container, theme);

  return root;
}
