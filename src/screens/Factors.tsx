import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { defaultFactorInput, deviceKindSpec, deviceKinds, factorInputSchema, factorKinds, type FactorInput, type FactorKind } from '@shared/domain';
import { api, useAuthedMutation } from '@/api';
import { useData, type Factor } from '@/app/data';
import { Button, ConfirmButton, Field, Input, Kicker, Segmented, Select, Switch, cx, kindGlyph, kindLabel } from '@/ui';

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
    </div>
  );
};

const EditFactor = ({ factor, onClose }: { factor: Factor; onClose: () => void }) => {
  const update = useAuthedMutation(api.factors.update);
  const setArchived = useAuthedMutation(api.factors.setArchived);
  const remove = useAuthedMutation(api.factors.remove);
  return (
    <FactorForm
      initial={{ name: factor.name, kind: factor.kind, scaleMin: factor.scaleMin, scaleMax: factor.scaleMax, lowLabel: factor.lowLabel, highLabel: factor.highLabel, unit: factor.unit, controllable: factor.controllable, askAtCheckin: factor.askAtCheckin, ...(factor.device !== undefined ? { device: factor.device } : {}) }}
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
      <div className={cx('divide-y divide-rule', draft.kind === 'rating' ? '' : '')}>
        {draft.kind === 'event' || draft.kind === 'interval' ? <Switch checked={draft.controllable} onChange={(v) => set('controllable', v)} label="I can choose whether to do this" description="Makes it eligible for randomized experiments in the Lab." /> : null}
        {draft.kind === 'rating' ? <Switch checked={draft.askAtCheckin} onChange={(v) => set('askAtCheckin', v)} label="Ask at random check-ins" description="Rated at moments the app picks, not moments you pick." /> : null}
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
