import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { defaultFactorInput, deviceKindSpec, deviceKinds, factorInputSchema, factorKinds, type AmountSpec, type FactorInput, type FactorKind } from '@shared/domain';
import { api, useAuthedMutation } from '@/api';
import { factorDefaults, useData, type Factor } from '@/app/data';
import { Button, ConfirmButton, Field, Input, Kicker, Segmented, Select, Switch, kindGlyph, kindLabel } from '@/ui';

const parseNumbers = (text: string): number[] =>
  text
    .split(/[,\s]+/)
    .map((x) => Number(x.replace(',', '.')))
    .filter((n) => Number.isFinite(n))
    .slice(0, 8);

const slug = (label: string): string =>
  label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'amount';

/** Named quantities that ride on each occurrence: cups on a coffee, protein on a meal. */
const AmountsEditor = ({ amounts, onChange }: { amounts: readonly AmountSpec[]; onChange: (a: AmountSpec[]) => void }) => {
  const update = (i: number, patch: Partial<AmountSpec>) => onChange(amounts.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-medium text-ink-2">Amounts on each entry</span>
        <Button size="sm" variant="ghost" type="button" onClick={() => onChange([...amounts, { key: `amount_${amounts.length + 1}`, label: '', unit: '', presets: [] }])} disabled={amounts.length >= 6}>
          + Add amount
        </Button>
      </div>
      {amounts.length === 0 ? <p className="text-[12px] text-ink-3">Optional. Each amount becomes a dose the analysis can relate to outcomes (cups → productivity, protein → energy).</p> : null}
      {amounts.map((a, i) => (
        <div key={i} className="grid grid-cols-[1fr_88px_1fr_auto] items-end gap-2">
          <Field label="Label">{(id) => <Input id={id} value={a.label} onChange={(e) => update(i, { label: e.target.value, key: a.key.startsWith('amount_') || a.key === slug(a.label) ? slug(e.target.value) : a.key })} placeholder="cups" maxLength={24} />}</Field>
          <Field label="Unit">{(id) => <Input id={id} value={a.unit} onChange={(e) => update(i, { unit: e.target.value })} placeholder="g" maxLength={12} />}</Field>
          <Field label="Quick values">{(id) => <Input id={id} value={a.presets.join(', ')} onChange={(e) => update(i, { presets: parseNumbers(e.target.value) })} placeholder="1, 2, 3" className="tabular" />}</Field>
          <Button size="sm" variant="ghost" type="button" aria-label={`Remove ${a.label || 'amount'}`} onClick={() => onChange(amounts.filter((_, j) => j !== i))}>
            ×
          </Button>
        </div>
      ))}
    </div>
  );
};

/** "A cannot affect B": background knowledge the engine must respect. */
const Assumptions = () => {
  const { factors, constraints } = useData();
  const add = useAuthedMutation(api.constraints.add);
  const remove = useAuthedMutation(api.constraints.remove);
  const [cause, setCause] = useState('');
  const [effect, setEffect] = useState('');
  const [msg, setMsg] = useState<string | undefined>(undefined);
  const byId = new Map((factors ?? []).map((f) => [f._id, f]));
  const active = (factors ?? []).filter((f) => !f.archived);
  const exo = active.filter((f) => factorDefaults(f).exogenous);
  return (
    <section className="mt-10">
      <Kicker className="mb-1">Assumptions</Kicker>
      <h2 className="text-[18px]">What cannot cause what</h2>
      <p className="mt-1 max-w-[62ch] text-[13px] text-ink-2">Not what is likely, only what is impossible. Ruled-out pairs are never tested, which leaves more statistical power for the rest, and a factor that cannot affect an outcome is never blamed as its confounder.</p>
      {exo.length > 0 ? (
        <p className="mt-3 text-[13px]">
          <span className="text-ink-2">Exogenous (nothing you log affects them): </span>
          {exo.map((f) => f.name).join(', ')}
        </p>
      ) : null}
      <ul className="mt-3 flex flex-col gap-1">
        {(constraints ?? []).map((c) => (
          <li key={c._id} className="flex items-center justify-between gap-3 ruled px-3 py-2 text-[13px]">
            <span>
              <span className="font-medium">{byId.get(c.causeFactorId)?.name ?? '?'}</span> <span className="text-ink-3">cannot affect</span> <span className="font-medium">{byId.get(c.effectFactorId)?.name ?? '?'}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => void remove({ id: c._id })} aria-label="Remove assumption">
              ×
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (cause === '' || effect === '') return;
          const r = await add({ causeFactorId: cause as Factor['_id'], effectFactorId: effect as Factor['_id'] });
          setMsg(r.kind === 'added' ? undefined : r.kind === 'exists' ? 'Already listed.' : 'Pick two different factors.');
          if (r.kind === 'added') {
            setCause('');
            setEffect('');
          }
        }}
      >
        <label className="flex flex-col gap-1 text-[13px] text-ink-2">
          This
          <Select value={cause} onChange={(e) => setCause(e.target.value)} className="w-auto min-w-[160px]">
            <option value="">choose…</option>
            {active.map((f) => (
              <option key={f._id} value={f._id}>
                {f.name}
              </option>
            ))}
          </Select>
        </label>
        <span className="pb-2.5 text-[13px] text-ink-3">cannot affect</span>
        <label className="flex flex-col gap-1 text-[13px] text-ink-2">
          that
          <Select value={effect} onChange={(e) => setEffect(e.target.value)} className="w-auto min-w-[160px]">
            <option value="">choose…</option>
            {active
              .filter((f) => f._id !== cause)
              .map((f) => (
                <option key={f._id} value={f._id}>
                  {f.name}
                </option>
              ))}
          </Select>
        </label>
        <Button type="submit" disabled={cause === '' || effect === ''}>
          Add
        </Button>
        {msg !== undefined ? <span className="pb-2.5 text-[12px] text-ink-3">{msg}</span> : null}
      </form>
    </section>
  );
};

