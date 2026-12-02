import { useLocation } from 'react-router-dom'

const TITLES = {
  '/login': 'Log in',
  '/signup': 'Sign up',
  '/upload': 'Upload',
  '/files': 'My files',
}

// Desktop icons. Positions are fixed so the layout is the same on every render.
// Items marked extra are hidden on narrow screens.
const ITEMS = [
  { kind: 'folder', label: 'Homework', x: '5%', y: '9%', r: '-8deg', d: '0s', c: '#ffd23f' },
  { kind: 'folder', label: 'Music', x: '84%', y: '7%', r: '6deg', d: '-1.2s', c: '#ff5fa2', extra: true },
  { kind: 'disk', label: 'Backup', x: '7%', y: '52%', r: '4deg', d: '-2.4s', c: '#8ee000' },
  { kind: 'folder', label: 'Old stuff', x: '3%', y: '78%', r: '-3deg', d: '-1.8s', c: '#2b9bff', extra: true },
  { kind: 'folder', label: 'Taxes 1998', x: '86%', y: '50%', r: '-5deg', d: '-0.7s', c: '#ff8c1a' },
  { kind: 'disk', label: 'Games', x: '82%', y: '80%', r: '8deg', d: '-3s', c: '#b388ff', extra: true },
  { kind: 'folder', label: 'Vacation', x: '18%', y: '74%', r: '2deg', d: '-2s', c: '#ff5fa2' },
]

function Folder() {
  return (
    <svg viewBox="0 0 80 60" aria-hidden="true">
      <path className="folder-back" d="M4 6 Q4 3 7 3 H28 L34 10 H73 Q76 10 76 13 V54 Q76 57 73 57 H7 Q4 57 4 54 Z" />
      <path className="folder-front" d="M4 20 H76 V54 Q76 57 73 57 H7 Q4 57 4 54 Z" />
    </svg>
  )
}

function Disk() {
  return (
    <svg viewBox="0 0 60 60" aria-hidden="true">
      <rect className="disk-face" x="2" y="2" width="56" height="56" rx="4" />
      <rect className="disk-shutter" x="14" y="2" width="30" height="16" />
      <rect className="disk-tag" x="10" y="32" width="40" height="22" />
    </svg>
  )
}

function DesktopItem({ kind, label, x, y, r, d, c, extra }) {
  return (
    <div
      className={`desktop-item${extra ? ' is-extra' : ''}`}
      style={{ left: x, top: y, '--r': r, '--d': d, '--c': c }}
    >
      {kind === 'disk' ? <Disk /> : <Folder />}
      <span className="desktop-label">{label}</span>
    </div>
  )
}

export default function Desktop({ children }) {
  const { pathname } = useLocation()
  const title = TITLES[pathname] ?? 'File Manager'

  return (
    <div className="desktop">
      <div className="folders" aria-hidden="true">
        {ITEMS.map((item) => (
          <DesktopItem key={item.label} {...item} />
        ))}
      </div>

      {/* key remounts the window on each page change, which replays the entrance */}
      <section className="window" key={pathname} aria-label={title}>
        <header className="title-bar">
          <span>{title}</span>
          <span className="title-buttons" aria-hidden="true">
            <span>_</span>
            <span>□</span>
            <span>×</span>
          </span>
        </header>
        <div className="window-body">{children}</div>
      </section>

      <footer className="taskbar">
        <span className="start-button">Start</span>
        <span className="task-button">{title}</span>
      </footer>
    </div>
  )
}
