import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, EyeOff, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How MeetNotes captures, processes, retains, and protects your meeting audio, transcripts, and structured notes.",
};

const CONTACT_EMAIL =
  process.env.NEXT_PUBLIC_CONTACT_EMAIL || "privacy@meetnotes.app";

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-surface text-ink">
      <header className="sticky top-0 z-20 border-b border-border bg-surface-elevated/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-ink hover:opacity-80"
          >
            <BrandMark size="sm" />
            <span>MeetNotes</span>
          </Link>

          <nav aria-label="Privacy navigation" className="flex items-center gap-2 text-xs font-medium">
            <Link
              href="/"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Home</span>
            </Link>
            <Link
              href="/meetings"
              className="inline-flex min-h-[36px] items-center rounded-full bg-ink px-3.5 text-surface-elevated hover:opacity-90"
            >
              Meetings
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="border-b border-border pb-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Trust &amp; Privacy
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-4xl">
            Privacy Policy
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-muted">
            MeetNotes is built around data minimization and user-controlled audio retention. Here is a plain-English explanation of what data we touch, why we need it, and how you stay in control.
          </p>
          <p className="mt-3 text-xs text-ink-muted">
            Effective date: December 1, 2026
          </p>
        </div>

        {/* At-a-glance trust summary */}
        <section aria-labelledby="at-a-glance" className="mt-8">
          <h2 id="at-a-glance" className="text-lg font-semibold tracking-[-0.015em] text-ink">
            At a Glance
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <article className="rounded-2xl border border-border bg-surface-elevated p-5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-ink">
                Minimal Data Collection
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                We only store your account identity, the meetings you record, custom speech glossary terms, and notes you create. Zero ad trackers, third-party analytics pixels, or data reselling.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface-elevated p-5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-ink">
                Audio Retention You Control
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                Choose{" "}
                <span className="font-medium text-ink">Delete after consolidation</span>,{" "}
                <span className="font-medium text-ink">7 days</span>, or{" "}
                <span className="font-medium text-ink">30 days</span> per user default or per meeting in Settings.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface-elevated p-5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-ink">
                Zero Bots &amp; No Video Recorded
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                MeetNotes never joins your call as a participant bot. When you share a browser tab&apos;s audio, browsers require requesting a video surface — MeetNotes stops and discards the video track immediately on capture and never records or transmits pixels.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface-elevated p-5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-ink">
                Instant Redact &amp; Deletion
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                Use <span className="font-medium text-ink">Redact -2m</span> mid-call to purge audio, transcript segments, and unedited AI notes from the last two minutes, or delete any session at any time.
              </p>
            </article>
          </div>
        </section>

        {/* Detailed policy sections */}
        <div className="mt-12 space-y-10 text-sm leading-relaxed text-ink-muted">
          <section aria-labelledby="collect-heading" className="space-y-3">
            <h2 id="collect-heading" className="text-lg font-semibold tracking-[-0.015em] text-ink">
              1. Information We Collect &amp; Browser Permissions
            </h2>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <span className="font-medium text-ink">Account Information:</span> Your email address, display name, and hashed/managed authentication credentials when you sign up or sign in.
              </li>
              <li>
                <span className="font-medium text-ink">Microphone &amp; Optional Tab Audio:</span> Only while you explicitly click{" "}
                <span className="font-medium text-ink">Record</span>, MeetNotes captures 16kHz mono PCM audio from your microphone (and optionally a browser tab you choose in the browser share picker). Speech detection runs locally on-device using Silero VAD WebAssembly before streaming active speech segments.
              </li>
              <li>
                <span className="font-medium text-ink">No Screen/Video Storage:</span> Browser tab audio capture uses the Web{" "}
                <code>getDisplayMedia</code> API, which requires <code>video: true</code> in the browser permission prompt. MeetNotes calls{" "}
                <code>track.stop()</code> on the video track immediately after acquiring the stream and never reads, encodes, stores, or transmits video frames.
              </li>
              <li>
                <span className="font-medium text-ink">Meeting Notes &amp; Custom Glossary:</span> Session titles, agenda outline sections, transcript segments, executive summaries, action items, manual notes, and custom STT glossary keyterms you save.
              </li>
            </ul>
          </section>

          <section aria-labelledby="subprocessors-heading" className="space-y-3">
            <h2 id="subprocessors-heading" className="text-lg font-semibold tracking-[-0.015em] text-ink">
              2. Subprocessors &amp; Where Data Flows
            </h2>
            <p>
              To transcribe audio, structure notes, and host the workspace, MeetNotes transmits only the data required to these infrastructure and AI subprocessors:
            </p>
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface-elevated">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-surface-muted/60 text-ink">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">Provider</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Purpose</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Data Handled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="px-4 py-3 font-medium text-ink">Deepgram</td>
                    <td className="px-4 py-3">Real-time speech-to-text &amp; speaker diarization</td>
                    <td className="px-4 py-3">Live PCM audio stream &amp; custom keyterms during recording</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-ink">Google Gemini API</td>
                    <td className="px-4 py-3">Pass 1 live notes, Pass 2 consolidation, search embeddings</td>
                    <td className="px-4 py-3">Transcript text, locked note context, and search queries</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-ink">Neon (Postgres + Auth)</td>
                    <td className="px-4 py-3">Authentication &amp; primary database storage</td>
                    <td className="px-4 py-3">User profile, sessions, transcript segments, notes, embeddings</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-ink">Vercel &amp; Render</td>
                    <td className="px-4 py-3">Web application &amp; FastAPI WebSocket hosting</td>
                    <td className="px-4 py-3">HTTPS/WSS API traffic and temporary in-progress audio spool</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-ink">Error Monitoring (Optional Sentry)</td>
                    <td className="px-4 py-3">Crash &amp; latency diagnostics when configured</td>
                    <td className="px-4 py-3">Scrubbed stack traces &amp; route paths (emails and tokens stripped)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="retention-heading" className="space-y-3">
            <h2 id="retention-heading" className="text-lg font-semibold tracking-[-0.015em] text-ink">
              3. Audio Retention, Local Buffering &amp; Deletion
            </h2>
            <p>
              You choose how long recorded audio is retained in{" "}
              <Link href="/settings" className="font-medium text-accent underline underline-offset-2">
                Settings
              </Link>
              :
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <code>delete_after_processing</code> — audio files are purged immediately as soon as Pass 2 consolidation completes.
              </li>
              <li>
                <code>retain_7d</code> (default) — recorded audio remains available for timestamped playback citations for 7 days, then expires.
              </li>
              <li>
                <code>retain_30d</code> — recorded audio remains accessible for 30 days before scheduled deletion.
              </li>
              <li>
                <span className="font-medium text-ink">Offline Browser Buffer:</span> If your network disconnects mid-meeting, recent audio frames are held temporarily inside browser <code>IndexedDB</code> and flushed automatically upon reconnection — or wiped immediately if redacted.
              </li>
            </ul>
          </section>

          <section aria-labelledby="controls-heading" className="space-y-3">
            <h2 id="controls-heading" className="text-lg font-semibold tracking-[-0.015em] text-ink">
              4. In-Meeting Redaction &amp; Recording Notice
            </h2>
            <p>
              Clicking <span className="font-medium text-ink">Redact -2m</span> in any session deletes the previous 120 seconds of audio, transcript segments, and unedited AI notes from both the browser offline buffer and backend storage, while preserving notes you manually locked.
            </p>
            <p>
              Please ensure you comply with applicable local laws and let call participants know before recording or transcribing conversations.
            </p>
          </section>

          <section aria-labelledby="security-heading" className="space-y-3">
            <h2 id="security-heading" className="text-lg font-semibold tracking-[-0.015em] text-ink">
              5. Cookies, Security &amp; Diagnostics
            </h2>
            <p>
              All traffic runs over HTTPS/WSS. Authentication uses first-party{" "}
              <code>HttpOnly</code>, <code>Secure</code>, <code>SameSite=Lax</code> cookies and short-lived EdDSA JWTs. MeetNotes does not use advertising, cross-site tracking, or third-party marketing cookies. Diagnostic logs scrub email addresses, authorization bearer tokens, and query tokens before emission.
            </p>
          </section>

          <section aria-labelledby="contact-heading" className="space-y-3">
            <h2 id="contact-heading" className="text-lg font-semibold tracking-[-0.015em] text-ink">
              6. Your Rights &amp; Contact
            </h2>
            <p>
              You can export your sessions as Markdown or JSON, delete individual meetings at any time from your workspace, or request full account/data erasure by contacting{" "}
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="font-medium text-accent underline underline-offset-2"
              >
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>
        </div>
      </main>

      <footer className="border-t border-border bg-surface-elevated/50 py-8">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-ink-muted sm:px-6">
          <span>MeetNotes · Built for focused meetings</span>
          <div className="flex items-center gap-4">
            <Link href="/" className="hover:text-ink">
              Home
            </Link>
            <Link href="/meetings" className="hover:text-ink">
              Meetings
            </Link>
            <Link href="/login" className="hover:text-ink">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
