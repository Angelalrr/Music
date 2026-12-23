export function HomeSkeleton() {
  return (
    <div className="space-y-10 pb-36 pt-2" aria-busy="true" aria-label="Cargando inicio">
      <div className="h-9 w-40 rounded-lg am-skeleton" />

      {/* Editorial picks skeleton */}
      <section className="space-y-3">
        <div className="h-5 w-52 rounded am-skeleton" />
        <div className="flex gap-4 overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-[264px] shrink-0 space-y-2">
              <div className="h-3 w-28 rounded am-skeleton" />
              <div className="h-[316px] w-[264px] rounded-xl am-skeleton" />
            </div>
          ))}
        </div>
      </section>

      {/* Matrix skeleton */}
      <section className="space-y-3">
        <div className="h-5 w-44 rounded am-skeleton" />
        <div className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-1.5">
              <div className="h-12 w-12 shrink-0 rounded-md am-skeleton" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-3/4 rounded am-skeleton" />
                <div className="h-3 w-1/2 rounded am-skeleton" />
              </div>
              <div className="h-3 w-9 rounded am-skeleton" />
            </div>
          ))}
        </div>
      </section>

      {/* Album row skeleton */}
      <section className="space-y-3">
        <div className="h-5 w-48 rounded am-skeleton" />
        <div className="flex gap-4 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="w-[184px] shrink-0 space-y-2">
              <div className="aspect-square w-full rounded-lg am-skeleton" />
              <div className="h-3.5 w-4/5 rounded am-skeleton" />
              <div className="h-3 w-1/2 rounded am-skeleton" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function SearchSkeleton() {
  return (
    <div className="space-y-8 pb-36" aria-busy="true" aria-label="Buscando">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        <div className="h-[220px] rounded-xl am-skeleton" />
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-1">
              <div className="h-12 w-12 shrink-0 rounded-md am-skeleton" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-2/3 rounded am-skeleton" />
                <div className="h-3 w-1/3 rounded am-skeleton" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="space-y-8 pb-36 pt-2" aria-busy="true" aria-label="Cargando detalle">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <div className="h-[248px] w-[248px] shrink-0 rounded-xl am-skeleton" />
        <div className="flex-1 space-y-3">
          <div className="h-8 w-2/3 rounded-lg am-skeleton" />
          <div className="h-5 w-40 rounded am-skeleton" />
          <div className="h-3.5 w-52 rounded am-skeleton" />
          <div className="flex gap-3 pt-3">
            <div className="h-10 w-32 rounded-lg am-skeleton" />
            <div className="h-10 w-32 rounded-lg am-skeleton" />
          </div>
        </div>
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-11 w-full rounded-md am-skeleton" />
        ))}
      </div>
    </div>
  );
}
