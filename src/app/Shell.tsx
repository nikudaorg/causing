import { NavLink, Outlet } from 'react-router';
import { cx } from '@/ui';

const items = [
  { to: '/', label: 'Log', glyph: '●' },
  { to: '/history', label: 'History', glyph: '≡' },
  { to: '/findings', label: 'Findings', glyph: '⇢' },
  { to: '/ask', label: 'Ask', glyph: '?' },
  { to: '/lab', label: 'Lab', glyph: '◆' },
] as const;

const secondary = [
  { to: '/factors', label: 'Factors' },
  { to: '/settings', label: 'Settings' },
] as const;

export const Shell = () => (
  <div className="min-h-dvh md:grid md:grid-cols-[220px_1fr]">
    <nav className="hidden md:flex md:flex-col md:sticky md:top-0 md:h-dvh md:border-r md:border-rule-hour md:bg-sheet md:px-3 md:py-5" aria-label="Primary">
      <NavLink to="/" className="mb-6 px-2 grid-label text-[15px] tracking-[0.12em]">
        Causing
      </NavLink>
      <div className="flex flex-col gap-0.5">
        {items.map((it) => (
          <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => cx('flex h-9 items-center gap-3 rounded-sm px-2 transition-colors duration-(--dur)', isActive ? 'bg-wash text-ink font-medium' : 'text-ink-2 hover:bg-wash hover:text-ink')}>
            <span className="w-4 text-center text-[12px] text-ink-3" aria-hidden>
              {it.glyph}
            </span>
            {it.label}
          </NavLink>
        ))}
      </div>
      <div className="mt-6 border-t border-rule pt-4 flex flex-col gap-0.5">
        {secondary.map((it) => (
          <NavLink key={it.to} to={it.to} className={({ isActive }) => cx('flex h-9 items-center rounded-sm px-2 transition-colors duration-(--dur)', isActive ? 'bg-wash text-ink font-medium' : 'text-ink-2 hover:bg-wash hover:text-ink')}>
            {it.label}
          </NavLink>
        ))}
      </div>
    </nav>
    <div className="flex items-center justify-between px-4 pt-[max(10px,env(safe-area-inset-top))] md:hidden">
      <NavLink to="/" className="grid-label text-[12px] tracking-[0.12em] text-ink-2">
        Causing
      </NavLink>
      <div className="flex items-center gap-1">
        {secondary.map((it) => (
          <NavLink key={it.to} to={it.to} className={({ isActive }) => cx('h-8 rounded-sm px-2.5 text-[13px] leading-8 transition-colors duration-(--dur)', isActive ? 'bg-wash text-ink font-medium' : 'text-ink-2 hover:bg-wash hover:text-ink')}>
            {it.label}
          </NavLink>
        ))}
      </div>
    </div>
    <main className="mx-auto w-full max-w-[1040px] px-4 pb-[calc(76px+env(safe-area-inset-bottom))] pt-3 md:px-8 md:pb-12 md:pt-8">
      <Outlet />
    </main>
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule-hour bg-sheet pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Primary">
      {items.map((it) => (
        <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => cx('flex h-14 flex-col items-center justify-center gap-0.5 transition-colors duration-(--dur)', isActive ? 'text-ink' : 'text-ink-3')}>
          {({ isActive }) => (
            <>
              <span className={cx('text-[14px] leading-none', isActive ? 'text-express' : '')} aria-hidden>
                {it.glyph}
              </span>
              <span className="kicker text-[10px]" style={{ color: 'inherit' }}>
                {it.label}
              </span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  </div>
);
