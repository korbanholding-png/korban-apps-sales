import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { I18nManager, Platform } from "react-native";

export type Locale = "fr" | "en" | "ar";
export const LOCALES: Array<{ code: Locale; label: string }> = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
];

const fr = {
  tagline: "Stock, ventes et comptabilité, au même endroit",
  email: "E-mail",
  password: "Mot de passe",
  server: "Adresse du serveur",
  login: "Se connecter",
  chooseCompany: "Choisissez l'entreprise",
  chooseSite: "Choisissez le point de vente",
  "tab.pos": "Caisse",
  "tab.stock": "Stock",
  "tab.sales": "Ventes",
  "tab.settings": "Réglages",
  scan: "Scanner",
  search: "Rechercher un article",
  cart: "Panier",
  emptyCart: "Scannez ou cherchez un article pour commencer.",
  total: "Total TTC",
  paidWith: "Payé par",
  received: "Montant reçu",
  change: "Monnaie à rendre",
  validate: "Encaisser",
  saleSaved: "Vente enregistrée",
  saleQueued: "Vente gardée sur le téléphone, elle partira dès le retour du réseau",
  notFound: "Article introuvable",
  cameraDenied: "Autorisez l'appareil photo pour scanner les codes-barres.",
  allowCamera: "Autoriser",
  close: "Fermer",
  pending: "En attente d'envoi",
  pendingNone: "Toutes les ventes sont envoyées.",
  syncNow: "Envoyer maintenant",
  rejected: "Refusée par le serveur",
  remove: "Retirer",
  online: "En ligne",
  offline: "Hors ligne",
  todaySales: "Ventes du jour",
  stockOf: "Stock",
  receive: "Réception",
  count: "Inventaire",
  quantity: "Quantité",
  unitCost: "Coût unitaire",
  lot: "Lot",
  expiry: "Péremption (AAAA-MM-JJ)",
  counted: "Quantité comptée",
  inStock: "En stock",
  save: "Enregistrer",
  saved: "Enregistré",
  reason: "Motif",
  inventoryReason: "Inventaire",
  language: "Langue",
  site: "Point de vente",
  logout: "Se déconnecter",
  refreshCatalog: "Mettre à jour les articles",
  catalogUpdated: "Articles à jour",
  restartForRtl: "Fermez puis rouvrez l'application pour passer en écriture de droite à gauche.",
  noSales: "Aucune vente aujourd'hui.",
} as const;

export type Key = keyof typeof fr;

const en: Record<Key, string> = {
  tagline: "Stock, sales and accounting in one place",
  email: "Email",
  password: "Password",
  server: "Server address",
  login: "Sign in",
  chooseCompany: "Choose the business",
  chooseSite: "Choose the point of sale",
  "tab.pos": "Till",
  "tab.stock": "Stock",
  "tab.sales": "Sales",
  "tab.settings": "Settings",
  scan: "Scan",
  search: "Search an item",
  cart: "Cart",
  emptyCart: "Scan or search an item to start.",
  total: "Total incl. VAT",
  paidWith: "Paid with",
  received: "Amount received",
  change: "Change due",
  validate: "Take payment",
  saleSaved: "Sale recorded",
  saleQueued: "Sale kept on the phone, it will be sent when the network is back",
  notFound: "Item not found",
  cameraDenied: "Allow the camera to scan barcodes.",
  allowCamera: "Allow",
  close: "Close",
  pending: "Waiting to be sent",
  pendingNone: "All sales have been sent.",
  syncNow: "Send now",
  rejected: "Rejected by the server",
  remove: "Remove",
  online: "Online",
  offline: "Offline",
  todaySales: "Today's sales",
  stockOf: "Stock",
  receive: "Receipt",
  count: "Stock count",
  quantity: "Quantity",
  unitCost: "Unit cost",
  lot: "Batch",
  expiry: "Expiry (YYYY-MM-DD)",
  counted: "Counted quantity",
  inStock: "In stock",
  save: "Save",
  saved: "Saved",
  reason: "Reason",
  inventoryReason: "Stock count",
  language: "Language",
  site: "Point of sale",
  logout: "Sign out",
  refreshCatalog: "Update items",
  catalogUpdated: "Items up to date",
  restartForRtl: "Close and reopen the app to switch text direction.",
  noSales: "No sales today.",
};

