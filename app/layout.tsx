import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import QuoteTicker from "@/components/QuoteTicker";
import CoachChat from "@/components/CoachChat";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "成长教练",
  description: "个人成长教练：记录、反思、反馈",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <nav className="border-b bg-white sticky top-0 z-10">
          <div className="px-6 py-3 flex items-center justify-between gap-4">
            <Link href="/" className="font-bold text-lg text-gray-900 whitespace-nowrap">🏠 成长教练</Link>
            <QuoteTicker />
            <div className="flex gap-4 text-sm text-gray-600 whitespace-nowrap">
              <Link href="/morning" className="hover:text-black">☀️ 晨间规划</Link>
              <Link href="/evening" className="hover:text-black">🌙 晚间自省</Link>
              <Link href="/goals" className="hover:text-black">🎯 目标管理</Link>
              <Link href="/profile" className="hover:text-black">👤 长期画像</Link>
              <CoachChat />
            </div>
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}
