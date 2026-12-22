export default function MenuLoading() {
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">Cargando…</span>
      <div className="bg-ink/8 h-7 w-44 rounded-md" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((key) => (
          <div key={key} className="shadow-card h-56 rounded-xl bg-white/60" />
        ))}
      </div>
    </div>
  );
}
