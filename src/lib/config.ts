import Constants from "expo-constants";
import { Platform } from "react-native";

const PORT = 5000;

function resolveBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS === "web") return `http://localhost:${PORT}`;
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return host ? `http://${host}:${PORT}` : "";
}

export const API_BASE = resolveBase().replace(/\/$/, "");
