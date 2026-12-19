import { describe, expect, it } from "vitest";
import { averageUnitCost, EMPTY_POSITION, issue, receive } from "../src/index.ts";

describe("CMUP", () => {
  it("recalcule le coût moyen après chaque entrée", () => {
    let p = receive(EMPTY_POSITION, 100, 300);
    p = receive(p, 50, 360);
    expect(p).toEqual({ quantity: 150, value: 48000 });
    expect(averageUnitCost(p)).toBe(320);
    const out = issue(p, 30);
    expect(out.cost).toBe(9600);
    expect(out.position).toEqual({ quantity: 120, value: 38400 });
  });

  it("solde toute la valeur à la sortie de la dernière unité", () => {
    let p = receive(EMPTY_POSITION, 3, 100);
    p = receive(p, 1, 101); // 401 / 4 = 100,25
    const a = issue(p, 1);
    const b = issue(a.position, 3);
    expect(a.cost + b.cost).toBe(401);
    expect(b.position).toEqual({ quantity: 0, value: 0 });
  });

  it("refuse une sortie supérieure au stock sauf autorisation", () => {
    const p = receive(EMPTY_POSITION, 2, 500);
    expect(() => issue(p, 3)).toThrow(/insuffisant/);
    expect(issue(p, 3, { allowNegative: true }).position.quantity).toBe(-1);
  });
});
