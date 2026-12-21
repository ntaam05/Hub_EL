/////Không sửa//////Không sửa//////Không sửa//////////Không sửa//////////Không sửa/////

import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";
import React from "react";
import { QueryProvider } from "@/providers/query-provider";
import { SessionProvider } from "next-auth/react";
import { ThemeProvider } from "@/providers/theme-provider";
import { GlobalAchievementToast } from "@/components/features/achievements/achievement-toast";
import { GlobalNotification } from "@/components/global-notification";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});


// Khởi tạo font mới
const inter = Inter({
  variable: "--font-inter", 
  subsets: ["latin", "vietnamese"],
});

export const metadata: Metadata = {
  title: "Hub-EL — Nền tảng học tập trực tuyến AI",
  description: "Nền tảng học tập trực tuyến tương tác với AI Quiz, Phân tích học tập thích ứng, Wiki Tri Thức và Luyện phát âm AI.",
};

// export default function RootLayout({
//   children,
// }: Readonly<{
//   children: React.ReactNode;
// }>) {
//   return (
//     <html
//       lang="en"
//       className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
//     >
//       <body className="min-h-full flex flex-col">{children}</body>
//     </html>
//   );
// }

export default function RootLayout({children,}:{children: React.ReactNode;}) {
  return (

    <html lang="vi" className={inter.variable} suppressHydrationWarning>
      <body className="font-sans text-slate-800 pb-24 md:pb-0 flex flex-col min-h-screen">
        <SessionProvider>
          <QueryProvider>
            <ThemeProvider>
              {children}
            </ThemeProvider>
          </QueryProvider>
          <GlobalAchievementToast />
          <GlobalNotification />
        </SessionProvider>
      </body>
    </html>
  );
}