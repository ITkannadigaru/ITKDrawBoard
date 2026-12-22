import { getDataURL } from "@excalidraw/excalidraw";

export async function loadLocalPng(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load local icon: ${response.status}`);
  const blob = await response.blob();
  if (blob.type !== "image/png") throw new Error("The local icon is not a PNG image.");
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The local icon could not be decoded."));
      image.src = objectUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("The local icon has invalid dimensions.");
    return {
      dataURL: await getDataURL(blob),
      width: image.naturalWidth,
      height: image.naturalHeight,
      mimeType: "image/png" as const,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
