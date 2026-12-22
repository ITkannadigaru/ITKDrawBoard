const JPEG_SCALE = 4;
const MIN_JPEG_SIDE = 2048;
const MAX_JPEG_SIDE = 8192;
const MAX_JPEG_PIXELS = 16_000_000;

export function jpegDimensions(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("The drawing has invalid dimensions.");
  }
  const scale = Math.min(
    Math.max(JPEG_SCALE, MIN_JPEG_SIDE / Math.max(width, height)),
    MAX_JPEG_SIDE / Math.max(width, height),
    Math.sqrt(MAX_JPEG_PIXELS / width / height),
  );
  return {
    width: Math.max(1, Math.floor(width * scale + 1e-9)),
    height: Math.max(1, Math.floor(height * scale + 1e-9)),
    scale,
  };
}
