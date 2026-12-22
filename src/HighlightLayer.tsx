import { getCommonBounds, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

export default function HighlightLayer({
  api,
  elements,
  highlightedElementId,
}: {
  api: ExcalidrawAPI;
  elements: readonly ExcalidrawElement[];
  highlightedElementId: string | null;
}) {
  const element = elements.find((item) => item.id === highlightedElementId);
  if (!element) return null;

  const [left, top, right, bottom] = getCommonBounds([element]);
  const appState = api.getAppState();
  const start = sceneCoordsToViewportCoords({ sceneX: left, sceneY: top }, appState);
  const end = sceneCoordsToViewportCoords({ sceneX: right, sceneY: bottom }, appState);

  return (
    <svg aria-hidden="true" className="highlight-layer">
      <rect
        className="highlight-layer__spotlight"
        height={end.y - start.y}
        rx="12"
        width={end.x - start.x}
        x={start.x}
        y={start.y}
      />
    </svg>
  );
}
