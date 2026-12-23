import { Jost_400Regular } from "@expo-google-fonts/jost/400Regular";
import { Jost_500Medium } from "@expo-google-fonts/jost/500Medium";
import { Jost_600SemiBold } from "@expo-google-fonts/jost/600SemiBold";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  inUse,
  leaveForLater,
  measured,
  measuredAgain,
  optionsOf,
  type ReadyRoom,
  settle,
  surveyOf,
  type Settled,
  type Tool,
  undo,
  doubtOf,
  warningsOf,
  withCommonDoor,
  without,
  withSheet,
  withSize,
} from "./logic/conversation.ts";
import { type Element, elementsOf, type Kind } from "./logic/elements.ts";
import { exampleBackend, exampleResult } from "./logic/example.ts";
import { BackendError } from "./logic/upload.ts";
import { fill } from "./logic/phrases.ts";
import { newRoom, type Note, type Room } from "./logic/room.ts";
import { Rooms } from "./logic/rooms.ts";
import { Voice } from "./logic/voice.ts";
import { platform } from "./platform";
import { openAccount } from "./platform/account";
import { Building } from "./screens/Building.tsx";
import { Capture } from "./screens/Capture.tsx";
import { Done, type Sent } from "./screens/Done.tsx";
import { Home } from "./screens/Home.tsx";
import {
  type Ends,
  KIND,
  NoteSheet,
  PickOne,
  RemoveSheet,
  Touch,
  WhatSheet,
  Write,
} from "./screens/Measure.tsx";
import { Permission } from "./screens/Permission.tsx";
import { Review } from "./screens/Review.tsx";
import { Shape } from "./screens/Shape.tsx";
import { SignIn } from "./screens/SignIn.tsx";
import { type Change, LetterSheet, Size } from "./screens/Size.tsx";
import { OTHER, TEXTS } from "./texts.ts";
import { AppContext, type AppState } from "./ui/app-context.ts";
import { color, LARGE } from "./ui/theme.ts";
import { useWork } from "./ui/use-work.ts";

type Route =
  | {
      at:
        | "home"
        | "capture"
        | "review"
        | "building"
        | "note"
        | "shape"
        | "size"
        | "what"
        | "remove"
        | "letter";
    }
  | { at: "done"; saved: boolean; sent: Sent | null }
  | { at: "signin"; then?: () => void }
  | { at: "permission"; denied: boolean }
  | { at: "note_write"; what: Kind }
  | { at: "pick"; what: Kind }
  | { at: "touch"; element: Element; again?: string }
  /** `again` without new ends: only the number is written again. `written`: to look at it once more. */
  | {
      at: "write";
      element: Element;
      ends: Ends;
      moved: boolean;
      again?: string;
      written?: number;
    };

const TOOLS: readonly unknown[] = ["laser", "tape", "known"];
const now = () => new Date().toISOString();
const rooms = new Rooms(platform.files);
const account = openAccount();
const voice = new Voice(platform.speaker, Date.now);

export function App() {
  const [fonts, fontError] = useFonts({ Jost_400Regular, Jost_500Medium, Jost_600SemiBold });
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [still, setStill] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<boolean | null>(null);
  const large = platform.useLetterScale() >= LARGE;

  useEffect(() => {
    void platform.settings
      .read()
      .catch(() => ({}))
      .then(setSettings);
    void rooms
      .load()
      .catch(() => void (rooms.broken = 1))
      .then(() => setLoaded(true));
    void (account ? account.hasSession().catch(() => false) : Promise.resolve(false)).then(
      setSession,
    );
    const reader = (on: boolean) => {
      voice.screenReader = on;
    };
    void AccessibilityInfo.isScreenReaderEnabled().then(reader);
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const listeners = [
      AccessibilityInfo.addEventListener("screenReaderChanged", reader),
      AccessibilityInfo.addEventListener("reduceMotionChanged", setStill),
    ];
    return () => listeners.forEach((listener) => listener.remove());
  }, []);

  const remember = useCallback((change: Record<string, unknown>) => {
    setSettings((before) => {
      const after = { ...before, ...change };
      void platform.settings.write(after).catch(() => {});
      return after;
    });
  }, []);
  const voiceOn = settings?.voice !== false;
  voice.on = voiceOn;
  const say = useCallback((text: string) => voice.say(text), []);
  const app = useMemo<AppState>(
    () => ({
      say,
      voiceOn,
      toggleVoice() {
        remember({ voice: voice.toggle() });
      },
      large,
      still,
    }),
    [large, remember, say, still, voiceOn],
  );

  const ready = (fonts || fontError) && loaded && settings && session !== null;
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <AppContext value={app}>
        <View
          style={{ flex: 1, backgroundColor: color.fondo }}
          // Any touch cuts the voice, and the touch goes on to whatever it was for.
          onStartShouldSetResponderCapture={() => {
            voice.hush();
            return false;
          }}
        >
          {ready && (
            <Main
              signedIn={session}
              tool={TOOLS.includes(settings.tool) ? (settings.tool as Tool) : "tape"}
              onTool={(tool) => remember({ tool })}
            />
          )}
        </View>
      </AppContext>
    </SafeAreaProvider>
  );
}

