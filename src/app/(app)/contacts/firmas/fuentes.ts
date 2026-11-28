// The signature fonts, loaded on the server (Mi perfil page) and passed to the
// client signature as class names (next/font inside a client component broke
// the Vercel build). Bundled in ./fonts (SIL Open Font License, from
// @fontsource) instead of next/font/google: downloading them from Google
// during the build failed now and then (2026-11-28).
import localFont from "next/font/local";

const montserrat = localFont({
  src: [
    { path: "./fonts/montserrat-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/montserrat-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/montserrat-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/montserrat-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
});

const barlow = localFont({
  src: [
    { path: "./fonts/barlow-semi-condensed-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/barlow-semi-condensed-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
});

export const FUENTES_FIRMA = { texto: montserrat.className, nombre: barlow.className };
