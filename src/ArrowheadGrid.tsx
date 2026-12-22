import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, isLinearElement, newElementWith } from "@excalidraw/excalidraw";
import type { Arrowhead, ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

const options: { value: Arrowhead | null; label: string }[] = [
  { value: null, label: "None" },
  { value: "arrow", label: "Arrow" },
  { value: "triangle", label: "Triangle" },
  { value: "triangle_outline", label: "Triangle outline" },
  { value: "circle", label: "Circle" },
  { value: "circle_outline", label: "Circle outline" },
  { value: "diamond", label: "Diamond" },
  { value: "diamond_outline", label: "Diamond outline" },
  { value: "bar", label: "Bar" },
  { value: "crowfoot_one", label: "Crow's foot one" },
  { value: "crowfoot_many", label: "Crow's foot many" },
  { value: "crowfoot_one_or_many", label: "Crow's foot one or many" },
];

function ArrowheadIcon({ value, start }: { value: Arrowhead | null; start: boolean }) {
  const outlined = value === "triangle_outline" || value === "circle_outline" ||
    value === "diamond_outline";
  return (
    <svg aria-hidden="true" viewBox="0 0 32 20">
      <g transform={start ? "translate(32 0) scale(-1 1)" : undefined}>
        <path d="M3 10H25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        {value === null && <path d="M23 7l6 6m0-6-6 6" fill="none" stroke="currentColor" strokeWidth="1.5" />}
        {value === "arrow" && <path d="M22 5l6 5-6 5" fill="none" stroke="currentColor" strokeWidth="1.7" />}
        {(value === "triangle" || value === "triangle_outline") && (
          <path d="M20 5l8 5-8 5z" fill={outlined ? "var(--button-bg)" : "currentColor"} stroke="currentColor" strokeWidth="1.5" />
        )}
        {(value === "circle" || value === "circle_outline") && (
          <circle cx="24" cy="10" r="4" fill={outlined ? "var(--button-bg)" : "currentColor"} stroke="currentColor" strokeWidth="1.5" />
        )}
        {(value === "diamond" || value === "diamond_outline") && (
          <path d="M18 10l5-5 5 5-5 5z" fill={outlined ? "var(--button-bg)" : "currentColor"} stroke="currentColor" strokeWidth="1.5" />
        )}
        {value === "bar" && <path d="M25 5v10" fill="none" stroke="currentColor" strokeWidth="1.7" />}
        {value === "crowfoot_one" && <path d="M21 5v10" fill="none" stroke="currentColor" strokeWidth="1.5" />}
        {value === "crowfoot_many" && <path d="M20 10l8-5m-8 5 8 5" fill="none" stroke="currentColor" strokeWidth="1.5" />}
        {value === "crowfoot_one_or_many" && <path d="M20 5v10m0-5 8-5m-8 5 8 5" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      </g>
    </svg>
  );
}

export default function ArrowheadGrid({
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

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const slot = document.createElement("div");
    let fieldset: HTMLElement | null = null;
    const placeGrid = () => {
      const next = root.querySelector<HTMLElement>(
        '.selected-shape-actions button[aria-label="arrowhead_start"]',
      )?.closest("fieldset") ?? null;
      if (next !== fieldset) {
        fieldset?.classList.remove("has-arrowhead-grid");
        fieldset = next;
      }
      if (!fieldset) {
        setContainer(null);
        return;
      }
      if (slot.parentElement !== fieldset) fieldset.appendChild(slot);
      fieldset.classList.add("has-arrowhead-grid");
      setContainer(slot);
    };
    const observer = new MutationObserver(placeGrid);
    observer.observe(root, { childList: true, subtree: true });
    placeGrid();
    return () => {
      observer.disconnect();
      fieldset?.classList.remove("has-arrowhead-grid");
      slot.remove();
    };
  }, [rootRef]);

  if (!container) return null;

  const selected = elements.filter(isLinearElement).filter(
    (element) => selectedIds.includes(element.id) && !element.isDeleted,
  );
  const appState = api.getAppState();
  const apply = (position: "start" | "end", value: Arrowhead | null) => {
    const state = api.getAppState();
    const property = position === "start" ? "startArrowhead" : "endArrowhead";
    api.updateScene({
      elements: api.getSceneElements().map((element) =>
        state.selectedElementIds[element.id] && isLinearElement(element)
          ? newElementWith(element, { [property]: value })
          : element,
      ),
      appState: {
        currentItemStartArrowhead: position === "start" ? value : state.currentItemStartArrowhead,
        currentItemEndArrowhead: position === "end" ? value : state.currentItemEndArrowhead,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  return createPortal(
    <div className="arrowhead-grids">
      {(["start", "end"] as const).map((position) => {
        const property = position === "start" ? "startArrowhead" : "endArrowhead";
        const current = position === "start" ? appState.currentItemStartArrowhead : appState.currentItemEndArrowhead;
        return (
          <div aria-label={`${position === "start" ? "Start" : "End"} arrowhead`} className="arrowhead-grid-group" key={position} role="group">
            <span>{position === "start" ? "Start" : "End"}</span>
            <div className="arrowhead-grid">
              {options.map(({ value, label }) => (
                <button
                  aria-label={`${position === "start" ? "Start" : "End"}: ${label}`}
                  aria-pressed={selected.length ? selected.every((element) => element[property] === value) : selectedIds.length === 0 && current === value}
                  key={value ?? "none"}
                  onClick={() => apply(position, value)}
                  title={label}
                  type="button"
                >
                  <ArrowheadIcon start={position === "start"} value={value} />
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>,
    container,
  );
}
