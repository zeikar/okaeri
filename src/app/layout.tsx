import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="ko">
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
