/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#090D16', 900: '#0F172A', 800: '#131C31', 700: '#1E293B' },
        // Textos secundarios más legibles sobre el fondo oscuro (los grises de Tailwind quedaban opacos).
        slate: { 400: '#B4C0D0', 500: '#9AA8BC', 600: '#8392A8' },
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
