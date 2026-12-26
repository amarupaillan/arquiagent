"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { DOCUMENT_KINDS, type DocumentKind, type FolderDocument } from "../../lib/folders/types";
import {
  documentGuide,
  documentRefusal,
  documentSaid,
  sizeText,
} from "../../lib/uploads/documents";
import { Panel } from "../menu/parts";
import { ask } from "../plan/request";
import { UploadGuideView } from "../upload-guide";

const KINDS = Object.keys(DOCUMENT_KINDS) as DocumentKind[];

/** Los documentos del proyecto, por clase. Se guardan; la app todavía no los lee. */
export function FolderDocuments({
  folderId,
  documents,
  canEdit,
}: {
  folderId: string;
  documents: readonly FolderDocument[];
  canEdit: boolean;
}) {
  return (
    <Panel title="Documentos">
      <p className="text-ink-soft px-3.5 pb-3">
        Se guardan en el proyecto para tenerlos juntos. La app todavía no los lee.
      </p>
      <div className="grid lg:grid-cols-2">
        {KINDS.map((kind) => (
          <Kind
            key={kind}
            kind={kind}
            folderId={folderId}
            documents={documents.filter((item) => item.kind === kind)}
            canEdit={canEdit}
          />
        ))}
      </div>
    </Panel>
  );
}

interface Told {
  tone: "good" | "bad";
  text: string;
}

function Kind({
  kind,
  folderId,
  documents,
  canEdit,
}: {
  kind: DocumentKind;
  folderId: string;
  documents: readonly FolderDocument[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [going, setGoing] = useState<string | null>(null);
  const [told, setTold] = useState<Told[]>([]);
  const [removed, setRemoved] = useState<FolderDocument | null>(null);
  const { label } = DOCUMENT_KINDS[kind];
  const base = `/api/carpetas/${folderId}/documentos`;

  const upload = async (files: readonly File[]): Promise<void> => {
    setRemoved(null);
    const said: Told[] = [];
    for (const [i, file] of files.entries()) {
      setGoing(files.length > 1 ? `${file.name} (${i + 1} de ${files.length})` : file.name);
      const why = documentRefusal(kind, file);
      if (why) {
        said.push({ tone: "bad", text: `${file.name}: ${why}` });
        continue;
      }
      const form = new FormData();
      form.set("kind", kind);
      form.set("file", file, file.name);
      const reply = await ask<{ document: FolderDocument; already: boolean }>(base, {
        method: "POST",
        body: form,
      });
      if (!reply.ok) said.push({ tone: "bad", text: `${file.name}: ${reply.message}` });
      else if (reply.data.already) {
        const { document } = reply.data;
        said.push({
          tone: "good",
          text: `${file.name}: ya estaba, en «${DOCUMENT_KINDS[document.kind].label}». No lo repetí.`,
        });
      }
    }
    setTold(said);
    setGoing(null);
    router.refresh();
  };

  const change = async (item: FolderDocument, trashed: boolean): Promise<void> => {
    setTold([]);
    const reply = await ask(`${base}/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ trashed }),
    });
    if (!reply.ok) return setTold([{ tone: "bad", text: reply.message }]);
    setRemoved(trashed ? item : null);
    router.refresh();
  };

  return (
    <section
      aria-label={label}
      className="border-line-strong min-w-0 space-y-3 border-t px-3.5 py-4 lg:even:border-l"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-52 flex-1">
          <h3 className="font-semibold">{label}</h3>
          <p className="text-ink-soft text-sm">{documentSaid(kind)}</p>
        </div>
        {canEdit ? (
          <label
            className={`border-line-strong hover:bg-paper-deep has-focus-visible:outline-ring inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-4 font-medium has-focus-visible:outline-3 has-focus-visible:outline-offset-2 ${going ? "pointer-events-none opacity-45" : ""}`}
          >
            Subir
            <span className="sr-only"> a {label}</span>
            <input
              type="file"
              multiple
              // En lo demás no se filtra: Safari deja en gris los DWG y DXF. En las fotos sí, porque así
              // el iPad entrega en JPG las que tiene en HEIC.
              accept={kind === "photo" ? "image/jpeg,image/png,image/webp" : undefined}
              disabled={going !== null}
              className="sr-only"
              onChange={({ target }) => {
                const files = [...(target.files ?? [])];
                target.value = "";
                if (files.length > 0) void upload(files);
              }}
            />
          </label>
        ) : null}
      </div>
      {going ? <p role="status">Subiendo {going}…</p> : null}
      {told.map(({ tone, text }) => (
        <p
          key={text}
          role={tone === "bad" ? "alert" : "status"}
          className={`break-words ${tone === "bad" ? "text-redline" : ""}`}
        >
          {text}
        </p>
      ))}
      {removed ? (
        <p role="status" className="flex flex-wrap items-center gap-x-3">
          <span className="break-all">Quité «{removed.name}».</span>
          <button
            type="button"
            onClick={() => void change(removed, false)}
            className="min-h-11 font-medium underline underline-offset-4"
          >
            Devolverlo
          </button>
        </p>
      ) : null}
      {documents.length > 0 ? (
        <ul>
          {documents.map((item) => (
            <li
              key={item.id}
              className="border-line flex flex-wrap items-center gap-x-3 border-t py-1"
            >
              <a
                href={`${base}/${item.id}`}
                download
                className="inline-flex min-h-11 min-w-0 flex-1 basis-52 items-center font-medium underline underline-offset-4"
              >
                <span className="min-w-0 break-all">{item.name}</span>
              </a>
              <span className="text-ink-soft text-sm">{sizeText(item.bytes)}</span>
              {canEdit ? (
                <button
                  type="button"
                  aria-label={`Quitar ${item.name}`}
                  onClick={() => void change(item, true)}
                  className="text-ink-soft hover:text-ink hover:bg-ink/5 min-h-11 rounded-lg px-2.5 text-sm font-medium"
                >
                  Quitar
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit ? <UploadGuideView guide={documentGuide(kind)} /> : null}
    </section>
  );
}
