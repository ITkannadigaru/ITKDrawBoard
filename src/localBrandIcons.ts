const brandIds = ["chatgpt", "github", "claude", "github-actions", "terraform", "docker"] as const;
type BrandId = typeof brandIds[number];

export async function loadLocalBrandIcons(baseUrl: string) {
  const root = `${baseUrl}local-brand-icons/`;
  const response = await fetch(`${root}manifest.json`);
  if (response.status === 404 || (response.ok && response.headers.get("content-type")?.includes("text/html"))) {
    return new Map<BrandId, string>();
  }
  if (!response.ok) throw new Error(`Could not load local brand icons: ${response.status}`);
  const data: unknown = await response.json();
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("The local brand icon manifest is invalid.");
  }
  const icons = new Map<BrandId, string>();
  for (const id of brandIds) {
    if (!(id in data)) continue;
    const path = (data as Record<string, unknown>)[id];
    if (typeof path !== "string" || !/^[a-z0-9-]+\.png$/i.test(path)) {
      throw new Error(`The local brand icon path for ${id} is invalid.`);
    }
    icons.set(id, `${root}${path}`);
  }
  return icons;
}
