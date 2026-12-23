import { useEffect } from "react";
import { AppState, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";
import { config } from "../config.ts";
import { phrase } from "../logic/phrases.ts";
import { platform } from "../platform";
import { TEXTS } from "../texts.ts";
import { Button, Foot, Header, Middle, Screen, T } from "../ui/parts.tsx";
import { Scene } from "../ui/Scene.tsx";
import { color, line } from "../ui/theme.ts";

const PHONE = { width: 150, height: 270 };

export function Permission({
  back,
  denied,
  onGranted,
  onDenied,
  onBack,
}: {
  back: string;
  denied: boolean;
  onGranted(): void;
  onDenied(): void;
  onBack(): void;
}) {
  // Back from the settings with the permission given: it goes on by itself.
  useEffect(() => {
    if (!denied) return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void platform.permission().then((now) => now === "granted" && onGranted());
      }
    });
    return () => listener.remove();
  }, [denied, onGranted]);
  const ask = async () =>
    (await platform.askPermission()) === "granted" ? onGranted() : onDenied();
  return (
    <Screen onBack={onBack}>
      <Header back={back} onBack={onBack} />
      <Middle space={14} top={8}>
        <View style={{ alignSelf: "center", height: PHONE.height }} aria-hidden>
          <Svg width={310} height={PHONE.height} style={{ position: "absolute", left: -80 }}>
            <Path
              d="M6 98Q-4 135 6 172M304 98Q314 135 304 172"
              fill="none"
              stroke={color.celeste}
              strokeWidth={2}
              strokeLinecap="round"
              opacity={denied ? 0.3 : 1}
            />
          </Svg>
          <View
            style={[
              line,
              {
                ...PHONE,
                borderWidth: 3,
                borderRadius: 20,
                overflow: "hidden",
                borderColor: color.tinta,
                opacity: denied ? 0.3 : 1,
              },
            ]}
          >
            <Scene heading={345} below={8} width={PHONE.width - 6} height={PHONE.height - 6} />
          </View>
          {denied && (
            <Svg
              width={100}
              height={100}
              viewBox="0 0 100 100"
              style={{ position: "absolute", left: 25, top: 85 }}
            >
              <Circle
                cx={50}
                cy={50}
                r={46}
                fill={color.hondo}
                stroke={color.aviso}
                strokeWidth={2}
              />
              <G
                transform="translate(28 30) scale(1.7)"
                fill="none"
                stroke={color.aviso}
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <Path d="M3 7h5l2-3h6l2 3h5v13H3zM17 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0M2 1l22 22" />
              </G>
            </Svg>
          )}
        </View>
        <T size="medida" title>
          {TEXTS[denied ? "negado.titulo" : "permiso.titulo"]}
        </T>
        <T tone="celeste">
          {denied
            ? TEXTS["negado.texto"]
            : `${phrase("permiso.texto")}${config.uploads ? ` ${phrase("permiso.subida")}` : ""}`}
        </T>
      </Middle>
      <Foot>
        {denied ? (
          <Button text={TEXTS["negado.ajustes"]} onPress={platform.openSettings} />
        ) : (
          <Button text={TEXTS["permiso.seguir"]} onPress={() => void ask()} />
        )}
        <Button
          type="text"
          text={TEXTS[denied ? "negado.volver" : "permiso.ahora_no"]}
          onPress={onBack}
        />
      </Foot>
    </Screen>
  );
}
