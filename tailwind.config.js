/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Colores con variables: el modo claro (clase "light" en <html>) los cambia en index.css.
        ink: { 950: 'rgb(var(--ink-950) / <alpha-value>)', 900: 'rgb(var(--ink-900) / <alpha-value>)', 800: 'rgb(var(--ink-800) / <alpha-value>)', 700: 'rgb(var(--ink-700) / <alpha-value>)' },
        slate: { 100: 'rgb(var(--slate-100) / <alpha-value>)', 200: 'rgb(var(--slate-200) / <alpha-value>)', 300: 'rgb(var(--slate-300) / <alpha-value>)', 400: 'rgb(var(--slate-400) / <alpha-value>)', 500: 'rgb(var(--slate-500) / <alpha-value>)', 600: 'rgb(var(--slate-600) / <alpha-value>)' },
        white: 'rgb(var(--white) / <alpha-value>)',
        cyan: { 100: 'rgb(var(--cyan-100) / <alpha-value>)', 200: 'rgb(var(--cyan-200) / <alpha-value>)', 300: 'rgb(var(--cyan-300) / <alpha-value>)', 400: '#22D3EE', 500: '#06B6D4' },
        sky: { 200: 'rgb(var(--sky-200) / <alpha-value>)', 300: 'rgb(var(--sky-300) / <alpha-value>)', 500: '#0EA5E9' },
        emerald: { 200: 'rgb(var(--emerald-200) / <alpha-value>)', 300: 'rgb(var(--emerald-300) / <alpha-value>)', 400: 'rgb(var(--emerald-400) / <alpha-value>)', 500: '#10B981', 600: '#059669' },
        red: { 300: 'rgb(var(--red-300) / <alpha-value>)', 400: 'rgb(var(--red-400) / <alpha-value>)', 500: '#EF4444', 600: '#DC2626' },
        amber: { 100: 'rgb(var(--amber-100) / <alpha-value>)', 200: 'rgb(var(--amber-200) / <alpha-value>)', 300: 'rgb(var(--amber-300) / <alpha-value>)', 400: '#FBBF24', 500: '#F59E0B' },
        // Blanco fijo para texto sobre fondos de color (no cambia con el tema).
        snow: '#FFFFFF',
        accent: '#06B6D4',
        ok: '#10B981',
        warn: '#F59E0B',
        bad: '#EF4444',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(6,182,212,.35), 0 0 24px -6px rgba(6,182,212,.45)',
      },
    },
  },
  plugins: [],
};
