import { useWindowDimensions, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";
import { elementsOf } from "../logic/elements.ts";
import { exampleResult } from "../logic/example.ts";
import { metres, phrase } from "../logic/phrases.ts";
import type { Room } from "../logic/room.ts";
import { fit, project } from "../logic/view3d.ts";
import { OTHER, TEXTS } from "../texts.ts";
import { useApp, useSay } from "../ui/app-context.ts";
import { Button, Foot, Header, Middle, Pair, Screen, SoundButton, Step, T } from "../ui/parts.tsx";
import { color, gap } from "../ui/theme.ts";

/** How the work goes, as `useBuild` tells it. */
export type Work =
  | { step: "photos" }
  | { step: "shape" | "equipment" }
  | { step: "waiting_signal" }
  | { step: "session_over" }
  | { step: "refused" }
  | { step: "failed" };

export const NOTE_LABEL = {
  wall: "el muro",
  opening: "la puerta o la ventana",
  box: "lo otro",
} as const;

/** What the person can do about it. Any other code is about the shape. */
const FAILURES: Record<string, string> = {
  HEIC_PHOTO: OTHER.fallo_heic,
  MIRRORED_PHOTO: OTHER.fallo_espejo,
  JOB_FAILED: OTHER.fallo_nuestro,
  JOB_CANCELLED: OTHER.fallo_nuestro,
  JOB_WITHOUT_RESULT: OTHER.fallo_nuestro,
};

/** Dots that look like a kitchen. They are only for show: the steps say how it really goes. */
function Dots({ width, height }: { width: number; height: number }) {
  const elements = elementsOf(exampleResult(false));
  const look = fit(
    elements.flatMap(({ vertices }) => vertices),
    { width, height },
    { x: 34, top: 8, bottom: 8 },
  );
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const faces = elements
    .filter(({ kind, id }) => kind === "box" || ["m1", "m2", "m4"].includes(id))
    .flatMap(({ faces, vertices }) => faces.map((face) => face.map((i) => vertices[i]!)));
  const path = Array.from({ length: 700 }, () => {
    const [a, b, , d] = faces[Math.floor(random() * faces.length)]!;
    const [u, v] = [random(), random()];
    const mix = (axis: "x" | "y" | "z") =>
      a![axis] + (b![axis] - a![axis]) * u + (d![axis] - a![axis]) * v;
    const { x, y } = project({ x: mix("x"), y: mix("y"), z: mix("z") }, look);
    return `M${x.toFixed(1)} ${y.toFixed(1)}h0`;
  });
  return [1.8, 2.4, 3].map((size, i) => (
    <Path
      key={size}
      d={path.filter((_, k) => k % 3 === i).join("")}
      stroke={color.celeste}
      strokeWidth={size}
      strokeLinecap="round"
    />
  ));
}

export function Building({
  room,
  example,
  work,
  onNote,
  onRetry,
  onMore,
  onLeave,
}: {
  room: Room;
  example: boolean;
  work: Work;
  onNote(): void;
  onRetry(): void;
  onMore(): void;
  onLeave(): void;
}) {
  const { width, height } = useWindowDimensions();
  const { large } = useApp();
  const n = room.photos.length;
  const van = room.photos.filter(({ uploaded }) => uploaded).length;
  const counted = phrase("paso.va", { van, n });
  const cut = work.step === "waiting_signal";
  const going = example ? OTHER.ejemplo_va : TEXTS["armando.texto"];
  const [title, text] = {
    photos: [TEXTS["subiendo.titulo"], example ? OTHER.ejemplo_va : TEXTS["subiendo.texto"]],
    shape: [TEXTS["armando.titulo"], going],
    equipment: [TEXTS["armando.titulo"], going],
    waiting_signal: [TEXTS["senal.titulo"], phrase("senal.texto", { van, n })],
    session_over: [null, TEXTS["fallo.sesion"]],
    refused: [null, OTHER.no_subio],
    failed: [null, FAILURES[room.failure ?? ""] ?? TEXTS["fallo.forma"]],
  }[work.step] as [string | null, string];
  const note = room.note
    ? phrase("armando.anotada", {
        referencia: NOTE_LABEL[room.note.what],
        largo: metres(room.note.mm),
      })
    : TEXTS["armando.anotar_por_que"];
  const stopped = work.step === "session_over" || work.step === "refused";
  const building = work.step === "shape" || work.step === "equipment";
  useSay(cut ? title : work.step === "failed" ? text : building ? `${text} ${note}` : null);

  const drawing = Math.max(120, Math.min(cut ? 290 : 266, height - 578));
  const steps =
    work.step === "failed" ? null : (
      <View>
        <Step
          text={TEXTS["paso.subir"]}
          state={building ? "done" : "going"}
          idle={cut || stopped}
          right={building ? undefined : counted}
        />
        <Step
          text={TEXTS["paso.forma"]}
          state={work.step === "equipment" ? "done" : building ? "going" : "waiting"}
        />
        <Step
          text={TEXTS["paso.equipos"]}
          state={work.step === "equipment" ? "going" : "waiting"}
        />
      </View>
    );
  const drawn = !large && (
    <Svg width={width - 2 * gap.edge} height={drawing} aria-hidden>
      <G opacity={cut || stopped || work.step === "failed" ? 0.45 : 1}>
        <Dots width={width - 2 * gap.edge} height={drawing} />
      </G>
      {cut && (
        <>
          <Circle
            cx={width / 2 - gap.edge}
            cy={drawing / 2}
            r={48}
            fill={color.hondo}
            stroke={color.tinta}
            strokeWidth={2}
          />
          <Path
            transform={`translate(${width / 2 - gap.edge - 28} ${drawing / 2 - 25}) scale(2)`}
            d="M3 9.2c3-2.9 6.8-4.5 11-4.5s8 1.6 11 4.5M7.3 13.6c1.8-1.7 4.1-2.7 6.7-2.7s4.9 1 6.7 2.7M14 19.6v.3M4.5 21.5L23.5 2.5"
            fill="none"
            stroke={color.tinta}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </>
      )}
    </Svg>
  );
  return (
    <Screen onBack={onLeave}>
      <Header back={room.name} onBack={onLeave} example={example} right={<SoundButton />} />
      <Middle space={10}>
        {cut && drawn}
        <View style={{ gap: 4 }}>
          {title && (
            <T size={cut ? "medida" : "titulo"} title>
              {title}
            </T>
          )}
          <T tone="celeste">{text}</T>
        </View>
        {!cut && drawn}
        {steps}
      </Middle>
      <Foot lined={!cut}>
        {work.step === "failed" ? (
          <>
            <Button text={TEXTS["revisar.mas"]} onPress={onMore} />
            <Button type="text" text={TEXTS["armando.salir"]} onPress={onLeave} />
          </>
        ) : (
          <>
            {!cut && !stopped && <T>{note}</T>}
            {stopped ? (
              <Button
                text={work.step === "refused" ? TEXTS["senal.probar"] : OTHER.entrar}
                onPress={onRetry}
              />
            ) : (
              <Button text={TEXTS["armando.anotar"]} onPress={onNote} />
            )}
            <Pair>
              {cut && (
                <Button
                  type="text"
                  text={TEXTS["senal.probar"]}
                  onPress={onRetry}
                  style={{ flex: large ? undefined : 1 }}
                />
              )}
              <Button
                type="text"
                text={TEXTS["armando.salir"]}
                onPress={onLeave}
                style={{ flex: large ? undefined : 1 }}
              />
            </Pair>
          </>
        )}
      </Foot>
    </Screen>
  );
}
