import { api, ApiError } from "@/lib/api";
import { clearDevice, getFaceSession, loadDevice, setFaceSession } from "@/lib/patientDevice";
import { patientApi } from "@/lib/patientApi";
import { useRouter } from "expo-router";
import { ReactNode, useEffect, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { syncTracking, TrackingMode } from "@/lib/locationTracking";
import { PatientSafety, QuizToday } from "@/lib/types";

function getTimeInfo(hour: number) {
  if (hour >= 5 && hour < 11)  return { greeting: "Good Morning",   icon: "🌅", label: "Morning", tint: "#FFF1CC" };
  if (hour >= 11 && hour < 17) return { greeting: "Good Afternoon,", icon: "☀️", label: "Daytime", tint: "#FFF8DC" };
  if (hour >= 17 && hour < 20) return { greeting: "Good Evening",   icon: "🌇", label: "Evening", tint: "#FFE0CC" };
  return                               { greeting: "Good Night",     icon: "🌙", label: "Night",   tint: "#DCE3F5" };
}

const dayNames   = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export default function PatientHome() {
  const router = useRouter();
  const [now, setNow]   = useState(new Date());
  const [name, setName] = useState("");
  const [tracking, setTracking] = useState<TrackingMode>("off");
  const [quiz, setQuiz] = useState<{ available: boolean; completedToday: boolean } | null>(null);
  const [quizPrompt, setQuizPrompt] = useState(false);

  useEffect(() => {
    (async () => {
      const device  = await loadDevice();
      const session = getFaceSession();
      if (!device || !session) return router.replace("/patient/login");
      setName(device.name);
      try {
        await api("/api/patient-device/checkin", {
          method: "POST", body: {}, deviceToken: device.token, faceSession: session,
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          if (e.code === "NO_DEVICE") await clearDevice();
          setFaceSession(null);
          router.replace("/patient/login");
        }
      }
    })();
  }, [router]);

  // Daily quiz: is one available, and has it been done today? (status only, no photos are downloaded)
  useEffect(() => {
    (async () => {
      try {
        const q = await patientApi<QuizToday>(`/api/patient-device/quiz?status=1&tz=${new Date().getTimezoneOffset()}`);
        setQuiz({ available: q.available, completedToday: q.completedToday });
        if (q.available && !q.completedToday) setQuizPrompt(true); // pops up until today's quiz is done
      } catch {}
    })();
  }, []);

  useEffect(() => {
    (async () => {
      const device = await loadDevice();
      if (!device) return;
      try {
        const safety = await api<PatientSafety>("/api/patient-device/safety", { deviceToken: device.token });
        setTracking(await syncTracking(!!safety.trackingEnabled));
      } catch {}
    })();
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const hour = now.getHours();
  const { greeting, icon, label, tint } = getTimeInfo(hour);
  const dayName   = dayNames[now.getDay()];
  const monthName = monthNames[now.getMonth()];
  const dateNum   = now.getDate();
  const year      = now.getFullYear();
  let displayHour = hour % 12;
  if (displayHour === 0) displayHour = 12;
  const displayMinute = now.getMinutes().toString().padStart(2, "0");
  const ampm = hour >= 12 ? "PM" : "AM";

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── Greeting, time and date ───────────────────────────── */}
        <View style={[styles.hero, { backgroundColor: tint }]}>
          <View style={styles.iconCircle}>
            <Text style={styles.icon}>{icon}</Text>
          </View>
          <Text style={styles.greeting}>{name ? `${greeting},` : greeting}</Text>
          {name ? <Text style={styles.name}>{name}</Text> : null}
          <Text style={styles.periodLabel}>It's {label.toLowerCase()}</Text>

          <View style={styles.timeBox}>
            <Text style={styles.time}>
              {displayHour}:{displayMinute} <Text style={styles.ampm}>{ampm}</Text>
            </Text>
          </View>

          <Text style={styles.dayName}>{dayName}</Text>
          <Text style={styles.fullDate}>{monthName} {dateNum}, {year}</Text>
        </View>
        {tracking === "background" || tracking === "foreground" ? (
          <Text style={styles.trackingNote}>📍 Your family can see where you are, to keep you safe.</Text>
        ) : null}

        {/* ── Buttons ───────────────────────────────────────────── */}
        <Section title="Today">
          {quiz?.available ? (
            <NavButton
              icon="🧠"
              label={quiz.completedToday ? "Daily quiz ✓ done" : "Daily quiz"}
              route="/patient/quiz"
              color={quiz.completedToday ? "#6B7B6F" : "#1F6F8B"}
            />
          ) : null}
          <NavButton icon="💊" label="Today's medicine" route="/patient/today" color="#2E6F5E" />
          <NavButton icon="⏰" label="Daily reminders" route="/patient/reminders" color="#8A5A00" />
          <NavButton icon="🐶" label="Say hello to Buddy" route="/patient/checkin" color="#B26A00" />
        </Section>

        <Section title="People you love">
          <NavButton icon="👪" label="People who love you" route="/patient/memories" />
          <NavButton icon="✉️" label="Messages from family" route="/patient/messages" />
          <NavButton icon="💌" label="Kind notes" route="/patient/jar" />
        </Section>

        <Section title="Things to enjoy">
          <NavButton icon="✨" label="Daily joy" route="/patient/joy" color="#7B3F8C" />
          <NavButton icon="🎵" label="My music" route="/patient/jukebox" />
          <NavButton icon="📷" label="My photos" route="/patient/gallery" />
        </Section>

        <TouchableOpacity
          style={styles.lockButton}
          onPress={() => { setFaceSession(null); router.replace("/patient/login"); }}
          accessibilityRole="button"
        >
          <Text style={styles.lock}>Lock screen</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* ── SOS: always visible at the bottom ───────────────────── */}
      <View style={styles.sosBar}>
        <TouchableOpacity
          style={styles.sosButton}
          onPress={() => router.push("/patient/sos")}
          accessibilityRole="button"
          accessibilityLabel="I need help"
        >
          <Text style={styles.sosButtonText}>🆘  I need help</Text>
        </TouchableOpacity>
      </View>

      {/* ── Daily quiz pop-up ───────────────────────────────────── */}
      <Modal visible={quizPrompt} transparent animationType="fade" onRequestClose={() => setQuizPrompt(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalIcon}>🧠</Text>
            <Text style={styles.modalTitle}>Ready for today's quiz?</Text>
            <Text style={styles.modalText}>A few friendly questions about the people you love.</Text>
            <TouchableOpacity
              style={styles.modalPrimary}
              accessibilityRole="button"
              onPress={() => { setQuizPrompt(false); router.push("/patient/quiz"); }}
            >
              <Text style={styles.modalPrimaryText}>Let's go</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalLater} accessibilityRole="button" onPress={() => setQuizPrompt(false)}>
              <Text style={styles.modalLaterText}>Maybe later</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function NavButton({ icon, label, route, color }: { icon: string; label: string; route: string; color?: string }) {
  const router = useRouter();
  return (
    <TouchableOpacity
      style={[styles.navButton, color ? { backgroundColor: color } : null]}
      onPress={() => router.push(route as any)}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.navIcon}>
        <Text style={styles.navIconText}>{icon}</Text>
      </View>
      <Text style={styles.navButtonText}>{label}</Text>
      <Text style={styles.chevron}>›</Text>
    </TouchableOpacity>
  );
}

const BROWN = "#583722";

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#BDD7DE" },
  content: { padding: 20, paddingBottom: 16, gap: 8 },

  hero: {
    borderRadius: 32, padding: 24, alignItems: "center",
    borderWidth: 2, borderColor: BROWN,
  },
  iconCircle: {
    width: 120, height: 120, borderRadius: 60, backgroundColor: "#FFFFFF",
    alignItems: "center", justifyContent: "center", marginBottom: 12,
    borderWidth: 2, borderColor: BROWN,
  },
  icon: { fontSize: 66 },
  greeting: { fontSize: 30, fontWeight: "700", color: BROWN, textAlign: "center" },
  name: { fontSize: 40, fontWeight: "800", color: BROWN, textAlign: "center", marginTop: 2 },
  periodLabel: { fontSize: 20, color: BROWN, opacity: 0.8, marginTop: 4, marginBottom: 18 },
  trackingNote: { fontSize: 16, color: BROWN, textAlign: "center", marginTop: 12 },

  timeBox: {
    backgroundColor: "#FFFFFF", borderRadius: 24, paddingVertical: 18, paddingHorizontal: 32,
    marginBottom: 16, borderWidth: 2, borderColor: BROWN,
  },
  time: { fontSize: 64, fontWeight: "800", color: BROWN, textAlign: "center" },
  ampm: { fontSize: 26, fontWeight: "700" },

  dayName: { fontSize: 30, fontWeight: "800", color: BROWN },
  fullDate: { fontSize: 22, color: BROWN, marginTop: 2 },

  section: { marginTop: 22, gap: 12 },
  sectionTitle: { fontSize: 24, fontWeight: "800", color: BROWN, marginLeft: 4 },

  navButton: {
    flexDirection: "row", alignItems: "center", gap: 14,
    backgroundColor: "#51121A", borderRadius: 24, minHeight: 84,
    paddingVertical: 12, paddingLeft: 14, paddingRight: 18,
    shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  navIcon: {
    width: 58, height: 58, borderRadius: 29, backgroundColor: "rgba(255,255,255,0.25)",
    alignItems: "center", justifyContent: "center",
  },
  navIconText: { fontSize: 30 },
  navButtonText: { flex: 1, fontSize: 24, fontWeight: "800", color: "#FFFFFF" },
  chevron: { fontSize: 40, fontWeight: "700", color: "#FFFFFF", marginTop: -4 },

  lockButton: { alignSelf: "center", paddingVertical: 20, paddingHorizontal: 24, marginTop: 8 },
  lock: { fontSize: 16, color: BROWN, opacity: 0.75, textDecorationLine: "underline" },

  sosBar: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, backgroundColor: "#BDD7DE" },
  sosButton: {
    backgroundColor: "#C62828", borderRadius: 24, minHeight: 78,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 24,
    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  sosButtonText: { fontSize: 30, fontWeight: "800", color: "#FFFFFF" },

  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: 24 },
  modalCard: { backgroundColor: "#fff", borderRadius: 28, padding: 24, width: "100%", alignItems: "center", gap: 12, borderWidth: 2, borderColor: BROWN },
  modalIcon: { fontSize: 64 },
  modalTitle: { fontSize: 30, fontWeight: "800", color: BROWN, textAlign: "center" },
  modalText: { fontSize: 22, color: BROWN, textAlign: "center", lineHeight: 30 },
  modalPrimary: { backgroundColor: "#1F6F8B", borderRadius: 20, minHeight: 72, alignSelf: "stretch", alignItems: "center", justifyContent: "center", marginTop: 8 },
  modalPrimaryText: { fontSize: 28, fontWeight: "800", color: "#fff" },
  modalLater: { paddingVertical: 14, paddingHorizontal: 20 },
  modalLaterText: { fontSize: 20, color: BROWN, textDecorationLine: "underline" },
});