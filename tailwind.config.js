import animate from 'tailwindcss-animate'

/** Colours come from CSS variables in src/styles/theme.css, so the brand can change in one place. */
const v = (name) => `hsl(var(--${name}) / <alpha-value>)`

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    screens: {
      sm: '640px',
      // Big enough for board columns side by side: an open Fold too, a phone turned sideways not (lib/viewport.ts NARROW).
      wide: { raw: '(min-width: 640px) and (min-height: 480px)' },
      // The computer layout. A phone turned sideways is wide but not tall: it keeps the phone layout (lib/viewport.ts PHONE).
      md: { raw: '(min-width: 768px) and (min-height: 480px)' },
      lg: '1024px', xl: '1280px', '2xl': '1536px',
    },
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
        side: v('side'),
        info: { DEFAULT: v('info'), soft: v('info-soft') },
        danger: v('danger'),
        urgent: v('p-urgent'),
        high: v('p-high'),
        medium: v('p-medium'),
        low: v('p-low'),
      },
      fontFamily: {
        sans: ['IBM Plex Sans Arabic', 'system-ui', 'sans-serif'],
        num: ['IBM Plex Mono', 'IBM Plex Sans Arabic', 'ui-monospace', 'monospace'],
      },
      borderRadius: { '2xl': '14px', xl: '12px', lg: '10px', md: '8px', sm: '6px' },
      boxShadow: {
        card: '0 0 0 0 transparent',
        pop: '0 8px 20px -8px rgba(10,10,10,.28)',
        cta: '0 0 0 0 transparent',
      },
    },
  },
  plugins: [animate],
}
