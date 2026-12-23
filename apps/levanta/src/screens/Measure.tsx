import type { ScaleVersion } from "@arquiagent/scale-engine";
import type { ScaleReference } from "@arquiagent/scan-contract";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, TextInput, useWindowDimensions, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Line, Text as SvgText } from "react-native-svg";
import {
  type Doubt,
  expectedMm,
  lengthOf,
  type Option,
  SHEET_MM,
  type Tool,
} from "../logic/conversation.ts";
import { bare, type Element, type Kind } from "../logic/elements.ts";
import { fill, metres, phrase } from "../logic/phrases.ts";
import { press, readMeasure, type Typed, typedMetres } from "../logic/measure.ts";
import {
  type Dot,
  type End,
  FIRST_TILT,
  fit,
  lensAt,
  pick,
  project,
  REACH,
  snap,
  turnFor,
  type View as Look,
} from "../logic/view3d.ts";
import { platform } from "../platform";
import { OTHER, type TextKey, TEXTS } from "../texts.ts";
import { useApp, useSay } from "../ui/app-context.ts";
import { Icon } from "../ui/Icon.tsx";
import {
  Button,
  Foot,
  Header,
  Middle,
  Notice,
  Pair,
  Row,
  Screen,
  Sheet,
  SoundButton,
  T,
  Tabs,
} from "../ui/parts.tsx";
import { Box, Room3d } from "../ui/Room3d.tsx";
import { color, font, gap, GROWS, letter, parts, row, tokens } from "../ui/theme.ts";

export const KIND: Record<Kind, TextKey> = {
  wall: "que.muro",
  opening: "que.vano",
  box: "que.otra",
};

/** "¿Qué mediste?", over the 3D, with what helps the most first. */
export function WhatSheet({
  options,
  version,
  onElement,
  onPick,
  onSheet,
  onClose,
}: {
  options: readonly Option[];
  version: ScaleVersion | null;
  onElement(element: Element): void;
  onPick(what: Kind): void;
  onSheet(): void;
  onClose(): void;
}) {
  const about = ({ longest: { length } }: Element) =>
    version ? phrase("que.aprox", { largo: metres(length * version.mm_per_unit) }) : "";
  return (
    <Sheet title={TEXTS["que.titulo"]} note={TEXTS["que.texto"]} onClose={onClose}>
      {options.map((option, i) => {
        if (option.type === "sheet") {
          return (
            <Row
              key="sheet"
              first={i === 0}
              text={TEXTS["que.hoja"]}
              right={`${String(SHEET_MM / 10).replace(".", ",")} cm`}
              onPress={onSheet}
            />
          );
        }
        if (option.type === "pick") {
          return (
            <Row
              key={option.what}
              first={i === 0}
              text={TEXTS[KIND[option.what]]}
              onPress={() => onPick(option.what)}
            />
          );
        }
        const { element } = option;
        // Nothing on screen says yet which one is F.
        const name =
          element.kind === "wall" && !version
            ? OTHER.muro_largo
            : element.named
              ? fill(element.label)
              : version
                ? phrase("que.sin_nombre", {
                    largo: metres(element.longest.length * version.mm_per_unit),
                  })
                : OTHER.mueble;
        return (
          <Row
            key={element.id}
            first={i === 0}
            text={name}
            right={element.named ? about(element) : ""}
            onPress={() => onElement(element)}
          />
        );
      })}
    </Sheet>
  );
}

/** Without a 3D yet: what was measured, and its ends come later. */
export function NoteSheet({ onWhat, onClose }: { onWhat(what: Kind): void; onClose(): void }) {
  return (
    <Sheet title={TEXTS["que.titulo"]} note={TEXTS["que.texto"]} onClose={onClose}>
      {(["wall", "opening", "box"] as const).map((what, i) => (
        <Row
          key={what}
          first={i === 0}
          text={what === "wall" ? OTHER.un_muro : TEXTS[KIND[what]]}
          onPress={() => onWhat(what)}
        />
      ))}
    </Sheet>
  );
}

