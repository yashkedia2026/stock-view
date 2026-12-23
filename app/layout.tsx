import "@fontsource-variable/inter";
import "./globals.css";
import "./open-interest.css";
import "./chart-tools.css";
import "./indicators.css";
import "./decay-history.css";
import "./premium.css";
import "./workspace.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "StockView | Indian market charts and watchlists",
  description:
    "Track stocks, futures and options across NSE, BSE and MCX with interactive candlestick charts and a watchlist that syncs across devices.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    // Browser extensions can add attributes to the document root before hydration.
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
