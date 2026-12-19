import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

export default function Index() {
  const { session, ready } = useSession();
  if (!ready) {
    return <View style={{ flex: 1, justifyContent: "center", backgroundColor: colors.bg }}><ActivityIndicator color={colors.indigo} /></View>;
  }
  if (!session) return <Redirect href="/connexion" />;
  if (!session.siteId) return <Redirect href="/point-de-vente" />;
  return <Redirect href="/caisse" />;
}
