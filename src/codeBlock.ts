import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

export const CODE_BLOCK_KEY = "itkCodeBlock";
export const CODE_BLOCK_IMAGE_KEY = "itkCodeBlockImage";

export const codeLanguages = [
  "Plain text", "HTML", "CSS", "JavaScript", "TypeScript", "Python",
  "JSON", "YAML", "Shell", "SQL", "Go", "Java", "Rust",
] as const;
export type CodeLanguage = (typeof codeLanguages)[number];
export type CodeBlockData = { version: 1; language: CodeLanguage; code: string };

export function getCodeBlock(element: ExcalidrawElement): CodeBlockData | null {
  const data = element.customData?.[CODE_BLOCK_KEY];
  if (!data || typeof data !== "object" || data.version !== 1 ||
      typeof data.code !== "string" ||
      !codeLanguages.some((language) => language === data.language)) return null;
  return data as CodeBlockData;
}

function xmlText(value: string) {
  const valid = Array.from(value, (character) => {
    const point = character.codePointAt(0)!;
    return point === 9 || point === 10 || point === 13 ||
      (point >= 32 && point <= 0xd7ff) || (point >= 0xe000 && point <= 0xfffd) ||
      (point >= 0x10000 && point <= 0x10ffff) ? character : "\ufffd";
  }).join("");
  return valid
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function renderCodeBlock(data: CodeBlockData, size?: { width: number; height: number }) {
  const lines = data.code.split("\n");
  const displayed = lines.map((line) => line.replace(/\t/g, "    "));
  const longest = displayed.reduce((length, line) => Math.max(length, Array.from(line).length), 0);
  const digits = String(lines.length).length;
  const gutter = Math.max(54, 28 + digits * 10);
  const contentWidth = Math.max(500, Math.ceil(gutter + longest * 10 + 28));
  const contentHeight = 68 + lines.length * 25;
  const width = size?.width ?? contentWidth;
  const height = size?.height ?? contentHeight;
  const rows = displayed.map((line, index) => {
    const y = 83 + index * 25;
    return `<text x="${gutter - 18}" y="${y}" text-anchor="end" fill="#79849b">${index + 1}</text><text x="${gutter}" y="${y}" fill="#e2e8f0" xml:space="preserve">${xmlText(line)}</text>`;
  }).join("");
  const scale = Math.min(1, width / contentWidth, height / contentHeight);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" rx="14" fill="#101321"/><rect x="0.5" y="0.5" width="${Math.max(0, width - 1)}" height="${Math.max(0, height - 1)}" rx="13.5" fill="none" stroke="#424c69"/><g transform="scale(${scale})"><path d="M 0 49 H ${width / scale}" stroke="#30394f"/><circle cx="23" cy="25" r="5" fill="#f87171"/><circle cx="40" cy="25" r="5" fill="#fbbf24"/><circle cx="57" cy="25" r="5" fill="#4ade80"/><text x="78" y="31" font-family="sans-serif" font-size="14" fill="#cbd5e1">${xmlText(data.language)}</text><g font-family="monospace" font-size="16">${rows}</g></g></svg>`;
  return { width, height, svg };
}
