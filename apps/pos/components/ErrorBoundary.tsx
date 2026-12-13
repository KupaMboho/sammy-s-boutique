import { Component, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";

interface Props {
  readonly children: ReactNode;
}

interface State {
  readonly error: Error | null;
}

/**
 * A render-time throw anywhere in the tree used to be a white screen with no
 * recovery — no error boundary existed at all. This is the one place that
 * catches it: a plain "something went wrong" screen with a way back in,
 * instead of a dead tablet mid-shift. Not wired to a crash reporter yet (needs
 * a Sentry DSN, which is the user's to provide) — componentDidCatch is exactly
 * where that call goes once it exists.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    // No crash reporter wired up yet (needs a Sentry DSN) — this is the fallback until one is.
    console.error("Unhandled render error", error);
  }

  render() {
    if (this.state.error) {
      return (
        <View className="flex-1 items-center justify-center bg-neutral-50 p-lg">
          <Text className="text-lg font-semibold text-neutral-900">Something went wrong</Text>
          <Text className="mt-xs text-center text-sm text-neutral-500">
            {this.state.error.message || "An unexpected error occurred."}
          </Text>
          <Pressable
            onPress={() => this.setState({ error: null })}
            className="mt-lg items-center rounded-md bg-navy-500 px-lg py-md active:bg-navy-600"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-white">Try again</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}
