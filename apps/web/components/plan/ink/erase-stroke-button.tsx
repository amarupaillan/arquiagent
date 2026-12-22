import { Button } from "../../ui/button";

/** Borra el último trazo del lápiz. Va en la barra de la lámina, fuera del dibujo. */
export function EraseStrokeButton({ count, onErase }: { count: number; onErase: () => void }) {
  return (
    <Button type="button" variant="outline" disabled={count === 0} onClick={onErase}>
      Borrar trazo
    </Button>
  );
}
