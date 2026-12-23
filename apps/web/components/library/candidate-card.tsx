"use client";

import Link from "next/link";
import { useState } from "react";

import type { Candidate } from "../../lib/library/types";
import { ask } from "../plan/request";
import { productPath } from "./library-view";
import { ActButton, buttonLook, Notice, Tags } from "./parts";
import { dimsNote, dimsText, licenseText, priceText, type TagText } from "./say";
import { ProductThumb } from "./thumb";

/** Una opción encontrada. Según lo que falte: permitir el sitio, abrir la página o elegirla. */
export function CandidateCard({
  search,
  option,
  candidate,
  planId,
  onRead,
  onChoose,
}: {
  search: string;
  option: number;
  candidate: Candidate;
  planId: string | null;
  onRead: (read: Candidate) => void;
  onChoose: () => void;
}) {
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { state, saved } = candidate;

  const read = async (): Promise<void> => {
    setReading(true);
    setProblem(null);
    const reply = await ask<{ candidate: Candidate }>(
      `/api/libreria/buscar/${search}/leer`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ option }),
      },
      180_000,
    );
    setReading(false);
    if (reply.ok) onRead(reply.data.candidate);
    else setProblem(reply.message);
  };

  const tags: TagText[] =
    state !== "read"
      ? []
      : [
          candidate.dims
            ? { tone: "plain", text: dimsText(candidate.dims) }
            : candidate.dimsUnclear
              ? { tone: "doubt", text: "Dos medidas distintas" }
              : { tone: "bad", text: "Sin medidas" },
          ...(candidate.price
            ? [{ tone: "plain" as const, text: priceText(candidate.price) }]
            : []),
          ...(candidate.ready ? [{ tone: "blue" as const, text: "Con modelo 3D" }] : []),
          ...(candidate.file && !candidate.ready
            ? [{ tone: "plain" as const, text: `Archivo ${candidate.file.format.toUpperCase()}` }]
            : []),
        ];
  const maker = [candidate.brand, candidate.model].filter(Boolean).join(" ");
  const license = licenseText(candidate.license);

  return (
    <article className="bg-sheet shadow-card grid gap-3 rounded-xl p-3 min-[460px]:grid-cols-[9rem_minmax(0,1fr)]">
      <ProductThumb
        product={{
          id: "",
          category: candidate.category,
          // Pasa por el servidor: el otro sitio no se entera de quién la mira.
          photo: candidate.photo ? `/api/libreria/buscar/${search}/foto/${option}` : null,
        }}
        className="aspect-[4/3] w-full self-start rounded-lg"
      />
      <div className="min-w-0 space-y-2">
        <div>
          <h3 className="leading-snug font-medium break-words">{candidate.title}</h3>
          <p className="text-ink-soft text-[0.8125rem]">
            {maker ? `${maker} · ` : ""}
            <a
              href={candidate.url}
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-4"
            >
              {candidate.site}
            </a>
          </p>
        </div>
        <Tags tags={tags} />
        {state === "read" ? (
          <p className="text-ink-soft text-[0.8125rem] break-words">
            {dimsNote(candidate)}
            {license ? (
              <span className="block">
                {license}
                {candidate.attribution && candidate.license !== "manufacturer"
                  ? ` · Autor: ${candidate.attribution}`
                  : ""}
              </span>
            ) : null}
          </p>
        ) : (
          <p>
            {state === "blocked"
              ? "Todavía no leo esta página: falta que usted permita su sitio."
              : state === "found"
                ? "Falta abrir la página para ver sus medidas y su foto."
                : "No pude leer la página. Puede guardarlo igual, escribiendo las medidas."}
          </p>
        )}
        {problem ? (
          <Notice tone="bad" alert>
            {problem}
          </Notice>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {saved ? (
            <>
              <Link
                href={productPath(saved)}
                className={`${buttonLook("light")} hover:bg-paper-deep`}
              >
                Ver la ficha
              </Link>
              {planId && candidate.dims ? (
                <Link
                  href={`/planos/${planId}?equipo=${encodeURIComponent(saved)}`}
                  className={`${buttonLook("dark")} hover:bg-ink/85`}
                >
                  Poner en el plano
                </Link>
              ) : null}
              <span className="self-center text-[0.8125rem] font-medium text-[#17613a]">
                Ya está en la librería
              </span>
            </>
          ) : (
            <>
              {state === "blocked" || state === "found" ? (
                <ActButton look="dark" disabled={reading} onClick={() => void read()}>
                  {reading
                    ? "Leyendo la página…"
                    : state === "blocked"
                      ? `Permitir ${candidate.site}`
                      : "Ver medidas"}
                </ActButton>
              ) : null}
              {state === "read" || state === "failed" ? (
                <ActButton
                  look={state === "read" ? "dark" : "light"}
                  disabled={reading}
                  onClick={onChoose}
                >
                  Elegir este
                </ActButton>
              ) : null}
              {state === "failed" ? (
                <ActButton look="bare" disabled={reading} onClick={() => void read()}>
                  {reading ? "Leyendo la página…" : "Probar otra vez"}
                </ActButton>
              ) : null}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
