"use client";

import type { PlanDoc } from "@arquiagent/plan-contract";
import type { SceneDoc } from "@arquiagent/scene-core";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";

import type { PhotoFacts } from "../../lib/photos/types";
import { pixelsOf, type RenderOffer, SIZES, type SizeKey } from "../../lib/renders/types";
import { describedOf } from "../scene/described";
import { type Line, sceneSheet } from "../scene/made";
import { Button } from "../ui/button";
import type { Refused } from "./use-renders";

interface Props {
  plan: PlanDoc;
  scene: SceneDoc;
  /** Productos que salen con su propio 3D. */
  models: ReadonlySet<string>;
  camera: PhotoFacts["camera"];
  /** Nombre de la vista, si es una de las que se ofrecen. */
  shot: string | null;
  aspect: number;
  /** Lo que se veía al abrir. null: no se pudo copiar. */
  preview: string | null;
  offer: RenderOffer | null;
  /** null: quedó pedido. Si no, por qué no. */
  onConfirm: (size: SizeKey, plain: boolean) => Promise<Refused | null>;
  onFix: (id: string | null) => void;
  onClose: () => void;
}

const NOT_YET = "Todavía no hay dónde calcular el render. Avísele a Amaru: falta conectar Modal.";
/** Mientras no se sabe qué puede calcular el motor. */
const BIGGEST = 3840;
const usd = (value: number): string => `USD ${value.toFixed(2).replace(".", ",")}`;

/** Todo lo que va a salir en el render, para revisarlo antes. Nada se manda hasta confirmar. */
export function RenderReview(props: Props) {
  const { plan, scene, models, camera, shot, aspect, preview, offer, onFix, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<SizeKey>("normal");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Refused | null>(null);
  const sheet = useMemo(() => {
    // La cámara va en metros y con la altura en `y`; el plano, en milímetros.
    const eye = { x: camera.position.x * 1000, y: camera.position.z * 1000 };
    return sceneSheet(plan, describedOf(plan, scene), models, eye);
  }, [plan, scene, models, camera]);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const engine = offer?.engine ?? null;
  const biggest = offer?.biggest ?? BIGGEST;
  const sizes = SIZES.filter((item) => item.key !== "grande" || item.side <= biggest);
  const pixels = (key: SizeKey) => pixelsOf(key, aspect, biggest || BIGGEST);
  const missing = offer !== null && engine === null ? (offer.problem ?? NOT_YET) : null;
  const most = offer?.most[size] ?? 0;
  const budget = offer?.budget;
  const over = budget !== undefined && budget.spent + most > budget.cap + 1e-9;
  const confirm = async (plain: boolean): Promise<void> => {
    setSending(true);
    setProblem(null);
    const refused = await props.onConfirm(size, plain);
    setSending(false);
    setProblem(refused);
  };
  const line = (item: Line, index: number) => (
    <li key={`${item.id} ${index}`} className="border-ink/8 flex items-start gap-2 border-t py-1.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{item.name}</p>
        <p className="text-ink-soft">
          {item.parts.map((part, at) => (
            <span key={part.text}>
              {at > 0 ? " · " : ""}
              <span className={part.assumed ? "text-doubt" : ""}>{part.text}</span>
            </span>
          ))}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Corregir: ${item.name}`}
        onClick={() => onFix(item.id)}
      >
        Corregir
      </Button>
    </li>
  );

  return (
    <dialog
      ref={dialog}
      aria-labelledby="render-review"
      onClose={onClose}
      // Los atajos de la mesa no corren detrás de la ventana.
      onKeyDown={(event) => event.stopPropagation()}
      className="bg-paper text-ink m-auto h-[min(94dvh,60rem)] w-[min(64rem,calc(100vw-1rem))] max-w-none rounded-2xl p-0 shadow-2xl backdrop:bg-black/45"
    >
      <div className="flex h-full flex-col text-base">
        <header className="px-5 pt-4 pb-2">
          <h2 id="render-review" className="text-2xl font-semibold">
            Revise antes de mandar el render
          </h2>
          <p className="text-ink-soft">
            {sheet.assumed === 0
              ? "Todo está elegido."
              : sheet.assumed === 1
                ? "Hay 1 cosa que nadie eligió: sale como se supone."
                : `Hay ${sheet.assumed} cosas que nadie eligió: salen como se supone.`}
          </p>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 md:grid md:grid-cols-2 md:gap-6">
          <div className="space-y-4 pb-4">
            <section aria-label="Cámara">
              <h3 className="pb-1.5 font-semibold">Cámara</h3>
              {preview ? (
                <Image
                  src={preview}
                  alt="Lo que va a salir en el render"
                  unoptimized
                  width={900}
                  height={Math.round(900 / aspect)}
                  className="h-auto w-full rounded-lg"
                />
              ) : null}
              <p className="text-ink-soft pt-1">
                {shot ?? "La vista que tenía en pantalla"}, lente de {Math.round(camera.lens)} mm.
                Esta imagen es la maqueta; el render sale con luz y materiales reales.
              </p>
            </section>
            <section aria-label="Tamaño">
              <h3 className="pb-1.5 font-semibold">Tamaño</h3>
              <div role="group" aria-label="Tamaño" className="seg">
                {sizes.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={size === item.key}
                    onClick={() => setSize(item.key)}
                    className="flex-1"
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <p className="text-ink-soft pt-1">
                {pixels(size).width} × {pixels(size).height} píxeles,{" "}
                {SIZES.find((item) => item.key === size)?.detail}.
              </p>
            </section>
            {budget ? (
              <section aria-label="Costo">
                <h3 className="pb-1.5 font-semibold">Costo</h3>
                <p>
                  A lo más {usd(most)}. Este mes van {usd(budget.spent)} de {usd(budget.cap)}.
                </p>
              </section>
            ) : engine === "local" ? (
              <p>
                Lo calcula este computador, sin costo. Demora hasta 10 minutos y mientras tanto
                queda más lento.
              </p>
            ) : null}
          </div>
          <div className="space-y-4">
            {sheet.spaces.map((space) => (
              <section key={space.id} aria-label={space.name}>
                <h3 className="font-semibold">{space.name}</h3>
                <ul>{space.lines.map(line)}</ul>
              </section>
            ))}
            {sheet.pieces.length > 0 ? (
              <section aria-label="Piezas">
                <h3 className="font-semibold">Piezas ({sheet.pieces.length})</h3>
                <ul>{sheet.pieces.map(line)}</ul>
              </section>
            ) : null}
          </div>
        </div>
        <footer className="border-ink/10 flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
          {problem || missing || over ? (
            <p role="alert" className="text-redline min-w-60 flex-1 text-lg">
              {problem?.message ?? missing ?? "Con este render se podría pasar el tope del mes."}
            </p>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>
            Volver a corregir
          </Button>
          {problem?.plain ? (
            <Button
              type="button"
              variant="outline"
              disabled={sending}
              onClick={() => void confirm(true)}
            >
              Mandar con forma simple
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={sending || offer === null || engine === null || over}
            onClick={() => void confirm(false)}
          >
            {sending ? "Mandando…" : "Confirmar y mandar"}
          </Button>
        </footer>
      </div>
    </dialog>
  );
}
