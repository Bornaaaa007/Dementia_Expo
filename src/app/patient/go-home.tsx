import { api, errorMessage } from "@/lib/api";
import { loadDevice } from "@/lib/patientDevice";
import { Fix, HomeRoute, NavState, formatMeters, leadPhrase, metersBetween, startNav, startPhrase, tick } from "@/lib/walkHome";
import { useKeepAwake } from "expo-keep-awake";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const SPEECH_LANG = "en-US"; // e.g. "bn-BD" for Bangla, if the phone has a voice for it
const BROWN = "#583722";

type Phase = "loading" | "walking" | "arrived" | "error";

// Speaks the way home, step by step ("Walk about 150 meters. Then turn left.").
export default function GoHome() {
  useKeepAwake(); // the screen stays on while walking
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [message, setMessage] = useState("Finding the way home…");
  const [distance, setDistance] = useState<number | null>(null);

  const routeRef = useRef<HomeRoute | null>(null);
  const navRef = useRef<NavState>(startNav());
  const watcher = useRef<Location.LocationSubscription | null>(null);
  const lastReroute = useRef(0);
  const alive = useRef(true);

  const speak = useCallback((text: string) => {
    setMessage(text);
    Speech.stop();
    Speech.speak(text, { language: SPEECH_LANG, rate: 0.85 });
  }, []);

  // asks the server for the way home from where the phone is right now
  const begin = useCallback(
    async (reroute = false) => {
      try {
        const device = await loadDevice();
        if (!device) throw new Error("This phone is not connected yet. Please ask a family member.");
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) throw new Error("Please allow location, so I can show you the way.");
        const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });

        const route = await api<HomeRoute>("/api/patient-device/route-home", {
          deviceToken: device.token,
          body: { lat: here.coords.latitude, lng: here.coords.longitude, accuracy: here.coords.accuracy ?? undefined },
        });
        if (!alive.current) return;
        if (route.atHome) {
          setPhase("arrived");
          speak("You are already home.");
          return;
        }
        routeRef.current = route;
        navRef.current = startNav(Date.now());
        setDistance(route.distanceM);
        setPhase("walking");
        speak(reroute ? `Let's try again. ${leadPhrase(route.steps, 1)}` : startPhrase(route));
      } catch (e) {
        if (!alive.current) return;
        setPhase("error");
        setMessage(errorMessage(e));
      }
    },
    [speak]
  );

  useEffect(() => {
    alive.current = true;
    begin();
    return () => {
      alive.current = false;
      Speech.stop();
      watcher.current?.remove();
      watcher.current = null;
    };
  }, [begin]);

  // while walking: follow the phone's position
  useEffect(() => {
    if (phase !== "walking") return;
    let cancelled = false;
    (async () => {
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 3000, distanceInterval: 5 },
        (loc) => {
          const route = routeRef.current;
          if (!route) return;
          const fix: Fix = { lat: loc.coords.latitude, lng: loc.coords.longitude, heading: loc.coords.heading, speed: loc.coords.speed };
          const result = tick(navRef.current, fix, route, Date.now());
          navRef.current = result.state;
          setDistance(Math.round(metersBetween(fix, route.steps[route.steps.length - 1])));
          if (result.arrived) setPhase("arrived");
          if (result.say) speak(result.say);
          if (result.offRoute && Date.now() - lastReroute.current > 30_000) {
            lastReroute.current = Date.now();
            speak("Let me find the way again.");
            begin(true);
          }
        }
      );
      if (cancelled) sub.remove();
      else watcher.current = sub;
    })();
    return () => {
      cancelled = true;
      watcher.current?.remove();
      watcher.current = null;
    };
  }, [phase, speak, begin]);

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.body}>
        <Text style={styles.icon}>{phase === "arrived" ? "🏠" : phase === "error" ? "⚠️" : "🚶"}</Text>

        <View style={styles.card}>
          <Text style={styles.message} accessibilityLiveRegion="polite">{message}</Text>
        </View>

        {phase === "walking" && distance != null ? <Text style={styles.distance}>Home is {formatMeters(distance)} away</Text> : null}
      </View>

      <View style={styles.buttons}>
        {phase === "walking" ? <Big label="🔊  Say it again" onPress={() => speak(message)} /> : null}
        {phase === "error" ? <Big label="Try again" onPress={() => { setPhase("loading"); setMessage("Finding the way home…"); begin(); }} /> : null}
        {phase === "arrived" ? <Big label="Done" onPress={() => router.replace("/patient/home")} /> : null}
        {phase !== "arrived" ? <Big label="🆘  I need help" tone="danger" onPress={() => router.push("/patient/sos")} /> : null}
        {phase !== "arrived" ? <Big label="Stop" tone="light" onPress={() => router.back()} /> : null}
      </View>
    </SafeAreaView>
  );
}

function Big({ label, onPress, tone = "main" }: { label: string; onPress: () => void; tone?: "main" | "danger" | "light" }) {
  const bg = tone === "danger" ? "#C62828" : tone === "light" ? "#FFFFFF" : "#2E6F5E";
  return (
    <TouchableOpacity style={[styles.big, { backgroundColor: bg }, tone === "light" && styles.bigLight]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[styles.bigText, tone === "light" && { color: BROWN }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#BDD7DE" },
  body: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, gap: 18 },
  icon: { fontSize: 72 },
  card: { backgroundColor: "#FFF8DC", borderRadius: 28, borderWidth: 2, borderColor: BROWN, padding: 24, width: "100%" },
  message: { fontSize: 32, fontWeight: "800", color: BROWN, textAlign: "center", lineHeight: 42 },
  distance: { fontSize: 24, fontWeight: "700", color: BROWN },
  buttons: { paddingHorizontal: 20, paddingBottom: 14, gap: 12 },
  big: {
    borderRadius: 24, minHeight: 74, alignItems: "center", justifyContent: "center", paddingHorizontal: 20,
    shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  bigLight: { borderWidth: 2, borderColor: BROWN },
  bigText: { fontSize: 26, fontWeight: "800", color: "#FFFFFF" },
});
