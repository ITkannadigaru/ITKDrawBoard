import { useEffect, useState, type DragEvent } from "react";
import { exportToCanvas, restore } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { BoardPage, SavedBoard } from "./sceneStorage";

const PAGE_DRAG_TYPE = "application/x-itkdraw-page";

function PageThumbnail({ page }: { page: BoardPage }) {
  const [result, setResult] = useState<{ scene: string; preview: string | null; error: boolean; background: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!page.scene) return;
    const sceneData = page.scene;
    void (async () => {
      try {
        const scene = restore(JSON.parse(sceneData) as Pick<ImportedDataState, "appState" | "elements" | "files">, null, null);
        const elements = scene.elements.filter((element) => !element.isDeleted);
        const background = scene.appState.viewBackgroundColor ?? "#000000";
        if (!elements.length) {
          if (!cancelled) setResult({ scene: sceneData, preview: null, error: false, background });
          return;
        }
        const canvas = await exportToCanvas({
          elements,
          files: scene.files,
          appState: { ...scene.appState, exportBackground: true },
          exportPadding: 16,
          maxWidthOrHeight: 256,
        });
        if (!cancelled) setResult({ scene: sceneData, preview: canvas.toDataURL("image/png"), error: false, background });
      } catch {
        if (!cancelled) setResult({ scene: sceneData, preview: null, error: true, background: "#000000" });
      }
    })();
    return () => { cancelled = true; };
  }, [page.scene]);

  const preview = result?.scene === page.scene ? result.preview : null;
  const error = result?.scene === page.scene && result.error;
  const background = result?.scene === page.scene ? result.background : "#000000";
  return (
    <span className="page-manager__thumbnail" style={{ backgroundColor: background }}>
      {preview ? <img src={preview} alt="" /> : <small>{error ? "Preview unavailable" : "Blank page"}</small>}
    </span>
  );
}

export default function PageManager({
  board,
  onSelect,
  onDuplicate,
  onReorder,
  onRestore,
  onPermanentlyDelete,
}: {
  board: SavedBoard;
  onSelect: (id: string) => void;
  onDuplicate: (id: string) => void;
  onReorder: (id: string, targetId: string) => void;
  onRestore: (id: string) => void;
  onPermanentlyDelete: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const visiblePages = board.pages.filter((page) => page.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const dropPage = (event: DragEvent, targetId: string) => {
    if (!event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return;
    event.preventDefault();
    onReorder(event.dataTransfer.getData(PAGE_DRAG_TYPE), targetId);
  };
  return (
    <section className="page-manager" aria-label="Manage pages">
      <h2>Pages</h2>
      <input
        aria-label="Search pages"
        className="page-manager__search"
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search pages"
        type="search"
        value={query}
      />
      <p>Drag a page or use the arrow buttons to reorder.</p>
      {!visiblePages.length && <p>No matching pages.</p>}
      <div className="page-manager__list">
        {visiblePages.map((page) => {
          const index = board.pages.findIndex((entry) => entry.id === page.id);
          return (
          <div
            className="page-manager__item"
            key={page.id}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) event.preventDefault();
            }}
            onDrop={(event) => dropPage(event, page.id)}
          >
            <button
              aria-current={page.id === board.activePageId ? "page" : undefined}
              className="page-manager__page"
              draggable
              onClick={() => onSelect(page.id)}
              onDragStart={(event) => {
                event.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
                event.dataTransfer.effectAllowed = "move";
              }}
              type="button"
            >
              <PageThumbnail page={page} />
              <span title={page.name}>{page.name}</span>
            </button>
            <div className="page-manager__actions">
              <button aria-label={`Move ${page.name} up`} disabled={index === 0} onClick={() => onReorder(page.id, board.pages[index - 1].id)} type="button">↑</button>
              <button aria-label={`Move ${page.name} down`} disabled={index === board.pages.length - 1} onClick={() => onReorder(page.id, board.pages[index + 1].id)} type="button">↓</button>
              <button aria-label={`Duplicate ${page.name}`} onClick={() => onDuplicate(page.id)} type="button">Duplicate</button>
            </div>
          </div>
          );
        })}
      </div>
      <h2>Page trash <small>{board.trash?.length ?? 0}</small></h2>
      {!board.trash?.length ? <p>No deleted pages.</p> : (
        <div className="page-manager__trash">
          {board.trash.map((page) => (
            <div key={page.id}>
              <span title={page.name}>{page.name}</span>
              <button onClick={() => onRestore(page.id)} type="button">Restore</button>
              <button onClick={() => onPermanentlyDelete(page.id)} type="button">Delete permanently</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
