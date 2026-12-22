import { classifyEquipment } from "@arquiagent/scene-core";
import Image from "next/image";

import { GENERIC } from "../../lib/library/kinds";
import type { Product } from "../../lib/library/types";
import { MenuIcon } from "../menu/icons";

/**
 * Dibujo de la pieza genérica que más se parece: el mismo que muestra la maqueta. Los hace
 * `scripts/equipment-thumbs.ts`. null: no es un equipo que sepamos dibujar.
 */
export function drawingOf({ id, category }: Pick<Product, "id" | "category">): string | null {
  const known = id.startsWith("base:") ? id : `base:${classifyEquipment({ label: category })}`;
  return GENERIC.some((item) => item.id === known) ? `/equipos/${known.slice(5)}.jpg` : null;
}

/** La foto del producto; sin foto, el dibujo de su tipo. Llena el marco de quien la usa. */
export function ProductThumb({
  product,
  className = "",
  caption = true,
}: {
  product: Pick<Product, "id" | "category" | "photo">;
  className?: string;
  /** Avisar cuando lo que se ve es un dibujo del tipo y no el producto. false: no cabe. */
  caption?: boolean;
}) {
  const stand = caption && !product.photo && !product.id.startsWith("base:");
  const src = product.photo ?? drawingOf(product);
  return (
    <span
      className={`relative grid place-items-center overflow-hidden ${product.photo ? "bg-white" : "bg-[#e8e8e8]"} ${className}`}
    >
      {src ? (
        <Image
          src={src}
          alt=""
          unoptimized
          fill
          sizes="25vw"
          draggable={false}
          className="pointer-events-none object-contain"
        />
      ) : (
        <MenuIcon name="box" className="text-ink-soft size-8" />
      )}
      {stand ? (
        <span className="bg-sheet/85 text-ink-soft absolute bottom-1.5 left-1.5 rounded-[5px] px-1.5 text-xs">
          {src ? "Dibujo, sin foto" : "Sin foto"}
        </span>
      ) : null}
    </span>
  );
}
