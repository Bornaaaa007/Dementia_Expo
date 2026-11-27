import { colors } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { confirmAction, notify } from "@/lib/notify";
import { loadDevice } from "@/lib/patientDevice";
import { loadSafety, saveSafety } from "@/lib/safetyCache";
import { getSosLocation } from "@/lib/sosLocation";
import { PatientSafety, SosEvent, TrustedContact } from "@/lib/types";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Step = "choose" | "confirm" | "sending" | "sent" | "failed" | "cancelled";
type Kind = "help" | "emergency";

const COUNTDOWN = 5; // seconds to change your mind before the request is sent
const DEFAULT_SAFETY: PatientSafety = { contacts: [], shareLocationOnSos: false, emergencyNumber: "999" };

// IMPORTANT: this screen does not need the face check. If the face scan fails, the patient can still ask for help.
export default function PatientSos() {
  const router = useRouter();
  const [safety, setSafety] = useState<PatientSafety>(DEFAULT_SAFETY);
  const [paired, setPaired] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>("choose");
  const [kind, setKind] = useState<Kind>("help");
  const [seconds, setSeconds] = useState(COUNTDOWN);
  const [event, setEvent] = useState<SosEvent | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [cancelledBeforeSend, setCancelledBeforeSend] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const sendingRef = useRef(false);

  // Contacts: use the saved copy at once, then refresh from the server if the network allows
  useEffect(() => {
    (async () => {
      const cached = await loadSafety();
      if (cached) setSafety(cached);
      const device = await loadDevice();
      if (!device) return setPaired(false);
      tokenRef.current = device.token;
      setPaired(true);
      try {
        const fresh = await api<PatientSafety>("/api/patient-device/safety", { deviceToken: device.token });
        setSafety(fresh);
        saveSafety(fresh);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setPaired(false); // pairing was removed
      }
    })();
  }, []);

  const send = useCallback(async () => {
    if (sendingRef.current) return; // repeat taps while sending do nothing
    sendingRef.current = true;
    setStep("sending");
    try {
      if (!tokenRef.current) throw new Error("not paired");
      const body: Record<string, unknown> = { type: kind, locationStatus: "off" };
      if (safety.shareLocationOnSos) {
        const result = await getSosLocation(); // may be denied or unavailable: the SOS is sent anyway
        body.locationStatus = result.status;
        if (result.status === "shared") body.location = result.location;
      }
      const res = await api<{ event: SosEvent; repeat: boolean }>("/api/patient-device/sos", { body, deviceToken: tokenRef.current });
      setEvent(res.event);
      setRepeat(res.repeat);
      setStep("sent");
    } catch {
      setStep("failed");
    } finally {
      sendingRef.current = false;
    }
  }, [kind, safety.shareLocationOnSos]);

  const startConfirm = (next: Kind) => {
    setKind(next);
    setSeconds(COUNTDOWN);
    setStep("confirm");
  };

  // countdown: ticks once a second while the confirmation is showing
  useEffect(() => {
    if (step !== "confirm") return;
    const id = setInterval(() => setSeconds((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [step]);

  useEffect(() => {
    if (step === "confirm" && seconds <= 0) send();
  }, [step, seconds, send]);

  // after sending: check every 5 seconds whether the family has seen it
  useEffect(() => {
    if (step !== "sent" || !event || !tokenRef.current) return;
    if (event.status === "resolved" || event.status === "cancelled") return;
    const id = setInterval(async () => {
      try {
        const res = await api<{ event: SosEvent }>(`/api/patient-device/sos/${event.id}`, { deviceToken: tokenRef.current ?? undefined });
        setEvent(res.event);
      } catch {}
    }, 5000);
    return () => clearInterval(id);
  }, [step, event]);

  const cancelRequest = async () => {
    const ok = await confirmAction("Cancel your request?", "Your family will be told you are OK.", "Yes, I'm OK");
    if (!ok || !event) return;
    try {
      await api(`/api/patient-device/sos/${event.id}/cancel`, { body: {}, deviceToken: tokenRef.current ?? undefined });
      setCancelledBeforeSend(false);
      setStep("cancelled");
    } catch {
      notify("Couldn't cancel", "Please try again, or tell someone nearby.");
    }
  };

  const call = async (phone: string) => {
    try {
      await Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`);
    } catch {
      notify("Can't start the call", `Please dial ${phone} yourself.`);
    }
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/patient/login"));

  const locationLine = safety.trackingEnabled
    ? "📍 Your family can see where you are"
    : safety.shareLocationOnSos
      ? "📍 Your location will be shared with your family"
      : "📍 Your location is not shared";

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.content}>
        {step === "choose" ? (
          <>
            <Text style={styles.title}>Do you need help?</Text>
            {paired === false ? (
              <Text style={styles.note}>This device is not connected to your family yet. You can still call for help below.</Text>
            ) : (
              <>
                <Text style={styles.note}>{locationLine}</Text>
                <BigButton label="I need help" onPress={() => startConfirm("help")} />
                <BigButton label="🚨 EMERGENCY" onPress={() => startConfirm("emergency")} tone="danger" />
              </>
            )}
            <BigButton label={`Call ${safety.emergencyNumber}`} onPress={() => call(safety.emergencyNumber)} tone="outlineDanger" />
            <BigButton label="Go back" onPress={leave} tone="light" />
          </>
        ) : null}

        {step === "confirm" ? (
          <>
            <Text style={styles.title}>{kind === "emergency" ? "Sending EMERGENCY in" : "Asking for help in"}</Text>
            <Text style={styles.countdown}>{Math.max(seconds, 0)}</Text>
            <Text style={styles.note}>{locationLine}</Text>
            <BigButton label="Send now" onPress={send} tone={kind === "emergency" ? "danger" : "dark"} />
            <BigButton label="Cancel" onPress={() => { setCancelledBeforeSend(true); setStep("cancelled"); }} tone="light" />
          </>
        ) : null}

        {step === "sending" ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.maroon} />
            <Text style={styles.big}>Sending your message…</Text>
            {safety.shareLocationOnSos ? <Text style={styles.note}>Finding your location</Text> : null}
          </View>
        ) : null}

        {step === "sent" && event ? (
          <>
            <Text style={styles.title}>✓ Your family has been told</Text>
            <Text style={styles.big}>
              {event.status === "acknowledged"
                ? `${event.acknowledgedBy ?? "A family member"} has seen your message.`
                : event.status === "resolved"
                ? "Your family has marked this as handled."
                : "We will tell you when they have seen it."}
            </Text>
            <Text style={styles.note}>
              {`Sent to ${event.notifiedCount} family member${event.notifiedCount === 1 ? "" : "s"}`}
              {repeat ? ". Your family was already told a moment ago." : ""}
            </Text>
            <Text style={styles.note}>{locationResult(event.locationStatus)}</Text>

            {kind === "emergency" || event.type === "emergency" ? (
              <BigButton label={`Call ${safety.emergencyNumber}`} onPress={() => call(safety.emergencyNumber)} tone="danger" />
            ) : null}
            <CallList contacts={safety.contacts} onCall={call} />
            {event.status === "active" || event.status === "acknowledged" ? (
              <BigButton label="I'm OK, cancel" onPress={cancelRequest} tone="light" />
            ) : (
              <BigButton label="Home" onPress={() => router.replace("/patient/home")} tone="light" />
            )}
          </>
        ) : null}

        {step === "failed" ? (
          <>
            <Text style={styles.title}>We couldn't send your message</Text>
            <Text style={styles.big}>Please call someone now:</Text>
            <BigButton label={`Call ${safety.emergencyNumber}`} onPress={() => call(safety.emergencyNumber)} tone="danger" />
            <CallList contacts={safety.contacts} onCall={call} />
            <BigButton label="Try again" onPress={send} />
            <BigButton label="Go back" onPress={leave} tone="light" />
          </>
        ) : null}

        {step === "cancelled" ? (
          <>
            <Text style={styles.title}>{cancelledBeforeSend ? "Cancelled" : "Request cancelled"}</Text>
            <Text style={styles.big}>{cancelledBeforeSend ? "Nothing was sent." : "Your family knows you are OK."}</Text>
            <BigButton label="Home" onPress={() => router.replace("/patient/home")} tone="light" />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function locationResult(status: SosEvent["locationStatus"]) {
  if (status === "shared") return "📍 Your location was shared";
  if (status === "denied") return "📍 Location was not shared (permission is off)";
  if (status === "unavailable") return "📍 Your location could not be found";
  return "📍 Location sharing is off";
}

function CallList({ contacts, onCall }: { contacts: TrustedContact[]; onCall: (phone: string) => void }) {
  return (
    <>
      {contacts.slice(0, 3).map((c) => (
        <BigButton key={c.id} label={`Call ${c.name}`} onPress={() => onCall(c.phone)} tone="outlineDark" />
      ))}
    </>
  );
}

type Tone = "dark" | "danger" | "light" | "outlineDanger" | "outlineDark";
function BigButton({ label, onPress, tone = "dark" }: { label: string; onPress: () => void; tone?: Tone }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" style={[styles.button, toneStyle[tone]]}>
      <Text style={[styles.buttonText, toneText[tone]]}>{label}</Text>
    </TouchableOpacity>
  );
}

const toneStyle = StyleSheet.create({
  dark: { backgroundColor: colors.maroon },
  danger: { backgroundColor: "#C62828" },
  light: { backgroundColor: "#fff", borderWidth: 2, borderColor: colors.border },
  outlineDanger: { backgroundColor: "#fff", borderWidth: 3, borderColor: "#C62828" },
  outlineDark: { backgroundColor: "#fff", borderWidth: 3, borderColor: colors.maroon },
});
const toneText = StyleSheet.create({
  dark: { color: "#fff" },
  danger: { color: "#fff" },
  light: { color: "#333" },
  outlineDanger: { color: "#C62828" },
  outlineDark: { color: colors.maroon },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 18, flexGrow: 1, justifyContent: "center" },
  title: { fontSize: 32, fontWeight: "800", color: "#222", textAlign: "center" },
  big: { fontSize: 26, lineHeight: 36, color: "#222", textAlign: "center" },
  note: { fontSize: 18, lineHeight: 26, color: colors.muted, textAlign: "center" },
  center: { alignItems: "center", gap: 16, paddingVertical: 40 },
  countdown: { fontSize: 120, fontWeight: "800", color: "#C62828", textAlign: "center" },
  button: { minHeight: 80, borderRadius: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  buttonText: { fontSize: 28, fontWeight: "800" },
});