import type { ScaleVersion } from "@arquiagent/scale-engine";
import { useWindowDimensions, View } from "react-native";
import Svg, { Line, Polygon, Text as SvgText } from "react-native-svg";
import {
  clashOf,
  doorOf,
  inUse,
  sayChanged,
  sayInUse,
  sealOf,
  type ReadyRoom,
  type Settled,
  sizeOf,
  type WallSize,
  wallSizes,
} from "../logic/conversation.ts";
import { bare, type Element, longestWall } from "../logic/elements.ts";
import { centimetres, metres, phrase } from "../logic/phrases.ts";
import { platform } from "../platform";
import { OTHER, TEXTS } from "../texts.ts";
import { useApp, useSay } from "../ui/app-context.ts";
import { Icon } from "../ui/Icon.tsx";
import {
  Button,
  Foot,
  Header,
  Middle,
  Notice,
  Pair,
  Screen,
  Seal,
  SoundButton,
  T,
  VoiceStrip,
} from "../ui/parts.tsx";
import { type Highlight, Room3d } from "../ui/Room3d.tsx";
import { color, faded, font, gap, parts, row, tokens } from "../ui/theme.ts";

/** A change that was just made, to compare and to undo. */
export interface Change {
  before: ScaleVersion;
  label: string;
}

