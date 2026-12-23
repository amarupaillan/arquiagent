import { useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import Svg, { G, Line, Path, Polygon, Rect, Text as SvgText, TSpan } from "react-native-svg";
import type { Point3 } from "@arquiagent/scan-contract";
import type { Element } from "../logic/elements.ts";
import {
  type Dot,
  depthOf,
  FIRST_TILT,
  FIRST_TURN,
  fit,
  isBehind,
  project,
  type View as Look,
  visibleFaces,
} from "../logic/view3d.ts";
import { color, font, parts, tokens } from "./theme.ts";

export const polygon = (dots: readonly Dot[]): string =>
  dots.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

function Stroke({
  from,
  to,
  tone = color.lapiz,
  width = 1.6,
}: {
  from: Dot;
  to: Dot;
  tone?: string;
  width?: number;
}) {
  return (
    <Line
      x1={from.x}
      y1={from.y}
      x2={to.x}
      y2={to.y}
      stroke={tone}
      strokeWidth={width}
      strokeLinecap="round"
    />
  );
}

export function Box({
  element,
  look,
  tone = color.lapiz,
  width = 1.5,
  fill = color.fondo,
}: {
  element: Element;
  look: Look;
  tone?: string;
  width?: number;
  fill?: string;
}) {
  const dots = element.vertices.map((vertex) => project(vertex, look));
  return visibleFaces(element, look).map((face) => (
    <Polygon
      key={face.join()}
      points={polygon(face.map((i) => dots[i] as Dot))}
      fill={fill}
      stroke={tone}
      strokeWidth={width}
      strokeLinejoin="round"
    />
  ));
}

const at = ({ a, b }: Element["longest"], along: number, z = 0): Point3 => ({
  x: a.x + (b.x - a.x) * along,
  y: a.y + (b.y - a.y) * along,
  z: a.z + z,
});

/** Towards the outside of the room, one unit. */
const outside = ({ a, b, length }: Element["longest"]): Dot => ({
  x: -(b.y - a.y) / length,
  y: (b.x - a.x) / length,
});

/** Lines go past the corners a little, as on the drawing board. */
const PAST = 0.02;

function Wall({ wall, look }: { wall: Element; look: Look }) {
  const height = (wall.vertices[2] as Point3).z;
  const past = PAST * 4;
  const over = past / wall.longest.length;
  const p = (along: number, z: number) => project(at(wall.longest, along, z), look);
  return (
    <>
      <Polygon
        points={polygon(wall.vertices.map((vertex) => project(vertex, look)))}
        fill={color.hondo}
        fillOpacity={0.55}
      />
      <Stroke from={p(-over, 0)} to={p(1 + over, 0)} />
      <Stroke from={p(-over, height)} to={p(1 + over, height)} />
      <Stroke from={p(0, -past / 2)} to={p(0, height + past)} />
      <Stroke from={p(1, -past / 2)} to={p(1, height + past)} />
    </>
  );
}

/** A wall that would hide the room: two lines on the floor. */
function FrontWall({
  wall,
  look,
  tone,
  thick,
}: {
  wall: Element;
  look: Look;
  tone: string;
  thick: boolean;
}) {
  const out = outside(wall.longest);
  const p = (along: number, by: number) => {
    const { x, y, z } = at(wall.longest, along);
    return project({ x: x + out.x * by, y: y + out.y * by, z }, look);
  };
  const width = thick ? 4 : 1.6;
  return (
    <>
      <Stroke from={p(0, 0)} to={p(1, 0)} tone={tone} width={width} />
      <Stroke from={p(0, 0.09)} to={p(1, 0.09)} tone={tone} width={1.6} />
    </>
  );
}

/** A door on the floor, with its leaf open to the inside. */
function Door({ door, look }: { door: Element; look: Look }) {
  const { a, b, length } = door.longest;
  const out = outside(door.longest);
  const swing = (degrees: number): Dot => {
    const t = (degrees * Math.PI) / 180;
    const [along, across] = [Math.cos(t) * length, Math.sin(t) * length];
    return project(
      {
        x: a.x + ((b.x - a.x) / length) * along - out.x * across,
        y: a.y + ((b.y - a.y) / length) * along - out.y * across,
        z: 0,
      },
      look,
    );
  };
  const arc = Array.from({ length: 10 }, (_, i) => swing(i * 10));
  return (
    <>
      <Stroke
        from={project({ ...a, z: 0 }, look)}
        to={project({ ...b, z: 0 }, look)}
        tone={color.fondo}
        width={5}
      />
      <Stroke from={project({ ...a, z: 0 }, look)} to={swing(90)} />
      <Path
        d={`M${arc.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`}
        fill="none"
        stroke={color.lapiz}
        strokeWidth={1.2}
      />
    </>
  );
}

/** A line with two ticks at 45 degrees and the number beside it, leaning with the drawing. */
function Dimension({
  wall,
  look,
  text,
  tone,
  bold,
}: {
  wall: Element;
  look: Look;
  text: string;
  tone: string;
  bold: boolean;
}) {
  const out = outside(wall.longest);
  const behind = isBehind(wall, look);
  const height = (wall.vertices[2] as Point3).z;
  // In front it goes on the floor, outside the room; behind, over the wall.
  const p = (along: number) => {
    const point = at(wall.longest, along, behind ? height + 0.35 : 0);
    return project(
      behind ? point : { ...point, x: point.x + out.x * 0.48, y: point.y + out.y * 0.48 },
      look,
    );
  };
  const [left, right] = [p(0), p(1)].sort((one, other) => one.x - other.x) as [Dot, Dot];
  const lean = (Math.atan2(right.y - left.y, right.x - left.x) * 180) / Math.PI;
  const middle = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const [letterOfWall, size] = text.split(" ", 2) as [string, string];
  const rest = text.slice(letterOfWall.length + 1) || size;
  return (
    <>
      <Stroke from={left} to={right} tone={tone} width={1.2} />
      {[left, right].map(({ x, y }) => (
        <Stroke
          key={x}
          from={{ x: x - 4.5, y: y + 4.5 }}
          to={{ x: x + 4.5, y: y - 4.5 }}
          tone={tone}
          width={1.8}
        />
      ))}
      <G rotation={lean} origin={`${middle.x}, ${middle.y}`}>
        <SvgText
          x={middle.x}
          y={middle.y + (behind ? -8 : 19)}
          textAnchor="middle"
          fill={tone}
          fontSize={16}
          fontFamily={font(bold ? 500 : 400)}
        >
          <TSpan fontFamily={font(600)}>{letterOfWall}</TSpan>
          <TSpan>{` ${rest}`}</TSpan>
        </SvgText>
      </G>
    </>
  );
}

export function Tag({ x, y, text, tone }: Dot & { text: string; tone: string }) {
  const width = 12 + text.length * 8.5;
  return (
    <>
      <Rect
        x={x - width / 2}
        y={y - 17}
        width={width}
        height={parts.tag}
        rx={3}
        fill={color.hondo}
        stroke={tone}
        strokeWidth={1.3}
      />
      <SvgText
        x={x}
        y={y}
        textAnchor="middle"
        fill={color.tinta}
        fontSize={tokens.letra.escala.cota.tamano}
        fontFamily={font(500)}
      >
        {text}
      </SvgText>
    </>
  );
}

export interface Highlight {
  tone: string;
  /** Its size, on a label. */
  text?: string;
}

/** The whole room in pencil. One finger turns it and two make it larger; a tap points at something. */
export function Room3d({
  elements,
  width,
  height,
  marks = {},
  size,
  label,
  onTap,
}: {
  elements: readonly Element[];
  width: number;
  height: number;
  marks?: Record<string, Highlight>;
  /** The only dimension: the longest wall. */
  size?: { wall: Element; text: string; tone: string; bold: boolean };
  label: string;
  onTap?(dot: Dot, look: Look): void;
}) {
  const [turn, setTurn] = useState(FIRST_TURN);
  const [zoom, setZoom] = useState(1);
  const base = useMemo(
    () =>
      fit(
        elements.flatMap(({ vertices }) => vertices),
        { width, height },
        { x: 40, top: 14, bottom: size ? 44 : 22 },
        turn,
        FIRST_TILT,
      ),
    [elements, height, size, turn, width],
  );
  const look: Look = {
    ...base,
    zoom: base.zoom * zoom,
    x0: width / 2 + (base.x0 - width / 2) * zoom,
    y0: height / 2 + (base.y0 - height / 2) * zoom,
  };
  const now = useRef({ look, turn, zoom, onTap });
  now.current = { look, turn, zoom, onTap };
  const start = useRef({ turn: 0, zoom: 1, apart: 0 });
  const hands = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start.current = { turn: now.current.turn, zoom: now.current.zoom, apart: 0 };
      },
      onPanResponderMove: ({ nativeEvent: { touches } }, { dx }) => {
        const [one, other] = touches;
        if (one && other) {
          const apart = Math.hypot(one.pageX - other.pageX, one.pageY - other.pageY);
          if (start.current.apart === 0) start.current.apart = apart;
          setZoom(Math.max(1, Math.min(4, (start.current.zoom * apart) / start.current.apart)));
        } else if (start.current.apart === 0) {
          setTurn(start.current.turn + dx / 2);
        }
      },
      onPanResponderRelease: ({ nativeEvent: { locationX: x, locationY: y } }, { dx, dy }) => {
        if (Math.hypot(dx, dy) < 8 && start.current.apart === 0)
          now.current.onTap?.({ x, y }, now.current.look);
      },
    }),
  ).current;

  const walls = elements.filter(({ kind }) => kind === "wall");
  const doors = elements.filter(({ kind }) => kind === "opening");
  const far = (a: Element, b: Element) => depthOf(b, look) - depthOf(a, look);
  const behind = walls.filter((wall) => isBehind(wall, look)).sort(far);
  const inFront = walls.filter((wall) => !isBehind(wall, look));
  const isFrontOpening = (opening: Element) => !isBehind(opening, look);
  return (
    <View {...hands.panHandlers} style={{ width, height }} role="img" aria-label={label} accessible>
      <Svg width={width} height={height} pointerEvents="none">
        <Polygon
          points={polygon(walls.map(({ longest }) => project(longest.a, look)))}
          fill={color.hondo}
          fillOpacity={0.35}
        />
        {behind.map((wall) => (
          <Wall key={wall.id} wall={wall} look={look} />
        ))}
        {doors
          .filter((opening) => !isFrontOpening(opening))
          .map((opening) => (
            <Polygon
              key={opening.id}
              points={polygon(opening.vertices.map((vertex) => project(vertex, look)))}
              fill={color.fondo}
              stroke={color.lapiz}
              strokeWidth={1.4}
            />
          ))}
        {elements
          .filter(({ kind }) => kind === "box")
          .sort(far)
          .map((box) => (
            <Box
              key={box.id}
              element={box}
              look={look}
              {...(marks[box.id] && { tone: marks[box.id]?.tone, width: 2.6 })}
            />
          ))}
        {inFront.map((wall) => (
          <FrontWall
            key={wall.id}
            wall={wall}
            look={look}
            tone={marks[wall.id]?.tone ?? color.lapiz}
            thick={marks[wall.id] !== undefined}
          />
        ))}
        {doors
          .filter((opening) => isFrontOpening(opening) && opening.label.startsWith("la puerta"))
          .map((door) => (
            <Door key={door.id} door={door} look={look} />
          ))}
        {[...behind, ...doors]
          .filter(({ id }) => marks[id])
          .map((one) => (
            <Stroke
              key={one.id}
              from={project(one.longest.a, look)}
              to={project(one.longest.b, look)}
              tone={marks[one.id]?.tone}
              width={4}
            />
          ))}
        {size && <Dimension {...size} look={look} />}
        {elements
          .filter(({ id }) => marks[id]?.text && id !== size?.wall.id)
          .map((one) => {
            const { x, y } = project(at(one.longest, 0.5), look);
            return (
              <Tag
                key={one.id}
                x={x}
                y={y - 4}
                text={marks[one.id]?.text ?? ""}
                tone={marks[one.id]?.tone ?? color.tinta}
              />
            );
          })}
      </Svg>
    </View>
  );
}
