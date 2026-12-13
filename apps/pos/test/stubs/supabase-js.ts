/* eslint-disable @typescript-eslint/no-explicit-any */
/** No network in tests. Screens that query are given their rows via ../lib/db. */
const result = { data: [], error: null };
const builder: any = new Proxy(() => builder, {
  get: () => builder,
  apply: () => builder,
});
export const createClient = (): any => ({
  from: () => ({
    select: () => ({ eq: () => ({ order: async () => result, then: undefined }), order: async () => result }),
  }),
  auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) },
  rpc: async () => ({ error: null }),
});
export type SupabaseClient = any;
export { builder };
