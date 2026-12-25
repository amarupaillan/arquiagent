/** La forma de la mesa mientras llega el plano: nada salta cuando aparece. */
export default function Loading() {
  const block = "bg-ink/8 animate-pulse rounded-lg motion-reduce:animate-none";
  return (
    <main className="flex h-dvh flex-col overflow-hidden" aria-busy="true">
      <p role="status" className="sr-only">
        Abriendo el plano
      </p>
      <div className="bg-chrome border-line flex min-h-15 border-b items-center gap-3 px-3">
        <div className={`${block} size-9`} />
        <div className={`${block} h-5 w-56`} />
      </div>
      <div className="flex min-h-0 flex-1 max-lg:flex-col">
        <div className="flex flex-1 flex-col items-center justify-end p-2">
          <div className="glass h-16 w-88 max-w-full rounded-xl" />
        </div>
        <div className="glass m-2 space-y-3 rounded-xl p-3 max-lg:mt-0 max-lg:h-40 sm:max-lg:h-[clamp(14rem,46%,21rem)] lg:ml-0 lg:w-[20.5rem]">
          <div className={`${block} h-10`} />
          <div className={`${block} h-5 w-4/5`} />
          <div className={`${block} h-5 w-3/5`} />
        </div>
      </div>
    </main>
  );
}
