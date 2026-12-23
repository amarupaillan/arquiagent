"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useState } from "react";

import type { Brought } from "../../lib/library/portal/crawl";
import { LIMITS, type RunLimit } from "../../lib/library/portal/limits";
import type { SupplierDesk } from "../../lib/library/portal/service";
import type { Saved } from "../../lib/library/store";
import type { Supplier } from "../../lib/library/suppliers";
import { ask } from "../plan/request";
import { ActButton, FIELD, Notice, Tags } from "./parts";
import { dimsText } from "./say";
import {
  ModelsForm,
  ModelsStatus,
  RetryCheck,
  TermsCheck,
  type TermsAnswer,
  termsReady,
  TourForm,
  TourStatus,
} from "./supplier-models";
import {
  accountTag,
  isFinding,
  isWorking,
  LOGIN_PAGES,
  needsRetry,
  needText,
  runText,
} from "./supplier-say";
import { SupplierPanel } from "./suppliers";
import { ProductThumb } from "./thumb";

interface Reply {
  desk: SupplierDesk;
}
const at = (site: string, what: string): string =>
  `/api/libreria/proveedores/${encodeURIComponent(site)}/${what}`;
const JSON_BODY = { "Content-Type": "application/json" };
const POLL_MS = 2_000;

/** Los proveedores: conectar su cuenta, traer sus equipos y elegir cuáles se guardan. */
export function SupplierDesks({
  first,
  suggested,
}: {
  first: readonly SupplierDesk[];
  suggested: readonly Supplier[];
}) {
  const router = useRouter();
  const [known, setKnown] = useState(new Map<string, SupplierDesk>());
  const desks = first.map((desk) => known.get(desk.site) ?? desk);
  const update = (desk: SupplierDesk): void =>
    setKnown((before) => new Map(before).set(desk.site, desk));
  return (
    <div className="space-y-4">
      <SupplierPanel
        suppliers={first}
        suggested={suggested}
        onAdded={() => router.refresh()}
        onRemoved={({ site }) => {
          setKnown((before) => new Map([...before].filter(([key]) => key !== site)));
          router.refresh();
        }}
      />
      {desks.map((desk) => (
        <Desk key={desk.site} desk={desk} onChange={update} />
      ))}
    </div>
  );
}

