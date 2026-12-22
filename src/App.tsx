import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  Excalidraw,
  exportToSvg,
  FONT_FAMILY,
  loadLibraryFromBlob,
  restore,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import "@excalidraw/excalidraw/index.css";
import "./App.css";
import {
  getIconCatalogMetadata,
  matchesIconSearch,
} from "./iconCatalog";
import { addArchitectureTemplate } from "./architectureTemplates";
import SmartConnectorLayer, {
  type ConnectorArrowhead,
  type ConnectorRoute,
} from "./SmartConnectorLayer";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import WritingToolbar from "./WritingToolbar";
import {
  presetGroups,
  teachingPresets,
  type WritingPreset,
} from "./writingPresets";
import { loadSavedScene, saveScene } from "./sceneStorage";

type IconEntry = {
  collection: string;
  category: string;
  description: string;
  keywords: string[];
  item: Awaited<ReturnType<typeof loadLibraryFromBlob>>[number];
  name: string;
};

const iconLibraryFiles = Object.entries(
  import.meta.glob<string>("../icons/*.excalidrawlib", {
    eager: true,
    import: "default",
    query: "?url",
  }),
);

const templates = [
  {
    title: "AI system",
    nodes: ["User prompt", "LLM", "Knowledge base", "Tools"],
  },
  {
    title: "CI/CD pipeline",
    nodes: ["Code", "GitHub Actions", "Build & test", "Deploy"],
  },
  {
    title: "Kubernetes app",
    nodes: ["Ingress", "Service", "Deployment", "Pods"],
  },
  {
    title: "Terraform workflow",
    nodes: ["Write config", "Plan", "Review", "Apply"],
  },
  {
    title: "AWS serverless",
    nodes: ["API Gateway", "Lambda", "EventBridge", "DynamoDB"],
  },
  {
    title: "System design",
    nodes: ["Client", "API", "Cache", "Database"],
  },
  {
    title: "Python lesson",
    nodes: ["Input", "Function", "Output"],
  },
];

const teachingPrompts = [
  { title: "Key idea", color: "#2B271B" },
  { title: "Ask the class", color: "#172A3A" },
  { title: "Example", color: "#282238" },
  { title: "Try it", color: "#172B27" },
];

const boardThemes = [
  { title: "Midnight", color: "#111318" },
  { title: "Slate", color: "#151A23" },
  { title: "Ocean", color: "#10202B" },
  { title: "Plum", color: "#211A29" },
];

function getCollectionName(filePath: string) {
  return filePath
    .split("/")
    .at(-1)!
    .replace(/\.excalidrawlib$/, "")
    .replace(/\s*\(\d+\)$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function loadDefaultIconLibraries(api: ExcalidrawAPI) {
  const entries = await Promise.all(
    iconLibraryFiles.map(async ([filePath, url]) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(
          `Failed to load icon library ${filePath}: ${response.status} ${response.statusText}`,
        );
      }

      const collection = getCollectionName(filePath);
      const items = await loadLibraryFromBlob(await response.blob());

      return items.map((item, index) => {
        const textLabel = item.elements
          .filter((element) => element.type === "text")
          .map((element) => element.text.trim())
          .filter(Boolean)
          .join(" ");
        const sourceName = item.name?.trim() || textLabel;
        const metadata = getIconCatalogMetadata(
          collection,
          sourceName,
          index,
        );
        return {
          collection,
          ...metadata,
          item: { ...item, name: metadata.name },
        };
      });
    }),
  );
  const iconEntries = entries.flat();

  await api.updateLibrary({
    libraryItems: iconEntries.map(({ item }) => item),
    merge: true,
    prompt: false,
  });

  return iconEntries;
}

