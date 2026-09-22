import { useSyncExternalStore } from 'react';

const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );

/** Wide layout (left rail, horizontal timetable). Matches Tailwind's md breakpoint. */
export const useWide = (): boolean => useMedia('(min-width: 48rem)');
export const useHoverCapable = (): boolean => useMedia('(hover: hover)');
