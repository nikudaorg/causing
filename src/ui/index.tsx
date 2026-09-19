import { forwardRef, useEffect, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

const cx = (...xs: (string | false | undefined | null)[]): string => xs.filter(Boolean).join(' ');
export { cx };

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg'; busy?: boolean };

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-sm font-medium select-none transition-[background-color,border-color,color,opacity] duration-(--dur) ease-(--ease) disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap';
const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-express text-white hover:brightness-110 active:brightness-95 border border-transparent',
  secondary: 'bg-sheet text-ink border border-rule-hour hover:bg-wash active:bg-wash',
  ghost: 'bg-transparent text-ink-2 hover:bg-wash hover:text-ink border border-transparent',
  danger: 'bg-transparent text-status-critical border border-rule-hour hover:bg-express-wash',
};
const buttonSizes = { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4', lg: 'h-12 px-5 text-[15px]' };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'secondary', size = 'md', busy = false, className, children, disabled, ...rest }, ref) {
  return (
    <button ref={ref} className={cx(buttonBase, buttonVariants[variant], buttonSizes[size], className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="inline-block size-3 rounded-full border-2 border-current border-r-transparent animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
});

export const inputClass =
  'h-10 w-full rounded-sm border border-rule-hour bg-sheet px-3 text-ink placeholder:text-ink-3 transition-colors duration-(--dur) focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-(--focus) focus-visible:outline-offset-2 disabled:opacity-50';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(inputClass, className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} className={cx(inputClass, 'appearance-none pr-8 bg-no-repeat bg-[right_10px_center]', className)} style={{ backgroundImage: 'linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%)', backgroundPosition: 'calc(100% - 14px) 50%, calc(100% - 9px) 50%', backgroundSize: '5px 5px, 5px 5px' }} {...rest} />;
});

export const Field = ({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => ReactNode }) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children(id)}
      {error !== undefined ? (
        <p className="text-[12px] text-status-critical" role="alert">
          {error}
        </p>
      ) : hint !== undefined ? (
        <p className="text-[12px] text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
};

export const Switch = ({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) => (
  <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 py-2 text-left">
    <span className="flex flex-col">
      <span className="font-medium">{label}</span>
      {description !== undefined ? <span className="text-[12px] text-ink-3">{description}</span> : null}
    </span>
    <span className={cx('relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors duration-(--dur)', checked ? 'bg-ink border-ink' : 'bg-rule border-rule-hour')} aria-hidden>
      <span className={cx('absolute size-4 rounded-full bg-sheet shadow-sm transition-transform duration-(--dur) ease-(--ease)', checked ? 'translate-x-[19px]' : 'translate-x-[3px]')} />
    </span>
  </button>
);

export const Segmented = <T extends string>({ value, options, onChange, ariaLabel, size = 'md' }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; ariaLabel: string; size?: 'sm' | 'md' }) => (
  <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-sm border border-rule-hour bg-sheet p-0.5">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={value === o.value}
        onClick={() => onChange(o.value)}
        className={cx('rounded-[4px] font-medium transition-colors duration-(--dur)', size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[13px]', value === o.value ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-wash hover:text-ink')}
      >
        {o.label}
      </button>
    ))}
  </div>
);

export const Kicker = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('kicker', className)}>{children}</div>;

export const SectionHeading = ({ kicker, title, aside }: { kicker?: string; title: string; aside?: ReactNode }) => (
  <div className="mb-3 mt-8 flex items-end justify-between gap-3 first:mt-0">
    <div>
      {kicker !== undefined ? <Kicker className="mb-1">{kicker}</Kicker> : null}
      <h2 className="text-[18px] leading-tight">{title}</h2>
    </div>
    {aside}
  </div>
);

