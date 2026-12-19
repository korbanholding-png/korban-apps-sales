import { Redirect, Tabs } from "expo-router";
import { Text, type ColorValue } from "react-native";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

export default function TabsLayout() {
  const { t } = useI18n();
  const { session, ready } = useSession();
  if (ready && !session) return <Redirect href="/connexion" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.indigo,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line },
        tabBarLabelStyle: { fontWeight: "600" },
      }}
    >
      <Tabs.Screen name="caisse" options={{ title: t("tab.pos"), tabBarIcon: icon("▣") }} />
      <Tabs.Screen name="stock" options={{ title: t("tab.stock"), tabBarIcon: icon("▤") }} />
      <Tabs.Screen name="ventes" options={{ title: t("tab.sales"), tabBarIcon: icon("◷") }} />
      <Tabs.Screen name="reglages" options={{ title: t("tab.settings"), tabBarIcon: icon("⚙") }} />
    </Tabs>
  );
}
