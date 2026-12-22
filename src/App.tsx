import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  Excalidraw,
  exportToSvg,
  FONT_FAMILY,
  getCommonBounds,
  getDataURL,
  loadLibraryFromBlob,
  restore,
  serializeAsJSON,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import "@excalidraw/excalidraw/index.css";
import "./App.css";
import {
  getIconCatalogMetadata,
  ICON_ANCHOR_FLAG,
  matchesIconSearch,
} from "./iconCatalog";
import { addArchitectureTemplate } from "./architectureTemplates";
import HighlightLayer from "./HighlightLayer";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import WritingToolbar from "./WritingToolbar";
import {
  presetGroups,
  teachingPresets,
  type WritingPreset,
} from "./writingPresets";
import { loadSavedBoard, saveBoard, type SavedBoard } from "./sceneStorage";
import { technologyIcons } from "./technologyIcons";
import { findKubernetesIcon, kubernetesIcons } from "./kubernetesIcons";
import { loadLocalAwsIcons } from "./localAwsIcons";
import { wrapIconLabel } from "./iconLabels";
import { exportCurrentJpeg, printAllPages } from "./exportBoard";

type IconEntry = {
  id: string;
  collection: string;
  category: string;
  description: string;
  keywords: string[];
  item?: Awaited<ReturnType<typeof loadLibraryFromBlob>>[number];
  svg?: string;
  svgUrl?: string;
  darkSvg?: string;
  textOnly?: boolean;
  name: string;
};

type IconPreferences = { favorites: string[]; recent: string[] };

function loadIconPreferences(): { value: IconPreferences; error: string | null } {
  const empty = { favorites: [], recent: [] };
  try {
    const saved = localStorage.getItem("itk-icon-preferences-v1");
    if (!saved) return { value: empty, error: null };
    const parsed: unknown = JSON.parse(saved);
    if (
      typeof parsed !== "object" || parsed === null ||
      !("favorites" in parsed) || !Array.isArray(parsed.favorites) ||
      !parsed.favorites.every((id: unknown) => typeof id === "string") ||
      !("recent" in parsed) || !Array.isArray(parsed.recent) ||
      !parsed.recent.every((id: unknown) => typeof id === "string")
    ) throw new Error("Saved icon preferences are malformed.");
    return { value: { favorites: parsed.favorites, recent: parsed.recent }, error: null };
  } catch (error) {
    return { value: empty, error: error instanceof Error ? error.message : String(error) };
  }
}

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
  { title: "Black", color: "#000000" },
  { title: "Midnight", color: "#111318" },
  { title: "Slate", color: "#151A23" },
  { title: "Ocean", color: "#10202B" },
  { title: "Plum", color: "#211A29" },
  { title: "Forest", color: "#15241F" },
  { title: "Charcoal", color: "#282828" },
  { title: "Gray", color: "#666666" },
  { title: "Paper", color: "#F5F1E8" },
  { title: "White", color: "#FFFFFF" },
  { title: "Light blue", color: "#E5F6FC" },
  { title: "Light purple", color: "#E7EAFB" },
  { title: "Light violet", color: "#F2EAF5" },
  { title: "Light pink", color: "#FCE8EB" },
  { title: "Light yellow", color: "#FCF5DC" },
  { title: "Light green", color: "#EDF5E7" },
];

const ICON_DRAG_TYPE = "application/x-itkdraw-icon";

