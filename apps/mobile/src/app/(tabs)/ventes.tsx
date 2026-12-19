import NetInfo from "@react-native-community/netinfo";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Frieze, styles } from "@/components/ui";
import { call } from "@/lib/api";
import { money, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { dropPending, pendingSales, syncPending, type PendingSale } from "@/lib/offline";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

interface Sale { id: string; number: string; createdAt: string; totalTtc: number; docType: string }

/** Ventes du jour et ventes encore sur le téléphone ; envoi automatique au retour du réseau. */
export default function Ventes() {
  const { t } = useI18n();
  const { session } = useSession();
  const [pending, setPending] = useState<PendingSale[]>([]);
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!session) return;
    pendingSales(session).then(setPending);
    call<Sale[]>(session, `/sales?from=${today()}&to=${today()}${session.siteId ? `&siteId=${session.siteId}` : ""}`).then(setSales, () => setSales(null));
  }, [session]);
  useFocusEffect(load);

  const sync = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    await syncPending(session);
    setBusy(false);
    load();
  }, [session, load]);

  // Dès que le réseau revient, les ventes en attente partent seules.
  useEffect(() => NetInfo.addEventListener((s) => {
    const up = !!s.isConnected && s.isInternetReachable !== false;
    setOnline(up);
    if (up) sync();
  }), [sync]);

  const total = (sales ?? []).reduce((s, x) => s + (x.docType === "CREDIT_NOTE" ? -x.totalTtc : x.totalTtc), 0);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <View style={[styles.pad, { paddingBottom: 8 }]}>
        <View style={styles.between}>
          <Text style={styles.h1}>{t("tab.sales")}</Text>
          <Text style={[styles.badge, { backgroundColor: online ? colors.ok : colors.terracotta }]}>{online ? t("online") : t("offline")}</Text>
        </View>
      </View>
      <Frieze />
      <ScrollView contentContainerStyle={styles.pad}>
        <Card>
          <View style={styles.between}>
            <Text style={styles.h2}>{t("pending")}</Text>
            <Text style={{ fontWeight: "700" }}>{pending.length}</Text>
          </View>
          {pending.length === 0 && <Text style={styles.muted}>{t("pendingNone")}</Text>}
          {pending.map((p) => (
            <View key={p.clientRef} style={{ gap: 4 }}>
              <View style={styles.between}>
                <Text style={styles.muted}>{new Date(p.createdAt).toTimeString().slice(0, 5)}</Text>
                <Text style={{ fontWeight: "700" }}>{money(p.total)}</Text>
              </View>
              {p.error && (
                <View style={styles.between}>
                  <Text style={{ color: colors.crit, flex: 1 }}>{t("rejected")} : {p.error}</Text>
                  <Button title={t("remove")} variant="ghost" onPress={async () => { if (session) { await dropPending(session, p.clientRef); load(); } }} />
                </View>
              )}
            </View>
          ))}
          {pending.length > 0 && <Button title={t("syncNow")} onPress={sync} busy={busy} />}
        </Card>
        <Card>
          <View style={styles.between}>
            <Text style={styles.h2}>{t("todaySales")}</Text>
            <Text style={{ fontWeight: "800", fontSize: 18 }}>{sales ? money(total) : "—"}</Text>
          </View>
          {sales?.length === 0 && <Text style={styles.muted}>{t("noSales")}</Text>}
          {sales?.map((s) => (
            <View key={s.id} style={styles.between}>
              <Text style={styles.muted}>{new Date(s.createdAt).toTimeString().slice(0, 5)} · {s.number}</Text>
              <Text style={{ fontWeight: "600", color: s.docType === "CREDIT_NOTE" ? colors.crit : colors.ink }}>{money(s.totalTtc)}</Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
