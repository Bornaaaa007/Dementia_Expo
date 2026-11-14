import AsyncStorage from "@react-native-async-storage/async-storage";
import { PatientSafety } from "./types";

// Keeps the last known contacts on the device, so the call buttons still work when the network is down.
const KEY = "nestcare_safety_cache";

export async function saveSafety(data: PatientSafety) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(data));
  } catch {}
}

export async function loadSafety(): Promise<PatientSafety | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PatientSafety) : null;
  } catch {
    return null;
  }
}