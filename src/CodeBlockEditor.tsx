import { useEffect, useRef, useState } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getDataURL,
  newElementWith,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import {
  CODE_BLOCK_IMAGE_KEY,
  CODE_BLOCK_KEY,
  codeLanguages,
  getCodeBlock,
  renderCodeBlock,
  type CodeBlockData,
  type CodeLanguage,
} from "./codeBlock";

export default function CodeBlockEditor({
  api,
  selectedBlock,
  onClose,
}: {
  api: ExcalidrawAPI;
  selectedBlock: ExcalidrawElement | null;
  onClose: () => void;
}) {
  const initial = selectedBlock ? getCodeBlock(selectedBlock) : null;
  const [language, setLanguage] = useState<CodeLanguage>(initial?.language ?? "Plain text");
  const [code, setCode] = useState(initial?.code ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    textareaRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const input = textareaRef.current;
        if (!input) throw new Error("The code editor is unavailable.");
        const start = input.selectionStart;
        const end = input.selectionEnd;
        input.select();
        let copied: boolean;
        try {
          copied = document.execCommand("copy");
        } finally {
          input.setSelectionRange(start, end);
        }
        if (!copied) throw new Error("Clipboard access is unavailable. Select the code and copy it manually.");
      }
      setMessage("Code copied.");
    } catch (error) {
      setMessage(`Could not copy code: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const data: CodeBlockData = { version: 1, language, code };
      const { svg, width, height } = renderCodeBlock(data, selectedBlock
        ? { width: selectedBlock.width, height: selectedBlock.height }
        : undefined);
      const dataURL = await getDataURL(new Blob([svg], { type: "image/svg+xml" }));
      const elements = api.getSceneElements();
      const fileId = crypto.randomUUID() as FileId;
      if (selectedBlock) {
        const anchor = elements.find((element) => element.id === selectedBlock.id && !element.isDeleted);
        const group = anchor?.groupIds[0];
        const images = elements.filter((element) =>
          element.type === "image" && !element.isDeleted && element.customData?.[CODE_BLOCK_IMAGE_KEY] === true &&
          group && element.groupIds.includes(group));
        const image = images[0];
        if (!anchor || !getCodeBlock(anchor) || images.length !== 1 || image.type !== "image") {
          throw new Error("The code block is no longer available as a group.");
        }
        api.updateScene({
          elements: elements.map((element) => {
            if (element.id === anchor.id) return newElementWith(element, {
              customData: { ...element.customData, [CODE_BLOCK_KEY]: data },
            });
            if (element.id === image.id && element.type === "image") return newElementWith(element, { fileId });
            return element;
          }),
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
        api.addFiles([{ id: fileId, dataURL, mimeType: "image/svg+xml", created: Date.now() }]);
      } else {
        const state = api.getAppState();
        const groupId = crypto.randomUUID();
        const x = (state.width / 2 - state.scrollX) / state.zoom.value - width / 2;
        const y = (state.height / 2 - state.scrollY) / state.zoom.value - height / 2;
        const created = convertToExcalidrawElements([
          {
            type: "rectangle", x, y, width, height, groupIds: [groupId],
            strokeColor: "transparent", backgroundColor: "transparent", roughness: 0,
            customData: { [CODE_BLOCK_KEY]: data },
          },
          {
            type: "image", x, y, width, height, groupIds: [groupId],
            fileId, status: "saved", customData: { [CODE_BLOCK_IMAGE_KEY]: true },
          },
        ]);
        if (created.length !== 2) throw new Error("Could not create the code block.");
        api.updateScene({
          elements: [...elements, ...created],
          appState: { selectedElementIds: Object.fromEntries(created.map((element) => [element.id, true])) },
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
        api.addFiles([{ id: fileId, dataURL, mimeType: "image/svg+xml", created: Date.now() }]);
      }
      onClose();
    } catch (error) {
      setMessage(`Could not save code block: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="code-editor-backdrop">
      <section
        aria-labelledby="code-editor-title"
        aria-modal="true"
        className="code-editor"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape" && !busy) onClose();
          if (event.key === "Tab") {
            const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), select:not(:disabled), textarea:not(:disabled)")];
            const first = controls[0];
            const last = controls.at(-1);
            if (event.shiftKey && document.activeElement === first && last) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && document.activeElement === last && first) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
        role="dialog"
      >
        <div className="code-editor__heading">
          <div>
            <h2 id="code-editor-title">{selectedBlock ? "Edit code block" : "Code block"}</h2>
            <p>Paste or write code. It stays editable and is never executed.</p>
          </div>
          <button aria-label="Close code editor" disabled={busy} onClick={onClose} type="button">×</button>
        </div>
        <label className="code-editor__language">
          Language
          <select
            aria-label="Code language"
            onChange={(event) => {
              const next = codeLanguages.find((item) => item === event.target.value);
              if (next) setLanguage(next);
            }}
            value={language}
          >
            {codeLanguages.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <textarea
          ref={textareaRef}
          aria-label="Code"
          className="code-editor__input"
          onChange={(event) => setCode(event.target.value)}
          placeholder="Paste or type your code here..."
          spellCheck={false}
          value={code}
          wrap="off"
        />
        {message && <p className="code-editor__message" role="status">{message}</p>}
        <div className="code-editor__actions">
          <button disabled={busy} onClick={() => void copy()} type="button">Copy code</button>
          <button disabled={busy} onClick={onClose} type="button">Cancel</button>
          <button className="code-editor__primary" disabled={busy} onClick={() => void save()} type="button">
            {selectedBlock ? "Save changes" : "Add to canvas"}
          </button>
        </div>
      </section>
    </div>
  );
}