function Desk({ desk, onChange }: { desk: SupplierDesk; onChange: (desk: SupplierDesk) => void }) {
  const { site, name, account, run } = desk;
  const [open, setOpen] = useState<"account" | "bring" | "models" | "tour" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const finding = isFinding(desk.models);
  const working = isWorking(run) || finding;
  const text = runText(run);

  const look = async (): Promise<void> => {
    const reply = await ask<Reply>(at(site, "traer"));
    if (reply.ok) onChange(reply.data.desk);
  };
  const poll = useEffectEvent(look);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(timer);
  }, [working]);
  // Otra persona, u otra pestaña, pudo partir o detener algo mientras esta no se miraba.
  useEffect(() => {
    const back = (): void => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  const send = async (what: string, init: RequestInit): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    const reply = await ask<Reply>(at(site, what), init);
    setBusy(false);
    if (!reply.ok) {
      setProblem(reply.message);
      void look();
      return false;
    }
    onChange(reply.data.desk);
    return true;
  };

  return (
    <section aria-label={name} className="bg-sheet shadow-card space-y-3 rounded-xl p-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-[min(10rem,100%)] flex-1">
          <h2 className="text-[1.0625rem] font-semibold tracking-tight">{name}</h2>
          <p className="text-ink-soft text-[0.8125rem]">{site}</p>
        </div>
        <Tags tags={[accountTag(account)]} label="Cuenta" />
        {working ? (
          <ActButton
            disabled={busy}
            onClick={() => void send(finding ? "modelos" : "traer", { method: "DELETE" })}
          >
            Detener
          </ActButton>
        ) : (
          <>
            <ActButton
              aria-expanded={open === "account"}
              onClick={() => setOpen(open === "account" ? null : "account")}
            >
              {account.connected ? "Cuenta" : "Conectar cuenta"}
            </ActButton>
            {account.connected && account.state !== "rejected" ? (
              <>
                <ActButton
                  aria-expanded={open === "models"}
                  onClick={() => setOpen(open === "models" ? null : "models")}
                >
                  Buscar 3D
                </ActButton>
                <ActButton
                  look="dark"
                  aria-expanded={open === "tour"}
                  onClick={() => setOpen(open === "tour" ? null : "tour")}
                >
                  Recorrer el portal
                </ActButton>
              </>
            ) : null}
            <ActButton
              look={account.connected ? "light" : "dark"}
              aria-expanded={open === "bring"}
              onClick={() => setOpen(open === "bring" ? null : "bring")}
            >
              Traer equipos
            </ActButton>
          </>
        )}
      </div>
      {problem ? (
        <Notice tone="bad" alert>
          {problem}
        </Notice>
      ) : null}
      {!working && open === "account" ? (
        <AccountForm
          key={account.savedAt}
          desk={desk}
          busy={busy}
          onSave={async (typed) => {
            // PUT y no POST: `ask` recuerda los POST para repetirlos, y una clave no se recuerda.
            const done = await send("cuenta", {
              method: "PUT",
              headers: JSON_BODY,
              body: JSON.stringify(typed),
            });
            if (done) setOpen("bring");
          }}
          onRemove={() => void send("cuenta", { method: "DELETE" }).then(() => setOpen(null))}
        />
      ) : null}
      {!working && open === "bring" ? (
        <BringForm
          desk={desk}
          busy={busy}
          onBring={async (wanted) => {
            const body = JSON.stringify(wanted);
            if (await send("traer", { method: "POST", headers: JSON_BODY, body })) setOpen(null);
          }}
        />
      ) : null}
      {!working && open === "models" ? (
        <ModelsForm
          desk={desk}
          busy={busy}
          onFind={async (wanted) => {
            const body = JSON.stringify(wanted);
            if (await send("modelos", { method: "POST", headers: JSON_BODY, body })) setOpen(null);
          }}
        />
      ) : null}
      {!working && open === "tour" ? (
        <TourForm
          desk={desk}
          busy={busy}
          onTour={async (wanted) => {
            const body = JSON.stringify(wanted);
            if (await send("modelos", { method: "POST", headers: JSON_BODY, body })) setOpen(null);
          }}
        />
      ) : null}
      {desk.models ? (
        <ModelsStatus
          key={desk.models.id}
          run={desk.models}
          busy={busy}
          onCode={(code) =>
            send("modelos", {
              method: "POST",
              headers: JSON_BODY,
              body: JSON.stringify({ run: desk.models?.id, code }),
            })
          }
        />
      ) : null}
      {desk.tour ? (
        <TourStatus tour={desk.tour} working={finding && desk.models?.whole === true} />
      ) : null}
      {text ? (
        // El contador cambia a cada rato: solo se anuncia cómo terminó.
        <div role={isWorking(run) ? undefined : "status"} className="space-y-2">
          {isWorking(run) ? (
            <progress
              aria-label={`Equipos de ${name}`}
              max={run.limit}
              {...(run.state === "reading" ? { value: run.brought } : {})}
              className="bg-ink/8 [&::-moz-progress-bar]:bg-pencil [&::-webkit-progress-bar]:bg-ink/8 [&::-webkit-progress-value]:bg-pencil block h-1.5 w-full appearance-none overflow-hidden rounded-full"
            />
          ) : null}
          <Notice tone={text.tone}>{text.text}</Notice>
        </div>
      ) : null}
      {run.items.length > 0 ? (
        <Results desk={desk} working={working} onSaved={() => void look()} />
      ) : null}
    </section>
  );
}

function AccountForm({
  desk: { site, name, account },
  busy,
  onSave,
  onRemove,
}: {
  desk: SupplierDesk;
  busy: boolean;
  onSave: (typed: { user: string; password: string; login: string }) => Promise<void>;
  onRemove: () => void;
}) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [login, setLogin] = useState(account.login ?? LOGIN_PAGES[site] ?? "");
  const [sure, setSure] = useState(false);
  const ready = user.trim() !== "" && password !== "" && login.trim() !== "";
  return (
    <form
      className="border-line space-y-3 rounded-xl border p-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !ready) return;
        // Salga bien o mal, la clave no se queda en la pantalla.
        void onSave({ user, password, login }).finally(() => setPassword(""));
      }}
    >
      <p className="font-medium">
        {account.connected ? `Cambiar la cuenta de ${name}` : `Su cuenta de ${name}`}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label>
          <span className="text-ink-soft mb-1 block text-[0.8125rem]">Usuario o correo</span>
          <input
            value={user}
            maxLength={200}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setUser(event.target.value)}
            className={FIELD}
          />
        </label>
        <div>
          <label>
            <span className="text-ink-soft mb-1 block text-[0.8125rem]">Clave</span>
            <input
              type={show ? "text" : "password"}
              value={password}
              maxLength={200}
              // Es la clave de otro sitio: que el navegador no ponga la de ArquiAgent.
              autoComplete="new-password"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => setPassword(event.target.value)}
              className={FIELD}
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[0.8125rem]">
            <input
              type="checkbox"
              checked={show}
              onChange={(event) => setShow(event.target.checked)}
              className="size-5"
            />
            Ver lo que escribo
          </label>
        </div>
      </div>
      <label className="block">
        <span className="text-ink-soft mb-1 block text-[0.8125rem]">
          Página donde usted escribe esa clave
        </span>
        <input
          value={login}
          maxLength={2000}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="https://portal.empresa.com"
          onChange={(event) => setLogin(event.target.value)}
          className={FIELD}
        />
      </label>
      <p className="text-ink-soft text-[0.8125rem]">
        La clave queda cifrada en la base de datos y no se vuelve a mostrar. Es solo suya. Solo la
        escribo en esa página.
      </p>
      <div className="flex flex-wrap gap-2">
        <ActButton type="submit" look="dark" disabled={busy || !ready}>
          {busy ? "Guardando…" : "Guardar cuenta"}
        </ActButton>
        {account.connected ? (
          <ActButton look="red" disabled={busy} onClick={() => (sure ? onRemove() : setSure(true))}>
            {sure ? "Sí, borrar la clave" : "Quitar cuenta"}
          </ActButton>
        ) : null}
      </div>
    </form>
  );
}

