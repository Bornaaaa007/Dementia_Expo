
import { Stack, useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { authClient } from "@/lib/auth-client";
import { listenForNotificationTaps } from "@/lib/push";
import "@/lib/locationTracking";

const PUBLIC_FAMILY = [
  "login",
  "signup",
  "forgot-password",
  "reset-password",
];

export default function RootLayout() {
  const { data: session, isPending } = authClient.useSession();
  const segments = useSegments() as string[];
  const router = useRouter();

  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isPending) setReady(true);
  }, [isPending]);

  const loggedIn = !!session?.user;
  const [group, screen] = segments;

  // Handle notification taps
  useEffect(() => {
    if (!loggedIn) return;

    return listenForNotificationTaps((data) => {
      if (data?.patientId) {
        router.push({
          pathname: "/family/location" as any,
          params: {
            patientId: String(data.patientId),
          },
        });
      }
    });
  }, [loggedIn, router]);

  // Authentication and navigation protection
  useEffect(() => {
    if (!ready) return;

    const inFamily = group === "family";
    const isPublic =
      inFamily && !!screen && PUBLIC_FAMILY.includes(screen);

    if (inFamily && !isPublic && !loggedIn) {
      router.replace("/family/login");
    } else if (
      loggedIn &&
      (group === undefined ||
        group === "index" ||
        (inFamily && screen === "login"))
    ) {
      router.replace("/family/home");
    }
  }, [ready, loggedIn, group, screen, router]);

  if (!ready) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FAF7F2",
        }}
      >
        <ActivityIndicator size="large" color="#51121A" />
      </View>
    );
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
