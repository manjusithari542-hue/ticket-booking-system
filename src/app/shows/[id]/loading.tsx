export default function Loading() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="skeleton h-4 w-24 rounded" />
      <div className="mt-4 border-b border-[var(--line)] pb-6">
        <div className="skeleton h-3 w-20 rounded" />
        <div className="skeleton mt-3 h-9 w-2/3 rounded" />
        <div className="skeleton mt-3 h-4 w-1/2 rounded" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="auditorium rounded-xl p-6">
          <div className="mx-auto h-3 w-20 rounded bg-white/10" />
          <div className="mt-8 space-y-2">
            {Array.from({ length: 9 }).map((_, r) => (
              <div key={r} className="flex justify-center gap-1.5">
                {Array.from({ length: 12 }).map((_, c) => (
                  <div key={c} className="h-6 w-6 rounded-[6px] bg-white/[0.06]" />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] p-5">
          <div className="skeleton h-3 w-24 rounded" />
          <div className="skeleton mt-4 h-24 w-full rounded" />
          <div className="skeleton mt-4 h-11 w-full rounded" />
        </div>
      </div>
    </main>
  );
}
