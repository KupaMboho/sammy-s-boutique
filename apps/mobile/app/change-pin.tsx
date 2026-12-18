import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { colour, space } from "@sammys/ui";
import { PinPad } from "../components/PinPad";
import { Button } from "../components/ui/Button";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { setPin, tryUnlock } from "../lib/lock/pinStore";

const PIN_LENGTH = 4;
type Step = "current" | "new" | "confirm" | "done";

export default function ChangePinScreen() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("current");
  const [entry, setEntry] = useState("");
  const [fresh, setFresh] = useState("");
  const [error, setError] = useState<string | null>(null);

  const onDigit = async (digit: string) => {
    const next = entry + digit;
    setEntry(next);
    if (next.length < PIN_LENGTH) return;
    setEntry("");
    if (step === "current") {
      const result = await tryUnlock(next);
      if (result.ok) {
        setError(null);
        setStep("new");
      } else {
        setError(
          result.lockedUntil !== null
            ? "Too many wrong PINs. Try again later."
            : "That's not your current PIN.",
        );
      }
    } else if (step === "new") {
      setFresh(next);
      setStep("confirm");
    } else if (step === "confirm") {
      if (next === fresh) {
        try {
          await setPin(next);
        } catch {
          setError("Couldn't save your new PIN. Your old PIN still works.");
          setStep("new");
          return;
        }
        setStep("done");
      } else {
        setError("The new PINs didn't match. Start again.");
        setStep("new");
      }
    }
  };

  const titles: Record<Step, string> = {
    current: "Enter your current PIN",
    new: "Enter a new PIN",
    confirm: "Enter the new PIN again",
    done: "PIN changed",
  };

  return (
    <Screen title="Change PIN">
      <Text variant="heading" style={styles.centre}>
        {titles[step]}
      </Text>
      {step === "done" ? (
        <Button label="Done" onPress={() => router.back()} />
      ) : (
        <PinPad
          length={entry.length}
          maxLength={PIN_LENGTH}
          onDigit={onDigit}
          onDelete={() => setEntry(entry.slice(0, -1))}
        />
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {step !== "done" ? (
        <Button label="Cancel" variant="ghost" onPress={() => router.back()} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  centre: { textAlign: "center", marginTop: space.md },
  error: { color: colour.danger.fg, textAlign: "center" },
});
