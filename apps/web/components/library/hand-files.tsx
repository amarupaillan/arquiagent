"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type DragEvent, useEffect, useRef, useState } from "react";

import { ACCEPTED, LIBRARY_FORMATS } from "../../lib/library/formats";
import { type FolderAsked, foldersToAsk } from "../../lib/library/intake/folders";
import type { IntakeRequest, Kept } from "../../lib/library/intake/keep";
import {
  brandsOf,
  type Fresh,
  FRESH,
  type Group,
  type Known,
  SHEET,
  sortFiles,
  type Target,
} from "../../lib/library/intake/sort";
import {
  type Closed,
  type Found,
  type Picked,
  unpack,
  whyClosed,
} from "../../lib/library/intake/unpack";
import { Panel } from "../menu/parts";
import { ask } from "../plan/request";
import { pickedFrom } from "./dropped";
import { ActButton, FIELD, Notice } from "./parts";

/** Con lo que se abre a la vista. Lo que no se recibe se explica al traerlo. */
const OPENS = LIBRARY_FORMATS.filter(({ use, state }) => use === "model" && state !== "no");
(".zip,.step,.stp,.iges,.igs,.fbx,.dae,.obj,.stl,.3ds,.glb,.gltf,.dwg,.rfa,.skp,.pdf,.jpg,.jpeg,.png,.webp");
/** Menos que esto no dice quién ni cuándo. El servidor pide lo mismo. */
const MIN_PERMISSION = 8;
/** El servidor convierte el 3D antes de contestar. */
const PATIENCE_MS = 150_000;
const SKIP = "skip";
const NEW = "new";

interface Row {
  group: Group;
  /** La clave de un equipo, `new`, `skip`, o nada mientras no se conteste. */
  choice: string;
  fresh: Fresh;
}
interface Done {
  file: Found;
  kept: Kept;
}
type Step =
  | { at: "waiting" }
  | { at: "reading"; done: number; total: number }
  | { at: "sorting" }
  | { at: "saving" }
  | { at: "finished" };

const choiceOf = (target: Target | null): string =>
  target === null ? "" : "known" in target ? target.known : NEW;

