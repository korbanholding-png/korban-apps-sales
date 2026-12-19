import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { colors, radius } from "@/lib/theme";

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  title, onPress, variant = "primary", disabled, busy, style,
}: { title: string; onPress: () => void; variant?: "primary" | "accent" | "ghost"; disabled?: boolean; busy?: boolean; style?: ViewStyle }) {
  const bg = variant === "primary" ? colors.indigo : variant === "accent" ? colors.terracotta : colors.surface;
  const fg = variant === "ghost" ? colors.ink : colors.white;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, variant === "ghost" && styles.ghost, style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && { backgroundColor: colors.indigo, borderColor: colors.indigo }]}>
      <Text style={{ color: active ? colors.white : colors.ink, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/** Frise « Pagne » : triangles et losanges, indigo et terre cuite. */
export function Frieze() {
  return (
    <View style={styles.frieze} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 40 }, (_, i) => (
        <View key={i} style={{ width: 22, alignItems: "center" }}>
          <View style={[styles.tri, { borderBottomColor: i % 2 ? colors.terracotta : colors.indigo }]} />
          <View style={[styles.diamond, { backgroundColor: i % 2 ? colors.indigo : colors.terracotta }]} />
        </View>
      ))}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 16, gap: 14 },
  h1: { fontSize: 26, fontWeight: "700", color: colors.ink },
  h2: { fontSize: 17, fontWeight: "600", color: colors.ink },
  muted: { color: colors.muted },
  card: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius, padding: 16, gap: 10 },
  button: { minHeight: 50, borderRadius: 14, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  ghost: { borderWidth: 1, borderColor: colors.line },
  buttonText: { fontSize: 16, fontWeight: "700" },
  label: { fontSize: 13, fontWeight: "500", color: colors.muted },
  input: { minWidth: 0, minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, backgroundColor: colors.white, color: colors.ink },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  frieze: { flexDirection: "row", overflow: "hidden", height: 16, backgroundColor: colors.bg },
  tri: { width: 0, height: 0, borderLeftWidth: 11, borderRightWidth: 11, borderBottomWidth: 10, borderLeftColor: "transparent", borderRightColor: "transparent" },
  diamond: { width: 5, height: 5, transform: [{ rotate: "45deg" }], marginTop: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden", fontSize: 11, fontWeight: "700", color: colors.white },
});
