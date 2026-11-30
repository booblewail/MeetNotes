import { ImageResponse } from "next/og";

export const alt = "MeetNotes — Live AI Meeting Workspace";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          backgroundColor: "#0d0e10",
          backgroundImage:
            "radial-gradient(circle at 85% 15%, rgba(10, 102, 255, 0.28), transparent 52%)",
          color: "#f3f4f6",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              backgroundColor: "#f3f4f6",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
            }}
          >
            <div
              style={{
                width: 6,
                height: 16,
                borderRadius: 3,
                backgroundColor: "#111315",
              }}
            />
            <div
              style={{
                width: 6,
                height: 32,
                borderRadius: 3,
                backgroundColor: "#111315",
              }}
            />
            <div
              style={{
                width: 6,
                height: 22,
                borderRadius: 3,
                backgroundColor: "#111315",
              }}
            />
            <div
              style={{
                width: 6,
                height: 12,
                borderRadius: 3,
                backgroundColor: "#111315",
              }}
            />
          </div>
          <div
            style={{
              fontSize: 32,
              fontWeight: 700,
              letterSpacing: "-0.02em",
              color: "#ffffff",
            }}
          >
            MeetNotes
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 20,
            maxWidth: 940,
          }}
        >
          <div
            style={{
              fontSize: 56,
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: "-0.03em",
              color: "#ffffff",
            }}
          >
            Meeting notes that write themselves — while keeping you in control.
          </div>
          <div
            style={{
              fontSize: 24,
              lineHeight: 1.4,
              color: "#98a0ad",
            }}
          >
            Real-time diarized transcription, human-locked edits, and hybrid
            semantic search with zero calendar bots.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
        >
          {["Mic + Tab Audio", "Human-Locked Notes", "One-Click Redact"].map(
            (label) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "10px 20px",
                  borderRadius: 999,
                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  fontSize: 18,
                  fontWeight: 600,
                  color: "#e5e7eb",
                }}
              >
                {label}
              </div>
            )
          )}
        </div>
      </div>
    ),
    size
  );
}
