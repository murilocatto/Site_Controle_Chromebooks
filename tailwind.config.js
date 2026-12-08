/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  future: {
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      colors: {
        anglo: {
          navy: '#0B1F3A',
          primary: '#005490',
          blue: '#163A6B',
          cobalt: '#2B7CD3',
          emilioBlue: '#3280C1',
          emilioGreen: '#7BAA4D',
          red: '#BE123C',
          redHover: '#9F1239',
          stone: '#F5F3EE',
          recessed: '#EDEAE3',
          carbon: '#0E1116',
          panel: '#151921',
          railDark: '#090C11',
        },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    },
  },
  plugins: [],
};
