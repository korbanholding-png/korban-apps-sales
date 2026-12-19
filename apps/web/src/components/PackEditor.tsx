"use client";

import { useI18n } from "@/lib/i18n";
import { UNITS, unitLabel } from "@/lib/units";

export interface DraftPack { unit: string; factor: string; barcode: string; purchasePrice: string; salePrice: string }

export const emptyPack = (): DraftPack => ({ unit: "", factor: "", barcode: "", purchasePrice: "", salePrice: "" });

/** Liste des unités proposées ; la saisie reste libre (« régime », « tas »…). */
export function UnitList() {
  const { locale } = useI18n();
  return (
    <datalist id="korban-units">
      {UNITS.map((u) => <option key={u.fr} value={u.fr}>{locale === "fr" ? undefined : unitLabel(u.fr, locale)}</option>)}
    </datalist>
  );
}

export function toPayload(packs: DraftPack[]) {
  return packs
    .filter((p) => p.unit.trim() && Number(p.factor) > 0)
    .map((p) => ({
      unit: p.unit.trim(),
      factor: Number(p.factor),
      barcode: p.barcode.trim() || undefined,
      purchasePrice: p.purchasePrice === "" ? undefined : Number(p.purchasePrice),
      salePrice: p.salePrice === "" ? undefined : Number(p.salePrice),
    }));
}

/** Unité de stock et conditionnements (1 carton = 15 gobelets, 1 sac = 25 kg…). */
export function PackEditor({
  baseUnit, onBaseUnit, baseUnitLocked, packs, onPacks,
}: {
  baseUnit: string;
  onBaseUnit: (u: string) => void;
  baseUnitLocked?: boolean;
  packs: DraftPack[];
  onPacks: (p: DraftPack[]) => void;
}) {
  const { t, locale } = useI18n();
  const set = (i: number, patch: Partial<DraftPack>) => onPacks(packs.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <UnitList />
      <div className="row">
        <label>{t("prod.baseUnit")}
          <input list="korban-units" value={baseUnit} required disabled={baseUnitLocked} onChange={(e) => onBaseUnit(e.target.value)} />
          <span className="muted" style={{ fontSize: 12 }}>{t("prod.baseUnitHint")}</span>
        </label>
      </div>
      <div>
        <strong>{t("prod.packs")}</strong> <span className="muted" style={{ fontSize: 13 }}>{t("prod.packHint")}</span>
      </div>
      {packs.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>{t("prod.packUnit")}</th><th className="end">{t("prod.packFactor")}</th><th>{t("prod.barcode")}</th>
              <th className="end">{t("prod.packPurchase")}</th><th className="end">{t("prod.packSale")}</th><th />
            </tr>
          </thead>
          <tbody>
            {packs.map((p, i) => (
              <tr key={i}>
                <td><input list="korban-units" value={p.unit} required placeholder="carton" onChange={(e) => set(i, { unit: e.target.value })} style={{ width: 140 }} /></td>
                <td className="end">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <input type="number" min={0.001} step="any" required value={p.factor} onChange={(e) => set(i, { factor: e.target.value })} style={{ width: 90, textAlign: "end" }} />
                    <span className="muted">{baseUnit ? unitLabel(baseUnit, locale) : ""}</span>
                  </span>
                </td>
                <td><input inputMode="numeric" value={p.barcode} onChange={(e) => set(i, { barcode: e.target.value })} style={{ width: 150 }} /></td>
                <td className="end"><input type="number" min={0} step={1} value={p.purchasePrice} onChange={(e) => set(i, { purchasePrice: e.target.value })} style={{ width: 120, textAlign: "end" }} /></td>
                <td className="end"><input type="number" min={0} step={1} value={p.salePrice} onChange={(e) => set(i, { salePrice: e.target.value })} style={{ width: 120, textAlign: "end" }} /></td>
                <td className="end"><button type="button" aria-label={t("common.remove")} onClick={() => onPacks(packs.filter((_, j) => j !== i))} style={{ minHeight: 34, padding: "4px 10px" }}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div><button type="button" onClick={() => onPacks([...packs, emptyPack()])}>+ {t("prod.addPack")}</button></div>
    </div>
  );
}
