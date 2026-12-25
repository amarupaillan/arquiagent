"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Logo } from "../brand";
import { ThemeButton } from "../theme-button";
import { MenuIcon, type MenuIconName } from "./icons";

export interface SidePlan {
  id: string;
  name: string;
}

interface SideNavProps {
  plans: SidePlan[];
  canDraw: boolean;
  /** Quién entró: su nombre o su correo. */
  who: string;
}

/** Todas las secciones, en orden. `draws`: solo para quien puede dibujar, porque la página lo exige. */
const SECTIONS: ReadonlyArray<{
  href: string;
  icon: MenuIconName;
  text: string;
  draws?: boolean;
}> = [
  { href: "/inicio", icon: "home", text: "Inicio" },
  { href: "/planos", icon: "folder", text: "Mis planos" },
  { href: "/levantamientos", icon: "scan", text: "Levantamientos" },
  { href: "/libreria", icon: "box", text: "Librería" },
  { href: "/renders", icon: "image", text: "Renders", draws: true },
  { href: "/entregas", icon: "send", text: "Entregas" },
  { href: "/papelera", icon: "trash", text: "Papelera" },
  { href: "/aprendido", icon: "bulb", text: "Lo que aprendí" },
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

  const item = (href: string, icon: MenuIconName, text: string) => {
    const active = path === href || path.startsWith(`${href}/`);
    return (
      <Link
        key={href}
        href={href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 font-medium ${
          active
            ? "bg-paper-deep text-ink before:acento relative before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:content-['']"
            : "text-ink-soft hover:bg-ink/5 hover:text-ink"
        }`}
      >
        <MenuIcon name={icon} />
        {text}
      </Link>
    );
  };

  return (
    <>
      <div
        inert={open}
        className="bg-chrome flex items-center justify-between px-2 py-1.5 sm:hidden"
      >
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
        <Logo className="mr-2 h-7" />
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
        className={`border-line-strong flex-col gap-0.5 overflow-y-auto border-r px-2.5 pt-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:sticky sm:top-0 sm:flex bg-chrome sm:h-dvh ${
          open ? "fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] bg-chrome" : "hidden"
        }`}
      >
        <div className="flex items-center justify-between pb-2.5">
          <Link
            href="/inicio"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center rounded-lg px-2"
          >
            <Logo className="h-8" />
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
        {SECTIONS.filter((section) => canDraw || !section.draws).map((section) =>
          item(section.href, section.icon, section.text),
        )}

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
            <span className="truncate">{plan.name}</span>
          </Link>
        ))}

        <div className="mt-auto pt-2">
          <ThemeButton labelled />
        </div>
        <form
          action="/auth/salir"
          method="post"
          className="border-ink/8 flex items-center gap-2 border-t pt-2.5"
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