/** Touch in the whole room which wall, opening or thing it was. */
export function PickOne({
  elements,
  what,
  back,
  example,
  onElement,
  onBack,
}: {
  elements: readonly Element[];
  what: Kind;
  back: string;
  example: boolean;
  onElement(element: Element): void;
  onBack(): void;
}) {
  const { width, height } = useWindowDimensions();
  const [missed, setMissed] = useState(false);
  platform.useAwake();
  const those = elements.filter(({ kind }) => kind === what);
  const tap = (dot: Dot, look: Look) => {
    const element = pick(those, look, dot);
    if (element) onElement(element);
    else setMissed(true);
  };
  return (
    <Screen onBack={onBack}>
      <Header back={back} onBack={onBack} example={example} right={<SoundButton />} />
      <Middle space={gap.blocks}>
        <View style={{ marginHorizontal: -gap.edge }}>
          <Room3d
            elements={elements}
            width={width}
            height={Math.max(200, Math.min(420, height - 330))}
            marks={Object.fromEntries(
              those.map((one) => [
                one.id,
                // Walls and openings are told apart by their letter: "F", "P1".
                {
                  tone: color.celeste,
                  ...(what !== "box" && { text: one.label.split(" ").at(-1) }),
                },
              ]),
            )}
            label={TEXTS[KIND[what]]}
            onTap={tap}
          />
        </View>
        <T size="medida" title>
          {what === "wall" ? OTHER.un_muro : TEXTS[KIND[what]]}
        </T>
        {missed && <Notice text={TEXTS["tocar.nada"]} />}
        {/* The same without aiming: for one hand, and for whoever does not see the drawing. */}
        <View>
          {those.map((element, i) => (
            <Row
              key={element.id}
              first={i === 0}
              text={element.named ? fill(element.label) : `${OTHER.mueble} ${i + 1}`}
              onPress={() => onElement(element)}
            />
          ))}
        </View>
      </Middle>
    </Screen>
  );
}

/** One thing in ink, with the floor under it. */
function Alone({
  element,
  look,
  width,
  bold = 1,
}: {
  element: Element;
  look: Look;
  width: number;
  bold?: number;
}) {
  const { a, b } = element.longest;
  const [p, q] = [project({ ...a, z: 0 }, look), project({ ...b, z: 0 }, look)];
  const slope = Math.abs(q.x - p.x) < 1 ? 0 : (q.y - p.y) / (q.x - p.x);
  return (
    <>
      <Line
        x1={-width}
        y1={p.y + slope * (-width - p.x)}
        x2={2 * width}
        y2={p.y + slope * (2 * width - p.x)}
        stroke={color.lapiz}
        strokeWidth={1.2 * bold}
      />
      <Box element={element} look={look} tone={color.tinta} width={2.6 * bold} fill={color.hondo} />
    </>
  );
}

function EndMark({ at, n, size }: { at: Dot; n: 1 | 2; size: number }) {
  return (
    <>
      <Circle
        cx={at.x}
        cy={at.y}
        r={size / 2}
        fill={color.fondo}
        stroke={color.tinta}
        strokeWidth={3}
      />
      <SvgText
        x={at.x}
        y={at.y + 6}
        textAnchor="middle"
        fill={color.tinta}
        fontSize={17}
        fontFamily={font(600)}
      >
        {String(n)}
      </SvgText>
    </>
  );
}

export interface Ends {
  a: End;
  b: End;
  /** Points of the screen per scan unit. */
  zoom: number;
}

