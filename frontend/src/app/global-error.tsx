"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/monitoring";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportError(error, {
      source: "global-error-boundary",
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#f5f5f7] px-4 py-12 text-[#111315] antialiased dark:bg-[#0d0e10] dark:text-[#f3f4f6]">
        <main className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-lg dark:border-white/10 dark:bg-[#16181c]">
          <h1 className="text-xl font-semibold tracking-tight">
            MeetNotes encountered an unexpected error
          </h1>
          <p className="mt-2 text-sm text-black/60 dark:text-white/60">
            Reloading the application usually clears transient network or session issues.
          </p>
          {error.digest && (
            <p className="mt-3 text-xs text-black/50 dark:text-white/50">
              Reference: {error.digest}
            </p>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                reset();
              }}
              className="min-h-[40px] rounded-full bg-[#0a66ff] px-5 text-sm font-medium text-white hover:opacity-90"
            >
              Reload app
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
