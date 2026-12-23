import { Id } from "@arquiagent/ops-schema";
import { z } from "zod";

/** Foto ya achicada por el navegador (ver components/plan/photo.ts). */
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const SAID_MAX = 4000;
export const NAME_MAX = 80;

const textField = (max: number) =>
  z
    .string()
    .max(max, `El texto es muy largo (máximo ${max} letras).`)
    .transform((value) => value.trim());

const FormSchema = z.object({
  said: textField(SAID_MAX).default(""),
  name: textField(NAME_MAX).default(""),
  seen: z.string().max(100, "Vuelva a abrir el plano.").nullable().default(null),
  plan: z.uuid("Ese plano no existe.").nullable().default(null),
  answers: z.uuid("Vuelva a abrir el plano.").nullable().default(null),
  about: z.array(Id, "Toque la pieza de nuevo.").max(50, "Son demasiadas piezas.").default([]),
});

export interface MessageForm {
  said: string;
  name: string;
  photo: Uint8Array | null;
  /** Lo que la persona tenía en pantalla al mandar el mensaje (ver `viewOf`). */
  seen: string | null;
  /** Plano que un primer intento alcanzó a crear. */
  plan: string | null;
  /** Propuesta cuya pregunta responde. Con esto el mensaje no da nada por bueno. */
  answers: string | null;
  /** Ids de lo que tenía elegido: de eso habla. */
  about: string[];
}

export type MessageFormResult = { ok: true; value: MessageForm } | { ok: false; message: string };

export const isJpeg = (bytes: Uint8Array): boolean =>
  bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** Valida lo que manda la pantalla. La foto se reconoce por su contenido, no por su nombre. */
export async function readMessageForm(form: FormData): Promise<MessageFormResult> {
  const parsed = FormSchema.safeParse({
    said: form.get("said") ?? undefined,
    name: form.get("name") ?? undefined,
    seen: form.get("seen") ?? undefined,
    plan: form.get("plan") ?? undefined,
    answers: form.get("answers") ?? undefined,
    about: form.getAll("about"),
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Revise el texto." };
  }
  const file = form.get("photo");
  let photo: Uint8Array | null = null;
  if (file instanceof Blob && file.size > 0) {
    if (file.size > PHOTO_MAX_BYTES) {
      return { ok: false, message: "La foto es muy pesada. Pruebe con otra." };
    }
    photo = new Uint8Array(await file.arrayBuffer());
    if (!isJpeg(photo)) return { ok: false, message: "Ese archivo no es una foto que pueda leer." };
  }
  if (photo === null && parsed.data.said === "") {
    return { ok: false, message: "Ponga una foto del croquis o escriba qué quiere." };
  }
  return { ok: true, value: { ...parsed.data, photo } };
}

/** Nombre por defecto: "Croquis del 11 dic, 19:40". */
export function defaultPlanName(now: Date): string {
  const text = new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Santiago",
  }).format(now);
  return `Croquis del ${text}`;
}