/** The two ends of what was measured. One finger marks, with a lens; two turn it. */
export function Touch({
  element,
  back,
  example,
  onEnds,
  onOther,
  onBack,
}: {
  element: Element;
  back: string;
  example: boolean;
  onEnds(ends: Ends): void;
  onOther(): void;
  onBack(): void;
}) {
  const { width, height: screen } = useWindowDimensions();
  platform.useAwake();
  const height = Math.max(200, Math.min(400, screen - 444));
  const [turn, setTurn] = useState(() => turnFor(element));
  const [first, setFirst] = useState<End | null>(null);
  const [finger, setFinger] = useState<Dot | null>(null);
  const [notice, setNotice] = useState<"tocar.cerca" | "tocar.nada" | null>(null);
  const look = useMemo(
    // Room above for the lens, if there is any.
    () =>
      fit(
        element.vertices,
        { width, height },
        { x: 56, top: Math.min(130, height * 0.3), bottom: 24 },
        turn,
        FIRST_TILT,
      ),
    [element, height, turn, width],
  );
  const place = (dot: Dot) => {
    const end = snap(element, look, dot);
    if (!end) return setNotice("tocar.nada");
    if (!first) {
      setNotice(null);
      return setFirst(end);
    }
    const [p, q] = [project(first.point, look), project(end.point, look)];
    if (Math.hypot(p.x - q.x, p.y - q.y) < REACH) return setNotice("tocar.cerca");
    onEnds({ a: first, b: end, zoom: look.zoom });
  };
  const now = useRef({ turn, place });
  now.current = { turn, place };
  const from = useRef<{ turn: number; x: number } | null>(null);
  const hands = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent: { locationX: x, locationY: y } }) => {
        from.current = null;
        setFinger({ x, y });
      },
      onPanResponderMove: ({ nativeEvent: { touches, locationX: x, locationY: y } }) => {
        const [one, other] = touches;
        if (one && other) {
          const middle = (one.pageX + other.pageX) / 2;
          from.current ??= { turn: now.current.turn, x: middle };
          setFinger(null);
          setTurn(from.current.turn + (middle - from.current.x) / 2);
        } else if (!from.current) setFinger({ x, y });
      },
      onPanResponderRelease: ({ nativeEvent: { locationX: x, locationY: y } }) => {
        setFinger(null);
        if (!from.current) now.current.place({ x, y });
      },
      onPanResponderTerminate: () => setFinger(null),
    }),
  ).current;

  const title = TEXTS[first ? "tocar.segundo" : "tocar.primero"];
  useSay(title);
  useSay(notice === "tocar.cerca" ? TEXTS["tocar.cerca"] : null);

  const held = finger && snap(element, look, finger);
  const target = held ? project(held.point, look) : finger;
  const lens = finger && target && lensAt(finger, parts.lens);
  const closer = parts.lensZoom;
  const { longest } = element;
  return (
    <Screen onBack={finger ? undefined : onBack}>
      <Header back={back} onBack={onBack} example={example} right={<SoundButton />} />
      <Middle space={4}>
        <View
          {...hands.panHandlers}
          style={{ width, height, marginHorizontal: -gap.edge, marginBottom: gap.blocks }}
          role="img"
          aria-label={`${bare(element.label)}. ${TEXTS["tocar.texto"]}`}
        >
          <Svg width={width} height={height} pointerEvents="none">
            <Alone element={element} look={look} width={width} />
            {first && target && (
              <Line
                {...ends(project(first.point, look), target)}
                stroke={color.amarillo}
                strokeWidth={2}
                strokeDasharray="8 6"
              />
            )}
            {first && <EndMark at={project(first.point, look)} n={1} size={parts.end} />}
            {target && (
              <>
                <Circle
                  cx={target.x}
                  cy={target.y}
                  r={26}
                  fill={color.amarillo}
                  fillOpacity={0.18}
                />
                <Circle cx={target.x} cy={target.y} r={7} fill={color.amarillo} />
              </>
            )}
            {lens && target && (
              <>
                <Defs>
                  <ClipPath id="lens">
                    <Circle cx={lens.x} cy={lens.y} r={parts.lens / 2} />
                  </ClipPath>
                </Defs>
                <Circle cx={lens.x} cy={lens.y} r={parts.lens / 2} fill={color.fondo} />
                <G clipPath="url(#lens)">
                  <Alone
                    element={element}
                    width={width * 2}
                    look={{
                      ...look,
                      zoom: look.zoom * closer,
                      x0: lens.x + (look.x0 - target.x) * closer,
                      y0: lens.y + (look.y0 - target.y) * closer,
                    }}
                  />
                </G>
                <Circle
                  cx={lens.x}
                  cy={lens.y}
                  r={7}
                  fill="none"
                  stroke={color.amarillo}
                  strokeWidth={3}
                />
                <Circle
                  cx={lens.x}
                  cy={lens.y}
                  r={parts.lens / 2}
                  fill="none"
                  stroke={color.amarillo}
                  strokeWidth={3}
                />
              </>
            )}
          </Svg>
        </View>
        <T size="medida" title>
          {title}
        </T>
        {notice ? <Notice text={TEXTS[notice]} /> : <T>{TEXTS["tocar.texto"]}</T>}
      </Middle>
      <Foot>
        <Button
          type="border"
          text={TEXTS["tocar.largo"]}
          // The corners themselves, not where the finger was: only so is a wall verified.
          onPress={() => {
            const [a, b] = [longest.a, longest.b]
              .sort((p, q) => project(p, look).x - project(q, look).x)
              .map((point) => ({ point, byHand: false })) as [End, End];
            onEnds({ a, b, zoom: look.zoom });
          }}
        />
        <Pair>
          {first && (
            <Button
              type="text"
              text={TEXTS["tocar.deshacer"]}
              onPress={() => {
                setFirst(null);
                setNotice(null);
              }}
              style={{ flexGrow: 1 }}
            />
          )}
          <Button
            type="text"
            text={TEXTS["tocar.otra"]}
            onPress={onOther}
            style={{ flexGrow: 1 }}
          />
        </Pair>
      </Foot>
    </Screen>
  );
}

