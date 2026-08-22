import type { Config } from "tailwindcss";

// Design tokens are defined and justified in DESIGN.md (Phase 6). This config
// wires them to Tailwind via CSS variables so the same names drive both the
// light "front-of-house" chrome and the dark auditorium seat-map surface.
const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "var(--ink)",
        paper: "var(--paper)",
        marquee: "var(--marquee)",
        gild: "var(--gild)",
        house: "var(--house)",
        "house-2": "var(--house-2)",
        stage: "var(--stage)",
        stub: "var(--stub)",
        line: "var(--line)",
        muted: "var(--muted)",
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        body: ["var(--font-body)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      borderRadius: {
        stub: "10px",
      },
      keyframes: {
        "seat-shake": {
          "0%, 100%": { transform: "translateX(0)" },
          "25%": { transform: "translateX(-3px)" },
          "75%": { transform: "translateX(3px)" },
        },
      },
      animation: {
        "seat-shake": "seat-shake 220ms ease-in-out",
      },
    },
  },
  plugins: [],
};

export default config;
