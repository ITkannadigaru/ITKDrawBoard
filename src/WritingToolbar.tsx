import { useMemo, useState } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  FONT_FAMILY,
  newElementWith,
} from "@excalidraw/excalidraw";
import type {
  ExcalidrawElement,
  ExcalidrawTextElement,
} from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

type TextStyle = Pick<
  ExcalidrawTextElement,
  "fontFamily" | "fontSize" | "textAlign" | "lineHeight" | "strokeColor" | "backgroundColor" | "opacity"
>;

const fontOptions = [
  ["Helvetica", FONT_FAMILY.Helvetica],
  ["Liberation Sans", FONT_FAMILY["Liberation Sans"]],
  ["Cascadia Code", FONT_FAMILY.Cascadia],
  ["Nunito", FONT_FAMILY.Nunito],
  ["Virgil", FONT_FAMILY.Virgil],
  ["Excalifont", FONT_FAMILY.Excalifont],
] as const;

function getTargetTextIds(
  elements: readonly ExcalidrawElement[],
  selectedIds: readonly string[],
) {
  const selected = new Set(selectedIds);
  const containers = new Set(
    elements
      .filter((element) => selected.has(element.id))
      .flatMap((element) => element.boundElements ?? [])
      .filter((element) => element.type === "text")
      .map((element) => element.id),
  );
  return new Set([...selected, ...containers]);
}

function updateText(
  element: ExcalidrawTextElement,
  patch: Partial<TextStyle> & Partial<Pick<ExcalidrawTextElement, "text" | "originalText">>,
) {
  const changesDimensions =
    patch.fontFamily !== undefined || patch.fontSize !== undefined ||
    patch.lineHeight !== undefined || patch.text !== undefined;
  if (!changesDimensions || element.containerId || !element.autoResize) {
    return newElementWith(element, patch);
  }
  const [measured] = convertToExcalidrawElements([{
    type: "text",
    x: element.x,
    y: element.y,
    text: patch.text ?? element.text,
    fontSize: patch.fontSize ?? element.fontSize,
    fontFamily: patch.fontFamily ?? element.fontFamily,
    lineHeight: patch.lineHeight ?? element.lineHeight,
  }]);
  const anchor = element.textAlign === "center" ? 0.5 : element.textAlign === "right" ? 1 : 0;
  return newElementWith(element, {
    ...patch,
    width: measured.width,
    height: measured.height,
    x: element.x + (element.width - measured.width) * anchor,
  });
}