interface Wanted {
  limit: RunLimit;
  useAccount: boolean;
  fresh: boolean;
  catalog: string | null;
  allowed: boolean;
  permission: string | null;
  retry: boolean;
}

function BringForm({
  desk,
  busy,
  onBring,
}: {
  desk: SupplierDesk;
  busy: boolean;
  onBring: (wanted: Wanted) => Promise<void>;
}) {
  const { site, account, run } = desk;
  const id = useId();
  const [limit, setLimit] = useState<RunLimit>(LIMITS[0]);
  const [catalog, setCatalog] = useState(account.catalog ?? "");
  const [terms, setTerms] = useState<TermsAnswer>({
    allowed: account.termsAt !== null,
    permission: "",
  });
  const canUse = account.connected && account.state !== "rejected";
  const [useAccount, setUseAccount] = useState(canUse);
  const [retry, setRetry] = useState(false);
  const doubtful = canUse && useAccount && needsRetry(account);
  const ready = termsReady(desk, terms) && (!doubtful || retry);
  const [sure, setSure] = useState(false);
  const bring = (fresh: boolean): void =>
    void onBring({
      limit,
      fresh,
      allowed: terms.allowed,
      permission: terms.permission.trim() || null,
      retry,
      useAccount: useAccount && canUse,
      catalog: catalog.trim() || null,
    });
  return (
    <form
      className="border-line space-y-3 rounded-xl border p-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && ready) bring(false);
      }}
    >
      <fieldset>
        <legend className="mb-1.5 font-medium">¿Cuántos equipos traigo?</legend>
        <div className="flex flex-wrap gap-2">
          {LIMITS.map((n) => (
            <label
              key={n}
              className="border-line has-checked:border-ink has-checked:bg-paper-deep flex min-h-11 items-center gap-2 rounded-lg border px-3.5"
            >
              <input
                type="radio"
                name={`${id}-limit`}
                checked={limit === n}
                onChange={() => setLimit(n)}
              />
              {n === LIMITS[0] ? `${n}, para probar` : n}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="text-ink-soft mb-1 block text-[0.8125rem]">
          Página del catálogo, si la sabe
        </span>
        <input
          value={catalog}
          maxLength={2000}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={`${site}/productos`}
          onChange={(event) => setCatalog(event.target.value)}
          className={FIELD}
        />
      </label>
      {account.connected ? (
        <label className="flex min-h-11 items-center gap-2.5">
          <input
            type="checkbox"
            checked={useAccount && canUse}
            disabled={!canUse}
            onChange={(event) => setUseAccount(event.target.checked)}
            className="size-5"
          />
          {canUse ? "Entrar con su cuenta" : "Entrar con su cuenta: primero cambie la clave"}
        </label>
      ) : null}
      {doubtful ? <RetryCheck checked={retry} onChange={setRetry} /> : null}
      <TermsCheck desk={desk} answer={terms} onChange={setTerms} />
      <div className="flex flex-wrap gap-2">
        <ActButton type="submit" look="dark" disabled={busy || !ready}>
          {busy ? "Partiendo…" : run.more ? "Seguir trayendo" : "Traer equipos"}
        </ActButton>
        {run.items.length > 0 ? (
          <ActButton
            look="bare"
            disabled={busy || !ready}
            onClick={() => (sure ? bring(true) : setSure(true))}
          >
            {sure ? "Sí, botar esta lista y partir de cero" : "Partir de cero"}
          </ActButton>
        ) : null}
      </div>
    </form>
  );
}

function Results({
  desk: { site, run },
  working,
  onSaved,
}: {
  desk: SupplierDesk;
  working: boolean;
  onSaved: () => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState<{ done: number; of: number } | null>(null);
  const [said, setSaid] = useState<{ tone: "good" | "doubt"; text: string } | null>(null);
  const free = run.items.filter((item) => item.saved === null);
  const chosen = free.filter((item) => picked.has(item.url));
  const all = free.length > 0 && chosen.length === free.length;

  const save = async (): Promise<void> => {
    setSaid(null);
    let kept = 0;
    let short = 0;
    let problem: string | null = null;
    for (const [i, item] of chosen.entries()) {
      setSaving({ done: i, of: chosen.length });
      const reply = await ask<Saved>(
        at(site, "equipos"),
        { method: "POST", headers: JSON_BODY, body: JSON.stringify({ url: item.url }) },
        240_000,
      );
      if (!reply.ok) {
        problem = reply.message;
        break;
      }
      kept += 1;
      if (reply.data.missing.length > 0) short += 1;
      setPicked((before) => new Set([...before].filter((url) => url !== item.url)));
    }
    setSaving(null);
    const done = `Guardé ${kept} en la librería, por confirmar.`;
    const files = short > 0 ? ` A ${short} le falta la foto o el archivo 3D.` : "";
    setSaid({
      tone: problem || short ? "doubt" : "good",
      text: `${done}${files}${problem ? ` ${problem}` : ""}`,
    });
    onSaved();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 flex-1 items-center gap-2.5 font-medium">
          <input
            type="checkbox"
            checked={all}
            disabled={working || saving !== null || free.length === 0}
            onChange={() => setPicked(all ? new Set() : new Set(free.map(({ url }) => url)))}
            className="size-5"
          />
          Elegir todos
        </label>
        <ActButton
          look="dark"
          disabled={working || saving !== null || chosen.length === 0}
          onClick={() => void save()}
        >
          {saving
            ? `Guardando ${saving.done + 1} de ${saving.of}…`
            : chosen.length > 0
              ? `Guardar ${chosen.length} en la librería`
              : "Guardar en la librería"}
        </ActButton>
      </div>
      <div role="status">{said ? <Notice tone={said.tone}>{said.text}</Notice> : null}</div>
      <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {run.items.map((item) => (
          <li key={item.url}>
            <BroughtCard
              site={site}
              item={item}
              picked={picked.has(item.url)}
              disabled={working || saving !== null || item.saved !== null}
              onPick={() =>
                setPicked((before) => {
                  const next = new Set(before);
                  if (!next.delete(item.url)) next.add(item.url);
                  return next;
                })
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function BroughtCard({
  site,
  item,
  picked,
  disabled,
  onPick,
}: {
  site: string;
  item: Brought;
  picked: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const id = useId();
  return (
    <div className="border-line has-checked:border-ink flex h-full gap-3 rounded-xl border p-3">
      <input
        type="checkbox"
        aria-labelledby={id}
        checked={picked || item.saved !== null}
        disabled={disabled}
        onChange={onPick}
        className="mt-0.5 size-5 shrink-0"
      />
      <div className="min-w-0 flex-1 space-y-1.5">
        <ProductThumb
          product={{
            id: "",
            category: item.category,
            photo: item.photo
              ? `${at(site, "equipos/foto")}?de=${encodeURIComponent(item.url)}`
              : null,
          }}
          className="aspect-[4/3] w-full rounded-lg"
        />
        <h3 id={id} className="leading-snug font-medium break-words">
          {item.title}
        </h3>
        <Tags
          tags={[
            ...(item.saved ? [{ tone: "good" as const, text: "En la librería" }] : []),
            item.dims
              ? { tone: "plain" as const, text: dimsText(item.dims) }
              : item.dimsUnclear
                ? { tone: "doubt" as const, text: "Dos medidas distintas" }
                : { tone: "bad" as const, text: "Sin medidas" },
            ...(item.file
              ? [{ tone: "blue" as const, text: `3D en ${item.file.format.toUpperCase()}` }]
              : []),
          ]}
        />
        {item.needs.length > 0 ? (
          <ul className="text-ink-soft text-[0.8125rem]">
            {item.needs.map((need) => (
              <li key={`${need.type}${need.source}`}>{needText(need)}</li>
            ))}
          </ul>
        ) : null}
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer noopener"
          className="text-ink-soft inline-flex min-h-11 items-center text-[0.8125rem] underline underline-offset-4"
        >
          Ver en el sitio
        </a>
      </div>
    </div>
  );
}
