import * as LocalAuthentication from "expo-local-authentication";

/** True when the device has a fingerprint/face sensor with something enrolled. */
export async function biometricsAvailable(): Promise<boolean> {
  const [hardware, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hardware && enrolled;
}

/**
 * Prompts for fingerprint/face. The device passcode fallback is disabled on
 * purpose: the app's own PIN is the fallback, so its lockout always applies.
 */
export async function authenticateWithBiometrics(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: "Unlock Sammy's Boutique",
    cancelLabel: "Use PIN",
    disableDeviceFallback: true,
  });
  return result.success;
}
