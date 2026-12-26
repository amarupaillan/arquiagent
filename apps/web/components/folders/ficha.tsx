"use client";

import { useState } from "react";

import type { Folder } from "../../lib/folders/types";
import { Panel } from "../menu/parts";
import { FichaForm } from "./ficha-form";

/** La ficha del proyecto: se lee, y se corrige en el mismo lugar. */
export function Ficha({ folder, canEdit }: { folder: Folder; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <Panel
      title="Ficha"
      action={
        canEdit && !editing ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="hover:bg-ink/5 min-h-11 rounded-lg px-2.5 text-sm font-medium"
          >
            Cambiar
          </button>
        ) : null
      }
    >
      <div className="px-3.5 pb-4">
        {editing ? (
          <FichaForm folder={folder} onDone={() => setEditing(false)} />
        ) : (
          <dl className="space-y-3">
            {[
              ["De qué se trata", folder.about],
              ["Dónde queda", folder.location],
              ["Tipo", "Cocina"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-ink-soft text-sm">{label}</dt>
                <dd className="break-words whitespace-pre-line">{value ?? "Sin escribir"}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </Panel>
  );
}
