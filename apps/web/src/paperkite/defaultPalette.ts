import {
  T3_CODE_DARK_THEME_COLORS,
  T3_CODE_LIGHT_THEME_COLORS,
  type ThemeAppearance,
  type ThemeColors,
} from "@t3tools/shared/themePalettes";

// An IDE-style workspace separates the editor canvas from the tool windows.
function palette(mode: ThemeAppearance): ThemeColors {
  const dark = mode === "dark";
  const canvas = dark ? "#1e1f22" : "#ffffff";
  const chrome = dark ? "#2b2d30" : "#f7f8fa";
  const raised = dark ? "#323438" : "#ffffff";
  const text = dark ? "#dfe1e5" : "#1e1f22";
  const muted = dark ? "#a8adbd" : "#5a6070";
  const border = dark ? "#43454a" : "#dfe1e5";
  const hover = dark ? "#393b40" : "#ebecf0";
  const selected = dark ? "#2e436e" : "#d4e2ff";
  const accent = dark ? "#6b9bfa" : "#315fbd";
  const action = dark ? "#3365bd" : "#315fbd";
  return {
    ...(dark ? T3_CODE_DARK_THEME_COLORS : T3_CODE_LIGHT_THEME_COLORS),
    canvas,
    chrome,
    text,
    border,
    accent,
    toolbar: chrome,
    toolbarForeground: text,
    toolbarBorder: border,
    toolbarControl: raised,
    toolbarControlForeground: text,
    toolbarControlHover: hover,
    surface: dark ? chrome : canvas,
    surfaceRaised: raised,
    surfaceOverlay: raised,
    textMuted: muted,
    input: dark ? "#565960" : "#b8bec9",
    focus: accent,
    accentForeground: dark ? canvas : "#ffffff",
    secondary: chrome,
    secondaryForeground: text,
    muted: chrome,
    mutedForeground: muted,
    placeholder: muted,
    secondaryLabel: muted,
    iconMuted: muted,
    accentSurface: hover,
    accentSurfaceForeground: text,
    messageSurface: dark ? "#303641" : "#e5eafa",
    messageForeground: text,
    messageAction: action,
    messageActionForeground: "#ffffff",
    messageActionHover: "#2854a8",
    codeBackground: dark ? canvas : chrome,
    codeForeground: text,
    sidebar: chrome,
    sidebarForeground: text,
    sidebarMutedForeground: muted,
    sidebarControlSurface: hover,
    sidebarRowHover: hover,
    sidebarRowActive: selected,
    sidebarRowSelected: selected,
    sidebarBorder: border,
    terminalBackground: canvas,
    terminalForeground: text,
    terminalCursor: accent,
    terminalSelection: selected,
  };
}

export const paperkiteColors = { light: palette("light"), dark: palette("dark") };