/** The 3D and how its size is. The scale engine decides which state it is, not this screen. */
export function Size({
  settled,
  elements,
  example,
  change,
  refused,
  onMeasure,
  onAgain,
  onLater,
  onRemove,
  onUndo,
  onNoMeasure,
  onAccept,
  onLeave,
}: {
  settled: Settled;
  elements: readonly Element[];
  example: boolean;
  change: Change | null;
  /** What was just tried gives no possible size, and it was not used. */
  refused: boolean;
  onMeasure(): void;
  onAgain(reference: string): void;
  onLater(): void;
  onRemove(): void;
  onUndo(): void;
  onNoMeasure(): void;
  onAccept(): void;
  onLeave(): void;
}) {
  const { width, height } = useWindowDimensions();
  const { large } = useApp();
  platform.useAwake();
  const { room, state } = settled;
  const version = inUse(settled);
  const conflict = state.status === "conflict" ? state.conflicts[0] : undefined;
  const clash = conflict && clashOf(room, elements, conflict);
  const wall = longestWall(elements);
  const letter = bare(wall.label).replace("Muro ", "");
  const count = (kind: Element["kind"]) =>
    elements.filter((element) => element.kind === kind).length;
  const about = `La cocina en tres dimensiones: ${count("wall")} muros, ${count("opening")} entre puertas y ventanas, ${count("box")} equipos.`;

  const sizes = version && wallSizes(room, version);
  const long = sizes?.get(wall.id);
  const marks: Record<string, Highlight> = {};
  if (clash) {
    for (const one of clash.both) {
      if (one.target) marks[one.target] = { tone: color.aviso, text: metres(one.real_mm) };
    }
  } else if (version && !version.provisional) {
    const named = change
      ? version.references.find(({ label }) => label === change.label)
      : undefined;
    const main = named ?? version.references[0];
    if (main?.target) marks[main.target] = { tone: color.tinta, text: metres(main.real_mm) };
  }
  const onWall = clash?.both.find(({ target }) => target === wall.id);
  const dimension = onWall
    ? { wall, text: `${letter} ${metres(onWall.real_mm)}`, tone: color.aviso, bold: true }
    : long
      ? {
          wall,
          text: `${letter} ${approx(long)}`,
          tone: long.verified ? color.tinta : color.celeste,
          bold: long.verified,
        }
      : undefined;
  const label = clash
    ? `${clash.both.map(({ label: name }) => name).join(" y ")}, marcados: sus medidas no calzan entre sí`
    : !version
      ? `${about} ${TEXTS["sello.sin"]}`
      : `${about} ${version.provisional ? `${TEXTS["sello.provisional"]}. ` : ""}${elements
          .filter(({ kind }) => kind === "wall")
          .map((one) => {
            const size = sizes?.get(one.id);
            return `${bare(one.label)}, ${size?.verified ? "" : "aproximado, "}${metres(size?.mm ?? 0)} metros`;
          })
          .join(". ")}`;

  const said = clash
    ? null
    : !version
      ? null
      : change
        ? sayChanged(room, elements, change.before, version, change.label)
        : sayInUse(room, elements, version);
  const question = room.result.unsized
    ? phrase("hoja.horno", { equipo: room.result.unsized })
    : TEXTS["tamano.pregunta"];
  useSay(
    clash
      ? `${TEXTS["choque.titulo"]}. ${clash.text}`
      : (said ?? `${question} ${TEXTS["tamano.pregunta_que"]}`),
  );

  // Measures without a size, and nothing that contradicts them: one of them cannot be.
  const senseless = !clash && !version && room.references.length > 0;
  const removable = room.references.length > 0 && !change;
  const wanted = clash
    ? 290
    : !version
      ? senseless
        ? 220
        : 330
      : room.pending && !change
        ? 210
        : 290;
  const drawing = large
    ? 230
    : Math.max(removable ? 140 : 180, Math.min(wanted, height - (844 - wanted)));
  const model = (
    <View style={{ marginHorizontal: -gap.edge }}>
      <Room3d
        elements={elements}
        width={width}
        height={drawing}
        marks={marks}
        size={dimension}
        label={label}
      />
    </View>
  );
  const strip = said !== null;
  return (
    <Screen onBack={onLeave}>
      <Header
        back={room.name}
        onBack={onLeave}
        example={example}
        right={strip && !large ? undefined : <SoundButton />}
      />
      <Middle>
        {!clash && <Seal seal={sealOf(version)} />}
        {!clash && room.pending && !change && <Notice text={TEXTS["choque.pendiente"]} />}
        {senseless && <Notice text={OTHER.sin_sentido} />}
        {refused && !senseless && <Notice text={OTHER.no_sirve} />}
        {model}
        {clash ? (
          <>
            <View style={[row, { gap: gap.buttons, alignItems: "center" }]}>
              <Icon name="warning" color={color.aviso} height={tokens.icono.en_aviso} />
              <T size="medida" title style={{ flex: 1 }}>
                {TEXTS["choque.titulo"]}
              </T>
            </View>
            <T>{clash.text}</T>
          </>
        ) : !version ? (
          <>
            <T size="medida" title>
              {question}
            </T>
            <T>{TEXTS["tamano.pregunta_que"]}</T>
          </>
        ) : (
          <>
            {change && (
              <Compare room={room} before={change.before} now={version} elements={elements} />
            )}
            {large ? <T>{said ?? ""}</T> : <VoiceStrip text={said ?? ""} small={change !== null} />}
          </>
        )}
      </Middle>
      <Foot space={clash ? 8 : 6} lined={large}>
        {clash ? (
          <>
            {clash.both.map((one) => (
              <Button
                key={one.id}
                type={one.id === clash.suspect ? "main" : "border"}
                text={phrase("choque.medir", { cual: one.label })}
                onPress={() => onAgain(one.id)}
              />
            ))}
            <Button type="text" text={TEXTS["choque.despues"]} onPress={onLater} />
          </>
        ) : !version ? (
          <>
            <Button text={TEXTS["tamano.tengo"]} onPress={onMeasure} />
            <Button type="text" text={TEXTS["tamano.no_tengo"]} onPress={onNoMeasure} />
          </>
        ) : change ? (
          <>
            <Button text={TEXTS["cambio.seguir"]} onPress={onAccept} />
            <Pair>
              <Button
                type="text"
                text={TEXTS["cambio.deshacer"]}
                onPress={onUndo}
                style={{ flex: large ? undefined : 1 }}
              />
              <Button
                type="text"
                text={TEXTS["cambio.otra"]}
                onPress={onMeasure}
                style={{ flex: large ? undefined : 1 }}
              />
            </Pair>
          </>
        ) : (
          <>
            <Button
              text={TEXTS[version.provisional ? "tamano.tengo" : "tamano.mejor"]}
              onPress={onMeasure}
            />
            <Button
              type="text"
              text={TEXTS[version.provisional ? "provisional.seguir" : "tamano.seguir"]}
              onPress={onAccept}
            />
          </>
        )}
        {removable && <Button type="text" text={OTHER.quitar} onPress={onRemove} />}
      </Foot>
    </Screen>
  );
}

const approx = ({ mm, verified }: WallSize) => `${verified ? "" : "≈ "}${metres(mm)}`;