function insertElements(
  api: ExcalidrawAPI,
  elements: IconEntry["item"]["elements"],
) {
  if (!elements.length) {
    return;
  }

  const minX = Math.min(...elements.map((element) => element.x));
  const minY = Math.min(...elements.map((element) => element.y));
  const maxX = Math.max(...elements.map((element) => element.x + element.width));
  const maxY = Math.max(...elements.map((element) => element.y + element.height));
  const appState = api.getAppState();
  const centerX = (appState.width / 2 - appState.scrollX) / appState.zoom.value;
  const centerY = (appState.height / 2 - appState.scrollY) / appState.zoom.value;
  const offsetX = centerX - (minX + maxX) / 2;
  const offsetY = centerY - (minY + maxY) / 2;
  const ids = new Map<string, string>();
  for (const element of elements) {
    ids.set(element.id, crypto.randomUUID());
    for (const groupId of element.groupIds) {
      if (!ids.has(groupId)) {
        ids.set(groupId, crypto.randomUUID());
      }
    }
  }

  const inserted = elements.map((element) => ({
    ...element,
    id: ids.get(element.id)!,
    x: element.x + offsetX,
    y: element.y + offsetY,
    groupIds: element.groupIds.map((id) => ids.get(id) ?? id),
    ...("boundElements" in element && element.boundElements
      ? {
          boundElements: element.boundElements.map((boundElement) => ({
            ...boundElement,
            id: ids.get(boundElement.id) ?? boundElement.id,
          })),
        }
      : {}),
    ...("startBinding" in element && element.startBinding
      ? {
          startBinding: {
            ...element.startBinding,
            elementId:
              ids.get(element.startBinding.elementId) ??
              element.startBinding.elementId,
          },
        }
      : {}),
    ...("endBinding" in element && element.endBinding
      ? {
          endBinding: {
            ...element.endBinding,
            elementId:
              ids.get(element.endBinding.elementId) ??
              element.endBinding.elementId,
          },
        }
      : {}),
  }));

  api.updateScene({
    elements: [...api.getSceneElements(), ...inserted],
  });
  api.scrollToContent(inserted, { fitToContent: false, duration: 250 });
}

function addTemplate(api: ExcalidrawAPI, nodes: string[]) {
  const gap = 48;
  const cardWidth = 190;
  const cardHeight = 104;
  const totalWidth = nodes.length * cardWidth + (nodes.length - 1) * gap;
  const { width, height, scrollX, scrollY, zoom } = api.getAppState();
  const startX = (width / 2 - scrollX) / zoom.value - totalWidth / 2;
  const startY = (height / 2 - scrollY) / zoom.value - cardHeight / 2;
  const colors = ["#172A3A", "#282238", "#2B271B", "#172B27"];

  const cards = nodes.map((text, index) => ({
    type: "rectangle" as const,
    x: startX + index * (cardWidth + gap),
    y: startY,
    width: cardWidth,
    height: cardHeight,
    backgroundColor: colors[index % colors.length],
    fillStyle: "solid" as const,
    strokeWidth: 2,
    roundness: { type: 3 as const },
    strokeColor: "#303642",
    label: {
      text,
      fontSize: 20,
      strokeColor: "#F1F5F9",
      textAlign: "center" as const,
      verticalAlign: "middle" as const,
    },
  }));
  const arrows = nodes.slice(0, -1).map((_, index) => ({
    type: "arrow" as const,
    x: startX + index * (cardWidth + gap) + cardWidth,
    y: startY + cardHeight / 2,
    points: [
      [0, 0],
      [gap, 0],
    ] as [number, number][],
    strokeColor: "#64748B",
    strokeWidth: 2,
    endArrowhead: "arrow" as const,
  }));

  const elements = convertToExcalidrawElements([...cards, ...arrows]);
  api.updateScene({
    elements: [...api.getSceneElements(), ...elements],
  });
  api.scrollToContent(elements, { fitToContent: true, duration: 350 });
}

function addTeachingPrompt(api: ExcalidrawAPI, title: string, color: string) {
  const appState = api.getAppState();
  const centerX = (appState.width / 2 - appState.scrollX) / appState.zoom.value;
  const centerY = (appState.height / 2 - appState.scrollY) / appState.zoom.value;
  const elements = convertToExcalidrawElements([
    {
      type: "rectangle",
      x: centerX - 115,
      y: centerY - 48,
      width: 230,
      height: 96,
      backgroundColor: color,
      fillStyle: "solid",
      strokeWidth: 2,
      roundness: { type: 3 },
      strokeColor: "#303642",
      label: {
        text: `${title}\nDouble-click to add your notes`,
        fontSize: 18,
        strokeColor: "#F1F5F9",
        textAlign: "center",
        verticalAlign: "middle",
      },
    },
  ]);
  api.updateScene({
    elements: [...api.getSceneElements(), ...elements],
  });
  api.scrollToContent(elements, { fitToContent: false, duration: 250 });
}

