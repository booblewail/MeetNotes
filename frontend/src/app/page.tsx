import Link from "next/link";
import {
  ArrowRight,
  Lock,
  MonitorSpeaker,
  Search,
  ShieldCheck,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { LandingAuthActions } from "@/components/landing/LandingAuthActions";

const FAQ_ITEMS: Array<{ question: string; answer: string }> = [
  {
    question: "Does MeetNotes send an intrusive bot into my calls?",
    answer:
      "No. MeetNotes captures directly from your browser using your microphone and, optionally, the browser tab playing Google Meet, Zoom web, or Teams. No extra participant ever joins your call.",
  },
  {
    question: "How does Mic + Browser Tab audio capture work?",
    answer:
      "Select Mic + Tab in the session toolbar and click Record. Choose your meeting tab in the browser picker and tick 'Also share tab audio'. MeetNotes stops any video track immediately, mixes your mic and remote speakers into one 16kHz mono stream, and detects speech across everyone on the call.",
  },
  {
    question: "Will AI consolidation overwrite notes I typed manually?",
    answer:
      "Never. Any decision, action item, or scratchpad block you add or edit is flagged as human-locked. Post-meeting Pass 2 consolidation strictly preserves locked blocks verbatim and weaves AI-extracted context cleanly around them.",
  },
  {
    question: "How does audio retention and Redact -2m work?",
    answer:
      "Choose your default retention policy in Settings: delete audio immediately after notes finish generating, keep for 7 days for timestamped playback, or retain for 30 days. Mid-meeting, click Redact -2m to permanently erase the last 120 seconds of audio, transcript segments, and unedited AI notes.",
  },
  {
    question: "Which browsers support tab audio capture?",
    answer:
      "Microphone recording works across all modern desktop and mobile browsers over HTTPS. Capturing another tab's audio alongside your microphone works in Chromium desktop browsers (Chrome, Edge, Arc, Brave) via the Web getDisplayMedia API.",
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-surface text-ink">
      <header className="sticky top-0 z-20 border-b border-border bg-surface-elevated/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-ink hover:opacity-80"
          >
            <BrandMark size="sm" />
            <span>MeetNotes</span>
          </Link>

          <nav
            aria-label="Primary site navigation"
            className="hidden items-center gap-6 text-xs font-medium text-ink-muted md:flex"
          >
            <a href="#features" className="hover:text-ink">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-ink">
              How it works
            </a>
            <Link href="/privacy" className="hover:text-ink">
              Privacy
            </Link>
            <a href="#faq" className="hover:text-ink">
              FAQ
            </a>
          </nav>

          <LandingAuthActions variant="header" />
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-14 pb-12 sm:px-6 sm:pt-20 sm:pb-16">
          <div className="mx-auto max-w-3xl text-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-elevated px-3.5 py-1 text-xs font-medium text-ink-muted shadow-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>Live diarization · Mic + Tab audio · Private by default</span>
            </p>

            <h1 className="mt-5 text-4xl font-semibold tracking-[-0.03em] text-ink sm:text-5xl sm:leading-[1.08]">
              Meeting notes that write themselves — while keeping you in control.
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-ink-muted sm:text-lg">
              Capture both your microphone and browser meeting tab with zero bots. MeetNotes turns live speech into structured decisions and action items while locking every manual note you make.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <LandingAuthActions variant="hero" />
              <Link
                href="/privacy"
                className="inline-flex min-h-[46px] items-center rounded-full px-4 text-sm font-medium text-ink-muted hover:text-ink"
              >
                Read Privacy Policy
              </Link>
            </div>
          </div>

          {/* Static 3-Pane Workspace Preview */}
          <figure className="mt-12 sm:mt-16">
            <figcaption className="sr-only">
              Preview of the MeetNotes three-pane live meeting workspace showing the audio source toolbar, outline sidebar, locked decision notes, and diarized transcript.
            </figcaption>
            <div
              aria-hidden="true"
              className="overflow-hidden rounded-3xl border border-border-strong bg-surface-elevated shadow-2xl"
            >
              {/* Mock RecordingBar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-elevated px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-medium text-ink-muted">← Meetings</span>
                  <span className="h-3.5 w-px bg-border" />
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 font-medium text-ink">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="tabular-nums">14:22</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent">
                    <MonitorSpeaker className="h-3 w-3" />
                    <span>Mic + Tab · silero</span>
                  </span>
                </div>
                <div className="hidden items-center gap-2 sm:flex">
                  <span className="rounded-full px-2.5 py-1 text-ink-muted">Pin</span>
                  <span className="rounded-full px-2.5 py-1 text-red-600 dark:text-red-400">
                    Redact -2m
                  </span>
                  <span className="rounded-full bg-ink px-3 py-1 font-medium text-surface-elevated">
                    Export
                  </span>
                </div>
              </div>

              {/* Mock 3-Pane Body */}
              <div className="grid grid-cols-1 bg-surface lg:grid-cols-[210px_minmax(0,1fr)_300px]">
                {/* Left: Outline */}
                <div className="hidden border-r border-border p-4 text-xs lg:block">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Outline
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="rounded-lg bg-accent-soft px-2.5 py-1.5 font-medium text-accent">
                      01 · Auth &amp; Launch Cutover
                    </div>
                    <div className="rounded-lg px-2.5 py-1.5 text-ink-muted">
                      02 · Search Latency Targets
                    </div>
                    <div className="rounded-lg px-2.5 py-1.5 text-ink-muted">
                      03 · Privacy Retention Defaults
                    </div>
                  </div>
                </div>

                {/* Center: Structured Notes */}
                <div className="space-y-4 bg-surface-elevated p-5 sm:p-6">
                  <div>
                    <div className="text-xs font-medium text-accent">
                      Topic · 08:10
                    </div>
                    <div className="mt-0.5 text-base font-semibold tracking-tight text-ink">
                      Auth &amp; Launch Cutover
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">
                        Decision
                      </span>
                      <span className="inline-flex items-center gap-1 text-ink-muted">
                        <Lock className="h-3 w-3" />
                        <span>Locked · [↗ 08:14]</span>
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-ink">
                      Ship Neon Auth with EdDSA JWT verification and keep Mic + Tab capture enabled by default on desktop.
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3.5 text-sm">
                    <span className="mt-0.5 h-4 w-4 shrink-0 rounded border border-border-strong bg-surface-elevated" />
                    <div className="flex-1">
                      <span className="text-ink">
                        Point custom apex domain to Vercel and update CORS allowlist
                      </span>
                      <span className="ml-2 text-xs text-ink-muted">
                        @Calvin · Friday
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Transcript */}
                <div className="border-t border-border bg-surface p-4 text-xs lg:border-t-0 lg:border-l">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Live Transcript
                  </div>
                  <div className="mt-3 space-y-3">
                    <div className="rounded-xl border border-border bg-surface-elevated p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">
                          Speaker 1 (You)
                        </span>
                        <span className="text-ink-muted tabular-nums">08:12</span>
                      </div>
                      <p className="mt-1 leading-relaxed text-ink-muted">
                        Can everyone hear the screen share? Let&apos;s lock the production retention default at seven days.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-surface-elevated p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Speaker 2 (Tab Audio)
                        </span>
                        <span className="text-ink-muted tabular-nums">08:19</span>
                      </div>
                      <p className="mt-1 leading-relaxed text-ink-muted">
                        Sounds good — having both mic and tab mixed cleanly makes action items way more accurate.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </figure>
        </section>

        {/* Features Bento */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16"
        >
          <div className="max-w-2xl">
            <h2
              id="features-heading"
              className="text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl"
            >
              Designed for real conversations, not meeting bots.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted sm:text-base">
              Every part of MeetNotes respects your flow during the call and stays verifiable afterward.
            </p>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <article className="rounded-2xl border border-border bg-surface-elevated p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <MonitorSpeaker className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-[-0.01em] text-ink">
                Mic + Browser Tab Audio
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                Record Google Meet, Zoom web, or Teams calls without adding a bot. Your microphone and shared tab audio mix into one clean 16kHz PCM stream with Silero VAD.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface-elevated p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-[-0.01em] text-ink">
                Human-Locked Notes
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                Jot down key decisions or edit AI blocks in a Notion-style editor. Any line you touch is marked locked so post-meeting consolidation never overwrites it.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface-elevated p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-[-0.01em] text-ink">
                One-Click Redact &amp; Retention Control
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                Off-the-record comment? Hit Redact -2m to wipe the last two minutes of audio, transcript, and AI blocks instantly — or set audio to auto-delete right after notes finish.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface-elevated p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Search className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-[-0.01em] text-ink">
                Hybrid Semantic Search &amp; Citations
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                Ask questions across all past meetings with Postgres pgvector + full-text RRF fusion, then jump directly to the exact topic timestamp and spoken quote.
              </p>
            </article>
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          aria-labelledby="how-heading"
          className="border-y border-border bg-surface-elevated/60"
        >
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <h2
              id="how-heading"
              className="text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl"
            >
              Two-pass AI built for zero hallucinations
            </h2>

            <div className="mt-8 grid gap-6 md:grid-cols-3">
              <div className="rounded-2xl border border-border bg-surface p-5">
                <span className="text-xs font-semibold text-accent tabular-nums">
                  01 · Capture
                </span>
                <h3 className="mt-2 text-base font-semibold text-ink">
                  Mic + Tab Audio + On-Device VAD
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  Local WebAssembly VAD filters silence before streaming speech chunks over WebSockets, with IndexedDB buffering if your Wi-Fi blips.
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5">
                <span className="text-xs font-semibold text-accent tabular-nums">
                  02 · Live Pass 1
                </span>
                <h3 className="mt-2 text-base font-semibold text-ink">
                  Real-Time Topic &amp; Action Patches
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  Deepgram diarizes speakers in real time while Pass 1 groups discussions into agenda sections, decisions, and cited tasks as you talk.
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5">
                <span className="text-xs font-semibold text-accent tabular-nums">
                  03 · Pass 2 Synthesis
                </span>
                <h3 className="mt-2 text-base font-semibold text-ink">
                  Consolidated Summary &amp; Indexing
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  Click Finish to synthesize a crisp executive summary, preserve your locked edits untouched, and index everything for instant search.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Privacy & Trust Highlight */}
        <section
          aria-labelledby="trust-heading"
          className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16"
        >
          <div className="flex flex-col justify-between gap-6 rounded-3xl border border-border bg-surface-elevated p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                Privacy by Design
              </p>
              <h2
                id="trust-heading"
                className="mt-1.5 text-xl font-semibold tracking-[-0.015em] text-ink sm:text-2xl"
              >
                Your meetings aren&apos;t training fodder or ad inventory.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                We discard shared-tab video frames immediately on capture, scrub tokens and emails from diagnostic telemetry, and let you delete audio automatically right after consolidation.
              </p>
            </div>
            <Link
              href="/privacy"
              className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border border-border-strong bg-surface px-5 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              <span>Inspect Privacy Policy</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* FAQ Accordion */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="mn-accordion mx-auto max-w-4xl px-4 pb-14 sm:px-6"
        >
          <h2
            id="faq-heading"
            className="text-2xl font-semibold tracking-[-0.02em] text-ink"
          >
            Frequently asked questions
          </h2>

          <div className="mt-6 space-y-3">
            {FAQ_ITEMS.map((item) => (
              <details
                key={item.question}
                className="rounded-2xl border border-border bg-surface-elevated px-5 py-4"
              >
                <summary className="text-sm font-semibold text-ink sm:text-[15px]">
                  {item.question}
                </summary>
                <p className="pt-3 pl-[1.625rem] text-sm leading-relaxed text-ink-muted">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <div className="rounded-3xl border border-border-strong bg-ink p-8 text-center text-surface-elevated sm:p-12">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              Ready for calmer, sharper meetings?
            </h2>
            <p className="mx-auto mt-2.5 max-w-xl text-sm opacity-80 sm:text-base">
              Start a session in seconds — record your mic or browser tab, pin moments with a shortcut, and export clean Markdown.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/login?mode=register"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-accent px-6 text-sm font-medium text-white hover:opacity-90"
              >
                <span>Create Free Account</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[44px] items-center rounded-full border border-white/20 px-5 text-sm font-medium hover:bg-white/10"
              >
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface-elevated/60 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-ink-muted sm:px-6">
          <div className="inline-flex items-center gap-2">
            <BrandMark size="sm" />
            <span>MeetNotes · Live AI Meeting Workspace</span>
          </div>
          <nav aria-label="Footer navigation" className="flex items-center gap-5">
            <Link href="/privacy" className="hover:text-ink">
              Privacy Policy
            </Link>
            <Link href="/meetings" className="hover:text-ink">
              Meetings
            </Link>
            <Link href="/login" className="hover:text-ink">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
