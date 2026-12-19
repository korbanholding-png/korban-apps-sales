"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
  /** Montants et quantités : nombre dans Excel, aligné à droite. */
  numeric?: boolean;
  width?: number;
}

/**
 * Exports d'une liste ou d'un rapport : Excel (.xlsx, généré dans le navigateur)
 * et PDF (impression du navigateur, « Enregistrer au format PDF »).
 */
export function ExportBar<T>({ fileName, title, columns, rows }: { fileName: string; title: string; columns: ExportColumn<T>[]; rows: T[] }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  async function excel() {
    setBusy(true);
    try {
      const { default: writeXlsxFile } = await import("write-excel-file/browser");
      const header = columns.map((c) => ({ value: c.header, fontWeight: "bold" as const }));
      const data = rows.map((r) =>
        columns.map((c) => {
          const v = c.value(r);
          if (v === null || v === undefined || v === "") return null;
          return c.numeric ? { type: Number, value: Number(v), format: "#,##0" } : { type: String, value: String(v) };
        }),
      );
      const titleRow = [{ value: title, fontWeight: "bold" as const }];
      await writeXlsxFile([titleRow, [], header, ...data] as never, {
        columns: columns.map((c) => ({ width: c.width ?? (c.numeric ? 14 : 28) })),
        sheet: title.slice(0, 31),
      } as never, { worker: false } as never).toFile(`${fileName}.xlsx`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row no-print" style={{ flex: "none", gap: 8 }}>
      <button onClick={excel} disabled={busy || rows.length === 0} style={{ flex: "none" }}>{t("export.excel")}</button>
      <button onClick={() => window.print()} disabled={rows.length === 0} style={{ flex: "none" }}>{t("export.pdf")}</button>
    </div>
  );
}
