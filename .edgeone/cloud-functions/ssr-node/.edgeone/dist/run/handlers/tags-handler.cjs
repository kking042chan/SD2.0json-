"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/run/handlers/tags-handler.cts
var tags_handler_exports = {};
__export(tags_handler_exports, {
  isAnyTagStale: () => isAnyTagStale,
  markTagsAsStaleAndPurgeEdgeCache: () => markTagsAsStaleAndPurgeEdgeCache,
  purgeEdgeCache: () => purgeEdgeCache
});
module.exports = __toCommonJS(tags_handler_exports);

// package.json
var name = "@edgeone/opennextjs-pages";
var version = "0.2.9";

// src/run/handlers/tags-handler.cts
var import_request_context = require("./request-context.cjs");
var import_tag_manifest = require("./tag-manifest.cjs");
var purgeCacheUserAgent = `${name}@${version}`;
function isAnyTagStale(tags, timestamp) {
  return Promise.resolve(false);
}
function getCacheTagsFromTagOrTags(tagOrTags) {
  return (Array.isArray(tagOrTags) ? tagOrTags : [tagOrTags]).flatMap((tag) => tag.split(/,|%2c/gi)).filter(Boolean);
}
async function purgeEdgeCache(tagOrTags) {
  const tags = getCacheTagsFromTagOrTags(tagOrTags).map((tag) => {
    return tag.replace(/^_N_T_/, "").replace(/\/page|\/layout$/, "");
  });
  if (tags.length === 0) {
    return;
  }
  const paths = (0, import_tag_manifest.expandTagsToPaths)(tags);
  if (paths.length === 0) {
    return;
  }
  const requestContext = (0, import_request_context.getRequestContext)();
  const host = requestContext?.host || process.env.SITE_HOST;
  if (!host) {
    (0, import_request_context.getLogger)().error(`[NextRuntime] Cannot purge: no host available (request context or SITE_HOST env)`);
    return;
  }
  const fullUrls = paths.map((p) => {
    const normalizedPath = p.startsWith("/") ? p : `/${p}`;
    return `https://${host}${normalizedPath}`;
  });
  (0, import_request_context.getLogger)().debug(`[NextRuntime] Purging CDN cache for tags [${tags.join(", ")}] \u2192 urls [${fullUrls.join(", ")}]`);
  const purgeEndpoint = process.env.IS_MAINLAND === "true" ? "https://pages-api.cloud.tencent.com/eo/pages/hook/eo_purge" : "https://pages-api.edgeone.ai/eo/pages/hook/eo_purge?site=intl";
  const token = process.env.PURGE_TOKEN;
  try {
    const requestBody = {
      RequestId: `purge-${Date.now()}`,
      Token: token,
      paths: fullUrls
    };
    const res = await fetch(purgeEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody)
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      (0, import_request_context.getLogger)().error(`[NextRuntime] Purge API returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
      return;
    }
    if (data?.error) {
      (0, import_request_context.getLogger)().error(`[NextRuntime] Purge API error: ${JSON.stringify(data.error)}`);
    }
  } catch (error) {
    (0, import_request_context.getLogger)().withError(error).error(`[NextRuntime] Purging CDN cache for [${fullUrls.join(",")}] failed`);
  }
}
async function doRevalidateTagAndPurgeEdgeCache(tags) {
  (0, import_request_context.getLogger)().withFields({ tags }).debug("doRevalidateTagAndPurgeEdgeCache");
  if (tags.length === 0) {
    return;
  }
  const tagManifest = {
    revalidatedAt: Date.now()
  };
  await purgeEdgeCache(tags);
}
function markTagsAsStaleAndPurgeEdgeCache(tagOrTags) {
  const tags = getCacheTagsFromTagOrTags(tagOrTags);
  const revalidateTagPromise = doRevalidateTagAndPurgeEdgeCache(tags);
  const requestContext = (0, import_request_context.getRequestContext)();
  if (requestContext) {
    requestContext.trackBackgroundWork(revalidateTagPromise);
  }
  return revalidateTagPromise;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  isAnyTagStale,
  markTagsAsStaleAndPurgeEdgeCache,
  purgeEdgeCache
});
