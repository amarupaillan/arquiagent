import type { Drawing } from "@arquiagent/plan-core";

/** Figuras de una versión anterior que la propuesta elimina. */
export interface Ghosts {
  walls: Drawing["walls"];
  openings: Drawing["openings"];
  equipment: Drawing["equipment"];
}

interface PlanViewProps {
  drawing: Drawing;
  /** Ids que cambian con la propuesta: van en lápiz azul. */
  changed?: readonly string[];
  ghosts?: Ghosts | null;
  label: string;
  /** Miniatura: sin cotas ni textos. */
  small?: boolean;
  className?: string;
}

type Point = { x: number; y: number };

const points = (polygon: readonly Point[]): string =>
  polygon.map((p) => `${round(p.x)},${round(p.y)}`).join(" ");
const round = (value: number): number => Math.round(value * 10) / 10;

/** Metros con coma, como se anotan en el croquis: 5,20. Con milímetros sueltos, tres decimales. */
export function metres(mm: number): string {
  const digits = Math.abs(mm / 10 - Math.round(mm / 10)) < 0.05 ? 2 : 3;
  return (mm / 1000).toFixed(digits).replace(".", ",");
}

export const squareMetres = (value: number): string => `${value.toFixed(1).replace(".", ",")} m²`;

/** El plano en SVG. Dibuja las mismas figuras que el PDF y el DXF (`planDrawing`). */
export function PlanView({
  drawing,
  changed = [],
  ghosts = null,
  label,
  small = false,
  className,
}: PlanViewProps) {
  const { bounds, text_mm: text } = drawing;
  const width = bounds.max_x - bounds.min_x;
  const height = bounds.max_y - bounds.min_y;
  const thin = text * (small ? 0.14 : 0.055);
  const medium = text * (small ? 0.22 : 0.1);
  const isNew = new Set(changed);
  const colour = (id: string): string => (isNew.has(id) ? "var(--pencil)" : "var(--ink)");

  return (
    <svg
      viewBox={`${bounds.min_x} ${bounds.min_y} ${width} ${height}`}
      role="img"
      aria-label={label}
      className={className}
      style={{ fontFamily: "var(--font-plan)", fontWeight: 500 }}
    >
      {drawing.soffits.map((soffit) => (
        <polygon
          key={soffit.id}
          points={points(soffit.polygon)}
          fill="none"
          stroke={colour(soffit.id)}
          strokeWidth={medium}
          strokeDasharray={`${text * 0.6} ${text * 0.35}`}
        />
      ))}

      {[...drawing.equipment]
        // Lo colgado va al final y sin relleno, para que se vea lo que tiene debajo.
        .sort((p, q) => Number(p.overhead) - Number(q.overhead))
        .map((item) => (
          <polygon
            key={item.id}
            points={points(item.polygon)}
            fill={item.overhead ? "none" : "var(--sheet)"}
            stroke={colour(item.id)}
            strokeWidth={medium}
            strokeDasharray={item.overhead ? `${text * 0.6} ${text * 0.35}` : undefined}
          />
        ))}

      {drawing.walls.map((wall) => {
        const ink = colour(wall.id);
        const shapes = [wall.polygon, ...wall.joints];
        if (wall.kind === "demolish") {
          return (
            <polygon
              key={wall.id}
              points={points(wall.polygon)}
              fill="var(--redline-soft)"
              stroke="var(--redline)"
              strokeWidth={medium}
              strokeDasharray={`${text * 0.5} ${text * 0.3}`}
            />
          );
        }
        const existing = wall.kind === "existing";
        return (
          <g
            key={wall.id}
            stroke={ink}
            strokeWidth={existing ? thin : medium}
            strokeLinejoin="round"
          >
            {shapes.map((shape, index) => (
              <polygon key={index} points={points(shape)} fill={existing ? ink : "var(--sheet)"} />
            ))}
            {existing ? null : (
              <NewWallHatch shape={wall.polygon} step={text * 0.55} width={thin} />
            )}
          </g>
        );
      })}

      {drawing.openings.map((opening) => (
        <g key={opening.id} stroke={colour(opening.id)} strokeWidth={thin} fill="none">
          <polygon
            points={points(opening.gap)}
            fill="var(--sheet)"
            stroke="var(--sheet)"
            strokeWidth={medium}
          />
          {opening.lines.map(([a, b], index) => (
            <line
              key={index}
              x1={round(a.x)}
              y1={round(a.y)}
              x2={round(b.x)}
              y2={round(b.y)}
              strokeWidth={medium}
            />
          ))}
          {opening.arcs.map((arc, index) => (
            <path key={index} d={arcPath(arc)} />
          ))}
        </g>
      ))}

      {ghosts ? <GhostShapes ghosts={ghosts} width={medium} text={text} /> : null}

      {small ? null : (
        <>
          {drawing.dims.map((dim, index) => (
            <DimLine key={index} dim={dim} text={text} thin={thin} />
          ))}
          {drawing.equipment.map((item) => (
            <text
              key={item.id}
              transform={`translate(${round(item.text.at.x)} ${round(item.text.at.y)}) rotate(${item.text.angle})`}
              textAnchor="middle"
              fontSize={item.text.size}
              fill={colour(item.id)}
            >
              {item.text.lines.map((line, index) => (
                <tspan
                  key={index}
                  x={0}
                  y={item.text.size * (0.35 + 1.15 * (index - (item.text.lines.length - 1) / 2))}
                >
                  {line}
                </tspan>
              ))}
            </text>
          ))}
          {drawing.notes.map((note) => (
            <text
              key={note.id}
              x={round(note.at.x)}
              y={round(note.at.y)}
              textAnchor="middle"
              fontSize={text * 1.15}
              fill={colour(note.id)}
              stroke="var(--sheet)"
              strokeWidth={text * 0.3}
              paintOrder="stroke"
            >
              {note.text}
              {note.area_m2 === undefined ? null : (
                <tspan x={round(note.at.x)} dy={text * 1.2} fontSize={text} fill="var(--ink-soft)">
                  {squareMetres(note.area_m2)}
                </tspan>
              )}
            </text>
          ))}
        </>
      )}
    </svg>
  );
}

