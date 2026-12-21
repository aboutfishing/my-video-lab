import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "my-video-lab",
  description: "동영상 업로드·변환·재생 내부 테스트",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
