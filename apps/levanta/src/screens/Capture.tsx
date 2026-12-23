import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AppState, Image, ScrollView, useWindowDimensions, View } from "react-native";
import {
  type Event,
  next,
  PACE,
  ready,
  type Shooting,
  shouldShoot,
  type Stop,
} from "../logic/capture.ts";
import { coverage, MAX_PHOTOS, type Missing, missing, SIDES } from "../logic/coverage.ts";
import { exampleGrey, exampleLook } from "../logic/example.ts";
import { type Aim, follow } from "../logic/motion.ts";
import { phrase } from "../logic/phrases.ts";
import { type Flaw, type Grey, judge } from "../logic/quality.ts";
import { addPhoto, newPhotoId, photoFile, type Room } from "../logic/room.ts";
import type { TextKey } from "../texts.ts";
import { platform } from "../platform";
import type { CameraHandle } from "../platform/types.ts";
import { TEXTS } from "../texts.ts";
import { useApp, useSay } from "../ui/app-context.ts";
import { Icon } from "../ui/Icon.tsx";
import { Button, Foot, Notice, Pair, Screen, SoundButton, T } from "../ui/parts.tsx";
import { Ring } from "../ui/Ring.tsx";
import { Scene } from "../ui/Scene.tsx";
import { color, cover, gap, parts, row, tokens } from "../ui/theme.ts";

const FLAW: Record<Flaw, TextKey> = {
  blurry: "mala.movida",
  dark: "mala.oscura",
  burnt: "mala.quemada",
  same: "mala.igual",
};
/** Until this many photos it explains how to walk. */
const EXPLAIN = 3;
/** Room left on the phone, under which it does not go on. */
const MIN_FREE = 100_000_000;
/** Photos are numbered with three digits. Only reached by deleting hundreds. */
const LAST_NUMBER = 999;
const CAMERA_FAILURES = 3;
/** The example goes faster than a person. */
const EXAMPLE_EVERY = 280;
const TICK = 100;

export function missingText(what: Missing): string {
  switch (what.what) {
    case "walls":
      return phrase("captura.vuelta", { lado: what.side });
    case "floor":
      return phrase("captura.piso", { lado: what.side });
    case "corners":
      return phrase("captura.esquinas");
    case "nothing":
      return "";
  }
}

