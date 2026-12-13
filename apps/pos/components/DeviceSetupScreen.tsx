import ebcLogo from "../assets/ebc-logo.png";
import { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";
import { space, tapTarget } from "@sammys/ui/tokens";
import { useDeviceAuth } from "../lib/deviceAuth";

/**
 * One-time device setup. The credentials typed here come from the
 * `provision-account` edge function's response, shown once to whoever set the
 * tablet up (BRIEF §5.3's "device authenticates once with a long-lived account").
 * After this, the session persists via AsyncStorage and this screen never
 * appears again unless the app's storage is cleared.
 */
export function DeviceSetupScreen() {
  const { signIn } = useDeviceAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);
    setSubmitting(true);
    // Both trimmed. The email always was; the password was not, on the
    // principle that a password may legitimately contain spaces — but ours are
    // generated and never do, while the field is masked, so a trailing space
    // from an Android keyboard is invisible and indistinguishable from a wrong
    // password: Supabase answers "Invalid login credentials" either way.
    const result = await signIn(email.trim(), password.trim());
    setSubmitting(false);
    if (result.error) setError(result.error);
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 items-center justify-center bg-navy-900 p-lg"
    >
      <View className="w-full max-w-sm rounded-lg bg-white p-xl">
        {/* Bundled with the app rather than read from the branch row:
            this screen is shown before there is a session, and on setup
            before the tablet knows which branch it belongs to. */}
        <Image
          source={ebcLogo}
          style={{ width: 168, height: 50, marginBottom: space.md }}
          resizeMode="contain"
          accessibilityLabel="EBC Gowns"
        />
        <Text className="text-lg font-semibold text-neutral-900">Set up this device</Text>
        <Text className="mt-xs text-sm text-neutral-600">
          Enter the device credentials provisioned for this tablet. This is a one-time step.
        </Text>

        <Text className="mt-lg text-sm font-medium text-neutral-700">Device email</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        />

        <Text className="mt-md text-sm font-medium text-neutral-700">Device password</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        />

        {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

        <Pressable
          onPress={() => void handleSubmit()}
          disabled={submitting || !email || !password}
          className="mt-lg items-center rounded-md bg-navy-500 py-sm active:bg-navy-600 disabled:opacity-60"
          style={{ minHeight: tapTarget.pos }}
        >
          <Text className="text-base font-medium text-white">
            {submitting ? "Connecting..." : "Connect device"}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
