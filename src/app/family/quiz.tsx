import { MemoryPhoto } from "@/components/MemoryCard";
import { Banner, Button, Card, Pill, SectionTitle, Tone, colors } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { QuizPerson, QuizStats, QuizTrend } from "@/lib/types";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const trendText: Record<QuizTrend, string> = { up: "Improving ▲", down: "Slipping ▼", steady: "Steady ●", unknown: "Not enough data yet" };
const trendTone: Record<QuizTrend, Tone> = { up: "good", down: "warn", steady: "info", unknown: "neutral" };
const statusText: Record<QuizPerson["status"], string> = { strong: "Remembers well", learning: "Getting there", needs_help: "Needs a visit", new: "Too early to tell" };
const statusTone: Record<QuizPerson["status"], Tone> = { strong: "good", learning: "info", needs_help: "warn", new: "neutral" };
const arrow: Record<QuizTrend, string> = { up: "▲", down: "▼", steady: "●", unknown: "" };

export default function FamilyQuiz() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const [stats, setStats] = useState<QuizStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!patientId) {
      setError("No patient selected. Go back and choose a patient first.");
      return;
    }
    try {
      setError(null);
      const res = await api<{ stats: QuizStats }>(`/api/patients/${patientId}/quiz/stats?tz=${new Date().getTimezoneOffset()}`);
      setStats(res.stats);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  }, [patientId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const visit = stats?.people.filter((p) => p.status === "needs_help") ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={styles.back}>← Dashboard</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Memory quiz progress</Text>
        <Text style={styles.sub}>How well they recognise the people you added, based on the daily quiz.</Text>

        {error ? (
          <Banner tone="danger" title="Couldn't load the quiz progress" text={error}>
            <View style={{ marginTop: 10 }}>
              <Button title="Try again" small onPress={load} />
            </View>
          </Banner>
        ) : null}

        {!stats && !error ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.maroon} /> : null}

        {stats && stats.daysPlayed === 0 ? (
          <Card style={{ marginTop: 14 }}>
            <Text style={styles.cardTitle}>No quiz results yet</Text>
            <Text style={styles.muted}>
              The quiz appears on their device once a day. It needs at least 2 loved ones with photos.
              {stats.missingPhotoCount > 0 ? ` ${stats.missingPhotoCount} loved one(s) have no photo yet and are left out.` : ""}
            </Text>
          </Card>
        ) : null}

        {stats && stats.daysPlayed > 0 ? (
          <>
            <Card style={{ marginTop: 14 }}>
              <SectionTitle right={<Pill label={trendText[stats.overall.trend]} tone={trendTone[stats.overall.trend]} />}>Overall</SectionTitle>
              <Text style={styles.big}>{stats.overall.percent === null ? "—" : `${stats.overall.percent}%`}</Text>
              <Text style={styles.muted}>answered correctly in the last 30 days · {stats.daysPlayed} days played</Text>
              <Text style={[styles.muted, { marginTop: 6 }]}>
                Last 10 days: {stats.overall.recentPercent ?? "—"}%   ·   Before that: {stats.overall.previousPercent ?? "—"}%
              </Text>

              <View style={styles.bars}>
                {stats.daily.map((d) => (
                  <View key={d.date} style={styles.barSlot}>
                    <View
                      style={[styles.bar, {
                        height: d.percent === null ? 3 : Math.max(6, (d.percent / 100) * 64),
                        backgroundColor: d.percent === null ? colors.border : colors.maroon,
                      }]}
                    />
                  </View>
                ))}
              </View>
              <Text style={styles.tiny}>Each bar is one day, oldest on the left. Taller means more answers right.</Text>
            </Card>

            {visit.length > 0 ? (
              <Banner tone="warn" title="💛 A visit or call could help">
                {visit.map((p) => (
                  <Text key={p.memoryId} style={styles.visitLine}>
                    {p.name} ({p.relationship}) was recognised {p.percent}% of the time. A visit, a phone call or a video chat can help them remember.
                  </Text>
                ))}
              </Banner>
            ) : null}

            <Card>
              <SectionTitle>Person by person</SectionTitle>
              {stats.people.map((p) => (
                <View key={p.memoryId} style={styles.row}>
                  <MemoryPhoto name={p.name} uri={p.photoUrl} size={52} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.name}>{p.name} <Text style={styles.muted}>· {p.relationship}</Text></Text>
                    <Pill label={statusText[p.status]} tone={statusTone[p.status]} />
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={styles.percent}>{p.percent === null ? "—" : `${p.percent}%`} {arrow[p.trend]}</Text>
                    <Text style={styles.tiny}>{p.answered} answers</Text>
                  </View>
                </View>
              ))}
              {stats.missingPhotoCount > 0 ? (
                <Text style={[styles.tiny, { marginTop: 8 }]}>
                  {stats.missingPhotoCount} loved one(s) without a photo are not included. Add a photo to include them.
                </Text>
              ) : null}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  back: { color: colors.maroon, fontSize: 14, marginBottom: 8 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  sub: { fontSize: 14, color: colors.muted, marginTop: 4, lineHeight: 20 },
  cardTitle: { fontSize: 17, fontWeight: "700", color: colors.text, marginBottom: 6 },
  muted: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  tiny: { fontSize: 12, color: colors.muted, marginTop: 4 },
  big: { fontSize: 44, fontWeight: "800", color: colors.maroon },
  bars: { flexDirection: "row", alignItems: "flex-end", height: 64, gap: 2, marginTop: 14 },
  barSlot: { flex: 1, justifyContent: "flex-end" },
  bar: { borderRadius: 3 },
  visitLine: { fontSize: 13, color: colors.text, lineHeight: 18, marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  name: { fontSize: 15, fontWeight: "700", color: colors.text },
  percent: { fontSize: 16, fontWeight: "800", color: colors.text },
});