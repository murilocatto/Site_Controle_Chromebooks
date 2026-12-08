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
          navy: '#0F294A',
          primary: '#005490',
          blue: '#163A6B',
          emilioBlue: '#3280C1',
          emilioGreen: '#7BAA4D',
          red: '#C8102E',
          redHover: '#A80D26',
          ice: '#F4F6FA',
        },
      },
      fontFamily: {
        sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    },
  },
  plugins: [],
};
