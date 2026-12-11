"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";

import { CameraIcon, CloseIcon, SendIcon } from "./icons";
import { PHOTO_ACCEPT, type PreparedPhoto, preparePhoto } from "./photo";

interface ComposerProps {
  disabled: boolean;
  /** Devuelve true si se envió: recién ahí se limpia lo escrito. */
  onSend: (said: string, photo: PreparedPhoto | null) => Promise<boolean>;
}

export function Composer({ disabled, onSend }: ComposerProps) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const ready = !disabled && !sending && (text.trim() !== "" || photo !== null);

  useEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 168)}px`;
  }, [text]);

  const submit = async (): Promise<void> => {
    if (!ready) return;
    setSending(true);
    if (await onSend(text, photo)) {
      setText("");
      setPhoto(null);
    }
    setSending(false);
  };

  return (
    <form
      className="border-line bg-sheet space-y-2 border-t p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {photo ? (
        <div className="relative w-fit">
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
              setPhoto(null);
            }}
            className="bg-ink absolute -top-2 -right-4 flex size-11 items-center justify-center rounded-full text-white"
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-redline text-base">
          {problem}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <label className="hover:bg-accent has-focus-visible:outline-ring flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-lg has-focus-visible:outline-2">
          <CameraIcon />
          <span className="sr-only">Agregar una foto</span>
          <input
            type="file"
            accept={PHOTO_ACCEPT}
            className="sr-only"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setProblem(null);
              try {
                setPhoto(await preparePhoto(file));
              } catch {
                setProblem("No pude abrir esa foto. Pruebe con otra.");
              }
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
          placeholder="Ej.: corre la puerta 50 cm"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void submit();
          }}
          className="border-input focus-visible:outline-ring min-h-12 flex-1 resize-none rounded-lg border bg-white px-3 py-2.5 text-lg leading-6 focus-visible:outline-2 focus-visible:outline-offset-1"
        />
        <button
          type="submit"
          aria-label="Enviar"
          disabled={!ready}
          className="bg-ink flex size-12 shrink-0 items-center justify-center rounded-lg text-white disabled:opacity-35"
        >
          <SendIcon />
        </button>
      </div>
    </form>
  );
}
