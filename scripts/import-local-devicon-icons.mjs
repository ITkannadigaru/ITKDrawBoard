import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

const source = process.argv[2];
if (!source) throw new Error("Usage: node scripts/import-local-devicon-icons.mjs <devicon/svg-icons folder>");

const root = resolve(source);
const packageRoot = dirname(root);
const metadata = JSON.parse(await readFile(join(packageRoot, "devicon.json"), "utf8"));
if (!Array.isArray(metadata)) throw new Error("The Devicon metadata is invalid.");
const byName = new Map(metadata.map((entry) => [entry.name, entry]));
const files = (await readdir(root, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith(".svg"))
  .map((entry) => entry.name).sort();
if (!files.length) throw new Error("No SVG icons found in the Devicon folder.");

const icons = [];
const artworkByTechnology = new Map();
for (const file of files) {
  const match = /^(.*)-(original|plain|line)(-wordmark)?\.svg$/.exec(file);
  const entry = match && byName.get(match[1]);
  if (!match || !entry || !Array.isArray(entry.altnames) || !Array.isArray(entry.tags) ||
      ![...entry.altnames, ...entry.tags].every((value) => typeof value === "string")) {
    throw new Error(`Missing or invalid Devicon metadata for ${file}.`);
  }
  const label = match[1].replace(/[-_]+/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
  const variant = `${match[2]}${match[3] ? " wordmark" : ""}`;
  const artwork = await readFile(join(root, file), "utf8");
  let variants = artworkByTechnology.get(match[1]);
  if (!variants) {
    variants = new Map();
    artworkByTechnology.set(match[1], variants);
  }
  const aliases = [match[1], ...entry.altnames, ...entry.tags, variant, "devicon"];
  const existing = variants.get(artwork);
  if (existing) {
    existing.aliases = [...new Set([...existing.aliases, ...aliases])];
    if (file.endsWith("-original.svg")) existing.path = file;
    continue;
  }
  const icon = {
    path: file,
    name: label,
    aliases,
  };
  variants.set(artwork, icon);
  icons.push(icon);
}

const target = resolve("public/local-devicon-icons");
await mkdir(join(target, "files"), { recursive: true });
for (const icon of icons) await copyFile(join(root, icon.path), join(target, "files", basename(icon.path)));
await copyFile(join(packageRoot, "LICENSE"), join(target, "LICENSE"));
await writeFile(join(target, "manifest.json"), JSON.stringify(icons));
console.log(`Imported ${icons.length} Devicon SVG icons into ${target}`);
