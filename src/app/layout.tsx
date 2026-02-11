import '@/lib/polyfills';
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LIGHTMAN Display",
  description: "LIGHTMAN App01 - Display Application Framework",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
      </head>
      <body className="bg-black text-white antialiased">
        {children}
      </body>
    </html>
  );
}
