"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { hasFreshStoredToken } from "@/lib/api";

export function LandingAuthActions({
  variant,
}: {
  variant: "header" | "hero";
}) {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    setSignedIn(hasFreshStoredToken());
  }, []);

  if (variant === "header") {
    if (signedIn) {
      return (
        <Link
          href="/meetings"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-medium text-white shadow-xs hover:opacity-90"
        >
          <span>Open Meetings</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      );
    }
    return (
      <div className="flex items-center gap-2">
        <Link
          href="/login"
          className="inline-flex min-h-[36px] items-center rounded-full px-3.5 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink"
        >
          Sign in
        </Link>
        <Link
          href="/login?mode=register"
          className="inline-flex min-h-[36px] items-center rounded-full bg-ink px-4 text-xs font-medium text-surface-elevated hover:opacity-90"
        >
          Get started
        </Link>
      </div>
    );
  }

  if (signedIn) {
    return (
      <Link
        href="/meetings"
        className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-accent px-6 text-sm font-medium text-white shadow-sm hover:opacity-90"
      >
        <span>Open Meetings</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        href="/login?mode=register"
        className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-accent px-6 text-sm font-medium text-white shadow-sm hover:opacity-90"
      >
        <span>Start capturing free</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
      <Link
        href="/login"
        className="inline-flex min-h-[46px] items-center rounded-full border border-border-strong bg-surface-elevated px-5 text-sm font-medium text-ink hover:bg-surface-muted"
      >
        Sign in
      </Link>
    </div>
  );
}