/** Before and now, side by side. */
function Compare({
  room,
  before,
  now,
  elements,
}: {
  room: ReadyRoom;
  before: ScaleVersion;
  now: ScaleVersion;
  elements: readonly Element[];
}) {
  const [old, fresh] = [sizeOf(room, elements, before), sizeOf(room, elements, now)];
  const lines = [
    ["", TEXTS["cambio.antes"], TEXTS["cambio.ahora"]],
    [bare(fresh.wall.label), approx(old), approx(fresh)],
    [TEXTS["cambio.error"], `${centimetres(old.error_mm)} cm`, `${centimetres(fresh.error_mm)} cm`],
  ] as const;
  return (
    <View>
      {lines.map(([name, was, is], i) => (
        <View
          key={name}
          style={[
            row,
            { alignItems: "center", gap: 12, minHeight: i ? parts.row : 26 },
            i > 0 && { borderTopWidth: 1, borderTopColor: faded(color.lapiz, 0.4) },
          ]}
        >
          <T size={i ? "segundo" : "cuerpo"} style={{ flex: 1 }}>
            {name}
          </T>
          <T
            size={i ? "segundo" : "cuerpo"}
            tone="celeste"
            style={{ minWidth: 84, textAlign: "right" }}
          >
            {was}
          </T>
          <T
            size={i ? "segundo" : "cuerpo"}
            weight={i ? 500 : 400}
            style={{ minWidth: 84, textAlign: "right" }}
          >
            {is}
          </T>
        </View>
      ))}
    </View>
  );
}

/** The person has no measure at all. */
export function LetterSheet({
  elements,
  example,
  onCamera,
  onDoor,
  onBack,
}: {
  elements: readonly Element[];
  example: boolean;
  onCamera(): void;
  onDoor(door: Element): void;
  onBack(): void;
}) {
  const { width, height } = useWindowDimensions();
  const door = doorOf(elements);
  useSay(`${TEXTS["hoja.titulo"]}. ${TEXTS["hoja.texto"]}`);
  const tall = Math.max(150, Math.min(300, height - 544));
  const tiles = Array.from({ length: 11 }, (_, i) => -240 + i * 90);
  return (
    <Screen onBack={onBack}>
      <Header back={OTHER.el_3d} onBack={onBack} example={example} right={<SoundButton />} />
      <Svg
        width={width}
        height={tall}
        viewBox="0 0 390 300"
        role="img"
        aria-label="Una hoja carta estirada en el piso, junto a un muro"
      >
        <Polygon points="0,0 390,0 390,150 0,150" fill={color.hondo} />
        {[144, 150].map((y) => (
          <Line key={y} x1={0} y1={y} x2={390} y2={y} stroke={color.lapiz} strokeWidth={1.6} />
        ))}
        {tiles.map((x) => (
          <Line
            key={x}
            x1={195 + (x - 195) * 0.62}
            y1={150}
            x2={x}
            y2={300}
            stroke={color.lapiz}
            strokeWidth={0.9}
            opacity={0.6}
          />
        ))}
        {[180, 222, 276].map((y) => (
          <Line
            key={y}
            x1={0}
            y1={y}
            x2={390}
            y2={y}
            stroke={color.lapiz}
            strokeWidth={0.9}
            opacity={0.6}
          />
        ))}
        <Polygon points="128,172 262,172 282,236 108,236" fill={color.tinta} />
        <Line x1={108} y1={254} x2={282} y2={254} stroke={color.celeste} strokeWidth={1.4} />
        {[108, 282].map((x) => (
          <Line
            key={x}
            x1={x - 5}
            y1={259}
            x2={x + 5}
            y2={249}
            stroke={color.celeste}
            strokeWidth={2}
          />
        ))}
        <Polygon points="156,243 234,243 234,265 156,265" fill={color.fondo} />
        <SvgText
          x={195}
          y={260}
          textAnchor="middle"
          fill={color.tinta}
          fontSize={17}
          fontFamily={font(500)}
        >
          27,9 cm
        </SvgText>
      </Svg>
      <Middle top={gap.blocks}>
        <T size="medida" title>
          {TEXTS["hoja.titulo"]}
        </T>
        <T>{TEXTS["hoja.texto"]}</T>
      </Middle>
      <Foot space={gap.buttons}>
        <Button text={TEXTS["hoja.camara"]} onPress={onCamera} />
        {door && <Button type="border" text={TEXTS["hoja.puerta"]} onPress={() => onDoor(door)} />}
      </Foot>
    </Screen>
  );
}
