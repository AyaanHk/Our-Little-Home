import { useTheme } from '../app/ThemeProvider'

export function ThemeToggle() {
  const { resolved, setMode } = useTheme()
  const night = resolved === 'night'
  return (
    <button
      type="button"
      className="btn top-icon-btn !min-w-[44px] !px-3 text-lg"
      onClick={() => setMode(night ? 'light' : 'night')}
      aria-label={night ? 'Switch to day mode' : 'Switch to night mode'}
    >
      <span aria-hidden="true">{night ? '☀️' : '🌙'}</span>
    </button>
  )
}
