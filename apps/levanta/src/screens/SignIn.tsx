import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { OTHER, TEXTS } from "../texts.ts";
import { Icon } from "../ui/Icon.tsx";
import { Button, Foot, Header, Middle, Screen, T } from "../ui/parts.tsx";
import { color, letter, line, row, tokens } from "../ui/theme.ts";

/** Only with uploading turned on: without an account everything stays on the phone. */
export function SignIn({
  signIn,
  onIn,
  onExample,
}: {
  signIn(email: string, password: string): Promise<"in" | "wrong" | "no_signal">;
  onIn(): void;
  onExample(): void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const enter = async () => {
    setBusy(true);
    setProblem(null);
    const answer = await signIn(email.trim(), password).catch(() => "no_signal" as const);
    setBusy(false);
    if (answer === "in") return onIn();
    setProblem(answer === "wrong" ? OTHER.entrar_error : OTHER.entrar_senal);
  };
  const field = [
    letter("boton", 400),
    { color: color.tinta, padding: 0, minHeight: tokens.toque.minimo, flex: 1 },
  ];
  return (
    <Screen>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Header />
        <Middle space={18}>
          <View>
            <T size="titulo" title>
              {OTHER.app}
            </T>
            <T tone="celeste">{OTHER.app_que}</T>
          </View>
          <View style={[line, { borderColor: problem ? color.aviso : color.celeste }]}>
            <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
              <T size="rotulo" tone="celeste">
                {OTHER.correo}
              </T>
              <TextInput
                value={email}
                onChangeText={setEmail}
                aria-label={OTHER.correo}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="username"
                keyboardType="email-address"
                style={[...field, { flex: undefined }]}
              />
            </View>
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: color.lapiz,
                paddingHorizontal: 16,
                paddingTop: 10,
              }}
            >
              <T size="rotulo" tone="celeste">
                {OTHER.clave}
              </T>
              <View style={[row, { alignItems: "center" }]}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  aria-label={OTHER.clave}
                  secureTextEntry={!shown}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  textContentType="password"
                  onSubmitEditing={() => void enter()}
                  style={field}
                />
                <Pressable
                  role="switch"
                  aria-checked={shown}
                  aria-label={`${OTHER.ver} ${OTHER.clave}`}
                  onPress={() => setShown(!shown)}
                  style={{
                    minWidth: tokens.toque.minimo,
                    minHeight: tokens.toque.minimo,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <T style={{ textDecorationLine: "underline" }}>{OTHER.ver}</T>
                </Pressable>
              </View>
            </View>
          </View>
          {problem ? (
            <View role="alert" style={[row, { gap: 12 }]}>
              <Icon name="warning" color={color.aviso} height={tokens.icono.alto} />
              <T style={{ flex: 1 }}>{problem}</T>
            </View>
          ) : (
            <T tone="celeste">{OTHER.una_vez}</T>
          )}
        </Middle>
        <Foot>
          <Button
            text={busy ? OTHER.entrando : OTHER.entrar}
            busy={busy}
            onPress={() => void enter()}
          />
          <Button type="text" text={TEXTS["ejemplo.entrar"]} onPress={onExample} />
        </Foot>
      </KeyboardAvoidingView>
    </Screen>
  );
}
