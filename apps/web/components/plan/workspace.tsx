"use client";

import { isLocked, type Op } from "@arquiagent/ops-schema";
import type { Command, PlanDoc, View } from "@arquiagent/plan-contract";
import { type Doc, type Drawing, partName, resolveCommand } from "@arquiagent/plan-core";
import { type FinishOp, planOps } from "@arquiagent/scene-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import { dotAt, type Place, placeCommand, type Reading, recognise } from "../../lib/ink/recognise";
import type { Stroke } from "../../lib/ink/strokes";
import type { FinishReading } from "../../lib/finishes/model";
import { leftText, readForAll } from "../../lib/finishes/rules";
import { finishPlaces, followUp, lastFinish, turnsOf } from "../../lib/finishes/talk";
import type { JobView } from "../../lib/plans/jobs";
import { markedForDemolition, removedShapes } from "../../lib/plans/removed";
import { PLAN_VIEW, type Resolver } from "../../lib/plans/run-command";
import { changedIds, type PlanMessage, type PlanVersion } from "../../lib/plans/state";
import { forPart } from "../designer/said";
import { componentTalk, justOk, type Turn } from "../../lib/understand/component-talk";
import { FLOOR_ID } from "../../lib/understand/floor";
import { asksWall } from "../../lib/understand/new-wall";
import { saysCancel, saysUndo } from "../../lib/understand/quick";
import {
  aboutLight,
  aboutPlan,
  askRender,
  asksPhoto,
  ordersPiece,
  type RenderAsk,
  sceneHelp,
} from "../../lib/understand/render-talk";
import { lockedAnswer, lockedIn, wholeOnly } from "../../lib/library/locked";
import { placedText, whyNot } from "../../lib/library/place";
import type { Product } from "../../lib/library/types";
import { hasPlan } from "../../lib/sketch/prompt";
import { LibraryPanel } from "../library/library-panel";
import { Button } from "../ui/button";
import { Designer } from "../designer/designer";
import { ActionBar, BarButton } from "./action-bar";
import { answersOpen, openQuestion, startsNew } from "./answers";
import { type Aside, ChatPanel, type Draft, Progress } from "./chat-panel";
import { DeskHeader, type Space } from "./desk-header";
import { drawingOf } from "./drawn";
import { ExportButton } from "./export-button";
import { History } from "./history";
import { BoxIcon, PenIcon } from "./icons";
import { EraseStrokeButton } from "./ink/erase-stroke-button";
import { type InkHandle, InkLayer } from "./ink/ink-layer";
import type { PreparedPhoto } from "./photo";
import { Properties } from "./properties";
import { PieceCards, type TouchedDim } from "./piece-cards";
import type { SnapKind, Tool } from "./piece-tools";
import { describePiece } from "./pieces";
import { middleOut } from "./place/middle";
import { PlaceLayer } from "./place/place-layer";
import { usePlacing } from "./place/use-placing";
import { type CanvasHandle, type CanvasPlan, type Placing, PlanCanvas } from "./plan-canvas";
import { squareMetres } from "./format";
import { ask, messageForm } from "./request";
import type { Point } from "./geometry";
import { quotesOf, SPOT } from "./quote";
import { type Finding, isMarked, sameFinding } from "./review";
import { ReviewPanel } from "./review-panel";
import { firstSentence, saidFor } from "./say";
import { type SceneHandle, ScenePane, type ScenePlace } from "./scene-pane";
import { atGap, gapLabel } from "./move/hand";
import { AROUND_PX } from "./move/layout";
import { useMover } from "./move/use-mover";
import { Sheet } from "./sheet";
import { type PanelState, SidePanel, type Tab } from "./side-panel";
import { shortcutOf } from "./shortcuts";
import {
  Banner,
  LessonStrip,
  NoteStrip,
  PlaceStrip,
  ProblemStrip,
  ProposalStrip,
  QuestionStrip,
  type WrongKind,
  WrongStrip,
} from "./strips";
import { tracesOf } from "./traces";
import { type Shown, useCommands } from "./use-commands";
import { useKeyboardHeight } from "./use-keyboard-height";
import { useLesson } from "./use-lesson";
import { useOnline } from "./use-online";
import { useReading } from "./use-reading";
import { useReview } from "./use-review";
import { useVersions } from "./use-versions";
import { TalkButton } from "./voice/talk-button";

export interface WorkspacePlan {
  id: string;
  name: string;
  version: number;
  /** Lo que se ve: el plano guardado con la propuesta puesta encima, si hay una. */
  doc: Doc;
  /** El plano guardado, sin la propuesta. */
  base: Doc;
  pendingId: string | null;
  canUndo: boolean;
  /** Versión y propuesta que se están viendo: va con cada cambio, para no tocar algo no visto. */
  seen: string;
  messages: PlanMessage[];
  versions: PlanVersion[];
  /** Lectura en curso al abrir la página; después la pantalla pregunta cómo va. */
  job: JobView | null;
  marker: string;
}

interface WorkspaceProps {
  plan: WorkspacePlan;
  learned: string[];
  /** Algo que corrigió varias veces y convendría recordar. */
  lesson: string | null;
  canDraw: boolean;
  remember: (text: string) => Promise<string | null>;
  /** Quién calcula las órdenes. Solo se cambia en las pruebas. */
  resolve?: Resolver;
  /** La maqueta en 3D. Sin ella, su botón queda apagado. */
  scene?: (place: ScenePlace) => ReactNode;
  /** Un producto de la librería que se viene a poner. "gone": ya no está. */
  bring?: Product | "gone" | null;
}

/** Algo que hay que aclarar: una frase o una marca del lápiz que se puede entender de varias formas. */
interface Doubt {
  text: string;
  /** Sin orden: la respuesta es que no era eso. */
  options: Array<{ label: string; command?: Command; pick?: string; shelf?: true }>;
  /** Respuesta de la conversación donde también se puede elegir. */
  aside?: number;
  ids: string[];
  /** Frase de la que salió, y su anotación. */
  heard?: string;
  correction?: string | undefined;
  /** No se entendió, o no se puede: queda pedírselo a la IA con la misma frase. */
  cannot?: boolean;
  /** Ya se intentó con la IA: no se ofrece mandársela otra vez. */
  final?: boolean | undefined;
  /** Rectángulo dibujado al que le falta el nombre. */
  place?: Place;
  /** Trazos que siguen a la vista hasta que se aclare. */
  strokes?: Stroke[];
}

/** Lo que responde `POST /orden`. Si quedó claro, el servidor ya lo dejó propuesto. */
type Ordered = { correction_id: string | null } & (
  | { kind: "proposed"; said: string }
  | {
      kind: "question";
      text: string;
      options: Array<{ label: string; command: Command }>;
      /** Lo que quedó en pantalla, si la frase dio por buena la propuesta anterior. */
      seen?: string;
    }
  | { kind: "cannot"; message: string; final?: true }
  | { kind: "control"; action: "accept" | "undo" }
  | { kind: "escalate" }
);

/** Vueltas de la conversación que se mandan con una frase. */
const MAX_TURNS = 6;
/** La misma lista vacía siempre: así el plano no cree que algo cambió. */
const NOTHING: never[] = [];
const withOptions = (text: string, options: ReadonlyArray<{ label: string }>): string =>
  options.length === 0
    ? text
    : `${text}\n${options.map(({ label }, at) => `${at + 1}. ${label}`).join("\n")}`;

type Deciding = "aceptar" | "deshacer" | "reintentar" | "volver";

