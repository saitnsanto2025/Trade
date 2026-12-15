import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Trade Desk",
  description: "Signals, validation progress and position sizing across Deriv, US stocks, NSE and crypto.",
  applicationName: "Trade Desk",
  appleWebApp: { capable: true, title: "Trade Desk", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0e1726",
  // Draw under the notch and home bar when installed; padding uses safe-area insets.
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
