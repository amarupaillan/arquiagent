"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useId, useState } from "react";

import type { SearchResult } from "../../lib/library/store";
import type { Supplier } from "../../lib/library/suppliers";
import type { Quote } from "../../lib/library/quote";
import type { Told } from "../../lib/library/tell";
import type { Candidate, Product } from "../../lib/library/types";
import { UNEXPECTED } from "../../lib/unexpected";
import { SEARCH_PHOTO } from "../../lib/uploads/guides";
import { MenuIcon } from "../menu/icons";
import { PHOTO_ACCEPT, type PreparedPhoto } from "../plan/photo";
import { ask, messageForm } from "../plan/request";
import { usePhoto } from "../plan/use-photo";
import { TalkButton } from "../plan/voice/talk-button";
import { CandidateCard } from "./candidate-card";
import { ActButton, buttonLook, FIELD, Notice, Tags } from "./parts";
import { PriceBox } from "./price-box";
import { SaveDialog } from "./save-dialog";
import { internetNotice, NOT_CONNECTED, supplierLines } from "./say";
import { SupplierPanel, UnsureSupplier } from "./suppliers";

/** Una búsqueda en varias empresas abre muchas páginas y espera turno: pasa del minuto. */
const FIND_PATIENCE_MS = 240_000;

type Where = "suppliers" | "internet";

/** Lo último que se pidió, con lo que se encontró. */
interface Round {
  said: string;
  /** Se pidió con una foto. */
  photo: boolean;
  added: Supplier[];
  full: Supplier[];
  unsure: Told["unsure"];
  searches: SearchResult[];
}

/** Ir a ver una ficha y volver no puede botar una búsqueda que costó. Dura lo que dura la página. */
interface Outcome {
  /** null: no resultó, y se sigue viendo lo que había. */
  round: Round | null;
  problem: string | null;
  /** Sus empresas, si lo que dijo las cambió. */
  suppliers?: Supplier[];
}
const memory: {
  /** Con qué se abrió el buscador: lo que se pidió desde la librería es otra búsqueda. */
  first: string;
  round: Round | null;
  /** Sigue en camino aunque se salga de la página: al volver se espera, no se paga de nuevo. */
  running: Promise<Outcome> | null;
} = { first: "", round: null, running: null };

const remember = (round: Round | null): void => {
  memory.round = round;
};
function launch(first: string, job: () => Promise<Outcome>): void {
  memory.first = first;
  memory.running = job()
    .catch((): Outcome => ({ round: null, problem: UNEXPECTED }))
    .then((outcome) => {
      memory.running = null;
      if (outcome.round) memory.round = outcome.round;
      return outcome;
    });
}

interface FinderProps {
  /** false: falta la clave de Firecrawl en el servidor. */
  connected: boolean;
  suppliers: Supplier[];
  suggested: Supplier[];
  /** Lo que se escribió en la librería y no estaba. */
  first: string;
  /** Plano desde el que se vino a buscar. */
  planId: string | null;
}