const ends = (a: Dot, b: Dot) => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });

const TOOLS: readonly (readonly [Tool, string])[] = [
  ["laser", TEXTS["escribir.laser"]],
  ["tape", TEXTS["escribir.huincha"]],
  ["known", TEXTS["escribir.sabia"]],
];
const KEYS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [",", "0", "00"],
] as const;

const PROBLEM: Record<Extract<Typed, { error: string }>["error"], TextKey> = {
  empty: "escribir.vacio",
  range: "escribir.rango",
  unreadable: "escribir.vacio",
};

/** The number over the drawing, with which tool it was measured. */
export function Write({
  what,
  element,
  ends: marked,
  version,
  written,
  doubt,
  tool,
  onTool,
  onDone,
  onBack,
}: {
  /** Without a 3D there is only this name. */
  what: string;
  element?: Element;
  ends?: Ends;
  version: ScaleVersion | null;
  /** A number that was already written down, to look at it again. */
  written?: number;
  /** What to ask before using a number. */
  doubt?(mm: number): Doubt | null;
  tool: Tool;
  onTool(tool: Tool): void;
  onDone(mm: number): void;
  onBack(): void;
}) {
  const { width, height } = useWindowDimensions();
  const { large } = useApp();
  platform.useAwake();
  const [text, setText] = useState(written === undefined ? "" : typedMetres(written));
  const [problem, setProblem] = useState<TextKey | null>(null);
  const [odd, setOdd] = useState<{ mm: number; doubt: Doubt } | null>(() => {
    const first = written === undefined ? null : doubt?.(written);
    return written !== undefined && first ? { mm: written, doubt: first } : null;
  });
  const typed = readMeasure(text);
  const expected = marked ? expectedMm(version, marked.a.point, marked.b.point) : null;
  const change = (next: string) => {
    setText(next);
    setProblem(null);
    setOdd(null);
  };
  const done = () => {
    if ("error" in typed) return setProblem(PROBLEM[typed.error]);
    const { mm } = typed;
    const found = doubt?.(mm);
    if (found) setOdd({ mm, doubt: found });
    else onDone(mm);
  };

  const whole =
    element &&
    marked &&
    !marked.a.byHand &&
    !marked.b.byHand &&
    Math.abs(lengthOf(marked.a.point, marked.b.point) - element.longest.length) < 1e-6;
  const title = element
    ? whole
      ? phrase("escribir.titulo", { cosa: bare(element.label) })
      : bare(element.label)
    : what;
  const about =
    expected === null
      ? TEXTS["escribir.sin"]
      : phrase("escribir.texto", { largo: metres(expected) });
  const read =
    !("error" in typed) && typed.guessed
      ? `${phrase("escribir.leido", { largo: metres(typed.mm) })} · `
      : "";

  const key = Math.max(tokens.toque.minimo + 8, Math.min(88, (height - 500) / 4));
  const drawing = Math.max(70, height - 4 * key - 306);
  const look =
    element &&
    fit(
      element.vertices,
      { width, height: drawing },
      { x: 52, ...(element.kind === "box" ? { top: 44, bottom: 14 } : { top: 14, bottom: 44 }) },
      turnFor(element),
      FIRST_TILT,
    );
  return (
    <Screen onBack={onBack}>
      <Header
        back={OTHER.atras}
        onBack={onBack}
        right={<Tabs options={TOOLS} value={tool} onChange={onTool} />}
      />
      <Middle space={2}>
        <TextInput
          value={text}
          onChangeText={change}
          // The app's own keypad writes; this one is only for pasting.
          showSoftInputOnFocus={false}
          caretHidden
          maxFontSizeMultiplier={GROWS.cifra}
          maxLength={20}
          onSubmitEditing={done}
          aria-label={title}
          selectionColor={color.celeste}
          style={[
            letter("cifra"),
            {
              color: problem ? color.aviso : color.amarillo,
              textAlign: "center",
              padding: 0,
              outlineWidth: 0,
              minHeight: letter("cifra").lineHeight,
            },
          ]}
        />
        {element && marked && look && !large ? (
          <Svg width={width} height={drawing} style={{ marginHorizontal: -gap.edge }} aria-hidden>
            <Alone element={element} look={look} width={width} />
            <Measured
              a={project(marked.a.point, look)}
              b={project(marked.b.point, look)}
              up={element.kind === "box" ? 30 : -30}
            />
          </Svg>
        ) : (
          <View style={{ height: large ? 0 : drawing }} />
        )}
        <T size="medida" title>
          {title}
        </T>
        {problem ? (
          <View style={[row, { gap: 10, alignItems: "center" }]} role="alert">
            <Icon name="warning" color={color.aviso} height={tokens.icono.en_una_linea} />
            <T>{TEXTS[problem]}</T>
          </View>
        ) : (
          <T tone="celeste">{read + about}</T>
        )}
      </Middle>
      {odd ? (
        <Foot space={gap.buttons}>
          <Notice text={odd.doubt.text} />
          <Button text={TEXTS["escribir.corregir"]} onPress={() => setOdd(null)} />
          {odd.doubt.possible && (
            <Button
              type="border"
              text={phrase("escribir.raro_si", { largo: metres(odd.mm) })}
              onPress={() => onDone(odd.mm)}
            />
          )}
        </Foot>
      ) : (
        <Foot space={0}>
          <View style={[row, { height: key * 4 }]}>
            <View style={{ flex: 3 }}>
              {KEYS.map((line) => (
                <View key={line[0]} style={[row, { flex: 1 }]}>
                  {line.map((one) => (
                    <Key
                      key={one}
                      label={one === "," ? "coma" : one}
                      onPress={() => change(press(text, one))}
                    >
                      <T size="tecla">{one}</T>
                    </Key>
                  ))}
                </View>
              ))}
            </View>
            <View style={{ flex: 1 }}>
              <View style={[row, { flex: 1 }]}>
                <Key label={OTHER.borrar} onPress={() => change(press(text, "borrar"))}>
                  <Icon name="erase" color={color.tinta} height={tokens.icono.alto} />
                </Key>
              </View>
              <Button
                text={TEXTS["escribir.listo"]}
                onPress={done}
                grows={1.2}
                style={{ flex: 3, paddingHorizontal: 4 }}
              />
            </View>
          </View>
        </Foot>
      )}
    </Screen>
  );
}