export function Capture({
  room,
  example,
  save,
  onLeave,
  onReview,
}: {
  room: Room;
  example: boolean;
  /** Awaited: a photo counts once the list that has it is on disk. */
  save(room: Room): Promise<void>;
  onLeave(): void;
  onReview(): void;
}) {
  const { large } = useApp();
  const { width, height } = useWindowDimensions();
  const { top } = platform.useInsets();
  platform.useAwake();

  const [state, send] = useReducer(next, ready);
  // It had photos when it opened: it waits for the person to find the place again.
  const [halfway, setHalfway] = useState(room.photos.length > 0 && !room.sheet);
  const [heading, setHeading] = useState<number | null>(example ? 0 : null);
  const [flash, setFlash] = useState(0);
  const [turn, setTurn] = useState(room.turn);

  const camera = useRef<CameraHandle>(null);
  const aim = useRef<Aim | null>(null);
  const fastest = useRef(0);
  const last = useRef<Grey | null>(null);
  const failures = useRef(0);
  const shots = useRef(0);
  const gone = useRef(false);
  // What the clock below reads. The room is not taken again from outside: it would bring back the one
  // from before the photo that is being saved.
  const now = useRef({ state, room, save });
  now.current.save = save;

  const dispatch = useCallback((event: Event) => {
    now.current.state = next(now.current.state, event);
    send(event);
  }, []);
  const keep = useCallback(async (changed: Room) => {
    now.current.room = changed;
    await now.current.save(changed);
  }, []);
  const start = useCallback(() => {
    setHalfway(false);
    failures.current = 0;
    dispatch({ type: "start", now: Date.now(), photos: now.current.room.photos.length });
  }, [dispatch]);

  useEffect(() => {
    gone.current = false;
    if (!halfway) start();
    return () => {
      gone.current = true;
    };
    // Only on arriving, whatever changes later.
  }, []);

  useEffect(() => {
    if (example) return;
    let lost = false;
    return platform.watchMotion((sample) => {
      if (!sample) return;
      const before = aim.current;
      const after = follow(before, sample);
      if (before && !after) lost = true;
      aim.current = after;
      if (!after) return;
      fastest.current = Math.max(fastest.current, after.speed);
      if (lost) {
        // It was not listening for a while: sides from before cannot be told any more.
        lost = false;
        now.current.room = { ...now.current.room, turn: now.current.room.turn + 1 };
        setTurn(now.current.room.turn);
      }
      setHeading((shown) =>
        shown === null || Math.abs(shown - after.heading) > 3 ? after.heading : shown,
      );
    });
  }, [example]);

  useEffect(() => {
    const listener = AppState.addEventListener("change", (phase) => {
      if (phase !== "active" && now.current.state.running)
        dispatch({ type: "stop", why: "app_left" });
    });
    return () => listener.remove();
  }, [dispatch]);

  const shoot = useCallback(async () => {
    const stop = (why: Stop) => dispatch({ type: "stop", why });
    if (!example && platform.files.free() < MIN_FREE) return stop("no_space");
    if (now.current.room.taken >= LAST_NUMBER) return stop("full");
    dispatch({ type: "shoot", now: Date.now() });
    fastest.current = 0;
    const { photos, scan, id: folder } = now.current.room;
    const look = example
      ? exampleLook(photos.length)
      : { heading: aim.current?.heading ?? null, below: aim.current?.below ?? 0 };
    let shot;
    try {
      shot = example
        ? { grey: exampleGrey(shots.current++), jpeg: async () => new Uint8Array(), drop() {} }
        : await camera.current?.shoot();
      if (!shot) throw new Error("no camera");
    } catch {
      dispatch({ type: "missed" });
      if (++failures.current >= CAMERA_FAILURES && !gone.current) stop("camera");
      return;
    }
    const flaw = judge(shot.grey, last.current, example ? 0 : fastest.current);
    if (flaw) {
      failures.current = 0;
      shot.drop();
      return dispatch({ type: "discarded", flaw, now: Date.now() });
    }
    const id = newPhotoId(now.current.room);
    let jpeg: Uint8Array;
    try {
      jpeg = await shot.jpeg();
    } catch {
      // It could not be made, or it was not upright: that is the camera, not the space.
      shot.drop();
      dispatch({ type: "missed" });
      if (++failures.current >= CAMERA_FAILURES && !gone.current) stop("camera");
      return;
    }
    failures.current = 0;
    try {
      // The photo first and the list after: closing the app in between does not lose it.
      await keepFile(example, folder, photoFile({ scan }, { id }), jpeg);
      await keep(addPhoto(now.current.room, { id, ...look }));
    } catch {
      dispatch({ type: "missed" });
      return stop("no_space");
    } finally {
      shot.drop();
    }
    last.current = shot.grey;
    if (gone.current) return;
    platform.buzz();
    setFlash(Date.now());
    if (example) setHeading(exampleLook(photos.length + 1).heading);
    dispatch({ type: "kept", photos: now.current.room.photos.length });
  }, [dispatch, example, keep]);

  useEffect(() => {
    const clock = setInterval(() => {
      const time = Date.now();
      if (now.current.state.notice) dispatch({ type: "tick", now: time });
      if (shouldShoot(now.current.state, aim.current, time, example ? EXAMPLE_EVERY : PACE.every))
        void shoot();
    }, TICK);
    return () => clearInterval(clock);
  }, [dispatch, example, shoot]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(0), parts.flashMs);
    return () => clearTimeout(timer);
  }, [flash]);

  const { photos } = room;
  const count = photos.length;
  const done = useMemo(() => coverage(photos, turn), [photos, turn]);
  const left = missing(photos, turn, heading);
  const complete = left.what === "nothing";
  const { title, text } = words(state, halfway, count, left);
  useSay(state.running && !state.notice ? text : halfway || state.stop === "full" ? text : null);
  useSay(state.running && complete ? TEXTS["captura.completa"] : null);
  useSay(state.notice ? TEXTS[FLAW[state.notice.flaw]] : state.stop === "no_space" ? text : null);

  const paused = !state.running;
  const image = Math.min(
    large ? parts.cameraLargeLetters : halfway ? parts.cameraHalfway : parts.camera,
    // On a smaller phone the image gives way, not the text nor the buttons.
    Math.max(tokens.toque.minimo * 5, height - (844 - parts.camera)),
  );
  const shown = photos.at(-1);
  const uri = shown && platform.files.uri(room.id, photoFile(room, shown));
  const label = `${phrase("captura.numero", { n: count })}. Muros: ${done.walls.size} de ${SIDES} lados. Piso: ${done.floor.size} de ${SIDES} lados. ${missingText(left)}`;
  const pause = () => dispatch({ type: "stop", why: "person" });

  return (
    <Screen onBack={paused ? onLeave : pause}>
      <View style={{ width, height: image, overflow: "hidden", backgroundColor: color.hondo }}>
        <View role="img" aria-label="Lo que ve la cámara">
          {example ? (
            <Scene {...exampleLook(count)} width={width} height={image} />
          ) : halfway && uri ? (
            <Image source={{ uri }} style={{ width, height: image }} resizeMode="cover" />
          ) : (
            <platform.Camera
              ref={camera}
              width={width}
              height={image}
              onCut={() => dispatch({ type: "stop", why: "camera" })}
            />
          )}
        </View>
        {example && state.notice?.flaw === "dark" && (
          <View
            style={[cover, { backgroundColor: tokens.velo.valor, opacity: tokens.velo.opacidad }]}
          />
        )}
        {paused && (
          <>
            <View
              style={[cover, { backgroundColor: tokens.velo.valor, opacity: parts.pauseVeil }]}
            />
            <View style={[cover, { alignItems: "center", justifyContent: "center" }]} aria-hidden>
              <View style={pauseCircle}>
                <Icon name="pause" color={color.tinta} height={tokens.icono.en_estado} />
              </View>
            </View>
          </>
        )}
        {flash > 0 && (
          <View
            style={[cover, { borderWidth: parts.flash, borderColor: color.tinta }]}
            pointerEvents="none"
          />
        )}
        {example && (
          <View style={exampleSeal(top)}>
            <T grows={1.1}>{TEXTS["ejemplo.sello"]}</T>
          </View>
        )}
        <View
          style={{
            position: "absolute",
            right: gap.edge,
            top: Math.max(top, parts.roundTop - 8) + 4,
          }}
        >
          <SoundButton />
        </View>
        {state.notice && (
          <View
            style={{ position: "absolute", left: gap.edge, right: gap.edge, bottom: gap.blocks }}
          >
            <Notice text={TEXTS[FLAW[state.notice.flaw]]} />
          </View>
        )}
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: gap.edge, paddingTop: gap.blocks, gap: 4 }}
      >
        {large && !paused ? (
          <>
            <T size="titulo" title>
              {phrase("captura.numero", { n: count })}
            </T>
            <T>{text}</T>
          </>
        ) : (
          <View
            style={
              large ? { gap: gap.buttons } : [row, { gap: gap.buttons, alignItems: "flex-start" }]
            }
          >
            <View style={{ flex: large ? undefined : 1, gap: 4 }}>
              <T size="medida" title>
                {title}
              </T>
              <T>{text}</T>
            </View>
            {!large && (
              <Ring
                coverage={done}
                missing={left}
                heading={heading ?? 0}
                photos={count}
                label={label}
              />
            )}
          </View>
        )}
        {large && !paused && !complete && (
          <Button
            type="text"
            text={TEXTS["captura.terminar"]}
            onPress={onReview}
            style={{ alignSelf: "flex-start" }}
          />
        )}
      </ScrollView>
      <Foot lined={large}>
        {paused ? (
          <>
            {count < MAX_PHOTOS ? (
              <Button text={TEXTS["captura.seguir"]} onPress={start} />
            ) : (
              <Button text={TEXTS["captura.ver"]} onPress={onReview} />
            )}
            <Pair>
              <Button
                type="text"
                text={TEXTS["captura.salir"]}
                onPress={onLeave}
                style={{ flex: large ? undefined : 1 }}
              />
              {count < MAX_PHOTOS && (
                <Button
                  type="text"
                  text={TEXTS["captura.ver"]}
                  onPress={onReview}
                  style={{ flex: large ? undefined : 1 }}
                />
              )}
            </Pair>
          </>
        ) : complete ? (
          <>
            <Button text={TEXTS["captura.ver"]} onPress={onReview} />
            <Button type="text" text={TEXTS["captura.pausar"]} onPress={pause} />
          </>
        ) : large ? (
          <Button type="border" icon="pause" text={TEXTS["captura.pausar"]} onPress={pause} />
        ) : (
          <Pair>
            <Button
              type="border"
              icon="pause"
              text={TEXTS["captura.pausar"]}
              onPress={pause}
              style={{ flex: 1 }}
            />
            <Button
              type="text"
              text={TEXTS["captura.terminar"]}
              onPress={onReview}
              style={{ flex: 1 }}
            />
          </Pair>
        )}
      </Foot>
    </Screen>
  );
}

