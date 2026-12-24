import type { Metadata } from "next";
import { WebAnalytics } from "@/components/web-analytics";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.chillnoteai.com"),
  title: "ChillScript | Transcribe Videos & Podcasts. Turn Ideas into Scripts.",
  description:
    "Save TikToks, Instagram Reels, YouTube videos, and podcasts in one tap. Get clean searchable transcripts, follow favorite channels, chat with Chillo, and record with a built-in teleprompter.",
  openGraph: {
    type: "website",
    url: "/",
    title: "ChillScript | Transcribe Videos & Podcasts. Turn Ideas into Scripts.",
    description:
      "Turn videos, podcasts, and voice notes into your searchable creator knowledge library and camera-ready scripts on iOS and Android.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "ChillScript creator studio" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ChillScript | Transcribe Videos & Podcasts. Turn Ideas into Scripts.",
    description:
      "Turn videos, podcasts, and voice notes into your searchable creator knowledge library and camera-ready scripts on iOS and Android.",
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <WebAnalytics />
      </body>
    </html>
  );
}
