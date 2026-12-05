import { defineTheme } from "@astryxdesign/core/theme"
import { neutralTheme } from "@astryxdesign/theme-neutral"

/**
 * Memos paper and graphite, expressed as Astryx tokens.
 * Light and dark values are the same hexes as src/styles.css.
 * Accent swatches (moss, clay, slate) override these variables at runtime.
 */
export const memosTheme = defineTheme({
  name: "memos",
  extends: neutralTheme,
  typography: {
    scale: { base: 16, ratio: 1.2 },
    body: {
      family: "system-ui",
      fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      weight: "normal",
    },
    heading: {
      family: "system-ui",
      fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      weight: "semibold",
    },
  },
  motion: { fast: 160, medium: 280, ratio: 0.8, character: "crisp" },
  tokens: {
    "--color-background-body": ["#f6f5f3", "#141413"],
    "--color-background-surface": ["#ffffff", "#1c1c1a"],
    "--color-background-card": ["#ffffff", "#1c1c1a"],
    "--color-background-popover": ["#ffffff", "#1c1c1a"],
    "--color-background-muted": ["#eeece8", "#2a2a27"],
    "--color-text-primary": ["#1c1b19", "#f3f1ec"],
    "--color-text-secondary": ["#5c5852", "#c8c2b8"],
    "--color-text-disabled": ["#6f6a64", "#a39e94"],
    "--color-accent": ["#1c1b19", "#f3f1ec"],
    "--color-on-accent": ["#f6f5f3", "#1c1c1a"],
    "--color-text-accent": ["#1c1b19", "#f3f1ec"],
    "--color-icon-accent": ["#1c1b19", "#f3f1ec"],
    "--color-icon-primary": ["#1c1b19", "#f3f1ec"],
    "--color-icon-secondary": ["#5c5852", "#c8c2b8"],
    "--color-icon-disabled": ["#6f6a64", "#a39e94"],
    "--color-border": ["rgba(28, 27, 25, 0.12)", "rgba(243, 241, 236, 0.14)"],
    "--color-border-emphasized": ["rgba(28, 27, 25, 0.24)", "rgba(243, 241, 236, 0.26)"],
    "--color-overlay": ["rgba(28, 27, 25, 0.46)", "rgba(0, 0, 0, 0.62)"],
    "--color-overlay-hover": ["rgba(28, 27, 25, 0.05)", "rgba(243, 241, 236, 0.06)"],
    "--color-overlay-pressed": ["rgba(28, 27, 25, 0.1)", "rgba(243, 241, 236, 0.1)"],
    "--color-neutral": ["#eeece8", "#2a2a27"],
    "--color-error": ["#9d2c2c", "#f0b4b0"],
    "--color-on-error": ["#ffffff", "#1c1b19"],
    "--color-text-error": ["#9d2c2c", "#f0b4b0"],
    "--color-success": ["#1e6b38", "#9dceb0"],
    "--color-text-success": ["#1e6b38", "#9dceb0"],
    "--color-track": ["#8a847c", "#6e6a64"],
    "--color-shadow": ["rgba(28, 27, 25, 0.08)", "rgba(0, 0, 0, 0)"],
  },
  components: {
    button: {
      base: { borderRadius: "12px", fontWeight: "600" },
      "variant:ghost": { color: "var(--color-accent)" },
      "variant:destructive": {
        backgroundColor: "transparent",
        color: "var(--color-error)",
      },
    },
    "text-input": {
      base: { borderRadius: "12px" },
    },
    "text-area": {
      base: { borderRadius: "12px" },
    },
    "text-area-control": {
      base: {
        borderRadius: "12px",
        backgroundColor: "var(--color-background-muted)",
      },
    },
    "segmented-control": {
      base: { borderRadius: "12px" },
    },
    token: {
      base: { borderRadius: "8px" },
    },
    "toggle-button": {
      base: { borderRadius: "8px" },
    },
    switch: {
      base: {
        "--color-background-gray": "light-dark(#8a847c, #6e6a64)",
      },
    },
  },
})
