import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawAPI } from "./excalidrawTypes";

export const defaultArrowheads = {
  currentItemStartArrowhead: null,
  currentItemEndArrowhead: "triangle",
  currentItemArrowType: "elbow",
} as const;

export function resetArrowheadsOnToolChange(api: ExcalidrawAPI) {
  let previousTool = api.getAppState().activeTool.type;
  return api.onChange((_elements, appState) => {
    const enteredArrowTool = appState.activeTool.type === "arrow" && previousTool !== "arrow";
    previousTool = appState.activeTool.type;
    if (enteredArrowTool && (
      appState.currentItemStartArrowhead !== defaultArrowheads.currentItemStartArrowhead ||
      appState.currentItemEndArrowhead !== defaultArrowheads.currentItemEndArrowhead ||
      appState.currentItemArrowType !== defaultArrowheads.currentItemArrowType
    )) {
      api.updateScene({
        appState: defaultArrowheads,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
  });
}
