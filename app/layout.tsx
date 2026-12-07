
import type { Metadata } from "next";
import { Geist, Geist_Mono, Fraunces, Inter } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  display: "swap",
});

const interBody = Inter({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const SITE_NAME = "Zaplo AI";

const SITE_DESCRIPTION =
  "Zaplo AI is your personal AI assistant for writing, learning, coding, research, brainstorming, and everyday productivity.";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://getcustos.vercel.app"
  ),

  title: {
    default: "Zaplo AI — Your Personal AI Assistant",
    template: "%s | Zaplo AI",
  },

  description: SITE_DESCRIPTION,

  applicationName: SITE_NAME,

  keywords: [
    "Custos AI",
    "AI assistant",
    "personal AI assistant",
    "AI chatbot",
    "AI productivity assistant",
    "AI writing assistant",
    "AI coding assistant",
    "AI research assistant",
    "AI learning assistant",
    "intelligent assistant",
  ],

  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,

  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },

  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: "Zaplo AI — Your Personal AI Assistant",
    description: SITE_DESCRIPTION,
  },

  twitter: {
    card: "summary_large_image",
    title: "Zaplo AI — Your Personal AI Assistant",
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} ${interBody.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
      </body>
    </html>
  );
}
