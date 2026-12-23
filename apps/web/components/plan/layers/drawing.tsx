import { type Drawing, SERVICES } from "@arquiagent/plan-core";

import type { Point } from "../geometry";

const round = (value: number): number => Math.round(value * 10) / 10;
const points = (polygon: readonly Point[]): string =>
  polygon.map((p) => `${round(p.x)},${round(p.y)}`).join(" ");

/** Piso a otra altura: va debajo de todo, con sus peldaños, hacia dónde sube y cuánto. */
export function FloorLevels({
  drawing,
  colour,
  thin,
  small,
  minText,
}: {
  drawing: Drawing;
  colour: (id: string) => string;
  thin: number;
  small: boolean;
  minText: number;
}) {
  return drawing.levels?.map((level) => {
    const ink = colour(level.id);
    const size = Math.max(level.text.size, minText * 0.85);
    return (
      <g key={level.id} stroke={ink} strokeWidth={thin} fill="none">
        <polygon
          points={points(level.polygon)}
          fill={ink}
          fillOpacity={0.05}
          strokeWidth={thin * 1.6}
          strokeDasharray={`${thin * 14} ${thin * 5} ${thin * 3} ${thin * 5}`}
        />
        {small
          ? null
          : level.lines.map(([a, b], index) => (
              <line key={index} x1={round(a.x)} y1={round(a.y)} x2={round(b.x)} y2={round(b.y)} />
            ))}
        {small
          ? null
          : level.arrows.map(([from, to], index) => (
              <Arrow key={index} from={from} to={to} head={size * 0.5} ink={ink} />
            ))}
        {small ? null : (
          <text
            x={round(level.text.at.x)}
            y={round(level.text.at.y + size * 0.35)}
            textAnchor="middle"
            fontSize={size}
            fill={ink}
            stroke="var(--sheet)"
            strokeWidth={size * 0.3}
            paintOrder="stroke"
          >
            {level.text.value}
          </text>
        )}
      </g>
    );
  });
}

function Arrow({ from, to, head, ink }: { from: Point; to: Point; head: number; ink: string }) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const wing = (side: 1 | -1): Point => ({
    x: to.x - u.x * head - side * u.y * head * 0.45,
    y: to.y - u.y * head + side * u.x * head * 0.45,
  });
  return (
    <>
      <line x1={round(from.x)} y1={round(from.y)} x2={round(to.x)} y2={round(to.y)} />
      <polygon points={points([to, wing(1), wing(-1)])} fill={ink} stroke="none" />
    </>
  );
}

/**
 * Puntos de las instalaciones, cada uno con el color y las letras de su capa. Lo propuesto lleva un
 * aro azul y lo que no sirve a ningún equipo, uno segmentado.
 */
export function ServicePoints({
  drawing,
  changed,
  thin,
  small,
}: {
  drawing: Drawing;
  changed: ReadonlySet<string>;
  thin: number;
  small: boolean;
}) {
  return drawing.services?.map((item) => {
    const { center, radius } = item;
    const ink = item.state === "demolish" ? "var(--redline)" : SERVICES[item.service].color;
    return (
      <g key={item.id} stroke={ink} strokeWidth={thin * 1.6} fill="none">
        {item.run ? <polygon points={points(item.run)} fill={ink} fillOpacity={0.12} /> : null}
        {item.links.map(([a, b], index) => (
          <line
            key={index}
            x1={round(a.x)}
            y1={round(a.y)}
            x2={round(b.x)}
            y2={round(b.y)}
            strokeDasharray={`${thin * 8} ${thin * 5}`}
          />
        ))}
        {changed.has(item.id) ? (
          <circle
            cx={round(center.x)}
            cy={round(center.y)}
            r={radius * 1.3}
            stroke="var(--pencil)"
            strokeWidth={thin * 3}
          />
        ) : null}
        <circle
          cx={round(center.x)}
          cy={round(center.y)}
          r={radius}
          fill="var(--sheet)"
          strokeWidth={thin * 2.4}
          strokeDasharray={item.loose ? `${radius * 0.5} ${radius * 0.3}` : undefined}
        />
        {small ? null : (
          <text
            x={round(center.x)}
            y={round(center.y + radius * 0.4)}
            textAnchor="middle"
            fontSize={radius * (item.code.length > 1 ? 1 : 1.2)}
            fontWeight={700}
            fill={ink}
            stroke="none"
          >
            {item.code}
          </text>
        )}
      </g>
    );
  });
}
