import type { Page, PageView, Table } from "@arquiagent/scene-core/drawings";
import type { ReactNode } from "react";

/** Grosor impreso de cada cosa, mm. Los mismos del DXF. */
const WEIGHT = { wall: 0.18, opening: 0.18, soffit: 0.25, equipment: 0.25 } as const;
const HEAVY = 0.4;
const THIN = 0.13;

/** La lámina tal como sale en el papel, en milímetros. La viñeta la pone el archivo. */
export function PageSvg({ page, className }: { page: Page; className?: string }) {
  const { width, height } = page.paper;
  const strip = height - page.margin - page.title_height;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role="img"
      aria-label={`${page.name}, escala 1:${page.scale}`}
      style={{ fontFamily: "var(--font-plan)" }}
      fill="none"
      stroke="#17222a"
    >
      <rect width={width} height={height} fill="#fff" stroke="none" />
      <rect
        x={page.margin}
        y={page.margin}
        width={width - 2 * page.margin}
        height={height - 2 * page.margin}
        strokeWidth={0.35}
      />
      <path d={`M${page.margin} ${strip}H${width - page.margin}`} strokeWidth={0.35} />
      <Words x={page.margin + 4} y={strip + 10} size={6} strong>
        {page.name}
      </Words>
      <Words x={width - page.margin - 4} y={strip + 10} size={4.6} anchor="end" strong>
        {`1:${page.scale} · ${page.paper.name}`}
      </Words>
      {page.notes.map((note, i) => (
        <Words
          key={note}
          x={width - page.margin - 4}
          y={strip - 3.4 - (page.notes.length - 1 - i) * 3.6}
          size={2.9}
          anchor="end"
        >
          {note}
        </Words>
      ))}
      {page.warning ? (
        <Words x={page.margin + 4} y={strip - 12} size={3.4} strong fill="#b3372b">
          {page.warning}
        </Words>
      ) : null}
      {page.tables.map((table, i) => (
        <TableSvg key={i} table={table} paper={height} />
      ))}
      {page.views.map((view, i) => (
        <ViewSvg key={i} id={`corte-${i}`} view={view} paper={height} />
      ))}
    </svg>
  );
}

function Words(props: {
  x: number;
  /** Al medio de la letra. */
  y: number;
  size: number;
  anchor?: "start" | "middle" | "end";
  strong?: boolean;
  angle?: number;
  fill?: string;
  children: ReactNode;
}) {
  const { x, y, size, angle } = props;
  return (
    <text
      x={x}
      y={y + size * 0.35}
      fontSize={size}
      textAnchor={props.anchor ?? "start"}
      fontWeight={props.strong ? 600 : 500}
      fill={props.fill ?? "#17222a"}
      stroke="none"
      transform={angle ? `rotate(${angle} ${x} ${y})` : undefined}
    >
      {props.children}
    </text>
  );
}

function ViewSvg({ view, paper, id }: { view: PageView; paper: number; id: string }) {
  const { drawing, scale } = view;
  const { min_x, min_y } = drawing.bounds;
  const top = paper - view.y - view.height;
  const path = (points: readonly { x: number; y: number }[]): string =>
    `M${points.map((p) => `${p.x} ${p.y}`).join("L")}`;
  return (
    <>
      {view.title ? (
        <Words x={view.x + view.width / 2} y={top - 3} size={3.5} anchor="middle" strong>
          {view.title}
        </Words>
      ) : null}
      <g
        transform={`translate(${view.x} ${top}) scale(${1 / scale}) translate(${-min_x} ${-min_y})`}
        strokeLinecap="round"
      >
        <pattern
          id={id}
          width={1.5 * scale}
          height={1.5 * scale}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <path d={`M0 0H${1.5 * scale}`} strokeWidth={0.26 * scale} />
        </pattern>
        {drawing.cuts.map((cut, i) => (
          <path
            key={i}
            d={cut.rings.map((ring) => `${path(ring)}Z`).join("")}
            fillRule="evenodd"
            fill={cut.state === "existing" ? "#17222a" : `url(#${id})`}
            strokeWidth={HEAVY * scale}
          />
        ))}
        {drawing.lines.map((line, i) => (
          <path
            key={i}
            d={path([line.a, line.b])}
            strokeWidth={(line.heavy ? HEAVY : WEIGHT[line.role]) * scale}
          />
        ))}
        {drawing.marks.map((mark, i) => (
          <path key={i} d={path(mark)} strokeWidth={THIN * scale} />
        ))}
        {drawing.dims.map((dim, i) => {
          const { size } = dim.text;
          const tick = size * 0.3;
          return (
            <g key={i} strokeWidth={THIN * scale}>
              <path
                d={
                  path([dim.a, dim.line_a]) +
                  path([dim.b, dim.line_b]) +
                  path([dim.line_a, dim.line_b])
                }
              />
              {[dim.line_a, dim.line_b].map((p, k) => (
                <path
                  key={k}
                  d={`M${p.x - tick} ${p.y + tick}L${p.x + tick} ${p.y - tick}`}
                  strokeWidth={0.25 * scale}
                />
              ))}
              <Words
                x={dim.text.at.x}
                y={dim.text.at.y}
                size={size}
                angle={dim.text.angle}
                anchor="middle"
              >
                {dim.text.shown}
              </Words>
            </g>
          );
        })}
        {drawing.texts.map((text, i) => (
          <Words
            key={i}
            x={text.at.x}
            y={text.at.y}
            size={text.size}
            anchor={text.align === "left" ? "start" : text.align === "right" ? "end" : "middle"}
          >
            {text.text}
          </Words>
        ))}
        {drawing.balloons.map((balloon, i) => (
          <g key={i} strokeWidth={THIN * scale}>
            <circle cx={balloon.at.x} cy={balloon.at.y} r={balloon.r} fill="#fff" />
            <Words x={balloon.at.x} y={balloon.at.y} size={balloon.size} anchor="middle">
              {balloon.text}
            </Words>
          </g>
        ))}
      </g>
    </>
  );
}

function TableSvg({ table, paper }: { table: Table; paper: number }) {
  const { columns, row_height: row, size } = table;
  const width = columns.reduce((sum, c) => sum + c.width, 0);
  const starts = columns.map((_, i) => columns.slice(0, i).reduce((sum, c) => sum + c.width, 0));
  return (
    <g transform={`translate(${table.x} ${paper - table.y})`} strokeWidth={THIN}>
      {[columns.map((c) => c.title), ...table.rows].map((cells, r) => (
        <g key={r}>
          <path d={`M0 ${(r + 1) * row}H${width}`} />
          {cells.map((cell, c) => (
            <Words
              key={c}
              x={(starts[c] ?? 0) + 1}
              y={(r + 0.5) * row}
              size={r === 0 ? size * 0.92 : size}
              strong={r === 0}
            >
              {cell}
            </Words>
          ))}
        </g>
      ))}
    </g>
  );
}
