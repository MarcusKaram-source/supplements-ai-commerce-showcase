/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', '"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      keyframes: {
        roasPulse: {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(16, 185, 129, 0)' },
          '50%': { boxShadow: '0 0 0 4px rgba(16, 185, 129, 0.28)' },
        },
        bannerSlideIn: {
          '0%': { opacity: '0', transform: 'translateY(-4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'roas-pulse': 'roasPulse 1.1s ease-in-out 2',
        'banner-in': 'bannerSlideIn 220ms ease-out',
      },
    },
  },
  plugins: [],
};
