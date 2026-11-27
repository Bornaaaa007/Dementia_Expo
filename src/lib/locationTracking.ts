import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { api, ApiError } from "./api";
import { loadDevice } from "./patientDevice";

// Runs on the PATIENT'S phone. It only reports the phone's position to the server.
// The server decides whether the patient is outside the safe area; the safe area's coordinates never reach this phone.
//
// Needs a development build for "background" mode (Expo Go cannot track in the background).
// In Expo Go it falls back to "foreground" mode: it reports only while the patient's app is open.

const TASK = "nestcare-patient-location";
const MIN_GAP_MS = 20_000; // never report more often than this

export type TrackingMode = "background" | "foreground" | "denied" | "off";

let lastSent = 0;
let watcher: Location.LocationSubscription | null = null;

async function sendPing(loc: Location.LocationObject): Promise<void> {
  const now = Date.now();
  if (now - lastSent < MIN_GAP_MS) return;
  lastSent = now;

  const device = await loadDevice();
  if (!device) {
    await stopTracking(); // unpaired
    return;
  }
  try {
    const res = await api<{ tracking: boolean }>("/api/patient-device/location", {
      deviceToken: device.token,
      body: {
        lat: loc.coords.latitude,
        lng: loc.coords.longitude,
        accuracy: loc.coords.accuracy ?? undefined,
        at: new Date(loc.timestamp).toISOString(),
      },
    });
    if (res.tracking === false) await stopTracking(); // the family switched tracking off
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) await stopTracking(); // pairing was removed
    // any other problem (no network...): the next report will try again
  }
}

// Must be defined at the top level so it also works when the OS wakes the app in the background.
if (Platform.OS !== "web") {
  TaskManager.defineTask(TASK, async ({ data, error }) => {
    if (error) return;
    const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
    const latest = locations?.[locations.length - 1];
    if (latest) await sendPing(latest);
  });
}

export async function stopTracking(): Promise<void> {
  watcher?.remove();
  watcher = null;
  if (Platform.OS === "web") return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  } catch {}
}

export async function startTracking(): Promise<TrackingMode> {
  try {
    const foreground = await Location.requestForegroundPermissionsAsync();
    if (!foreground.granted) return "denied";

    let mode: TrackingMode = "foreground";
    if (Platform.OS !== "web") {
      try {
        const background = await Location.requestBackgroundPermissionsAsync();
        if (background.granted) {
          if (!(await Location.hasStartedLocationUpdatesAsync(TASK))) {
            await Location.startLocationUpdatesAsync(TASK, {
              accuracy: Location.Accuracy.Balanced,
              timeInterval: 60_000,
              distanceInterval: 25,
              pausesUpdatesAutomatically: false,
              showsBackgroundLocationIndicator: true,
              foregroundService: {
                notificationTitle: "NestCare is keeping you safe",
                notificationBody: "Your family can see where you are.",
                notificationColor: "#51121A",
              },
            });
          }
          watcher?.remove();
          watcher = null;
          mode = "background";
        }
      } catch {
        // e.g. Expo Go has no background location: use foreground mode below
      }
    }

    if (mode === "foreground" && !watcher) {
      watcher = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 30_000, distanceInterval: 25 },
        (loc) => void sendPing(loc)
      );
    }

    // report once right away, so the family sees a position without waiting
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(sendPing).catch(() => {});
    return mode;
  } catch {
    return "denied";
  }
}

// Called whenever the patient's app learns whether tracking is switched on
export async function syncTracking(enabled: boolean): Promise<TrackingMode> {
  if (!enabled) {
    await stopTracking();
    return "off";
  }
  return startTracking();
}
