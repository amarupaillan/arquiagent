"use client";

import Link from "next/link";
import { useState } from "react";

import type { ModelsRun } from "../../lib/library/portal/agent/runs";
import type { SupplierDesk } from "../../lib/library/portal/service";
import { MIN_PERMISSION, needsWritten } from "../../lib/library/portal/written";
import { productPath } from "./library-view";
import { ActButton, FIELD, Notice } from "./parts";
import { isFinding, modelsText, needsRetry, termsText } from "./supplier-say";

export interface TermsAnswer {
  allowed: boolean;
  /** Quién dio el permiso escrito y cuándo. */
  permission: string;
}
type Known = Pick<SupplierDesk, "site" | "name" | "account">;
const lacksPermission = ({ site, account }: Known): boolean =>
  needsWritten(site) && account.permission === null;

export const termsReady = (desk: Known, { allowed, permission }: TermsAnswer): boolean =>
  allowed && (!lacksPermission(desk) || permission.trim().length >= MIN_PERMISSION);

/** Que las condiciones del sitio permiten traer sus archivos lo dice una persona, no la app. */
export function TermsCheck({
  desk,
  answer,
  onChange,
}: {
  desk: Known;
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
      {lacksPermission(desk) ? (
        <label className="block">
          <span className="text-ink-soft mb-1 block text-[0.8125rem]">
            Quién dio el permiso, y con qué fecha
          </span>
          <input
            value={answer.permission}
            maxLength={500}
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
