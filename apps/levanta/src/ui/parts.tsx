import { type ReactNode, useEffect, useRef } from "react";
import {
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { glued } from "../logic/phrases.ts";
import type { Seal as SealData } from "../logic/conversation.ts";
import { platform } from "../platform";
import { OTHER, TEXTS } from "../texts.ts";
import { useApp } from "./app-context.ts";
import { Icon, type IconName, Mark } from "./Icon.tsx";
import { color, faded, gap, GROWS, letter, line, parts, row, type Size, tokens } from "./theme.ts";

const { toque, icono, pulsado, velo, espacio } = tokens;
/** A browser has neither the back button nor the phone's own animations. */
const ON_PHONE = Platform.OS !== "web";
const middle: ViewStyle = { alignItems: "center", justifyContent: "center" };

export function T({
  children,
  size = "cuerpo",
  weight,
  tone = "tinta",
  title = false,
  lines,
  grows = GROWS[size],
  style,
}: {
  children: string;
  size?: Size;
  weight?: 400 | 500 | 600;
  tone?: "tinta" | "celeste" | "hondo" | "amarillo" | "aviso";
  title?: boolean;
  lines?: number;
  /** How many times larger the person's settings may make it. */
  grows?: number;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      role={title ? "heading" : undefined}
      numberOfLines={lines}
      maxFontSizeMultiplier={grows}
      style={[letter(size, weight, grows), { color: color[tone] }, style]}
    >
      {glued(children)}
    </Text>
  );
}

export function Button({
  text,
  onPress,
  type = "main",
  icon,
  busy = false,
  grows,
  style,
}: {
  text: string;
  onPress(): void;
  type?: "main" | "border" | "text" | "erase";
  icon?: IconName;
  busy?: boolean;
  grows?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const kind = busy ? "busy" : type;
  const letters: Record<typeof kind, { size: Size; tone: "hondo" | "tinta" | "celeste" }> = {
    main: { size: "boton", tone: "hondo" },
    erase: { size: "boton", tone: "hondo" },
    busy: { size: "boton", tone: "celeste" },
    border: { size: "segundo", tone: "tinta" },
    text: { size: "segundo", tone: "tinta" },
  };
  const { size, tone } = letters[kind];
  return (
    <Pressable
      role="button"
      disabled={busy}
      aria-busy={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[kind],
        pressed && { opacity: 1 - pulsado.valor },
        style,
      ]}
    >
      {icon && <Icon name={icon} color={color[tone]} height={icono.en_una_linea} />}
      <T
        size={size}
        tone={tone}
        grows={grows}
        style={[styles.buttonText, type === "text" && styles.underlined]}
      >
        {text}
      </T>
    </Pressable>
  );
}

/** Two text buttons side by side; one over the other when the letters are very large. */
export function Pair({ children }: { children: ReactNode }) {
  const { large } = useApp();
  return <View style={large ? { gap: gap.buttons } : [row, { gap: gap.buttons }]}>{children}</View>;
}

export function SoundButton() {
  const { voiceOn, toggleVoice } = useApp();
  return (
    <Pressable
      role="button"
      aria-label={TEXTS[voiceOn ? "voz.apagar" : "voz.prender"]}
      onPress={toggleVoice}
      style={({ pressed }) => [styles.round, pressed && { opacity: 1 - pulsado.valor }]}
    >
      <Icon name={voiceOn ? "voice" : "silent"} color={color.tinta} height={22} />
    </Pressable>
  );
}

export function Header({
  back,
  onBack,
  example = false,
  right,
}: {
  back?: string;
  onBack?(): void;
  example?: boolean;
  right?: ReactNode;
}) {
  const { top } = platform.useInsets();
  return (
    <View style={[styles.header, { paddingTop: top, minHeight: top + toque.pestana }]}>
      {back && onBack ? (
        <Pressable role="button" onPress={onBack} style={styles.back}>
          <Icon name="back" color={color.tinta} height={icono.flecha} />
          <T size="segundo" lines={1} grows={1.1} style={{ flexShrink: 1 }}>
            {back}
          </T>
        </Pressable>
      ) : (
        <View />
      )}
      {example && (
        <T tone="celeste" grows={1.1}>
          {TEXTS["ejemplo.sello"]}
        </T>
      )}
      {right}
    </View>
  );
}

export function Foot({
  children,
  lined = false,
  space = 6,
}: {
  children: ReactNode;
  lined?: boolean;
  space?: number;
}) {
  const { bottom } = platform.useInsets();
  return (
    <View
      style={[
        styles.foot,
        { gap: space, paddingBottom: Math.max(bottom, gap.edge) },
        lined && { borderTopWidth: 1, borderTopColor: color.lapiz },
      ]}
    >
      {children}
    </View>
  );
}

/** What goes between the header and the foot. If it does not fit, only this part scrolls. */
export function Middle({
  children,
  space = 8,
  top = 0,
}: {
  children: ReactNode;
  space?: number;
  top?: number;
}) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[styles.middle, { gap: space, paddingTop: top }]}
    >
      {children}
    </ScrollView>
  );
}

