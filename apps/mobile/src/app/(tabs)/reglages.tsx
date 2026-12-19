import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, styles } from "@/components/ui";
import { LOCALES, useI18n } from "@/lib/i18n";
import { refreshCatalog } from "@/lib/offline";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

export default function Reglages() {
  const { t, locale, setLocale } = useI18n();
  const { session, setSession } = useSession();
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.pad}>
        <Text style={styles.h1}>{t("tab.settings")}</Text>
        <Text style={styles.muted}>{session?.fullName} · {session?.companyName}</Text>
        <Card>
          <Text style={styles.h2}>{t("language")}</Text>
          <View style={[styles.row, { flexWrap: "wrap" }]}>
            {LOCALES.map((l) => (
              <Chip key={l.code} label={l.label} active={locale === l.code} onPress={async () => { if (await setLocale(l.code)) setMsg(t("restartForRtl")); }} />
            ))}
          </View>
        </Card>
        <Card>
          <Text style={styles.h2}>{t("site")}</Text>
          <Text style={styles.muted}>{session?.siteName}</Text>
          <Button title={t("chooseSite")} variant="ghost" onPress={() => router.push("/point-de-vente")} />
          <Button title={t("refreshCatalog")} variant="ghost" onPress={async () => {
            if (!session) return;
            try { await refreshCatalog(session); setMsg(t("catalogUpdated")); } catch (e) { setMsg((e as Error).message); }
          }} />
        </Card>
        {msg && <Text style={{ color: colors.indigo, fontWeight: "600" }}>{msg}</Text>}
        <Button title={t("logout")} variant="accent" onPress={async () => { await setSession(null); router.replace("/connexion"); }} />
      </ScrollView>
    </SafeAreaView>
  );
}
