import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

const colors = {
  stroke: [
    ["White", "#f8f9fa"],
    ["Purple", "#9c36b5"],
    ["Teal", "#0b7285"],
    ["Yellow", "#fcc419"],
    ["Pink", "#c2255c"],
  ],
  background: [
    ["White", "#f8f9fa"],
    ["Purple", "#e5dbff"],
    ["Teal", "#c3fae8"],
    ["Orange", "#ffd8a8"],
    ["Gray", "#dee2e6"],
  ],
} as const;

type ColorKind = keyof typeof colors;

export default function ExtraColorRows({
  api,
  rootRef,
  elements,
}: {
  api: ExcalidrawAPI;
  rootRef: RefObject<HTMLDivElement | null>;
  elements: readonly ExcalidrawElement[];
}) {
  const [slots, setSlots] = useState<Partial<Record<ColorKind, HTMLDivElement>>>({});

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const stroke = document.createElement("div");
    const background = document.createElement("div");
    stroke.className = background.className = "extra-color-row";

    const placeRows = () => {
      const next: Partial<Record<ColorKind, HTMLDivElement>> = {};
      for (const [kind, slot, testId] of [
        ["stroke", stroke, "color-top-pick-#1e1e1e"],
        ["background", background, "color-top-pick-transparent"],
      ] as const) {
        const picker = root.querySelector(`.selected-shape-actions [data-testid="${testId}"]`)
          ?.closest(".color-picker-container");
        if (picker) {
          if (slot.parentElement !== picker) picker.appendChild(slot);
          next[kind] = slot;
        }
      }
      setSlots((current) =>
        current.stroke === next.stroke && current.background === next.background ? current : next,
      );
    };
    const observer = new MutationObserver(placeRows);
    observer.observe(root, { childList: true, subtree: true });
    placeRows();
    return () => {
      observer.disconnect();
      stroke.remove();
      background.remove();
    };
  }, [rootRef]);

  const appState = api.getAppState();
  const targets = (kind: ColorKind, scene: readonly ExcalidrawElement[]) =>
    scene.filter((element) =>
      appState.selectedElementIds[element.id] ||
      element.id === appState.editingTextElement?.id ||
      (kind === "stroke" && element.type === "text" && element.containerId &&
        appState.selectedElementIds[element.containerId]),
    );

  const renderRow = (kind: ColorKind) => {
    const slot = slots[kind];
    if (!slot) return null;
    const property = kind === "stroke" ? "strokeColor" : "backgroundColor";
    const selected = targets(kind, elements);
    const active = selected.length
      ? selected.every((element) => element[property] === selected[0][property])
        ? selected[0][property]
        : null
      : kind === "stroke" ? appState.currentItemStrokeColor : appState.currentItemBackgroundColor;

    const applyColor = (color: string) => {
      const state = api.getAppState();
      const scene = api.getSceneElements();
      const selectedIds = new Set(
        scene.filter((element) =>
          state.selectedElementIds[element.id] ||
          element.id === state.editingTextElement?.id ||
          (kind === "stroke" && element.type === "text" && element.containerId &&
            state.selectedElementIds[element.containerId]),
        ).map((element) => element.id),
      );
      api.updateScene({
        elements: scene.map((element) => {
          if (!selectedIds.has(element.id) ||
              (kind === "stroke" && (element.type === "image" || element.type === "frame" || element.type === "magicframe"))) {
            return element;
          }
          return newElementWith(element, { [property]: color });
        }),
        appState: {
          currentItemStrokeColor: kind === "stroke" ? color : state.currentItemStrokeColor,
          currentItemBackgroundColor: kind === "background" ? color : state.currentItemBackgroundColor,
        },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    };

    return createPortal(
      colors[kind].map(([name, color]) => (
        <button
          aria-label={`${name} ${kind} color`}
          aria-pressed={active?.toLowerCase() === color}
          className={`color-picker__button${active?.toLowerCase() === color ? " active" : ""}`}
          key={color}
          onClick={() => applyColor(color)}
          style={{ "--swatch-color": color } as CSSProperties}
          title={`${name} (${color})`}
          type="button"
        >
          <div className="color-picker__button-outline" />
        </button>
      )),
      slot,
    );
  };

  return <>{renderRow("stroke")}{renderRow("background")}</>;
}
