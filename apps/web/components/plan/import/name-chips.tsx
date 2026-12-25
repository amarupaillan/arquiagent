import { Button } from "../../ui/button";

/** Nombres para elegir de un toque. */
export function NameChips({
  names,
  onPick,
}: {
  names: readonly string[];
  onPick: (name: string) => void;
}) {
  return (
    <div role="group" aria-label="Nombres usuales" className="flex flex-wrap gap-2">
      {names.map((name) => (
        <Button key={name} type="button" variant="outline" onClick={() => onPick(name)}>
          {name}
        </Button>
      ))}
    </div>
  );
}
