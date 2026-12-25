"use client";

import Link from "next/link";
import { useState } from "react";

import type { ModelsRun } from "../../lib/library/portal/agent/runs";
import type { SupplierDesk, TourView } from "../../lib/library/portal/service";
import { MIN_PERMISSION, needsWritten } from "../../lib/library/portal/written";
import { productPath } from "./say";
import { ActButton, FIELD, Notice } from "./parts";
import { isFinding, modelsText, needsRetry, termsText, tourText } from "./supplier-say";

export interface TermsAnswer {
  allowed: boolean;
  /** Quién dio el permiso escrito y cuándo. */
  permission: string;
}
type Known = Pick<SupplierDesk, "site" | "name" | "account">;
/** `always`: se trae todo el portal, y de cualquier marca queda escrito quién lo permitió. */
const lacksPermission = ({ site, account }: Known, always = false): boolean =>
  (always || needsWritten(site)) && account.permission === null;

export const termsReady = (
  desk: Known,
  { allowed, permission }: TermsAnswer,
  always = false,
): boolean =>
  allowed && (!lacksPermission(desk, always) || permission.trim().length >= MIN_PERMISSION);

/** Que las condiciones del sitio permiten traer sus archivos lo dice una persona, no la app. */
export function TermsCheck({
  desk,
  answer,
  always = false,
  onChange,
}: {
  desk: Known;
  always?: boolean;
  answer: TermsAnswer;
  onChange: (answer: TermsAnswer) => void;
}) {
  const { note, check } = termsText(desk.site, desk.name);
  return (
    <>
      {note ? <Notice tone="doubt">{note}</Notice> : null}
      <label className="flex min-h-11 items-center gap-2.5">
        <input
          type="checkbox"
          checked={answer.allowed}
          onChange={(event) => onChange({ ...answer, allowed: event.target.checked })}
          className="size-5 shrink-0"
        />
        {check}
      </label>
      {lacksPermission(desk, always) ? (
        <label className="block">
          <span className="text-ink-soft mb-1 block text-[0.8125rem]">
            Quién dio el permiso, y con qué fecha
          </span>
          <input
            value={answer.permission}
            maxLength={300}
            autoComplete="off"
            placeholder="Correo de Ana Soto, 5 de enero"
            onChange={(event) => onChange({ ...answer, permission: event.target.value })}
            className={FIELD}
          />
        </label>
      ) : null}
    </>
  );
}

/** La vez anterior no se supo si la clave servía: se prueba otra vez solo si la persona lo pide. */
export function RetryCheck({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 shrink-0"
      />
      La clave es correcta: probar otra vez, y seguir aunque no quede claro si entró
    </label>
  );
}

/** Pedir los 3D de un equipo: entra con la cuenta y los deja en la librería. */
export function ModelsForm({
  desk,
  busy,
  onFind,
}: {
  desk: Known;
  busy: boolean;
  onFind: (wanted: {
    said: string;
    allowed: boolean;
    permission: string | null;
    retry: boolean;
  }) => Promise<void>;
}) {
  const [said, setSaid] = useState("");
  const [terms, setTerms] = useState<TermsAnswer>({
    allowed: desk.account.termsAt !== null,
    permission: "",
  });
  const [retry, setRetry] = useState(false);
  // El código se puede escribir aquí: que lo haya pedido antes no es motivo para preguntar.
  const doubtful = needsRetry(desk.account) && desk.account.state !== "code";
  const ready = !busy && (!doubtful || retry) && said.trim().length >= 3 && termsReady(desk, terms);
  return (
    <form
      className="border-line space-y-3 rounded-xl border p-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        void onFind({
          said: said.trim(),
          allowed: terms.allowed,
          permission: terms.permission.trim() || null,
          retry,
        });
      }}
    >
      <label className="block">
        <span className="mb-1 block font-medium">¿De qué equipo busco el 3D?</span>
        <input
          value={said}
          maxLength={200}
          autoComplete="off"
          enterKeyHint="search"
          placeholder="Ej.: horno combi iCombi Pro"
          onChange={(event) => setSaid(event.target.value)}
          className={FIELD}
        />
      </label>
      <p className="text-ink-soft text-[0.8125rem]">
        Entro con su cuenta, bajo hasta 10 archivos y los dejo en la librería, por confirmar. No
        repito los que ya están.
      </p>
      {doubtful ? <RetryCheck checked={retry} onChange={setRetry} /> : null}
      <TermsCheck desk={desk} answer={terms} onChange={setTerms} />
      <ActButton type="submit" look="dark" disabled={!ready}>
        {busy ? "Partiendo…" : "Buscar y agregar"}
      </ActButton>
    </form>
  );
}

