import type { ScaleVersion } from "@arquiagent/scale-engine";
import { useWindowDimensions, View } from "react-native";
import { type ReadyRoom, sealOf, sizeOf } from "../logic/conversation.ts";
import type { Element } from "../logic/elements.ts";
import { centimetres, fill, metres } from "../logic/phrases.ts";
import { OTHER, TEXTS } from "../texts.ts";
import { useApp, useSay } from "../ui/app-context.ts";
import {
  Button,
  Foot,
  Header,
  Middle,
  Notice,
  Screen,
  Seal,
  SoundButton,
  T,
} from "../ui/parts.tsx";
import { Room3d } from "../ui/Room3d.tsx";
import { color, gap } from "../ui/theme.ts";

/** Where this part ends: what was kept, with what size, and what is still missing. */
export function Done({
  room,
  elements,
  version,
  example,
  saved,
  onHome,
  onSave,
  onBack,
}: {
  room: ReadyRoom;
  elements: readonly Element[];
  version: ScaleVersion;
  example: boolean;
  saved: boolean;
  onHome(): void;
  onSave(): void;
  onBack(): void;
}) {
  const { width, height } = useWindowDimensions();
  const { large } = useApp();
  const { wall, mm, error_mm, verified } = sizeOf(room, elements, version);
  const size = fill(OTHER.fin_mide, {
    muro: wall.label,
    largo: `${verified ? "" : "≈ "}${metres(mm)}`,
    error: centimetres(error_mm),
  });
  const kept = example ? OTHER.fin_no_guarda : fill(OTHER.fin_guardado, { pieza: room.name });
  useSay(saved ? `${kept} ${size} ${OTHER.fin_sigue}` : OTHER.fin_sin_guardar);
  return (
    <Screen onBack={onBack}>
      <Header back={OTHER.el_3d} onBack={onBack} example={example} right={<SoundButton />} />
      <Middle>
        <Seal seal={sealOf(version)} />
        <View style={{ marginHorizontal: -gap.edge }}>
          <Room3d
            elements={elements}
            width={width}
            height={
              large ? 200 : Math.max(150, Math.min(280, height - (version.provisional ? 634 : 564)))
            }
            size={{
              wall,
              text: `${wall.label.split(" ").at(-1)} ${verified ? "" : "≈ "}${metres(mm)}`,
              tone: verified ? color.tinta : color.celeste,
              bold: verified,
            }}
            label={size}
          />
        </View>
        {saved ? (
          <>
            <T size="medida" title>
              {example ? OTHER.fin_ejemplo : OTHER.fin}
            </T>
            <T>{kept}</T>
          </>
        ) : (
          <Notice text={OTHER.fin_sin_guardar} />
        )}
        <T>{size}</T>
        {version.provisional && <T>{OTHER.fin_provisional}</T>}
        {room.pending && <Notice text={TEXTS["choque.pendiente"]} />}
        <T tone="celeste">{OTHER.fin_sigue}</T>
      </Middle>
      <Foot lined>
        {saved ? (
          <Button text={OTHER.fin_inicio} onPress={onHome} />
        ) : (
          <Button text={TEXTS["senal.probar"]} onPress={onSave} />
        )}
        <Button type="text" text={OTHER.fin_3d} onPress={onBack} />
      </Foot>
    </Screen>
  );
}
