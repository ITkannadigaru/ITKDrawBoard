import { loadLocalIconManifest } from "./localIconManifest";

type LocalSvgIcon = {
  path: string;
  name: string;
  aliases: string[];
};

function isLocalSvgIcon(value: unknown): value is LocalSvgIcon {
  if (typeof value !== "object" || value === null) return false;
  if (!("path" in value) || typeof value.path !== "string" ||
      !value.path.endsWith(".svg") || value.path.startsWith("/") ||
      value.path.split("/").some((part) => !part || part === "." || part === "..")) return false;
  return "name" in value && typeof value.name === "string" && value.name.length > 0 &&
    "aliases" in value && Array.isArray(value.aliases) &&
    value.aliases.every((alias: unknown) => typeof alias === "string");
}

export async function loadLocalSvgIcons(baseUrl: string, provider: "AWS" | "Azure" | "Devicon") {
  const root = `${baseUrl}local-${provider.toLowerCase()}-icons/`;
  const manifest = await loadLocalIconManifest(`${root}manifest.json`, provider);
  if (!manifest.found) return [];
  const data = manifest.data;
  if (!Array.isArray(data) || !data.every(isLocalSvgIcon)) {
    throw new Error(`The local ${provider} icon manifest is invalid. Import the package again.`);
  }
  const unique = new Map<string, LocalSvgIcon>();
  for (const icon of data) {
    const key = provider === "Devicon"
      ? icon.path
      : icon.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const existing = unique.get(key);
    if (existing) {
      existing.aliases = [...new Set([...existing.aliases, ...icon.aliases])];
    } else {
      unique.set(key, { ...icon });
    }
  }
  return [...unique.values()].map((icon) => ({
    id: `local-${provider.toLowerCase()}:${icon.path}`,
    name: icon.name,
    category: provider === "Devicon" ? "Development" : provider,
    collection: `${provider} (local)`,
    description: provider === "Devicon" ? "Development tool SVG from Devicon." : `${provider} architecture icon from your local package.`,
    keywords: icon.aliases,
    svgUrl: `${root}files/${icon.path.split("/").map(encodeURIComponent).join("/")}`,
    variant: provider === "Devicon"
      ? icon.path.match(/-(original|plain|line)(-wordmark)?\.svg$/)?.slice(1).filter(Boolean).map((part) => part.replace(/^-/, "")).join(" ")
      : undefined,
  }));
}
