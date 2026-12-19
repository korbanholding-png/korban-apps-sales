"use client";

import { useState, type ReactNode } from "react";

/** Bouton qui ouvre ou ferme un formulaire de saisie. */
export function Toggle({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <section className="card">{children(() => setOpen(false))}</section>
  ) : (
    <div><button className="primary" onClick={() => setOpen(true)}>+ {label}</button></div>
  );
}
