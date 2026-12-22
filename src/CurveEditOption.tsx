import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

export default function CurveEditOption({
  api,
  rootRef,
  elements,
  selectedIds,
}: {
  api: ExcalidrawAPI;
  rootRef: RefObject<HTMLDivElement | null>;
  elements: readonly ExcalidrawElement[];
  selectedIds: readonly string[];
}) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const selected = selectedIds.length === 1
    ? elements.find((element) => element.id === selectedIds[0] && !element.isDeleted)
    : null;
  const visible = selected?.type === "arrow" && !!selected.roundness &&
    !("elbowed" in selected && selected.elbowed) && !selected.locked;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !visible) return;
    const slot = document.createElement("div");
    slot.className = "curve-edit-slot";
    const placeOption = () => {
      const fieldset = root.querySelector<HTMLInputElement>(
        '.selected-shape-actions input[data-testid="round-arrow"]',
      )?.closest("fieldset");
      if (!fieldset) {
        setContainer(null);
        return;
      }
      if (slot.parentElement !== fieldset) fieldset.appendChild(slot);
      setContainer(slot);
    };
    const observer = new MutationObserver(placeOption);
    observer.observe(root, { childList: true, subtree: true });
    placeOption();
    return () => {
      observer.disconnect();
      slot.remove();
    };
  }, [rootRef, visible]);

  if (!visible || !container) return null;

  const appState = api.getAppState();
  const editing = appState.editingLinearElement?.elementId === selected.id;
  const canEdit = appState.selectedLinearElement?.elementId === selected.id;
  const editCurve = () => {
    const appState = api.getAppState();
    if (appState.selectedLinearElement?.elementId !== selected.id) {
      api.setToast({ message: "Select the arrow again to shape its curve." });
      return;
    }
    api.updateScene({
      appState: {
        editingLinearElement: editing ? null : appState.selectedLinearElement,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  return createPortal(
    <button
      aria-pressed={editing}
      className="curve-edit-button"
      disabled={!canEdit}
      onClick={editCurve}
      title="Drag the points and midpoint handles to shape the curve"
      type="button"
    >
      {editing ? "Done shaping" : "Shape curve"}
    </button>,
    container,
  );
}
