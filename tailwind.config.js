import animate from 'tailwindcss-animate'

/** Colours come from CSS variables in src/styles/theme.css, so the brand can change in one place. */
const v = (name) => `hsl(var(--${name}) / <alpha-value>)`

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: v('surface'),
        raised: v('raised'),
        border: v('border'),
        fg: v('fg'),
        muted: v('muted'),
        gold: { DEFAULT: v('gold'), fg: v('gold-fg') },
        danger: v('danger'),
        urgent: v('p-urgent'),
        high: v('p-high'),
        medium: v('p-medium'),
        low: v('p-low'),
      },
      fontFamily: {
        sans: ['Inter', 'IBM Plex Sans Arabic', 'system-ui', 'sans-serif'],
        ar: ['IBM Plex Sans Arabic', 'Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: { lg: '10px', md: '8px', sm: '6px' },
    },
  },
  plugins: [animate],
}
