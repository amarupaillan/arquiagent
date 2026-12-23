"use client";

import type { PlanDoc, View } from "@arquiagent/plan-contract";
import type { SceneDoc } from "@arquiagent/scene-core";
import type { Photo } from "@arquiagent/scene-view/photo";
import type { Shot, Studio, StudioCamera } from "@arquiagent/scene-view/studio";
import Image from "next/image";
import { type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from "react";

import type { SavedPhoto } from "../../lib/photos/types";
import { RenderReview } from "../renders/render-review";
import { RenderStatus } from "../renders/render-status";
import type { Renders } from "../renders/use-renders";
import { Button } from "../ui/button";
import { listPhotos, photoUrl, sendPhoto } from "./photos";
import type { Library } from "./use-models";

/** La luz del día y las texturas. Fuentes y licencias en public/estudio/LICENCIAS.md. */
const FILES = "/estudio";
const LENSES = [24, 28, 35] as const;

export interface RenderHandle {
  view: () => View | null;
}

interface Props {
  planId: string;
  /** Lo que se ve: con una propuesta por aceptar, el plano como quedaría. */
  plan: PlanDoc;
  scene: SceneDoc;
  /** Los 3D de los productos de la librería. */
  library: Library;
  /** Los renders realistas de este plano. */
  renders: Renders;
  /** Volver a la maqueta a corregir algo antes de renderizar. */
  onFix: (id: string | null) => void;
  /** Versión guardada del plano. null: no hay, o falta aceptar un cambio. */
  revision: string | null;
  /** Pidieron una foto desde la conversación. */
  photoAsked: boolean;
  /** Lo que se le contesta: si la pudo empezar, o por qué no. */
  onPhotoAnswer: (answer: string) => void;
  ref?: Ref<RenderHandle>;
}

type Taking =
  | { kind: "making"; done: number | null }
  /**
   * `quick`: este equipo no pudo seguir la luz, y es la vista en vivo tal como estaba. `saving`: va en
   * camino al disco, y con mala señal puede demorar; mientras, ya se ve y se puede descargar.
   */
  | {
      kind: "made";
      url: string;
      quick: boolean;
      /** El 3D de un producto no llegó. */
      plain: boolean;
      saving: boolean;
      saved: SavedPhoto | null;
      problem: string | null;
    };

/** Lo que se está revisando antes de mandar el render: queda fijo mientras se mira. */
interface Review {
  plan: PlanDoc;
  scene: SceneDoc;
  revision: string;
  camera: StudioCamera;
  shot: string | null;
  aspect: number;
  preview: string | null;
}
/** Lado mayor de la imagen que se muestra al confirmar. */
const PREVIEW = 900;
const REVIEW_FIRST = "Falta aceptar o deshacer el cambio. Después lo renderizo.";
const PENDING = "Falta aceptar o deshacer el cambio. Después le saco la foto.";
const OPEN_ROOM = "Para ver el render tiene que haber un recinto cerrado por sus muros.";
/** La mayor medida de la foto, en píxeles. */
const SIZE = 1920;
/** Lo que se espera el cielo para una foto rápida. */
const SKY_MS = 15_000;
/** Lo que se esperan los 3D de la librería antes de sacar cualquier foto. */
const FILES_MS = 15_000;
/** Lo que se espera saber con qué se renderiza. */
const OFFER_MS = 6_000;
const CHANGED = "El plano cambió mientras preparaba la foto. Sáquela de nuevo.";
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** El proyecto como va a quedar: se camina por dentro y se le sacan fotos. */
export function RenderView(props: Props) {
  const { planId, plan, scene, library, renders, revision, photoAsked, ref } = props;
  const { models } = library;
  const frame = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [studio, setStudio] = useState<Studio | null>(null);
  const [failed, setFailed] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [shots, setShots] = useState<readonly Shot[] | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [lens, setLens] = useState(24);
  const [taking, setTaking] = useState<Taking | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [photos, setPhotos] = useState<SavedPhoto[]>([]);
  const [album, setAlbum] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const cancel = useRef<AbortController | null>(null);
  /** Sin saber si hay dónde renderizar, lo pedido de palabra se contesta igual, con la foto rápida. */
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), OFFER_MS);
    return () => clearTimeout(timer);
  }, []);

  useImperativeHandle(ref, () => ({ view: () => studio?.view() ?? null }));

  useEffect(() => {
    const container = frame.current;
    if (!container) return;
    let made: Studio | null = null;
    let gone = false;
    import("@arquiagent/scene-view/studio")
      .then(({ createStudio }) => {
        if (gone) return;
        made = createStudio({
          container,
          files: FILES,
          onStopped: setStopped,
          onMoved: () => setShot(null),
          onShots: setShots,
          onLook: (at) => {
            setShot(at.name);
            setLens(at.lens);
          },
        });
        setStudio(made);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      made?.dispose();
      setStudio(null);
    };
  }, [attempt]);

  // Cada cambio de la maqueta se ve al tiro.
  useEffect(() => {
    studio?.show(plan, scene);
  }, [studio, plan, scene]);
  useEffect(() => {
    if (models) studio?.useModels(models);
  }, [studio, models]);

  useEffect(() => {
    let gone = false;
    void listPhotos(planId).then((found) => {
      if (!gone) setPhotos(found);
    });
    return () => {
      gone = true;
    };
    // Un render que terminó es una foto más.
  }, [planId, renders.ready]);

  /** Fotos que ya cerró: si una de ellas no se pudo guardar, hay que decirlo aparte. */
  const closed = useRef(new Set<string>());
  const wasClosed = (url: string): boolean => closed.current.has(url);
  const close = (): void => {
    if (taking?.kind === "made") {
      closed.current.add(taking.url);
      URL.revokeObjectURL(taking.url);
    }
    setTaking(null);
  };
  /** Lo último que se mandó a dibujar, para saber si cambió mientras se preparaba la foto. */
  const latest = useRef({ plan, scene });
  useEffect(() => {
    latest.current = { plan, scene };
  }, [plan, scene]);
  const last = useEffectEvent(close);
  useEffect(
    () => () => {
      cancel.current?.abort();
      last();
    },
    [],
  );

  const shoot = async (): Promise<void> => {
    if (!studio || !paper.current || busy) return;
    if (revision === null) return setNotice(PENDING);
    close();
    setNotice(null);
    setAlbum(false);
    const stop = new AbortController();
    cancel.current = stop;
    /** Canceló, se fue, o ya va en otra: esta no toca más la pantalla. */
    const over = (): boolean => stop.signal.aborted || cancel.current !== stop;
    setTaking({ kind: "making", done: null });
    // Lo de la librería viene por la red: sin esperarlo saldría con la forma simple.
    const whole = await Promise.race([studio.filesReady(), wait(FILES_MS).then(() => false)]);
    if (over()) return;
    if (latest.current.plan !== plan || latest.current.scene !== scene) {
      setTaking(null);
      return setNotice(CHANGED);
    }
    // Todo se copia ahora: si el plano cambia mientras tanto, la foto sigue siendo de esta versión.
    const camera = studio.camera();
    const still = studio.still();
    let photo: Photo | null = null;
    try {
      const { canTakePhotos, takePhoto } = await import("@arquiagent/scene-view/photo");
      if (await canTakePhotos()) {
        photo = await takePhoto(still, {
          container: paper.current,
          files: FILES,
          size: SIZE,
          signal: stop.signal,
          onProgress: (done) => {
            if (!over()) setTaking({ kind: "making", done });
          },
        });
      }
    } catch {
      // La tarjeta gráfica no pudo: queda la vista en vivo.
    }
    // La foto rápida también espera el cielo, que viene por la red.
    if (photo === null && !over()) await Promise.race([still.ready, wait(SKY_MS)]);
    still.dispose();
    if (over()) return;
    if (photo === null) {
      const same = latest.current.plan === plan && latest.current.scene === scene;
      photo = same
        ? await studio.picture(SIZE, camera).then(
            (picture) => ({ ...picture, samples: 0 }),
            () => null,
          )
        : null;
      if (over()) return;
    }
    if (photo === null) {
      setTaking(null);
      return setNotice("No pude terminar la foto. Vuelva a intentarlo.");
    }
    const { image, width, height, samples } = photo;
    const url = URL.createObjectURL(image);
    const made = {
      kind: "made",
      url,
      quick: samples === 0,
      plain: !whole || library.failed,
    } as const;
    setTaking({ ...made, saving: true, saved: null, problem: null });
    const facts = { revision, width, height, samples, camera };
    const reply = await sendPhoto(planId, image, scene, facts);
    if (reply.ok) setPhotos((before) => [reply.data.photo, ...before]);
    const result = {
      ...made,
      saving: false,
      saved: reply.ok ? reply.data.photo : null,
      problem: reply.ok ? null : reply.message,
    };
    // Pudo seguir mirando mientras se guardaba: la foto no vuelve a tapar la pantalla.
    setTaking((now) => (now?.kind === "made" && now.url === url ? result : now));
    if (!reply.ok && wasClosed(url)) setNotice(`La foto no quedó guardada. ${reply.message}`);
  };

  /** Muestra lo que va a salir. No manda nada. */
  const openReview = async (): Promise<void> => {
    if (!studio || busy || review) return;
    if (revision === null) return setNotice(REVIEW_FIRST);
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.height === 0) return;
    setNotice(null);
    setAlbum(false);
    renders.refresh();
    const camera = studio.camera();
    const aspect = Math.min(3, Math.max(0.4, box.width / box.height));
    const image = await studio.picture(PREVIEW, camera).then(
      (picture) => URL.createObjectURL(picture.image),
      () => null,
    );
    setReview({ plan, scene, revision, camera, shot, aspect, preview: image });
  };
  const closeReview = (): void => {
    if (review?.preview) URL.revokeObjectURL(review.preview);
    setReview(null);
  };

  const busy = taking?.kind === "making";
  const ready = studio !== null && shots !== null && shots.length > 0;
  const asked = useEffectEvent(() => {
    if (failed) return props.onPhotoAnswer("No pude abrir el render, así que no hay foto.");
    if (!ready) return props.onPhotoAnswer(OPEN_ROOM);
    if (revision === null) return props.onPhotoAnswer(PENDING);
    if (renders.offer?.engine) {
      props.onPhotoAnswer(
        "Revise la lista: materiales, techo, luces y cámara. Cuando toque «Confirmar y mandar», lo renderizo.",
      );
      return void openReview();
    }
    if (busy) return props.onPhotoAnswer("Todavía estoy con la foto anterior.");
    props.onPhotoAnswer(
      "Sacando la foto. Demora cerca de un minuto y queda guardada con su plano y su maqueta.",
    );
    void shoot();
  });
  /** Ya se sabe si se puede o no. */
  const settled =
    failed ||
    (studio !== null && shots !== null && models !== null && (renders.offer !== null || late));
  useEffect(() => {
    if (!photoAsked || !settled) return;
    const turn = setTimeout(asked);
    return () => clearTimeout(turn);
  }, [photoAsked, settled]);

  if (failed) {
    return (
      <div role="alert" className="grid h-full place-content-center gap-4 p-6 text-center text-lg">
        <p>No pude abrir el render. Puede ser la conexión.</p>
        <Button
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Volver a intentar
        </Button>
      </div>
    );
  }

  return (
    <div className="bg-paper-deep absolute inset-0">
      <div ref={frame} role="img" aria-label="Render del proyecto" className="absolute inset-0" />
      {stopped ? (
        <div className="bg-paper absolute inset-0 z-20 grid place-content-center gap-4 p-6 text-center text-lg">
          <p>El dibujo se detuvo. No se perdió nada.</p>
          <Button
            type="button"
            onClick={() => {
              setStopped(false);
              setAttempt((n) => n + 1);
            }}
          >
            Volver a dibujar
          </Button>
        </div>
      ) : null}

      {shots?.length === 0 ? (
        <p className="bg-paper absolute inset-0 grid place-content-center p-6 text-center text-lg">
          {OPEN_ROOM}
        </p>
      ) : taking === null ? (
        <div className="absolute inset-x-3 top-3 flex flex-wrap items-start gap-2">
          <div
            role="group"
            aria-label="Desde dónde mirar"
            className="glass flex flex-wrap rounded-lg p-0.5"
          >
            {shots?.map((item) => (
              <Choice key={item.name} on={shot === item.name} onPress={() => studio?.look(item)}>
                {item.name}
              </Choice>
            ))}
          </div>
          <div role="group" aria-label="Lente" className="glass flex rounded-lg p-0.5">
            {LENSES.map((mm) => (
              <Choice
                key={mm}
                on={lens === mm}
                onPress={() => {
                  studio?.setLens(mm);
                  setLens(mm);
                }}
              >
                {mm} mm
              </Choice>
            ))}
          </div>
          <div className="ml-auto flex gap-2">
            {photos.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                aria-expanded={album}
                onClick={() => setAlbum(!album)}
              >
                {photos.length === 1 ? "1 foto" : `${photos.length} fotos`}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={!ready || models === null}
              onClick={() => void shoot()}
            >
              Foto rápida
            </Button>
            <Button
              type="button"
              disabled={!ready || models === null}
              onClick={() => void openReview()}
            >
              Render realista
            </Button>
          </div>
          <div className="flex w-full justify-end">
            <RenderStatus planId={planId} renders={renders} />
          </div>
        </div>
      ) : null}

      {album && taking === null ? (
        <div className="glass bg-white/94! absolute top-18 right-3 z-10 max-h-[70%] w-[min(22rem,calc(100%-1.5rem))] overflow-y-auto rounded-xl p-3">
          <Button
            type="button"
            variant="ghost"
            className="mb-2 w-full"
            onClick={() => setAlbum(false)}
          >
            Cerrar las fotos
          </Button>
          <ul aria-label="Fotos guardadas" className="space-y-3">
            {photos.map((photo) => (
              <li key={photo.id}>
                <a href={photoUrl(planId, photo.id)} target="_blank" rel="noreferrer">
                  <Image
                    src={photoUrl(planId, photo.id)}
                    alt={`Foto de la versión ${photo.version}`}
                    unoptimized
                    width={photo.width}
                    height={photo.height}
                    loading="lazy"
                    className="h-auto w-full rounded-md"
                  />
                </a>
                <p className="mt-1 text-base">
                  Versión {photo.version} · {when(photo.at)}
                </p>
                {photo.revision === revision ? null : (
                  <p className="text-doubt text-base">El plano cambió después de esta foto.</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div
        className={`bg-ink absolute inset-0 z-10 ${taking === null ? "hidden" : ""}`}
        aria-hidden={taking === null}
      >
        <div ref={paper} className="absolute inset-0" />
        {taking?.kind === "made" ? (
          <Image
            src={taking.url}
            alt="La foto del proyecto"
            unoptimized
            fill
            sizes="100vw"
            className="object-contain"
          />
        ) : null}
      </div>

      {review ? (
        <RenderReview
          {...review}
          models={new Set(models?.keys())}
          offer={renders.offer}
          onConfirm={async (size, plain) => {
            if (revision !== review.revision || scene !== review.scene) {
              const message =
                "El plano cambió mientras lo revisaba. Cierre y vuelva a abrir la lista.";
              return { message, plain: false };
            }
            const { camera, aspect } = review;
            const refused = await renders.send({
              ...{ revision, scene, camera, aspect, size },
              ...(plain ? { plain_models: true } : {}),
            });
            if (refused === null) closeReview();
            return refused;
          }}
          onFix={(id) => {
            closeReview();
            props.onFix(id);
          }}
          onClose={closeReview}
        />
      ) : null}

      {taking || notice ? (
        <div
          role="status"
          className="glass bg-white/94! absolute inset-x-3 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-xl p-2 pl-3.5"
        >
          {taking?.kind === "making" ? (
            <>
              <p className="min-w-40 flex-1 text-lg">
                {taking.done === null
                  ? "Preparando la foto…"
                  : `Sacando la foto… ${Math.round(taking.done * 100)} %`}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  cancel.current?.abort();
                  setTaking(null);
                }}
              >
                Cancelar
              </Button>
            </>
          ) : taking?.kind === "made" ? (
            <>
              <p className="min-w-40 flex-1 text-lg">
                {taking.saving
                  ? "Guardando la foto…"
                  : taking.problem === null
                    ? "Foto guardada con su plano y su maqueta."
                    : `La foto no quedó guardada. ${taking.problem}`}{" "}
                <span className="text-ink-soft text-base">
                  {taking.quick ? "Es una foto rápida: este equipo no puede sacar la buena. " : ""}
                  {taking.plain
                    ? "Un producto de la librería salió con su forma simple: su 3D no llegó. "
                    : ""}
                  La luz y la vista de afuera son de muestra.
                </span>
              </p>
              <Button asChild variant="outline">
                <a href={taking.url} download={`foto-version-${taking.saved?.version ?? "x"}.jpg`}>
                  Descargar
                </a>
              </Button>
              <Button type="button" onClick={close}>
                Seguir mirando
              </Button>
            </>
          ) : (
            <>
              <p className="min-w-40 flex-1 text-lg">{notice}</p>
              <Button type="button" variant="ghost" onClick={() => setNotice(null)}>
                Cerrar
              </Button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

const when = (at: string): string =>
  new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(at),
  );

function Choice({
  on,
  onPress,
  children,
}: {
  on: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPress}
      className={`min-h-12 rounded-md px-3 text-base font-medium ${
        on ? "bg-ink text-white" : "text-ink"
      }`}
    >
      {children}
    </button>
  );
}
