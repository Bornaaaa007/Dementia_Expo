import { MemoryPhoto } from "@/components/MemoryCard";
import { colors } from "@/components/ui";
import { PatientLockedError, patientApi } from "@/lib/patientApi";
import { QuizToday } from "@/lib/types";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Given = { memoryId: string; kind: string; chosen: string | null };

// Calm, one-question-at-a-time quiz. A wrong answer is never shown in red: the right answer is simply revealed kindly.
export default function PatientQuiz() {
  const router = useRouter();
  const [data, setData] = useState<QuizToday | null>(null);
  const [error, setError] = useState(false);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null | undefined>(undefined); // undefined = not answered, null = "I'm not sure"
  const [given, setGiven] = useState<Given[]>([]);
  const [finished, setFinished] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(false);
      setData(await patientApi<QuizToday>(`/api/patient-device/quiz?tz=${new Date().getTimezoneOffset()}`));
    } catch (e) {
      if (e instanceof PatientLockedError) {
        router.replace("/patient/login");
        return;
      }
      setError(true);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  const questions = data?.questions ?? [];
  const q = questions[index];
  const answered = picked !== undefined;
  const right = answered && !!q && picked === q.answer;

  const choose = (value: string | null) => {
    if (answered || !q) return;
    setPicked(value);
    setGiven((g) => [...g, { memoryId: q.memoryId, kind: q.kind, chosen: value }]);
  };

  const next = async () => {
    if (index + 1 < questions.length) {
      setIndex(index + 1);
      setPicked(undefined);
      return;
    }
    setFinished(true);
    try {
      await patientApi(`/api/patient-device/quiz/answers?tz=${new Date().getTimezoneOffset()}`, {
        method: "POST",
        body: { answers: given },
      });
    } catch (e) {
      if (e instanceof PatientLockedError) router.replace("/patient/login");
      // otherwise stay quiet: the patient doesn't need to see a technical error
    }
  };

  const home = () => router.replace("/patient/home");

  const Message = ({ icon, text }: { icon: string; text: string }) => (
    <View style={styles.message}>
      <Text style={styles.messageIcon}>{icon}</Text>
      <Text style={styles.messageText}>{text}</Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.content}>
        {error ? (
          <>
            <Message icon="🙂" text="We couldn't open the quiz right now." />
            <BigButton label="Try again" onPress={load} />
          </>
        ) : !data ? (
          <View style={styles.message}>
            <ActivityIndicator size="large" color={colors.brown} />
          </View>
        ) : finished ? (
          <Message icon="🎉" text="Well done! You finished today's quiz. See you tomorrow." />
        ) : data.completedToday ? (
          <Message icon="🎉" text="You already did today's quiz. Come back tomorrow!" />
        ) : !data.available || !q ? (
          <Message icon="📷" text="Your family will add more photos of the people you love soon." />
        ) : (
          <>
            <Text style={styles.counter}>Question {index + 1} of {questions.length}</Text>
            <View style={{ alignItems: "center" }}>
              <MemoryPhoto name="" uri={q.photoUrl} size={230} square />
            </View>
            <Text style={styles.prompt}>{q.prompt}</Text>

            {q.options.map((opt) => {
              const state = !answered ? "idle" : opt === q.answer ? "right" : opt === picked ? "picked" : "dim";
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() => choose(opt)}
                  disabled={answered}
                  accessibilityRole="button"
                  style={[styles.option, state === "right" && styles.optionRight, state === "picked" && styles.optionPicked, state === "dim" && { opacity: 0.5 }]}
                >
                  <Text style={styles.optionText}>{opt}</Text>
                </TouchableOpacity>
              );
            })}

            {!answered ? (
              <TouchableOpacity onPress={() => choose(null)} accessibilityRole="button" style={styles.unsure}>
                <Text style={styles.unsureText}>I'm not sure</Text>
              </TouchableOpacity>
            ) : (
              <>
                <View style={styles.feedback}>
                  <Text style={styles.feedbackTitle}>
                    {right ? "That's right! 🌟" : `That's okay. This is ${q.name}, your ${q.relationship.toLowerCase()}. 💛`}
                  </Text>
                  {q.story ? <Text style={styles.feedbackStory} numberOfLines={3}>{q.story}</Text> : null}
                </View>
                <BigButton label={index + 1 < questions.length ? "Next  ›" : "Finish"} onPress={next} />
              </>
            )}
          </>
        )}

        <BigButton label="Home" onPress={home} variant="light" />
      </ScrollView>
    </SafeAreaView>
  );
}

function BigButton({ label, onPress, variant = "dark" }: { label: string; onPress: () => void; variant?: "dark" | "light" }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.bigButton, variant === "light" ? styles.bigButtonLight : styles.bigButtonDark]}
    >
      <Text style={[styles.bigButtonText, variant === "light" && { color: colors.maroon }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 16 },
  counter: { fontSize: 20, color: colors.muted, textAlign: "center" },
  prompt: { fontSize: 30, fontWeight: "800", color: "#222", textAlign: "center" },
  option: { minHeight: 72, borderRadius: 20, borderWidth: 2, borderColor: colors.maroon, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  optionRight: { backgroundColor: "#E3F2E5", borderColor: colors.good },
  optionPicked: { backgroundColor: "#EFEBE4", borderColor: colors.border },
  optionText: { fontSize: 28, fontWeight: "700", color: "#222", textAlign: "center" },
  unsure: { alignSelf: "center", paddingVertical: 14, paddingHorizontal: 20 },
  unsureText: { fontSize: 20, color: colors.maroon, textDecorationLine: "underline" },
  feedback: { backgroundColor: "#FFF8DC", borderRadius: 20, padding: 18, gap: 8, borderWidth: 2, borderColor: colors.brown },
  feedbackTitle: { fontSize: 26, fontWeight: "800", color: colors.brown, textAlign: "center", lineHeight: 34 },
  feedbackStory: { fontSize: 20, color: colors.brown, textAlign: "center", lineHeight: 28 },
  message: { alignItems: "center", gap: 16, paddingVertical: 40 },
  messageIcon: { fontSize: 64 },
  messageText: { fontSize: 26, lineHeight: 36, color: "#222", textAlign: "center" },
  bigButton: { minHeight: 76, borderRadius: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  bigButtonDark: { backgroundColor: colors.maroon },
  bigButtonLight: { backgroundColor: "#fff", borderWidth: 2, borderColor: colors.maroon },
  bigButtonText: { fontSize: 28, fontWeight: "800", color: "#fff" },
});