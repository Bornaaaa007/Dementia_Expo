import { colors } from "@/components/ui";
import { StyleSheet, Text, View } from "react-native";

// A simple "radar" picture: the safe area as a circle, the patient as a dot, so you can see
// at a glance whether they are inside and in which direction they are. No map tiles, no extra packages.
// east / north = how far the patient is from the centre of the safe area, in metres.
export function ZoneRadar({
  radiusM, east, north, where, label,
}: {
  radiusM: number; east: number; north: number; where: "inside" | "outside" | "unknown"; label: string;
}) {
  const SIZE = 240;
  const HALF = SIZE / 2;
  const distance = Math.hypot(east, north);
  const reach = Math.max(radiusM * 1.3, distance * 1.15, 1); // metres that fit between the centre and the edge
  const scale = (HALF - 18) / reach;
  const zonePx = radiusM * scale;
  const dotX = HALF + east * scale;
  const dotY = HALF - north * scale;
  const dotColor = where === "outside" ? colors.danger : where === "inside" ? colors.good : colors.warn;

  return (
    <View style={[styles.box, { width: SIZE, height: SIZE }]} accessible accessibilityLabel={`Position compared with ${label}`}>
      <View
        style={[styles.zone, {
          left: HALF - zonePx, top: HALF - zonePx, width: zonePx * 2, height: zonePx * 2, borderRadius: zonePx,
          borderColor: colors.maroon, backgroundColor: "rgba(81,18,26,0.07)",
        }]}
      />
      <Text style={[styles.centre, { left: HALF - 12, top: HALF - 14 }]}>🏠</Text>
      <Text style={styles.north}>N</Text>
      <View style={[styles.dot, { left: dotX - 10, top: dotY - 10, backgroundColor: dotColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: "center", backgroundColor: "#F3EFE8", borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: "hidden", marginVertical: 10 },
  zone: { position: "absolute", borderWidth: 2, borderStyle: "dashed" },
  centre: { position: "absolute", fontSize: 22 },
  north: { position: "absolute", top: 6, alignSelf: "center", left: 0, right: 0, textAlign: "center", fontSize: 11, fontWeight: "700", color: colors.muted },
  dot: { position: "absolute", width: 20, height: 20, borderRadius: 10, borderWidth: 3, borderColor: "#fff" },
});
