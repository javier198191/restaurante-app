const tonos = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Atkinson Hyperlegible Next', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      // Escala en píxeles para pantalla táctil: nada de lo que se lee baja de 16
      fontSize: {
        min: ['16px', '22px'],
        cuerpo: ['18px', '24px'],
        nombre: ['20px', '26px'],
        titulo: ['28px', '34px'],
        total: ['36px', '42px'],
      },
      colors: {
        // "blue" es el color del negocio, configurable en Ajustes
        blue: Object.fromEntries(tonos.map((t) => [t, `rgb(var(--marca-${t}) / <alpha-value>)`])),
      },
    },
  },
  plugins: [],
}
