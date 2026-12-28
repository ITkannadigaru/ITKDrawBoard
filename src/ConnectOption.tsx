import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import { QUICK_PLACEHOLDER_FLAG } from "./quickConnection";

const connectable = new Set(["rectangle", "diamond", "ellipse", "image", "text", "embeddable"]);

export default function ConnectOption({
  api,
  rootRef,
  elements,
  selectedIds,
  onReplace,
}: {
  api: ExcalidrawAPI;
  rootRef: RefObject<HTMLDivElement | null>;
  elements: readonly ExcalidrawElement[];
  selectedIds: readonly string[];
  onReplace: (id: string) => void;
}) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const selected = selectedIds.length === 1
    ? elements.find((element) => element.id === selectedIds[0] && !element.isDeleted)
    : null;
  const visible = !!selected && connectable.has(selected.type);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !visible) return;
    const slot = document.createElement("div");
    slot.className = "connect-option-slot";
    const place = () => {
      const panel = root.querySelector(".selected-shape-actions .panelColumn");
      if (!panel) {
        setContainer(null);
        return;
      }
      if (slot.parentElement !== panel) panel.appendChild(slot);
      setContainer(slot);
    };
    const observer = new MutationObserver(place);
    observer.observe(root, { childList: true, subtree: true });
    place();
    return () => {
      observer.disconnect();
      slot.remove();
    };
  }, [rootRef, visible]);

  if (!visible || !container) return null;
  return createPortal(
    <>
    <button
      className="curve-edit-button"
      onClick={() => {
        api.setActiveTool({ type: "arrow" });
        api.setToast({ message: "Drag from this shape to another shape to connect them." });
      }}
      title="Select the arrow tool, then drag between shapes to bind the connector"
      type="button"
    >
      Connect to shape
    </button>
    {selected?.type === "rectangle" && selected.customData?.[QUICK_PLACEHOLDER_FLAG] && !selected.locked && (
      <button className="curve-edit-button" onClick={() => onReplace(selected.id)} type="button">
        Replace with icon
      </button>
    )}
    </>,
    container,
  );
}
