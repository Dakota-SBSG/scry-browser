import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./src/renderer/index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        chrome: {
          bg: 'var(--aether-chrome-bg)',
          surface: 'var(--aether-surface)',
          hover: 'var(--aether-hover)',
          active: 'var(--aether-active)',
          border: 'var(--aether-border)',
          text: 'var(--aether-text)',
          muted: 'var(--aether-muted)',
          accent: 'var(--aether-accent)',
          'accent-soft': 'var(--aether-accent-soft)',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI Variable"',
          '"Segoe UI"',
          'Inter',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"Cascadia Code"',
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
} satisfies Config;
