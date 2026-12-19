import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Scanner } from "@/components/Scanner";
import { Button, Card, Chip, Field, Frieze, styles } from "@/components/ui";
import { call } from "@/lib/api";
import { money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cachedCatalog, findByBarcode, type Product } from "@/lib/offline";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

interface Level { productId: string; quantity: string; value: number; lot: { lotNumber: string; expiryDate: string | null } | null }

/** Consultation du stock du point de vente, réception et inventaire par scan. */
export default function Stock() {
  const { t } = useI18n();
  const { session } = useSession();
  const [products, setProducts] = useState<Product[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Product | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session?.siteId) return;
    cachedCatalog(session).then((c) => setProducts(c.products));
    call<Level[]>(session, `/stock/levels?siteId=${session.siteId}`).then(setLevels, (e: Error) => setError(e.message));
  }, [session]);
  useFocusEffect(load);

  const qtyOf = (id: string) => levels.filter((l) => l.productId === id).reduce((s, l) => s + Number(l.quantity), 0);
  const list = search.length > 1
    ? products.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()) || p.sku.toLowerCase().includes(search.toLowerCase()) || p.barcode === search)
    : products;

  if (selected && session) {
    return <Movement product={selected} levels={levels.filter((l) => l.productId === selected.id)} onDone={() => { setSelected(null); load(); }} />;
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <View style={[styles.pad, { paddingBottom: 8 }]}>
        <View style={styles.between}>
          <Text style={styles.h1}>{t("stockOf")}</Text>
          <Text style={styles.muted}>{session?.siteName}</Text>
        </View>
        <View style={styles.row}>
          <TextInput style={[styles.input, { flex: 1 }]} placeholder={t("search")} placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} />
          <Button title={t("scan")} onPress={() => setScanning(true)} />
        </View>
        {error && <Text style={{ color: colors.crit }}>{error}</Text>}
      </View>
      <Frieze />
      <FlatList
        contentContainerStyle={{ padding: 16, gap: 8 }}
        data={list}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => (
          <Pressable onPress={() => setSelected(item)} style={[styles.card, styles.between, { paddingVertical: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: "600", color: colors.ink }}>{item.name}</Text>
              <Text style={styles.muted}>{item.sku}</Text>
            </View>
            <Text style={{ fontSize: 18, fontWeight: "700", color: qtyOf(item.id) > 0 ? colors.ink : colors.crit }}>{qtyOf(item.id)}</Text>
          </Pressable>
        )}
      />
      <Scanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onScan={(code) => {
          const hit = findByBarcode(products, code);
          setScanning(false);
          if (hit) setSelected(hit.product);
          else setError(`${t("notFound")} : ${code}`);
        }}
      />
    </SafeAreaView>
  );
}

function Movement({ product, levels, onDone }: { product: Product; levels: Level[]; onDone: () => void }) {
  const { t } = useI18n();
  const { session } = useSession();
  const [mode, setMode] = useState<"RECEIPT" | "COUNT">("COUNT");
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState(String(product.purchasePrice ?? ""));
  const [lot, setLot] = useState("");
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = levels.filter((l) => !lot || l.lot?.lotNumber === lot).reduce((s, l) => s + Number(l.quantity), 0);

  async function save() {
    if (!session?.siteId) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "RECEIPT") {
        await call(session, "/stock/movements", {
          type: "RECEIPT", siteId: session.siteId, productId: product.id, quantity: Number(quantity), unitCost: Number(unitCost),
          lotNumber: lot || undefined, expiryDate: expiry || undefined,
        });
      } else {
        // Inventaire : on enregistre l'écart entre la quantité comptée et le stock théorique.
        const diff = Number(quantity) - current;
        if (diff !== 0) {
          await call(session, "/stock/movements", {
            type: "ADJUSTMENT", siteId: session.siteId, productId: product.id, quantity: diff,
            lotNumber: lot || undefined, reason: t("inventoryReason"),
          });
        }
      }
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.pad}>
        <Text style={styles.h1}>{product.name}</Text>
        <Text style={styles.muted}>{product.sku} · {money(product.salePrice)}</Text>
        <Card>
          <Text style={styles.label}>{t("inStock")}</Text>
          {levels.length === 0 && <Text style={{ fontSize: 22, fontWeight: "700" }}>0</Text>}
          {levels.map((l, i) => (
            <View key={i} style={styles.between}>
              <Text style={styles.muted}>{l.lot ? `${t("lot")} ${l.lot.lotNumber}${l.lot.expiryDate ? ` · ${l.lot.expiryDate.slice(0, 10)}` : ""}` : "—"}</Text>
              <Text style={{ fontSize: 18, fontWeight: "700" }}>{Number(l.quantity)}</Text>
            </View>
          ))}
        </Card>
        <View style={styles.row}>
          <Chip label={t("count")} active={mode === "COUNT"} onPress={() => setMode("COUNT")} />
          <Chip label={t("receive")} active={mode === "RECEIPT"} onPress={() => setMode("RECEIPT")} />
        </View>
        <Card>
          <Field label={mode === "COUNT" ? t("counted") : t("quantity")} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
          {mode === "RECEIPT" && <Field label={t("unitCost")} value={unitCost} onChangeText={(v) => setUnitCost(v.replace(/\D/g, ""))} keyboardType="number-pad" />}
          {product.trackLots && <Field label={t("lot")} value={lot} onChangeText={setLot} autoCapitalize="characters" />}
          {product.trackLots && mode === "RECEIPT" && <Field label={t("expiry")} value={expiry} onChangeText={setExpiry} placeholder="2027-06-30" />}
          {error && <Text style={{ color: colors.crit }}>{error}</Text>}
          <Button title={t("save")} onPress={save} busy={busy} disabled={!quantity || (mode === "RECEIPT" && !unitCost)} />
          <Button title={t("close")} variant="ghost" onPress={onDone} />
        </Card>
      </View>
    </SafeAreaView>
  );
}