const ar: Record<Key, string> = {
  tagline: "المخزون والمبيعات والمحاسبة في مكان واحد",
  email: "البريد الإلكتروني",
  password: "كلمة المرور",
  server: "عنوان الخادم",
  login: "دخول",
  chooseCompany: "اختر المؤسسة",
  chooseSite: "اختر نقطة البيع",
  "tab.pos": "الصندوق",
  "tab.stock": "المخزون",
  "tab.sales": "المبيعات",
  "tab.settings": "الإعدادات",
  scan: "مسح",
  search: "ابحث عن صنف",
  cart: "السلة",
  emptyCart: "امسح أو ابحث عن صنف للبدء.",
  total: "المجموع شامل الضريبة",
  paidWith: "طريقة الدفع",
  received: "المبلغ المستلم",
  change: "الباقي للزبون",
  validate: "تحصيل",
  saleSaved: "تم تسجيل البيع",
  saleQueued: "تم حفظ البيع على الهاتف، وسيُرسل عند عودة الشبكة",
  notFound: "الصنف غير موجود",
  cameraDenied: "اسمح باستخدام الكاميرا لمسح الرموز الشريطية.",
  allowCamera: "السماح",
  close: "إغلاق",
  pending: "في انتظار الإرسال",
  pendingNone: "تم إرسال جميع المبيعات.",
  syncNow: "أرسل الآن",
  rejected: "رفضها الخادم",
  remove: "حذف",
  online: "متصل",
  offline: "غير متصل",
  todaySales: "مبيعات اليوم",
  stockOf: "المخزون",
  receive: "استلام",
  count: "جرد",
  quantity: "الكمية",
  unitCost: "تكلفة الوحدة",
  lot: "الدفعة",
  expiry: "انتهاء الصلاحية (YYYY-MM-DD)",
  counted: "الكمية المعدودة",
  inStock: "في المخزون",
  save: "حفظ",
  saved: "تم الحفظ",
  reason: "السبب",
  inventoryReason: "جرد",
  language: "اللغة",
  site: "نقطة البيع",
  logout: "تسجيل الخروج",
  refreshCatalog: "تحديث الأصناف",
  catalogUpdated: "الأصناف محدثة",
  restartForRtl: "أغلق التطبيق ثم أعد فتحه لتغيير اتجاه الكتابة.",
  noSales: "لا مبيعات اليوم.",
};

const dictionaries: Record<Locale, Record<Key, string>> = { fr, en, ar };

interface I18n {
  locale: Locale;
  /** Renvoie true si l'application doit être relancée pour changer de sens d'écriture. */
  setLocale: (l: Locale) => Promise<boolean>;
  t: (k: Key) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setState] = useState<Locale>("fr");
  useEffect(() => {
    AsyncStorage.getItem("korban.locale").then((l) => {
      if (l === "fr" || l === "en" || l === "ar") setState(l);
    });
  }, []);
  useEffect(() => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
      document.documentElement.lang = locale;
    }
  }, [locale]);
  const setLocale = useCallback(async (l: Locale) => {
    await AsyncStorage.setItem("korban.locale", l);
    setState(l);
    const rtl = l === "ar";
    if (Platform.OS !== "web" && I18nManager.isRTL !== rtl) {
      I18nManager.allowRTL(rtl);
      I18nManager.forceRTL(rtl);
      return true;
    }
    return false;
  }, []);
  const t = useCallback((k: Key) => dictionaries[locale][k] ?? fr[k], [locale]);
  return <Ctx.Provider value={{ locale, setLocale, t }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n hors du I18nProvider");
  return v;
}
