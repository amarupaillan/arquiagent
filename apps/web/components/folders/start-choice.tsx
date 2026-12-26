import Link from "next/link";

const CHOICES = [
  {
    at: "plan",
    href: "/planos/nuevo",
    name: "Plano suelto",
    text: "Un solo plano, para partir ya.",
  },
  {
    at: "folder",
    href: "/planos/proyecto/nuevo",
    name: "Proyecto",
    text: "Varios planos y documentos del mismo local.",
  },
] as const;

/** Qué se va a empezar. "Plano suelto" ya viene elegido, así no suma un paso. */
export function StartChoice({ at }: { at: (typeof CHOICES)[number]["at"] }) {
  return (
    <nav aria-label="Qué quiere empezar" className="mb-5 grid gap-3 sm:grid-cols-2">
      {CHOICES.map((choice) => {
        const chosen = choice.at === at;
        return (
          <Link
            key={choice.at}
            href={choice.href}
            aria-current={chosen ? "page" : undefined}
            className={`flex min-h-16 items-center gap-3 border px-4 py-3 ${
              chosen ? "border-ink bg-sheet" : "border-line-strong hover:bg-ink/5"
            }`}
          >
            <span
              aria-hidden="true"
              className={`size-5 shrink-0 rounded-full border-2 ${chosen ? "border-ink bg-ink ring-sheet ring-3 ring-inset" : "border-line-strong"}`}
            />
            <span>
              <span className="block font-semibold">{choice.name}</span>
              <span className="text-ink-soft block text-sm">{choice.text}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
