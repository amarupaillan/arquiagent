"use client";

import { BarButton } from "../action-bar";
import { BoxIcon, LayersIcon, LeftBarIcon, ListIcon, MagnetIcon, PenIcon } from "../icons";
import type { Section } from "./use-left-bar";

interface LeftBarProps {
  /** null: aquí no se dibuja (la maqueta, el render, o sin permiso). */
  pencil: { on: boolean; disabled: boolean; set: (on: boolean) => void } | null;
  /** Al arrastrar, la pieza se pega sola. null: aquí no hay nada que arrastrar. */
  magnet: { on: boolean; set: (on: boolean) => void } | null;
  section: Section | null;
  onSection: (section: Section | null) => void;
  /** null: aquí no se ponen equipos. */
  library: { disabled: boolean } | null;
  /** null: aquí no hay capas que esconder. */
  layers: { hidden: number } | null;
  /** null: siempre a la vista. */
  onFold: (() => void) | null;
}

/**
 * Las herramientas y las secciones del plano, siempre a la izquierda y en el mismo orden. Las que no
 * sirven en la vista de ahora se apagan en su lugar: ningún botón cambia de sitio bajo el dedo.
 */
export function LeftBar(props: LeftBarProps) {
  const { pencil, magnet, section, library, layers } = props;
  const open = (next: Section) => ({
    expanded: section === next,
    onPress: () => props.onSection(section === next ? null : next),
  });
  return (
    <div
      role="toolbar"
      aria-label="Herramientas y capas"
      aria-orientation="vertical"
      className="glass z-20 mt-2 ml-2 flex shrink-0 flex-col gap-0.5 self-start overflow-y-auto rounded-xl p-1 max-h-[calc(100%-0.5rem)]"
    >
      <BarButton
        label="Lápiz"
        title={pencil ? undefined : "Se dibuja sobre el plano"}
        pressed={pencil?.on ?? false}
        disabled={pencil === null || pencil.disabled}
        onPress={() => pencil?.set(!pencil.on)}
      >
        <PenIcon />
      </BarButton>
      <BarButton
        label={magnet?.on === false ? "Libre" : "Preciso"}
        name={magnet?.on === false ? "Libre, sin imán" : "Preciso, con imán"}
        title={
          magnet?.on === false
            ? "Se arrastra sin imán y gira de a 1 grado"
            : "Al arrastrar se pega a los muros y gira de a 15 grados"
        }
        disabled={magnet === null}
        onPress={() => magnet?.set(!magnet.on)}
      >
        <MagnetIcon off={magnet?.on === false} />
      </BarButton>
      <Line />
      <BarButton
        label="Equipos"
        name="Equipos de la librería"
        disabled={library === null || library.disabled}
        {...open("equipos")}
      >
        <BoxIcon />
      </BarButton>
      <BarButton
        label="Capas"
        name={layers && layers.hidden > 0 ? `Capas, ${layers.hidden} sin mostrar` : "Capas"}
        disabled={layers === null}
        {...open("capas")}
      >
        <span className="relative">
          <LayersIcon />
          {layers && layers.hidden > 0 ? (
            <span
              aria-hidden="true"
              className="bg-doubt absolute -top-1 -right-1.5 size-2.5 rounded-full"
            />
          ) : null}
        </span>
      </BarButton>
      <BarButton label="Piezas" name="Piezas del plano" {...open("piezas")}>
        <ListIcon />
      </BarButton>
      {props.onFold ? (
        <>
          <Line />
          <BarButton label="Recoger" name="Recoger las herramientas" onPress={props.onFold}>
            <LeftBarIcon />
          </BarButton>
        </>
      ) : null}
    </div>
  );
}

const Line = () => <span aria-hidden="true" className="bg-ink/12 mx-2 my-0.5 h-px shrink-0" />;
