import fs from "node:fs/promises";
import path from "node:path";

// Run after `npm run build`. The optional arguments are the client directory and output file.
const client = path.resolve(process.argv[2] ?? "dist/client");
const output = path.resolve(process.argv[3] ?? "Cocoa Atlanta.html");
let html = await fs.readFile(path.join(client, "index.html"), "utf8");
const mime = { js: "text/javascript", css: "text/css", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };
const dataUrl = (bytes, type) => `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
const asset = async (url) => {
  const filename = path.join(client, url.replace(/^\//, ""));
  return dataUrl(await fs.readFile(filename), mime[path.extname(filename).slice(1)] ?? "application/octet-stream");
};
const jsCache = new Map();
async function inlineModule(url) {
  if (jsCache.has(url)) return jsCache.get(url);
  let code = await fs.readFile(path.join(client, url.replace(/^\//, "")), "utf8");
  const imports = [...new Set(code.match(/\.\/[\w.-]+\.js/g) ?? [])];
  for (const specifier of imports) {
    const dependency = path.posix.join(path.posix.dirname(url), specifier);
    const embedded = dataUrl(await inlineModule(dependency), "text/javascript");
    code = code.split(specifier).join(embedded);
  }
  // A file opened directly has no server API. Match the default empty map pins.
  code = code.split("/api/map-pins.json").join(dataUrl(JSON.stringify({ pins: [], pending: 0 }), "application/json"));
  jsCache.set(url, code);
  return code;
}
async function replaceAsync(input, regex, fn) {
  const matches = [...input.matchAll(regex)];
  const values = await Promise.all(matches.map(m => fn(...m)));
  let result = "", offset = 0;
  matches.forEach((m, i) => {
    result += input.slice(offset, m.index) + values[i];
    offset = m.index + m[0].length;
  });
  return result + input.slice(offset);
}
html = await replaceAsync(html, /<script\b[^>]*\bsrc="(\/_astro\/[^"]+)"[^>]*>\s*<\/script>/g,
  async (_, url) => `<script type="module">${(await inlineModule(url)).replace(/<\/script/gi, "<\\/script")}</script>`);
html = await replaceAsync(html, /<link\b[^>]*rel="stylesheet"[^>]*href="(\/_astro\/[^"]+)"[^>]*>/g,
  async (_, url) => `<style>${await fs.readFile(path.join(client, url.slice(1)), "utf8")}</style>`);
const fontCssUrl = "https://fonts.googleapis.com/css2?family=Cherry+Bomb+One&family=Fredoka:wght@300..700&display=swap";
const fontResponse = await fetch(fontCssUrl, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" } });
if (!fontResponse.ok) throw new Error("Could not download Cocoa fonts");
let fontCss = await fontResponse.text();
fontCss = await replaceAsync(fontCss, /url\((https:\/\/[^)]+)\)/g, async (_, url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download font: ${url}`);
  return `url("${dataUrl(await response.arrayBuffer(), "font/woff2")}")`;
});
html = html.replace(/<link\b[^>]*href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*>/, `<style>${fontCss}</style>`);
html = html.replace(/<link\b[^>]*rel="preconnect"[^>]*>/g, "");
const urls = [...new Set(html.match(/\/_astro\/[\w.-]+\.(?:webp|avif|png|jpe?g|svg)/g) ?? [])];
for (const url of urls) html = html.split(url).join(await asset(url));
if (html.includes('href="/favicon.svg"')) {
  html = html.replace('href="/favicon.svg"', `href="${await asset("/favicon.svg")}"`);
}
await fs.writeFile(output, html);
console.log(`Wrote ${output} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
