import type { Metadata } from "next";

import { getCharacter } from "../character";
import "./globals.css";

// Every page is rendered per request: the character, and her language for
// `lang`, are read at the first one, not baked in at build.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "okaeri",
  description: "An AI companion who remembers yesterday.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang={getCharacter().language}>
      <body
        className="bg-stone-50"
        style={{
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        }}
      >
        {children}
      </body>
    </html>
  );
}
