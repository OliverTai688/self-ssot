import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    template: "%s | Personal OS",
    default: "Personal OS",
  },
  description: "圓展營運工作台與工作專案。",
};

import { ThemeProvider } from "@/components/theme-provider";
import { CompanyThemeProvider } from "@/lib/theme/company-theme-context";
import { TooltipProvider } from "@/components/ui/tooltip";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <head>
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme')||'system';if(t==='system')t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.classList.remove('light','dark');document.documentElement.classList.add(t);var c=localStorage.getItem('company-theme-v2');if(['glow','white','orange','black','brand'].indexOf(c)<0)c='glow';document.documentElement.setAttribute('data-company-theme',c);}catch(e){}})();`,
          }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen bg-background text-foreground`}
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <CompanyThemeProvider>
            <TooltipProvider>{children}</TooltipProvider>
          </CompanyThemeProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
