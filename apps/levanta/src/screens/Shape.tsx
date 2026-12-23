import { useWindowDimensions, View } from "react-native";
import type { warningsOf } from "../logic/conversation.ts";
import type { Element } from "../logic/elements.ts";
import { platform } from "../platform";
import { OTHER, TEXTS } from "../texts.ts";
import { useSay } from "../ui/app-context.ts";
import { Button, Foot, Header, Middle, Notice, Screen, SoundButton, T } from "../ui/parts.tsx";
import { Room3d } from "../ui/Room3d.tsx";
import { gap } from "../ui/theme.ts";

/** What the engine warned about the shape, before talking about sizes. The person says if it is right. */
export function Shape({
  name,
  elements,
  warnings: { doubtful, messages },
  example,
  onRight,
  onMore,
  onBack,
}: {
  name: string;
  elements: readonly Element[];
  warnings: ReturnType<typeof warningsOf>;
  example: boolean;
  onRight(): void;
  onMore(): void;
  onBack(): void;
}) {
  const { width, height } = useWindowDimensions();
  platform.useAwake();
  const title = doubtful ? OTHER.forma_duda : OTHER.forma;
  useSay([title, ...messages.slice(0, 1)].join(" "));
  return (
    <Screen onBack={onBack}>
      <Header back={name} onBack={onBack} example={example} right={<SoundButton />} />
      <Middle space={gap.buttons}>
        <View style={{ marginHorizontal: -gap.edge }}>
          <Room3d
            elements={elements}
            width={width}
            height={Math.max(180, Math.min(320, height - 540))}
            label={title}
          />
        </View>
        <T size="medida" title>
          {title}
        </T>
        {messages.map((message) => (
          <Notice key={message} text={message} />
        ))}
        <T>{OTHER.forma_que}</T>
      </Middle>
      <Foot lined>
        <Button text={OTHER.forma_si} onPress={onRight} />
        <Button type={doubtful ? "border" : "text"} text={TEXTS["revisar.mas"]} onPress={onMore} />
      </Foot>
    </Screen>
  );
}
