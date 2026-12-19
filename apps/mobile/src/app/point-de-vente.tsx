import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, styles } from "@/components/ui";
import { refreshCatalog, type Site } from "@/lib/offline";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

/** Choix du point de vente de ce téléphone ; charge aussi les articles pour la vente hors-ligne. */
export default function PointDeVente() {
  const { t } = useI18n();
  const { session, setSession } = useSession();
  const [sites, setSites] = useState<Site[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    refreshCatalog(session).then((c) => setSites(c.sites), (e: Error) => setError(e.message));
  }, [session]);

  async function choose(site: Site) {
    if (!session) return;
    await setSession({ ...session, siteId: site.id, siteName: site.name });
    router.replace("/caisse");
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.pad}>
        <Text style={styles.h1}>{t("chooseSite")}</Text>
        <Text style={styles.muted}>{session?.companyName}</Text>
        {error && <Text style={{ color: colors.crit }}>{error}</Text>}
        <Card>
          {sites?.map((s) => <Button key={s.id} title={s.name} variant="ghost" onPress={() => choose(s)} />)}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