export const EmptyState = ({ title, body, action }: { title: string; body: string; action?: ReactNode }) => (
  <div className="ruled px-5 py-8 text-center">
    <p className="font-medium">{title}</p>
    <p className="mx-auto mt-1 max-w-[46ch] text-ink-2">{body}</p>
    {action !== undefined ? <div className="mt-4 flex justify-center">{action}</div> : null}
  </div>
);

export const Skeleton = ({ className }: { className?: string }) => <div className={cx('animate-pulse rounded-sm bg-wash', className)} aria-hidden />;

/** Evidence grade word with a small mark. Never color alone. */
export const GradeTag = ({ grade }: { grade: 'randomized' | 'adjusted' | 'correlation' | 'confounded' }) => {
  const spec = {
    randomized: { mark: '◆', text: 'randomized', cls: 'text-status-good-ink' },
    adjusted: { mark: '●', text: 'adjusted', cls: 'text-ink' },
    correlation: { mark: '○', text: 'correlation', cls: 'text-ink-2' },
    confounded: { mark: '△', text: 'confounded', cls: 'text-express-ink' },
  }[grade];
  return (
    <span className={cx('inline-flex items-center gap-1 kicker', spec.cls)}>
      <span aria-hidden>{spec.mark}</span>
      {spec.text}
    </span>
  );
};

// Toast with undo -------------------------------------------------------------

export type ToastSpec = { readonly id: number; readonly message: string; readonly undo?: () => Promise<void> | void };

export const Toast = ({ toast, onDismiss }: { toast: ToastSpec | undefined; onDismiss: (id: number) => void }) => {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (toast === undefined) return;
    const t = window.setTimeout(() => onDismiss(toast.id), 6000);
    return () => window.clearTimeout(t);
  }, [toast, onDismiss]);
  if (toast === undefined) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 md:bottom-6 md:left-[220px]" role="status" aria-live="polite">
      <div className="anim-rise pointer-events-auto flex items-center gap-3 rounded-lg border border-rule-hour bg-sheet px-4 py-2.5 shadow-(--shadow-float)">
        <span className="text-[13px]">{toast.message}</span>
        {toast.undo !== undefined ? (
          <Button
            size="sm"
            variant="ghost"
            busy={busy}
            className="text-express-ink"
            onClick={async () => {
              setBusy(true);
              try {
                await toast.undo?.();
              } finally {
                setBusy(false);
                onDismiss(toast.id);
              }
            }}
          >
            Undo
          </Button>
        ) : null}
      </div>
    </div>
  );
};

export const useToasts = () => {
  const [toast, setToast] = useState<ToastSpec | undefined>(undefined);
  const show = (message: string, undo?: ToastSpec['undo']) => setToast({ id: Date.now(), message, ...(undo !== undefined ? { undo } : {}) });
  const dismiss = (id: number) => setToast((t) => (t?.id === id ? undefined : t));
  return { toast, show, dismiss };
};

// Kind glyphs -------------------------------------------------------------------

export const kindGlyph: Record<'event' | 'interval' | 'rating' | 'measure', string> = {
  event: '●',
  interval: '▬',
  rating: '◔',
  measure: '#',
};

export const kindLabel: Record<'event' | 'interval' | 'rating' | 'measure', string> = {
  event: 'moment',
  interval: 'span',
  rating: 'rating',
  measure: 'measure',
};

/** Inline confirmation: replaces a destructive button with a two-step confirm. */
export const ConfirmButton = ({ label, confirmLabel, onConfirm, variant = 'danger', size = 'sm' }: { label: string; confirmLabel: string; onConfirm: () => Promise<unknown> | void; variant?: ButtonVariant; size?: 'sm' | 'md' }) => {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  if (!armed) {
    return (
      <Button size={size} variant={variant} onClick={() => setArmed(true)}>
        {label}
      </Button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size={size}
        variant="primary"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setArmed(false);
          }
        }}
      >
        {confirmLabel}
      </Button>
      <Button size={size} variant="ghost" onClick={() => setArmed(false)}>
        Cancel
      </Button>
    </span>
  );
};
