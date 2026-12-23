import { useState } from "react";
import { FlatList, Image, Pressable, useWindowDimensions, View } from "react-native";
import { MIN_PHOTOS, missing } from "../logic/coverage.ts";
import { exampleLook } from "../logic/example.ts";
import { phrase } from "../logic/phrases.ts";
import { inOrder, type Photo, photoFile, type Room } from "../logic/room.ts";
import { platform } from "../platform";
import { OTHER, TEXTS } from "../texts.ts";
import { Button, Foot, Header, Middle, Notice, Screen, T } from "../ui/parts.tsx";
import { Scene } from "../ui/Scene.tsx";
import { color, gap, parts } from "../ui/theme.ts";
import { missingText } from "./Capture.tsx";

export function Review({
  room,
  example,
  canUpload,
  save,
  onCamera,
  onMore,
  onSend,
  onLeave,
  onExample,
}: {
  room: Room;
  example: boolean;
  canUpload: boolean;
  save(change: (room: Room) => Room): Promise<void>;
  onCamera(): void;
  onMore(): void;
  onSend(): void;
  onLeave(): void;
  onExample(): void;
}) {
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState<Photo | null>(null);
  const [erased, setErased] = useState<{
    photo: Photo;
    bytes: Uint8Array | null;
  } | null>(null);
  const { photos } = room;
  const n = photos.length;
  const lost = missing(photos, room.turn, photos.at(-1)?.heading ?? null);
  const few = n < MIN_PHOTOS;
  const enough = lost.what === "nothing";

  const erase = async (photo: Photo) => {
    const file = photoFile(room, photo);
    const bytes = example ? null : await platform.files.read(room.id, file);
    setOpen(null);
    await save((now) => ({ ...now, photos: now.photos.filter(({ id }) => id !== photo.id) }));
    // Out of the phone right away: if the app closes, it does not come back. Undoing writes it again.
    if (!example) await platform.files.remove(room.id, file);
    setErased({ photo, bytes });
  };
  const undo = async () => {
    if (!erased) return;
    const { photo, bytes } = erased;
    if (bytes) await platform.files.write(room.id, photoFile(room, photo), bytes);
    setErased(null);
    await save((now) => ({ ...now, photos: inOrder([...now.photos, photo]) }));
  };
  const picture = (photo: Photo, w: number, h: number) => {
    const uri = example ? null : platform.files.uri(room.id, photoFile(room, photo));
    if (uri) return <Image source={{ uri }} style={{ width: w, height: h }} resizeMode="cover" />;
    const look = {
      ...exampleLook(0),
      ...(photo.heading !== null && { heading: photo.heading, below: photo.below }),
    };
    return <Scene {...look} width={w} height={h} />;
  };

  if (open) {
    const w = width - 2 * gap.edge;
    return (
      <Screen onBack={() => setOpen(null)}>
        <Header
          back={phrase("revisar.titulo", { n })}
          onBack={() => setOpen(null)}
          example={example}
        />
        <Middle top={gap.blocks}>
          <View role="img" aria-label={`Foto ${photos.indexOf(open) + 1} de ${n}`}>
            {picture(open, w, (w * 4) / 3)}
          </View>
        </Middle>
        <Foot>
          <Button type="erase" text={TEXTS["revisar.borrar"]} onPress={() => void erase(open)} />
        </Foot>
      </Screen>
    );
  }

  const size = parts.photo;
  const column = Math.min(size.width, (width - 2 * gap.edge - 2 * size.gap) / 3);
  const text = few
    ? phrase("revisar.pocas", { cuantas: MIN_PHOTOS - n })
    : enough
      ? TEXTS["revisar.texto"]
      : phrase("revisar.falta", { falta: missingText(lost) });
  return (
    <Screen onBack={onCamera}>
      <Header back={OTHER.camara} onBack={onCamera} example={example} />
      <FlatList
        data={photos}
        numColumns={3}
        initialNumToRender={12}
        windowSize={5}
        keyExtractor={({ id }) => id}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: gap.edge,
          paddingBottom: gap.buttons,
          gap: size.gap,
        }}
        columnWrapperStyle={{ gap: size.gap }}
        ListHeaderComponent={
          <View style={{ gap: 14, paddingVertical: 4 }}>
            <T size="titulo" title>
              {phrase("revisar.titulo", { n })}
            </T>
            {erased && (
              <Notice text={TEXTS["revisar.borrada"]} tone="celeste">
                <Button type="text" text={TEXTS["cambio.deshacer"]} onPress={() => void undo()} />
              </Notice>
            )}
            {!canUpload && (
              <Notice
                tone="celeste"
                text={example ? OTHER.ejemplo_a_donde : phrase("apagada.texto", { n })}
              />
            )}
            {(canUpload || few || !enough) && <T tone="celeste">{text}</T>}
          </View>
        }
        renderItem={({ item, index }) => (
          <Pressable
            role="button"
            aria-label={`Foto ${index + 1} de ${n}`}
            onPress={() => setOpen(item)}
            style={{ width: column, height: size.height, backgroundColor: color.hondo }}
          >
            {picture(item, column, size.height)}
          </Pressable>
        )}
      />
      {canUpload ? (
        <Foot lined>
          {!few && <T>{example ? OTHER.ejemplo_a_donde : TEXTS["revisar.a_donde"]}</T>}
          {enough ? (
            <>
              <Button
                text={example ? OTHER.ejemplo_armar : TEXTS["revisar.armar"]}
                onPress={onSend}
              />
              <Button type="text" text={TEXTS["revisar.mas"]} onPress={onMore} />
            </>
          ) : (
            <>
              <Button text={TEXTS["revisar.mas"]} onPress={onMore} />
              {!few && (
                <Button
                  type="border"
                  text={example ? OTHER.ejemplo_armar : TEXTS["revisar.armar"]}
                  onPress={onSend}
                />
              )}
            </>
          )}
        </Foot>
      ) : (
        <Foot lined space={8}>
          <Button text={example ? OTHER.fin_inicio : TEXTS["apagada.guardar"]} onPress={onLeave} />
          <Button type="border" text={TEXTS["apagada.ejemplo"]} onPress={onExample} />
          <Button type="text" text={TEXTS["revisar.mas"]} onPress={onMore} />
        </Foot>
      )}
    </Screen>
  );
}