/** Android's own back button does the same as the arrow. Whoever is on top answers first. */
function useBack(onBack: (() => void) | undefined): void {
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (!ON_PHONE) return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      back.current?.();
      return back.current !== undefined;
    });
    return () => listener.remove();
  }, []);
}

/** The whole screen. Sliding from the left edge does the same as the arrow. */
export function Screen({ children, onBack }: { children: ReactNode; onBack?(): void }) {
  useBack(onBack);
  const back = useRef(onBack);
  back.current = onBack;
  const slide = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, { x0, dx, dy }) =>
        back.current !== undefined && x0 < gap.edge && dx > 12 && dx > 2 * Math.abs(dy),
      onPanResponderRelease: (_, { dx }) => {
        if (dx > 80) back.current?.();
      },
    }),
  ).current;
  return (
    <View style={styles.screen} {...slide.panHandlers}>
      {children}
    </View>
  );
}

export function Notice({
  text,
  tone = "aviso",
  children,
}: {
  text: string;
  tone?: "aviso" | "celeste";
  children?: ReactNode;
}) {
  const { large } = useApp();
  return (
    <View role="status" aria-live="polite" style={[styles.notice, { borderColor: color[tone] }]}>
      <View style={[row, { gap: gap.buttons, alignItems: children ? "center" : "flex-start" }]}>
        <Icon name="warning" color={color[tone]} height={icono.alto} />
        <T style={{ flex: 1 }}>{text}</T>
        {!large && children}
      </View>
      {large && children}
    </View>
  );
}

/** How the size is. Dashed means that it is not real. */
export function Seal({ seal: { type, text } }: { seal: SealData }) {
  const { large } = useApp();
  return (
    <View style={[styles.seal, styles[`seal_${type}`], large ? { alignItems: "flex-start" } : row]}>
      {type === "provisional" && (
        <Icon
          name="warning"
          color={color.aviso}
          height={large ? icono.en_estado : icono.en_una_linea}
        />
      )}
      <T style={{ flexShrink: 1 }}>{text}</T>
    </View>
  );
}

/** What the app says, always written, with the button that silences it. */
export function VoiceStrip({ text, small = false }: { text: string; small?: boolean }) {
  return (
    <View role="status" aria-live="polite" style={styles.strip}>
      <T size={small ? "cuerpo" : "segundo"} style={{ flex: 1 }}>
        {text}
      </T>
      <SoundButton />
    </View>
  );
}

/** Comes up from below. The cross, touching outside and going back change nothing. */
export function Sheet({
  title,
  note,
  onClose,
  children,
}: {
  title: string;
  note?: string;
  onClose(): void;
  children: ReactNode;
}) {
  useBack(onClose);
  const { still } = useApp();
  const { bottom } = platform.useInsets();
  const up = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(up, {
      toValue: 1,
      duration: still ? 0 : 250,
      easing: Easing.out(Easing.quad),
      useNativeDriver: ON_PHONE,
    }).start();
  }, [still, up]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        role="button"
        aria-label={OTHER.cerrar}
        onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: velo.valor, opacity: velo.opacidad }]}
      />
      <Animated.View
        role="dialog"
        aria-label={title}
        aria-modal
        style={[
          styles.sheet,
          {
            paddingBottom: bottom,
            transform: [
              { translateY: up.interpolate({ inputRange: [0, 1], outputRange: [400, 0] }) },
            ],
          },
        ]}
      >
        <View style={[row, styles.sheetTitle]}>
          <T size="hoja" title style={{ flex: 1 }}>
            {title}
          </T>
          <Pressable role="button" aria-label={OTHER.cerrar} onPress={onClose} style={styles.cross}>
            <Icon name="close" color={color.tinta} height={icono.en_una_linea} />
          </Pressable>
        </View>
        {note && <T tone="celeste">{note}</T>}
        <ScrollView style={{ flexGrow: 0 }}>{children}</ScrollView>
      </Animated.View>
    </View>
  );
}

export function Row({
  text,
  right,
  onPress,
  first = false,
}: {
  text: string;
  right?: string;
  onPress(): void;
  first?: boolean;
}) {
  return (
    <Pressable
      role="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && styles.rowLine,
        pressed && { opacity: 1 - pulsado.valor },
      ]}
    >
      <T size="segundo" style={{ flexShrink: 1 }}>
        {text}
      </T>
      {right === undefined ? (
        <Icon name="next" color={color.celeste} height={16} />
      ) : (
        <T tone="celeste">{right}</T>
      )}
    </Pressable>
  );
}

