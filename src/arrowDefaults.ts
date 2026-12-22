import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawAPI } from "./excalidrawTypes";

export const defaultArrowheads = {
  currentItemArrowType: "elbow",
  currentItemStartArrowhead: null,
  currentItemEndArrowhead: "triangle",
} as const;

export function resetArrowheadsOnToolChange(api: ExcalidrawAPI) {
  let previousTool = api.getAppState().activeTool.type;
  return api.onChange((_elements, appState) => {
    const enteredArrowTool = appState.activeTool.type === "arrow" && previousTool !== "arrow";
    previousTool = appState.activeTool.type;
    if (enteredArrowTool && (
      appState.currentItemArrowType !== defaultArrowheads.currentItemArrowType ||
      appState.currentItemStartArrowhead !== defaultArrowheads.currentItemStartArrowhead ||
      appState.currentItemEndArrowhead !== defaultArrowheads.currentItemEndArrowhead
    )) {
      api.updateScene({
        appState: defaultArrowheads,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
  });
}
