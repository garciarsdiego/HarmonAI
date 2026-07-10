import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "@/components/system/ServiceWorkerRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: "HarmonAI",
  description: "A direct workspace for harmony, voice leading, notation, playback, and musical suggestions.",
  applicationName: "HarmonAI",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7f6f3",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
