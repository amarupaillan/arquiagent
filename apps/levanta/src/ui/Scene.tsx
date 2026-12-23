import { memo } from "react";
import Svg, { Polygon, Rect } from "react-native-svg";
import { exampleResult } from "../logic/example.ts";
import { sceneFrom } from "../logic/scene.ts";
import { between, color } from "./theme.ts";

const kitchen = exampleResult(false);
const EYE = { x: 1.3, y: 1.15, z: 1.2 };

/** What the example's camera sees, and its photos: the made-up kitchen, drawn. */
export const Scene = memo(function Scene({
  heading,
  below,
  width,
  height,
}: {
  heading: number;
  below: number;
  width: number;
  height: number;
}) {
  const tone = (light: number) => between(color.hondo, color.tinta, light);
  // Walking a little around the middle, so that no two photos are the same.
  const turn = (heading * Math.PI) / 180;
  const eye = { ...EYE, x: EYE.x - 0.35 * Math.sin(turn), y: EYE.y - 0.35 * Math.cos(turn) };
  return (
    <Svg width={width} height={height} aria-hidden>
      <Rect width={width} height={height} fill={tone(0.4)} />
      {sceneFrom(kitchen, eye, { heading, below }, { width, height }).map(
        ({ points, light }, i) => (
          <Polygon
            key={i}
            points={points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}
            fill={tone(light)}
            stroke={tone(light * 0.7)}
            strokeWidth={1}
            strokeLinejoin="round"
          />
        ),
      )}
    </Svg>
  );
});
