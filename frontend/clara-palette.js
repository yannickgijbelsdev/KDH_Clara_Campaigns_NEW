/*
 * Clara palette (light and dark).
 *
 * The app's pages are written with ordinary Tailwind colour classes
 * (bg-white, text-slate-900, bg-rose-600, …). Instead of rewriting every page,
 * those colour scales are pointed at CSS variables here. On :root the
 * variables hold the dark Clara design; inside an element with the
 * `light-scope` class they hold the original light values again. Use
 * `light-scope` for things that must stay light, like email previews and the
 * public subscribe page.
 *
 * Every colour has three roles, because one light colour does not map to one
 * dark colour: `bg-white` must become the dark card surface while
 * `text-white` must stay white, and `text-rose-600` (a link) must become
 * lighter while `bg-rose-600` (a button) stays a solid brand colour.
 *   base -> backgrounds, borders, rings, gradients, shadows
 *   text -> text colour (and placeholder)
 *   bg   -> background only, where it differs from base
 */
const defaults = require("tailwindcss/colors");

const SURFACE = "#161A22";

// Mix a colour over the card surface, to turn light tints into dark tints.
function tint(hex, a, over = SURFACE) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r1, g1, b1] = p(hex);
  const [r2, g2, b2] = p(over);
  const m = (x, y) => Math.round(x * a + y * (1 - a)).toString(16).padStart(2, "0");
  return `#${m(r1, r2)}${m(g1, g2)}${m(b1, b2)}`;
}

// Original brand scale (Tailwind's rose was already overridden with periwinkle).
const BRAND = {
  50: "#f3f4fa", 100: "#e7e9f4", 200: "#d0d4e8", 300: "#aab2d4", 400: "#8f99c5",
  500: "#7380b6", 600: "#6673ab", 700: "#545f8f", 800: "#454d72", 900: "#3b415e", 950: "#252a40",
};

const light = {
  white: { base: "#ffffff", text: "#ffffff" },
  slate: { base: defaults.slate, text: defaults.slate, bg: defaults.slate },
  rose: { base: BRAND, text: BRAND },
  emerald: { base: defaults.emerald, text: defaults.emerald },
  amber: { base: defaults.amber, text: defaults.amber },
  sky: { base: defaults.sky, text: defaults.sky },
  indigo: { base: defaults.indigo, text: defaults.indigo },
};

const statusTints = (c, text) => ({
  base: { ...defaults[c], 50: tint(defaults[c][500], 0.12), 100: tint(defaults[c][500], 0.2), 200: tint(defaults[c][500], 0.34), 300: tint(defaults[c][500], 0.5) },
  text: { ...defaults[c], ...text },
});

const dark = {
  white: { base: SURFACE, text: "#ffffff" },
  slate: {
    base: {
      50: "#11141B", 100: "#1F2430", 200: "#2A3140", 300: "#3A4252", 400: "#6E7889", 500: "#8B95A7",
      600: "#A3ADBF", 700: "#3A4252", 800: "#3A4252", 900: "#0B0D12", 950: "#07090C",
    },
    text: {
      50: "#F1F4F9", 100: "#E8ECF4", 200: "#DCE1EA", 300: "#566073", 400: "#7D8799", 500: "#8B95A7",
      600: "#A3ADBF", 700: "#C3CAD6", 800: "#DCE1EA", 900: "#E8ECF4", 950: "#F1F4F9",
    },
    // Dark buttons (bg-slate-900 text-white) become raised dark-grey buttons.
    bg: { 700: "#3A4252", 800: "#3A4252", 900: "#2A3140", 950: "#0B0D12" },
  },
  rose: {
    base: {
      50: tint("#7380B6", 0.14), 100: tint("#7380B6", 0.22), 200: tint("#7380B6", 0.36), 300: tint("#7380B6", 0.55),
      400: "#8F99C5", 500: "#7380B6", 600: "#5F6CA6", 700: "#545F96", 800: "#454D72", 900: "#3B415E", 950: "#252A40",
    },
    text: {
      50: "#F3F4FA", 100: "#E7E9F4", 200: "#D3D9F2", 300: "#C3C9E6", 400: "#B4BDE6", 500: "#AAB4E0",
      600: "#AAB4E0", 700: "#B4BDE6", 800: "#C3C9E6", 900: "#D3D9F2", 950: "#E7E9F4",
    },
  },
  emerald: statusTints("emerald", { 500: "#34D399", 600: "#34D399", 700: "#6EE7B7", 800: "#A7F3D0" }),
  amber: statusTints("amber", { 500: "#FBBF24", 600: "#FBBF24", 700: "#FCD34D", 800: "#FDE68A" }),
  sky: statusTints("sky", { 500: "#38BDF8", 600: "#7DD3FC", 700: "#BAE6FD", 800: "#E0F2FE" }),
  indigo: statusTints("indigo", { 500: "#A5B4FC", 600: "#A5B4FC", 700: "#C7D2FE", 800: "#E0E7FF" }),
};

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");
const varName = (family, role, shade) => `--clr-${family}-${role}${shade == null ? "" : `-${shade}`}`;

// CSS variables for one palette (dark or light).
function cssVars(pal) {
  const out = {};
  for (const [family, roles] of Object.entries(pal)) {
    for (const [role, scale] of Object.entries(roles)) {
      if (typeof scale === "string") out[varName(family, role)] = channels(scale);
      else for (const [shade, hex] of Object.entries(scale)) {
        if (/^\d+$/.test(shade) && typeof hex === "string" && hex.startsWith("#")) out[varName(family, role, shade)] = channels(hex);
      }
    }
  }
  return out;
}

// Tailwind colour entries that read those variables.
function twColors(role) {
  const out = {};
  for (const [family, roles] of Object.entries(dark)) {
    const scale = roles[role];
    if (!scale) continue;
    if (typeof scale === "string") { out[family] = `rgb(var(${varName(family, role)}) / <alpha-value>)`; continue; }
    out[family] = {};
    for (const shade of Object.keys(scale)) {
      if (/^\d+$/.test(shade)) out[family][shade] = `rgb(var(${varName(family, role, shade)}) / <alpha-value>)`;
    }
  }
  return out;
}

// Light values for the shades the dark palette overrides in the `bg` role.
light.slate.bg = Object.fromEntries(Object.keys(dark.slate.bg).map((k) => [k, defaults.slate[k]]));

module.exports = {
  colors: twColors("base"),
  textColor: twColors("text"),
  backgroundColor: twColors("bg"),
  darkVars: cssVars(dark),
  lightVars: cssVars(light),
};
