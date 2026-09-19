import { useState, type FormEvent } from 'react';
import { useConvex } from 'convex/react';
import { api } from '@/api';
import { tokenStore } from '@/auth';
import { Button, Field, Input } from '@/ui';

export const SignIn = () => {
  const convex = useConvex();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (value.trim().length === 0) return;
    setBusy(true);
    setError(undefined);
    try {
      const res = await convex.query(api.auth.check, { token: value });
      if (res.kind === 'ok') tokenStore.set(value);
      else if (res.kind === 'wrong') setError('That passphrase does not match. Check for a stray space or a different case.');
      else setError('No passphrase is configured on the backend yet. Set APP_PASSPHRASE in the Convex dashboard.');
    } catch {
      setError('Could not reach the backend. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-dvh grid place-items-center px-5">
      <form onSubmit={submit} className="w-full max-w-[360px] anim-rise">
        <div className="mb-8">
          <div className="grid-label text-[15px] tracking-[0.12em]">Causing</div>
          <h1 className="mt-3 text-[22px] leading-tight">What does what, and when.</h1>
          <p className="mt-2 text-ink-2">One passphrase opens your log on this browser. It stays here until you sign out.</p>
        </div>
        <Field label="Passphrase" {...(error !== undefined ? { error } : {})}>
          {(id) => <Input id={id} type="password" autoComplete="current-password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />}
        </Field>
        <Button type="submit" variant="primary" size="lg" className="mt-4 w-full" busy={busy}>
          Open log
        </Button>
      </form>
    </main>
  );
};