export function Tabs<K extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [K, string])[];
  value: K;
  onChange(key: K): void;
}) {
  return (
    <View role="tablist" style={[row, { gap: 18, flexShrink: 1, flexWrap: "wrap" }]}>
      {options.map(([key, text]) => (
        <Pressable
          key={key}
          role="tab"
          aria-selected={key === value}
          onPress={() => onChange(key)}
          style={[styles.tab, key === value && styles.tabOn]}
        >
          <T
            grows={1}
            weight={key === value ? 600 : 400}
            tone={key === value ? "tinta" : "celeste"}
          >
            {text}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

/** Turning circle, still when the person asks for less movement. */
export function Step({
  text,
  right,
  state,
  idle = false,
}: {
  text: string;
  right?: string;
  state: "done" | "going" | "waiting";
  idle?: boolean;
}) {
  const { still } = useApp();
  const turn = useRef(new Animated.Value(0)).current;
  const turning = state === "going" && !still && !right;
  useEffect(() => {
    if (!turning) return;
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: 1_000,
        easing: Easing.linear,
        useNativeDriver: ON_PHONE,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn, turning]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <View style={[row, styles.step]}>
      <Animated.View style={turning && { transform: [{ rotate }] }}>
        <Mark
          state={idle ? "waiting" : state}
          size={parts.stepMark}
          line={color.tinta}
          quiet={color.lapiz}
        />
      </Animated.View>
      <T
        size="segundo"
        weight={state === "going" ? 500 : 400}
        tone={state === "waiting" ? "celeste" : "tinta"}
        style={{ flex: 1 }}
      >
        {text}
      </T>
      {right && <T size="segundo">{right}</T>}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.fondo },
  header: {
    ...row,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
    paddingHorizontal: gap.edge,
  },
  back: {
    ...row,
    alignItems: "center",
    gap: 10,
    minHeight: toque.pestana,
    minWidth: toque.minimo,
    flexShrink: 1,
  },
  middle: { paddingHorizontal: gap.edge, paddingBottom: gap.buttons, flexGrow: 1 },
  foot: { paddingHorizontal: gap.edge, paddingTop: 10 },
  button: { ...row, ...middle, gap: 14, borderRadius: tokens.borde.radio },
  buttonText: { textAlign: "center", flexShrink: 1 },
  main: {
    minHeight: toque.principal,
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: color.amarillo,
  },
  erase: {
    minHeight: toque.principal,
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: color.aviso,
  },
  busy: {
    ...line,
    minHeight: toque.principal,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderColor: color.lapiz,
    backgroundColor: color.hondo,
  },
  border: {
    ...line,
    minHeight: toque.segundo,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderColor: color.celeste,
  },
  text: { minHeight: toque.texto, paddingVertical: 4, paddingHorizontal: 6 },
  underlined: { textDecorationLine: "underline" },
  round: {
    ...middle,
    width: parts.round,
    height: parts.round,
    borderRadius: parts.round / 2,
    borderWidth: tokens.borde.grosor,
    borderColor: color.celeste,
    backgroundColor: color.hondo,
  },
  notice: {
    ...line,
    backgroundColor: color.hondo,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  seal: {
    alignSelf: "flex-start",
    alignItems: "center",
    gap: 8,
    minHeight: parts.seal,
    paddingVertical: 3,
    paddingHorizontal: 12,
    borderRadius: tokens.borde.radio,
    backgroundColor: color.hondo,
  },
  seal_none: {
    borderWidth: tokens.borde.grosor,
    borderStyle: "dashed",
    borderColor: color.celeste,
  },
  seal_provisional: { borderWidth: 2, borderStyle: "dashed", borderColor: color.aviso },
  seal_in_use: { borderWidth: tokens.borde.grosor, borderColor: color.celeste },
  strip: {
    ...line,
    ...row,
    alignItems: "flex-start",
    gap: gap.buttons,
    paddingVertical: 12,
    paddingLeft: 16,
    paddingRight: 12,
    borderColor: color.lapiz,
    backgroundColor: color.hondo,
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "88%",
    paddingTop: 20,
    paddingHorizontal: gap.edge,
    gap: 6,
    backgroundColor: color.hondo,
    borderTopWidth: tokens.borde.grosor,
    borderTopColor: color.celeste,
  },
  sheetTitle: { alignItems: "center", gap: 12, marginRight: -13 },
  cross: { ...middle, width: toque.pestana, height: toque.pestana },
  row: {
    ...row,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: toque.renglon,
    paddingVertical: 6,
  },
  rowLine: { borderTopWidth: 1, borderTopColor: faded(color.lapiz, 0.4) },
  tab: {
    ...middle,
    minHeight: toque.pestana,
    minWidth: toque.pestana,
    borderBottomWidth: tokens.borde.subrayado,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: color.tinta },
  step: { alignItems: "center", gap: 12, minHeight: toque.minimo },
  screenTitle: { paddingHorizontal: gap.edge, paddingVertical: espacio.paso },
});