function Key({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress(): void;
  children: ReactNode;
}) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 1 - tokens.pulsado.valor : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

/** A dimension line over the two ends, or under them. */
function Measured({ a, b, up }: { a: Dot; b: Dot; up: number }) {
  return (
    <>
      <Line x1={a.x} y1={a.y - up} x2={b.x} y2={b.y - up} stroke={color.amarillo} strokeWidth={2} />
      {[a, b].map(({ x, y }, i) => (
        <G key={i}>
          <Line x1={x} y1={y} x2={x} y2={y - up} stroke={color.amarillo} strokeWidth={1} />
          <Line
            x1={x - 6}
            y1={y - up + 6}
            x2={x + 6}
            y2={y - up - 6}
            stroke={color.amarillo}
            strokeWidth={2.4}
            strokeLinecap="round"
          />
        </G>
      ))}
      <EndMark at={a} n={1} size={parts.endSmall} />
      <EndMark at={b} n={2} size={parts.endSmall} />
    </>
  );
}

/** "Quitar una medida": all of them, also the ones that wait. */
export function RemoveSheet({
  references,
  onRemove,
  onClose,
}: {
  references: readonly ScaleReference[];
  onRemove(id: string): void;
  onClose(): void;
}) {
  return (
    <Sheet title={OTHER.quitar_cual} note={OTHER.quitar_que} onClose={onClose}>
      {references.map(({ id, label, real_mm }, i) => (
        <Row
          key={id}
          first={i === 0}
          text={fill(label)}
          right={`${metres(real_mm)} m`}
          onPress={() => onRemove(id)}
        />
      ))}
    </Sheet>
  );
}