/** Pedir el portal entero: cada equipo con su ficha, sus fotos y su 3D. */
export function TourForm({
  desk,
  busy,
  onTour,
}: {
  desk: Known & Pick<SupplierDesk, "tour">;
  busy: boolean;
  onTour: (wanted: {
    whole: true;
    fresh: boolean;
    allowed: boolean;
    permission: string | null;
    retry: boolean;
  }) => Promise<void>;
}) {
  const [terms, setTerms] = useState<TermsAnswer>({
    allowed: desk.account.termsAt !== null,
    permission: "",
  });
  const [retry, setRetry] = useState(false);
  const doubtful = needsRetry(desk.account) && desk.account.state !== "code";
  const ready = !busy && (!doubtful || retry) && termsReady(desk, terms, true);
  const unfinished = desk.tour !== null && desk.tour.left > 0;
  const go = (fresh: boolean): void => {
    if (!ready) return;
    void onTour({
      whole: true,
      fresh,
      allowed: terms.allowed,
      permission: terms.permission.trim() || null,
      retry,
    });
  };
  return (
    <form
      className="border-line space-y-3 rounded-xl border p-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        go(false);
      }}
    >
      <p>
        Entro con su cuenta, reviso el portal página por página y guardo cada equipo con su ficha,
        sus fotos y su 3D, por confirmar. Prefiero STEP, FBX u OBJ. Lo que ya está no lo repito.
      </p>
      <p className="text-ink-soft text-[0.8125rem]">
        Va lento a propósito, para no cargar el portal. Puede cerrar esta página y volver, o
        detenerlo y seguir otro día. No compra ni cambia nada.
      </p>
      {doubtful ? <RetryCheck checked={retry} onChange={setRetry} /> : null}
      <TermsCheck desk={desk} answer={terms} always onChange={setTerms} />
      <div className="flex flex-wrap gap-2">
        <ActButton type="submit" look="dark" disabled={!ready}>
          {busy ? "Partiendo…" : unfinished ? "Seguir donde quedó" : "Recorrer el portal"}
        </ActButton>
        {unfinished ? (
          <ActButton disabled={!ready} onClick={() => go(true)}>
            Partir de nuevo
          </ActButton>
        ) : null}
      </div>
    </form>
  );
}

/** Lo que lleva el recorrido: los equipos guardados y lo que hay que bajar a mano. */
export function TourStatus({ tour, working }: { tour: TourView; working: boolean }) {
  const { items, problems } = tour;
  return (
    <div className="space-y-1">
      {working ? (
        <progress
          aria-label="Páginas del portal"
          max={tour.opened + tour.left}
          value={tour.opened}
          className="accent-ink h-2 w-full"
        />
      ) : null}
      <p className="text-[0.8125rem]">{tourText(tour)}</p>
      {items.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer content-center font-medium">
            Lo que guardé
          </summary>
          <ul>
            {items.toReversed().map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-x-2">
                <Link
                  href={productPath(item.id)}
                  className="inline-flex min-h-11 items-center underline underline-offset-4"
                >
                  {item.name}
                </Link>
                <span className="text-ink-soft text-[0.8125rem]">
                  {[
                    item.ready ? "3D" : item.models > 0 ? "3D que la maqueta no abre" : "sin 3D",
                    item.sheets > 0 ? "ficha" : "sin ficha",
                    item.photos === 1 ? "1 foto" : `${item.photos} fotos`,
                  ].join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {problems.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer content-center font-medium">
            Para ver a mano ({problems.length})
          </summary>
          <ul className="space-y-1.5 text-[0.8125rem]">
            {problems.map(({ title, why, url }) => (
              <li key={url}>
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline underline-offset-4"
                >
                  {title}
                </a>
                : {why}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** Cómo va, el código si el portal lo pide, y lo que quedó en la librería. */
export function ModelsStatus({
  run,
  busy,
  onCode,
}: {
  run: ModelsRun;
  busy: boolean;
  onCode: (code: string) => Promise<boolean>;
}) {
  const [code, setCode] = useState("");
  const { tone, text } = modelsText(run);
  const products = run.result ? [...run.result.added, ...run.result.completed] : [];
  return (
    <div className="space-y-2">
      <div role="status">
        <Notice tone={tone}>{text}</Notice>
      </div>
      {isFinding(run) && run.step === "code" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && code.trim().length >= 4) void onCode(code.trim()).then(() => setCode(""));
          }}
        >
          <label className="min-w-40">
            <span className="text-ink-soft mb-1 block text-[0.8125rem]">
              Escríbalo aquí. Espero tres minutos.
            </span>
            <input
              value={code}
              maxLength={12}
              inputMode="numeric"
              autoComplete="one-time-code"
              onChange={(event) => setCode(event.target.value)}
              className={`${FIELD} tabular-nums`}
            />
          </label>
          <ActButton type="submit" look="dark" disabled={busy || code.trim().length < 4}>
            Seguir
          </ActButton>
        </form>
      ) : null}
      {products.length > 0 ? (
        <ul>
          {products.map(({ id, name, ready }) => (
            <li key={id}>
              <Link
                href={productPath(id)}
                className="inline-flex min-h-11 items-center underline underline-offset-4"
              >
                {name}
              </Link>
              {ready ? null : (
                <span className="text-ink-soft text-[0.8125rem]">
                  {" "}
                  · el archivo quedó guardado, pero no se puede dibujar todavía
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
