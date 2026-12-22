const tonos = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // "blue" es el color del negocio, configurable en Ajustes
        blue: Object.fromEntries(tonos.map((t) => [t, `rgb(var(--marca-${t}) / <alpha-value>)`])),
      },
    },
  },
  plugins: [],
}
