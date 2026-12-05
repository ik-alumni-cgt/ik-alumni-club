import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const nextConfig: NextConfig = {
  /* config options here */
  transpilePackages: ["@workspace/ui"],
  images: {
    // Vercel の画像最適化（_next/image）の無料枠超過で 402 になるためバイパス。
    // 画像実体は Cloudflare R2（egress 無料）から原寸配信。軽量化は別タスクで対応（Notion タスク #59）。
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
      // Cloudflare R2
      {
        protocol: 'https',
        hostname: 'pub-35b06e5298d94e1aad043322bc8b2496.r2.dev',
      },
    ],
  },
  // 紙のチケット(PDF)の日本語フォントを、サーバーレスの実行環境に同梱する(実行時に、ファイルとして読むため)
  outputFileTracingIncludes: {
    "/**/ticket-admin/**": ["./lib/ticket/paper-ticket/fonts/**"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '100mb', // Server Actionsのボディサイズ制限
    },
    middlewareClientMaxBodySize: '100mb', // Middlewareのリクエストボディ制限
  },
  async headers() {
    // イベント当日限りの投票ページは検索結果に出さない（meta robots と二重で指定）
    return [
      {
        source: "/:locale(ja|en)?/feature/event-vote/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/api/vote",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
  async redirects() {
    return [
      // チケットのサブドメイン(ticket.)のトップは、申込の入口へ
      { source: "/", has: [{ type: "host" as const, value: "ticket\\..+" }], destination: "/ticket", permanent: false },
      // 旧サービス名 Cheerly は YOURFLAG に統合。配布済み資料・QRコード（/cheerly）を維持。
      {
        source: '/cheerly',
        destination: '/yourflag',
        permanent: true,
      },
    ];
  },
};

const withNextIntl = createNextIntlPlugin('./app/web/i18n/request.ts');
export default withNextIntl(nextConfig);