/* eslint-disable @typescript-eslint/no-explicit-any */
export const addEventListener = (): (() => void) => () => undefined;
export const fetch = async (): Promise<any> => ({ isConnected: true, isInternetReachable: true });
export default { addEventListener, fetch } as any;
