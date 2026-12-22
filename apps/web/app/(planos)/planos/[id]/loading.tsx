/** La forma de la mesa mientras llega el plano: nada salta cuando aparece. */
export default function Loading() {
  const block = "bg-paper-deep animate-pulse rounded-lg motion-reduce:animate-none";
  return (
    <main className="flex h-dvh flex-col overflow-hidden" aria-busy="true">
      <p role="status" className="sr-only">
        Abriendo el plano
      </p>
      <div className="bg-sheet border-line flex min-h-16 items-center gap-4 border-b px-5">
        <div className={`${block} size-8`} />
        <div className={`${block} h-6 w-56`} />
      </div>
      <div className="flex min-h-0 flex-1 max-lg:flex-col">
        <div className="drafting-grid flex-1" />
        <div className="bg-sheet border-line space-y-4 border-t p-5 max-lg:h-14 max-lg:overflow-hidden lg:w-96 lg:border-t-0 lg:border-l">
          <div className={`${block} ml-auto h-12 w-3/5`} />
          <div className={`${block} h-6 w-4/5`} />
        </div>
      </div>
      <div className="bg-sheet border-line flex h-18 items-center justify-center border-t">
        <div className={`${block} h-14 w-60 rounded-full`} />
      </div>
    </main>
  );
}
