import type { NextConfig } from "next";

// 舊 Personal OS 的 mock／readiness 頁先收起來，一律導回營運工作台。
// 頁面程式碼留在 repo 裡，拿掉這裡的規則就能恢復。/work 是 DB 實體資料，保留。
const RETIRED_ROUTE_PREFIXES = [
  "/dashboard",
  "/ai-input",
  "/inbox",
  "/agents",
  "/research",
  "/workflow",
  "/self",
  "/chamber",
  "/life",
  "/finance",
  "/settings",
  "/admin",
];

const OPERATING_LANDING = "/company/operating";

const nextConfig: NextConfig = {
  experimental: {
    webpackBuildWorker: true,
    webpackMemoryOptimizations: true,
    // 生成的 v5 工作台（runtime.js ≈2.4MB）讓正式 build 在 Vercel 撞到記憶體上限（2026-12-06 第 18 輪 OOM）。
    // 依可用記憶體決定平行工作數，並把平行數壓在 1（2 在 Vercel 仍 OOM，1 通過），換取穩定，build 會慢一點。
    memoryBasedWorkersCount: true,
    cpus: 1,
  },
  async redirects() {
    return [
      // `/prefix/:path*` 同時涵蓋 `/prefix` 本身與所有子路徑。
      ...RETIRED_ROUTE_PREFIXES.map((prefix) => ({
        source: `${prefix}/:path*`,
        destination: OPERATING_LANDING,
        permanent: false,
      })),
      // 只收 `/company` 本身；`/company/operating` 必須照常運作。
      { source: "/company", destination: OPERATING_LANDING, permanent: false },
    ];
  },
};

export default nextConfig;
