import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#111315",
          borderRadius: 40,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
          }}
        >
          <div
            style={{
              width: 18,
              height: 48,
              borderRadius: 9,
              backgroundColor: "#ffffff",
            }}
          />
          <div
            style={{
              width: 18,
              height: 96,
              borderRadius: 9,
              backgroundColor: "#ffffff",
            }}
          />
          <div
            style={{
              width: 18,
              height: 68,
              borderRadius: 9,
              backgroundColor: "#ffffff",
            }}
          />
          <div
            style={{
              width: 18,
              height: 36,
              borderRadius: 9,
              backgroundColor: "#ffffff",
            }}
          />
        </div>
      </div>
    ),
    size
  );
}
