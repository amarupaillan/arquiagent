import { LinkButton } from "../../../../../components/menu/parts";

export default function ProductNotFound() {
  return (
    <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
      <h1 className="text-lg font-semibold">Ese producto no está</h1>
      <p>Puede que alguien lo haya quitado de la librería.</p>
      <LinkButton href="/libreria">Ver la librería</LinkButton>
    </div>
  );
}
