type LocalAwsIcon = {
  path: string;
  name: string;
  aliases: string[];
};

function isLocalAwsIcon(value: unknown): value is LocalAwsIcon {
  if (typeof value !== "object" || value === null) return false;
  if (!("path" in value) || typeof value.path !== "string" ||
      !value.path.endsWith(".svg") || value.path.startsWith("/") ||
      value.path.split("/").some((part) => !part || part === "." || part === "..")) return false;
  return "name" in value && typeof value.name === "string" && value.name.length > 0 &&
    "aliases" in value && Array.isArray(value.aliases) &&
    value.aliases.every((alias: unknown) => typeof alias === "string");
}

export async function loadLocalAwsIcons(baseUrl: string) {
  const root = `${baseUrl}local-aws-icons/`;
  const response = await fetch(`${root}manifest.json`);
  if (response.status === 404 || (response.ok && response.headers.get("content-type")?.includes("text/html"))) {
    return [];
  }
  if (!response.ok) throw new Error(`Could not load local AWS icons: ${response.status}`);
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isLocalAwsIcon)) {
    throw new Error("The local AWS icon manifest is invalid. Import the package again.");
  }
  return data.map((icon) => ({
    id: `local-aws:${icon.path}`,
    name: icon.name,
    category: "AWS",
    collection: "AWS (local)",
    description: "AWS architecture icon from your local package.",
    keywords: icon.aliases,
    svgUrl: `${root}files/${icon.path.split("/").map(encodeURIComponent).join("/")}`,
  }));
}
