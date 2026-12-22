export default {
 content: ['./index.html', './share.html', './src/**/*.{ts,tsx}'],
 theme: { extend: {
  colors: {
   royal: {
    50: '#f1f6ff', 100: '#e1edff', 200: '#c9deff', 300: '#a9c9ff', 400: '#76a5ff',
    500: '#3568f5', 600: '#2455e6', 700: '#1943c0', 800: '#163898', 900: '#152e72', 950: '#0c1c48'
   },
   gray: {
    50: '#f7faff', 100: '#edf3ff', 200: '#d9e4f8', 300: '#b4c3df', 400: '#9cafce',
    500: '#8193b3', 600: '#526688', 700: '#33486b', 750: '#263858',
    800: '#1c2c4c', 850: '#162342', 900: '#0c1730', 950: '#090f1f'
   }
  },
  animation: { 'pulse-fast': 'pulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite', 'progress-indeterminate': 'progress-indeterminate 1.5s infinite linear' },
  keyframes: { 'progress-indeterminate': { '0%': { transform: 'translateX(-100%)', width: '20%' }, '100%': { transform: 'translateX(400%)', width: '20%' } } }
 } }, plugins: []
};
