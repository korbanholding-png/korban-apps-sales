import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Field, Frieze, styles } from "@/components/ui";
import { defaultApiUrl, request } from "@/lib/api";
import { LOCALES, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

interface Company { id: string; name: string; role: string }
interface LoginResult { token: string; user: { fullName: string }; companies: Company[] }

export default function Connexion() {
  const { t, locale, setLocale } = useI18n();
  const { setSession } = useSession();
  const [apiUrl, setApiUrl] = useState(defaultApiUrl);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<LoginResult | null>(null);

  async function login() {
    setBusy(true);
    setError(null);
    try {
      const r = await request<LoginResult>(apiUrl, "/auth/login", { body: { email, password } });
      if (r.companies.length === 1) await open(r, r.companies[0]);
      else setPending(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function open(r: LoginResult, c: Company) {
    await setSession({ apiUrl, token: r.token, fullName: r.user.fullName, companyId: c.id, companyName: c.name });
    router.replace("/point-de-vente");
  }

  return (
    <View style={styles.screen}>
      <SafeAreaView edges={["top"]} style={{ backgroundColor: colors.indigo }}>
        <View style={{ padding: 24, gap: 8 }}>
          <Text style={{ color: colors.white, fontSize: 30, fontWeight: "700" }}>Korban</Text>
          <Text style={{ color: colors.white, opacity: 0.85, fontSize: 16 }}>{t("tagline")}</Text>
        </View>
      </SafeAreaView>
      <Frieze />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
          <View style={styles.row}>
            {LOCALES.map((l) => (
              <Pressable key={l.code} onPress={() => setLocale(l.code)}>
                <Text style={{ fontWeight: locale === l.code ? "700" : "400", color: locale === l.code ? colors.indigo : colors.muted }}>{l.label}</Text>
              </Pressable>
            ))}
          </View>
          {pending ? (
            <Card>
              <Text style={styles.h2}>{t("chooseCompany")}</Text>
              {pending.companies.map((c) => <Button key={c.id} title={c.name} variant="ghost" onPress={() => open(pending, c)} />)}
            </Card>
          ) : (
            <Card>
              <Field label={t("email")} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
              <Field label={t("password")} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
              <Field label={t("server")} value={apiUrl} onChangeText={setApiUrl} autoCapitalize="none" keyboardType="url" />
              {error && <Text style={{ color: colors.crit, fontWeight: "500" }}>{error}</Text>}
              <Button title={t("login")} onPress={login} busy={busy} disabled={!email || !password} />
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