/** El buscador: por nombre, hablando o con una foto. Nada queda guardado hasta que se elige. */
export function Finder({ connected, first, planId, ...lists }: FinderProps) {
  const [suppliers, setSuppliers] = useState(lists.suppliers);
  const [suggested, setSuggested] = useState(lists.suggested);
  const [where, setWhere] = useState<Where>("suppliers");
  const [text, setText] = useState(first);
  const { photo, preparing, problem: photoProblem, choose, clear } = usePhoto();
  const [round, setRound] = useState<Round | null>(() =>
    first === "" || memory.first === first ? memory.round : null,
  );
  const [busy, setBusy] = useState(() => memory.running !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState<{ search: string; option: number } | null>(null);
  const fieldId = useId();

  // Sin empresas, o sin la clave para entrar a sus sitios, buscar solo en ellas no encuentra nada.
  const canNarrow = connected && suppliers.length > 0;
  const place: Where = canNarrow ? where : "internet";

  const keep = (next: Round | null): void => {
    remember(next);
    setRound(next);
  };
  const update = (change: (round: Round) => Round): void =>
    keep(memory.round && change(memory.round));
  const setCandidate = (
    search: string,
    option: number,
    change: (candidate: Candidate) => Candidate,
  ): void =>
    update((now) => ({
      ...now,
      searches: now.searches.map((item) =>
        item.id === search
          ? { ...item, candidates: item.candidates.map((c, i) => (i === option ? change(c) : c)) }
          : item,
      ),
    }));

  const show = useEffectEvent((outcome: Outcome): void => {
    setBusy(false);
    setProblem(outcome.problem);
    if (outcome.round) setRound(outcome.round);
    const { suppliers: listed } = outcome;
    if (!listed) return;
    setSuppliers(listed);
    setSuggested((now) => now.filter((item) => !listed.some((on) => on.site === item.site)));
  });
  // Quien vuelve a mitad de una búsqueda la encuentra andando.
  useEffect(() => {
    let gone = false;
    void memory.running?.then((outcome) => {
      if (!gone) show(outcome);
    });
    return () => {
      gone = true;
    };
  }, [busy]);
  /** Una a la vez, también si la pidió la página anterior. */
  const start = (job: () => Promise<Outcome>): void => {
    if (memory.running) return;
    setProblem(null);
    launch(first, job);
    setBusy(true);
  };

  const find = (said: string, image: PreparedPhoto | null, at: Where): void => {
    if (busy || memory.running || (said.trim() === "" && image === null)) return;
    keep(null);
    start(() => (image ? byPhoto(said.trim(), image, at) : byWords(said.trim(), at)));
  };
  /** Lo mismo, pero sin quedarse en sus empresas. */
  const widen = (search: SearchResult): void =>
    start(async () => {
      const reply = await searchFor(messageForm({ said: search.query.slice(0, 200), photo: null }));
      if (!reply.ok) return { round: null, problem: reply.message };
      const now = memory.round;
      if (!now) return { round: null, problem: null };
      const searches = now.searches.map((item) => (item.id === search.id ? reply.data : item));
      return { round: { ...now, searches }, problem: null };
    });

  /** Con una foto el precio ya viene en la búsqueda. */
  const price = (search: SearchResult): void =>
    start(async () => {
      const reply = await ask<{ quote: Quote }>(
        `/api/libreria/buscar/${search.id}/precio`,
        { method: "POST" },
        FIND_PATIENCE_MS,
      );
      const now = memory.round;
      if (!reply.ok) return { round: null, problem: reply.message };
      if (!now) return { round: null, problem: null };
      const { quote } = reply.data;
      const searches = now.searches.map((item) =>
        item.id === search.id ? { ...item, quote } : item,
      );
      return { round: { ...now, searches }, problem: null };
    });

  const listed = (added: Supplier): void => {
    setSuppliers((now) =>
      [...now.filter((item) => item.site !== added.site), added].sort((a, b) =>
        a.name.localeCompare(b.name, "es"),
      ),
    );
    setSuggested((now) => now.filter((item) => item.site !== added.site));
  };
  const chosen = saving && round?.searches.find((item) => item.id === saving.search);
  const candidate = saving && chosen ? (chosen.candidates[saving.option] ?? null) : null;
  const ready = !busy && !preparing && (text.trim() !== "" || photo !== null);

  return (
    <div className="space-y-3.5">
      {connected ? null : (
        <Notice tone="doubt" title={NOT_CONNECTED.title}>
          <p>{NOT_CONNECTED.text}</p>
          <p className="mt-1">{NOT_CONNECTED.meanwhile}</p>
        </Notice>
      )}

      <form
        className="bg-sheet shadow-card relative z-10 space-y-2.5 rounded-xl p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) find(text, photo, place);
        }}
      >
        <label htmlFor={fieldId} className="block font-medium">
          ¿Qué equipo necesita?
        </label>
        {photo ? (
          <div className="flex items-center gap-3">
            <Image
              src={photo.url}
              alt="Foto del equipo que busca"
              unoptimized
              width={160}
              height={120}
              className="border-line h-24 w-auto rounded-lg border object-contain"
            />
            <ActButton
              icon="close"
              onClick={() => {
                URL.revokeObjectURL(photo.url);
                clear();
              }}
            >
              Quitar la foto
            </ActButton>
          </div>
        ) : null}
        {preparing ? <p role="status">Preparando la foto…</p> : null}
        {photoProblem ? (
          <p role="alert" className="text-redline">
            {photoProblem}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={fieldId}
            value={text}
            maxLength={photo ? 200 : 600}
            onChange={(event) => setText(event.target.value)}
            placeholder={photo ? "Algo más, si quiere" : "Ej.: horno combi 10 bandejas"}
            autoComplete="off"
            enterKeyHint="search"
            className={`${FIELD} min-w-52 flex-1`}
          />
          <label
            className={`${buttonLook("light")} has-focus-visible:outline-ring hover:bg-paper-deep cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-offset-2`}
          >
            <MenuIcon name="camera" />
            {photo ? "Otra foto" : "Con una foto"}
            <input
              type="file"
              accept={PHOTO_ACCEPT}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void choose(file);
              }}
            />
          </label>
          <TalkButton
            below
            disabled={busy}
            {...(planId ? { projectId: planId } : {})}
            onText={(said) => {
              setText(said);
              find(said, photo, place);
            }}
          />
          <ActButton type="submit" look="dark" icon="search" disabled={!ready}>
            Buscar
          </ActButton>
        </div>
        <p className="text-ink-soft text-sm">{SEARCH_PHOTO}</p>
        {canNarrow ? (
          <div role="group" aria-label="Dónde buscar" className="flex flex-wrap gap-1.5">
            {(
              [
                ["suppliers", "Solo en sus empresas"],
                ["internet", "En todo internet"],
              ] as const
            ).map(([value, name]) => (
              <button
                key={value}
                type="button"
                aria-pressed={place === value}
                onClick={() => setWhere(value)}
                className={`min-h-11 rounded-lg px-3 font-medium ${
                  place === value ? "bg-ink/9" : "text-ink-soft hover:bg-ink/5"
                }`}
              >
                {name}
              </button>
            ))}
          </div>
        ) : null}
      </form>

      <SupplierPanel
        suppliers={suppliers}
        suggested={suggested}
        onAdded={listed}
        onRemoved={(gone) => {
          setSuppliers((now) => now.filter((item) => item.site !== gone.site));
        }}
      />

      {problem ? (
        <Notice tone="bad" alert>
          {problem}
        </Notice>
      ) : null}
      {busy ? <Searching /> : null}
      {round ? (
        <div className="space-y-3.5">
          {round.added.length > 0 ? (
            <Notice tone="good">
              Anoté {round.added.map((item) => item.name).join(", ")} en sus empresas.
            </Notice>
          ) : null}
          {round.full.length > 0 ? (
            <Notice tone="doubt">
              No cupieron {round.full.map((item) => item.name).join(", ")}: quite una empresa y
              agréguelas de nuevo.
            </Notice>
          ) : null}
          {round.unsure.map((item) => (
            <UnsureSupplier
              key={item.name}
              unsure={item}
              onAdded={(added) => {
                listed(added);
                update((now) => ({
                  ...now,
                  added: [...now.added, added],
                  unsure: now.unsure.filter((other) => other.name !== item.name),
                }));
              }}
            />
          ))}
          {round.searches.length === 0 && !busy && round.unsure.length === 0 ? (
            round.photo || round.added.length === 0 ? null : (
              <p className="text-ink-soft">Ahora diga qué equipo busco en ellas.</p>
            )
          ) : null}
          {round.searches.map((search) => (
            <Results
              key={search.id}
              search={search}
              fromPhoto={round.photo}
              busy={busy}
              connected={connected}
              planId={planId}
              onWiden={() => widen(search)}
              onPrice={() => price(search)}
              onRead={(option, read) => setCandidate(search.id, option, () => read)}
              onChoose={(option) => setSaving({ search: search.id, option })}
            />
          ))}
        </div>
      ) : null}

      {saving && candidate ? (
        <SaveDialog
          key={`${saving.search} ${saving.option}`}
          search={saving.search}
          option={saving.option}
          candidate={candidate}
          planId={planId}
          onSaved={(product: Product) =>
            setCandidate(saving.search, saving.option, (now) => ({
              ...now,
              saved: product.id,
              dims: product.dims,
            }))
          }
          onClose={() => setSaving(null)}
        />
      ) : null}
    </div>
  );
}

