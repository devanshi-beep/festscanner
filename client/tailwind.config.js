import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    path.join(__dirname, 'index.html').replace(/\\/g, '/'),
    path.join(__dirname, 'src/**/*.{js,ts,jsx,tsx}').replace(/\\/g, '/'),
  ],
  theme: {
    extend: {
      fontFamily: {
        heading: ['"Plus Jakarta Sans"', 'sans-serif'],
        body: ['"DM Sans"', 'sans-serif'],
      },
      colors: {
        canvas: '#101114',
        surface: '#202328',
        card: '#25282D',
        accent: '#FF7043',
        turquoise: '#42BDB0',
        ink: '#F4F0E9',
        muted: '#A7A9AE',
        success: '#22C55E',
        danger: '#EF4444',
      },
      borderRadius: {
        '3xl': '24px',
        '4xl': '32px',
      },
      boxShadow: {
        soft: '0 16px 40px -16px rgba(0, 0, 0, 0.55)',
        card: '0 8px 24px -8px rgba(0, 0, 0, 0.45)',
        dock: '0 20px 44px -10px rgba(0, 0, 0, 0.7)',
      },
    },
  },
  plugins: [],
};