const exampleSeal = (top: number) =>
  ({
    position: "absolute",
    left: gap.edge,
    top: top + 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: tokens.borde.radio,
    backgroundColor: color.hondo,
  }) as const;

const pauseCircle = {
  alignItems: "center",
  justifyContent: "center",
  width: parts.pauseCircle,
  height: parts.pauseCircle,
  borderRadius: parts.pauseCircle / 2,
  borderWidth: 2,
  borderColor: color.tinta,
  backgroundColor: color.hondo,
} as const;

/** The example has no files. */
const keepFile = async (example: boolean, room: string, file: string, bytes: Uint8Array) => {
  if (!example) await platform.files.write(room, file, bytes);
};

function words(
  state: Shooting,
  halfway: boolean,
  n: number,
  left: Missing,
): { title: string; text: string } {
  if (halfway)
    return { title: phrase("captura.a_medias", { n }), text: TEXTS["captura.a_medias_que"] };
  if (!state.running) {
    const why: Partial<Record<Stop, string>> = {
      no_space: phrase("mala.sin_espacio", { n }),
      camera: TEXTS["mala.camara"],
      full: phrase("captura.llena", { maximo: MAX_PHOTOS }),
    };
    return {
      title: TEXTS["captura.pausa"],
      text:
        (state.stop && why[state.stop]) ??
        phrase("captura.pausa_que", { n, falta: missingText(left) }),
    };
  }
  if (left.what === "nothing")
    return { title: TEXTS["captura.completa"], text: TEXTS["captura.completa_que"] };
  return {
    title: TEXTS["captura.camina"],
    text: n < EXPLAIN ? TEXTS["captura.camina_como"] : missingText(left),
  };
}
