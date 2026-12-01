import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Welcome from "./welcome";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "记忆森林", template: "%s · 记忆森林" },
  description: "记录一段回忆，在森林里种下一棵树。",
};

export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        {children}
        <Welcome />
      </body>
    </html>
  );
}
