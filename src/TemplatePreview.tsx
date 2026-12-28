import { useEffect, useState } from "react";
import { exportToSvg, restore } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { SavedTemplate } from "./sceneStorage";

export default function TemplatePreview({ template }: { template: SavedTemplate }) {
  const [result, setResult] = useState<{ scene: string; url: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const scene = restore(JSON.parse(template.scene) as Pick<ImportedDataState, "appState" | "elements" | "files">, null, null);
        const svg = await exportToSvg({
          elements: scene.elements.filter((element) => !element.isDeleted),
          files: scene.files,
          appState: { ...scene.appState, exportBackground: false },
          exportPadding: 16,
          reuseImages: true,
        });
        if (!cancelled) setResult({ scene: template.scene, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}` });
      } catch {
        if (!cancelled) setResult({ scene: template.scene, url: null });
      }
    })();
    return () => { cancelled = true; };
  }, [template.scene]);

  const current = result?.scene === template.scene ? result : null;
  return <span className="teaching-studio__template-preview">
    {current?.url ? <img src={current.url} alt="" /> : <small>{current ? "Preview unavailable" : "Loading preview…"}</small>}
  </span>;
}
