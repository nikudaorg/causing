import { useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import type { FunctionArgs, FunctionReference, FunctionReturnType, OptionalRestArgs } from 'convex/server';
import { useCallback, useEffect } from 'react';
import { api } from '../../convex/_generated/api';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import { tokenStore, useToken } from '@/auth';

export type { Doc, Id };
export { api };

type Without<T, K extends string> = Omit<T, K>;

/** useQuery with the passphrase injected. Pass 'skip' to pause. */
export const useAuthedQuery = <Q extends FunctionReference<'query'>>(
  ref: Q,
  args: Without<FunctionArgs<Q>, 'token'> | 'skip',
): FunctionReturnType<Q> | undefined => {
  const token = useToken();
  const full = token === null || args === 'skip' ? 'skip' : ({ ...args, token } as FunctionArgs<Q>);
  return useQuery(ref, ...([full] as unknown as OptionalRestArgs<Q>));
};

/** useMutation with the passphrase injected. */
export const useAuthedMutation = <M extends FunctionReference<'mutation'>>(ref: M) => {
  const run = useMutation(ref);
  return useCallback(
    async (args: Without<FunctionArgs<M>, 'token'>): Promise<FunctionReturnType<M>> => {
      const token = tokenStore.get();
      if (token === null) throw new Error('not signed in');
      try {
        return await run({ ...args, token } as FunctionArgs<M>);
      } catch (err) {
        if (err instanceof ConvexError && (err.data as { code?: string }).code === 'unauthorized') tokenStore.clear();
        throw err;
      }
    },
    [run],
  );
};

export type EntriesLoad = { readonly kind: 'loading'; readonly entries: readonly Doc<'entries'>[] } | { readonly kind: 'ready'; readonly entries: readonly Doc<'entries'>[] };

/** Every entry, loaded page by page and kept live. */
export const useAllEntries = (): EntriesLoad => {
  const token = useToken();
  const { results, status, loadMore } = usePaginatedQuery(api.entries.page, token === null ? 'skip' : { token }, { initialNumItems: 4000 });
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(4000);
  }, [status, loadMore]);
  return status === 'Exhausted' ? { kind: 'ready', entries: results } : { kind: 'loading', entries: results };
};

export const useFactors = () => useAuthedQuery(api.factors.list, {});
export const useSettings = () => useAuthedQuery(api.settings.get, {});

export type SamplesLoad = { readonly kind: 'loading' | 'ready'; readonly samples: readonly Doc<'deviceSamples'>[] };

/** Every device sample (5-minute buckets), loaded page by page and kept live. */
export const useAllDeviceSamples = (): SamplesLoad => {
  const token = useToken();
  const { results, status, loadMore } = usePaginatedQuery(api.device.samplesPage, token === null ? 'skip' : { token }, { initialNumItems: 8000 });
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(8000);
  }, [status, loadMore]);
  return { kind: status === 'Exhausted' ? 'ready' : 'loading', samples: results };
};
