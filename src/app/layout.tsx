import type { Metadata } from "next";
import "./globals.css";

// Pages name themselves ("Your trees · MinionAI Christmas Tree"); tree pages set an absolute title.
export const metadata: Metadata = {
  title: { default: "MinionAI Christmas Tree", template: "%s · MinionAI Christmas Tree" },
  description: "Make a Christmas tree of photos for someone you love, and send them the link.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className="antialiased"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
