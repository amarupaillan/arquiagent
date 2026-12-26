"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { apartFrom, openQuestions, questionKey } from "../../../lib/imports/answers";
import { type CodeList, matchList, PLAN_CODE } from "../../../lib/imports/code-names";
import { type Changes, NO_CHANGES, scaleSettled } from "../../../lib/imports/changes";
import type { LooseText } from "../../../lib/imports/contract";
import type { CadKind } from "../../../lib/imports/file-kind";
import { wrongCounts } from "../../../lib/imports/sheet";
import { partialReading } from "../../../lib/imports/progress";
import { Button } from "../../ui/button";
import type { Point } from "../geometry";
import { describePiece } from "../pieces";
import { ask } from "../request";
import {
  answering,
  besideOf,
  blockedBy,
  asEquipment,
  checkingAll,
  namingAll,
  previewOf,
  removing,
  type Reply,
  retyping,
  sameCode,
  suggestedNames,
  undrawn,
  withListedNames,
  withProposedNames,
} from "./edits";
import { Notice, Problem, Waiting } from "./notices";
import { pageImage } from "./page-image";
import { PageStrip } from "./page-strip";
import { ListButton } from "./list-button";
import { PieceCard } from "./piece-card";
import { type Mode, PreviewCanvas } from "./preview-canvas";
import { AskButton, QuestionCard } from "./questions";
import { ReviewList } from "./review-list";
import { FIELD, ScaleEditor, ScaleSummary } from "./scale-panel";
import { formFor, useImport } from "./use-import";

const NONE: LooseText["at"] = [];
const NOTHING: never[] = [];

interface ImportScreenProps {
  file: File;
  kind: CadKind;
  name: string;
  onName: (name: string) => void;
  /** Elegir otro archivo. */
  onOther: () => void;
  /** Seguir por el camino de la foto, con esa página. */
  onPhoto: (page: number, scanned: boolean) => void;
}

