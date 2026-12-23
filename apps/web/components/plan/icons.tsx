import type { ReactNode } from "react";

/** Íconos de trazo simple. Siempre van con texto o con nombre accesible en su botón. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

export const CameraIcon = () => (
  <Icon>
    <path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13" r="3.5" />
  </Icon>
);
export const SendIcon = () => (
  <Icon>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Icon>
);
export const BackIcon = () => (
  <Icon>
    <path d="M15 5l-7 7 7 7" />
  </Icon>
);
export const PlusIcon = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const MinusIcon = () => (
  <Icon>
    <path d="M5 12h14" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
export const UndoIcon = () => (
  <Icon>
    <path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -3)" />
  </Icon>
);
/** Flecha de una sección plegable: gira cuando el `details` que la contiene está abierto. */
export const FoldIcon = () => (
  <span className="transition-transform group-open:rotate-90 motion-reduce:transition-none">
    <Icon>
      <path d="M9 5l7 7-7 7" />
    </Icon>
  </span>
);
export const MoveIcon = () => (
  <Icon>
    <path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />
  </Icon>
);
export const MeasureIcon = () => (
  <Icon>
    <path d="M3 9h18v6H3zM7 9v3M11 9v3M15 9v3M19 9v3" />
  </Icon>
);
export const TurnIcon = () => (
  <Icon>
    <path d="M19 12a7 7 0 1 1-2.2-5.1M17 3v4h-4" />
  </Icon>
);
export const TurnBackIcon = () => (
  <Icon>
    <path d="M5 12a7 7 0 1 0 2.2-5.1M7 3v4h4" />
  </Icon>
);
export const TrashIcon = () => (
  <Icon>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
  </Icon>
);
export const SwapIcon = () => (
  <Icon>
    <path d="M4 8h14l-3-3M20 16H6l3 3" />
  </Icon>
);
export const CheckIcon = () => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);
export const ThumbDownIcon = () => (
  <Icon>
    <path d="M7 4v9M7 13H4V4h13l3 7a1.5 1.5 0 0 1-1.4 2H14l1 5.5a1.6 1.6 0 0 1-3 .9L7 13" />
  </Icon>
);
export const PenIcon = () => (
  <Icon>
    <path d="M4 20l1-4L16 5l3 3L8 19l-4 1ZM14 7l3 3" />
  </Icon>
);
export const EyeIcon = () => (
  <Icon>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.8" />
  </Icon>
);
export const ReviewIcon = () => (
  <Icon>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="M15.5 15.5L20 20M8 10.5l2 2 3.5-3.5" />
  </Icon>
);
export const ArrowIcon = ({ turn }: { turn: number }) => (
  <span style={{ transform: `rotate(${turn}deg)` }} className="flex">
    <Icon>
      <path d="M12 20V5M5.5 11L12 4.5l6.5 6.5" />
    </Icon>
  </span>
);
export const BackspaceIcon = () => (
  <Icon>
    <path d="M8 5h12v14H8l-5-7 5-7ZM11 9.5l5 5M16 9.5l-5 5" />
  </Icon>
);
export const PanelIcon = () => (
  <Icon>
    <path d="M4 5h16v14H4zM14.5 5v14" />
  </Icon>
);
export const ChevronIcon = ({ up }: { up: boolean }) => (
  <Icon>
    <path d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
  </Icon>
);

/** Imán; con una raya encima cuando está sacado. */
export const MagnetIcon = ({ off = false }: { off?: boolean }) => (
  <Icon>
    <path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4" />
    {off ? <path d="M3 21L21 3" /> : null}
  </Icon>
);
export const QuoteIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3.5 shrink-0" fill="currentColor">
    <path d="M10 6C6.500 7.500 4 10.500 4 14.500A3.500 3.500 0 1 0 7.500 11c.2-1.500 1.300-2.800 3-3.600zM20 6c-3.500 1.500-6 4.500-6 8.500a3.500 3.500 0 1 0 3.500-3.500c.2-1.500 1.300-2.800 3-3.600z" />
  </svg>
);

/** Una caja: los equipos de la librería. */
export const BoxIcon = () => (
  <Icon>
    <path d="M12 3l8 4.500v9L12 21l-8-4.500v-9L12 3ZM4 7.500l8 4.500 8-4.500M12 12v9" />
  </Icon>
);

export const KeyboardIcon = () => (
  <Icon>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" />
  </Icon>
);
/** Capas del dibujo. */
export const LayersIcon = () => (
  <Icon>
    <path d="M12 4l8.5 4.5L12 13 3.5 8.5 12 4Z" />
    <path d="M3.5 13L12 17.5 20.5 13" />
  </Icon>
);
export const ListIcon = () => (
  <Icon>
    <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
  </Icon>
);
/** Herramientas de la izquierda: recogerlas (`out`: traerlas de vuelta). */
export const LeftBarIcon = ({ out = false }: { out?: boolean }) => (
  <Icon>
    <path d="M4 5.5h16v13H4zM9 5.5v13" />
    <path d={out ? "M13 9.5l2.5 2.5-2.5 2.5" : "M15.5 9.5L13 12l2.5 2.5"} />
  </Icon>
);
