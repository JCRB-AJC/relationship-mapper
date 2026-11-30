import type { Metadata } from "next";
import SessionProvider from "@/components/SessionProvider";
import Navbar from "@/components/Navbar";
import MainWrapper from "@/components/MainWrapper";
import EnvironmentBanner from "@/components/EnvironmentBanner";
import "./globals.css";

// Set only on staging. Prefixing the tab title lets someone with both sites
// open tell them apart from the tab strip, without reading the page.
const environmentName = process.env.NEXT_PUBLIC_ENVIRONMENT_NAME?.trim();

export const metadata: Metadata = {
  title: environmentName
    ? `[${environmentName.toUpperCase()}] JCRB Relationship Map`
    : "JCRB Relationship Map",
  description: "Community relationship mapping tool",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      {/* data-env-banner drives --env-banner-height in globals.css, which the
          landing page's fixed nav uses to sit below the banner instead of on
          top of it. */}
      <body suppressHydrationWarning data-env-banner={environmentName ? "" : undefined}>
        <SessionProvider>
          <EnvironmentBanner />
          <Navbar />
          <MainWrapper>{children}</MainWrapper>
        </SessionProvider>
      </body>
    </html>
  );
}
