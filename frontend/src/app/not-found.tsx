import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface-elevated p-8 text-center shadow-lg">
        <div className="flex justify-center">
          <BrandMark size="lg" />
        </div>
        <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-accent">
          404 · Page Not Found
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-ink">
          This meeting page doesn&apos;t exist
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          The session may have been deleted or the URL may have changed.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/meetings"
            className="inline-flex min-h-[40px] items-center rounded-full bg-accent px-5 text-sm font-medium text-white hover:opacity-90"
          >
            Open Meetings
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center rounded-full border border-border-strong px-5 text-sm font-medium text-ink hover:bg-surface-muted"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </main>
  );
}
