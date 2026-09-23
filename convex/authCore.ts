// Shared by the Convex runtime functions (auth.ts) and the Node action (govee.ts).

const constantTimeEqual = (a: string, b: string): boolean => {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < Math.max(ab.length, bb.length); i += 1) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
};

export const tokenMatches = (token: string): boolean => {
  const secret = process.env.APP_PASSPHRASE;
  if (secret === undefined || secret.length === 0) return false;
  return constantTimeEqual(token, secret);
};
