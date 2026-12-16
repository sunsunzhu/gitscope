/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI"', 'Inter', '-apple-system', 'BlinkMacSystemFont', '"Microsoft YaHei"', 'sans-serif'],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', 'Consolas', '"Courier New"', 'monospace'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        subtle: 'var(--bg-subtle)',
        overlay: 'var(--bg-overlay)',
        muted: 'var(--bg-muted)',
        hover: 'var(--bg-hover)',
        line: 'var(--border-default)',
        'line-muted': 'var(--border-muted)',
        fg: 'var(--fg-default)',
        'fg-secondary': 'var(--fg-secondary)',
        'fg-muted': 'var(--fg-muted)',
        'fg-subtle': 'var(--fg-subtle)',
        accent: 'var(--accent-fg)',
        'accent-link': 'var(--accent-link)',
        'accent-subtle': 'var(--accent-subtle)',
        'accent-border': 'var(--accent-border)',
      },
    },
  },
  plugins: [],
};