/** Vista previa de un plano de CAD: se revisa y se corrige antes de crear nada. */
export function ImportScreen({ file, kind, name, onName, onOther, onPhoto }: ImportScreenProps) {
  const router = useRouter();
  /** El navegador sabe mostrarlo: se puede leer como una foto. */
  const looks = kind === "pdf" || kind === "svg";
  const work = useImport(file);
  const { shown, changes } = work;
  const reading = shown?.reading ?? null;
  const [mode, setMode] = useState<Mode>("look");
  const [points, setPoints] = useState<Point[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Si el primer intento creó el plano pero no alcanzó a guardar lo leído, el siguiente sigue en ese.
  const [plan, setPlan] = useState<string | null>(null);
  const nameId = useId();
  const drawn = useRef<HTMLDivElement>(null);
  /** La pregunta que se está contestando, y si falta tocar el equipo en el plano. */
  const [asked, setAsked] = useState<string | null>(null);
  const [aiming, setAiming] = useState(false);
  /** El listado que dice qué es cada código, si lo subió. */
  const [list, setList] = useState<CodeList | null>(null);

  const preview = useMemo(() => (reading ? previewOf(reading, changes) : null), [reading, changes]);
  // Mientras se lee, se va dibujando lo que ya llegó.
  const { sheet, ops, pieces: seen } = work.progress;
  const soFar = useMemo(
    () => (work.reading ? partialReading(kind, { sheet, ops, pieces: seen }) : null),
    [kind, work.reading, sheet, ops, seen],
  );
  const drawing = useMemo(() => (soFar ? previewOf(soFar, NO_CHANGES) : null), [soFar]);
  const area = shown?.request.area ?? null;
  const pages = reading?.pages.filter((page) => page.content !== "empty") ?? [];
  const blocked = blockedBy(reading, changes, preview, work.reading);
  const unanswered = reading?.status === "ready" ? openQuestions(reading, changes) : [];
  const open = apartFrom(unanswered, preview?.doubts ?? []);
  const question = open.find((item) => questionKey(item) === asked) ?? null;
  const beside =
    question && preview && reading?.scale
      ? besideOf(preview, question, reading.scale.mm_per_unit)
      : [];
  const coded =
    Boolean(reading?.sheet) ||
    reading?.questions.some((item) => item.kind === "code") ||
    reading?.pieces.some((item) => item.clues.some((clue) => PLAN_CODE.test(clue)));
  const piece = preview?.pieces.find((item) => item.id === picked) ?? null;
  const drawable = reading?.status === "ready" || reading?.status === "needs_scale";

  // Con una sola página no hay nada que elegir: sigue solo por el camino de la foto.
  const onlyScan = looks && reading?.status === "scanned" && pages.length < 2 ? reading.page : null;
  const toPhoto = useRef(onPhoto);
  useEffect(() => {
    toPhoto.current = onPhoto;
  });
  useEffect(() => {
    if (onlyScan !== null) toPhoto.current(onlyScan, true);
  }, [onlyScan]);

  const look = (): void => {
    setMode("look");
    setPoints([]);
  };
  const readAgain: typeof work.read = (request) => {
    look();
    show(null);
    setList(null);
    setFailed(null);
    work.read(request);
  };
  const change = (next: Changes): void => {
    setFailed(null);
    work.change(next);
  };

  const takeList = (next: CodeList): void => {
    if (!reading) return;
    setFailed(null);
    setList(next);
    work.revise(reading, (now) => withListedNames(reading, now, next));
  };
  const show = (next: LooseText | null): void => {
    setAsked(next && questionKey(next));
    setAiming(false);
    setPicked(null);
  };
  const start = (): void => {
    look();
    show(open[0] ?? null);
    // El botón queda más abajo que el plano: la pregunta se contesta mirándolo.
    drawn.current?.scrollIntoView({ block: "start" });
  };
  const reply = (answer: Reply): void => {
    if (!question || !reading) return;
    const next = open[(open.indexOf(question) + 1) % open.length];
    const now = answering(changes, question, answer);
    // El listado ya puede decir qué es el código recién unido.
    change(list ? withListedNames(reading, now, list) : now);
    show(next && next !== question ? next : null);
  };
  const pick = (id: string | null): void => {
    if (!question || !aiming) {
      setPicked(id);
      return;
    }
    // Un muro o una puerta no lleva ese texto: se sigue esperando.
    const target = preview?.pieces.find((item) => item.id === id);
    if (target?.kind === "equipment") reply({ as: "piece", ids: [target.id] });
  };

  const create = async (): Promise<void> => {
    if (!shown) return;
    setCreating(true);
    setFailed(null);
    const form = formFor(file, shown.request);
    form.set("changes", JSON.stringify(changes));
    form.set("name", name.trim());
    if (plan) form.set("plan", plan);
    const { page, trace } = shown.reading;
    const photo = await pageImage(file, kind, page, trace, area);
    if (photo) form.set("photo", photo, "pagina.jpg");
    const sent = await ask<{ id: string }>("/api/planos/importar", { method: "POST", body: form });
    if (sent.ok) {
      router.push(`/planos/${sent.data.id}`);
      return;
    }
    setPlan(sent.data.id ?? plan);
    setFailed(sent.message);
    setCreating(false);
  };

  return (
    <div className="grid gap-3.5 text-base lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-40 flex-1 text-base font-semibold break-words">{file.name}</p>
          <Button type="button" variant="outline" disabled={creating} onClick={onOther}>
            Elegir otro archivo
          </Button>
        </div>
        {reading && pages.length > 1 ? (
          <PageStrip
            file={kind === "pdf" ? file : null}
            pages={reading.pages}
            current={reading.page}
            disabled={work.reading || creating}
            onPick={(page) => readAgain({ page, area: null, scale: null })}
          />
        ) : null}

        <div
          ref={drawn}
          className="border-line-strong relative h-[62dvh] min-h-80 overflow-hidden rounded-xl border"
        >
          {soFar && drawing ? (
            <div className="absolute inset-0">
              <PreviewCanvas
                key={soFar.page}
                reading={soFar}
                area={null}
                preview={drawing}
                mode="look"
                selected={null}
                onPick={() => undefined}
                asked={NONE}
                beside={NOTHING}
                points={NOTHING}
                onPoints={() => undefined}
                onArea={() => undefined}
              />
            </div>
          ) : reading && preview && drawable ? (
            <div className={`absolute inset-0 ${work.reading ? "opacity-40" : ""}`}>
              <PreviewCanvas
                // Otra página o zona es otro dibujo: parte sin zoom.
                key={`${reading.page}-${area?.join() ?? ""}`}
                reading={reading}
                area={area}
                preview={preview}
                mode={work.reading || creating ? "look" : mode}
                selected={picked}
                onPick={pick}
                asked={question && !creating ? question.at : NONE}
                beside={aiming ? [] : beside}
                points={points}
                onPoints={setPoints}
                onArea={(next) => readAgain({ area: next })}
              />
            </div>
          ) : null}
          {work.reading ? (
            <Waiting slow={work.slow} progress={work.progress} />
          ) : work.problem ? (
            <Problem
              text={work.problem}
              onRetry={work.retry}
              onPhoto={looks ? () => onPhoto(reading?.page ?? 0, false) : null}
            />
          ) : reading?.status === "scanned" ? (
            <Notice>
              <p>Esta página es una imagen escaneada, no un dibujo con medidas.</p>
              {looks ? (
                <Button type="button" onClick={() => onPhoto(reading.page, true)}>
                  Leer la página {reading.page + 1} como foto
                </Button>
              ) : (
                <p>Guárdela como PDF o como JPG y vuelva a subirla.</p>
              )}
            </Notice>
          ) : reading?.status === "empty" ? (
            <Notice>
              <p>
                {area
                  ? "En esa parte no hay ningún dibujo."
                  : pages.length > 0
                    ? "En esta página no hay ningún dibujo. Elija otra."
                    : "Abrí el archivo, pero no trae ningún dibujo. Puede que se haya guardado a medias: expórtelo de nuevo, como PDF o DXF."}
              </p>
            </Notice>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {drawable && mode === "area" ? (
            <>
              <p className="flex min-h-12 min-w-48 flex-1 items-center font-medium" role="status">
                Arrastre un rectángulo sobre la parte que quiere leer.
              </p>
              <Button type="button" variant="outline" onClick={look}>
                Cancelar
              </Button>
            </>
          ) : (
            <>
              {drawable && mode === "look" ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={work.reading || creating}
                  onClick={() => setMode("area")}
                >
                  Leer solo una parte
                </Button>
              ) : null}
              {area ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={work.reading || creating}
                  onClick={() => readAgain({ area: null })}
                >
                  Volver a la hoja completa
                </Button>
              ) : null}
              {looks && reading?.status === "ready" && reading.pieces.length === 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={work.reading}
                  onClick={() => onPhoto(reading.page, false)}
                >
                  Leerlo como una foto
                </Button>
              ) : null}
              {work.undo ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={work.reading || creating}
                  onClick={work.undo}
                >
                  Deshacer lo último
                </Button>
              ) : null}
            </>
          )}
        </div>
        {mode === "area" && work.undo ? (
          <p className="text-doubt">Al leer otra parte se pierden sus correcciones.</p>
        ) : null}

        {piece && mode === "look" && !work.reading && !creating ? (
          <PieceCard
            key={`${piece.id}-${piece.name}`}
            piece={piece}
            size={(preview && describePiece(preview.doc, piece.id)?.size) ?? null}
            doubtful={preview?.doubts.some((item) => item.id === piece.id) ?? false}
            names={suggestedNames(piece.clues, preview?.pieces ?? [], changes, list)}
            alike={sameCode(piece, preview?.doubts ?? []).length}
            undrawn={undrawn(piece, unanswered)?.at.length ?? 0}
            onName={(next) =>
              change(namingAll(changes, piece, preview?.doubts ?? [], next, unanswered))
            }
            onType={(type) => change(retyping(changes, piece.id, type))}
            onEquipment={() => change(asEquipment(changes, piece.id))}
            onCheck={() => change(checkingAll(changes, piece, preview?.doubts ?? []))}
            onRemove={() => {
              change(removing(changes, piece.id));
              setPicked(null);
            }}
            onClose={() => setPicked(null)}
          />
        ) : question && preview && mode === "look" && !work.reading && !creating ? (
          <QuestionCard
            key={questionKey(question)}
            question={question}
            left={open.length}
            beside={beside}
            names={suggestedNames([question.subject], preview.pieces, changes, list)}
            aiming={aiming}
            onAim={setAiming}
            onAnswer={reply}
            onLater={() => show(open[(open.indexOf(question) + 1) % open.length] ?? null)}
            onClose={() => show(null)}
          />
        ) : null}
      </div>

      <div className="bg-sheet shadow-card flex min-w-0 flex-col gap-5 self-start rounded-xl p-4">
        {reading && drawable ? (
          mode === "measure" ? (
            <ScaleEditor
              reading={reading}
              points={points}
              hasChanges={work.undo !== null}
              onScale={(scale) => readAgain({ scale })}
              onClear={() => setPoints([])}
              onCancel={look}
            />
          ) : (
            <ScaleSummary
              reading={reading}
              settled={scaleSettled(reading.scale, changes)}
              busy={work.reading || creating}
              onConfirm={() => change({ ...changes, scale_ok: reading.scale?.mm_per_unit ?? null })}
              onWrong={() => {
                setPicked(null);
                setMode("measure");
              }}
            />
          )
        ) : null}
        {reading?.status === "ready" && preview && mode !== "measure" ? (
          <>
            <p className="text-ink-soft">
              En gris, su archivo. En azul, lo que entendí. Toque una pieza para corregirla.
            </p>
            {coded ? (
              <ListButton
                list={list}
                listed={list && matchList(preview.pieces, reading.questions, list)}
                wrong={list ? wrongCounts(list, preview.pieces, unanswered) : NOTHING}
                inPlan={reading.sheet ?? null}
                onList={takeList}
              />
            ) : null}
            <ReviewList
              // Al leer de nuevo, parte de cero.
              key={JSON.stringify(shown?.request)}
              reading={reading}
              preview={preview}
              unanswered={unanswered}
              selected={picked}
              onPick={setPicked}
              onNames={(names) => work.revise(reading, (now) => withProposedNames(now, names))}
            />
            {question ? null : (
              <AskButton
                open={open.length}
                // Con dudas en la lista de arriba, todavía no ha contestado todo.
                answered={preview.doubts.length === 0 ? changes.answers.length : 0}
                onStart={start}
              />
            )}
          </>
        ) : null}
        <div className="space-y-1.5">
          <label htmlFor={nameId} className="block font-semibold">
            Nombre del plano, si quiere
          </label>
          <input
            id={nameId}
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => onName(event.target.value)}
            placeholder={file.name.replace(/\.[a-z0-9]{1,5}$/i, "")}
            className={FIELD}
          />
        </div>
        {failed ? (
          <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3">
            {failed}
          </p>
        ) : null}
        <div className="space-y-2">
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={blocked !== null || creating}
            onClick={() => void create()}
          >
            {creating ? "Creando el plano…" : "Crear el plano"}
          </Button>
          <p className="text-ink-soft text-center" aria-live="polite">
            {creating
              ? "Puede demorar un minuto. No cierre esta página."
              : (blocked ?? "Queda como propuesta: después lo acepta o lo sigue corrigiendo.")}
          </p>
        </div>
      </div>
    </div>
  );
}
