import { ConvexError, v, type ObjectType, type PropertyValidators } from 'convex/values';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';

const constantTimeEqual = (a: string, b: string): boolean => {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < Math.max(ab.length, bb.length); i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
};

const tokenMatches = (token: string): boolean => {
  const secret = process.env.APP_PASSPHRASE;
  if (secret === undefined || secret.length === 0) return false;
  return constantTimeEqual(token, secret);
};

const requireToken = (token: string): void => {
  if (!tokenMatches(token)) {
    throw new ConvexError({ code: 'unauthorized' as const });
  }
};

/** A query that requires the app passphrase as `token` (stripped before the handler runs). */
export const authedQuery = <Args extends PropertyValidators, Ret>(def: {
  args: Args;
  handler: (ctx: QueryCtx, args: ObjectType<Args>) => Promise<Ret>;
}) =>
  query({
    args: { ...def.args, token: v.string() },
    handler: async (ctx, args) => {
      const { token, ...rest } = args as ObjectType<Args> & { token: string };
      requireToken(token);
      return def.handler(ctx, rest as unknown as ObjectType<Args>);
    },
  });

/** A mutation that requires the app passphrase as `token` (stripped before the handler runs). */
export const authedMutation = <Args extends PropertyValidators, Ret>(def: {
  args: Args;
  handler: (ctx: MutationCtx, args: ObjectType<Args>) => Promise<Ret>;
}) =>
  mutation({
    args: { ...def.args, token: v.string() },
    handler: async (ctx, args) => {
      const { token, ...rest } = args as ObjectType<Args> & { token: string };
      requireToken(token);
      return def.handler(ctx, rest as unknown as ObjectType<Args>);
    },
  });

/** Non-throwing check used by the sign-in screen. */
export const check = query({
  args: { token: v.string() },
  handler: async (_ctx, { token }) => {
    const configured = (process.env.APP_PASSPHRASE ?? '').length > 0;
    if (!configured) return { kind: 'notConfigured' as const };
    return tokenMatches(token) ? { kind: 'ok' as const } : { kind: 'wrong' as const };
  },
});
