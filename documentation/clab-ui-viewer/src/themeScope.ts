import { DARK_VARS, LIGHT_VARS, type VarMap } from "@srl-labs/clab-ui/theme";

const CLAB_UI_VAR_ALIASES: Record<string, string> = {
  "--clab-ui-editor-background": "--vscode-editor-background",
  "--clab-ui-editor-foreground": "--vscode-editor-foreground",
  "--clab-ui-panel-background": "--vscode-sideBar-background",
  "--clab-ui-panel-border": "--vscode-panel-border",
  "--clab-ui-button-background": "--vscode-button-background",
  "--clab-ui-button-foreground": "--vscode-button-foreground",
  "--clab-ui-input-background": "--vscode-input-background",
  "--clab-ui-input-foreground": "--vscode-input-foreground",
  "--clab-ui-input-border": "--vscode-input-border",
  "--clab-ui-focus-border": "--vscode-focusBorder",
  "--clab-ui-font-family": "--vscode-font-family",
  "--clab-ui-font-size": "--vscode-font-size",
};

const TOPOVIEWER_BRIDGE_VARS: Record<string, string> = {
  "--topoviewer-surface-panel": "var(--vscode-sideBar-background)",
  "--topoviewer-surface-elevated": "var(--vscode-sideBar-background)",
  "--topoviewer-grid-color": "var(--vscode-panel-border)",
  "--topoviewer-node-label-background": "var(--vscode-badge-background)",
  "--topoviewer-node-label-foreground": "var(--vscode-foreground)",
  "--topoviewer-node-label-outline": "var(--vscode-editor-background)",
  "--topoviewer-edge-label-background": "var(--vscode-editor-background)",
  "--topoviewer-edge-label-foreground": "var(--vscode-foreground)",
  "--topoviewer-edge-label-outline": "var(--vscode-editor-background)",
  "--topoviewer-network-node-background": "var(--vscode-sideBar-background)",
};

const VSCODE_VAR_PREFIX = "--vscode-";
const CLAB_UI_VAR_PREFIX = "--clab-ui-";
const TOPOVIEWER_VAR_PREFIX = "--topoviewer-";

function applyVars(target: HTMLElement, vars: VarMap): void {
  for (const [key, value] of Object.entries(vars)) {
    target.style.setProperty(key, value);
  }
  for (const [alias, source] of Object.entries(CLAB_UI_VAR_ALIASES)) {
    const value = vars[source];
    if (typeof value === "string" && value.length > 0) {
      target.style.setProperty(alias, value);
    }
  }
  for (const [key, value] of Object.entries(TOPOVIEWER_BRIDGE_VARS)) {
    target.style.setProperty(key, value);
  }
}

function clearScopedVars(target: HTMLElement): void {
  const style = target.style;
  const toRemove: string[] = [];
  for (let i = 0; i < style.length; i += 1) {
    const name = style.item(i);
    if (
      name.startsWith(VSCODE_VAR_PREFIX) ||
      name.startsWith(CLAB_UI_VAR_PREFIX) ||
      name.startsWith(TOPOVIEWER_VAR_PREFIX)
    ) {
      toRemove.push(name);
    }
  }
  for (const name of toRemove) {
    style.removeProperty(name);
  }
}

/** Remove clab-ui theme variables that mountViewer applies to <html>. */
export function clearDocumentThemeVars(): void {
  clearScopedVars(document.documentElement);
}

export function applyEmbedTheme(
  container: HTMLElement,
  mode: "light" | "dark",
): void {
  container.classList.add("clab-ui-embed-root");
  container.dataset.clabUiTheme = mode;
  clearScopedVars(container);
  applyVars(container, mode === "light" ? LIGHT_VARS : DARK_VARS);
}
