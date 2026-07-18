
      var require = await (async () => {
        var { createRequire } = await import("node:module");
        return createRequire(import.meta.url);
      })();
    
import "../esm-chunks/chunk-6BT4RYQJ.js";

// src/build/tag-manifest.ts
import * as fs from "fs";
import * as path from "path";
function generateTagManifest(prerenderManifest, publishDir) {
  const tags = {};
  if (!prerenderManifest?.routes) {
    return { version: 1, tags };
  }
  const routes = prerenderManifest.routes;
  for (const [routePath, routeConfig] of Object.entries(routes)) {
    if (typeof routeConfig.initialRevalidateSeconds !== "number") {
      continue;
    }
    const cacheTags = getCacheTagsForRoute(routePath, routeConfig, publishDir);
    if (!cacheTags) {
      continue;
    }
    const tagList = cacheTags.split(",").map((tag) => tag.trim().replace(/^_N_T_/, "")).filter((tag) => tag.length > 0);
    for (const tag of tagList) {
      if (!tags[tag]) {
        tags[tag] = [];
      }
      if (!tags[tag].includes(routePath)) {
        tags[tag].push(routePath);
      }
    }
  }
  return { version: 1, tags };
}
function getCacheTagsForRoute(routePath, routeConfig, publishDir) {
  const metaFileName = routePath === "/" ? "index.meta" : `${routePath.slice(1)}.meta`;
  const metaFilePath = path.join(publishDir, "server", "app", metaFileName);
  if (fs.existsSync(metaFilePath)) {
    try {
      const metaContent = fs.readFileSync(metaFilePath, "utf-8");
      const meta = JSON.parse(metaContent);
      const tags = meta?.headers?.["x-next-cache-tags"];
      if (tags) {
        return tags;
      }
    } catch (err) {
      console.warn(`[opennext] Warning: Failed to parse ${metaFilePath}: ${err}`);
    }
  }
  return routeConfig.initialHeaders?.["x-next-cache-tags"] ?? null;
}
export {
  generateTagManifest
};
