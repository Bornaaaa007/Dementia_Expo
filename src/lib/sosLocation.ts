import * as Location from "expo-location";

export type LocationResult =
  | { status: "shared"; location: { lat: number; lng: number; accuracy?: number } }
  | { status: "denied" }
  | { status: "unavailable" };

const WAIT_MS = 4000; // never hold up a help request for long

// Asks the device for permission and for the current position.
// Always returns a result (never throws), so a location problem can never stop the SOS from being sent.
export async function getSosLocation(): Promise<LocationResult> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return { status: "denied" };

    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS)),
    ]);
    const found = position ?? (await Location.getLastKnownPositionAsync());
    if (!found) return { status: "unavailable" };

    return {
      status: "shared",
      location: { lat: found.coords.latitude, lng: found.coords.longitude, accuracy: found.coords.accuracy ?? undefined },
    };
  } catch {
    return { status: "unavailable" };
  }
}