export default function WritingToolbar({
  api,
  elements,
  selectedIds,
}: {
  api: ExcalidrawAPI;
  elements: readonly ExcalidrawElement[];
  selectedIds: readonly string[];
}) {
  const [copiedStyle, setCopiedStyle] = useState<TextStyle | null>(null);
  const selectedText = useMemo(() => {
    const selected = getTargetTextIds(elements, selectedIds);
    return elements.filter(
      (element): element is ExcalidrawTextElement =>
        element.type === "text" && selected.has(element.id),
    );
  }, [elements, selectedIds]);

  if (!selectedText.length) {
    return null;
  }

  const applyStyle = (patch: Partial<TextStyle>) => {
    const targetIds = getTargetTextIds(elements, selectedIds);
    const scene = api.getSceneElements();
    api.updateScene({
      elements: scene.map((element) =>
        element.type === "text" && targetIds.has(element.id)
          ? updateText(element, patch)
          : element,
      ),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const applyListPrefix = (prefix: string) => {
    const targetIds = getTargetTextIds(elements, selectedIds);
    const scene = api.getSceneElements();
    api.updateScene({
      elements: scene.map((element) => {
        if (element.type !== "text" || !targetIds.has(element.id)) {
          return element;
        }
        const text = element.text
          .split("\n")
          .map((line, index) => `${prefix === "number" ? `${index + 1}. ` : "• "}${line}`)
          .join("\n");
        return updateText(element, { text, originalText: text });
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const resetFormatting = () =>
    applyStyle({
      fontFamily: FONT_FAMILY.Helvetica,
      fontSize: 20,
      textAlign: "left",
      lineHeight: 1.25 as TextStyle["lineHeight"],
      strokeColor: "#F1F5F9",
      backgroundColor: "transparent",
      opacity: 100,
    });

  const source = selectedText[0];
  const nativeRichTextUnsupported =
    "Excalidraw stores plain text only; bold, italic, underline, strike and letter spacing aren't persisted.";

  return (
    <div aria-label="Text formatting" className="writing-toolbar">
      <label title="Apply an editable text style">
        <span className="sr-only">Text style preset</span>
        <select
          aria-label="Text style preset"
          value=""
          onChange={(event) => {
            const styles: Record<string, Partial<TextStyle>> = {
              title: { fontFamily: FONT_FAMILY.Helvetica, fontSize: 48, lineHeight: 1.2 as TextStyle["lineHeight"] },
              heading: { fontFamily: FONT_FAMILY.Helvetica, fontSize: 32, lineHeight: 1.2 as TextStyle["lineHeight"] },
              body: { fontFamily: FONT_FAMILY.Helvetica, fontSize: 20, lineHeight: 1.5 as TextStyle["lineHeight"] },
              code: { fontFamily: FONT_FAMILY.Cascadia, fontSize: 18, lineHeight: 1.5 as TextStyle["lineHeight"] },
            };
            const style = styles[event.target.value];
            if (style) applyStyle(style);
          }}
        >
          <option value="">Text style</option>
          <option value="title">Title</option>
          <option value="heading">Heading</option>
          <option value="body">Body</option>
          <option value="code">Code</option>
        </select>
      </label>
      <label title="Font family">
        <span className="sr-only">Font family</span>
        <select
          onChange={(event) =>
            applyStyle({ fontFamily: Number(event.target.value) })
          }
          value={source.fontFamily}
        >
          {fontOptions.map(([name, value]) => (
            <option key={name} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label title="Font size">
        <span className="sr-only">Font size</span>
        <select
          onChange={(event) => applyStyle({ fontSize: Number(event.target.value) })}
          value={source.fontSize}
        >
          {[12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64].map((size) => (
            <option key={size} value={size}>
              {size}px
            </option>
          ))}
        </select>
      </label>
      <div className="writing-toolbar__unsupported" title={nativeRichTextUnsupported}>
        <button disabled type="button" aria-label="Bold">B</button>
        <button disabled type="button" aria-label="Italic">I</button>
        <button disabled type="button" aria-label="Underline">U</button>
        <button disabled type="button" aria-label="Strikethrough">S</button>
      </div>
      <label title="Text alignment">
        <span className="sr-only">Text alignment</span>
        <select
          onChange={(event) =>
            applyStyle({
              textAlign: event.target.value as TextStyle["textAlign"],
            })
          }
          value={source.textAlign}
        >
          <option value="left">Align left</option>
          <option value="center">Align center</option>
          <option value="right">Align right</option>
        </select>
      </label>
      <label className="writing-toolbar__color" title="Text color">
        <span>A</span>
        <input
          aria-label="Text color"
          onChange={(event) => applyStyle({ strokeColor: event.target.value })}
          type="color"
          value={source.strokeColor}
        />
      </label>
      <label className="writing-toolbar__color" title="Text highlight color">
        <span>▰</span>
        <input
          aria-label="Text highlight color"
          onChange={(event) =>
            applyStyle({ backgroundColor: event.target.value })
          }
          type="color"
          value={
            source.backgroundColor === "transparent"
              ? "#38BDF8"
              : source.backgroundColor
          }
        />
      </label>
      <button onClick={() => applyListPrefix("bullet")} title="Add bullets" type="button">
        • List
      </button>
      <button onClick={() => applyListPrefix("number")} title="Add numbering" type="button">
        1. List
      </button>
      <label title="Line spacing">
        <span className="sr-only">Line spacing</span>
        <select
          onChange={(event) =>
            applyStyle({
              lineHeight: Number(event.target.value) as TextStyle["lineHeight"],
            })
          }
          value={source.lineHeight}
        >
          <option value={1.2}>Compact</option>
          <option value={1.25}>Normal</option>
          <option value={1.5}>Relaxed</option>
          <option value={1.8}>Wide</option>
        </select>
      </label>
      <label className="writing-toolbar__opacity" title="Text opacity">
        <span className="sr-only">Text opacity</span>
        <input
          max={100}
          min={20}
          onChange={(event) => applyStyle({ opacity: Number(event.target.value) })}
          type="range"
          value={source.opacity}
        />
      </label>
      <button
        onClick={() =>
          setCopiedStyle({
            fontFamily: source.fontFamily,
            fontSize: source.fontSize,
            textAlign: source.textAlign,
            lineHeight: source.lineHeight,
            strokeColor: source.strokeColor,
            backgroundColor: source.backgroundColor,
            opacity: source.opacity,
          })
        }
        title="Copy formatting from the first selected text"
        type="button"
      >
        Copy style
      </button>
      <button
        disabled={!copiedStyle}
        onClick={() => copiedStyle && applyStyle(copiedStyle)}
        title="Apply copied formatting to selected text"
        type="button"
      >
        Apply style
      </button>
      <button onClick={resetFormatting} title="Reset formatting" type="button">
        Reset
      </button>
    </div>
  );
}
