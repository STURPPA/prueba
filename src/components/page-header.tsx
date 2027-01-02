export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="pt-safe">
      <div className="mx-auto max-w-2xl px-5 pt-5 pb-1 md:pt-8">
        <h1 className="text-[32px] leading-tight font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
      </div>
    </header>
  );
}
