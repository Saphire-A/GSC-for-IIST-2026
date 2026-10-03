/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // CanSat brand palette — dark cockpit feel
        surface:  '#0f1117',
        panel:    '#1a1d27',
        border:   '#2a2d3a',
        accent:   '#3b82f6',   // blue-500
        success:  '#22c55e',   // green-500
        warning:  '#f59e0b',   // amber-500
        danger:   '#ef4444',   // red-500
        muted:    '#6b7280',   // gray-500
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
