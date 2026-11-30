import type { Metadata, Viewport } from "next";
import { MonitoringInit } from "@/components/MonitoringInit";
import "./globals.css";

const appUrl =
  process.env.NEXT_PUBLIC_APP_URL || "https://frontend-mu-ecru-78.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "MeetNotes — Live AI Meeting Workspace",
    template: "%s · MeetNotes",
  },
  applicationName: "MeetNotes",
  description:
    "Real-time diarized transcription, mic and browser tab audio capture, human-locked notes, one-click redaction, and hybrid semantic search.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "32x32" },
    ],
    apple: "/apple-icon",
  },
  openGraph: {
    type: "website",
    siteName: "MeetNotes",
    title: "MeetNotes — Live AI Meeting Workspace",
    description:
      "Real-time diarized transcription, mic and browser tab audio capture, human-locked notes, and instant hybrid recall.",
  },
  twitter: {
    card: "summary_large_image",
    title: "MeetNotes — Live AI Meeting Workspace",
    description:
      "Real-time diarized transcription, mic and browser tab audio capture, human-locked notes, and instant hybrid recall.",
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <MonitoringInit />
        {children}
      </body>
    </html>
  );
}
