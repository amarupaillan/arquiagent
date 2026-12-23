import { Pressable, View } from "react-native";
import { inUse, type ReadyRoom, sealOf, settle } from "../logic/conversation.ts";
import { phrase } from "../logic/phrases.ts";
import type { Room } from "../logic/room.ts";
import { OTHER, TEXTS } from "../texts.ts";
import { Icon } from "../ui/Icon.tsx";
import { Button, Foot, Header, Middle, Notice, Screen, T } from "../ui/parts.tsx";
import { color, faded, gap, row, tokens } from "../ui/theme.ts";

/** What there is of each room, in a few words. */
export function stateOf(room: Room): string {
  const n = room.photos.length;
  switch (room.phase) {
    case "capture":
      return phrase("captura.numero", { n });
    case "sending":
      return `${TEXTS["paso.subir"]}: ${phrase("paso.va", { van: room.photos.filter(({ uploaded }) => uploaded).length, n })}`;
    case "building":
      return TEXTS["armando.titulo"];
    case "failed":
      return OTHER.sin_forma;
    case "ready":
      return sealOf(inUse(settle(room as ReadyRoom, room.created_at))).text;
  }
}

/** The rooms of this phone, one to start and the example. */
export function Home({
  rooms,
  broken,
  onOpen,
  onNew,
  onExample,
}: {
  rooms: readonly Room[];
  broken: number;
  onOpen(room: Room): void;
  onNew(): void;
  onExample(): void;
}) {
  return (
    <Screen>
      <Header />
      <Middle space={0}>
        <T size="titulo" title>
          {OTHER.app}
        </T>
        <T tone="celeste" style={{ paddingBottom: gap.blocks }}>
          {OTHER.app_que}
        </T>
        {broken > 0 && <Notice text={OTHER.rota} />}
        {rooms.map((room, i) => (
          <Pressable
            key={room.id}
            role="button"
            onPress={() => onOpen(room)}
            style={({ pressed }) => [
              row,
              {
                alignItems: "center",
                gap: 12,
                minHeight: tokens.toque.renglon_pieza,
                borderTopWidth: 1,
                borderTopColor: i ? faded(color.lapiz, 0.4) : color.celeste,
              },
              pressed && { opacity: 1 - tokens.pulsado.valor },
            ]}
          >
            <View style={{ flex: 1 }}>
              <T size="boton">{room.name}</T>
              <T tone="celeste">{stateOf(room)}</T>
            </View>
            <Icon name="next" color={color.celeste} height={16} />
          </Pressable>
        ))}
      </Middle>
      <Foot lined>
        <Button text={OTHER.levantar} onPress={onNew} />
        <Button type="text" text={TEXTS["ejemplo.inicio"]} onPress={onExample} />
      </Foot>
    </Screen>
  );
}
