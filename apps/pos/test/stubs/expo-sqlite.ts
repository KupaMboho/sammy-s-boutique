/* eslint-disable @typescript-eslint/no-explicit-any */
/** Tests mock ../lib/db directly; this only stops the native module loading. */
export const openDatabaseAsync = async (): Promise<any> => ({
  execAsync: async () => undefined,
  getAllAsync: async () => [],
  getFirstAsync: async () => null,
  runAsync: async () => ({ changes: 0 }),
  withExclusiveTransactionAsync: async (fn: any) => fn({ runAsync: async () => ({ changes: 0 }) }),
});
export const openDatabaseSync = (): any => ({});
