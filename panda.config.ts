import { defineConfig } from "@pandacss/dev";

// The raw palette: five identity anchors and the shades mixed from them
// (docs/design.md). It is a constant of this file and not a set of tokens, so
// that only the semantic tokens below reach components. The contrast ratios
// are WCAG 2.x relative-luminance results.
const palette = {
  // Anchor. Card surfaces and the text on a filled accent.
  white: "#fff",
  // Anchor. Deep emphasis and brand; 15.0:1 on white.
  chocolateCosmos: "#451722",
  // Anchor. Warm sand: never used directly, it is the far end every derived
  // surface and the muted text are mixed toward. Jet on it reaches 6.8:1,
  // amaranth only 3.9:1.
  dun: "#C9BEA3",
  // Anchor. Body text; 12.6:1 on white.
  jet: "#333333",
  // Anchor. Accent; 7.2:1 against white in either direction, so it serves
  // both as link text on white and as a filled button under white text. It
  // stays above 5:1 on every cream shade; on dun itself it is for large
  // elements only (docs/design.md).
  amaranth: "#A02C3F",
  // Darkened amaranth for hover; 8.8:1 on white.
  amaranthDeep: "#8A2536",
  // The creams are mixed along white → dun.
  // Page canvas; a surface only, no text is checked against it.
  cream50: "#FAF8F3",
  // Subtle background and hover; jet on it reaches 10.9:1.
  cream100: "#F2EEE3",
  // Borders; never under or behind text.
  cream200: "#E3DCC9",
  // Errors get a hue of their own, because the accent is already red
  // (docs/design.md). Burnt sienna; 6.1:1 on white, 5.2:1 on siennaPale.
  sienna: "#A0490F",
  // Error-banner background.
  siennaPale: "#FBEADD",
  // Mixed along jet → dun. Muted text; 5.8:1 on white, 5.0:1 on cream100.
  taupe: "#6B6558",
} as const;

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
  // Only token values type-check where a property has tokens; a one-off value
  // is written in the escape-hatch form, "[85vh]".
  strictTokens: true,
  theme: {
    tokens: {
      // No color is a primitive token, and the presets' color scales are
      // replaced by this empty set. A component can therefore name only the
      // semantic colors below: a raw palette reference or a hex literal in a
      // style object fails type checking. The escape-hatch form is not
      // checked, so it is for dimensions only, never for a color.
      colors: {},
    },
    extend: {
      semanticTokens: {
        colors: {
          bg: {
            // canvas = page, surface = cards; the page sits one paper-tone
            // below the cards so the column reads as sheets on a desk.
            canvas: { value: palette.cream50 },
            surface: { value: palette.white },
            subtle: { value: palette.cream100 },
            // Media-overlay scrim: a near-black pulled toward the chocolate
            // cosmos hue, so a full-screen image sits on the palette rather
            // than on neutral grey. It is not in the palette because the
            // alpha is part of the value and no anchor carries one. Nothing
            // is read against it, so no contrast is checked.
            backdrop: { value: "rgba(28, 16, 19, 0.92)" },
          },
          text: {
            default: { value: palette.jet },
            muted: { value: palette.taupe },
            brand: { value: palette.chocolateCosmos },
            onAccent: { value: palette.white },
          },
          accent: {
            default: { value: palette.amaranth },
            hover: { value: palette.amaranthDeep },
          },
          border: {
            default: { value: palette.cream200 },
          },
          error: {
            default: { value: palette.sienna },
            subtle: { value: palette.siennaPale },
          },
        },
      },
    },
  },
});
