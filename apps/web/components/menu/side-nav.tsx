"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { APP_NAME } from "../../lib/app-name";
import type { Tint } from "../../lib/plans/when";
import { BrandMark } from "../brand";
import { MenuIcon, type MenuIconName } from "./icons";

export interface SidePlan {
  id: string;
  name: string;
  tint: Tint;
}

interface SideNavProps {
  plans: SidePlan[];
  canDraw: boolean;
  /** Quién entró: su nombre o su correo. */
  who: string;
}

const SOON: Array<[MenuIconName, string]> = [
  ["scan", "Levantamientos"],
  ["box", "Librería"],
  ["image", "Renders"],
  ["send", "Entregas"],
  ["trash", "Papelera"],
];

/** Menú lateral. En el teléfono queda detrás de un botón; en el iPad y el computador, siempre a la vista. */
export function SideNav({ plans, canDraw, who }: SideNavProps) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  // Abierto, el menú es lo único que se puede usar: el resto queda inerte hasta cerrarlo.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const button = opener.current;
    const page = document.querySelector("main");
    page?.setAttribute("inert", "");
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    // Al girar el teléfono el menú ya cabe al lado: no tiene que quedar encima.
    const wide = window.matchMedia("(min-width: 40rem)");
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", close);
    return () => {
      page?.removeAttribute("inert");
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", close);
      button?.focus();
    };
  }, [open]);

  const item = (href: string, icon: MenuIconName, text: string, active: boolean) => (
    <Link
      href={href}
      onClick={() => setOpen(false)}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 font-medium ${
        active ? "bg-sheet text-ink shadow-card" : "text-ink-soft hover:bg-ink/5 hover:text-ink"
      }`}
    >
      <MenuIcon name={icon} />
      {text}
    </Link>
  );

  return (
    <>
      <div inert={open} className="flex items-center gap-1 px-2 pt-2 sm:hidden">
        <button
          ref={opener}
          type="button"
          aria-expanded={open}
          aria-controls="menu-lateral"
          onClick={() => setOpen(true)}
          className="hover:bg-ink/5 flex min-h-11 items-center gap-2 rounded-lg px-2.5 font-medium"
        >
          <MenuIcon name="menu" className="size-5" />
          Menú
        </button>
      </div>
      {open ? (
        <div
          className="fixed inset-0 z-30 bg-black/40 sm:hidden"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <nav
        ref={panel}
        id="menu-lateral"
        aria-label="Principal"
        className={`border-ink/8 flex-col gap-0.5 overflow-y-auto border-r px-2.5 pt-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:sticky sm:top-0 sm:flex sm:h-dvh sm:bg-white/50 ${
          open ? "fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] bg-[#f3f4f6]" : "hidden"
        }`}
      >
        <div className="flex items-center justify-between pb-2.5">
          <Link
            href="/inicio"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-[0.9375rem] font-semibold tracking-tight"
          >
            <BrandMark className="size-[26px]" />
            {APP_NAME}
          </Link>
          {open ? (
            <button
              type="button"
              aria-label="Cerrar el menú"
              onClick={() => setOpen(false)}
              className="hover:bg-ink/5 grid size-11 place-items-center rounded-lg sm:hidden"
            >
              <MenuIcon name="close" />
            </button>
          ) : null}
        </div>
        {item("/inicio", "home", "Inicio", path === "/inicio")}
        {item("/planos", "folder", "Mis planos", path.startsWith("/planos"))}
        {item("/aprendido", "bulb", "Lo que aprendí", path === "/aprendido")}

        {plans.length > 0 || canDraw ? (
          <Caption
            text="Planos recientes"
            action={
              canDraw ? (
                <Link
                  href="/planos/nuevo"
                  aria-label="Agregar un plano"
                  onClick={() => setOpen(false)}
                  className="hover:bg-ink/5 -my-3 grid size-11 place-items-center rounded-lg"
                >
                  <MenuIcon name="plus" />
                </Link>
              ) : null
            }
          />
        ) : null}
        {plans.map((plan) => (
          <Link
            key={plan.id}
            href={`/planos/${plan.id}`}
            title={plan.name}
            className="text-ink-soft hover:bg-ink/5 hover:text-ink flex min-h-11 items-center gap-2.5 rounded-lg px-2.5"
          >
            <span
              aria-hidden="true"
              className={`cover cover-${plan.tint} h-5 w-[26px] shrink-0 rounded`}
            />
            <span className="truncate">{plan.name}</span>
          </Link>
        ))}

        <Caption text="Próximamente" />
        <ul aria-label="Próximamente">
          {SOON.map(([icon, text]) => (
            <li key={text} className="text-ink-soft flex min-h-9 items-center gap-2.5 px-2.5">
              <span className="opacity-60">
                <MenuIcon name={icon} />
              </span>
              {text}
            </li>
          ))}
        </ul>

        <form
          action="/auth/salir"
          method="post"
          className="border-ink/8 mt-auto flex items-center gap-2 border-t pt-2.5"
        >
          <span className="min-w-0 flex-1 truncate pl-2" title={who}>
            {who}
          </span>
          <button
            type="submit"
            className="text-ink-soft hover:bg-ink/5 hover:text-ink flex min-h-11 items-center gap-1.5 rounded-lg px-2 font-medium"
          >
            <MenuIcon name="exit" />
            Salir
          </button>
        </form>
      </nav>
    </>
  );
}

function Caption({ text, action = null }: { text: string; action?: ReactNode }) {
  return (
    <div className="text-ink-soft flex min-h-9 items-end justify-between pt-3 pb-1.5 pl-2.5 text-xs">
      {text}
      {action}
    </div>
  );
}
