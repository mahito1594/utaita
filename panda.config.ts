import { defineConfig } from "@pandacss/dev";

export default defineConfig({
  // Panda v2 adds no presets by default; keep v1's implicit pair explicitly.
  presets: ["@pandacss/preset-base", "@pandacss/preset-panda"],
  preflight: true,
  include: ["./src/**/*.{js,jsx,ts,tsx}"],
  exclude: [],
  outdir: "styled-system",
  globalCss: {
    html: {
      // Light-only UI (docs/design.md): keeps native widgets (scrollbars, form
      // controls) light even when the OS prefers dark.
      colorScheme: "light",
      // Reserve the scrollbar's column even before a page is long enough to
      // need one, so the centered column does not shift sideways as content
      // arrives.
      scrollbarGutter: "stable",
    },
    body: {
      bg: "bg.canvas",
      color: "text.default",
      fontFamily: "sans",
    },
  },
  theme: {
    extend: {
      // The raw palette: five identity anchors (the three below plus the
      // preset's white) and the shades mixed from them (docs/design.md).
      // Components must consume semantic tokens only. The contrast ratios
      // are WCAG 2.x relative-luminance results.
      tokens: {
        colors: {
          // Anchor. Deep emphasis and brand; 15.0:1 on white.
          chocolateCosmos: { value: "#451722" },
          // Anchor. Warm sand: never used directly, it is the far end every
          // derived surface and the muted text are mixed toward. Jet on it
          // reaches 6.9:1, amaranth only 3.9:1.
          dun: { value: "#C9BEA3" },
          // Anchor. Body text; 12.6:1 on white.
          jet: { value: "#333333" },
          amaranth: {
            // Anchor. Accent; 7.2:1 against white in either direction, so
            // it serves both as link text on white and as a filled button
            // under white text. It stays above 5:1 on every cream shade; on
            // dun itself it is for large elements only (docs/design.md).
            DEFAULT: { value: "#A02C3F" },
            // Darkened amaranth for hover; 8.8:1 on white.
            deep: { value: "#8A2536" },
          },
          // Mixed along white → dun.
          cream: {
            // Page canvas; a surface only, no text is checked against it.
            50: { value: "#FAF8F3" },
            // Subtle background and hover; jet on it reaches 10.9:1.
            100: { value: "#F2EEE3" },
            // Borders; never under or behind text.
            200: { value: "#E3DCC9" },
          },
          // Errors get a hue of their own, because the accent is already
          // red (docs/design.md).
          sienna: {
            // Burnt sienna; 6.1:1 on white, 5.2:1 on sienna.pale.
            DEFAULT: { value: "#A0490F" },
            // Error-banner background.
            pale: { value: "#FBEADD" },
          },
          // Mixed along jet → dun. Muted text; 5.8:1 on white, 5.0:1 on
          // cream.100.
          taupe: { value: "#6B6558" },
        },
      },
      semanticTokens: {
        colors: {
          bg: {
            // canvas = page, surface = cards; the page sits one paper-tone
            // below the cards so the column reads as sheets on a desk.
            canvas: { value: "{colors.cream.50}" },
            surface: { value: "{colors.white}" },
            subtle: { value: "{colors.cream.100}" },
            // Media-overlay scrim: a near-black pulled toward the chocolate
            // cosmos hue, so a full-screen image sits on the palette rather
            // than on neutral grey. The one semantic token holding a literal:
            // the alpha is part of the value and no anchor carries one.
            // Nothing is read against it, so no contrast is checked.
            backdrop: { value: "rgba(28, 16, 19, 0.92)" },
          },
          text: {
            default: { value: "{colors.jet}" },
            muted: { value: "{colors.taupe}" },
            brand: { value: "{colors.chocolateCosmos}" },
            onAccent: { value: "{colors.white}" },
          },
          accent: {
            default: { value: "{colors.amaranth}" },
            hover: { value: "{colors.amaranth.deep}" },
          },
          border: {
            default: { value: "{colors.cream.200}" },
          },
          error: {
            default: { value: "{colors.sienna}" },
            subtle: { value: "{colors.sienna.pale}" },
          },
        },
      },
    },
  },
});
