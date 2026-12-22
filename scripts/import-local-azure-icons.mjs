import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const source = process.argv[2];
if (!source) {
  throw new Error("Usage: node scripts/import-local-azure-icons.mjs <Azure icon package folder>");
}

const root = join(resolve(source), "Icons");
const target = resolve("public/local-azure-icons");
const aliases = {
  "Kubernetes Services": ["AKS", "Azure Kubernetes Service", "Kubernetes"],
  "Container Registries": ["ACR", "Azure Container Registry", "container registry"],
  "Virtual Machine": ["VM", "virtual machines"],
};

async function* files(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".svg")) yield path;
  }
}

const icons = [];
for await (const path of files(root)) {
  const sourcePath = relative(root, path).split(sep).join("/");
  const name = basename(path).replace(/\.svg$/i, "")
    .replace(/^\d+\s*-icon-(?:service|category)-/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!name) throw new Error(`Azure icon has no name: ${sourcePath}`);
  const destination = join(target, "files", sourcePath);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(path, destination);
  icons.push({
    path: sourcePath,
    name,
    aliases: ["Azure", ...sourcePath.split("/").slice(0, -1), ...(aliases[name] ?? [])],
  });
}
if (!icons.length) throw new Error("No SVG icons found in the Azure package.");
icons.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
await mkdir(target, { recursive: true });
await writeFile(join(target, "manifest.json"), JSON.stringify(icons));
console.log(`Imported ${icons.length} Azure SVG icons locally into ${target}`);
