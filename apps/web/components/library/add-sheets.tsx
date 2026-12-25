"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { SheetsAdded } from "../../lib/library/sheet-store";
import { ask } from "../plan/request";
import { ActButton, Notice } from "./parts";

/** Son varias decenas de guardados, y la base puede estar lejos. */
const PATIENCE_MS = 120_000;

/** Pone en la librería las fichas que ya están leídas. `count`: a cuántos equipos les falta algo. */
export function AddSheets({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const add = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    setDone(null);
    const reply = await ask<SheetsAdded>(
      "/api/libreria/proveedores/fichas",
      { method: "POST" },
      PATIENCE_MS,
    );
    setBusy(false);
    // También si se cortó: lo que alcanzó a entrar se ve.
    router.refresh();
    if (!reply.ok) return setProblem(reply.message);
    const { added, completed } = reply.data;
    setDone(
      `${added} agregados${completed > 0 ? ` y ${completed} completados` : ""}. Quedan por confirmar.`,
    );
  };

  return (
    <div className="space-y-2">
      {count > 0 ? (
        <>
          <ActButton look="dark" disabled={busy} onClick={() => void add()}>
            {busy ? "Agregando…" : `Agregar ${count === 1 ? "la ficha" : `las ${count} fichas`}`}
          </ActButton>
          <p className="text-ink-soft text-[0.8125rem]">
            No usa internet ni gasta créditos. Lo que ya está en la librería no se repite.
          </p>
        </>
      ) : null}
      {problem ? (
        <Notice tone="bad" alert>
          {problem}
        </Notice>
      ) : null}
      {done ? <p role="status">{done}</p> : null}
    </div>
  );
}
