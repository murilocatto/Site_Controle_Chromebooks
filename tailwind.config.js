/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  future: {
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      // Sistema "Folha de Controle": preto e branco por base, um único sinal vermelho
      // para exceção (atraso, manutenção, ação destrutiva). Os valores vivem em
      // src/index.css (:root e .dark); nenhuma cor fora destes tokens.
      colors: {
        canvas: token('canvas'),
        surface: token('surface'),
        sunken: token('sunken'),
        rail: token('rail'),
        line: token('line'),
        'line-strong': token('line-strong'),
        ink: token('ink'),
        'ink-2': token('ink-2'),
        'ink-3': token('ink-3'),
        inverse: token('inverse'),
        'on-inverse': token('on-inverse'),
        signal: token('signal'),
      },
      fontFamily: {
        sans: ['Geist', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        overlay: '0 16px 40px -12px rgb(0 0 0 / 0.22), 0 2px 6px -1px rgb(0 0 0 / 0.08)',
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    },
  },
  plugins: [],
};
