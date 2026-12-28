export async function loadLocalIconManifest(url: string, label: string) {
  const response = await fetch(url);
  if (response.status === 404 || (response.ok && response.headers.get("content-type")?.includes("text/html"))) {
    return { found: false } as const;
  }
  if (!response.ok) throw new Error(`Could not load local ${label} icons: ${response.status}`);

  const text = await response.text();
  // Tauri serves the app's index.html for missing assets, sometimes with a JSON content type.
  if (/^\s*<!doctype html>/i.test(text) &&
      /<title>ITKDraw Board<\/title>/i.test(text) &&
      /<div id="root"><\/div>/i.test(text)) {
    return { found: false } as const;
  }
  try {
    return { found: true, data: JSON.parse(text) as unknown } as const;
  } catch {
    throw new Error(`The local ${label} icon manifest contains invalid JSON.`);
  }
}