function addWritingPreset(api: ExcalidrawAPI, preset: WritingPreset) {
  const appState = api.getAppState();
  const centerX = (appState.width / 2 - appState.scrollX) / appState.zoom.value;
  const centerY = (appState.height / 2 - appState.scrollY) / appState.zoom.value;
  const fontFamily =
    preset.font === "mono"
      ? FONT_FAMILY.Cascadia
      : preset.font === "hand"
        ? FONT_FAMILY.Virgil
        : FONT_FAMILY.Helvetica;
  const elements =
    preset.fill === "transparent"
      ? convertToExcalidrawElements([
          {
            type: "text",
            x: centerX - preset.width / 2,
            y: centerY - preset.height / 2,
            width: preset.width,
            height: preset.height,
            text: preset.text,
            fontSize: preset.fontSize,
            fontFamily,
            strokeColor: preset.color,
            backgroundColor: "transparent",
            textAlign: "left",
            verticalAlign: "top",
          },
        ])
      : convertToExcalidrawElements([
          {
            type: "rectangle",
            x: centerX - preset.width / 2,
            y: centerY - preset.height / 2,
            width: preset.width,
            height: preset.height,
            backgroundColor: preset.fill,
            fillStyle: "solid",
            strokeColor: "#303642",
            strokeWidth: 1,
            roundness: { type: 3 },
            label: {
              text: preset.text,
              fontSize: preset.fontSize,
              fontFamily,
              strokeColor: preset.color,
              textAlign: "left",
              verticalAlign: "top",
            },
          },
        ]);
  api.updateScene({
    elements: [...api.getSceneElements(), ...elements],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent(elements, { fitToContent: false, duration: 250 });
}

function TeachingStudio({
  api,
  icons,
}: {
  api: ExcalidrawAPI;
  icons: IconEntry[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All categories");
  const [presetCategory, setPresetCategory] = useState("Typography");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [previewError, setPreviewError] = useState<string | null>(null);
  const collections = useMemo(
    () => [...new Set(icons.map((icon) => icon.category))].sort(),
    [icons],
  );
  const filteredIcons = useMemo(() => {
    return icons
      .filter(
        (icon) =>
          (category === "All categories" || icon.category === category) &&
          matchesIconSearch(query, [
            icon.name,
            icon.category,
            icon.collection,
            icon.description,
            ...icon.keywords,
          ]),
      )
      .slice(0, 40);
  }, [category, icons, query]);
  const presetOptions = [
    ...presetGroups.map(({ title }) => title),
    ...Object.keys(teachingPresets),
  ];
  const selectedPresets =
    presetGroups.find(({ title }) => title === presetCategory)?.items ??
    teachingPresets[presetCategory] ??
    [];

  useEffect(() => {
    let cancelled = false;

    void Promise.all(
      filteredIcons.slice(0, 24).map(async ({ item }) => {
        try {
          const svg = await exportToSvg({
            elements: item.elements,
            files: api.getFiles(),
            appState: { exportBackground: false },
            exportPadding: 8,
            reuseImages: true,
          });
          return {
            id: item.id,
            url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`,
          };
        } catch (error) {
          return {
            id: item.id,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    ).then((results) => {
      if (cancelled) {
        return;
      }

      const failures = results.filter((result) => "error" in result);
      if (failures.length) {
        setPreviewError(
          `${failures.length} preview${failures.length === 1 ? "" : "s"} could not be rendered.`,
        );
      } else {
        setPreviewError(null);
      }
      const nextPreviews: Record<string, string> = {};
      for (const result of results) {
        if ("url" in result && typeof result.url === "string") {
          nextPreviews[result.id] = result.url;
        }
      }
      setPreviews(nextPreviews);
    });

    return () => {
      cancelled = true;
    };
  }, [api, filteredIcons]);

  return (
    <div className="teaching-studio">
      <button
        aria-expanded={isOpen}
        className="teaching-studio__toggle"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        <span aria-hidden="true">✦</span> Teaching studio
      </button>

      {isOpen && (
        <section
          aria-label="Teaching studio tools"
          className="teaching-studio__panel"
        >
          <header className="teaching-studio__header">
            <div>
              <p className="teaching-studio__eyebrow">YOUR CLASSROOM CANVAS</p>
              <h1>Make ideas click.</h1>
              <p className="teaching-studio__subtitle">
                Build clear, colorful lessons together.
              </p>
            </div>
            <button
              aria-label="Close teaching studio"
              className="teaching-studio__close"
              onClick={() => setIsOpen(false)}
              type="button"
            >
              ×
            </button>
          </header>

          <div className="teaching-studio__section">
            <h2>Icon catalog</h2>
            <label className="teaching-studio__search">
              <span aria-hidden="true">⌕</span>
              <input
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search pod, sidecar, AWS, Python..."
                type="search"
                value={query}
              />
            </label>
            <select
              aria-label="Filter icons by category"
              onChange={(event) => setCategory(event.target.value)}
              value={category}
            >
              <option>All categories</option>
              {collections.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <p className="teaching-studio__result-count" aria-live="polite">
              {filteredIcons.length === 40
                ? "Showing the first 40 matches"
                : `${filteredIcons.length} icon${filteredIcons.length === 1 ? "" : "s"} found`}
            </p>
            <div aria-live="polite" className="teaching-studio__results">
              {filteredIcons.map(
                ({ category: group, collection, description, item, keywords, name }) => (
                <button
                  className="teaching-studio__icon-result"
                  key={item.id}
                  onClick={() => insertElements(api, item.elements)}
                  title={`Add ${name} to the canvas`}
                  type="button"
                >
                  <span className="teaching-studio__icon-preview">
                    {previews[item.id] ? (
                      <img alt="" src={previews[item.id]} />
                    ) : (
                      <span aria-hidden="true">◈</span>
                    )}
                  </span>
                  <span className="teaching-studio__icon-copy">
                    <strong>{name}</strong>
                    <small>
                      {group} · {collection}
                    </small>
                    <span>{description}</span>
                    <small className="teaching-studio__keywords">
                      {keywords
                        .filter(
                          (keyword) =>
                            keyword.toLowerCase() !== name.toLowerCase() &&
                            keyword.toLowerCase() !== collection.toLowerCase(),
                        )
                        .slice(0, 3)
                        .join(" · ")}
                    </small>
                  </span>
                  <span aria-hidden="true" className="teaching-studio__add">
                    +
                  </span>
                </button>
                ),
              )}
              {filteredIcons.length === 0 && (
                <p className="teaching-studio__empty">
                  No icons found. Try another keyword or category.
                </p>
              )}
            </div>
            {previewError && (
              <p className="teaching-studio__hint" role="status">
                {previewError} Their names and descriptions are still available.
              </p>
            )}
          </div>

          <div className="teaching-studio__section">
            <h2>Start a lesson diagram</h2>
            <div className="teaching-studio__template-grid">
              {templates.map(({ title, nodes }) => (
                <button
                  key={title}
                  onClick={() => addTemplate(api, nodes)}
                  type="button"
                >
                  {title}
                </button>
              ))}
            </div>
          </div>

          <div className="teaching-studio__section">
            <h2>Architecture templates</h2>
            <p className="teaching-studio__subtitle">
              Insert complete diagrams with local icons and bound connectors.
            </p>
            <div className="teaching-studio__template-grid">
              <button
                onClick={() => addArchitectureTemplate(api, icons, "gitops")}
                type="button"
              >
                GitOps CI/CD delivery
              </button>
              <button
                onClick={() =>
                  addArchitectureTemplate(api, icons, "aws-kubernetes")
                }
                type="button"
              >
                AWS + Kubernetes platform
              </button>
            </div>
          </div>

          <div className="teaching-studio__section">
            <h2>Drop in a teaching prompt</h2>
            <div className="teaching-studio__prompt-row">
              {teachingPrompts.map(({ title, color }) => (
                <button
                  key={title}
                  onClick={() => addTeachingPrompt(api, title, color)}
                  style={{ backgroundColor: color }}
                  type="button"
                >
                  {title}
                </button>
              ))}
            </div>
          </div>

          <div className="teaching-studio__section">
            <h2>Writing &amp; teaching blocks</h2>
            <select
              aria-label="Choose a writing preset category"
              onChange={(event) => setPresetCategory(event.target.value)}
              value={presetCategory}
            >
              {presetOptions.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <div className="teaching-studio__preset-grid">
              {selectedPresets.map((preset) => (
                <button
                  key={`${preset.category}-${preset.title}`}
                  onClick={() => addWritingPreset(api, preset)}
                  title={`Add ${preset.title} to the canvas`}
                  type="button"
                >
                  {preset.title}
                </button>
              ))}
            </div>
          </div>

          <div className="teaching-studio__section teaching-studio__themes">
            <h2>Board color</h2>
            {boardThemes.map(({ title, color }) => (
              <button
                aria-label={`${title} board`}
                key={title}
                onClick={() =>
                  api.updateScene({ appState: { viewBackgroundColor: color } })
                }
                style={{ backgroundColor: color }}
                title={title}
                type="button"
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ConnectorControls({
  enabled,
  onEnabledChange,
  options,
  onOptionsChange,
}: {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  options: {
    route: ConnectorRoute;
    arrowhead: ConnectorArrowhead;
    label: string;
  };
  onOptionsChange: (options: {
    route: ConnectorRoute;
    arrowhead: ConnectorArrowhead;
    label: string;
  }) => void;
}) {
  return (
    <section aria-label="Smart connector controls" className="connector-controls">
      <button
        aria-pressed={enabled}
        className={enabled ? "is-active" : ""}
        onClick={() => onEnabledChange(!enabled)}
        title="Hover over an element, then drag a connection handle to another element"
        type="button"
      >
        {enabled ? "Connect: on" : "Smart connect"}
      </button>
      <label>
        <span className="sr-only">Connector route</span>
        <select
          onChange={(event) =>
            onOptionsChange({
              ...options,
              route: event.target.value as ConnectorRoute,
            })
          }
          value={options.route}
        >
          <option value="straight">Straight</option>
          <option value="elbow">Elbow</option>
          <option value="curved">Curved (approx.)</option>
        </select>
      </label>
      <label>
        <span className="sr-only">Connector arrowhead</span>
        <select
          onChange={(event) =>
            onOptionsChange({
              ...options,
              arrowhead: event.target.value as ConnectorArrowhead,
            })
          }
          value={options.arrowhead}
        >
          <option value="arrow">Arrowhead</option>
          <option value="triangle">Triangle</option>
          <option value="dot">Dot</option>
          <option value="bar">Bar</option>
          <option value="none">No head</option>
        </select>
      </label>
      <label className="connector-controls__label">
        <span className="sr-only">Connector label</span>
        <input
          onChange={(event) =>
            onOptionsChange({ ...options, label: event.target.value })
          }
          placeholder="Optional label"
          value={options.label}
        />
      </label>
    </section>
  );
}

export default function App() {
  const loadingRef = useRef(false);
  const pendingSceneRef = useRef<Parameters<typeof serializeAsJSON> | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const [api, setApi] = useState<ExcalidrawAPI | null>(null);
  const [icons, setIcons] = useState<IconEntry[]>([]);
  const [elements, setElements] = useState<readonly ExcalidrawElement[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [connectorEnabled, setConnectorEnabled] = useState(false);
  const [connectorOptions, setConnectorOptions] = useState<{
    route: ConnectorRoute;
    arrowhead: ConnectorArrowhead;
    label: string;
  }>({ route: "straight", arrowhead: "arrow", label: "" });
  const [isPresenting, setIsPresenting] = useState(false);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(
    null,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [presentationError, setPresentationError] = useState<string | null>(null);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState("Loading board");

  useEffect(() => {
    const updateFullscreen = () =>
      setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  const savePendingScene = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const snapshot = pendingSceneRef.current;
    pendingSceneRef.current = null;
    if (!snapshot) {
      return;
    }
    void saveScene(serializeAsJSON(...snapshot))
      .then(() => {
        setPersistenceError(null);
        setSaveStatus("Saved locally");
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        setPersistenceError(message);
        setSaveStatus("Save failed");
      });
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", savePendingScene);
    return () => {
      window.removeEventListener("pagehide", savePendingScene);
      savePendingScene();
    };
  }, [savePendingScene]);

  const loadInitialData = useCallback(async () => {
    try {
      const savedScene = await loadSavedScene();
      if (!savedScene) {
        setSaveStatus("No saved board");
        return {
          appState: {
            currentItemStrokeColor: "#F1F5F9",
            viewBackgroundColor: "#111318",
          },
        };
      }

      const parsed: unknown = JSON.parse(savedScene);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("elements" in parsed) ||
        !Array.isArray(parsed.elements)
      ) {
        throw new Error("The saved board data is malformed.");
      }
      const restored = restore(
        parsed as Pick<ImportedDataState, "appState" | "elements" | "files">,
        null,
        null,
      );
      setSaveStatus("Saved locally");
      return restored;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setPersistenceError(message);
      setSaveStatus("Load failed");
      return {
        appState: {
          currentItemStrokeColor: "#F1F5F9",
          viewBackgroundColor: "#111318",
        },
      };
    }
  }, []);

  const handleCanvasChange = useCallback(
    (
      nextElements: Parameters<typeof serializeAsJSON>[0],
      appState: Parameters<typeof serializeAsJSON>[1],
      files: Parameters<typeof serializeAsJSON>[2],
    ) => {
      setElements(nextElements);
      setSelectedIds(
        Object.entries(appState.selectedElementIds ?? {})
          .filter(([, isSelected]) => isSelected)
          .map(([id]) => id),
      );
      pendingSceneRef.current = [nextElements, appState, files, "local"];
      setSaveStatus("Unsaved changes");
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(savePendingScene, 700);
    },
    [savePendingScene],
  );

  const handleExcalidrawAPI = useCallback((excalidrawApi: ExcalidrawAPI) => {
    setApi(excalidrawApi);
    if (loadingRef.current) {
      return;
    }

    loadingRef.current = true;
    void loadDefaultIconLibraries(excalidrawApi)
      .then(setIcons)
      .catch((error: unknown) => {
        loadingRef.current = false;
        setLibraryError(
          error instanceof Error ? error.message : String(error),
        );
      });
  }, []);

  const setPresentationMode = (presenting: boolean) => {
    setIsPresenting(presenting);
    api?.updateScene({
      appState: {
        viewModeEnabled: presenting,
        zenModeEnabled: presenting,
      },
    });
  };

  const changeZoom = (direction: -1 | 1) => {
    if (!api) {
      return;
    }
    const zoom = api.getAppState().zoom.value;
    api.updateScene({
      appState: {
        zoom: {
          value: Math.max(0.1, Math.min(5, zoom + direction * 0.1)) as ReturnType<
            ExcalidrawAPI["getAppState"]
          >["zoom"]["value"],
        },
      },
    });
  };

  const toggleFullscreen = () => {
    const action = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    void action.catch((error: unknown) => {
      setPresentationError(
        error instanceof Error ? error.message : String(error),
      );
    });
  };

  return (
    <div className={`app-shell${isPresenting ? " is-presenting" : ""}`}>
      <Excalidraw
        initialData={loadInitialData}
        onChange={handleCanvasChange}
        theme="dark"
        excalidrawAPI={handleExcalidrawAPI}
      />
      {api && icons.length > 0 && (
        <TeachingStudio api={api} icons={icons} />
      )}
      {api && (
        <>
          <SmartConnectorLayer
            api={api}
            elements={elements}
            enabled={connectorEnabled && !isPresenting}
            highlightedElementId={highlightedElementId}
            options={connectorOptions}
          />
          <ConnectorControls
            enabled={connectorEnabled}
            onEnabledChange={setConnectorEnabled}
            onOptionsChange={setConnectorOptions}
            options={connectorOptions}
          />
          <WritingToolbar api={api} elements={elements} selectedIds={selectedIds} />
          <div className="presentation-entry">
            <button
              onClick={() => {
                if (selectedIds.length) {
                  setHighlightedElementId((current) =>
                    current === selectedIds[0] ? null : selectedIds[0],
                  );
                }
              }}
              disabled={!selectedIds.length}
              title="Highlight the selected element during presentation"
              type="button"
            >
              {highlightedElementId === selectedIds[0]
                ? "Clear highlight"
                : "Highlight selected"}
            </button>
            <button
              onClick={() => setPresentationMode(true)}
              title="Hide editing controls and present the board"
              type="button"
            >
              Present
            </button>
          </div>
          {isPresenting && (
            <div aria-label="Presentation controls" className="presentation-bar">
              <button onClick={() => changeZoom(-1)} title="Zoom out" type="button">
                −
              </button>
              <button onClick={() => changeZoom(1)} title="Zoom in" type="button">
                +
              </button>
              <button onClick={toggleFullscreen} type="button">
                {isFullscreen ? "Exit full screen" : "Full screen"}
              </button>
              <button onClick={() => setPresentationMode(false)} type="button">
                Exit presentation
              </button>
            </div>
          )}
        </>
      )}
      {libraryError && (
        <p className="app-error" role="alert">
          Unable to load icon libraries: {libraryError}
        </p>
      )}
      {presentationError && (
        <p className="app-error" role="alert">
          Unable to change full-screen mode: {presentationError}
        </p>
      )}
      {persistenceError && (
        <p className="app-error app-error--persistence" role="alert">
          Local board save/load failed: {persistenceError}
        </p>
      )}
      <p aria-live="polite" className="save-status">
        {saveStatus}
      </p>
    </div>
  );
}