/** Drop an absent device link so the mutation args match the optional validator exactly. */
const toArgs = (i: FactorInput) => {
  const { device, ...rest } = i;
  return device === undefined ? rest : { ...rest, device };
};

const kindHelp: Record<FactorKind, string> = {
  event: 'A moment: coffee, a meeting, a headache. One tap logs it.',
  interval: 'A span with a start and an end: sleep, a walk, being at the office. Tap to start, tap to stop.',
  rating: 'Something you feel, on a scale: productivity 1–7, stress 1–7. Blind entry, anchored ends.',
  measure: 'A number with a unit: heart rate in bpm, weight in kg.',
};

export const FactorsScreen = () => {
  const { factors, entries } = useData();
  const [params, setParams] = useSearchParams();
  const newName = params.get('new');
  const [creating, setCreating] = useState(newName !== null);
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const create = useAuthedMutation(api.factors.create);
  const reorder = useAuthedMutation(api.factors.reorder);
  const countBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) m.set(e.factorId, (m.get(e.factorId) ?? 0) + 1);
    return m;
  }, [entries]);
  const active = (factors ?? []).filter((f) => !f.archived);
  const archived = (factors ?? []).filter((f) => f.archived);

  useEffect(() => {
    if (newName !== null) setCreating(true);
  }, [newName]);

  const move = (f: Factor, dir: -1 | 1) => {
    const ids = active.map((x) => x._id);
    const i = ids.indexOf(f._id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    const a = ids[i];
    const b = ids[j];
    if (a === undefined || b === undefined) return;
    ids[i] = b;
    ids[j] = a;
    void reorder({ ids: [...ids, ...archived.map((x) => x._id)] });
  };

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Kicker>Factors</Kicker>
          <h1 className="mt-1 text-[22px]">Things that happen, things you measure</h1>
        </div>
        {!creating ? (
          <Button variant="primary" onClick={() => setCreating(true)}>
            New factor
          </Button>
        ) : null}
      </header>

      {creating ? (
        <div className="mt-5">
          <FactorForm
            initial={{ ...defaultFactorInput('event'), name: newName ?? '' }}
            submitLabel="Create"
            onCancel={() => {
              setCreating(false);
              if (newName !== null) setParams({});
            }}
            onSubmit={async (input) => {
              await create(toArgs(input));
              setCreating(false);
              if (newName !== null) setParams({});
            }}
          />
        </div>
      ) : null}

      <ul className="mt-6 flex flex-col gap-2">
        {active.map((f, i) => (
          <li key={f._id} className="ruled">
            {editing === f._id ? (
              <div className="p-4">
                <EditFactor factor={f} onClose={() => setEditing(undefined)} />
              </div>
            ) : (
              <div className="flex items-center gap-3 px-4 py-3">
                <span className="w-4 text-center text-[11px] text-ink-3" aria-hidden>
                  {kindGlyph[f.kind]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{f.name}</span>
                    <span className="text-[12px] text-ink-3">
                      {kindLabel[f.kind]}
                      {f.kind === 'rating' ? ` ${f.scaleMin}–${f.scaleMax}` : f.unit ? ` · ${f.unit}` : ''}
                      {f.controllable ? ' · controllable' : ''}
                      {f.askAtCheckin ? ' · check-ins' : ''}
                      {f.device !== undefined ? ` · device: ${deviceKindSpec[f.device].label.toLowerCase()}` : ''}
                      {factorDefaults(f).exogenous ? ' · exogenous' : ''}
                      {factorDefaults(f).aggregation === 'amount' ? ' · amount' : ''}
                      {factorDefaults(f).amounts.length > 0 ? ` · ${factorDefaults(f).amounts.map((a) => a.label).join(', ')}` : ''}
                    </span>
                  </div>
                  <div className="text-[12px] text-ink-3 tabular">{countBy.get(f._id) ?? 0} entries</div>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => move(f, -1)} disabled={i === 0} aria-label={`Move ${f.name} up`}>
                    ↑
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => move(f, 1)} disabled={i === active.length - 1} aria-label={`Move ${f.name} down`}>
                    ↓
                  </Button>
                  <Button size="sm" onClick={() => setEditing(f._id)}>
                    Edit
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
        {factors !== undefined && active.length === 0 && !creating ? <li className="text-ink-3">No factors yet. Create one to start logging.</li> : null}
      </ul>

      {archived.length > 0 ? (
        <section className="mt-8">
          <Kicker className="mb-2">Archived · hidden from the log, kept in analysis</Kicker>
          <ul className="flex flex-col gap-2">
            {archived.map((f) => (
              <li key={f._id} className="ruled">
                {editing === f._id ? (
                  <div className="p-4">
                    <EditFactor factor={f} onClose={() => setEditing(undefined)} />
                  </div>
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3 text-ink-2">
                    <span className="w-4 text-center text-[11px]" aria-hidden>
                      {kindGlyph[f.kind]}
                    </span>
                    <span className="flex-1">{f.name}</span>
                    <Button size="sm" onClick={() => setEditing(f._id)}>
                      Edit
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Assumptions />
    </div>
  );
};

const EditFactor = ({ factor, onClose }: { factor: Factor; onClose: () => void }) => {
  const update = useAuthedMutation(api.factors.update);
  const setArchived = useAuthedMutation(api.factors.setArchived);
  const remove = useAuthedMutation(api.factors.remove);
  return (
    <FactorForm
      initial={{ name: factor.name, kind: factor.kind, scaleMin: factor.scaleMin, scaleMax: factor.scaleMax, lowLabel: factor.lowLabel, highLabel: factor.highLabel, unit: factor.unit, controllable: factor.controllable, askAtCheckin: factor.askAtCheckin, ...factorDefaults(factor), ...(factor.device !== undefined ? { device: factor.device } : {}) }}
      submitLabel="Save"
      lockKind
      onCancel={onClose}
      onSubmit={async (input) => {
        await update({ id: factor._id, ...toArgs(input) });
        onClose();
      }}
      extra={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void setArchived({ id: factor._id, archived: !factor.archived }).then(onClose)}>
            {factor.archived ? 'Unarchive' : 'Archive'}
          </Button>
          <ConfirmButton label="Delete with all entries" confirmLabel="Delete everything for this factor" onConfirm={() => remove({ id: factor._id }).then(onClose)} />
        </div>
      }
    />
  );
};

const FactorForm = ({ initial, submitLabel, lockKind = false, onSubmit, onCancel, extra }: { initial: FactorInput; submitLabel: string; lockKind?: boolean; onSubmit: (input: FactorInput) => Promise<void>; onCancel: () => void; extra?: React.ReactNode }) => {
  const [draft, setDraft] = useState<FactorInput>(initial);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof FactorInput, string>>>({});
  const set = <K extends keyof FactorInput>(k: K, v: FactorInput[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setKind = (kind: FactorKind) => setDraft((d) => ({ ...defaultFactorInput(kind), name: d.name }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = factorInputSchema.safeParse(draft);
    if (!parsed.success) {
      const errs: Partial<Record<keyof FactorInput, string>> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0];
        if (typeof k === 'string') errs[k as keyof FactorInput] = issue.message;
      }
      setErrors(errs);
      return;
    }
    if (parsed.data.kind === 'rating' && parsed.data.scaleMax - parsed.data.scaleMin < 1) {
      setErrors({ scaleMax: 'The scale needs at least two steps.' });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await onSubmit(parsed.data);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="anim-land ruled flex flex-col gap-4 p-4">
      <Field label="Name" {...(errors.name !== undefined ? { error: 'Give it a short name.' } : {})}>
        {(id) => <Input id={id} value={draft.name} onChange={(e) => set('name', e.target.value)} autoFocus placeholder="Coffee, Walk, Productivity…" maxLength={60} />}
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-ink-2">Kind</span>
        {lockKind ? (
          <p className="text-ink-2">
            {kindGlyph[draft.kind]} {kindLabel[draft.kind]} <span className="text-ink-3">(kind cannot change once entries exist)</span>
          </p>
        ) : (
          <>
            <Segmented value={draft.kind} onChange={setKind} ariaLabel="Kind" options={factorKinds.map((k) => ({ value: k, label: `${kindGlyph[k]} ${kindLabel[k]}` }))} />
            <p className="text-[12px] text-ink-3">{kindHelp[draft.kind]}</p>
          </>
        )}
      </div>
      {draft.kind === 'rating' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" {...(errors.scaleMin !== undefined ? { error: errors.scaleMin } : {})}>{(id) => <Input id={id} type="number" min={0} max={10} value={draft.scaleMin} onChange={(e) => set('scaleMin', Number(e.target.value))} className="tabular" />}</Field>
          <Field label="To" {...(errors.scaleMax !== undefined ? { error: errors.scaleMax } : {})}>{(id) => <Input id={id} type="number" min={1} max={10} value={draft.scaleMax} onChange={(e) => set('scaleMax', Number(e.target.value))} className="tabular" />}</Field>
          <Field label="Low end means" hint="Anchors keep your ratings consistent across months.">{(id) => <Input id={id} value={draft.lowLabel} onChange={(e) => set('lowLabel', e.target.value)} placeholder="stuck" maxLength={24} />}</Field>
          <Field label="High end means">{(id) => <Input id={id} value={draft.highLabel} onChange={(e) => set('highLabel', e.target.value)} placeholder="flowing" maxLength={24} />}</Field>
        </div>
      ) : null}
      {draft.kind === 'measure' ? <Field label="Unit">{(id) => <Input id={id} value={draft.unit} onChange={(e) => set('unit', e.target.value)} placeholder="bpm" maxLength={12} className="max-w-[160px]" />}</Field> : null}
      {draft.kind === 'measure' || draft.kind === 'interval' ? (
        <Field label="Device stream" hint={draft.device !== undefined ? deviceKindSpec[draft.device].description : 'Link a Health Connect stream pushed by the companion app. Its values then land on this factor.'}>
          {(id) => (
            <Select
              id={id}
              value={draft.device ?? ''}
              className="max-w-[260px]"
              onChange={(e) => {
                const v = e.target.value;
                setDraft((d) => {
                  const { device: _old, ...rest } = d;
                  return v === '' ? rest : { ...rest, device: v as FactorInput['device'] & string };
                });
              }}
            >
              <option value="">none</option>
              {deviceKinds
                .filter((k) => deviceKindSpec[k].factorKind === draft.kind)
                .map((k) => (
                  <option key={k} value={k}>
                    {deviceKindSpec[k].label}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      ) : null}
      {draft.kind === 'measure' ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">What a value means</span>
          <Segmented
            value={draft.aggregation}
            ariaLabel="Aggregation"
            options={[
              { value: 'level', label: 'A level (averaged)' },
              { value: 'amount', label: 'An amount (summed)' },
            ]}
            onChange={(v) => set('aggregation', v)}
          />
          <p className="text-[12px] text-ink-3">{draft.aggregation === 'level' ? 'Heart rate, weight, room temperature: readings are averaged inside a window.' : 'Water, calories, steps: each entry is how much since the last one; entries are summed inside a window and a window with none counts as zero.'}</p>
        </div>
      ) : null}
      {draft.kind === 'measure' ? (
        <Field label="Quick values" hint="Comma-separated. Shown as one-tap chips when logging (e.g. 250, 500 for water).">
          {(id) => <Input id={id} value={draft.presets.join(', ')} onChange={(e) => set('presets', parseNumbers(e.target.value))} placeholder="250, 500" className="max-w-[260px] tabular" />}
        </Field>
      ) : null}
      {draft.kind === 'event' || draft.kind === 'interval' ? <AmountsEditor amounts={draft.amounts} onChange={(a) => set('amounts', a)} /> : null}
      <div className="divide-y divide-rule">
        {draft.kind === 'event' || draft.kind === 'interval' ? <Switch checked={draft.controllable} onChange={(v) => set('controllable', v)} label="I can choose whether to do this" description="Makes it eligible for randomized experiments in the Lab." /> : null}
        {draft.kind === 'rating' ? <Switch checked={draft.askAtCheckin} onChange={(v) => set('askAtCheckin', v)} label="Ask at random check-ins" description="Rated at moments the app picks, not moments you pick." /> : null}
        {draft.kind === 'measure' ? <Switch checked={draft.subjective} onChange={(v) => set('subjective', v)} label="Self-reported" description="Off for instrument readings. Marks the series as subjective in the analysis notes." /> : null}
        <Switch checked={draft.exogenous} onChange={(v) => set('exogenous', v)} label="Nothing I log can affect this" description="Weather, room temperature, day of week. It is never tested as an outcome, and any association with it is read as it being the cause." />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>{extra}</div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
};
