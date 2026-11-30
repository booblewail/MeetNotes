"use client";

import { useEffect } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { reportError } from "@/lib/monitoring";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportError(error, {
      source: "route-error-boundary",
      digest: error.digest,
    });
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface-elevated p-8 text-center shadow-lg">
        <div className="flex justify-center">
          <BrandMark size="lg" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-[-0.02em] text-ink">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          We hit an unexpected error rendering this view. Scrubbed diagnostic details have been recorded without touching your meeting notes.
        </p>
        {error.digest && (
          <p className="mt-3 text-xs text-ink-muted tabular-nums">
            Reference: {error.digest}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-[40px] items-center rounded-full bg-accent px-5 text-sm font-medium text-white hover:opacity-90"
          >
            Try again
          </button>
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
