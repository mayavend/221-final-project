import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { DexcomProvider } from "@/components/dexcom-provider";
import { EntriesProvider } from "@/components/entries-provider";
import { SupportEpisodesProvider } from "@/components/support-episodes-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Diabetes Tracker",
  description: "Import Dexcom Clarity readings, track meals and exercise, and review your glucose history.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full text-slate-900">
        <EntriesProvider>
          <DexcomProvider>
            <SupportEpisodesProvider>
              <div className="app-shell mx-auto min-h-full w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
                <AppNav />
                <main>{children}</main>
              </div>
            </SupportEpisodesProvider>
          </DexcomProvider>
        </EntriesProvider>
      </body>
    </html>
  );
}
