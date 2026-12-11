import type { RefObject } from "react";

import {
  PLAN_DIMENSIONS,
  PLAN_EQUIPMENT,
  PLAN_GAPS,
  PLAN_WALLS,
} from "../lib/plan";

// The plan is drawn in mm inside one <g>. InkCanvas writes the same View matrix
// to this group's transform on every frame, so ink and plan stay aligned.
export function PlanSvg({ groupRef }: { groupRef: RefObject<SVGGElement | null> }) {
  return (
    <svg className="plan-svg" role="img" aria-label="Planta de prueba">
      <g ref={groupRef}>
        {PLAN_WALLS.map((w) => (
          <line
            key={w.id}
            x1={w.x1}
            y1={w.y1}
            x2={w.x2}
            y2={w.y2}
            stroke="#2b2b2b"
            strokeWidth={w.thickness}
          />
        ))}
        {PLAN_GAPS.map((g) => (
          <g key={`gap-${g.x}-${g.y}`}>
            <rect x={g.x} y={g.y - 100} width={g.w} height={200} fill="#f7f7f5" />
            <text x={g.x + g.w / 2} y={g.y + 320} textAnchor="middle" fontSize={180} fill="#555">
              {g.label}
            </text>
          </g>
        ))}
        {PLAN_EQUIPMENT.map((e) => (
          <g key={e.id}>
            <rect x={e.x} y={e.y} width={e.w} height={e.d} fill="#dfe7ef" stroke="#3d5a80" strokeWidth={20} />
            <text
              x={e.x + e.w / 2}
              y={e.y + e.d / 2}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={200}
              fill="#1d3557"
            >
              {e.label}
            </text>
          </g>
        ))}
        {PLAN_DIMENSIONS.map((d) => (
          <g key={`dim-${d.y}`}>
            <line x1={d.x1} y1={d.y} x2={d.x2} y2={d.y} stroke="#6c757d" strokeWidth={20} />
            <text x={(d.x1 + d.x2) / 2} y={d.y - 120} textAnchor="middle" fontSize={200} fill="#495057">
              {d.text}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
