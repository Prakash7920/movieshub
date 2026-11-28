import type { Metadata } from "next";
import "./globals.css";
import { LanguageProvider } from "@/components/providers/language-provider";
import { PlatformShell } from "@/components/layout/platform-shell";

export const metadata: Metadata = {
  title: "NexaFilm — Watch. Create. Connect.",
  description: "Discover creators, explore ideas, and share your own videos on NexaFilm.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LanguageProvider>
          <PlatformShell>{children}</PlatformShell>
        </LanguageProvider>
      </body>
    </html>
  );
}
