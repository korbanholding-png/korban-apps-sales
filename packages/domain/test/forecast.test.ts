import { describe, expect, it } from "vitest";
import { forecastReorder } from "../src/forecast.ts";

const steady = Array.from({ length: 60 }, () => 10);

describe("prévision de réapprovisionnement", () => {
  it("propose une commande arrondie au carton quand le stock passe sous le point de commande", () => {
    const f = forecastReorder({ dailySales: steady, onHand: 80, onOrder: 0, leadTimeDays: 7, coverDays: 30, safetyDays: 3, packFactor: 24 });
    expect(f.avgDaily).toBe(10);
    expect(f.safetyStock).toBe(30); // ventes régulières : 3 jours de sécurité
    expect(f.reorderPoint).toBe(100);
    expect(f.status).toBe("ORDER");
    expect(f.daysLeft).toBe(8);
    // Besoin : 10 × 37 + 30 − 80 = 320 → 14 cartons de 24 = 336.
    expect(f.suggestedPacks).toBe(14);
    expect(f.suggested).toBe(336);
  });

  it("tient compte de ce qui est déjà commandé", () => {
    const f = forecastReorder({ dailySales: steady, onHand: 80, onOrder: 336, leadTimeDays: 7, coverDays: 30, safetyDays: 3 });
    expect(f.status).toBe("WATCH");
    expect(f.suggested).toBe(0);
  });

  it("donne plus de poids aux ventes récentes", () => {
    const rising = [...Array.from({ length: 30 }, () => 5), ...Array.from({ length: 30 }, () => 20)];
    const f = forecastReorder({ dailySales: rising, onHand: 1000, onOrder: 0, leadTimeDays: 7, coverDays: 30, safetyDays: 3 });
    expect(f.avgDaily).toBe(15); // (5 + 2 × 20) / 3
    expect(f.status).toBe("OK");
  });

  it("augmente le stock de sécurité quand les ventes sont irrégulières", () => {
    const irregular = Array.from({ length: 60 }, (_, i) => (i % 2 ? 0 : 20));
    const f = forecastReorder({ dailySales: irregular, onHand: 500, onOrder: 0, leadTimeDays: 9, coverDays: 30, safetyDays: 1 });
    expect(f.safetyStock).toBeCloseTo(1.65 * 10 * 3, 3);
  });

  it("signale les ruptures et les articles dormants", () => {
    expect(forecastReorder({ dailySales: steady, onHand: 0, onOrder: 0, leadTimeDays: 7, coverDays: 30, safetyDays: 3 }).status).toBe("STOCKOUT");
    expect(forecastReorder({ dailySales: Array(60).fill(0), onHand: 40, onOrder: 0, leadTimeDays: 7, coverDays: 30, safetyDays: 3 }).status).toBe("DORMANT");
  });
});
