import Svg, { G, Path, Text as SvgText } from "react-native-svg";
import { type Coverage, type Missing, SIDES } from "../logic/coverage.ts";
import { color, font, parts, tokens } from "./theme.ts";

const CENTRE = parts.ring / 2;
const OUTER = [49, 64] as const;
const INNER = [32, 46] as const;
const HALF_GAP = 2.2;

/** One side of one ring. Up is where the person looks. */
function slice(side: number, [r0, r1]: readonly [number, number]): string {
  const degrees = 360 / SIDES;
  const [a0, a1] = [
    side * degrees - degrees / 2 + HALF_GAP,
    side * degrees + degrees / 2 - HALF_GAP,
  ];
  const at = (r: number, a: number) => {
    const angle = ((a - 90) * Math.PI) / 180;
    return `${(CENTRE + r * Math.cos(angle)).toFixed(1)} ${(CENTRE + r * Math.sin(angle)).toFixed(1)}`;
  };
  return `M${at(r1, a0)}A${r1} ${r1} 0 0 1 ${at(r1, a1)}L${at(r0, a1)}A${r0} ${r0} 0 0 0 ${at(r0, a0)}Z`;
}

/** How many photos and which side is missing: the room from above, with the person in the middle. */
export function Ring({
  coverage: { walls, floor },
  missing,
  heading,
  photos,
  label,
}: {
  coverage: Coverage;
  missing: Missing;
  heading: number;
  photos: number;
  label: string;
}) {
  const wanted = new Set("sides" in missing ? missing.sides : []);
  const rings = [
    ["walls", walls, OUTER],
    ["floor", floor, INNER],
  ] as const;
  const slices = rings.flatMap(([ring, done, radius]) =>
    Array.from({ length: SIDES }, (_, side) => ({
      key: `${ring}${side}`,
      path: slice(side, radius),
      done: done.has(side),
      wanted: missing.what === ring && wanted.has(side),
    })),
  );
  return (
    <Svg width={parts.ring} height={parts.ring} role="img" aria-label={label}>
      <G rotation={-heading} origin={`${CENTRE}, ${CENTRE}`}>
        {slices.map(({ key, path, done, wanted: now }) => (
          <Path
            key={key}
            d={path}
            fill={done ? color.celeste : "none"}
            stroke={now ? color.amarillo : done ? color.celeste : color.lapiz}
            strokeWidth={now ? 2.4 : 1.4}
            strokeLinejoin="round"
          />
        ))}
      </G>
      <SvgText
        x={CENTRE}
        y={CENTRE + 9}
        textAnchor="middle"
        fill={color.tinta}
        fontFamily={font(600)}
        fontSize={tokens.letra.escala.hoja.tamano}
      >
        {photos}
      </SvgText>
    </Svg>
  );
}
