"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";

import { CHAT_PHOTO } from "../../lib/uploads/guides";
import { CameraIcon, CloseIcon, SendIcon } from "./icons";
import { PHOTO_ACCEPT, type PreparedPhoto } from "./photo";
import { QuoteBar, type Quoted } from "./quote";
import { usePhoto } from "./use-photo";

interface ComposerProps {
  disabled: boolean;
  /** Cada vez que sube, el cursor va a la caja: alguien tocó "Escribir". */
  focus?: number;
  /** Algo que dijo y no se pudo mandar: se pone en la caja cada vez que sube `count`. */
  unsent?: { text: string; count: number };
  /** Lo que tiene elegido: de eso habla. */
  about?: readonly Quoted[];
  onForget?: (id: string) => void;
  /** Devuelve true si se envió: recién ahí se limpia lo escrito. */
  onSend: (said: string, photo: PreparedPhoto | null) => Promise<boolean>;
}

export function Composer({
  disabled,
  focus = 0,
  unsent,
  about = [],
  onForget = () => undefined,
  onSend,
}: ComposerProps) {
  const [text, setText] = useState("");
  const [recovered, setRecovered] = useState(0);
  if (unsent && unsent.count !== recovered) {
    setRecovered(unsent.count);
    setText((written) => [written.trim(), unsent.text].filter(Boolean).join(" "));
  }
  const { photo, preparing, problem, choose, clear } = usePhoto();
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const ready = !disabled && !sending && !preparing && (text.trim() !== "" || photo !== null);

  useEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 168)}px`;
  }, [text]);

  useEffect(() => {
    if (focus > 0) area.current?.focus();
  }, [focus]);

  const submit = async (): Promise<void> => {
    if (!ready) return;
    setSending(true);
    if (await onSend(text, photo)) {
      setText("");
      clear();
    }
    setSending(false);
  };

  return (
    <form
      className="border-ink/9 shrink-0 border-t p-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="focus-within:border-ink rounded-xl border border-ink/14 bg-field p-1">
        <QuoteBar quotes={about} onForget={onForget} />
        {photo ? (
          <div className="relative m-1 w-fit">
            <Image
              src={photo.url}
              alt="Foto que va a mandar"
              unoptimized
              width={160}
              height={120}
              className="border-line h-24 w-auto rounded-md border object-contain"
            />
            <button
              type="button"
              aria-label="Quitar la foto"
              onClick={() => {
                URL.revokeObjectURL(photo.url);
                clear();
              }}
              className="bg-ink absolute -top-2 -right-4 flex size-12 items-center justify-center rounded-full text-on-ink"
            >
              <CloseIcon />
            </button>
          </div>
        ) : null}
        {preparing ? <p className="text-ink-soft text-base">Preparando la foto…</p> : null}
        {problem ? (
          <p role="alert" className="text-redline text-base">
            {problem}
          </p>
        ) : null}
        <div className="flex items-end gap-0.5">
          <label className="text-ink-soft hover:bg-ink/6 hover:text-ink has-focus-visible:outline-ring flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-lg has-focus-visible:outline-3 has-focus-visible:outline-offset-2">
            <CameraIcon />
            <span className="sr-only">Agregar una foto</span>
            <input
              type="file"
              accept={PHOTO_ACCEPT}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void choose(file);
              }}
            />
          </label>
          <label htmlFor={fieldId} className="sr-only">
            Qué quiere cambiar
          </label>
          <textarea
            id={fieldId}
            ref={area}
            rows={1}
            value={text}
            enterKeyHint="send"
            placeholder={about.length > 0 ? "¿Qué le hacemos?" : "Ej.: corre la puerta 50 cm"}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void submit();
            }}
            className="placeholder:text-ink-soft min-h-12 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-lg leading-6 outline-none"
          />
          <button
            type="submit"
            aria-label="Enviar"
            disabled={!ready}
            className="bg-ink flex size-12 shrink-0 items-center justify-center rounded-lg text-on-ink disabled:opacity-35"
          >
            <SendIcon />
          </button>
        </div>
      </div>
      <p className="text-ink-soft px-2 pt-1.5 text-sm">{CHAT_PHOTO}</p>
    </form>
  );
}
