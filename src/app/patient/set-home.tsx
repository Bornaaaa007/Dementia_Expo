import { Button, colors } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { notify } from "@/lib/notify";
import { loadDevice } from "@/lib/patientDevice";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const RADIUS_OPTIONS = [100, 150, 250, 500];

// For a CAREGIVER standing at the patient's home, using the patient's phone.
// Needs the patient device code, so the patient cannot change "home" by accident.
export default function SetHome() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("Home");
  const [radius, setRadius] = useState(150);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!code.trim()) return notify("Enter the device code", "The profile owner can find it in the family app under Settings.");
    setBusy(true);
    try {
      const device = await loadDevice();
      if (!device) return notify("This phone is not paired", "Pair it with the patient device code first.");
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return notify("Permission needed", "Allow location access so this place can be saved.");
      const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });

      const res = await api<{ ok: boolean; trackingEnabled: boolean }>("/api/patient-device/safe-zone", {
        deviceToken: device.token,
        body: { pairCode: code.trim(), label: label.trim() || "Home", lat: here.coords.latitude, lng: here.coords.longitude, radiusM: radius },
      });
      notify(
        "Home saved",
        `${label.trim() || "Home"} is now the safe area (accurate to about ${Math.round(here.coords.accuracy ?? 0)} m).${
          res.trackingEnabled ? "" : " Location tracking is still off: the profile owner turns it on in the family app (Dashboard → Location)."
        }`
      );
      router.back();
    } catch (e) {
      notify("Couldn't save", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <TouchableOpacity onPress={() => router.back()}>
            <Text style={styles.back}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Set home (for caregivers)</Text>
          <Text style={styles.text}>
            Stand inside the patient's home, near the middle, then tap the button. The family gets an alert if the patient goes further from here than the distance you choose.
          </Text>

          <Text style={styles.label}>Patient device code</Text>
          <TextInput style={styles.input} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} secureTextEntry placeholder="Device code" />

          <Text style={styles.label}>Place name</Text>
          <TextInput style={styles.input} value={label} onChangeText={setLabel} maxLength={40} placeholder="Home" />

          <Text style={styles.label}>How far from here is still "safe"?</Text>
          <View style={styles.options}>
            {RADIUS_OPTIONS.map((r) => (
              <TouchableOpacity key={r} style={[styles.option, radius === r && styles.optionActive]} onPress={() => setRadius(r)}>
                <Text style={{ color: radius === r ? "#fff" : colors.maroon, fontWeight: "600" }}>{r} m</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={{ marginTop: 20 }}>
            <Button title="📌 Set this place as home" onPress={save} loading={busy} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingBottom: 40 },
  back: { color: colors.maroon, fontSize: 16, marginBottom: 10 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text, marginBottom: 8 },
  text: { fontSize: 15, color: colors.text, lineHeight: 22 },
  label: { fontSize: 14, color: colors.muted, marginTop: 16 },
  input: { backgroundColor: "#fff", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, marginTop: 6, borderWidth: 1, borderColor: colors.border },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  option: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.maroon, backgroundColor: "#fff" },
  optionActive: { backgroundColor: colors.maroon },
});
