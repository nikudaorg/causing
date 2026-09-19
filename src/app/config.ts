import { z } from 'zod';

const schema = z.object({
  convexUrl: z.string().url(),
});

/** All environment access happens here, once, at startup. */
export const config = schema.parse({
  convexUrl: import.meta.env.VITE_CONVEX_URL,
});
