import Svg, { Circle, Path } from "react-native-svg";
import { tokens } from "./theme.ts";

/** Drawn for Levanta (`docs/levanta-v2/diseno/fuente/base.py`). Width, height and strokes. */
const ICONS = {
  back: [11, 18, "M9 2L2 9l7 7"],
  next: [11, 18, "M2 2l7 7-7 7"],
  erase: [30, 24, "M9 3h18v18H9L2 12zM14.5 8.5l7 7M21.5 8.5l-7 7"],
  voice: [26, 24, "M3 9v6h4l6 5V4L7 9zM17 8.5a5 5 0 0 1 0 7M20 5a10 10 0 0 1 0 14"],
  silent: [26, 24, "M3 9v6h4l6 5V4L7 9zM17.5 9l6 6M23.5 9l-6 6"],
  pause: [16, 24, "M4 4v16M12 4v16"],
  photo: [26, 24, "M3 7h5l2-3h6l2 3h5v13H3zM17 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0"],
  warning: [26, 24, "M13 2.5L24 21.5H2zM13 9.5v5.5M13 18v.4"],
  noSignal: [
    28,
    24,
    "M3 9.2c3-2.9 6.8-4.5 11-4.5s8 1.6 11 4.5M7.3 13.6c1.8-1.7 4.1-2.7 6.7-2.7s4.9 1 6.7 2.7M14 19.6v.3M4.5 21.5L23.5 2.5",
  ],
  close: [20, 20, "M3 3l14 14M17 3L3 17"],
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, color, height }: { name: IconName; color: string; height: number }) {
  const [w, h, path] = ICONS[name];
  return (
    <Svg width={(w * height) / h} height={height} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <Path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={tokens.icono.trazo}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Done, going, or still to come. */
export function Mark({
  state,
  size,
  line,
  quiet,
}: {
  state: "done" | "going" | "waiting";
  size: number;
  line: string;
  quiet: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      {state === "done" ? (
        <Path
          d="M4 12l6 6L20 6"
          stroke={line}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <Circle cx={12} cy={12} r={9} stroke={quiet} strokeWidth={2} />
      )}
      {state === "going" && (
        <Path d="M12 3a9 9 0 0 1 9 9" stroke={line} strokeWidth={3} strokeLinecap="round" />
      )}
    </Svg>
  );
}