function colorLuminance(color: string) {
  const shortHex = /^#([\da-f])([\da-f])([\da-f])$/i.exec(color);
  const normalized = shortHex
    ? `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`
    : color;
  const rgb = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(normalized);
  if (!rgb) return null;
  const channels = rgb.slice(1).map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function legibleIconStroke(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  background: string,
) {
  const foreground = colorLuminance(element.strokeColor);
  const canvas = colorLuminance(background);
  if (foreground === null || canvas === null) return element.strokeColor;

  const isNeutral = foreground < 0.03 || foreground > 0.9;
  if (!isNeutral) return element.strokeColor;

  const [x1, y1, x2, y2] = getCommonBounds([element]);
  const backdrops = elements.filter((candidate) =>
    candidate.id !== element.id &&
    (candidate.type === "rectangle" || candidate.type === "ellipse" || candidate.type === "diamond") &&
    candidate.fillStyle === "solid" &&
    candidate.backgroundColor !== "transparent" &&
    candidate.x <= x1 && candidate.y <= y1 &&
    candidate.x + candidate.width >= x2 && candidate.y + candidate.height >= y2,
  );
  const ownFill =
    element.type !== "text" && element.fillStyle === "solid"
      ? colorLuminance(element.backgroundColor)
      : null;
  const backdrop = backdrops.at(-1);
  const surface = ownFill ?? (backdrop ? colorLuminance(backdrop.backgroundColor) : null) ?? canvas;
  const ratio = (Math.max(foreground, surface) + 0.05) / (Math.min(foreground, surface) + 0.05);
  if (ratio >= (element.type === "text" ? 4.5 : 3)) return element.strokeColor;
  return surface < 0.18 ? "#f1f5f9" : "#1e293b";
}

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
        const official = metadata.category === "Kubernetes"
          ? findKubernetesIcon(sourceName)
          : undefined;
        return {
          id: `legacy:${filePath}:${item.id}`,
          collection,
          ...metadata,
          name: official?.name ?? metadata.name,
          keywords: official ? [...metadata.keywords, ...official.aliases, "k8s"] : metadata.keywords,
          svg: official?.svg,
          item: { ...item, name: official?.name ?? metadata.name },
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

  const uniqueLegacy = new Map<string, IconEntry>();
  for (const entry of iconEntries) {
    const key = `${entry.category}:${entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
    if (!uniqueLegacy.has(key)) uniqueLegacy.set(key, entry);
  }
  const technologyEntries: IconEntry[] = technologyIcons.map((icon) => ({
    id: `technology:${icon.id}`,
    name: icon.name,
    category: icon.category,
    collection: "Technology",
    description: icon.svg ? "Technology logo" : "Logo unavailable; insert a text label",
    keywords: icon.aliases,
    svg: icon.svg,
    darkSvg: icon.darkSvg,
    textOnly: !icon.svg,
  }));
  const additionalKubernetes: IconEntry[] = kubernetesIcons
    .filter(({ legacyName }) => !legacyName)
    .map((icon) => ({
      id: `kubernetes:${icon.file}`,
      name: icon.name,
      category: "Kubernetes",
      collection: "Kubernetes",
      description: "Official Kubernetes architecture icon.",
      keywords: [...icon.aliases, "k8s"],
      svg: icon.svg,
    }));
  const localAws = await loadLocalAwsIcons(import.meta.env.BASE_URL);
  const normalizedName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const usedLocalAws = new Set<string>();
  const legacyEntries = [...uniqueLegacy.values()].map((entry) => {
    if (entry.category !== "AWS") return entry;
    const match = localAws.find((icon) =>
      [icon.name, ...icon.keywords].some((name) => normalizedName(name) === normalizedName(entry.name)),
    );
    if (!match || usedLocalAws.has(match.id)) return entry;
    usedLocalAws.add(match.id);
    return {
      ...entry,
      name: match.name,
      keywords: [...entry.keywords, ...match.keywords, entry.name],
      svgUrl: match.svgUrl,
    };
  });
  return {
    icons: [
      ...technologyEntries.filter(({ svg }) => svg),
      ...legacyEntries.filter(({ svg, svgUrl }) => svg || svgUrl),
      ...additionalKubernetes,
      ...localAws.filter(({ id }) => !usedLocalAws.has(id)),
      ...legacyEntries.filter(({ svg, svgUrl }) => !svg && !svgUrl),
      ...technologyEntries.filter(({ textOnly }) => textOnly),
    ],
    libraryItems: iconEntries.map(({ item }) => item),
  };
}

async function insertIcon(
  api: ExcalidrawAPI,
  icon: IconEntry,
  dropPosition?: { clientX: number; clientY: number },
  isCurrentPage: () => boolean = () => true,
) {
  const appState = api.getAppState();
  const position = viewportCoordsToSceneCoords(
    dropPosition ?? {
      clientX: appState.offsetLeft + appState.width / 2,
      clientY: appState.offsetTop + appState.height / 2,
    },
    appState,
  );
  let inserted: ExcalidrawElement[];
  if (icon.textOnly) {
    inserted = convertToExcalidrawElements([{
      type: "text",
      x: position.x,
      y: position.y,
      text: icon.name,
      fontSize: 24,
      strokeColor: (colorLuminance(appState.viewBackgroundColor) ?? 0) < 0.18 ? "#f1f5f9" : "#1e293b",
    }]);
  } else if (icon.item && !icon.svg && !icon.svgUrl) {
    const elements = icon.item.elements;
    if (!elements.length) throw new Error(`The ${icon.name} icon is empty.`);
    const [minX, minY, maxX, maxY] = getCommonBounds(elements);
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const x = position.x - width / 2;
    const y = position.y - height / 2;
    const canvasLuminance = colorLuminance(appState.viewBackgroundColor);
    const prepared = elements.map((element) => {
      const stroke = colorLuminance(element.strokeColor);
      const fill = colorLuminance(element.backgroundColor);
      return element.type === "rectangle" && element.fillStyle === "cross-hatch" &&
        canvasLuminance !== null && canvasLuminance < 0.18 &&
        stroke !== null && stroke < 0.03 && fill !== null &&
        (fill + 0.05) / (stroke + 0.05) >= 3
        ? { ...element, fillStyle: "solid" as const }
        : element;
    });
    const elementIds = new Map(prepared.map((element) => [element.id, crypto.randomUUID()]));
    const groupIds = new Map<string, string>();
    for (const element of prepared) {
      for (const groupId of element.groupIds) {
        if (!groupIds.has(groupId)) groupIds.set(groupId, crypto.randomUUID());
      }
    }
    const iconGroupId = crypto.randomUUID();
    const [anchor] = convertToExcalidrawElements([{
      type: "rectangle",
      x,
      y,
      width,
      height,
      strokeColor: "transparent",
      backgroundColor: "transparent",
      roughness: 0,
      customData: { [ICON_ANCHOR_FLAG]: true },
    }]);
    const cloned: ExcalidrawElement[] = prepared.map((element) => ({
      ...element,
      id: elementIds.get(element.id)!,
      index: null,
      strokeColor: legibleIconStroke(element, prepared, appState.viewBackgroundColor),
      x: x + element.x - minX,
      y: y + element.y - minY,
      groupIds: [...element.groupIds.map((id) => groupIds.get(id)!), iconGroupId],
      frameId: element.frameId ? elementIds.get(element.frameId) ?? null : null,
      boundElements: element.boundElements
        ?.filter(({ id }) => elementIds.has(id))
        .map((bound) => ({ ...bound, id: elementIds.get(bound.id)! })) ?? null,
      ...(element.type === "text"
        ? { containerId: element.containerId ? elementIds.get(element.containerId) ?? null : null }
        : {}),
      ...("startBinding" in element
        ? {
            startBinding: element.startBinding && elementIds.has(element.startBinding.elementId)
              ? { ...element.startBinding, elementId: elementIds.get(element.startBinding.elementId)! }
              : null,
          }
        : {}),
      ...("endBinding" in element
        ? {
            endBinding: element.endBinding && elementIds.has(element.endBinding.elementId)
              ? { ...element.endBinding, elementId: elementIds.get(element.endBinding.elementId)! }
              : null,
          }
        : {}),
    }));
    inserted = [{ ...anchor, groupIds: [iconGroupId] }, ...cloned];
  } else {
    let svg = (colorLuminance(appState.viewBackgroundColor) ?? 0) < 0.18
      ? icon.darkSvg ?? icon.svg
      : icon.svg;
    if (icon.svgUrl) {
      let response: Response;
      try {
        response = await fetch(icon.svgUrl);
      } catch (error) {
        throw new Error(`Could not load ${icon.name} from the local icon library: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!response.ok) throw new Error(`Could not load ${icon.name}: ${response.status}`);
      svg = await response.text();
    }
    let width = 120;
    let height = 120;
    if (svg) {
      const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
      if (root.localName !== "svg" || root.querySelector("parsererror")) {
        throw new Error(`The ${icon.name} icon is not a valid SVG.`);
      }
      const viewBox = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
      const sourceWidth = viewBox?.[2] ?? Number.parseFloat(root.getAttribute("width") ?? "");
      const sourceHeight = viewBox?.[3] ?? Number.parseFloat(root.getAttribute("height") ?? "");
      if (sourceWidth > 0 && sourceHeight > 0) {
        const scale = 120 / Math.max(sourceWidth, sourceHeight);
        width = sourceWidth * scale;
        height = sourceHeight * scale;
      }
    }
    if (!svg) throw new Error(`The ${icon.name} logo is unavailable.`);
    const id = crypto.randomUUID() as FileId;
    const dataURL = await getDataURL(new Blob([svg], { type: "image/svg+xml" }));
    if (!isCurrentPage()) throw new Error("The page changed before the icon could be inserted.");
    api.addFiles([{ id, dataURL, mimeType: "image/svg+xml", created: Date.now() }]);
    inserted = convertToExcalidrawElements([{
      type: "image",
      x: position.x - width / 2,
      y: position.y - height / 2,
      width,
      height,
      fileId: id,
      status: "saved",
    }]);
  }

  if (!isCurrentPage()) throw new Error("The page changed before the icon could be inserted.");
  if (!icon.textOnly) {
    const [minX, , maxX, maxY] = getCommonBounds(inserted);
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("Could not measure the icon label.");
    context.font = "14px Helvetica, sans-serif";
    const text = wrapIconLabel(icon.name, Math.max(160, maxX - minX), (value) => context.measureText(value).width);
    const [label] = convertToExcalidrawElements([{
      type: "text",
      x: 0,
      y: maxY + 8,
      text,
      fontSize: 14,
      fontFamily: FONT_FAMILY.Helvetica,
      textAlign: "center",
      strokeColor: (colorLuminance(appState.viewBackgroundColor) ?? 0) < 0.18 ? "#f1f5f9" : "#1e293b",
    }]);
    const groupId = crypto.randomUUID();
    inserted = [
      ...inserted.map((element) => ({ ...element, groupIds: [...element.groupIds, groupId] })),
      { ...label, x: (minX + maxX - label.width) / 2, groupIds: [groupId] },
    ];
  }
  api.updateScene({
    elements: [...api.getSceneElements(), ...inserted],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (!dropPosition) {
    api.scrollToContent(inserted, { fitToContent: false, duration: 250 });
  }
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

function IconLibrary({
  api,
  icons,
  favorites,
  recent,
  onInsert,
  onFavorite,
  preferenceError,
}: {
  api: ExcalidrawAPI;
  icons: IconEntry[];
  favorites: string[];
  recent: string[];
  onInsert: (icon: IconEntry, position?: { clientX: number; clientY: number }) => void;
  onFavorite: (id: string) => void;
  preferenceError: string | null;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All categories");
  const [visibleCount, setVisibleCount] = useState(24);
  const [presetCategory, setPresetCategory] = useState("Typography");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewCacheRef = useRef<Record<string, string>>({});
  const collections = useMemo(
    () => [...new Set(icons.map((icon) => icon.category))].sort(),
    [icons],
  );
  const matchingIcons = useMemo(() => {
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
      );
  }, [category, icons, query]);
  const favoriteIcons = useMemo(
    () => favorites.flatMap((id) => matchingIcons.find((icon) => icon.id === id) ?? []),
    [favorites, matchingIcons],
  );
  const recentIcons = useMemo(
    () => recent.filter((id) => !favorites.includes(id)).flatMap((id) => matchingIcons.find((icon) => icon.id === id) ?? []),
    [recent, favorites, matchingIcons],
  );
  const remainingIcons = useMemo(
    () => matchingIcons.filter((icon) => !favorites.includes(icon.id) && !recent.includes(icon.id)),
    [matchingIcons, favorites, recent],
  );
  const visibleIcons = useMemo(
    () => remainingIcons.slice(0, visibleCount),
    [remainingIcons, visibleCount],
  );
  const previewIcons = useMemo(
    () => [...new Map([...visibleIcons, ...favoriteIcons, ...recentIcons].map((icon) => [icon.id, icon])).values()],
    [visibleIcons, favoriteIcons, recentIcons],
  );
  const presetOptions = [
    ...presetGroups.map(({ title }) => title),
    ...Object.keys(teachingPresets),
  ];
  const selectedPresets =
    presetGroups.find(({ title }) => title === presetCategory)?.items ??
    teachingPresets[presetCategory] ??
    [];
  const architectureIcons = icons.filter(
    (icon): icon is IconEntry & { item: NonNullable<IconEntry["item"]> } => Boolean(icon.item),
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    void Promise.all(
      previewIcons.filter(({ id, item, svg, svgUrl }) => item && !svg && !svgUrl && !previewCacheRef.current[id]).map(async ({ id, item }) => {
        try {
          const svg = await exportToSvg({
            elements: item!.elements,
            files: api.getFiles(),
            appState: { exportBackground: false },
            exportPadding: 8,
            reuseImages: true,
          });
          return {
            id,
            url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`,
          };
        } catch (error) {
          return {
            id,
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
      for (const result of results) {
        if ("url" in result && typeof result.url === "string") {
          previewCacheRef.current[result.id] = result.url;
        }
      }
      setPreviews({ ...previewCacheRef.current });
    });

    return () => {
      cancelled = true;
    };
  }, [api, isOpen, previewIcons]);

  const renderIcons = (items: IconEntry[]) => (
    <div className="teaching-studio__results">
      {items.map((icon) => (
        <div className="teaching-studio__icon-card" key={icon.id}>
          <button
            aria-label={`Add ${icon.name}${icon.textOnly ? " as text" : ""}`}
            className="teaching-studio__icon-result"
            draggable
            onClick={() => onInsert(icon)}
            onDragStart={(event) => {
              event.dataTransfer.setData(ICON_DRAG_TYPE, icon.id);
              event.dataTransfer.effectAllowed = "copy";
            }}
            title={icon.textOnly ? "Logo unavailable; click or drag to insert a text label" : `Click or drag ${icon.name} onto the canvas`}
            type="button"
          >
            <span className={`teaching-studio__icon-preview${icon.darkSvg ? " teaching-studio__icon-preview--dark" : ""}`}>
              {icon.textOnly ? (
                <span className="teaching-studio__text-preview">Aa</span>
              ) : icon.svg || icon.svgUrl || previews[icon.id] ? (
                <img alt="" src={icon.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon.darkSvg ?? icon.svg)}` : icon.svgUrl ?? previews[icon.id]} />
              ) : (
                <span aria-hidden="true">◈</span>
              )}
            </span>
            <span className="teaching-studio__icon-copy">
              <strong>{icon.name}</strong>
              <small>{icon.category}{icon.item && !icon.svg && !icon.svgUrl ? " · Legacy" : ""}</small>
              {icon.textOnly && <small className="teaching-studio__unavailable">Logo unavailable · text only</small>}
            </span>
          </button>
          <button
            aria-label={`${favorites.includes(icon.id) ? "Remove" : "Add"} ${icon.name} ${favorites.includes(icon.id) ? "from" : "to"} favorites`}
            aria-pressed={favorites.includes(icon.id)}
            className="teaching-studio__favorite"
            onClick={() => onFavorite(icon.id)}
            title={favorites.includes(icon.id) ? "Remove from favorites" : "Add to favorites"}
            type="button"
          >
            {favorites.includes(icon.id) ? "★" : "☆"}
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <div className="teaching-studio">
      <button
        aria-expanded={isOpen}
        className="teaching-studio__toggle"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        <span aria-hidden="true">◈</span> Icons &amp; templates
      </button>

      {isOpen && (
        <section
          aria-label="Icons and templates"
          className="teaching-studio__panel"
        >
          <header className="teaching-studio__header">
            <div>
              <p className="teaching-studio__eyebrow">YOUR CREATIVE TOOLKIT</p>
              <h1>Icons &amp; templates</h1>
            </div>
            <button
              aria-label="Close icons and templates"
              className="teaching-studio__close"
              onClick={() => setIsOpen(false)}
              type="button"
            >
              ×
            </button>
          </header>

          <div className="teaching-studio__section">
            <label className="teaching-studio__search">
              <span aria-hidden="true">⌕</span>
              <input
                onChange={(event) => {
                  setQuery(event.target.value);
                  setVisibleCount(24);
                }}
                placeholder="Search pod, sidecar, AWS, Python..."
                type="search"
                value={query}
              />
            </label>
            <select
              aria-label="Filter icons by category"
              onChange={(event) => {
                setCategory(event.target.value);
                setVisibleCount(24);
              }}
              value={category}
            >
              <option>All categories</option>
              {collections.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            {preferenceError && <p className="teaching-studio__hint" role="alert">Icon preferences could not be saved or loaded: {preferenceError}</p>}
            {favoriteIcons.length > 0 && <><h3>Favorites</h3>{renderIcons(favoriteIcons)}</>}
            {recentIcons.length > 0 && <><h3>Recently used</h3>{renderIcons(recentIcons)}</>}
            <p className="teaching-studio__result-count" aria-live="polite">
              {remainingIcons.length > visibleIcons.length
                ? `Showing ${visibleIcons.length} of ${remainingIcons.length} other icons`
                : `${matchingIcons.length} result${matchingIcons.length === 1 ? "" : "s"} found`}
            </p>
            {renderIcons(visibleIcons)}
            {matchingIcons.length === 0 && <p className="teaching-studio__empty">No icons found. Try another keyword or category.</p>}
            {visibleIcons.length < remainingIcons.length && (
              <button
                className="teaching-studio__more"
                onClick={() => setVisibleCount((count) => count + 24)}
                type="button"
              >
                Show more icons
              </button>
            )}
            {previewError && (
              <p className="teaching-studio__hint" role="status">
                {previewError} Their names and descriptions are still available.
              </p>
            )}
          </div>

          <div className="teaching-studio__section">
            <h2>Start a diagram</h2>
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
                onClick={() => addArchitectureTemplate(api, architectureIcons, "gitops")}
                type="button"
              >
                GitOps CI/CD delivery
              </button>
              <button
                onClick={() =>
                  addArchitectureTemplate(api, architectureIcons, "aws-kubernetes")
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

          <p className="teaching-studio__hint">
            Jenkins artwork: <a href="https://www.jenkins.io/" target="_blank" rel="noreferrer">Jenkins project</a>, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>.
          </p>
        </section>
      )}
    </div>
  );
}

function CanvasColors({
  api,
  color,
  gridStyle,
  onGridStyleChange,
}: {
  api: ExcalidrawAPI;
  color: string;
  gridStyle: "none" | "dots" | "line";
  onGridStyleChange: (style: "none" | "dots" | "line") => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const setColor = (viewBackgroundColor: string) => {
    api.updateScene({
      appState: { viewBackgroundColor },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };
  const inputColor = /^#[\da-f]{6}$/i.test(color) ? color : "#111318";

  return (
    <div className="canvas-colors">
      {isOpen && (
        <section aria-label="Canvas background colors" className="canvas-colors__panel">
          <strong>Canvas background</strong>
          <p>Changes the background, not your drawings.</p>
          <div className="canvas-colors__grid">
            {boardThemes.map(({ title, color: preset }) => (
              <button
                aria-label={`${title} canvas background`}
                aria-pressed={color.toLowerCase() === preset.toLowerCase()}
                className="canvas-colors__swatch"
                key={preset}
                onClick={() => setColor(preset)}
                title={title}
                type="button"
              >
                <span style={{ backgroundColor: preset }} />
                <small>{title}</small>
              </button>
            ))}
          </div>
          <label className="canvas-colors__custom">
            Custom color
            <input
              aria-label="Custom canvas background color"
              onChange={(event) => setColor(event.target.value)}
              type="color"
              value={inputColor}
            />
          </label>
          <div className="canvas-colors__grid-settings">
            <strong>Grid</strong>
            <div aria-label="Grid style" className="canvas-colors__grid-options">
              {([
                ["none", "None"],
                ["line", "Lines"],
                ["dots", "Dots"],
              ] as const).map(([style, label]) => (
                <button
                  aria-pressed={gridStyle === style}
                  key={style}
                  onClick={() => onGridStyleChange(style)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="canvas-colors__snap">
              <span>Snap to grid</span>
              <input
                checked={gridStyle === "line"}
                onChange={(event) => onGridStyleChange(event.target.checked ? "line" : "none")}
                type="checkbox"
              />
            </label>
            <p>Snapping uses the line grid. Dots are a visual overlay and may appear over objects.</p>
          </div>
        </section>
      )}
      <button
        aria-expanded={isOpen}
        className="canvas-colors__toggle"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        <span aria-hidden="true" style={{ backgroundColor: color }} />
        Canvas &amp; grid
      </button>
    </div>
  );
}

export default function App() {
  const loadingRef = useRef(false);
  const libraryItemsRef = useRef<Awaited<ReturnType<typeof loadLibraryFromBlob>>>([]);
  const boardRef = useRef<SavedBoard | null>(null);
  const pendingSceneRef = useRef<{
    pageId: string;
    snapshot: Parameters<typeof serializeAsJSON>;
  } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveRevisionRef = useRef(0);
  const [board, setBoard] = useState<SavedBoard | null>(null);
  const [api, setApi] = useState<ExcalidrawAPI | null>(null);
  const [icons, setIcons] = useState<IconEntry[]>([]);
  const [initialPreferences] = useState(loadIconPreferences);
  const [iconPreferences, setIconPreferences] = useState(initialPreferences.value);
  const iconPreferencesRef = useRef(iconPreferences);
  const [preferenceError, setPreferenceError] = useState(initialPreferences.error);
  const [elements, setElements] = useState<readonly ExcalidrawElement[]>([]);
  const [canvasColor, setCanvasColor] = useState("#111318");
  const [gridView, setGridView] = useState({
    snap: false,
    size: 20,
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isPresenting, setIsPresenting] = useState(false);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(
    null,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [presentationError, setPresentationError] = useState<string | null>(null);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState("Loading board");
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const saveIconPreferences = useCallback((next: IconPreferences) => {
    iconPreferencesRef.current = next;
    setIconPreferences(next);
    try {
      localStorage.setItem("itk-icon-preferences-v1", JSON.stringify(next));
      setPreferenceError(null);
    } catch (error) {
      setPreferenceError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const toggleFavorite = useCallback((id: string) => {
    const current = iconPreferencesRef.current;
    saveIconPreferences({
      ...current,
      favorites: current.favorites.includes(id)
        ? current.favorites.filter((favorite) => favorite !== id)
        : [...current.favorites, id],
    });
  }, [saveIconPreferences]);

  const addIcon = useCallback((icon: IconEntry, position?: { clientX: number; clientY: number }) => {
    if (!api || !boardRef.current) return;
    const pageId = boardRef.current.activePageId;
    void insertIcon(api, icon, position, () => boardRef.current?.activePageId === pageId)
      .then(() => {
        setLibraryError(null);
        const current = iconPreferencesRef.current;
        saveIconPreferences({ ...current, recent: [icon.id, ...current.recent.filter((id) => id !== icon.id)].slice(0, 12) });
      })
      .catch((error: unknown) => setLibraryError(error instanceof Error ? error.message : String(error)));
  }, [api, saveIconPreferences]);

  const exportBoard = useCallback(async (format: "jpeg" | "pdf") => {
    const current = boardRef.current;
    if (!api || !current) return;
    setExporting(true);
    setExportError(null);
    try {
      if (format === "jpeg") await exportCurrentJpeg(current, api);
      else await printAllPages(current, api);
      setExportOpen(false);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
    } finally {
      setExporting(false);
    }
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    void loadSavedBoard()
      .then((savedBoard) => {
        for (const page of savedBoard.pages) {
          if (!page.scene) continue;
          const parsed: unknown = JSON.parse(page.scene);
          if (
            typeof parsed !== "object" || parsed === null ||
            !("elements" in parsed) || !Array.isArray(parsed.elements)
          ) {
            throw new Error(`The saved data for "${page.name}" is malformed.`);
          }
          restore(
            parsed as Pick<ImportedDataState, "appState" | "elements" | "files">,
            null,
            null,
          );
        }
        if (cancelled) return;
        boardRef.current = savedBoard;
        setBoard(savedBoard);
        setSaveStatus("Saved locally");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPersistenceError(error instanceof Error ? error.message : String(error));
        setSaveStatus("Load failed");
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const updateFullscreen = () =>
      setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  const persistBoard = useCallback((nextBoard: SavedBoard) => {
    boardRef.current = nextBoard;
    setBoard(nextBoard);
    const revision = ++saveRevisionRef.current;
    setSaveStatus("Saving...");
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(() => saveBoard(nextBoard))
      .then(() => {
        if (revision === saveRevisionRef.current) {
          setPersistenceError(null);
          setSaveStatus("Saved locally");
        }
      })
      .catch((error: unknown) => {
        if (revision === saveRevisionRef.current) {
          setPersistenceError(error instanceof Error ? error.message : String(error));
          setSaveStatus("Save failed");
        }
      });
  }, []);

  const savePendingScene = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const snapshot = pendingSceneRef.current;
    pendingSceneRef.current = null;
    const currentBoard = boardRef.current;
    if (!snapshot || !currentBoard) {
      return;
    }
    persistBoard({
      ...currentBoard,
      pages: currentBoard.pages.map((page) =>
        page.id === snapshot.pageId
          ? { ...page, scene: serializeAsJSON(...snapshot.snapshot) }
          : page,
      ),
    });
  }, [persistBoard]);

  useEffect(() => {
    window.addEventListener("pagehide", savePendingScene);
    return () => {
      window.removeEventListener("pagehide", savePendingScene);
      savePendingScene();
    };
  }, [savePendingScene]);

  const handleCanvasChange = useCallback(
    (
      pageId: string,
      nextElements: Parameters<typeof serializeAsJSON>[0],
      appState: Parameters<typeof serializeAsJSON>[1],
      files: Parameters<typeof serializeAsJSON>[2],
    ) => {
      if (boardRef.current?.activePageId !== pageId || appState.isLoading) return;
      setElements(nextElements);
      if (typeof appState.viewBackgroundColor === "string") {
        setCanvasColor(appState.viewBackgroundColor);
      }
      setGridView((current) => {
        const next = {
          snap: appState.gridModeEnabled ?? current.snap,
          size: appState.gridSize ?? current.size,
          scrollX: appState.scrollX ?? current.scrollX,
          scrollY: appState.scrollY ?? current.scrollY,
          zoom: appState.zoom?.value ?? current.zoom,
        };
        return Object.keys(next).every(
          (key) => next[key as keyof typeof next] === current[key as keyof typeof current],
        ) ? current : next;
      });
      setSelectedIds(
        Object.entries(appState.selectedElementIds ?? {})
          .filter(([, isSelected]) => isSelected)
          .map(([id]) => id),
      );
      pendingSceneRef.current = {
        pageId,
        snapshot: [nextElements, appState, files, "local"],
      };
      saveRevisionRef.current++;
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
      .then(({ icons: loadedIcons, libraryItems }) => {
        libraryItemsRef.current = libraryItems;
        setIcons(loadedIcons);
      })
      .catch((error: unknown) => {
        loadingRef.current = false;
        setLibraryError(
          error instanceof Error ? error.message : String(error),
        );
      });
  }, []);

  useEffect(() => {
    if (!api || !icons.length) return;
    void api.updateLibrary({
      libraryItems: libraryItemsRef.current,
      merge: true,
      prompt: false,
    }).catch((error: unknown) => {
      setLibraryError(error instanceof Error ? error.message : String(error));
    });
  }, [api, icons]);

  const selectPage = (pageId: string) => {
    savePendingScene();
    const current = boardRef.current;
    if (!current || pageId === current.activePageId) return;
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    persistBoard({ ...current, activePageId: pageId });
  };

  const addPage = () => {
    savePendingScene();
    const current = boardRef.current;
    if (!current) return;
    const id = crypto.randomUUID();
    let number = current.pages.length + 1;
    while (current.pages.some((page) => page.name === `Page ${number}`)) number++;
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    persistBoard({
      pages: [...current.pages, { id, name: `Page ${number}`, scene: null }],
      activePageId: id,
    });
  };

  const renamePage = (name: string) => {
    savePendingScene();
    const current = boardRef.current;
    if (!current || !name.trim()) return;
    persistBoard({
      ...current,
      pages: current.pages.map((page) =>
        page.id === current.activePageId ? { ...page, name: name.trim() } : page,
      ),
    });
  };

  const deletePage = () => {
    const current = boardRef.current;
    if (!current || current.pages.length < 2) return;
    const page = current.pages.find(({ id }) => id === current.activePageId)!;
    if (!window.confirm(`Delete "${page.name}"? This cannot be undone.`)) return;
    savePendingScene();
    const latest = boardRef.current!;
    const pages = latest.pages.filter(({ id }) => id !== latest.activePageId);
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    persistBoard({ pages, activePageId: pages[0].id });
  };

  const changeGridStyle = (style: "none" | "dots" | "line") => {
    if (!api) return;
    savePendingScene();
    const current = boardRef.current;
    if (!current) return;
    persistBoard({
      ...current,
      pages: current.pages.map((page) =>
        page.id === current.activePageId
          ? { ...page, gridStyle: style === "dots" ? "dots" : "none" }
          : page,
      ),
    });
    api.updateScene({
      appState: { gridModeEnabled: style === "line" },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const isIconCanvasDrag = (event: DragEvent<HTMLDivElement>) =>
    event.dataTransfer.types.includes(ICON_DRAG_TYPE) &&
    event.target instanceof Element &&
    Boolean(event.target.closest("canvas.excalidraw__canvas.interactive"));

  const handleIconDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!isIconCanvasDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleIconDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!isIconCanvasDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const icon = icons.find(({ id }) => id === event.dataTransfer.getData(ICON_DRAG_TYPE));
    if (!api || !icon) {
      setLibraryError("The dragged icon could not be added. Please try again.");
      return;
    }
    addIcon(icon, { clientX: event.clientX, clientY: event.clientY });
  };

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

  const activePage = board?.pages.find(({ id }) => id === board.activePageId);
  const activeGridStyle = gridView.snap ? "line" : activePage?.gridStyle === "dots" ? "dots" : "none";
  const isLightBackground = (colorLuminance(canvasColor) ?? 0) > 0.3;
  const gridSpacing = gridView.size * gridView.zoom;
  const gridStyle = {
    "--grid-spacing": `${gridSpacing}px`,
    "--grid-x": `${gridView.scrollX * gridView.zoom - gridSpacing / 2}px`,
    "--grid-y": `${gridView.scrollY * gridView.zoom - gridSpacing / 2}px`,
    "--grid-dot": isLightBackground ? "rgb(0 0 0 / 24%)" : "rgb(255 255 255 / 24%)",
    "--grid-opacity": gridSpacing < 8 ? 0 : 1,
  } as CSSProperties;
  const activePageId = activePage?.id;
  const loadPageData = useCallback(() => {
    const page = boardRef.current?.pages.find(({ id }) => id === activePageId);
    return page?.scene
      ? restore(
          JSON.parse(page.scene) as Pick<ImportedDataState, "appState" | "elements" | "files">,
          null,
          null,
        )
      : {
          appState: {
            currentItemStrokeColor: "#F1F5F9",
            viewBackgroundColor: "#111318",
          },
        };
  }, [activePageId]);
  const onCanvasChange = useCallback((
    nextElements: Parameters<typeof serializeAsJSON>[0],
    appState: Parameters<typeof serializeAsJSON>[1],
    files: Parameters<typeof serializeAsJSON>[2],
  ) => {
    if (activePageId) handleCanvasChange(activePageId, nextElements, appState, files);
  }, [activePageId, handleCanvasChange]);

  return (
    <div
      className={`app-shell${isPresenting ? " is-presenting" : ""}${activeGridStyle === "dots" ? " has-dot-grid" : ""}`}
      onDragOverCapture={handleIconDragOver}
      onDropCapture={handleIconDrop}
      style={gridStyle}
    >
      {activePage && (
        <Excalidraw
          key={activePage.id}
          initialData={loadPageData}
          onChange={onCanvasChange}
          theme="dark"
          excalidrawAPI={handleExcalidrawAPI}
        />
      )}
      {!activePage && (
        <div className="board-loading" role="status">
          {persistenceError ? "Unable to open your board. Your saved data has not been changed." : "Opening your canvas..."}
        </div>
      )}
      {board && activePage && (
        <nav aria-label="Board pages" className="pages-bar">
          <div className="pages-bar__heading">
            <span className="pages-bar__icon" aria-hidden="true">▦</span>
            <span>Pages <small>{board.pages.length}</small></span>
          </div>
          <div className="pages-bar__list">
            {board.pages.map((page) => (
              <button
                aria-current={page.id === activePage.id ? "page" : undefined}
                className={page.id === activePage.id ? "is-active" : ""}
                key={page.id}
                onClick={() => selectPage(page.id)}
                title={page.name}
                type="button"
              >
                {page.name}
              </button>
            ))}
          </div>
          <button aria-label="Add page" className="pages-bar__add" onClick={addPage} title="Add page" type="button">+</button>
          <label className="pages-bar__rename">
            <span className="sr-only">Rename current page</span>
            <input
              defaultValue={activePage.name}
              key={`${activePage.id}-${activePage.name}`}
              onBlur={(event) => {
                if (!event.currentTarget.value.trim()) event.currentTarget.value = activePage.name;
                else renamePage(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  event.currentTarget.value = activePage.name;
                  event.currentTarget.blur();
                }
              }}
              title="Rename current page"
            />
          </label>
          <button aria-label="Delete current page" disabled={board.pages.length < 2} onClick={deletePage} title="Delete current page" type="button">×</button>
        </nav>
      )}
      {api && icons.length > 0 && (
        <IconLibrary api={api} icons={icons} favorites={iconPreferences.favorites} recent={iconPreferences.recent} onInsert={addIcon} onFavorite={toggleFavorite} preferenceError={preferenceError} />
      )}
      {api && (
        <>
          <HighlightLayer
            api={api}
            elements={elements}
            highlightedElementId={highlightedElementId}
          />
          <WritingToolbar api={api} elements={elements} selectedIds={selectedIds} />
          <CanvasColors api={api} color={canvasColor} gridStyle={activeGridStyle} onGridStyleChange={changeGridStyle} />
          <div className="export-menu">
            <button
              aria-expanded={exportOpen}
              disabled={exporting}
              onClick={() => setExportOpen((open) => !open)}
              type="button"
            >
              {exporting ? "Preparing export…" : "Export"}
            </button>
            {exportOpen && (
              <div className="export-menu__options">
                <button disabled={exporting} onClick={() => void exportBoard("jpeg")} type="button">
                  JPEG · current page
                </button>
                <button disabled={exporting} onClick={() => void exportBoard("pdf")} type="button">
                  PDF · all pages
                </button>
                <small>For PDF, choose Save as PDF in the print dialog.</small>
              </div>
            )}
          </div>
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
          Icon library: {libraryError}
          <button onClick={() => setLibraryError(null)} type="button" aria-label="Dismiss icon library error">×</button>
        </p>
      )}
      {exportError && (
        <p className="app-error" role="alert">
          Export failed: {exportError}
          <button onClick={() => setExportError(null)} type="button" aria-label="Dismiss export error">×</button>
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
          {board && <button onClick={() => { savePendingScene(); persistBoard(boardRef.current!); }} type="button">Retry save</button>}
        </p>
      )}
      <p aria-live="polite" className="save-status">
        {saveStatus}
      </p>
    </div>
  );
}
