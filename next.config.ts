import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 限制 Turbopack 内存上限，防止内存泄漏导致系统卡死（单位：MB）
  // @ts-expect-error -- Turbopack 专属配置，NextConfig 类型定义未包含
  turbopackMemoryLimit: 4096,
  // 禁用 dev 模式的文件系统缓存，避免缓存污染引发无限编译
  turbopackFileSystemCacheForDev: false,
};

export default nextConfig;