function Main({
  signedIn,
  tool,
  onTool,
}: {
  signedIn: boolean;
  tool: Tool;
  onTool(tool: Tool): void;
}) {
  useSyncExternalStore(
    rooms.subscribe,
    () => rooms.version,
    () => 0,
  );
  const [route, go] = useState<Route>({ at: account && !signedIn ? "signin" : "home" });
  const [current, setCurrent] = useState<string | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [refused, setRefused] = useState(false);
  const room = current === null ? undefined : rooms.get(current);
  const example = current !== null && rooms.isExample(current);

  // The signal of the example goes away once, when the address of the browser asks for it.
  const [outside] = useState(() => {
    let back = false;
    const signal = { restore: () => void (back = true) };
    const backend = exampleBackend({
      wait: (ms) => new Promise((done) => setTimeout(done, ms)),
      now: Date.now,
      hasSheet: () => Boolean(rooms.working()?.sheet),
      cutAfter: platform.cutAfter,
      doubtful: platform.doubtful,
      online: () => back,
    });
    return { backend, signal };
  });
  const backendOf = useCallback(
    (id: string) => (rooms.isExample(id) ? outside.backend : (account?.backend ?? null)),
    [outside],
  );

  const settled = useMemo<Settled | null>(
    () => (room?.result ? settle(room as ReadyRoom, now()) : null),
    [room],
  );
  const elements = useMemo(() => (room?.result ? elementsOf(room.result) : []), [room?.result]);
  const version = settled && inUse(settled);

  /** The 3D is ready: with a measure written down before, straight to touching its ends. */
  const openSize = useCallback((id: string) => {
    const one = rooms.get(id);
    setChange(null);
    setRefused(false);
    if (!one?.result) return;
    if (one.sheet && one.result.sheet && one.references.length === 0) {
      const next = withSheet(one as ReadyRoom);
      if (doubtOf(next, elementsOf(one.result), null)?.possible !== false) {
        void keep(settle(next, now()));
      }
    }
    if (warningsOf(one as ReadyRoom).pending) return go({ at: "shape" });
    const { note } = one;
    const those = note ? elementsOf(one.result).filter(({ kind }) => kind === note.what) : [];
    const [only] = those;
    if (only && those.length === 1) go({ at: "touch", element: only });
    else if (note && only) go({ at: "pick", what: note.what });
    else go({ at: "size" });
  }, []);

  const { work, retry } = useWork(
    rooms,
    backendOf,
    useCallback(
      (id: string) => {
        if (id === current && (route.at === "building" || route.at === "note")) openSize(id);
      },
      [current, openSize, route.at],
    ),
  );

  const home = () => {
    setChange(null);
    setCurrent(null);
    go({ at: "home" });
  };
  const capture = async (id: string) => {
    setCurrent(id);
    if (rooms.isExample(id) || (await platform.permission()) === "granted")
      return go({ at: "capture" });
    go({ at: "permission", denied: (await platform.permission()) === "denied" });
  };
  const open = (one: Room) => {
    setCurrent(one.id);
    if (one.phase === "ready") openSize(one.id);
    else if (one.phase === "capture") void capture(one.id);
    else go({ at: "building" });
  };
  const create = () => {
    const mine = rooms.list();
    const unused = mine.find(({ photos, phase }) => photos.length === 0 && phase === "capture");
    if (unused) return void capture(unused.id);
    const n =
      1 + Math.max(0, ...mine.map(({ name }) => Number(/^Pieza (\d+)$/.exec(name)?.[1] ?? 0)));
    const one = newRoom(platform.newId(), platform.newId(), fill(OTHER.pieza, { n }), now());
    // If there is no space for it, the camera is what says so.
    void rooms
      .add(one)
      .catch(() => {})
      .then(() => capture(one.id));
  };
  const startExample = (ready = false) => {
    const one = newRoom(platform.newId(), platform.newId(), OTHER.cocina, now());
    void rooms
      .add(
        ready ? { ...one, phase: "ready", result: exampleResult(false, platform.doubtful) } : one,
        true,
      )
      .then(() => (ready ? (setCurrent(one.id), openSize(one.id)) : capture(one.id)));
  };
  const send = async (one: Room) => {
    // What was already sent stays as it was: these photos start another scan.
    if (one.phase !== "capture") await rooms.rearm(one.id, platform.newId());
    await rooms.update(one.id, (now) => ({ ...now, phase: "sending" }));
    go({ at: "building" });
  };

  if (route.at === "signin" && account) {
    return (
      <SignIn signIn={account.signIn} onIn={route.then ?? home} onExample={() => startExample()} />
    );
  }
  if (!room || route.at === "home" || route.at === "signin") {
    return (
      <Home
        rooms={rooms.list()}
        broken={rooms.broken}
        onOpen={open}
        onNew={create}
        onExample={() => startExample()}
      />
    );
  }

  const toSize = () => {
    // The note was used, or the person did not want to go on with it.
    if (room.note) void rooms.update(room.id, (one) => ({ ...one, note: null }));
    go({ at: "size" });
  };
  /** Puts a new reference to work and shows what it changed. */
  const use = (next: ReadyRoom, label: string) => {
    const possible = doubtOf(next, elements, version)?.possible !== false;
    setRefused(!possible);
    if (!possible) {
      setChange(null);
      return go({ at: "size" });
    }
    const after = settle(next, now());
    void keep(after);
    if (room.note) void rooms.update(room.id, (one) => ({ ...one, note: null })).catch(() => {});
    const compare =
      version && after.state.status === "ok" && inUse(after)?.number !== version.number;
    setChange(compare ? { before: version, label } : null);
    go({ at: "size" });
  };
  const ready = settled?.room;

  switch (route.at) {
    case "permission":
      return (
        <Permission
          back={room.name}
          denied={route.denied}
          onGranted={() => go({ at: "capture" })}
          onDenied={() => go({ at: "permission", denied: true })}
          onBack={home}
        />
      );
    case "capture":
      return (
        <Capture
          key={room.id}
          room={room}
          example={example}
          latest={() => rooms.get(room.id) ?? room}
          keep={(scan, seen, jpeg) => rooms.keepPhoto(room.id, scan, seen, jpeg)}
          onLeave={home}
          onReview={() => go({ at: "review" })}
        />
      );
    case "review":
      return (
        <Review
          room={room}
          example={example}
          canUpload={backendOf(room.id) !== null && !(example && platform.uploadsOff)}
          save={(change) => rooms.update(room.id, change)}
          onCamera={() => void capture(room.id)}
          onMore={() => void capture(room.id)}
          onSend={() => void send(room).catch(() => {})}
          onLeave={home}
          onExample={() => startExample(true)}
        />
      );
    case "building":
    case "note":
      return (
        <>
          <Building
            room={room}
            example={example}
            work={room.phase === "failed" ? { step: "failed" } : (work ?? { step: "photos" })}
            onNote={() => go({ at: "note" })}
            onRetry={() => {
              outside.signal.restore();
              if (work?.step === "session_over") {
                go({ at: "signin", then: () => (retry(), go({ at: "building" })) });
              } else retry();
            }}
            onMore={() => void capture(room.id)}
            onLeave={home}
          />
          {route.at === "note" && (
            <NoteSheet
              onWhat={(what) => go({ at: "note_write", what })}
              onClose={() => go({ at: "building" })}
            />
          )}
        </>
      );
    case "note_write": {
      const { what } = route;
      return (
        <Write
          what={what === "wall" ? OTHER.un_muro : TEXTS[KIND[what]]}
          version={null}
          tool={tool}
          onTool={onTool}
          onDone={(mm) => {
            const note: Note = { what, mm, tool };
            void rooms.update(room.id, (one) => ({ ...one, note }));
            // The 3D may have been ready while the person was writing.
            if (rooms.get(room.id)?.phase === "ready") openSize(room.id);
            else go({ at: "building" });
          }}
          onBack={() => (room.phase === "ready" ? openSize(room.id) : go({ at: "building" }))}
        />
      );
    }
  }

  if (!settled || !ready) return null;
  /** Ends here. It only says that it was saved once it is on disk, and in the account once it is. */
  const finish = async () => {
    const saved = await rooms
      .update(room.id, (one) => one)
      .then(
        () => true,
        () => false,
      );
    const result = version && surveyOf(ready, version);
    if (!saved || example || !account || !version || !result) {
      return go({ at: "done", saved, sent: null });
    }
    go({ at: "done", saved, sent: "going" });
    const sent = await account.saveSize(ready, { version, result }).then(
      (): Sent => "sent",
      (error: unknown): Sent => (error instanceof BackendError ? error.kind : "refused"),
    );
    // Only if they are still looking at it.
    go((now) => (now.at === "done" && now.sent === "going" ? { ...now, sent } : now));
  };
  switch (route.at) {
    case "shape":
      return (
        <Shape
          name={room.name}
          elements={elements}
          warnings={warningsOf(ready)}
          example={example}
          onRight={() => {
            void rooms.update(room.id, (one) => ({ ...one, shape_seen: true })).catch(() => {});
            openSize(room.id);
          }}
          onMore={() => void capture(room.id)}
          onBack={home}
        />
      );
    case "done":
      if (!version) break;
      return (
        <Done
          room={ready}
          elements={elements}
          version={version}
          example={example}
          saved={route.saved}
          sent={route.sent}
          onHome={home}
          onSave={() =>
            route.sent === "session"
              ? go({ at: "signin", then: () => void finish() })
              : void finish()
          }
          onBack={() => go({ at: "size" })}
        />
      );
    case "size":
    case "what":
    case "remove":
      return (
        <>
          <Size
            settled={settled}
            elements={elements}
            example={example}
            change={change}
            refused={refused}
            onMeasure={() => go({ at: "what" })}
            onAgain={(id) => {
              const one = ready.references.find((reference) => reference.id === id);
              const element = elements.find((other) => other.id === one?.target);
              if (!one || !element) return go({ at: "letter" });
              // Already chosen, with the ends it had: only the number is missing.
              const ends: Ends = {
                a: { point: one.a, byHand: false },
                b: { point: one.b, byHand: false },
                zoom: 1,
              };
              go({ at: "write", element, ends, moved: false, again: id });
            }}
            onLater={() => {
              if (settled.state.status !== "conflict" || !settled.state.conflicts[0]) return;
              void keep(leaveForLater(ready, settled.state.conflicts[0], now()));
            }}
            onRemove={() => go({ at: "remove" })}
            onUndo={() => {
              if (change) void keep(undo(ready, change.before, now()));
              setChange(null);
            }}
            onNoMeasure={() => go({ at: "letter" })}
            onAccept={() => (change ? setChange(null) : void finish())}
            onLeave={home}
          />
          {route.at === "what" && (
            <WhatSheet
              options={optionsOf(ready, elements)}
              version={version}
              onElement={(element) => go({ at: "touch", element })}
              onPick={(what) => go({ at: "pick", what })}
              onSheet={() => use(withSheet(ready), "la hoja carta")}
              onClose={() => go({ at: "size" })}
            />
          )}
          {route.at === "remove" && (
            <RemoveSheet
              references={ready.references}
              onRemove={(id) => {
                void keep(settle(without(ready, id), now()));
                setRefused(false);
                go({ at: "size" });
              }}
              onClose={() => go({ at: "size" })}
            />
          )}
        </>
      );
    case "letter":
      return (
        <LetterSheet
          elements={elements}
          example={example}
          onCamera={() => {
            void rooms
              .update(room.id, (one) => ({ ...one, sheet: true }))
              .then(() => capture(room.id));
          }}
          onDoor={(door) => use(withCommonDoor(ready, door), "la puerta")}
          onBack={() => go({ at: "size" })}
        />
      );
    case "pick":
      return (
        <PickOne
          elements={elements}
          what={route.what}
          back={room.name}
          example={example}
          onElement={(element) => go({ at: "touch", element })}
          onBack={toSize}
        />
      );
    case "touch": {
      const { element, again } = route;
      return (
        <Touch
          key={element.id}
          element={element}
          back={room.name}
          example={example}
          onEnds={(ends) => {
            // Written down in the kitchen, while the 3D was being made.
            if (room.note) {
              const { mm, tool } = room.note;
              const next = measured(ready, { element, ...ends, mm, tool });
              if (!doubtOf(next, elements, version)) return use(next, element.label);
              return go({ at: "write", element, ends, moved: true, written: mm });
            }
            go({ at: "write", element, ends, moved: true, ...(again !== undefined && { again }) });
          }}
          onOther={() => go(room.note ? { at: "pick", what: room.note.what } : { at: "what" })}
          onBack={toSize}
        />
      );
    }
    case "write": {
      const { element, ends, moved, again, written } = route;
      const withIt = (mm: number) =>
        again !== undefined && !moved
          ? measuredAgain(ready, again, mm, tool)
          : measured(ready, {
              element,
              ...ends,
              mm,
              tool,
              ...(again !== undefined && { again }),
            });
      return (
        <Write
          what={element.label}
          element={element}
          ends={ends}
          version={version}
          {...(written !== undefined && { written })}
          doubt={(mm) => doubtOf(withIt(mm), elements, version)}
          tool={tool}
          onTool={onTool}
          onDone={(mm) => use(withIt(mm), element.label)}
          onBack={() => go({ at: "touch", element, ...(again !== undefined && { again }) })}
        />
      );
    }
  }
  return null;
}

/** Saves the size. If the phone has no space, it still shows on screen. */
const keep = ({ room }: Settled): Promise<void> =>
  rooms.update(room.id, (now) => withSize(now, room)).catch(() => {});