export function Workspace(props: WorkspaceProps) {
  const { plan, learned, canDraw, remember, resolve = resolveCommand } = props;
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<Deciding | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  /** La pieza abierta en el diseñador y la parte que tocó. */
  const [design, setDesign] = useState<{ id: string; part: string | null } | null>(null);
  /** Un lugar vacío que tocó en el plano, en mm: el "acá" de lo que diga. */
  const [touched, setTouched] = useState<{ id: string; at: Point } | null>(null);
  const [doubt, setDoubt] = useState<Doubt | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [strokes, setStrokes] = useState(0);
  const ink = useRef<InkHandle>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [dim, setDim] = useState<TouchedDim | null>(null);
  const [aiming, setAiming] = useState<{ id: string; at: "wall" | "center" } | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [before, setBefore] = useState(false);
  /** Propuesta que acaba de sacar con "No era eso": falta que diga qué estaba mal. */
  const [asking, setAsking] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [finding, setFinding] = useState<Finding | null>(null);
  const [tab, setTab] = useState<Tab>("conversacion");
  const [panel, setPanel] = useState<PanelState>("auto");
  const [writing, setWriting] = useState(0);
  const [unsent, setUnsent] = useState({ text: "", count: 0 });
  const [space, setSpace] = useState<Space>("plano");
  const scene = useRef<SceneHandle | null>(null);
  const canvasRef = useRef<CanvasHandle | null>(null);
  /** La lista de equipos, al lado del plano. */
  const [shelf, setShelf] = useState(false);
  const inScene = space !== "plano";
  const asideCount = useRef(0);
  const [asides, setAsides] = useState<readonly Aside[]>([]);
  /** La frase con que pidió una foto, hasta que el render la contesta. */
  const [photoAsked, setPhotoAsked] = useState<string | null>(null);
  const online = useOnline();
  const { lesson, drop: dropLesson } = useLesson(props.lesson);
  const [lessonProblem, setLessonProblem] = useState<string | null>(null);
  useKeyboardHeight();

  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  const last = plan.messages.at(-1);
  const unanswered = last !== undefined && last.reply === null;
  const exporting = plan.pendingId !== null && exported === plan.seen;
  // Entre que la lectura termina y llega el plano nuevo, sigue en curso: todavía no hay nada que ver.
  const isWorking = (now: JobView | null): boolean =>
    draft !== null || (now !== null && now.error === null) || (refreshing && unanswered);
  const { job, check } = useReading(
    plan.id,
    plan,
    // Exportar también acepta, pero responde en otra pestaña o como descarga: hay que ir a mirar.
    (now) => isWorking(now) || unanswered || exporting,
    refresh,
  );
  const working = isWorking(job);
  const failure = !working && unanswered ? (job?.error ?? "No alcancé a responder esto.") : null;

  const saved = useMemo<Shown>(() => {
    const reply = plan.messages.findLast((item) => item.reply?.id === plan.pendingId)?.reply;
    return {
      base: plan.base,
      doc: plan.doc,
      said: reply?.understood ?? null,
      order: reply?.details.order ?? null,
    };
  }, [plan]);
  const lookFrom = useCallback(
    (): View => (inScene ? scene.current?.view() : null) ?? PLAN_VIEW,
    [inScene],
  );
  const commands = useCommands({
    planId: plan.id,
    seen: plan.seen,
    saved,
    view: lookFrom,
    resolve,
    refresh,
  });
  const { shown } = commands;
  const proposed = commands.ahead ? shown.order !== null : plan.pendingId !== null;
  // Aceptar no cambia el dibujo: se muestra en tinta al tiro, sin esperar al servidor.
  const pending = proposed && deciding !== "aceptar";
  const locked = !canDraw || working || deciding !== null || !online;

  // El mensaje recién enviado se muestra al tiro; cuando llega el guardado, se bota el borrador. Se
  // mira cuál es el último y no cuántos hay: repetir uno que falló ocupa el lugar del anterior.
  const lastId = last?.id;
  const [drawnId, setDrawnId] = useState(lastId);
  if (lastId !== drawnId) {
    setDrawnId(lastId);
    // El que llega puede ser el de un botón anterior: esa frase todavía se está entendiendo.
    const fresh = plan.messages.slice(plan.messages.findIndex((item) => item.id === drawnId) + 1);
    if (draft?.sent || fresh.some((item) => item.said === draft?.said.trim())) setDraft(null);
  }

  // ---------- Lo que se dibuja ----------

  const { docs, retry: retryVersions } = useVersions(plan.id, plan.versions);
  const now = useDrawn(shown.doc);
  const saves = useDrawn(shown.base);
  const versions = docs.kind === "ready" ? docs.docs : null;
  // Sin propuesta, el "antes" es la versión anterior a la vigente.
  const earlier = useDrawn((!proposed && versions?.get(plan.versions[1]?.id ?? "")) || null);
  const past = proposed ? saves : earlier;
  const lookedAt = plan.versions.find((version) => version.id === looking) ?? null;
  const old = useDrawn((looking && versions?.get(looking)) || null);

  const change = useMemo(() => {
    if (!pending || !now) return { changed: [], demolished: 0, ghosts: null, traces: [] };
    const changed = changedIds(shown.base, shown.doc);
    return {
      changed,
      demolished: markedForDemolition(shown.base, shown.doc, changed).length,
      ghosts: removedShapes(shown.base, shown.doc),
      traces: saves ? tracesOf(saves, now, changed) : [],
    };
  }, [pending, now, saves, shown.base, shown.doc]);
  // Una pregunta de la IA o un plano sin dibujar se atienden en la conversación: se abre sola.
  const wanted = openQuestion(plan.messages) !== null || !now || failure !== null;
  const [called, setCalled] = useState(wanted);
  if (wanted !== called) {
    setCalled(wanted);
    if (wanted) setTab("conversacion");
  }
  const comparing = before && past !== null && looking === null;
  const canvas: CanvasPlan | null = looking !== null ? old : comparing ? past : now;
  const plain = looking !== null || comparing;
  const bounds = useMemo(
    () =>
      looking !== null || !now
        ? canvas?.drawing.bounds
        : past
          ? union(now.drawing.bounds, past.drawing.bounds)
          : now.drawing.bounds,
    [looking, now, past, canvas],
  );

  const written = plan.messages.findLast((item) => item.reply?.details.measurements.length)?.reply
    ?.details.measurements;
  // Se revisa solo, con cada cambio: son cuentas de pocos milisegundos y sin IA.
  const { findings, pending: reviewPending } = useReview(shown.doc, written);
  const found = now ? findings.filter(isMarked).length : 0;
  // Si el plano cambió, se sigue al mismo aviso; si ya no está, se suelta.
  const at = finding === null ? -1 : findings.findIndex((item) => sameFinding(item, finding));
  const pointed = findings[at] ?? null;
  const pointedAt = pointed ? at : null;
  // Lo que ya no está en el plano se suelta solo.
  const held = picked.filter((id) => describePiece(shown.doc, id) !== null);
  const spot = space === "plano" && looking === null ? touched : null;
  const chosen = held.length === 1 ? (held[0] as string) : null;
  // Elegir otra cosa cierra el diseñador; si no, volvería a abrirse solo al elegir la pieza.
  if (design !== null && design.id !== chosen) setDesign(null);
  // Sigue abierto mientras la pieza sea propia y se mire lo de ahora.
  const own = chosen !== null ? shown.doc.equipment[chosen] : undefined;
  const designing =
    design !== null && design.id === chosen && own && !isLocked(own) ? design : null;
  const sculpting = designing !== null && looking === null && canDraw;
  const partQuote =
    sculpting && designing.part !== null
      ? {
          id: `part:${designing.part}`,
          name: own?.component?.parts[designing.part]?.name ?? partName(designing.part, {}),
          size: "",
        }
      : null;

  // ---------- Lo que se hace ----------

  const letGo = useCallback((): void => {
    setPicked([]);
    // Una pregunta puede seguir a la vista, pero ya no se habla de esa pieza.
    setDoubt((now) => now && { ...now, ids: [] });
    setTouched(null);
    setTool(null);
    setDim(null);
    setAiming(null);
  }, []);
  /** Se aclaró, o ya no importa: la marca que quedaba a la vista se borra. */
  const clearDoubt = (): void => {
    if (doubt?.strokes) ink.current?.dismiss(doubt.strokes);
    setDoubt(null);
  };
  const quiet = (): void => {
    setProblem(null);
    setAsking(null);
    clearDoubt();
    setBefore(false);
    setFinding(null);
    // La cota y el "toque el muro" son de antes: el plano puede ser otro cuando llegue la respuesta.
    setDim(null);
    setAiming(null);
    commands.dismiss();
    commands.clearProblem();
  };

  const run = (
    command: Command,
    said = saidFor(command, shown.doc),
    correction?: string | undefined,
    hand?: true,
  ): boolean => {
    // Con el "antes" puesto se puede contestar una pregunta: `quiet` vuelve a lo de ahora.
    if (locked || looking !== null) return false;
    quiet();
    const ids = "id" in command ? [command.id] : [];
    return commands.propose(command, said, ids, correction, undefined, hand);
  };

  const {
    mover,
    held: inHand,
    setMagnet,
    letGo: putBack,
  } = useMover({
    doc: shown.doc,
    selected: chosen,
    free: !locked && !plain && aiming === null,
    preview: commands.preview,
    run: (command) => run(command),
    onGap: (gap) => {
      if (chosen === null) return;
      quiet();
      setTool(null);
      setDim({
        edit: {
          id: chosen,
          title: "Mover",
          label: gapLabel(shown.doc, gap),
          current: gap.mm,
          command: (mm) => atGap(shown.doc, chosen, gap, mm) as Command,
        },
        at: null,
      });
    },
  });

  /** Lo elegido se ve en números al lado, salvo que la conversación espere algo de él. */
  const showPiece = (): void => {
    if (!wanted) setTab("propiedades");
  };
  const pick = (id: string | null, at?: Point): void => {
    if (aiming && id !== null && id !== aiming.id) {
      if (aiming.at === "center") {
        run({ verb: "align", id: aiming.id, with_id: id, axis: "center" });
      } else if (describePiece(shown.doc, id)?.kind === "wall") {
        run({ verb: "snap_to", id: aiming.id, target: { kind: "wall", wall_id: id } });
      }
      return;
    }
    if (aiming) return;
    if (id !== chosen) setTool(null);
    setPicked(id === null ? [] : [id]);
    if (id !== null) showPiece();
    // La pregunta sigue a la vista, pero ya no se habla de esa pieza.
    if (id === null) setDoubt((now) => now && { ...now, ids: [] });
    // Un recinto es el piso: ahí también hay un "acá". Una pieza ya dice de qué se habla.
    const floor = id === null || describePiece(shown.doc, id)?.kind === "space";
    setTouched(at && floor ? { id: id ?? FLOOR_ID, at } : null);
    setDim(null);
    setFinding(null);
  };

  const snap = (id: string, kind: SnapKind): void => {
    if (kind === "corner") run({ verb: "snap_to", id, target: { kind: "corner" } });
    else setAiming({ id, at: kind });
  };

  /** Lo que se trae de la librería va al plano o a la maqueta. En el render no se ve dónde queda. */
  const mayPlace =
    canDraw && now !== null && !locked && !plain && aiming === null && space !== "render";
  const placing = usePlacing({
    doc: shown.doc,
    free: mayPlace,
    preview: commands.preview,
    run: ({ command, ...placed }) => {
      quiet();
      const done = commands.propose(command, placedText(placed.product), [], undefined, placed);
      if (done) {
        setTool(null);
        setTouched(null);
        setPicked([placed.id]);
        showPiece();
      }
      return done;
    },
  });
  const pointAt = (x: number, y: number): Point | null =>
    (inScene ? scene : canvasRef).current?.pointAt(x, y) ?? null;
  const startPlacing = (product: Product, byHand = false): boolean => {
    if (!placing.start(product, byHand)) return false;
    letGo();
    quiet();
    return true;
  };
  /** Sin apuntar con la mano: lo más al medio que quepa en el recinto más grande. */
  const placeInMiddle = (): void => {
    const room = now?.drawing.rooms.toSorted((a, b) => b.area_m2 - a.area_m2)[0];
    const outline = room?.polygon ?? (bounds ? cornersOf(bounds) : []);
    if (placing.product) placing.dropFirst(placing.product, middleOut(outline));
  };
  // Viene de la ficha o del buscador, con un producto elegido para este plano.
  const bringNow = useEffectEvent((bring: Product | "gone"): void => {
    window.history.replaceState(null, "", window.location.pathname);
    if (bring === "gone") return setProblem("Ese equipo ya no está en la librería.");
    const why = whyNot(bring);
    if (why) return setProblem(why.message);
    setShelf(window.innerWidth >= PHONE_PX);
    if (!startPlacing(bring)) setProblem("Todavía no se puede poner. Elíjalo de la lista.");
  });
  const { bring } = props;
  useEffect(() => {
    if (!bring) return;
    const soon = setTimeout(() => bringNow(bring), 0);
    return () => clearTimeout(soon);
  }, [bring]);

  /** Lo que se marcó o se eligió, para que "esto" y "acá" se entiendan. */
  const about = (): string[] => (held.length > 0 ? held : (doubt?.ids ?? []));

  const isNew = (said: string, ids: readonly string[]): boolean =>
    startsNew(said, plan.messages, ids.length === 1);

  /** La frase la lee la IA completa, con la conversación. */
  const toReader = async (
    said: string,
    photo: PreparedPhoto | null,
    ids = about(),
  ): Promise<boolean> => {
    quiet();
    setLooking(null);
    setDraft({ said, photo: photo?.url ?? null, about: ids });
    const seen = await commands.settled();
    if (seen === null) {
      setDraft(null);
      return false;
    }
    const reply = await ask(`/api/planos/${plan.id}/mensajes`, {
      method: "POST",
      body: messageForm({
        said,
        photo: photo?.blob ?? null,
        seen,
        // Responder la pregunta abierta no acepta nada; un pedido nuevo da por bueno lo anterior.
        answers: photo === null && isNew(said, ids) ? null : openQuestion(plan.messages),
        about: ids,
      }),
    });
    if (!reply.ok) {
      setDraft(null);
      setProblem(reply.message);
      // La pantalla quedó atrás: se muestra la última versión y lo escrito sigue en la caja.
      if (reply.code === "STALE") refresh();
      return false;
    }
    // Repetido: el mensaje ya había llegado, y no viene otro que se lleve el borrador.
    setDraft((now) => (now && !reply.repeated ? { ...now, sent: true } : null));
    await check();
    return true;
  };

  /** Lo último que se conversó, para que "no, la segunda" se entienda. */
  const turns = useRef<Turn[]>([]);
  const remembered = (said: string, answer: string, ids: string[]): void => {
    const turn = { said: said.slice(0, 500), answer: answer.slice(0, 800), ids: ids.slice(0, 20) };
    turns.current = [...turns.current, turn].slice(-MAX_TURNS);
  };

  /**
   * Una frase corta sobre lo que está en pantalla. Lo que no se entiende pasa a la IA completa, o a
   * `otherwise` si alguien más la puede contestar.
   */
  const order = async (
    said: string,
    otherwise?: () => Promise<boolean | null>,
  ): Promise<boolean> => {
    const ids = about();
    const from = lookFrom();
    const here = spot;
    const asked = doubt?.heard && !doubt.cannot ? `${doubt.heard}. ${doubt.text}` : undefined;
    // Quien lee la frase completa no vio la pregunta: va con ella.
    const whole = asked ? `${asked} ${said}`.slice(0, 2000) : said;
    quiet();
    setLooking(null);
    setDraft({ said, photo: null, about: ids });
    const seen = await commands.settled();
    if (seen === null) {
      setDraft(null);
      return false;
    }
    const reply = await ask<Ordered>(`/api/planos/${plan.id}/orden`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        said,
        selected: ids,
        view: from,
        seen,
        ...(here
          ? { hit: { entity_id: here.id, point: { x: here.at.x, y: here.at.y, z: 0 } } }
          : {}),
        ...(asked ? { asked: asked.slice(0, 300) } : {}),
        recent: turns.current,
      }),
    });
    if (!reply.ok) {
      if (reply.code === "ORDERS_NOT_READY" || reply.code === "UNKNOWN_PIECE") {
        return toReader(whole, null, ids);
      }
      setDraft(null);
      setProblem(reply.message);
      if (reply.code === "STALE") refresh();
      return false;
    }
    const answer = reply.data;
    const correction = answer.correction_id ?? undefined;
    const talked = componentTalk({ said, doc: shown.doc, selected: ids, recent: turns.current });
    const on = ids.length > 0 ? ids : (talked?.ids ?? []);
    switch (answer.kind) {
      case "proposed":
        setTouched(null);
        remembered(said, answer.said, on);
        // El borrador se queda hasta que llega el plano con la propuesta.
        setDraft((now) => (now && !reply.repeated ? { ...now, sent: true } : null));
        refresh();
        return true;
      case "escalate": {
        const other = (await otherwise?.()) ?? null;
        if (other !== null) return other;
        // Quien lee el plano solo sabe del plano: lo demás lo contesta la maqueta.
        return space !== "plano" && !aboutPlan(said, ids.length > 0)
          ? notUnderstood(said, space, ids)
          : toReader(whole, null, ids);
      }
      case "control":
        setDraft(null);
        return decide(answer.action === "accept" ? "aceptar" : "deshacer");
      case "question":
        setDraft(null);
        // La frase dio por buena la propuesta anterior aunque falte una respuesta.
        if (answer.seen !== undefined) {
          commands.accepted(answer.seen);
          refresh();
        }
        setDoubt({
          text: answer.text,
          options: answer.options,
          ids,
          heard: said,
          correction,
          // Se eligen también en la conversación: nunca "¿cuál de estas?" sin mostrarlas.
          aside: tell(said, answer.text, on, answer.options),
        });
        return true;
      case "cannot":
        setDraft(null);
        setDoubt({
          text: answer.message,
          options: [],
          ids,
          heard: said,
          cannot: true,
          final: answer.final,
        });
        tell(said, answer.message, on);
        return true;
    }
  };

  /** Lo que contesta la maqueta o el render queda también en la conversación. */
  const note = (said: string, answer: string, options: Doubt["options"] = []): number => {
    const id = asideCount.current;
    asideCount.current += 1;
    const after = plan.messages.at(-1)?.id ?? null;
    setAsides((before) => [...before, { id, after, said, answer, options }]);
    return id;
  };
  /** Lo contesta, y lo recuerda para la frase que viene. */
  const tell = (
    said: string,
    answer: string,
    ids: string[],
    options: Doubt["options"] = [],
  ): number => {
    remembered(said, withOptions(answer, options), ids);
    return note(said, answer, options);
  };
  /** Pregunta en la franja y en la conversación, con las mismas opciones para tocar. */
  const wonder = (said: string, text: string, options: Doubt["options"], heard = said): true => {
    setDraft(null);
    setDoubt({ text, options, ids: about(), heard, aside: note(said, text, options) });
    return true;
  };

  /** Propone terminaciones. Un equipo de marca no se toca: se ofrece cambiarlo o copiarlo. */
  const proposeFinish = (said: string, ops: readonly Op[]): boolean => {
    const doc = shown.doc as unknown as PlanDoc;
    const products = scene.current?.products() ?? [];
    const brand = lockedIn(doc, ops, products);
    const whole = brand ? null : wholeOnly(doc, ops, products);
    if (whole) {
      const text = `El 3D de «${whole.label}» viene de una sola pieza: no puedo cambiar solo esa parte. ¿Se lo pongo entero?`;
      return wonder(said, text, finishOptions([{ label: "A la pieza entera", ops: whole.ops }]));
    }
    // Lo que sigue habla de esta terminación, y no de la pieza que se cambió antes por partes.
    remembered(said, "Le propuse una terminación.", []);
    if (!brand) return run({ verb: "raw", ops: [...ops] }, said);
    const { text, options } = lockedAnswer({ doc: shown.doc, id: brand.id, products, then: ops });
    // Sin otro que quepa, se busca en la librería.
    const others = options.length > 1;
    return wonder(said, text, [
      ...(others ? [] : [{ label: "Elegir otro modelo", pick: brand.id, shelf: true as const }]),
      ...options,
    ]);
  };
  const finishOptions = (
    options: ReadonlyArray<{ label: string; ops: readonly Op[] }>,
  ): Doubt["options"] =>
    options.map(({ label, ops }) => ({ label, command: { verb: "raw", ops: [...ops] } }));

  /** Las que se eligen en Propiedades. Son un cambio del plano como cualquier otro. */
  const putFinishes = (ops: readonly FinishOp[], said: string): void => {
    const real = planOps(shown.doc as unknown as PlanDoc, ops);
    if (real.length > 0) proposeFinish(said, real);
  };

  /** Una respuesta corta a lo que se acaba de decir. null: no lo es. */
  const followFinish = (said: string): boolean | Promise<boolean> | null => {
    const open = doubt && !doubt.cannot && !doubt.strokes && !doubt.place ? doubt : null;
    const options = open?.options ?? [];
    const follow = followUp(said, options, pending);
    if (!follow) return null;
    switch (follow.kind) {
      case "choose": {
        const option = options[follow.index];
        if (option) clearUp(option);
        return true;
      }
      case "which":
        return wonder(said, `¿Cuál prefiere? ${open?.text ?? ""}`.trim(), options, open?.heard);
      case "unseen": {
        if (options.length > 0) {
          return wonder(
            said,
            "Todavía no lo pongo: falta que elija una de estas.",
            options,
            open?.heard,
          );
        }
        const last = lastFinish(plan.messages, shown.doc as unknown as PlanDoc);
        const finishes = shown.order?.commands.some(
          (command) =>
            command.verb === "raw" && command.ops.some((op) => /^(?:finish|zone)\./.test(op.op)),
        );
        if (pending ? !finishes : last.length === 0) return null;
        quiet();
        scene.current?.reveal();
        const what = pending ? shown.said : plan.messages.at(-1)?.reply?.understood;
        note(
          said,
          `${pending ? "Está propuesto, y falta que lo acepte" : "Ya está puesto"}: ${what ?? ""} Le muestro la maqueta entera para que lo vea. Si no es eso, dígame qué parte es.`,
        );
        return true;
      }
      case "accept":
        return decide("aceptar");
      case "waiting":
        note(said, "Está propuesto. Si le gusta, diga «ok» o toque «Está bien».");
        return true;
      case "none":
        quiet();
        note(said, "Bien, no cambié nada.");
        return true;
      case "nothing":
        quiet();
        note(said, "Bien. No queda nada por aceptar: está todo guardado.");
        return true;
    }
  };

  const finishAround = () => {
    const from = lookFrom();
    const hit = from.kind === "scene" ? from.hit : undefined;
    const last = lastFinish(plan.messages, shown.doc as unknown as PlanDoc);
    const around = {
      plan: shown.doc as unknown as PlanDoc,
      view: from,
      hit,
      selected: held,
      last:
        commands.ahead || pending
          ? finishTargets(shown.order?.commands, shown.doc as unknown as PlanDoc)
          : last,
    };
    return around;
  };
  /** Las reglas la entienden completa, sin que sobre nada. */
  const finishReads = (said: string): boolean =>
    inScene && readForAll(said, finishAround())?.kind === "ops";

  /** Una frase sobre terminaciones. null: habla de otra cosa. */
  const finish = async (said: string): Promise<boolean | null> => {
    const around = finishAround();
    const answer = readForAll(said, around);
    const turns = turnsOf(plan.messages, asides);
    if (!answer) {
      // "Un poco más cálido" después de una terminación todavía habla de ella.
      const follows =
        (around.last.length > 0 || (doubt?.aside !== undefined && !doubt.cannot)) &&
        said.trim().split(/\s+/).length <= 8 &&
        !asksWall(said) &&
        !ordersPiece(said, chosen !== null) &&
        !/\d.*\b(?:derecha|izquierda)\b/.test(said);
      if (!follows || saysUndo(said)) return null;
    } else if (answer.kind === "ops") {
      if (answer.ops.length > 0) return proposeFinish(said, answer.ops);
      quiet();
      note(said, answer.said);
      return true;
    } else if (answer.kind === "question") {
      quiet();
      return wonder(said, answer.text, finishOptions(answer.options));
    }

    // Las reglas entendieron una parte, o nada: lo lee completo la IA chica.
    const partial = answer;
    quiet();
    setDraft({ said, photo: null, about: about() });
    const seen = await commands.settled();
    if (seen === null) {
      setDraft(null);
      return false;
    }
    const { view, hit: touchedAt, selected, last: before } = around;
    const reply = await ask<FinishReading>(`/api/planos/${plan.id}/terminacion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        said: said.slice(0, 600),
        seen,
        view,
        selected,
        last: before.slice(0, 20),
        turns,
        ...(touchedAt ? { hit: touchedAt } : {}),
      }),
    });
    setDraft(null);
    if (!reply.ok) {
      setProblem(reply.message);
      if (reply.code === "STALE") refresh();
      return false;
    }
    const read = reply.data;
    if (read.kind === "ops") return proposeFinish(said, read.ops);
    if (read.kind === "question") return wonder(said, read.text, finishOptions(read.options));
    if (!partial || read.kind === "other") return null;
    const best = partial.best && partial.best.ops.length > 0 ? [partial.best] : [];
    return wonder(said, leftText(partial.left, best.length > 0), finishOptions(best));
  };

  /** "Ok": acepta lo propuesto, recuerda lo que falta elegir o dice que no hay nada pendiente. */
  const okay = (said: string): boolean | Promise<boolean> => {
    if (commands.question) {
      note(said, withOptions("Falta que elija una.", commands.question.options));
      return true;
    }
    if (doubt && !doubt.cannot) {
      const aside = note(said, `Falta que elija una. ${doubt.text}`, doubt.options);
      setDoubt({ ...doubt, aside });
      return true;
    }
    if (pending) return decide("aceptar");
    quiet();
    note(said, "Listo. No queda nada pendiente: dígame qué más cambiamos.");
    return true;
  };

  /** La maqueta o el render no lo entendió. Con un toque se lo puede mandar igual a la IA. */
  const notUnderstood = (
    said: string,
    where: "maqueta" | "render",
    ids: string[] = [],
  ): boolean => {
    const text = sceneHelp(where);
    setDraft(null);
    setDoubt({ text, options: [], ids, heard: said, cannot: true });
    note(said, text);
    return true;
  };

  /** "Renderiza", "saca una foto": sirve desde cualquier modo. */
  const render = (said: string, wanted: RenderAsk): boolean => {
    const photo = wanted.kind === "photo" || (wanted.kind === "render" && space === "render");
    if (space !== "render" && !go("render")) return false;
    quiet();
    // Con la foto contesta el render, que es quien sabe si la pudo empezar.
    if (photo && !pending) setPhotoAsked(said);
    else {
      note(
        said,
        photo
          ? "Falta aceptar o deshacer el cambio. Después le saco la foto."
          : "Este es el render. Puede moverse por dentro y sacar una foto.",
      );
    }
    return true;
  };

  /** Lo escrito y lo hablado siguen el mismo camino. */
  const send = async (words: string, photo: PreparedPhoto | null): Promise<boolean> => {
    // Con una parte tocada en el diseñador, lo que dice es de ella.
    const said = partQuote ? forPart(words, shown.doc, partQuote.name) : words;
    // Lo recuperado ya está en la caja: que no vuelva a aparecer si la caja se abre de nuevo.
    setUnsent((before) => ({ ...before, text: "" }));
    // Lo que conteste se lee en la conversación.
    setTab("conversacion");
    setFinding(null);
    // Con una pregunta a la vista, "cancela" la deja atrás: no deshace lo que ya estaba dado por bueno.
    if (photo === null && saysCancel(words)) {
      if (doubt !== null || asking !== null) {
        quiet();
        note(words, "Listo, no cambié nada.");
        return true;
      }
      if (openQuestion(plan.messages) !== null) return toReader(words, photo);
    }
    // Una terminación no contesta la pregunta del plano: se pone igual y la pregunta sigue ahí. Pero
    // "¿Hacia dónde abre? Hacia arriba" es una respuesta, aunque suene a terminación.
    // Un "sí" a lo que se le preguntó recién sobre su frase tampoco es para la pregunta de antes.
    const replying = doubt?.heard !== undefined && !doubt.cannot;
    const free = photo === null && (replying || !answersOpen(said, plan.messages));
    const open = openQuestion(plan.messages) !== null;
    // "Saca una foto del piso de porcelanato" no saca el porcelanato.
    const wanted = free && props.scene && now ? askRender(said) : null;
    if (wanted) return render(said, wanted);
    const paints = free && inScene && now && !locked && !aboutLight(said) && !asksPhoto(said);
    if (free && inScene && now && !locked && !open) {
      const followed = followFinish(said);
      if (followed !== null) return followed;
    }
    if (free && now && justOk(said) && !open) return okay(said);
    // De qué está hecha una pieza y cómo está armada lo lee la IA, con lo que se ha conversado. Lo que
    // las terminaciones entienden completo en la maqueta se pone al tiro, sin preguntarle.
    const inside =
      free && now
        ? componentTalk({ said, doc: shown.doc, selected: about(), recent: turns.current })
        : null;
    const first = !inside || inside.finish || finishReads(said);
    if (paints && first) {
      const finished = await finish(said);
      if (finished !== null) return finished;
    }
    if (inside) return order(said, paints && !first ? () => finish(said) : undefined);
    // Un pedido nuevo va por su camino y la pregunta queda atrás.
    if (free && now && open && (replying || isNew(said, about()))) return order(said);
    if (free && now && space !== "plano" && open) {
      // Quien contesta la pregunta no sabe desde dónde se mira la maqueta.
      if (ordersPiece(said, chosen !== null)) return order(said);
      // Algo corto ("a la izquierda") todavía puede ser la respuesta.
      const short = said.trim().split(/\s+/).length <= 3;
      if (!short && !aboutPlan(said, chosen !== null)) return notUnderstood(said, space);
    }
    if (photo !== null || !now || said.trim() === "" || open) {
      return toReader(said, photo);
    }
    return order(said);
  };

  /** Lo que se dijo no está escrito en ninguna parte: si no se pudo mandar, queda en la caja. */
  const say = async (said: string, how = send): Promise<void> => {
    if (await how(said, null)) return;
    setUnsent((before) => ({ text: said, count: before.count + 1 }));
    write();
  };

  /** Marcas hechas mientras se guardaba algo que no cambia el dibujo: se leen al terminar. */
  const waiting = useRef<Array<{ result: Reading; marks: Stroke[] }>>([]);
  const readMark = (result: Reading, marks: Stroke[]): void => {
    if (deciding === "aceptar" || deciding === "reintentar") {
      waiting.current.push({ result, marks });
      return;
    }
    // Al deshacer o volver atrás el plano es otro: lo marcado puede ya no estar.
    if (deciding !== null) {
      ink.current?.dismiss(marks);
      setProblem("Todavía estaba guardando lo anterior. Haga la marca de nuevo.");
      return;
    }
    switch (result.kind) {
      case "command":
        run(result.command);
        return;
      case "select":
        quiet();
        setTool(null);
        setDim(null);
        // Lo rodeado es de lo que se habla ahora: un "acá" de antes ya no cuenta.
        setTouched(null);
        if (result.ids.length === 1) showPiece();
        else setTab("conversacion");
        return setPicked(result.ids);
      case "ask":
        quiet();
        return setDoubt({
          text: result.text,
          options: result.options,
          ids: [],
          strokes: marks,
          ...(result.place ? { place: result.place } : {}),
        });
      case "unknown":
        quiet();
        return setDoubt({
          text: "No entendí esa marca. Dígame qué quiere hacer, o toque la pieza.",
          options: result.nearby.slice(0, 4).flatMap((id) => {
            const info = describePiece(shown.doc, id);
            return info ? [{ label: info.name, pick: id }] : [];
          }),
          ids: result.nearby,
          strokes: marks,
        });
    }
  };
  const readHeld = useEffectEvent((): void => {
    const held = waiting.current.splice(0);
    for (const { result, marks } of held) readMark(result, marks);
    // Leer la marca limpia los avisos, y que no se guardó lo anterior se tiene que saber.
    if (held.length > 0 && problem !== null) setProblem(problem);
  });
  useEffect(() => {
    if (deciding === null) readHeld();
  }, [deciding]);
  /** Lo que rodeó en la maqueta. */
  const lasso = (ids: readonly string[]): void => {
    if (!aiming) readMark({ kind: "select", ids: [...ids] }, []);
  };
  /** Rodeó algo en el plano partiendo de lo que ya estaba elegido: se lee igual que cualquier marca. */
  const lassoPlan = (loop: readonly Point[], pxPerMm: number): void => {
    const points = loop.map((at, index) => ({ ...at, p: 0.5, t: index }));
    const found = recognise([{ id: "lazo", pointer: "pen", points }], shown.doc, { pxPerMm });
    if (found.kind === "select") readMark(found, []);
  };
  const clearUp = (option: Doubt["options"][number]): void => {
    if (!doubt) return;
    const { heard, correction } = doubt;
    if (option.command) {
      run(option.command, heard ? `${heard} (${option.label})` : undefined, correction);
    } else {
      clearDoubt();
      if (option.pick) {
        setPicked([option.pick]);
        showPiece();
      }
      if (option.shelf) setShelf(true);
    }
  };

  /** Hace algo en el servidor y trae el plano de nuevo. true: resultó. */
  const settle = async (
    what: Deciding,
    act: (seen: string) => ReturnType<typeof ask>,
  ): Promise<boolean> => {
    quiet();
    setDeciding(what);
    const seen = await commands.settled();
    const reply = seen === null ? null : await act(seen);
    if (reply && !reply.ok) setProblem(reply.message);
    if (reply?.ok && reply.again) setProblem("Eso ya había quedado hecho.");
    if (reply) commands.decided();
    // No quedó guardado: se muestra así al tiro, sin esperar un plano que quizás no llegue.
    if (!reply?.ok) setDeciding(null);
    startTransition(() => {
      router.refresh();
      setDeciding(null);
    });
    return reply?.ok ?? false;
  };
  const post = (path: string, body: unknown): ReturnType<typeof ask> =>
    ask(`/api/planos/${plan.id}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const decide = (decision: "aceptar" | "deshacer"): Promise<boolean> => {
    setTool(null);
    setDim(null);
    return settle(decision, (seen) => post("decidir", { decision, seen }));
  };
  const wrong = async (): Promise<void> => {
    let proposal = "";
    setTool(null);
    const done = await settle("deshacer", (seen) => {
      proposal = seen.split("|")[1] ?? "";
      return post("decidir", { decision: "deshacer", seen });
    });
    if (done) setAsking(proposal);
  };
  const tellWrong = (kind: WrongKind): void => {
    // Aprender es secundario: si no llega, no se le interrumpe por eso.
    if (asking)
      void post("aprender", { proposal: asking, ...(kind === "other" ? {} : { wrong: kind }) });
    setAsking(null);
    if (kind === "other") write();
  };
  const restore = async (version: string): Promise<void> => {
    if (await settle("volver", (seen) => post("restaurar", { version, seen }))) setLooking(null);
  };
  const retry = async (): Promise<void> => {
    setProblem(null);
    setDeciding("reintentar");
    const reply = await ask(`/api/planos/${plan.id}/reintentar`, { method: "POST" });
    if (!reply.ok) setProblem(reply.message);
    await check();
    setDeciding(null);
  };

  const keep = async (text: string): Promise<string | null> => {
    const failed = await remember(text);
    setLessonProblem(failed);
    if (failed === null) refresh();
    return failed;
  };

  const openPanel = (next: Tab): void => {
    setTab(next);
    setPanel("open");
  };
  const write = (): void => {
    openPanel("conversacion");
    setWriting((count) => count + 1);
  };
  const look = (id: string): void => {
    setSpace("plano");
    letGo();
    quiet();
    setLooking(plan.versions.find((version) => version.id === id)?.current ? null : id);
  };

  /** Entre el plano, la maqueta y el render. Lo elegido y lo propuesto se mantienen. */
  const go = (next: Space): boolean => {
    // Una marca recién hecha se lee antes de irse. Si no se entendió, primero se responde.
    if (next !== "plano" && ink.current?.finish()) return false;
    if (doubt?.strokes) clearDoubt();
    setStrokes(0);
    setDrawing(false);
    setBefore(false);
    setLooking(null);
    setFinding(null);
    setTool(null);
    setDim(null);
    setPhotoAsked(null);
    if (next === "render") placing.stop();
    // En el render no se ve qué está elegido: una tecla o un "córrelo" cambiaría algo sin querer.
    if (next === "render") letGo();
    setSpace(next);
    return true;
  };

  const canUndo = pending || plan.canUndo || strokes > 0;
  /** Lo último que hizo: si es una marca sin responder, se borra ella y no una versión guardada. */
  const undo = (): void => {
    if (doubt?.strokes) clearDoubt();
    else if (strokes === 0 || !ink.current?.undo()) {
      setStrokes(0);
      if (pending || plan.canUndo) void decide("deshacer");
    }
  };
  const escape = (): void => {
    if (putBack()) return;
    if (placing.product) return placing.stop();
    if (before) setBefore(false);
    else if (looking !== null) setLooking(null);
    else if (strokes > 0 && !doubt) ink.current?.undo();
    else if (aiming) setAiming(null);
    else if (dim) setDim(null);
    else if (tool) setTool(null);
    else if (asking !== null || doubt || commands.question || finding !== null) quiet();
    else letGo();
  };
  const onKey = useEffectEvent((event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : null;
    const shortcut = shortcutOf(event, {
      typing: target?.closest("input, textarea, select") != null,
      onControl: target?.closest("button, a, summary") != null,
      selected: chosen !== null && !plain && !aiming,
      // Eligiendo dónde va un equipo, Enter no acepta lo anterior.
      pending: pending && !plain && placing.product === null,
    });
    if (!shortcut) return;
    if (shortcut.kind === "escape") return escape();
    event.preventDefault();
    if (locked || plain) return;
    if (shortcut.kind === "accept") void decide("aceptar");
    else if (shortcut.kind === "undo") {
      if (canUndo) undo();
    } else if (chosen !== null) {
      run(
        shortcut.kind === "delete"
          ? { verb: "delete", id: chosen }
          : { verb: "move_by", id: chosen, direction: shortcut.direction, mm: shortcut.mm },
      );
    }
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const currentId = plan.versions.find((version) => version.current)?.id ?? null;

  // ---------- La pantalla ----------

  const photo = plan.messages.findLast((message) => message.hasPhoto);
  const photoUrl = draft?.photo ?? (photo ? `/api/planos/${plan.id}/foto/${photo.id}` : null);
  const area = now?.drawing.rooms.reduce((sum, room) => sum + room.area_m2, 0) ?? 0;
  const meta = [
    `Versión ${proposed ? plan.version + 1 : plan.version}`,
    area > 0 ? squareMetres(area) : null,
    pending ? "Propuesta" : now ? "Borrador" : null,
  ].filter((part): part is string => part !== null);

  const drawHint = drawing && strokes === 0;
  const panelState: PanelState = panel === "auto" && wanted ? "open" : panel;
  const notice = problem ?? commands.problem;
  // Con la conversación a la vista, los avisos van ahí, al lado de lo que se escribió.
  const inChat = panelState === "open" && tab === "conversacion";

  const marked =
    pointed?.ids ?? commands.question?.ids ?? (doubt ? doubt.ids : held.length > 1 ? held : []);
  const footer = !now ? null : !online ? (
    <NoteStrip>
      <span className="font-semibold">Sin conexión.</span> Puede mirar el plano. Para cambiarlo hay
      que esperar a que vuelva internet.
    </NoteStrip>
  ) : notice && !(problem && inChat) ? (
    <ProblemStrip
      text={notice}
      onClose={() => {
        setProblem(null);
        commands.clearProblem();
      }}
    />
  ) : placing.product ? (
    <NoteStrip>
      <span className="text-ink-soft">
        {placing.ghost?.problem ?? "Lo que ponga queda en azul hasta que lo acepte."}
      </span>
    </NoteStrip>
  ) : looking !== null ? null : commands.question ? (
    <QuestionStrip
      text={commands.question.text}
      options={commands.question.options}
      disabled={locked}
      onChoose={(option) => {
        const { said, correction } = commands.question ?? {};
        run(option.command, said, correction);
      }}
      onClose={commands.dismiss}
    />
  ) : doubt?.place ? (
    <PlaceStrip
      text={doubt.text}
      disabled={locked}
      onName={(name) => run(placeCommand(doubt.place as Place, name))}
      onClose={clearDoubt}
    />
  ) : doubt ? (
    <QuestionStrip
      heard={doubt.heard}
      text={doubt.text}
      options={doubt.final ? [] : doubt.cannot ? [{ label: "Que lo vea la IA" }] : doubt.options}
      close={doubt.cannot ? "Cerrar" : doubt.strokes ? "Borrar la marca" : "Ninguna"}
      disabled={locked}
      onChoose={(option) => {
        if (doubt.cannot && doubt.heard) void say(doubt.heard, toReader);
        else clearUp(option);
      }}
      onClose={clearDoubt}
    />
  ) : asking !== null ? (
    <WrongStrip onChoose={tellWrong} onClose={() => setAsking(null)} />
  ) : working ? (
    <NoteStrip>
      <Progress job={job} first={false} said={draft?.said ?? ""} />
    </NoteStrip>
  ) : held.length > 1 ? (
    <NoteStrip>
      <span className="font-semibold">{held.length} piezas elegidas.</span> Diga o escriba qué
      quiere hacer con ellas.
    </NoteStrip>
  ) : pending ? (
    <ProposalStrip
      said={
        // Un cambio por partes se lee entero: ahí dice también lo que no se pudo.
        shown.order?.commands.some((command) => command.verb === "set_component")
          ? (shown.said ?? "")
          : firstSentence(shown.said ?? "")
      }
      blue={change.changed.length > change.demolished}
      removes={change.ghosts !== null}
      demolishes={change.demolished > 0}
    />
  ) : drawHint ? (
    inScene ? (
      <NoteStrip>
        <span className="font-semibold">Rodee lo que quiere cambiar</span> con el lápiz o el mouse,
        y después dígalo. El dedo sigue girando la maqueta.
      </NoteStrip>
    ) : (
      <NoteStrip>
        <span className="font-semibold">Dibuje sobre el plano</span> con el lápiz o el mouse. Una
        cruz borra, una flecha mueve y un círculo elige. El dedo solo mueve el plano.
      </NoteStrip>
    )
  ) : lesson && canDraw ? (
    <LessonStrip
      text={lesson}
      problem={lessonProblem}
      onRemember={() => void keep(lesson)}
      onDrop={dropLesson}
    />
  ) : canDraw ? (
    // Siempre hay una franja: si apareciera y se fuera, el plano cambiaría de tamaño con cada toque.
    <NoteStrip>
      <span className="text-ink-soft">
        {chosen
          ? `${quotesOf(shown.doc, [chosen])[0]?.name}: elija qué hacer, o dígalo.`
          : space === "render"
            ? "Arrastre para mirar y junte dos dedos para caminar. Diga qué quiere cambiar."
            : "Toque una pieza para cambiarla, o diga qué quiere."}
      </span>
    </NoteStrip>
  ) : null;

  const banner =
    lookedAt !== null ? (
      <Banner text={`Está mirando la versión ${lookedAt.seq}. No es la de ahora.`}>
        {canDraw ? (
          <Button
            type="button"
            variant="outline"
            className="text-ink"
            disabled={locked}
            onClick={() => void restore(lookedAt.id)}
          >
            Volver a esta
          </Button>
        ) : null}
        <BannerButton onPress={() => setLooking(null)}>Ver la de ahora</BannerButton>
      </Banner>
    ) : aiming ? (
      <Banner
        text={
          aiming.at === "wall"
            ? "Toque el muro al que quiere pegarla."
            : "Toque la pieza con la que quiere centrarla."
        }
      >
        <BannerButton onPress={() => setAiming(null)}>Cancelar</BannerButton>
      </Banner>
    ) : placing.product && !placing.dragging ? (
      // Con la pieza en la mano no aparece: correría el plano debajo del dedo.
      <Banner
        text={placing.ghost?.problem ?? `Toque dónde va: ${placedText(placing.product).slice(6)}.`}
      >
        <BannerButton onPress={placeInMiddle}>Al medio</BannerButton>
        <BannerButton onPress={placing.stop}>Cancelar</BannerButton>
      </Banner>
    ) : null;

  /** Junto a la pieza, sin tapar las manillas que tiene alrededor. */
  const clear = ({ frame, boxOf }: Placing): Placing => ({
    frame,
    boxOf: (id) => {
      const box = boxOf(id);
      if (!box || !mover.hold) return box;
      return {
        x0: box.x0 - AROUND_PX,
        y0: box.y0 - AROUND_PX,
        x1: box.x1 + AROUND_PX,
        y1: box.y1 + AROUND_PX,
      };
    },
  });
  // Con la pieza en la mano no hay tarjetas: taparían dónde va a quedar.
  const cards = (place: Placing): ReactNode =>
    // Marcando tampoco: el próximo lazo tiene que poder pasar por ahí.
    inHand !== null || placing.product || drawing ? null : (
      <PieceCards
        doc={shown.doc}
        selected={chosen}
        tool={tool}
        dim={dim}
        place={clear(place)}
        strip={
          panelState === "closed" || tab !== "propiedades"
            ? "always"
            : panelState === "auto"
              ? "phone"
              : "never"
        }
        magnet={mover.magnet}
        onMagnet={setMagnet}
        disabled={locked}
        onCommand={run}
        onTool={setTool}
        onSnap={snap}
        onClose={() => (dim && chosen ? setDim(null) : letGo())}
      />
    );

  return (
    <main className="flex h-[var(--app-height,100dvh)] flex-col overflow-x-hidden overflow-y-auto">
      <DeskHeader
        name={plan.name}
        meta={meta}
        space={space}
        onSpace={props.scene && now ? go : null}
        onPanel={panelState === "closed" ? () => openPanel(tab) : null}
        quote={now ? `/entregas/${plan.id}` : null}
      >
        {now ? (
          <Button asChild variant="outline" className="border-ink/14 px-3">
            <Link href={`/planos/${plan.id}/laminas`} title="Elevaciones, cortes y fabricación">
              Láminas
            </Link>
          </Button>
        ) : null}
        {canDraw && now
          ? (["pdf", "dxf", "ifc"] as const).map((format) => (
              <ExportButton
                key={format}
                planId={plan.id}
                seen={plan.seen}
                format={format}
                disabled={locked || commands.saving || commands.ahead}
                pending={plan.pendingId !== null}
                savedPlan={hasPlan(plan.base)}
                onExport={() => setExported(plan.seen)}
              />
            ))
          : null}
      </DeskHeader>

      {/* Con la letra muy grande no cabe todo: el plano conserva su alto y la página baja. Con el
          teclado abierto, no: ahí importa ver lo que escribe. */}
      <div className="flex min-h-0 flex-1 max-lg:min-h-[34rem] max-lg:flex-col max-lg:has-[:is(textarea,input):focus]:min-h-0">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col max-lg:min-h-fit max-lg:has-[:is(textarea,input):focus]:min-h-0">
          <div className="relative flex min-h-0 min-w-0 flex-1 max-lg:min-h-fit max-lg:has-[:is(textarea,input):focus]:min-h-0">
            {shelf && canDraw && now && space !== "render" ? (
              <LibraryPanel
                planId={plan.id}
                placing={placing.product?.id ?? null}
                dragging={placing.dragging}
                disabled={!mayPlace}
                onPick={(product) => {
                  if (placing.product?.id === product.id) placing.stop();
                  else if (startPlacing(product) && window.innerWidth < PHONE_PX) setShelf(false);
                }}
                onTake={(product) => startPlacing(product, true)}
                onMove={(product, at) => placing.see(product, pointAt(at.x, at.y))}
                onDrop={(product, at) => placing.drop(product, pointAt(at.x, at.y), true)}
                onCancel={placing.stop}
                onClose={() => {
                  placing.stop();
                  setShelf(false);
                }}
              />
            ) : null}
            <Sheet
              drawn={now !== null}
              photo={looking === null ? photoUrl : null}
              compare={pending && saves === null}
              working={working || deciding !== null}
              before={past && looking === null ? { showing: comparing, show: setBefore } : null}
              onReview={
                looking === null
                  ? () => {
                      setFinding(null);
                      setReviewing(true);
                      openPanel("revision");
                    }
                  : null
              }
              found={looking === null ? found : 0}
              pointing={pointed !== null}
              tools={
                strokes > 0 && !plain ? (
                  <EraseStrokeButton count={strokes} onErase={() => ink.current?.undo()} />
                ) : null
              }
              banner={banner}
              footer={footer}
              scene={
                sculpting ? (
                  <Designer
                    doc={shown.doc}
                    base={pending ? shown.base : shown.doc}
                    id={designing.id}
                    part={designing.part}
                    disabled={locked}
                    onPart={(part) => setDesign({ id: designing.id, part })}
                    onCommand={(command, said) => void run(command, said, undefined, true)}
                    onClose={() => setDesign(null)}
                  />
                ) : inScene && props.scene ? (
                  <>
                    <ScenePane
                      onPick={pick}
                      floating={(place) =>
                        aiming || !canDraw || space === "render" ? null : cards(place)
                      }
                    >
                      {(onPick) =>
                        props.scene?.({
                          planId: plan.id,
                          mode: space === "render" ? "render" : "maqueta",
                          revision: currentId,
                          photoAsked: photoAsked !== null,
                          onPhotoAnswer: (answer) => {
                            if (photoAsked !== null) note(photoAsked, answer);
                            setPhotoAsked(null);
                          },
                          onRender: () => go("render"),
                          onBring:
                            canDraw && !locked
                              ? (ops) =>
                                  run({ verb: "raw", ops }, "Terminaciones que tenía este equipo")
                              : undefined,
                          onFix: (id) => {
                            if (!go("maqueta")) return;
                            if (id !== null) setPicked([id]);
                            openPanel("propiedades");
                          },
                          plan: shown.base,
                          proposal: placing.ghost?.doc ?? (pending ? shown.doc : null),
                          misfit: placing.ghost?.doc === null ? placing.ghost.outline : null,
                          selected: chosen,
                          marked: held,
                          drawing,
                          onLasso: lasso,
                          mover:
                            placing.product || drawing
                              ? { ...mover, hold: null, can: () => false }
                              : mover,
                          onPick,
                          handle: scene,
                        })
                      }
                    </ScenePane>
                    <PlaceLayer placing={placing} pointAt={pointAt} />
                  </>
                ) : null
              }
            >
              {(zoom) =>
                canvas && bounds ? (
                  <>
                    <PlanCanvas
                      handle={canvasRef}
                      ghost={placing.ghost}
                      name={plan.name}
                      plan={canvas}
                      bounds={bounds}
                      changed={plain ? NOTHING : change.changed}
                      ghosts={plain ? null : change.ghosts}
                      traces={plain ? NOTHING : change.traces}
                      selected={plain ? null : chosen}
                      marked={plain ? NOTHING : marked}
                      // Con algo en la mano o a medio dibujar, los números estorban.
                      {...(plain || drawing || aiming || placing.product || held.length > 0
                        ? {}
                        : {
                            findings: {
                              list: findings,
                              picked: pointedAt,
                              onPick: (index: number) => {
                                setReviewing(true);
                                openPanel("revision");
                                setFinding(findings[index] ?? null);
                              },
                            },
                          })}
                      tone={
                        pointed?.level === "fix"
                          ? "fix"
                          : held.length > 1 && !pointed
                            ? "pick"
                            : "look"
                      }
                      readOnly={plain || !canDraw}
                      zoom={zoom}
                      // Con el lápiz puesto para dibujar, sobre la pieza también se dibuja.
                      mover={plain || !canDraw || drawing || placing.product ? null : mover}
                      spot={plain ? null : (spot?.at ?? null)}
                      onPick={pick}
                      onLasso={lassoPlan}
                      onDim={(edit, at) => {
                        if (aiming) return;
                        letGo();
                        quiet();
                        if (edit) setDim({ edit, at });
                        else setProblem(SHARED_DIM);
                      }}
                      overlay={(frame) =>
                        canDraw ? (
                          <InkLayer
                            ref={ink}
                            doc={shown.doc}
                            view={PLAN_VIEW}
                            mode={drawing ? "draw" : "view"}
                            // Mientras se guarda se puede seguir dibujando: la marca se lee después.
                            disabled={
                              working ||
                              !online ||
                              plain ||
                              aiming !== null ||
                              placing.product !== null
                            }
                            // La cota bajo la punta gana, como con el mouse.
                            onReading={(result, marks) => {
                              const at = dotAt(marks, frame.pxPerMm);
                              if (at && frame.tapDim(at)) return ink.current?.dismiss(marks);
                              readMark(result, marks);
                            }}
                            onStrokesChange={(now) => setStrokes(now.length)}
                          />
                        ) : null
                      }
                      floating={(place) => (plain || aiming || !canDraw ? null : cards(place))}
                    />
                    <PlaceLayer placing={placing} pointAt={pointAt} />
                  </>
                ) : null
              }
            </Sheet>
          </div>
          {canDraw ? (
            <ActionBar
              talk={
                now ? (
                  <TalkButton
                    projectId={plan.id}
                    disabled={locked || looking !== null}
                    onText={(text) => void say(text)}
                  />
                ) : undefined
              }
              pencil={
                now && space !== "render" ? (
                  <BarButton
                    label="Lápiz"
                    pressed={drawing}
                    disabled={locked || looking !== null}
                    onPress={() => setDrawing(!drawing)}
                  >
                    <PenIcon />
                  </BarButton>
                ) : undefined
              }
              library={
                now && space !== "render" ? (
                  <BarButton
                    label="Equipos"
                    name="Equipos de la librería"
                    pressed={shelf}
                    disabled={looking !== null}
                    onPress={() => {
                      if (shelf) placing.stop();
                      setShelf(!shelf);
                    }}
                  >
                    <BoxIcon />
                  </BarButton>
                ) : undefined
              }
              magnet={
                now && looking === null && space !== "render"
                  ? { on: mover.magnet, set: setMagnet }
                  : undefined
              }
              pending={pending && looking === null}
              canUndo={canUndo && looking === null}
              disabled={locked}
              onUndo={undo}
              onWrong={() => void wrong()}
              onAccept={() => void decide("aceptar")}
              onWrite={write}
            />
          ) : null}
        </div>
        <SidePanel
          tab={tab}
          state={panelState}
          reviewing={reviewing}
          asking={openQuestion(plan.messages) !== null}
          onTab={(next) => {
            setTab(next);
            if (next !== "revision") setFinding(null);
          }}
          onState={setPanel}
        >
          <ChatPanel
            planId={plan.id}
            messages={plan.messages}
            asides={asides}
            open={locked ? null : (doubt?.aside ?? null)}
            onChoose={(index) => {
              const option = doubt?.options[index];
              if (option) clearUp(option);
            }}
            draft={draft}
            working={working}
            job={job}
            first={now === null}
            failure={failure}
            problem={inChat ? problem : null}
            canDraw={canDraw}
            busy={deciding !== null || !online}
            focus={writing}
            unsent={unsent}
            learned={learned}
            about={[
              ...quotesOf(shown.doc, held),
              ...(partQuote ? [partQuote] : []),
              ...(spot ? [SPOT] : []),
            ]}
            onForget={(id) => {
              if (id === partQuote?.id) return setDesign((now) => now && { ...now, part: null });
              if (id === SPOT.id) return setTouched(null);
              if (doubt?.ids.includes(id)) clearDoubt();
              letGo();
              setPicked(held.filter((other) => other !== id));
            }}
            quote={(ids) => quotesOf(shown.doc, ids, [shown.base, ...(versions?.values() ?? [])])}
            onSend={send}
            onRetry={() => void retry()}
            onRemember={keep}
          >
            {tab === "conversacion" ? null : tab === "propiedades" ? (
              <Properties
                planId={plan.id}
                onFinish={putFinishes}
                doc={shown.doc}
                drawing={now?.drawing ?? null}
                selected={chosen}
                gaps={mover.gaps}
                disabled={locked || looking !== null || comparing}
                // En el render no se ve qué está elegido: ahí la lista solo se lee.
                onlyList={space === "render"}
                onCommand={run}
                onTool={setTool}
                onPick={(id) => (id === null ? letGo() : pick(id))}
                onDesign={
                  canDraw && looking === null ? (id) => setDesign({ id, part: null }) : undefined
                }
              />
            ) : tab === "historial" ? (
              <History
                planId={plan.id}
                versions={plan.versions}
                docs={docs}
                looking={looking ?? plan.versions[0]?.id ?? null}
                onLook={look}
                onRetry={retryVersions}
              />
            ) : (
              <ReviewPanel
                findings={findings}
                pending={reviewPending}
                picked={pointedAt}
                onPick={(index) => {
                  // Todo lo que esconde los números se suelta: tocar la lista siempre lleva al problema.
                  if (ink.current?.finish()) return;
                  setSpace("plano");
                  letGo();
                  placing.stop();
                  setDrawing(false);
                  setBefore(false);
                  setLooking(null);
                  setFinding(index === pointedAt ? null : (findings[index] ?? null));
                }}
              />
            )}
          </ChatPanel>
        </SidePanel>
      </div>
    </main>
  );
}

/** Dónde pone terminaciones una propuesta que todavía no está en la conversación. */
const finishTargets = (commands: readonly Command[] = [], doc: PlanDoc): string[] =>
  finishPlaces(
    commands.flatMap((command) => (command.verb === "raw" ? command.ops : [])),
    doc,
  );

/** Más angosto que esto, la lista de equipos tapa el plano. */
const PHONE_PX = 640;
const cornersOf = (box: Drawing["bounds"]): Point[] => [
  { x: box.min_x, y: box.min_y },
  { x: box.max_x, y: box.min_y },
  { x: box.max_x, y: box.max_y },
  { x: box.min_x, y: box.max_y },
];

const SHARED_DIM =
  "Esa medida depende de varias piezas. Toque la pieza que quiere cambiar y elija Medida.";

function BannerButton({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="min-h-12 rounded-lg px-4 font-medium text-on-ink underline-offset-4 hover:underline"
    >
      {children}
    </button>
  );
}

/** El plano con su dibujo. null: no hay nada dibujado todavía. */
function useDrawn(doc: Doc | null): CanvasPlan | null {
  return useMemo(() => {
    if (doc === null) return null;
    const drawing = drawingOf(doc);
    return drawing.walls.length > 0 || drawing.equipment.length > 0 ? { doc, drawing } : null;
  }, [doc]);
}

const union = (a: Drawing["bounds"], b: Drawing["bounds"]): Drawing["bounds"] => ({
  min_x: Math.min(a.min_x, b.min_x),
  min_y: Math.min(a.min_y, b.min_y),
  max_x: Math.max(a.max_x, b.max_x),
  max_y: Math.max(a.max_y, b.max_y),
});
