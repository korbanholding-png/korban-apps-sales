import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Scanner } from "@/components/Scanner";
import { Button, Chip, Frieze, styles } from "@/components/ui";
import { money, newClientRef, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cachedCatalog, enqueueSale, findByBarcode, refreshCatalog, syncPending, type Product, type Treasury } from "@/lib/offline";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

interface Line { product: Product; quantity: number }
const METHOD = { CASH: "CASH", BANK: "BANK_TRANSFER", MOBILE_MONEY: "MOBILE_MONEY" } as const;

export default function Caisse() {
  const { t } = useI18n();
  const { session } = useSession();
  const [products, setProducts] = useState<Product[]>([]);
  const [treasury, setTreasury] = useState<Treasury[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [scanning, setScanning] = useState(false);
  const [payWith, setPayWith] = useState<string | null>(null);
  const [received, setReceived] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Articles : copie locale d'abord (vente sans réseau), puis mise à jour si le serveur répond.
  useFocusEffect(useCallback(() => {
    if (!session) return;
    cachedCatalog(session).then((c) => { setProducts(c.products); setTreasury(c.treasury); });
    refreshCatalog(session).then((c) => { setProducts(c.products); setTreasury(c.treasury); }, () => {});
  }, [session]));

  const cash = treasury.find((a) => a.kind === "CASH") ?? treasury[0];
  const account = treasury.find((a) => a.id === payWith) ?? cash;
  const total = useMemo(() => lines.reduce((s, l) => s + Math.round(l.quantity * l.product.salePrice), 0), [lines]);
  const change = received ? Number(received) - total : 0;
  const matches = search.length > 1
    ? products.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()) || p.sku.toLowerCase().includes(search.toLowerCase())).slice(0, 6)
    : [];

  function add(product: Product, quantity = 1) {
    setNotice(null);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product.id === product.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity + quantity } : l));
      return [{ product, quantity }, ...ls];
    });
    setSearch("");
  }

  function onCode(code: string) {
    const hit = findByBarcode(products, code.trim());
    if (hit) add(hit.product, hit.quantity);
    else setNotice({ ok: false, text: `${t("notFound")} : ${code}` });
  }

  function setQty(i: number, q: number) {
    setLines((ls) => (q <= 0 ? ls.filter((_, j) => j !== i) : ls.map((l, j) => (j === i ? { ...l, quantity: q } : l))));
  }

  async function validate() {
    if (!session?.siteId || !account) return;
    setBusy(true);
    const clientRef = newClientRef();
    await enqueueSale(session, {
      clientRef, createdAt: new Date().toISOString(), total,
      body: {
        siteId: session.siteId, docType: "TICKET", clientRef, date: today(),
        lines: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        payments: [{ treasuryAccountId: account.id, method: METHOD[account.kind], amount: total }],
      },
    });
    const r = await syncPending(session);
    setNotice(r.offline ? { ok: true, text: t("saleQueued") } : { ok: true, text: `${t("saleSaved")} · ${money(total)}` });
    setLines([]);
    setReceived("");
    setBusy(false);
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <View style={[styles.pad, { paddingBottom: 8 }]}>
        <View style={styles.between}>
          <Text style={styles.h1}>{t("tab.pos")}</Text>
          <Text style={styles.muted}>{session?.siteName}</Text>
        </View>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder={t("search")}
            placeholderTextColor={colors.muted}
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={() => (findByBarcode(products, search.trim()) ? onCode(search) : matches[0] && add(matches[0]))}
            returnKeyType="done"
          />
          <Button title={t("scan")} onPress={() => setScanning(true)} />
        </View>
        {matches.length > 0 && (
          <View style={[styles.card, { padding: 6, gap: 0 }]}>
            {matches.map((p) => (
              <Pressable key={p.id} onPress={() => add(p)} style={[styles.between, { padding: 12 }]}>
                <Text style={{ fontWeight: "600", color: colors.ink, flex: 1 }}>{p.name}</Text>
                <Text style={styles.muted}>{money(p.salePrice)}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {notice && <Text style={{ color: notice.ok ? colors.ok : colors.crit, fontWeight: "600" }}>{notice.text}</Text>}
      </View>
      <Frieze />
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        data={lines}
        keyExtractor={(l) => l.product.id}
        ListEmptyComponent={<Text style={[styles.muted, { textAlign: "center", marginTop: 24 }]}>{t("emptyCart")}</Text>}
        renderItem={({ item, index }) => (
          <View style={[styles.card, styles.between, { paddingVertical: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: "600", color: colors.ink }}>{item.product.name}</Text>
              <Text style={styles.muted}>{money(item.product.salePrice)}</Text>
            </View>
            <View style={styles.row}>
              <Pressable accessibilityLabel="-" onPress={() => setQty(index, item.quantity - 1)} style={qtyBtn}><Text style={qtyTxt}>−</Text></Pressable>
              <Text style={{ minWidth: 28, textAlign: "center", fontWeight: "700", fontSize: 16 }}>{item.quantity}</Text>
              <Pressable accessibilityLabel="+" onPress={() => setQty(index, item.quantity + 1)} style={qtyBtn}><Text style={qtyTxt}>+</Text></Pressable>
            </View>
            <Text style={{ minWidth: 80, textAlign: "right", fontWeight: "700", color: colors.ink }}>{money(item.quantity * item.product.salePrice)}</Text>
          </View>
        )}
      />
      <View style={[styles.card, { borderRadius: 0, borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 }]}>
        <View style={styles.between}>
          <Text style={styles.label}>{t("total")}</Text>
          <Text style={{ fontSize: 30, fontWeight: "800", color: colors.ink }}>{money(total)}</Text>
        </View>
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          {treasury.map((a) => <Chip key={a.id} label={a.name} active={account?.id === a.id} onPress={() => setPayWith(a.id)} />)}
        </View>
        {account?.kind === "CASH" && (
          <View style={styles.row}>
            <TextInput style={[styles.input, { flex: 1 }]} keyboardType="number-pad" placeholder={t("received")} placeholderTextColor={colors.muted} value={received} onChangeText={(v) => setReceived(v.replace(/\D/g, ""))} />
            {change > 0 && <Text style={{ color: colors.ok, fontWeight: "700" }}>{t("change")} : {money(change)}</Text>}
          </View>
        )}
        <Button title={`${t("validate")} ${total ? money(total) : ""}`} variant="accent" onPress={validate} busy={busy} disabled={lines.length === 0 || !account || (account.kind === "CASH" && !!received && change < 0)} />
      </View>
      <Scanner visible={scanning} onClose={() => setScanning(false)} onScan={(code) => { onCode(code); }} />
    </SafeAreaView>
  );
}

const qtyBtn = { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.line, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: colors.white };
const qtyTxt = { fontSize: 20, fontWeight: "700" as const, color: colors.indigo };
