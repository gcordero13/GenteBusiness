import type { ReactNode } from "react";

/** "GoServices" over the page's title, with its buttons on the right. */
export function GoservicesPageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-0.5">
        <p className="text-xs font-semibold tracking-wider text-[#036E6C] uppercase">GoServices</p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
