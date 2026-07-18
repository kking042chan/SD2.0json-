"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/run/handlers/tag-manifest.cts
var tag_manifest_exports = {};
__export(tag_manifest_exports, {
  expandTagsToPaths: () => expandTagsToPaths
});
module.exports = __toCommonJS(tag_manifest_exports);
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));
var cachedManifest = null;
function loadManifest() {
  if (cachedManifest) {
    return cachedManifest;
  }
  const emptyManifest = { version: 1, tags: {} };
  const candidates = [
    path.resolve(process.cwd(), "tag-manifest.json"),
    path.resolve(__dirname, "..", "..", "tag-manifest.json"),
    // Walk up from __dirname to find tag-manifest.json in SCF bundle root
    ...findAncestorPaths(__dirname, "tag-manifest.json")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const content = fs.readFileSync(candidate, "utf-8");
        cachedManifest = JSON.parse(content);
        return cachedManifest;
      } catch {
      }
    }
  }
  cachedManifest = emptyManifest;
  return cachedManifest;
}
function findAncestorPaths(startDir, filename) {
  const paths = [];
  let dir = startDir;
  for (let i = 0; i < 10; i++) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
    paths.push(path.join(dir, filename));
  }
  return paths;
}
function expandTagsToPaths(tags) {
  const manifest = loadManifest();
  const paths = /* @__PURE__ */ new Set();
  for (const tag of tags) {
    if (manifest.tags[tag]) {
      for (const p of manifest.tags[tag]) {
        paths.add(p);
      }
    } else {
      paths.add(tag);
    }
  }
  return Array.from(paths);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  expandTagsToPaths
});