/** Muro nuevo: achurado diagonal, hecho con líneas para que se vea igual en todos los navegadores. */
function NewWallHatch({
  shape,
  step,
  width,
}: {
  shape: readonly Point[];
  step: number;
  width: number;
}) {
  return (
    <g strokeWidth={width}>
      {hatchLines(shape, step).map(([a, b], index) => (
        <line key={index} x1={round(a.x)} y1={round(a.y)} x2={round(b.x)} y2={round(b.y)} />
      ))}
    </g>
  );
}

/** Cortes de un polígono convexo con rectas a 45°, separadas `step`. */
function hatchLines(shape: readonly Point[], step: number): Array<[Point, Point]> {
  const level = (p: Point): number => p.x + p.y;
  const from = Math.min(...shape.map(level));
  const to = Math.max(...shape.map(level));
  const lines: Array<[Point, Point]> = [];
  for (let at = from + step / 2; at < to; at += step) {
    const cuts: Point[] = [];
    shape.forEach((a, index) => {
      const b = shape[(index + 1) % shape.length] as Point;
      const la = level(a) - at;
      const lb = level(b) - at;
      if (la === lb || la * lb > 0) return;
      const t = la / (la - lb);
      cuts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    });
    if (cuts.length >= 2) lines.push([cuts[0] as Point, cuts[1] as Point]);
  }
  return lines;
}

function arcPath(arc: { from: Point; to: Point; center: Point; radius: number }): string {
  const turn =
    (arc.from.x - arc.center.x) * (arc.to.y - arc.center.y) -
    (arc.from.y - arc.center.y) * (arc.to.x - arc.center.x);
  const r = round(arc.radius);
  return `M ${round(arc.from.x)} ${round(arc.from.y)} A ${r} ${r} 0 0 ${turn > 0 ? 1 : 0} ${round(arc.to.x)} ${round(arc.to.y)}`;
}

function DimLine({
  dim,
  text,
  thin,
}: {
  dim: Drawing["dims"][number];
  text: number;
  thin: number;
}) {
  const dx = dim.line_b.x - dim.line_a.x;
  const dy = dim.line_b.y - dim.line_a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return null;
  let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle <= -90.001) angle += 180;
  if (Math.abs(angle - 90) < 0.01) angle = -90;
  const value = metres(dim.value);
  // Un tramo corto lleva la letra más chica para no pisar al de al lado.
  const size = Math.max(text * 0.62, Math.min(text, (length * 0.92) / (value.length * 0.5)));
  const mid = { x: (dim.line_a.x + dim.line_b.x) / 2, y: (dim.line_a.y + dim.line_b.y) / 2 };
  const tick = text * 0.22;
  return (
    <g stroke="var(--ink-soft)" strokeWidth={thin}>
      <line x1={dim.a.x} y1={dim.a.y} x2={dim.line_a.x} y2={dim.line_a.y} strokeOpacity={0.45} />
      <line x1={dim.b.x} y1={dim.b.y} x2={dim.line_b.x} y2={dim.line_b.y} strokeOpacity={0.45} />
      <line x1={dim.line_a.x} y1={dim.line_a.y} x2={dim.line_b.x} y2={dim.line_b.y} />
      {[dim.line_a, dim.line_b].map((end, index) => (
        <line
          key={index}
          x1={end.x - tick}
          y1={end.y + tick}
          x2={end.x + tick}
          y2={end.y - tick}
          strokeWidth={thin * 2}
        />
      ))}
      <text
        transform={`translate(${round(mid.x)} ${round(mid.y)}) rotate(${round(angle)})`}
        y={-size * 0.28}
        textAnchor="middle"
        fontSize={size}
        fill="var(--ink)"
        stroke="var(--sheet)"
        strokeWidth={size * 0.22}
        paintOrder="stroke"
      >
        {value}
      </text>
    </g>
  );
}

function GhostShapes({ ghosts, width, text }: { ghosts: Ghosts; width: number; text: number }) {
  const shapes = [
    ...ghosts.walls.map((item) => item.polygon),
    ...ghosts.openings.map((item) => item.gap),
    ...ghosts.equipment.map((item) => item.polygon),
  ];
  return (
    <g
      fill="none"
      stroke="var(--redline)"
      strokeWidth={width}
      strokeDasharray={`${text * 0.3} ${text * 0.3}`}
    >
      {shapes.map((shape, index) => (
        <polygon key={index} points={points(shape)} />
      ))}
    </g>
  );
}
