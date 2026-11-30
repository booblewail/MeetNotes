export interface SentryDsnInfo {
  endpoint: string;
  publicKey: string;
}

export interface MonitoringErrorContext {
  source?: string;
  digest?: string;
  route?: string;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const QUERY_TOKEN_RE = /([?&]token=)[^&\s"']+/gi;

export function scrubSensitiveText(input: string): string {
  if (!input) return "";
  return input
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(BEARER_RE, "Bearer [redacted-token]")
    .replace(QUERY_TOKEN_RE, "$1[redacted]");
}

export function parseSentryDsn(dsn: string | undefined): SentryDsnInfo | null {
  const trimmed = (dsn || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const publicKey = decodeURIComponent(parsed.username || "").trim();
    if (!publicKey || !parsed.host) return null;
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length === 0) return null;
    const projectId = segments[segments.length - 1];
    if (!/^[0-9A-Za-z_-]+$/.test(projectId)) return null;
    const prefix = segments.length > 1 ? `/${segments.slice(0, -1).join("/")}` : "";
    return {
      endpoint: `${parsed.protocol}//${parsed.host}${prefix}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export interface SentryEnvelopePayload {
  message: string;
  name?: string;
  stack?: string;
  route?: string;
  source?: string;
  digest?: string;
  environment?: string;
  release?: string;
}

function stripQueryFromRoute(route?: string): string | undefined {
  if (!route) return undefined;
  const qIndex = route.indexOf("?");
  const bare = qIndex >= 0 ? route.slice(0, qIndex) : route;
  return scrubSensitiveText(bare);
}

export function buildSentryEnvelope(
  dsnInfo: SentryDsnInfo,
  payload: SentryEnvelopePayload
): string {
  const eventId =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(16).padStart(12, "0")}00000000000000000000`.slice(0, 32);

  const sentAt = new Date().toISOString();
  const scrubbedMessage = scrubSensitiveText(payload.message || "Unknown error");
  const scrubbedStack = payload.stack ? scrubSensitiveText(payload.stack) : undefined;
  const scrubbedRoute = stripQueryFromRoute(payload.route);

  const envelopeHeader = {
    event_id: eventId,
    sent_at: sentAt,
    sdk: { name: "meetnotes.web", version: "0.2.0" },
    auth_key: dsnInfo.publicKey,
  };

  const itemHeader = {
    type: "event",
  };

  const eventBody: Record<string, unknown> = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: payload.environment || "production",
    release: payload.release || "meetnotes-web@0.2.0",
    message: scrubbedMessage,
    tags: {
      ...(payload.source ? { source: payload.source } : {}),
      ...(payload.digest ? { digest: payload.digest } : {}),
      ...(scrubbedRoute ? { route: scrubbedRoute } : {}),
    },
    exception: {
      values: [
        {
          type: payload.name || "Error",
          value: scrubbedMessage,
          ...(scrubbedStack
            ? {
                stacktrace: {
                  frames: scrubbedStack
                    .split("\n")
                    .slice(0, 12)
                    .map((line) => ({ function: line.trim() })),
                },
              }
            : {}),
        },
      ],
    },
    request: scrubbedRoute ? { url: scrubbedRoute } : undefined,
  };

  return `${JSON.stringify(envelopeHeader)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(eventBody)}`;
}

export function reportError(
  error: unknown,
  context: MonitoringErrorContext = {}
): void {
  const errObj = error instanceof Error ? error : null;
  const rawMessage = errObj
    ? errObj.message
    : typeof error === "string"
    ? error
    : "Unexpected application error";
  const scrubbedMessage = scrubSensitiveText(rawMessage);
  const scrubbedStack = errObj?.stack ? scrubSensitiveText(errObj.stack) : undefined;
  const route =
    context.route ??
    (typeof window !== "undefined" ? window.location.pathname : undefined);
  const scrubbedRoute = stripQueryFromRoute(route);

  console.error("[MeetNotes Monitoring]", {
    source: context.source || "client",
    route: scrubbedRoute,
    digest: context.digest,
    message: scrubbedMessage,
  });

  if (typeof fetch !== "function") return;
  const dsnInfo = parseSentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);
  if (!dsnInfo) return;

  try {
    const body = buildSentryEnvelope(dsnInfo, {
      name: errObj?.name || "Error",
      message: scrubbedMessage,
      stack: scrubbedStack,
      route: scrubbedRoute,
      source: context.source,
      digest: context.digest,
      environment: process.env.NODE_ENV || "production",
    });
    const url = `${dsnInfo.endpoint}?sentry_key=${encodeURIComponent(
      dsnInfo.publicKey
    )}&sentry_version=7`;
    void fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body,
      keepalive: true,
    }).catch(() => {
      // Never cascade monitoring errors into UX
    });
  } catch {
    // Ignore envelope errors
  }
}