/** Archivos que la persona ya tiene: se reparten por equipo, se pregunta lo dudoso y se guardan. */
export function HandFiles({ known }: { known: readonly Known[] }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ at: "waiting" });
  const [files, setFiles] = useState<readonly Found[]>([]);
  const [closed, setClosed] = useState<readonly Closed[]>([]);
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [folders, setFolders] = useState<readonly FolderAsked[]>([]);
  const [said, setSaid] = useState<Readonly<Record<string, string>>>({});
  const [done, setDone] = useState<readonly Done[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const texts = useRef(new Map<string, string>());
  const stop = useRef(false);

  const busy = step.at === "reading" || step.at === "saving";
  // Cerrar la página a la mitad deja archivos sin guardar.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const read = async (picked: readonly Picked[]): Promise<void> => {
    if (picked.length === 0 || busy) return;
    setProblem(null);
    setDone([]);
    texts.current.clear();
    setStep({ at: "reading", done: 0, total: picked.length });
    const { found, closed: bad } = await unpack(picked);
    // El lector de PDF pesa: se baja solo si hace falta.
    const sheets = found.filter(({ kind }) => kind === "sheet");
    const { pdfText } = sheets.length > 0 ? await import("../../lib/pdf-text") : { pdfText: null };
    for (const [i, file] of sheets.entries()) {
      if (pdfText === null) break;
      setStep({ at: "reading", done: i, total: sheets.length });
      texts.current.set(file.id, await file.open().then(pdfText, () => ""));
    }
    const loose = found.map(({ id, path }) => ({ id, path, text: texts.current.get(id) }));
    setFiles(found);
    setClosed(bad);
    setFolders(
      foldersToAsk(
        loose.map(({ path }) => path),
        brandsOf(known),
      ),
    );
    setRows(rowsOf(sortFiles(loose, known)));
    setStep({ at: found.length > 0 ? "sorting" : "finished" });
  };

  /** Con la marca de una carpeta se reparte otra vez, sin perder lo que ya se contestó. */
  const tellFolders = (told: Readonly<Record<string, string>>): void => {
    const loose = files.map(({ id, path }) => ({ id, path, text: texts.current.get(id) }));
    const answered = new Map(
      rows.flatMap((row) =>
        row.choice === choiceOf(row.group.target) && row.fresh === row.group.guess
          ? []
          : [[row.group.files.join(" "), row] as const],
      ),
    );
    setRows(
      rowsOf(sortFiles(loose, known, told)).map((row) => {
        const before = answered.get(row.group.files.join(" "));
        return before ? { ...row, choice: before.choice, fresh: before.fresh } : row;
      }),
    );
    setFolders([]);
  };

  // Los nuevos que se reconocieron también se pueden elegir para lo dudoso.
  const all = [
    ...known,
    ...rows.flatMap(({ group, choice, fresh }): Known[] =>
      group.id.startsWith(FRESH) && choice === NEW ? [{ key: group.id, ...fresh }] : [],
    ),
  ];
  const byKey = new Map(all.map((item) => [item.key, item]));
  const byId = new Map(files.map((file) => [file.id, file]));
  const brandOf = ({ choice, fresh }: Row): string | null =>
    choice === NEW ? fresh.brand.trim() || null : byKey.get(choice)?.brand?.trim() || null;
  const brands = [...new Set(rows.flatMap((row) => brandOf(row) ?? []))].sort();
  const missing = rows.filter(({ choice, fresh }) => {
    if (choice === SKIP) return false;
    // El equipo nuevo que se eligió pudo cambiar después, o quedar a medias.
    const item = choice === NEW ? fresh : byKey.get(choice);
    return (
      !item ||
      ((choice === NEW || choice.startsWith(FRESH)) && !(item.brand?.trim() && item.model?.trim()))
    );
  });
  const unanswered = missing.length;
  const unsaid = brands.filter((brand) => (said[brand] ?? "").trim().length < MIN_PERMISSION);
  const kept = new Set(done.map(({ file }) => file.id));
  const failed = new Set(closed.map(({ path }) => path));
  const queue = rows
    .filter(({ choice }) => choice !== SKIP)
    .flatMap((row) => row.group.files.map((id) => ({ row, file: byId.get(id) })))
    .flatMap(({ row, file }) => (file ? [{ row, file }] : []));
  const left = queue.filter(({ file }) => !kept.has(file.id) && !failed.has(file.path));

  const save = async (): Promise<void> => {
    stop.current = false;
    setProblem(null);
    setStep({ at: "saving" });
    for (const { row, file } of left) {
      if (stop.current) break;
      let bytes: Blob;
      try {
        bytes = await file.open();
      } catch (error) {
        setClosed((before) => [...before, { path: file.path, why: whyClosed(error) }]);
        continue;
      }
      const request: IntakeRequest = {
        target: targetOf(row, byKey),
        permission: (said[brandOf(row) ?? ""] ?? "").trim(),
        path: file.path.slice(-500),
        text: texts.current.get(file.id) || undefined,
      };
      const form = new FormData();
      form.set("file", bytes, "archivo");
      form.set("request", JSON.stringify(request));
      const reply = await ask<Kept>(
        "/api/libreria/proveedores/archivos",
        { method: "POST", body: form },
        PATIENCE_MS,
      );
      if (reply.ok) {
        const answer = { file, kept: reply.data };
        setDone((before) => [...before, answer]);
      } else if (["FILE", "TOO_BIG", "OWN", "NOT_FOUND"].includes(reply.code ?? "")) {
        setClosed((before) => [...before, { path: file.path, why: reply.message }]);
      } else {
        // Sin conexión o sin sesión, los que siguen fallarían igual: se retoma desde este.
        setProblem(reply.message);
        setStep({ at: "sorting" });
        router.refresh();
        return;
      }
    }
    setStep({ at: stop.current ? "sorting" : "finished" });
    router.refresh();
  };

  const change = (id: string, next: Partial<Row>): void =>
    setRows((before) => before.map((row) => (row.group.id === id ? { ...row, ...next } : row)));
  const drop = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    void pickedFrom(event.dataTransfer).then(read);
  };

  // Lo que espera la marca de su carpeta no se pregunta también archivo por archivo.
  const waits = ({ group }: Row): boolean =>
    group.doubt === "new" &&
    group.files.some((id) =>
      folders.some(({ folder }) => byId.get(id)?.path.startsWith(`${folder}/`)),
    );
  const [doubts, clear] = [
    rows.filter((row) => row.group.doubt !== null && !waits(row)),
    rows.filter(({ group }) => group.doubt === null),
  ];
  const row = (item: Row) => (
    <GroupRow
      key={item.group.id}
      row={item}
      known={all}
      files={item.group.files.flatMap((id) => byId.get(id) ?? [])}
      disabled={busy || item.group.files.some((id) => kept.has(id))}
      onChange={(next) => change(item.group.id, next)}
    />
  );

  return (
    <Panel title="Ya tengo los archivos">
      <div className="space-y-3 px-3.5 pb-3.5">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!busy) setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
          className={`rounded-xl border border-dashed p-4 ${over ? "border-pencil bg-pencil-soft" : "border-line-strong"}`}
        >
          <label
            className={`acento focus-within:outline-ring inline-flex min-h-11 cursor-pointer items-center rounded-lg px-4 font-semibold focus-within:outline-3 focus-within:outline-offset-2 ${busy ? "pointer-events-none opacity-45" : ""}`}
          >
            Elegir archivos o un ZIP
            <input
              type="file"
              multiple
              accept={ACCEPTED}
              disabled={busy}
              className="sr-only"
              onChange={({ target }) => {
                const picked = [...(target.files ?? [])].map((file) => ({ path: file.name, file }));
                target.value = "";
                void read(picked);
              }}
            />
          </label>
          <p className="text-ink-soft mt-2 text-sm">
            En el computador también puede arrastrar aquí los archivos o una carpeta. Sirven fotos,
            fichas en PDF y archivos 3D. Hasta 50 MB cada uno.
          </p>
          <details className="mt-2 text-sm">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">
              Qué archivos 3D se abren
            </summary>
            <dl className="text-ink-soft space-y-2">
              {OPENS.map(({ name, extensions, what, instead }) => (
                <div key={name}>
                  <dt className="text-ink font-semibold">
                    {name} ({extensions.join(", ")})
                  </dt>
                  <dd>
                    {what} {instead}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>

        {step.at === "reading" ? (
          <p role="status">
            Leyendo{step.total > 1 ? ` ${step.done + 1} de ${step.total}` : ""}… Todavía no guardo
            nada.
          </p>
        ) : null}

        {step.at === "sorting" || step.at === "saving" ? (
          <>
            {folders.length > 0 ? (
              <FolderBrands folders={folders} disabled={busy} onTell={tellFolders} />
            ) : null}
            {doubts.length > 0 ? (
              <section aria-label="Preguntas" className="space-y-2">
                <h3 className="font-semibold">
                  {doubts.some((row) => missing.includes(row))
                    ? `Me falta saber de qué equipo son (${doubts.filter((row) => missing.includes(row)).length})`
                    : "Preguntas"}
                </h3>
                <ul className="space-y-2">{doubts.map(row)}</ul>
              </section>
            ) : null}
            {clear.length > 0 ? (
              <details open={clear.length <= 5}>
                <summary className="min-h-11 cursor-pointer content-center font-semibold">
                  Reconocí {clear.length === 1 ? "un equipo" : `${clear.length} equipos`}
                </summary>
                <ul className="space-y-2">{clear.map(row)}</ul>
              </details>
            ) : null}
            {brands.length > 0 ? (
              <Permissions
                brands={brands}
                said={said}
                disabled={busy}
                onChange={(next) => setSaid((before) => ({ ...before, ...next }))}
              />
            ) : null}
            {problem ? (
              <Notice tone="bad" alert title="Me detuve">
                {problem} Lo que ya guardé queda guardado: al seguir, continúo donde quedé.
              </Notice>
            ) : null}
            {step.at === "saving" ? (
              <div className="space-y-2">
                <p role="status">
                  Guardando {Math.min(queue.length - left.length + 1, queue.length)} de{" "}
                  {queue.length}…
                </p>
                <progress
                  aria-label="Avance"
                  className="accent-ink h-2 w-full"
                  max={queue.length}
                  value={queue.length - left.length}
                />
                <ActButton onClick={() => (stop.current = true)}>Detener</ActButton>
              </div>
            ) : (
              <>
                <ActButton
                  look="dark"
                  disabled={unanswered > 0 || unsaid.length > 0 || left.length === 0}
                  onClick={() => void save()}
                >
                  {kept.size > 0 ? "Seguir: " : "Guardar "}
                  {left.length === 1 ? "1 archivo" : `${left.length} archivos`}
                </ActButton>
                {unanswered > 0 || unsaid.length > 0 ? (
                  <p className="text-ink-soft text-sm">
                    Falta{" "}
                    {[
                      ...(unanswered > 0 ? ["contestar de qué equipo son"] : []),
                      ...(unsaid.length > 0 ? [`el permiso de ${unsaid.join(", ")}`] : []),
                    ].join(" y ")}
                    .
                  </p>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {step.at === "finished" && done.length > 0 ? (
          <Summary done={done} />
        ) : step.at === "finished" ? (
          <p role="status">No guardé nada.</p>
        ) : null}
        {step.at !== "reading" ? <CouldNot closed={closed} over={step.at === "finished"} /> : null}
      </div>
    </Panel>
  );
}

function targetOf(
  { choice, fresh }: Row,
  known: ReadonlyMap<string, Known>,
): IntakeRequest["target"] {
  if (choice === NEW || choice.startsWith(FRESH)) {
    const { brand, model, name } = known.get(choice) ?? fresh;
    return {
      brand: (brand ?? "").trim(),
      model: (model ?? "").trim(),
      name: name.trim().slice(0, 120),
    };
  }
  return choice.startsWith(SHEET) ? { sheet: choice.slice(SHEET.length) } : { product: choice };
}

const sortOf = ({ kind, flat, ready }: Kept): string =>
  flat ? "flat" : kind === "model" && !ready ? "closed" : kind;

const rowsOf = (groups: readonly Group[]): Row[] =>
  groups.map((group) => ({ group, choice: choiceOf(group.target), fresh: group.guess }));

/** De qué marca es cada carpeta: se contesta una vez, y no por cada archivo. */
function FolderBrands({
  folders,
  disabled,
  onTell,
}: {
  folders: readonly FolderAsked[];
  disabled: boolean;
  onTell: (told: Readonly<Record<string, string>>) => void;
}) {
  const [told, setTold] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(folders.map(({ folder, guess }) => [folder, guess])),
  );
  return (
    <fieldset className="bg-paper-deep space-y-2 rounded-lg p-3">
      <legend className="float-left mb-2 w-full font-semibold">
        ¿De qué marca {folders.length === 1 ? "es esta carpeta" : "son estas carpetas"}?
      </legend>
      {folders.map(({ folder, files }) => (
        <label key={folder} className="clear-both block">
          <span className="mb-1 block text-sm break-words">
            {folder.split("/").slice(-2).join(" › ")} ·{" "}
            {files === 1 ? "1 archivo" : `${files} archivos`}
          </span>
          <input
            value={told[folder] ?? ""}
            maxLength={60}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => {
              const { value } = event.target;
              setTold((before) => ({ ...before, [folder]: value }));
            }}
            className={FIELD}
          />
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <ActButton
          look="dark"
          disabled={disabled || Object.values(told).every((brand) => brand.trim() === "")}
          onClick={() => onTell(told)}
        >
          Usar en toda la carpeta
        </ActButton>
        <ActButton disabled={disabled} onClick={() => onTell({})}>
          Hay varias marcas
        </ActButton>
      </div>
    </fieldset>
  );
}

const QUESTIONS: Record<NonNullable<Group["doubt"]>, string> = {
  which: "Calza con más de un equipo, o la marca no coincide. ¿Cuál es?",
  sure: "Puede ser este, pero no estoy seguro. ¿Es?",
  brochure: "El PDF nombra varios equipos. ¿De cuál es la ficha?",
  new: "No lo reconozco. ¿Qué equipo es?",
};
const lastOf = (path: string): string => path.split("/").at(-1) ?? path;
const labelOf = ({ brand, model, name }: Known): string =>
  model && brand ? `${brand} ${model}` : name;

function GroupRow({
  row: { group, choice, fresh },
  known,
  files,
  disabled,
  onChange,
}: {
  row: Row;
  known: readonly Known[];
  files: readonly Found[];
  disabled: boolean;
  onChange: (next: Partial<Row>) => void;
}) {
  const likely = group.options.flatMap((key) => known.find((item) => item.key === key) ?? []);
  const others = known
    .filter(({ key }) => !group.options.includes(key))
    .toSorted((a, b) => labelOf(a).localeCompare(labelOf(b), "es"));
  const option = (item: Known) => (
    <option key={item.key} value={item.key}>
      {labelOf(item)}
    </option>
  );
  return (
    <li className="bg-paper-deep space-y-2 rounded-lg p-3">
      <ul className="text-sm">
        {files.slice(0, 6).map((file) => (
          <li key={file.id} className="break-all">
            {lastOf(file.path)}
          </li>
        ))}
        {files.length > 6 ? <li className="text-ink-soft">y {files.length - 6} más</li> : null}
      </ul>
      <label className="block">
        <span className="mb-1 block font-medium">
          {group.doubt ? QUESTIONS[group.doubt] : "Es de"}
        </span>
        <select
          value={choice}
          disabled={disabled}
          onChange={(event) => onChange({ choice: event.target.value })}
          className={FIELD}
        >
          <option value="" disabled>
            Elegir…
          </option>
          {likely.length > 0 ? <optgroup label="Puede ser">{likely.map(option)}</optgroup> : null}
          <optgroup label="Otra respuesta">
            <option value={NEW}>Es un equipo nuevo</option>
            <option value={SKIP}>No guardar</option>
          </optgroup>
          <optgroup label="Todos los equipos">{others.map(option)}</optgroup>
        </select>
      </label>
      {choice === NEW ? (
        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ["brand", "Marca", 60],
              ["model", "Modelo", 80],
              ["name", "Qué es", 120],
            ] as const
          ).map(([key, label, max]) => (
            <label key={key} className="block">
              <span className="text-ink-soft mb-1 block text-sm">{label}</span>
              <input
                value={fresh[key]}
                maxLength={max}
                disabled={disabled}
                autoComplete="off"
                placeholder={key === "name" ? "por ejemplo, horno" : "falta"}
                onChange={(event) => onChange({ fresh: { ...fresh, [key]: event.target.value } })}
                className={FIELD}
              />
            </label>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function Permissions({
  brands,
  said,
  disabled,
  onChange,
}: {
  brands: readonly string[];
  said: Readonly<Record<string, string>>;
  disabled: boolean;
  onChange: (said: Record<string, string>) => void;
}) {
  const first = brands[0] ?? "";
  const same = (said[first] ?? "").trim();
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">
        ¿Quién dio el permiso de usar estos archivos, y cuándo?
      </legend>
      <p className="text-ink-soft text-sm">Queda anotado junto a cada archivo.</p>
      {brands.map((brand) => (
        <label key={brand} className="block">
          <span className="mb-1 block text-sm">{brand}</span>
          <input
            value={said[brand] ?? ""}
            maxLength={300}
            disabled={disabled}
            autoComplete="off"
            placeholder="Por ejemplo: Ana Soto, por correo, 5 de enero"
            onChange={(event) => onChange({ [brand]: event.target.value })}
            className={FIELD}
          />
        </label>
      ))}
      {brands.length > 1 && same.length >= MIN_PERMISSION ? (
        <ActButton
          disabled={disabled}
          onClick={() => onChange(Object.fromEntries(brands.map((brand) => [brand, same])))}
        >
          Poner lo mismo en todas
        </ActButton>
      ) : null}
    </fieldset>
  );
}

function Summary({ done }: { done: readonly Done[] }) {
  const products = new Map(done.map(({ kept }) => [kept.product.id, kept.product.name]));
  const fresh = done.filter(({ kept }) => !kept.repeated).length;
  const repeated = done.length - fresh;
  return (
    <div role="status" className="space-y-2">
      <p className="font-semibold">
        Guardé {fresh === 1 ? "1 archivo" : `${fresh} archivos`} en{" "}
        {products.size === 1 ? "1 equipo" : `${products.size} equipos`}.
        {repeated > 0 ? ` ${repeated} ya ${repeated === 1 ? "estaba" : "estaban"}.` : ""}
      </p>
      <ul className="space-y-1.5">
        {[...products].map(([id, name]) => {
          const mine = done.filter(({ kept }) => kept.product.id === id);
          return (
            <li key={id}>
              <Link href={`/libreria/${id}`} className="font-medium underline underline-offset-4">
                {name}
              </Link>
              <span className="text-ink-soft"> · {countText(mine)}</span>
              {mine.flatMap(({ file, kept }) =>
                kept.note ? (
                  <p key={file.id} className="text-doubt text-sm">
                    {lastOf(file.path)}: {kept.note}
                  </p>
                ) : (
                  []
                ),
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
function countText(done: readonly Done[]): string {
  const words = [
    ["model", "3D", "3D"],
    ["flat", "dibujo", "dibujos"],
    ["closed", "archivo sin abrir", "archivos sin abrir"],
    ["datasheet", "ficha", "fichas"],
    ["photo", "foto", "fotos"],
  ] as const;
  return words
    .flatMap(([kind, one, many]) => {
      const count = done.filter(({ kept }) => sortOf(kept) === kind).length;
      return count > 0 ? [`${count} ${count === 1 ? one : many}`] : [];
    })
    .join(", ");
}

function CouldNot({ closed, over }: { closed: readonly Closed[]; over: boolean }) {
  if (closed.length === 0) return null;
  return (
    <details open={closed.length <= 8}>
      <summary className="min-h-11 cursor-pointer content-center font-semibold">
        {over ? "No guardé" : "No voy a guardar"}{" "}
        {closed.length === 1 ? "1 archivo" : `${closed.length} archivos`}
      </summary>
      <ul className="space-y-1.5 text-sm">
        {closed.map(({ path, why }, i) => (
          <li key={`${i} ${path}`}>
            <span className="font-medium break-all">{path}</span>: {why}
          </li>
        ))}
      </ul>
    </details>
  );
}
