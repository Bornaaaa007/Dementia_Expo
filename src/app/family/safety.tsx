import { Banner, Button, Card, Pill, SectionTitle, Tone, colors } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { confirmAction, notify } from "@/lib/notify";
import { SafetyConfig, SosEvent, TrustedContact } from "@/lib/types";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

interface SafetyData {
  canManage: boolean;
  settings: SafetyConfig;
  contacts: TrustedContact[];
  events: SosEvent[];
}

const statusTone: Record<SosEvent["status"], Tone> = { active: "danger", acknowledged: "warn", resolved: "good", cancelled: "neutral" };
const statusLabel: Record<SosEvent["status"], string> = {
  active: "Needs attention", acknowledged: "Seen by family", resolved: "Handled", cancelled: "Cancelled by patient",
};
const locationLabel: Record<SosEvent["locationStatus"], string> = {
  off: "Location sharing was off", shared: "Location shared", denied: "Location not shared (permission denied)", unavailable: "Location could not be found",
};

export default function FamilySafety() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const [data, setData] = useState<SafetyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [emergencyNumber, setEmergencyNumber] = useState("");

  // contact form: null = hidden, "new" = adding, otherwise the contact being edited
  const [editing, setEditing] = useState<TrustedContact | "new" | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [relationship, setRelationship] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!patientId) return setError("No patient selected. Go back and choose a patient first.");
    try {
      const res = await api<SafetyData>(`/api/patients/${patientId}/safety`);
      setData(res);
      setEmergencyNumber((current) => current || res.settings.emergencyNumber);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  }, [patientId]);

  // reload when shown, then every 10 seconds so a new help request appears without pulling to refresh
  useFocusEffect(
    useCallback(() => {
      load();
      const id = setInterval(load, 10000);
      return () => clearInterval(id);
    }, [load])
  );

  const base = `/api/patients/${patientId}/safety`;
  const active = data?.events.find((e) => e.status === "active" || e.status === "acknowledged") ?? null;

  const run = async (fn: () => Promise<unknown>, failTitle: string) => {
    try {
      await fn();
      await load();
    } catch (e) {
      notify(failTitle, errorMessage(e));
    }
  };

  const setLocationSharing = (value: boolean) => run(() => api(`${base}/settings`, { method: "PUT", body: { shareLocationOnSos: value } }), "Couldn't save");

  const saveEmergencyNumber = () =>
    run(async () => {
      await api(`${base}/settings`, { method: "PUT", body: { emergencyNumber } });
      notify("Saved", "The emergency number was updated.");
    }, "Couldn't save");

  const openForm = (contact: TrustedContact | "new") => {
    setEditing(contact);
    setName(contact === "new" ? "" : contact.name);
    setPhone(contact === "new" ? "" : contact.phone);
    setRelationship(contact === "new" ? "" : contact.relationship);
  };

  const saveContact = async () => {
    if (!name.trim()) return notify("Missing name", "Enter the contact's name.");
    if (!phone.trim()) return notify("Missing phone number", "Enter a phone number.");
    setSaving(true);
    try {
      const body = { name: name.trim(), phone: phone.trim(), relationship: relationship.trim() };
      if (editing === "new") await api(`${base}/contacts`, { body });
      else if (editing) await api(`${base}/contacts/${editing.id}`, { method: "PUT", body });
      setEditing(null);
      await load();
    } catch (e) {
      notify("Couldn't save the contact", errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const removeContact = async (c: TrustedContact) => {
    const ok = await confirmAction("Remove this contact?", `${c.name} will no longer appear on the patient's help screen.`, "Remove");
    if (ok) run(() => api(`${base}/contacts/${c.id}`, { method: "DELETE" }), "Couldn't remove");
  };

  const openMap = (e: SosEvent) => {
    if (e.location) Linking.openURL(`https://www.google.com/maps?q=${e.location.lat},${e.location.lng}`).catch(() => notify("Couldn't open the map"));
  };

  const canManage = data?.canManage ?? false;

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
          <Text style={styles.title}>Safety</Text>

          {error ? (
            <Banner tone="danger" title="Couldn't load safety information" text={error}>
              <View style={{ marginTop: 10 }}><Button title="Try again" small onPress={load} /></View>
            </Banner>
          ) : null}
          {!data && !error ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.maroon} /> : null}

          {active ? (
            <Banner
              tone="danger"
              title={active.type === "emergency" ? "🚨 EMERGENCY SOS" : "🆘 Help requested"}
              text={`${timeAgo(active.createdAt)} · ${statusLabel[active.status]}${active.acknowledgedBy ? ` by ${active.acknowledgedBy}` : ""}\n${locationLabel[active.locationStatus]}`}
            >
              <View style={styles.actions}>
                {active.location ? <Button title="📍 Open location" small variant="secondary" onPress={() => openMap(active)} /> : null}
                {active.status === "active" ? (
                  <Button title="I've seen this" small onPress={() => run(() => api(`${base}/events/${active.id}/acknowledge`, { body: {} }), "Couldn't update")} />
                ) : null}
                <Button title="Mark as handled" small variant="secondary" onPress={() => run(() => api(`${base}/events/${active.id}/resolve`, { body: {} }), "Couldn't update")} />
              </View>
              <Text style={styles.small}>If this may be an emergency, call the patient and, if needed, the emergency services yourself.</Text>
            </Banner>
          ) : null}

          {data ? (
            <>
              <Card>
                <SectionTitle right={<Pill label={data.settings.shareLocationOnSos ? "ON" : "OFF"} tone={data.settings.shareLocationOnSos ? "good" : "neutral"} />}>
                  Location sharing
                </SectionTitle>
                <View style={styles.switchRow}>
                  <Text style={styles.switchText}>Include the patient's location in a help request</Text>
                  <Switch value={data.settings.shareLocationOnSos} onValueChange={setLocationSharing} disabled={!canManage} trackColor={{ true: colors.maroon }} />
                </View>
                <Text style={styles.small}>
                  It is only shared when this is ON and the patient's device also allows location access. You can turn it off at any time.
                  {canManage ? "" : " Only the profile owner can change this."}
                </Text>
              </Card>

              <Card>
                <SectionTitle>Emergency number</SectionTitle>
                <Text style={styles.small}>Shown on the patient's help screen as a one-tap call button. Use your local emergency number.</Text>
                <TextInput
                  style={[styles.input, !canManage && { opacity: 0.6 }]}
                  value={emergencyNumber}
                  onChangeText={setEmergencyNumber}
                  keyboardType="phone-pad"
                  editable={canManage}
                />
                {canManage ? <Button title="Save number" small variant="secondary" onPress={saveEmergencyNumber} /> : null}
              </Card>

              <Card>
                <SectionTitle>Trusted contacts</SectionTitle>
                {data.contacts.length === 0 ? (
                  <Text style={styles.small}>No contacts yet. The patient's help screen will show the first three as call buttons.</Text>
                ) : (
                  data.contacts.map((c) => (
                    <View key={c.id} style={styles.contactRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.contactName}>{c.name}{c.relationship ? ` · ${c.relationship}` : ""}</Text>
                        <Text style={styles.small}>{c.phone}</Text>
                      </View>
                      {canManage ? (
                        <>
                          <TouchableOpacity onPress={() => openForm(c)}><Text style={styles.link}>Edit</Text></TouchableOpacity>
                          <TouchableOpacity onPress={() => removeContact(c)}><Text style={[styles.link, { color: colors.danger }]}>Remove</Text></TouchableOpacity>
                        </>
                      ) : null}
                    </View>
                  ))
                )}

                {editing ? (
                  <View style={styles.form}>
                    <TextInput style={styles.input} placeholder="Name" value={name} onChangeText={setName} maxLength={60} />
                    <TextInput style={styles.input} placeholder="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={25} />
                    <TextInput style={styles.input} placeholder="Relationship (optional)" value={relationship} onChangeText={setRelationship} maxLength={40} />
                    <View style={styles.actions}>
                      <Button title={editing === "new" ? "Add contact" : "Save"} small onPress={saveContact} loading={saving} />
                      <Button title="Cancel" small variant="secondary" onPress={() => setEditing(null)} disabled={saving} />
                    </View>
                  </View>
                ) : canManage ? (
                  <View style={{ marginTop: 10 }}>
                    <Button title="+ Add a contact" small variant="secondary" onPress={() => openForm("new")} disabled={data.contacts.length >= 5} />
                    {data.contacts.length >= 5 ? <Text style={styles.small}>You can add up to 5 contacts.</Text> : null}
                  </View>
                ) : (
                  <Text style={styles.small}>Only the profile owner can add or change contacts.</Text>
                )}
              </Card>

              <Card>
                <SectionTitle>Recent help requests</SectionTitle>
                {data.events.length === 0 ? (
                  <Text style={styles.small}>None yet. Requests from the patient's help button will be listed here.</Text>
                ) : (
                  data.events.map((e) => (
                    <View key={e.id} style={styles.contactRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.contactName}>{e.type === "emergency" ? "🚨 Emergency SOS" : "🆘 Help request"} · {timeAgo(e.createdAt)}</Text>
                        <Text style={styles.small}>{locationLabel[e.locationStatus]}</Text>
                      </View>
                      <Pill label={statusLabel[e.status]} tone={statusTone[e.status]} />
                    </View>
                  ))
                )}
              </Card>

              <Text style={styles.scope}>
                This app does not replace emergency services or trained caregivers. Messages are delivered when family members open the app; nobody is phoned or texted automatically.
              </Text>
            </>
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
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 10 },
  small: { fontSize: 12, color: colors.muted, lineHeight: 17, marginTop: 6 },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  switchText: { flex: 1, fontSize: 15, color: colors.text },
  input: {
    backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15,
    marginVertical: 8, borderWidth: 1, borderColor: colors.border,
  },
  contactRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  contactName: { fontSize: 15, fontWeight: "600", color: colors.text },
  link: { fontSize: 13, color: colors.maroon, fontWeight: "600" },
  form: { marginTop: 10 },
  scope: { fontSize: 12, color: colors.muted, textAlign: "center", lineHeight: 17, marginTop: 6 },
});