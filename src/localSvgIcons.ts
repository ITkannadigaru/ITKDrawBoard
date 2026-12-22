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

export async function loadLocalSvgIcons(baseUrl: string, provider: "AWS" | "Azure") {
  const root = `${baseUrl}local-${provider.toLowerCase()}-icons/`;
  const response = await fetch(`${root}manifest.json`);
  if (response.status === 404 || (response.ok && response.headers.get("content-type")?.includes("text/html"))) {
    return [];
  }
  if (!response.ok) throw new Error(`Could not load local ${provider} icons: ${response.status}`);
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isLocalSvgIcon)) {
    throw new Error(`The local ${provider} icon manifest is invalid. Import the package again.`);
  }
  const unique = new Map<string, LocalSvgIcon>();
  for (const icon of data) {
    const key = icon.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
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
    category: provider,
    collection: `${provider} (local)`,
    description: `${provider} architecture icon from your local package.`,
    keywords: icon.aliases,
    svgUrl: `${root}files/${icon.path.split("/").map(encodeURIComponent).join("/")}`,
  }));
}
