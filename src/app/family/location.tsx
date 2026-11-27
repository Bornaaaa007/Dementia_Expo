import { Banner, Button, Card, Pill, SectionTitle, Tone, colors } from "@/components/ui";
import { ZoneRadar } from "@/components/ZoneRadar";
import { api, errorMessage } from "@/lib/api";
import { formatTime, timeAgo } from "@/lib/format";
import { confirmAction, notify } from "@/lib/notify";
import { LocationData, WanderEvent } from "@/lib/types";
import * as Location from "expo-location";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const RADIUS_OPTIONS = [100, 150, 250, 500];
const M_PER_DEG = 111_320;

const fmtDist = (m: number | null | undefined) => (m == null ? "" : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const mapsUrl = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
const directionsUrl = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

const eventTone: Record<WanderEvent["status"], Tone> = { active: "danger", safe: "good", returned: "good", ended: "neutral" };
const eventLabel: Record<WanderEvent["status"], string> = { active: "Away", safe: "Safe with family", returned: "Came back", ended: "Ended" };

export default function FamilyLocation() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const [data, setData] = useState<LocationData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  // safe-area form (owner only). "dirty" stops the 15-second refresh from overwriting what is being typed.
  const [label, setLabel] = useState("Home");
  const [radius, setRadius] = useState(150);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [dirty, setDirty] = useState(false);

  const base = `/api/patients/${patientId}/location`;

  const load = useCallback(async () => {
    if (!patientId) return setError("No patient selected. Go back and choose a patient first.");
    try {
      setData(await api<LocationData>(`/api/patients/${patientId}/location`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  }, [patientId]);

  // reload when shown, then every 15 seconds so a new alert or a new position appears without pulling to refresh
  useFocusEffect(
    useCallback(() => {
      load();
      const id = setInterval(load, 15000);
      return () => clearInterval(id);
    }, [load])
  );

  useEffect(() => {
    if (!data || dirty) return;
    setLabel(data.safeZone?.label ?? "Home");
    setRadius(data.safeZone?.radiusM ?? 150);
    setCoords(data.safeZone ? { lat: data.safeZone.lat, lng: data.safeZone.lng } : null);
  }, [data, dirty]);

  const name = data?.patientName ?? "the patient";
  const canManage = data?.canManage ?? false;

  const markSafe = async (ev: WanderEvent) => {
    const ok = await confirmAction(
      `Is ${name} with you?`,
      `This tells the other family members that ${name} is with you and safe, and dismisses the alert.`,
      "Yes, notify family",
      false
    );
    if (!ok) return;
    setBusy("safe");
    try {
      await api(`${base}/events/${ev.id}/safe`, { body: { note: note.trim() } });
      setNote("");
    } catch (e) {
      notify("Couldn't send", errorMessage(e)); // e.g. "Rahim already confirmed that Grandma is safe"
    } finally {
      setBusy(null);
      load();
    }
  };

  const setTracking = async (value: boolean) => {
    if (value) {
      const ok = await confirmAction(
        "Turn on location tracking?",
        `${name}'s phone will report where it is, and every family member of this profile will be able to see it. Open the patient's app on their phone once and allow location "all the time" so it keeps working when the app is closed. You can switch this off at any time.`,
        "Turn on",
        false
      );
      if (!ok) return;
    }
    setBusy("tracking");
    try {
      await api(`${base}/settings`, { method: "PUT", body: { trackingEnabled: value } });
      if (value && !data?.safeZone) notify("Next: set the safe area", "Choose where the patient should normally be (for example home) to get an alert when they leave it.");
    } catch (e) {
      notify("Couldn't save", errorMessage(e));
    } finally {
      setBusy(null);
      load();
    }
  };

  const useHere = async () => {
    setBusy("locate");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return notify("Permission needed", "Allow location access to use your current position as the safe area.");
      const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCoords({ lat: here.coords.latitude, lng: here.coords.longitude });
      setDirty(true);
    } catch {
      notify("Couldn't find your location", "Check that location is turned on, then try again.");
    } finally {
      setBusy(null);
    }
  };

  const saveZone = async () => {
    if (!coords) return notify("Choose the place first", `Stand at the safe place (for example ${name}'s home) and tap "Use my current location".`);
    if (!label.trim()) return notify("Give the place a name", "For example Home.");
    setBusy("zone");
    try {
      await api(`${base}/settings`, { method: "PUT", body: { safeZone: { label: label.trim(), lat: coords.lat, lng: coords.lng, radiusM: radius } } });
      setDirty(false);
      notify("Saved", `You'll be alerted if ${name} leaves ${label.trim()}.`);
    } catch (e) {
      notify("Couldn't save", errorMessage(e));
    } finally {
      setBusy(null);
      load();
    }
  };

  const openUrl = (url: string) => Linking.openURL(url).catch(() => notify("Couldn't open the map"));

  const loc = data?.location ?? null;
  const zone = data?.safeZone ?? null;
  const active = data?.activeEvent ?? null;
  const east = loc && zone ? (loc.lng - zone.lng) * M_PER_DEG * Math.cos((zone.lat * Math.PI) / 180) : 0;
  const north = loc && zone ? (loc.lat - zone.lat) * M_PER_DEG : 0;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
        >
          <TouchableOpacity onPress={() => router.back()}>
            <Text style={styles.back}>← Dashboard</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Location</Text>

          {error ? (
            <Banner tone="danger" title="Couldn't load the location" text={error}>
              <View style={{ marginTop: 10 }}><Button title="Try again" small onPress={load} /></View>
            </Banner>
          ) : null}
          {!data && !error ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.maroon} /> : null}

          {/* ── Away from the safe area, nobody has said they are with them ── */}
          {active && active.status === "active" ? (
            <Banner
              tone="danger"
              title={`⚠️ ${name} is away from ${active.zoneLabel}`}
              text={`Left ${timeAgo(active.startedAt)}${loc?.distanceM != null ? ` · about ${fmtDist(loc.distanceM)} away` : ""}${loc ? ` · last seen ${timeAgo(loc.recordedAt)}` : ""}`}
            >
              <Text style={styles.small}>If you are with {name}, tell the family so nobody worries.</Text>
              <TextInput
                style={styles.input}
                placeholder="Optional note, e.g. At the pharmacy with me"
                value={note}
                onChangeText={setNote}
                maxLength={200}
              />
              <View style={styles.actions}>
                <Button title="✅ I'm with them — they're safe" small onPress={() => markSafe(active)} loading={busy === "safe"} />
                {loc ? <Button title="📍 Open in Maps" small variant="secondary" onPress={() => openUrl(mapsUrl(loc.lat, loc.lng))} /> : null}
              </View>
              <Text style={styles.small}>If you can't reach {name} or anyone with them, call them and, if needed, the emergency services.</Text>
            </Banner>
          ) : null}

          {/* ── A family member said they are together ── */}
          {active && active.status === "safe" ? (
            <Banner
              tone="good"
              title={`✅ ${name} is safe with ${active.safeByName ?? "a family member"}`}
              text={`${active.safeNote ? `“${active.safeNote}” · ` : ""}Confirmed ${timeAgo(active.safeAt)}.${
                active.safeUntil ? ` If ${name} is still away from ${active.zoneLabel} at ${formatTime(active.safeUntil)}, the family is alerted again.` : ""
              }`}
            />
          ) : null}

          {data && !data.trackingEnabled ? (
            <Card>
              <SectionTitle right={<Pill label="OFF" tone="neutral" />}>Location tracking</SectionTitle>
              <Text style={styles.text}>
                When this is on, {name}'s phone reports where it is. Family members can see it here, and get an alert when {name} leaves the safe area.
              </Text>
              <View style={styles.switchRow}>
                <Text style={styles.switchText}>Track {name}'s location</Text>
                <Switch value={false} onValueChange={setTracking} disabled={!canManage || busy === "tracking"} trackColor={{ true: colors.maroon }} />
              </View>
              {!canManage ? <Text style={styles.small}>Only the profile owner can switch this on.</Text> : null}
            </Card>
          ) : null}

          {data?.trackingEnabled ? (
            <>
              <Card>
                <SectionTitle
                  right={
                    loc ? (
                      <Pill
                        label={loc.where === "inside" ? `At ${zone?.label ?? "home"}` : loc.where === "outside" ? "Away" : zone ? "Near the edge" : "Position known"}
                        tone={loc.where === "inside" ? "good" : loc.where === "outside" ? "danger" : "warn"}
                      />
                    ) : undefined
                  }
                >
                  Where {name} is
                </SectionTitle>

                {!loc ? (
                  <Text style={styles.text}>
                    Waiting for {name}'s phone to report its position. Open the patient's app on their phone and allow location access. This can take a minute or two.
                  </Text>
                ) : (
                  <>
                    {loc.stale ? (
                      <Banner
                        tone="warn"
                        title="This may not be where they are now"
                        text={`The last report was ${timeAgo(loc.recordedAt)}. The phone may be off, offline or out of battery, or the patient's app is not allowed to track in the background.`}
                      />
                    ) : null}
                    {zone ? (
                      <ZoneRadar radiusM={zone.radiusM} east={east} north={north} where={loc.stale ? "unknown" : loc.where} label={zone.label} />
                    ) : null}
                    <Text style={styles.text}>
                      {loc.distanceM != null && zone ? `${fmtDist(loc.distanceM)} from ${zone.label}. ` : ""}
                      Updated {timeAgo(loc.recordedAt)}
                      {loc.accuracy != null ? ` · accurate to about ${Math.round(loc.accuracy)} m` : ""}.
                    </Text>
                    <View style={styles.actions}>
                      <Button title="📍 Open in Maps" small variant="secondary" onPress={() => openUrl(mapsUrl(loc.lat, loc.lng))} />
                      <Button title="🧭 Directions" small variant="secondary" onPress={() => openUrl(directionsUrl(loc.lat, loc.lng))} />
                    </View>
                  </>
                )}
              </Card>

              <Card>
                <SectionTitle right={zone ? <Pill label="SET" tone="good" /> : <Pill label="NOT SET" tone="warn" />}>Safe area</SectionTitle>
                {!zone ? (
                  <Text style={styles.small}>Without a safe area you can see where {name} is, but you won't get an alert when they leave.</Text>
                ) : null}
                {canManage ? (
                  <>
                    <Text style={styles.label}>Place name</Text>
                    <TextInput style={styles.input} value={label} onChangeText={(t) => { setLabel(t); setDirty(true); }} maxLength={40} placeholder="Home" />
                    <Text style={styles.label}>How far from the centre is still "safe"?</Text>
                    <View style={styles.options}>
                      {RADIUS_OPTIONS.map((r) => (
                        <TouchableOpacity key={r} style={[styles.option, radius === r && styles.optionActive]} onPress={() => { setRadius(r); setDirty(true); }}>
                          <Text style={{ color: radius === r ? "#fff" : colors.maroon, fontWeight: "600" }}>{r} m</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.small}>
                      {coords ? `Centre: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : "No centre chosen yet."} Stand at the place (for example in the house) and tap the button, so the centre is exact.
                    </Text>
                    <View style={styles.actions}>
                      <Button title="📌 Use my current location" small variant="secondary" onPress={useHere} loading={busy === "locate"} />
                      <Button title="Save safe area" small onPress={saveZone} loading={busy === "zone"} disabled={!dirty} />
                    </View>
                  </>
                ) : zone ? (
                  <Text style={styles.text}>{zone.label} · within {zone.radiusM} m. Only the profile owner can change this.</Text>
                ) : (
                  <Text style={styles.small}>Only the profile owner can set the safe area.</Text>
                )}
              </Card>

              <Card>
                <SectionTitle right={<Pill label="ON" tone="good" />}>Location tracking</SectionTitle>
                <View style={styles.switchRow}>
                  <Text style={styles.switchText}>Track {name}'s location</Text>
                  <Switch value onValueChange={setTracking} disabled={!canManage || busy === "tracking"} trackColor={{ true: colors.maroon }} />
                </View>
                <Text style={styles.small}>
                  Only the latest position is kept (no history), and only family members of this profile can see it. Switching tracking off also deletes the last position.
                  {canManage ? "" : " Only the profile owner can change this."}
                </Text>
                <Text style={styles.small}>You can choose not to get these notifications in Settings → Alerts.</Text>
              </Card>

              <Card>
                <SectionTitle>Recent times away</SectionTitle>
                {data.events.length === 0 ? (
                  <Text style={styles.small}>None yet. Times when {name} left the safe area will be listed here.</Text>
                ) : (
                  data.events.map((e) => (
                    <View key={e.id} style={styles.eventRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.eventTitle}>Left {e.zoneLabel} · {timeAgo(e.startedAt)}</Text>
                        <Text style={styles.small}>
                          Furthest about {fmtDist(e.maxDistanceM)}
                          {e.safeByName ? ` · confirmed safe by ${e.safeByName}` : ""}
                          {e.safeNote ? ` (“${e.safeNote}”)` : ""}
                        </Text>
                      </View>
                      <Pill label={eventLabel[e.status]} tone={eventTone[e.status]} />
                    </View>
                  ))
                )}
              </Card>
            </>
          ) : null}

          {data ? (
            <Text style={styles.scope}>
              This helps the family notice quickly, but it is not a guarantee: phones can be switched off, run out of battery or lose signal. It does not replace supervision or the emergency services.
            </Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  back: { color: colors.maroon, fontSize: 14, marginBottom: 8 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text, marginBottom: 14 },
  text: { fontSize: 14, color: colors.text, lineHeight: 20 },
  small: { fontSize: 12, color: colors.muted, lineHeight: 17, marginTop: 6 },
  label: { fontSize: 13, color: colors.muted, marginTop: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 10 },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 8 },
  switchText: { flex: 1, fontSize: 15, color: colors.text },
  input: {
    backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15,
    marginVertical: 8, borderWidth: 1, borderColor: colors.border,
  },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  option: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.maroon, backgroundColor: "#fff" },
  optionActive: { backgroundColor: colors.maroon },
  eventRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  eventTitle: { fontSize: 15, fontWeight: "600", color: colors.text },
  scope: { fontSize: 12, color: colors.muted, textAlign: "center", lineHeight: 17, marginTop: 6 },
});
