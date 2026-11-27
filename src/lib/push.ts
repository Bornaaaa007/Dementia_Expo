import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";
import { api } from "./api";

// Push notifications for FAMILY phones. Not available in Expo Go or on web: everything here quietly does nothing there.
const unsupported = Platform.OS === "web" || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

type NotificationsModule = typeof import("expo-notifications");
let cached: NotificationsModule | null = null;

async function loadNotifications(): Promise<NotificationsModule | null> {
  if (unsupported) return null;
  if (!cached) {
    cached = await import("expo-notifications");
    cached.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
  }
  return cached;
}

let registeredToken: string | null = null;

export async function registerForPush(): Promise<void> {
  try {
    const N = await loadNotifications();
    if (!N) return;

    if (Platform.OS === "android") {
      await N.setNotificationChannelAsync("default", { name: "NestCare alerts", importance: N.AndroidImportance.MAX });
    }
    let { status } = await N.getPermissionsAsync();
    if (status !== "granted") ({ status } = await N.requestPermissionsAsync());
    if (status !== "granted") return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await N.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (token === registeredToken) return;
    await api("/api/push/register", { body: { token, platform: Platform.OS } });
    registeredToken = token;
  } catch (e) {
    console.log("[push] registration skipped:", String(e));
  }
}

// Call BEFORE signing out (it needs the login)
export async function unregisterPush(): Promise<void> {
  const token = registeredToken;
  registeredToken = null;
  if (!token) return;
  try {
    await api("/api/push/unregister", { body: { token } });
  } catch {}
}

export function listenForNotificationTaps(onTap: (data: Record<string, unknown>) => void): () => void {
  let cancelled = false;
  let remove: (() => void) | null = null;
  (async () => {
    const N = await loadNotifications().catch(() => null);
    if (!N || cancelled) return;
    const sub = N.addNotificationResponseReceivedListener((r) => onTap((r.notification.request.content.data ?? {}) as Record<string, unknown>));
    if (cancelled) sub.remove();
    else remove = () => sub.remove();
  })();
  return () => {
    cancelled = true;
    remove?.();
  };
}