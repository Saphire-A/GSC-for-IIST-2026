/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // ── 3-tone base palette ───────────────────────────────
        // #000000 black  →  #96705B taupe  →  #FFEEDB cream
        base:    '#000000',   // absolute black
        bg:      '#0A0604',   // near-black page bg
        panel:   '#0F0906',   // panel bg
        card:    '#160C07',   // card bg
        card2:   '#1E1109',   // inset card
        border:  '#3D2A1E',   // dark taupe border (50% of #96705B darkened)
        hover:   '#96705B',   // taupe — hover/active border

        // ── Text ──────────────────────────────────────────────
        text:    '#FFEEDB',   // cream — primary text
        sub:     '#C9A88E',   // mid taupe — secondary text
        dim:     '#96705B',   // taupe — muted/placeholder

        // ── Accent = cream on dark ────────────────────────────
        amber:   '#FFEEDB',   // cream highlight (replaces amber)
        taupe:   '#96705B',   // taupe accent

        // ── Semantic status (unchanged) ───────────────────────
        green:   '#39C86A',
        cyan:    '#28A9E8',
        purple:  '#8B6BB8',
        red:     '#D9534F',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
