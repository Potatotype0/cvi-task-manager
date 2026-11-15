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
        sand: v('sand'),
        chip: v('chip'),
        border: v('border'),
        line: v('line'),
        fg: v('fg'),
        muted: v('muted'),
        subtle: v('subtle'),
        gold: { DEFAULT: v('gold'), fg: v('gold-fg') },
        accent: { DEFAULT: v('accent'), fg: v('accent-fg'), soft: v('accent-soft'), ink: v('accent-ink') },
        danger: v('danger'),
        urgent: v('p-urgent'),
        high: v('p-high'),
        medium: v('p-medium'),
        low: v('p-low'),
      },
      fontFamily: {
        sans: ['Readex Pro', 'IBM Plex Sans Arabic', 'system-ui', 'sans-serif'],
        num: ['Saira', 'Readex Pro', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl: '16px', lg: '14px', md: '12px', sm: '8px' },
      boxShadow: {
        card: '0 1px 2px rgba(10,10,10,.04), 0 10px 28px -16px rgba(10,10,10,.14)',
        pop: '0 8px 20px -8px rgba(10,10,10,.28)',
        cta: '0 8px 18px -8px rgba(224,48,30,.75)',
      },
    },
  },
  plugins: [animate],
}
