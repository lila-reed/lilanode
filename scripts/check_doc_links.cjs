#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(process.argv[2] ?? process.cwd());
const EXCLUDED_DIRECTORIES = new Set([".git", "node_modules", ".bin"]);
const EXCLUDED_PATHS = new Set(process.argv.slice(3).map(value => path.normalize(value)));
const MARKDOWN_LINK_PATTERN = /!?\[[^\]]*\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+[^)]*)?\)/g;

/**
 * Recursively collect Markdown documents while skipping generated and dependency trees.
 * @param {string} directory Directory to inspect.
 * @returns {string[]} Absolute paths of Markdown documents.
 */
function collectMarkdownFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory() && EXCLUDED_PATHS.has(path.relative(ROOT, fullPath))) continue;
    if (entry.isDirectory()) files.push(...collectMarkdownFiles(fullPath));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) files.push(fullPath);
  }
  return files;
}

/**
 * Hide fenced and inline code so path examples are not interpreted as links.
 * @param {string} content Markdown source.
 * @returns {string} Source with code content blanked while preserving line offsets.
 */
function hideCode(content) {
  const withoutFences = content.replace(/^\s*(```+|~~~+).*\n[\s\S]*?^\s*\1\s*$/gm, match =>
    match.replace(/[^\n]/g, " "));
  return withoutFences.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, match => match.replace(/[^\n]/g, " "));
}

/**
 * Resolve and check local Markdown links.
 * @param {string} markdownFile Absolute path of the Markdown document.
 * @param {string} content Document content.
 * @returns {string[]} Link errors for this document.
 */
function checkLinks(markdownFile, content) {
  const errors = [];
  const visible = hideCode(content);
  for (const match of visible.matchAll(MARKDOWN_LINK_PATTERN)) {
    const token = match[1];
    const destination = token.startsWith("<") ? token.slice(1, -1) : token;
    if (!destination || destination.startsWith("#") || destination.startsWith("/") ||
        destination.startsWith("\\") || /^[a-z][a-z\d+.-]*:/i.test(destination) || destination.startsWith("//")) {
      continue;
    }
    const pathname = destination.split(/[?#]/, 1)[0];
    if (!pathname) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      errors.push(`${path.relative(ROOT, markdownFile)}:${content.slice(0, match.index).split("\n").length}: invalid encoded link ${destination}`);
      continue;
    }
    const target = path.resolve(path.dirname(markdownFile), decoded);
    if (!fs.existsSync(target)) {
      const line = content.slice(0, match.index).split("\n").length;
      errors.push(`${path.relative(ROOT, markdownFile)}:${line}: missing ${destination}`);
    }
  }
  return errors;
}

const errors = collectMarkdownFiles(ROOT).flatMap(file => checkLinks(file, fs.readFileSync(file, "utf8")));
if (errors.length) {
  process.stderr.write(`${errors.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Document links are valid.\n");
}
