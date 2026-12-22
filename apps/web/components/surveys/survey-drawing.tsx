import type { SurveyFacts } from "../../lib/surveys/facts";
import type { SurveyResult } from "../../lib/surveys/result";
import { planExtras } from "../plan/extras";
import { planFrame, PlanView } from "../plan/plan-view";

interface Props {
  facts: SurveyFacts;
  result: SurveyResult;
  name: string;
  small?: boolean;
  className?: string;
}

/** La pieza como quedaría en un plano. Si no se puede pasar, al menos su contorno. */
export function SurveyDrawing({ facts, result, name, small = false, className }: Props) {
  const { plan, drawing } = facts;
  const label = `Dibujo de ${name}`;
  if (plan.ok && drawing) {
    if (small)
      return <PlanView drawing={drawing} small label={label} className={className ?? ""} />;
    const { min_x, max_x } = drawing.bounds;
    const minText = (max_x - min_x) / 45;
    const frame = planFrame(drawing, minText);
    const extras = planExtras(plan.doc, drawing, frame, minText);
    return (
      <PlanView
        drawing={drawing}
        label={label}
        minTextMm={minText}
        frame={frame}
        extras={{ ...extras, rooms: [...extras.rooms, ...wallNumbers(result, minText)] }}
        className={className ?? ""}
      />
    );
  }
  const xs = result.puntos.map(([x]) => x);
  const ys = result.puntos.map(([, y]) => -y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  const pad = Math.max(w, h) * 0.04;
  return (
    <svg
      viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`}
      role="img"
      aria-label={label}
      className={className}
    >
      <polygon
        points={result.puntos.map(([px, py]) => `${px},${-py}`).join(" ")}
        fill="var(--sheet)"
        stroke="var(--ink)"
        strokeWidth={pad / 2}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** El número de cada muro, por dentro: la lista de medidas los nombra así. */
function wallNumbers({ puntos }: SurveyResult, text: number) {
  return puntos.map(([x, y], index) => {
    const [nx, ny] = puntos[(index + 1) % puntos.length] ?? [x, y];
    const length = Math.hypot(nx - x, ny - y) || 1;
    // El recinto queda a la derecha de cada muro. El texto se escribe desde su línea de base.
    const inward = { x: (ny - y) / length, y: (nx - x) / length };
    return {
      id: `numero-${index + 1}`,
      name: String(index + 1),
      at: {
        x: (x + nx) / 2 + inward.x * text * 1.3,
        y: -(y + ny) / 2 + inward.y * text * 1.3 + text * 0.4,
      },
    };
  });
}
