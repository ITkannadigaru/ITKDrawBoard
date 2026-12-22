export function hasIconNameLabel(
  name: string,
  elements: readonly { type: string; text?: string }[],
) {
  const normalize = (value: string) =>
    value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const target = normalize(name);
  return Boolean(target) && elements.some(
    (element) => element.type === "text" && normalize(element.text ?? "") === target,
  );
}

export function wrapIconLabel(
  name: string,
  maxWidth: number,
  measure: (text: string) => number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of name.trim().split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}