const searchFor = (body: FormData) =>
  ask<SearchResult>("/api/libreria/buscar", { method: "POST", body }, FIND_PATIENCE_MS);

async function byPhoto(said: string, image: PreparedPhoto, at: Where): Promise<Outcome> {
  const form = messageForm({ said, photo: image.blob });
  if (at === "suppliers") form.set("where", at);
  const reply = await searchFor(form);
  if (!reply.ok) return { round: null, problem: reply.message };
  const searches = [reply.data];
  return {
    round: { said, photo: true, added: [], full: [], unsure: [], searches },
    problem: null,
  };
}

async function byWords(said: string, at: Where): Promise<Outcome> {
  const reply = await ask<Told>(
    "/api/libreria/decir",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ said, where: at }),
    },
    FIND_PATIENCE_MS,
  );
  if (!reply.ok) return { round: null, problem: reply.message };
  const { suppliers, added, full, unsure, searches } = reply.data;
  return {
    round: { said, photo: false, added, full, unsure, searches },
    problem: null,
    suppliers,
  };
}

function Results({
  search,
  fromPhoto,
  busy,
  connected,
  planId,
  onWiden,
  onPrice,
  onRead,
  onChoose,
}: {
  search: SearchResult;
  fromPhoto: boolean;
  busy: boolean;
  connected: boolean;
  planId: string | null;
  onWiden: () => void;
  onPrice: () => void;
  onRead: (option: number, read: Candidate) => void;
  onChoose: (option: number) => void;
}) {
  const inSuppliers = search.suppliers.length > 0;
  // Arriba ya se dice que falta la clave: no se repite en cada búsqueda.
  const notice = connected || search.internet !== "not_connected" ? internetNotice(search) : null;
  return (
    <section aria-label={`Resultados de ${search.query}`} className="space-y-3">
      <h2 className="text-base font-semibold tracking-tight">
        {fromPhoto ? `En la foto veo: ${search.query}` : `«${search.query}»`}
      </h2>
      <Tags tags={supplierLines(search)} label="Cómo le fue a cada empresa" />
      {notice ? (
        <Notice tone="doubt" title={notice.title}>
          {notice.text}
        </Notice>
      ) : null}
      {search.quote ? (
        <PriceBox quote={search.quote} />
      ) : connected ? (
        <ActButton disabled={busy} onClick={onPrice}>
          Ver cuánto vale, más o menos
        </ActButton>
      ) : null}
      {search.candidates.length === 0 && (notice === null || search.internet === "ok") ? (
        <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
          <h3 className="text-lg font-semibold">
            {inSuppliers
              ? "Sus empresas no lo tienen en su sitio"
              : "No encontré nada con ese nombre"}
          </h3>
          <p>
            {inSuppliers
              ? "Puedo buscarlo en todo internet."
              : connected
                ? "Pruebe con menos palabras, o con la marca y el modelo."
                : "Sin la búsqueda en internet solo encuentro muebles, lámparas y plantas."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {search.candidates.map((candidate, option) => (
            <li key={`${candidate.origin} ${candidate.url}`}>
              <CandidateCard
                search={search.id}
                option={option}
                candidate={candidate}
                planId={planId}
                onRead={(read) => onRead(option, read)}
                onChoose={() => onChoose(option)}
              />
            </li>
          ))}
        </ul>
      )}
      {inSuppliers ? (
        <ActButton icon="search" disabled={busy} onClick={onWiden}>
          Buscar en todo internet
        </ActButton>
      ) : null}
    </section>
  );
}

function Searching() {
  return (
    <div role="status" className="space-y-3">
      <p>Buscando y leyendo las páginas. Puede demorar más de un minuto.</p>
      {[1, 2, 3].map((key) => (
        <div
          key={key}
          aria-hidden="true"
          className="shadow-card h-32 rounded-xl bg-field motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}
