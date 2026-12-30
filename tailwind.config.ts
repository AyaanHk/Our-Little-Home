import type { Config } from 'tailwindcss'

const v = (name: string) => `var(--${name})`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: v('cream'), blush: v('blush'), rose: v('rose'), berry: v('berry'),
        lavender: v('lavender'), periwinkle: v('periwinkle'), butter: v('butter'),
        peach: v('peach'), mint: v('mint'), sky: v('sky'), plum: v('plum'),
        'plum-soft': v('plum-soft'),
        bg: v('bg'), card: v('card'), card2: v('card2'), paper: v('paper'), 'paper-tint': v('paper-tint'), 'paper-line': v('paper-line'), ink: v('ink'), 'ink-soft': v('ink-soft'),
        done: v('done'), primary: v('primary'), 'on-primary': v('on-primary'), line: v('line'),
      },
      fontFamily: {
        heading: ['"Fredoka Variable"', '"Baloo 2"', 'system-ui', 'sans-serif'],
        body: ['"Nunito Variable"', 'system-ui', 'sans-serif'],
        hand: ['Caveat', 'cursive'],
      },
      borderRadius: { card: '24px', bubble: '28px' },
      boxShadow: {
        soft: '0 4px 14px color-mix(in srgb, var(--plum) 10%, transparent)',
        lift: '0 10px 28px color-mix(in srgb, var(--plum) 18%, transparent)',
      },
    },
  },
  plugins: [],
} satisfies Config
