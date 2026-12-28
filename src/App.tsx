import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  Excalidraw,
  exportToSvg,
  FONT_FAMILY,
  getCommonBounds,
  getDataURL,
  loadLibraryFromBlob,
  MainMenu,
  newElementWith,
  restore,
  sceneCoordsToViewportCoords,
  serializeAsJSON,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import "@excalidraw/excalidraw/index.css";
import "./App.css";
import {
  getIconCatalogMetadata,
  iconSearchRank,
  ICON_ANCHOR_FLAG,
  matchesIconSearch,
} from "./iconCatalog";
import { addArchitectureTemplate } from "./architectureTemplates";
import HighlightLayer from "./HighlightLayer";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import WritingToolbar from "./WritingToolbar";
import PenWidthOption from "./PenWidthOption";
import ExtraColorRows from "./ExtraColorRows";
import CurveEditOption from "./CurveEditOption";
import ConnectOption from "./ConnectOption";
import QuickConnect from "./QuickConnect";
import { createQuickArrow, duplicateQuickConnection, QUICK_PLACEHOLDER_FLAG, targetAt } from "./quickConnection";
import ArrowheadGrid from "./ArrowheadGrid";
import { defaultArrowheads, resetArrowheadsOnToolChange } from "./arrowDefaults";
import {
  loadSavedBoard,
  loadSavedTemplates,
  saveBoard,
  saveBoardAndTemplates,
  saveTemplates,
  type SavedBoard,
  type SavedTemplate,
} from "./sceneStorage";
import { duplicateTemplate, selectedTemplateElements } from "./savedTemplates";
import { technologyIcons } from "./technologyIcons";
import { findKubernetesIcon, kubernetesIcons } from "./kubernetesIcons";
import { loadLocalAwsIcons } from "./localAwsIcons";
import { loadLocalAzureIcons } from "./localAzureIcons";
import { loadLocalSvgIcons } from "./localSvgIcons";
import { loadLocalBrandIcons } from "./localBrandIcons";
import { loadLocalPng } from "./localPng";
import { hasIconNameLabel, wrapIconLabel } from "./iconLabels";
import { exportCurrentJpeg, printAllPages } from "./exportBoard";
import { createBackup, mergeBackup, parseBackup } from "./boardBackup";
import PageManager from "./PageManager";
import CodeBlockEditor from "./CodeBlockEditor";
import CodeBlockResize from "./CodeBlockResize";
import { getCodeBlock } from "./codeBlock";
import TemplatePreview from "./TemplatePreview";

type IconEntry = {
  id: string;
  collection: string;
  category: string;
  description: string;
  keywords: string[];
  item?: Awaited<ReturnType<typeof loadLibraryFromBlob>>[number];
  svg?: string;
  svgUrl?: string;
  imageUrl?: string;
  labelInImage?: boolean;
  darkSvg?: string;
  textOnly?: boolean;
  variant?: string;
  name: string;
};

function iconAnchor(
  elements: readonly ExcalidrawElement[],
  element: ExcalidrawElement | undefined,
  icons: readonly IconEntry[],
) {
  if (!element || element.isDeleted || element.locked || getCodeBlock(element)) return null;
  if (element.customData?.[ICON_ANCHOR_FLAG] && (element.type === "rectangle" || element.type === "image")) return element;
  if (element.type !== "image" || !element.groupIds.length) return null;
  const group = element.groupIds[0];
  const members = elements.filter((item) => !item.isDeleted && item.groupIds.includes(group));
  const images = members.filter((item) => item.type === "image");
  return images.length === 1 && icons.some((icon) => hasIconNameLabel(icon.name, members)) ? element : null;
}

type IconPreferences = { favorites: string[]; recent: string[] };
type LibraryTab = "icons" | "templates";
const ICON_PAGE_SIZE = 40;
const boardMainMenu = (
  <MainMenu>
    <MainMenu.DefaultItems.LoadScene />
    <MainMenu.DefaultItems.SaveToActiveFile />
    <MainMenu.DefaultItems.Export />
    <MainMenu.DefaultItems.SaveAsImage />
    <MainMenu.DefaultItems.SearchMenu />
    <MainMenu.DefaultItems.Help />
    <MainMenu.DefaultItems.ClearCanvas />
    <MainMenu.Separator />
    <MainMenu.DefaultItems.ToggleTheme />
    <MainMenu.DefaultItems.ChangeCanvasBackground />
  </MainMenu>
);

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
const TEMPLATE_DRAG_TYPE = "application/x-itkdraw-template";
type DropPosition = { clientX: number; clientY: number };

function startTemplateDrag(event: DragEvent<HTMLButtonElement>, value: string) {
  event.dataTransfer.setData(TEMPLATE_DRAG_TYPE, value);
  event.dataTransfer.effectAllowed = "copy";
}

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
  const [localAws, localAzure, localBrands, localDevicons] = await Promise.all([
    loadLocalAwsIcons(import.meta.env.BASE_URL),
    loadLocalAzureIcons(import.meta.env.BASE_URL),
    loadLocalBrandIcons(import.meta.env.BASE_URL),
    loadLocalSvgIcons(import.meta.env.BASE_URL, "Devicon"),
  ]);
  const removedLibraryIds = new Set(
    iconEntries.filter(({ category, collection, name }) =>
      (localAws.length > 0 && category === "AWS") ||
      (localAzure.length > 0 && /azure/i.test(collection)) ||
      (localBrands.has("github") && category === "Architecture" && name === "GitHub") ||
      (localBrands.has("docker") && category === "Architecture" && name === "Docker"),
    ).map(({ item }) => item.id),
  );
  const libraryItems = iconEntries.filter(({ item }) => !removedLibraryIds.has(item.id)).map(({ item }) => item);
  await api.updateLibrary({
    libraryItems: (current) => [
      ...current.filter(({ id }) => !removedLibraryIds.has(id) && !libraryItems.some((item) => item.id === id)),
      ...libraryItems,
    ],
    merge: false,
    prompt: false,
  });

  const uniqueLegacy = new Map<string, IconEntry>();
  for (const entry of iconEntries) {
    if (localAzure.length && /azure/i.test(entry.collection)) continue;
    if (localBrands.has("docker") && entry.category === "Architecture" && entry.name === "Docker") continue;
    const key = `${entry.category}:${entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
    if (!uniqueLegacy.has(key)) uniqueLegacy.set(key, entry);
  }
  const technologyBrandUrls = new Map([
    ["openai", localBrands.get("chatgpt")],
    ["anthropic", localBrands.get("claude")],
    ["github-actions", localBrands.get("github-actions")],
    ["terraform", localBrands.get("terraform")],
    ["docker", localBrands.get("docker")],
  ]);
  const technologyEntries: IconEntry[] = technologyIcons.map((icon) => {
    const imageUrl = technologyBrandUrls.get(icon.id);
    return {
      id: `technology:${icon.id}`,
      name: imageUrl && icon.id === "openai" ? "ChatGPT" :
        imageUrl && icon.id === "anthropic" ? "Claude" : icon.name,
      category: icon.category,
      collection: "Technology",
      description: icon.svg || imageUrl ? "Technology logo" : "Logo unavailable; insert a text label",
      keywords: [...icon.aliases, icon.name],
      svg: icon.svg,
      darkSvg: icon.darkSvg,
      imageUrl,
      textOnly: !icon.svg && !imageUrl,
    };
  });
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
  const normalizedName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const usedLocalAws = new Set<string>();
  const legacyEntries = [...uniqueLegacy.values()].flatMap((entry) => {
    if (entry.category === "AWS" && !localAws.length) return [entry];
    if (entry.category === "AWS") {
      const match = localAws.find((icon) =>
        [icon.name, ...icon.keywords].some((name) => normalizedName(name) === normalizedName(entry.name)),
      );
      if (!match || usedLocalAws.has(match.id)) return [];
      usedLocalAws.add(match.id);
      return [{
        ...entry,
        name: match.name,
        keywords: [...entry.keywords, ...match.keywords, entry.name],
        svgUrl: match.svgUrl,
      }];
    }
    if (entry.category === "Architecture" && entry.name === "GitHub" && localBrands.has("github")) {
      return [{ ...entry, imageUrl: localBrands.get("github"), labelInImage: true }];
    }
    return [entry];
  });
  return {
    icons: [
      ...technologyEntries.filter(({ svg, imageUrl }) => svg || imageUrl),
      ...legacyEntries.filter(({ svg, svgUrl }) => svg || svgUrl),
      ...additionalKubernetes,
      ...localDevicons,
      ...localAws.filter(({ id }) => !usedLocalAws.has(id)),
      ...localAzure,
      ...legacyEntries.filter(({ svg, svgUrl }) => !svg && !svgUrl),
      ...technologyEntries.filter(({ textOnly }) => textOnly),
    ],
    libraryItems,
  };
}

async function insertIcon(
  api: ExcalidrawAPI,
  icon: IconEntry,
  dropPosition?: { clientX: number; clientY: number },
  isCurrentPage: () => boolean = () => true,
  replacementId?: string,
) {
  const appState = api.getAppState();
  await document.fonts.load("14px Cascadia");
  const position = viewportCoordsToSceneCoords(
    dropPosition ?? {
      clientX: appState.offsetLeft + appState.width / 2,
      clientY: appState.offsetTop + appState.height / 2,
    },
    appState,
  );
  let inserted: ExcalidrawElement[];
  let insertedLabel: ExcalidrawElement | null = null;
  if (icon.textOnly) {
    inserted = convertToExcalidrawElements([{
      type: "text",
      x: position.x,
      y: position.y,
      text: icon.name,
      fontSize: 24,
      fontFamily: FONT_FAMILY.Cascadia,
      strokeColor: (colorLuminance(appState.viewBackgroundColor) ?? 0) < 0.18 ? "#f1f5f9" : "#1e293b",
    }]);
  } else if (icon.imageUrl) {
    const image = await loadLocalPng(icon.imageUrl);
    const scale = 120 / Math.max(image.width, image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    const id = crypto.randomUUID() as FileId;
    if (!isCurrentPage()) throw new Error("The page changed before the icon could be inserted.");
    api.addFiles([{ id, dataURL: image.dataURL, mimeType: image.mimeType, created: Date.now() }]);
    inserted = convertToExcalidrawElements([{
      type: "image",
      x: position.x - width / 2,
      y: position.y - height / 2,
      width,
      height,
      fileId: id,
      status: "saved",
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
    })).map((element) => {
      if (element.type !== "text" || !hasIconNameLabel(icon.name, [element])) return element;
      const [measured] = convertToExcalidrawElements([{
        type: "text",
        x: element.x,
        y: element.y,
        text: element.text,
        fontSize: element.fontSize,
        fontFamily: FONT_FAMILY.Cascadia,
      }]);
      if (!measured || measured.type !== "text") throw new Error(`Could not measure the ${icon.name} label.`);
      const resize = element.autoResize && !element.containerId;
      const anchor = element.textAlign === "center" ? 0.5 : element.textAlign === "right" ? 1 : 0;
      return {
        ...element,
        fontFamily: FONT_FAMILY.Cascadia,
        x: resize ? element.x + (element.width - measured.width) * anchor : element.x,
        width: resize ? measured.width : element.width,
        height: resize ? measured.height : element.height,
      };
    });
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
  if (!icon.labelInImage && !icon.textOnly && !hasIconNameLabel(icon.name, inserted)) {
    const [minX, , maxX, maxY] = getCommonBounds(inserted);
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("Could not measure the icon label.");
    context.font = "14px Cascadia, monospace";
    const text = wrapIconLabel(icon.name, Math.max(160, maxX - minX), (value) => context.measureText(value).width);
    const [label] = convertToExcalidrawElements([{
      type: "text",
      x: 0,
      y: maxY + 8,
      text,
      fontSize: 14,
      fontFamily: FONT_FAMILY.Cascadia,
      textAlign: "center",
      strokeColor: (colorLuminance(appState.viewBackgroundColor) ?? 0) < 0.18 ? "#f1f5f9" : "#1e293b",
    }]);
    const groupId = crypto.randomUUID();
    insertedLabel = label;
    inserted = [
      ...inserted.map((element) => ({ ...element, groupIds: [...element.groupIds, groupId] })),
      { ...label, x: (minX + maxX - label.width) / 2, groupIds: [groupId] },
    ];
  }
  if (!replacementId) {
    inserted = inserted.map((element) => element.type === "image"
      ? { ...element, customData: { ...element.customData, [ICON_ANCHOR_FLAG]: true } }
      : element);
  }
  if (replacementId) {
    const target = api.getSceneElements().find((element) => element.id === replacementId && !element.isDeleted);
    if (target && (target.type === "image" || target.customData?.[ICON_ANCHOR_FLAG])) {
      if (target.locked || !target.groupIds.length || (target.type !== "image" && target.type !== "rectangle")) {
        throw new Error("The icon is no longer available for replacement.");
      }
      const artwork = insertedLabel ? inserted.filter((element) => element.id !== insertedLabel!.id) : inserted;
      const svg = await exportToSvg({
        elements: artwork,
        files: api.getFiles(),
        appState: { exportBackground: false },
        exportPadding: 0,
        reuseImages: true,
      });
      svg.setAttribute("width", String(target.width));
      svg.setAttribute("height", String(target.height));
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      const dataURL = await getDataURL(new Blob([svg.outerHTML], { type: "image/svg+xml" }));
      if (!isCurrentPage()) throw new Error("The page changed before the icon could be replaced.");
      const current = api.getSceneElements();
      const latest = current.find((element) => element.id === target.id);
      if (!latest || latest.version !== target.version) throw new Error("The icon changed before it could be replaced.");
      const group = target.groupIds[0];
      const removed = current.filter((element) => element.id !== target.id && element.groupIds.includes(group) &&
        !(element.type === "text" && element.containerId === target.id));
      if (removed.some((element) => element.boundElements?.some((binding) => binding.type === "arrow"))) {
        throw new Error("An icon component has its own connected arrow and cannot be replaced.");
      }
      const removedIds = new Set(removed.map((element) => element.id));
      const fileId = crypto.randomUUID() as FileId;
      const anchor = target.type === "image"
        ? newElementWith(target, { fileId, customData: { ...target.customData, [ICON_ANCHOR_FLAG]: true } })
        : newElementWith(target, { customData: { ...target.customData, [ICON_ANCHOR_FLAG]: true } });
      let visual: ExcalidrawElement | null = null;
      if (target.type === "rectangle") {
        [visual] = convertToExcalidrawElements([{
          type: "image", x: target.x, y: target.y, width: target.width, height: target.height,
          angle: target.angle, fileId, status: "saved", groupIds: target.groupIds,
        }]);
      }
      let label: ExcalidrawElement | null = null;
      if (insertedLabel?.type === "text") {
        const scale = target.width / 120;
        const width = insertedLabel.width * scale;
        const height = insertedLabel.height * scale;
        const offset = target.height / 2 + 8 * scale + height / 2;
        label = newElementWith(insertedLabel, {
          x: target.x + target.width / 2 - Math.sin(target.angle) * offset - width / 2,
          y: target.y + target.height / 2 + Math.cos(target.angle) * offset - height / 2,
          width, height, fontSize: insertedLabel.fontSize * scale, angle: target.angle, groupIds: target.groupIds,
        });
      }
      const added = [anchor, ...(visual ? [visual] : []), ...(label ? [label] : [])];
      api.updateScene({
        elements: current.flatMap((element) => element.id === target.id ? added : removedIds.has(element.id) ? [] : [element]),
        appState: { selectedElementIds: Object.fromEntries(added.map((element) => [element.id, true])) },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api.addFiles([{ id: fileId, dataURL, mimeType: "image/svg+xml", created: Date.now() }]);
      return;
    }
    const svg = await exportToSvg({
      elements: inserted,
      files: api.getFiles(),
      appState: { exportBackground: false },
      exportPadding: 0,
      reuseImages: true,
    });
    const dataURL = await getDataURL(new Blob([svg.outerHTML], { type: "image/svg+xml" }));
    if (!isCurrentPage()) throw new Error("The page changed before the icon could be inserted.");
    const elements = api.getSceneElements();
    const placeholder = elements.find((element) => element.id === replacementId && !element.isDeleted);
    if (!placeholder || placeholder.type !== "rectangle" || !placeholder.customData?.[QUICK_PLACEHOLDER_FLAG] ||
        placeholder.locked || placeholder.groupIds.length) {
      throw new Error("The rectangle is no longer available for replacement. Remove it from its group first.");
    }
    const [minX, minY, maxX, maxY] = getCommonBounds(inserted);
    const sourceWidth = maxX - minX;
    const sourceHeight = maxY - minY;
    if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error(`The ${icon.name} icon has no visible size.`);
    const scale = Math.min(placeholder.width / sourceWidth, placeholder.height / sourceHeight);
    const width = sourceWidth * scale;
    const height = sourceHeight * scale;
    const fileId = crypto.randomUUID() as FileId;
    api.addFiles([{ id: fileId, dataURL, mimeType: "image/svg+xml", created: Date.now() }]);
    const groupId = crypto.randomUUID();
    const [image] = convertToExcalidrawElements([{
      type: "image",
      x: placeholder.x + (placeholder.width - width) / 2,
      y: placeholder.y + (placeholder.height - height) / 2,
      width,
      height,
      angle: placeholder.angle,
      fileId,
      status: "saved",
      groupIds: [groupId],
    }]);
    if (!image) throw new Error(`Could not create the ${icon.name} icon.`);
    const anchor = newElementWith(placeholder, {
      strokeColor: "transparent",
      backgroundColor: "transparent",
      groupIds: [groupId],
      customData: { ...placeholder.customData, [QUICK_PLACEHOLDER_FLAG]: false, [ICON_ANCHOR_FLAG]: true },
    });
    api.updateScene({
      elements: elements.flatMap((element) => element.id === anchor.id ? [anchor, image] : [element]),
      appState: { selectedElementIds: { [anchor.id]: true, [image.id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  } else {
    api.updateScene({
      elements: [...api.getSceneElements(), ...inserted],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }
  if (!dropPosition && !replacementId) {
    api.scrollToContent(inserted, { fitToContent: false, duration: 250 });
  }
}

function addTemplateToCanvas(api: ExcalidrawAPI, nodes: string[], dropPosition?: DropPosition) {
  const gap = 48;
  const cardWidth = 190;
  const cardHeight = 104;
  const totalWidth = nodes.length * cardWidth + (nodes.length - 1) * gap;
  const appState = api.getAppState();
  const { width, height, scrollX, scrollY, zoom } = appState;
  const center = dropPosition
    ? viewportCoordsToSceneCoords(dropPosition, appState)
    : { x: (width / 2 - scrollX) / zoom.value, y: (height / 2 - scrollY) / zoom.value };
  const startX = center.x - totalWidth / 2;
  const startY = center.y - cardHeight / 2;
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
  if (!dropPosition) api.scrollToContent(elements, { fitToContent: true, duration: 350 });
}

function addTeachingPrompt(api: ExcalidrawAPI, title: string, color: string, dropPosition?: DropPosition) {
  const appState = api.getAppState();
  const center = dropPosition
    ? viewportCoordsToSceneCoords(dropPosition, appState)
    : { x: (appState.width / 2 - appState.scrollX) / appState.zoom.value, y: (appState.height / 2 - appState.scrollY) / appState.zoom.value };
  const elements = convertToExcalidrawElements([
    {
      type: "rectangle",
      x: center.x - 115,
      y: center.y - 48,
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
  if (!dropPosition) api.scrollToContent(elements, { fitToContent: false, duration: 250 });
}

function QuickIconPicker({ api, icons, position, onChoose, onClose }: {
  api: ExcalidrawAPI;
  icons: IconEntry[];
  position: { x: number; y: number };
  onChoose: (icon: IconEntry) => Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => {
    const matches = icons.filter((icon) => matchesIconSearch(query, [
      icon.name, icon.category, icon.collection, icon.description, ...icon.keywords,
    ]));
    if (!query.trim()) return matches;
    return matches.map((icon) => ({ icon, rank: iconSearchRank(query, icon) }))
      .sort((a, b) => a.rank - b.rank).map(({ icon }) => icon);
  }, [icons, query]);
  const visible = useMemo(() => results.slice(0, limit), [results, limit]);
  useEffect(() => {
    rootRef.current?.querySelector("input")?.focus();
    const outside = (event: globalThis.PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [onClose]);
  useEffect(() => {
    let cancelled = false;
    void Promise.all(visible.filter((icon) => icon.item && !icon.svg && !icon.svgUrl && !icon.imageUrl).map(async (icon) => {
      const svg = await exportToSvg({
        elements: icon.item!.elements, files: api.getFiles(), appState: { exportBackground: false }, exportPadding: 8, reuseImages: true,
      });
      return [icon.id, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`] as const;
    })).then((items) => {
      if (!cancelled) setPreviews(Object.fromEntries(items));
    }).catch((failure: unknown) => {
      if (!cancelled) setError(`Could not render icon previews: ${failure instanceof Error ? failure.message : String(failure)}`);
    });
    return () => { cancelled = true; };
  }, [api, visible]);
  return <div
    aria-label="Choose connected icon"
    className="quick-icon-picker"
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape" && !busy) onClose();
    }}
    ref={rootRef}
    role="dialog"
    style={{ left: Math.max(8, Math.min(position.x + 12, window.innerWidth - 288)), top: Math.max(8, Math.min(position.y + 12, window.innerHeight - 380)) }}
  >
    <button className="quick-icon-picker__same" disabled={busy} onClick={onClose} type="button">Keep the same icon</button>
    <input
      aria-label="Search connected icons"
      autoCapitalize="none"
      autoComplete="off"
      onChange={(event) => { setQuery(event.target.value); setLimit(24); }}
      placeholder="Search icons"
      spellCheck={false}
      value={query}
    />
    <div className="quick-icon-picker__results">
      {visible.map((icon) => <button
        aria-label={`Choose ${icon.name}`}
        disabled={busy}
        key={icon.id}
        onClick={() => {
          setBusy(true);
          setError(null);
          void onChoose(icon).then(onClose).catch((failure: unknown) => {
            setError(failure instanceof Error ? failure.message : String(failure));
            setBusy(false);
          });
        }}
        title={icon.name}
        type="button"
      >
        {icon.svg || icon.svgUrl || icon.imageUrl || previews[icon.id]
          ? <img alt="" src={icon.imageUrl ?? (icon.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon.darkSvg ?? icon.svg)}` : icon.svgUrl ?? previews[icon.id])} />
          : <span>{icon.textOnly ? "Aa" : "◈"}</span>}
      </button>)}
      {!visible.length && <p>No icons found.</p>}
    </div>
    {results.length > limit && <button disabled={busy} onClick={() => setLimit((value) => value + 24)} type="button">Show more</button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function IconLibrary({
  api,
  icons,
  favorites,
  recent,
  onInsert,
  onFavorite,
  onAddTemplate,
  savedTemplates,
  selectedTemplateId,
  onSelectTemplate,
  onSaveTemplate,
  onUpdateTemplate,
  onInsertTemplate,
  onDeleteTemplate,
  templateBusy,
  templateError,
  preferenceError,
  isOpen,
  onClose,
  libraryTab,
  setLibraryTab,
  replacing,
  onCancelReplacement,
  query,
  setQuery,
  category,
  setCategory,
}: {
  api: ExcalidrawAPI;
  icons: IconEntry[];
  favorites: string[];
  recent: string[];
  onInsert: (icon: IconEntry, position?: { clientX: number; clientY: number }) => void;
  onFavorite: (id: string) => void;
  onAddTemplate: (
    icons: IconEntry[],
    template: "gitops" | "aws-kubernetes",
    position?: { clientX: number; clientY: number },
  ) => void;
  savedTemplates: SavedTemplate[] | null;
  selectedTemplateId: string;
  onSelectTemplate: (id: string) => void;
  onSaveTemplate: (name: string, selectionOnly: boolean) => Promise<boolean>;
  onUpdateTemplate: () => void;
  onInsertTemplate: (position?: DropPosition, templateId?: string) => void;
  onDeleteTemplate: () => void;
  templateBusy: boolean;
  templateError: string | null;
  preferenceError: string | null;
  isOpen: boolean;
  onClose: () => void;
  libraryTab: LibraryTab;
  setLibraryTab: (tab: LibraryTab) => void;
  replacing: boolean;
  onCancelReplacement: () => void;
  query: string;
  setQuery: (query: string) => void;
  category: string;
  setCategory: (category: string) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(ICON_PAGE_SIZE);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState("");
  const previewCacheRef = useRef<Record<string, string>>({});
  const nextIconIdRef = useRef<string | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const collections = useMemo(
    () => [...new Set(icons.map((icon) => icon.category))].sort(),
    [icons],
  );
  const matchingIcons = useMemo(() => {
    const matches = icons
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
    if (!query.trim()) return matches;
    return matches.map((icon) => ({ icon, rank: iconSearchRank(query, icon) }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ icon }) => icon);
  }, [category, icons, query]);
  const favoriteIcons = useMemo(
    () => query.trim() ? [] : favorites.flatMap((id) => matchingIcons.find((icon) => icon.id === id) ?? []),
    [favorites, matchingIcons, query],
  );
  const recentIcons = useMemo(
    () => query.trim() ? [] : recent.filter((id) => !favorites.includes(id)).flatMap((id) => matchingIcons.find((icon) => icon.id === id) ?? []),
    [recent, favorites, matchingIcons, query],
  );
  const remainingIcons = useMemo(
    () => query.trim() ? matchingIcons : matchingIcons.filter((icon) => !favorites.includes(icon.id) && !recent.includes(icon.id)),
    [matchingIcons, favorites, recent, query],
  );
  const visibleIcons = useMemo(
    () => remainingIcons.slice(0, visibleCount),
    [remainingIcons, visibleCount],
  );
  const previewIcons = useMemo(
    () => [...new Map([...visibleIcons, ...favoriteIcons, ...recentIcons].map((icon) => [icon.id, icon])).values()],
    [visibleIcons, favoriteIcons, recentIcons],
  );
  const architectureIcons = icons.filter((icon) => Boolean(icon.item || icon.svgUrl || icon.imageUrl));

  useLayoutEffect(() => {
    if (isOpen && panelRef.current) panelRef.current.scrollTop = 0;
  }, [category, isOpen, query, libraryTab]);

  useLayoutEffect(() => {
    if (!nextIconIdRef.current) return;
    const firstNewIcon = [...(resultsRef.current?.querySelectorAll<HTMLButtonElement>("[data-icon-id]") ?? [])]
      .find((button) => button.dataset.iconId === nextIconIdRef.current);
    firstNewIcon?.scrollIntoView({ block: "nearest" });
    firstNewIcon?.focus({ preventScroll: true });
    nextIconIdRef.current = null;
  }, [visibleCount]);

  useEffect(() => {
    if (!isOpen || libraryTab !== "icons") return;
    let cancelled = false;

    void Promise.all(
      previewIcons.filter(({ id, item, svg, svgUrl, imageUrl }) => item && !svg && !svgUrl && !imageUrl && !previewCacheRef.current[id]).map(async ({ id, item }) => {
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
  }, [api, isOpen, libraryTab, previewIcons]);

  const renderIcons = (items: IconEntry[], mainResults = false) => (
    <div className="teaching-studio__results" ref={mainResults ? resultsRef : undefined}>
      {items.map((icon) => (
        <div className="teaching-studio__icon-card" key={icon.id}>
          <button
            aria-label={`Add ${icon.name}${icon.variant ? ` (${icon.variant})` : ""}${icon.textOnly ? " as text" : ""}`}
            className="teaching-studio__icon-result"
            data-icon-id={icon.id}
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
              ) : icon.svg || icon.svgUrl || icon.imageUrl || previews[icon.id] ? (
                <img alt="" loading="lazy" src={icon.imageUrl ?? (icon.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon.darkSvg ?? icon.svg)}` : icon.svgUrl ?? previews[icon.id])} />
              ) : (
                <span aria-hidden="true">◈</span>
              )}
            </span>
            <span className="teaching-studio__icon-copy">
              <strong title={icon.name}>{icon.name}</strong>
              <small>{icon.variant ?? icon.category}{icon.item && !icon.svg && !icon.svgUrl && !icon.imageUrl ? " · Legacy" : ""}</small>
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
      {isOpen && (
        <section
          aria-label="Icons and templates"
          className="teaching-studio__panel"
          ref={panelRef}
        >
          <header className="teaching-studio__header">
            <h1>{libraryTab === "icons" ? "Icons" : "Templates"}</h1>
            <button
              aria-label="Close icons and templates"
              className="teaching-studio__close"
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          </header>

          <div className="teaching-studio__tabs" role="tablist" aria-label="Icon library sections">
            {(["icons", "templates"] as const).map((tab) => (
              <button
                aria-controls={`library-${tab}`}
                aria-selected={libraryTab === tab}
                id={`library-tab-${tab}`}
                key={tab}
                onClick={() => setLibraryTab(tab)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  const next = tab === "icons" ? "templates" : "icons";
                  setLibraryTab(next);
                  document.getElementById(`library-tab-${next}`)?.focus();
                }}
                role="tab"
                tabIndex={libraryTab === tab ? 0 : -1}
                type="button"
              >
                {tab === "icons" ? "Icons" : "Templates"}
              </button>
            ))}
          </div>
          {libraryTab === "icons" && (
          <div id="library-icons" role="tabpanel" aria-labelledby="library-tab-icons">
          <div className="teaching-studio__section">
            {replacing && (
              <div className="quick-connect__prompt" role="status">
                <strong>Choose an icon to replace the rectangle</strong>
                <button onClick={onCancelReplacement} type="button">Cancel replacement</button>
              </div>
            )}
            <label className="teaching-studio__search">
              <span aria-hidden="true">⌕</span>
              <input
                aria-label="Search icons"
                autoCapitalize="none"
                autoComplete="off"
                autoCorrect="off"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setVisibleCount(ICON_PAGE_SIZE);
                }}
                placeholder="Search pod, sidecar, AWS, Python..."
                spellCheck={false}
                type="search"
                value={query}
              />
            </label>
            <select
              aria-label="Filter icons by category"
              onChange={(event) => {
                setCategory(event.target.value);
                setVisibleCount(ICON_PAGE_SIZE);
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
            {renderIcons(visibleIcons, true)}
            {matchingIcons.length === 0 && <p className="teaching-studio__empty">No icons found. Try another keyword or category.</p>}
            {visibleIcons.length < remainingIcons.length && (
              <button
                className="teaching-studio__more"
                onClick={() => {
                  nextIconIdRef.current = remainingIcons[visibleIcons.length]?.id ?? null;
                  setVisibleCount((count) => count + ICON_PAGE_SIZE);
                }}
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
          </div>
          )}

          {libraryTab === "templates" && (
          <div id="library-templates" className="teaching-studio__tab-content" role="tabpanel" aria-labelledby="library-tab-templates">
          <div className="teaching-studio__section">
            <h2>Start a diagram</h2>
            {!!savedTemplates?.length && (
              <>
                <h3>Your saved diagrams</h3>
                <div className="teaching-studio__template-grid">
                  {savedTemplates.map((template) => (
                    <button
                      aria-label={`Add saved template ${template.name}`}
                      className="teaching-studio__saved-card"
                      disabled={templateBusy}
                      draggable={!templateBusy}
                      key={template.id}
                      onClick={() => onInsertTemplate(undefined, template.id)}
                      onDragStart={(event) => startTemplateDrag(event, `saved:${template.id}`)}
                      title={`Click or drag ${template.name} onto the canvas`}
                      type="button"
                    >
                      <TemplatePreview template={template} />
                      <span>{template.name}</span>
                    </button>
                  ))}
                </div>
                <h3>Starter diagrams</h3>
              </>
            )}
            <div className="teaching-studio__template-grid">
              {templates.map(({ title, nodes }, index) => (
                <button
                  draggable
                  key={title}
                  onClick={() => addTemplateToCanvas(api, nodes)}
                  onDragStart={(event) => startTemplateDrag(event, `starter:${index}`)}
                  title={`Click or drag ${title} onto the canvas`}
                  type="button"
                >
                  {title}
                </button>
              ))}
            </div>
          </div>

          <div className="teaching-studio__section">
            <h2>My architecture templates</h2>
            <p className="teaching-studio__subtitle">
              Select objects on the canvas to save just that selection, or save the entire page. Stored locally on this device.
            </p>
            <input
              aria-label="Template name"
              className="teaching-studio__template-name"
              onChange={(event) => setTemplateName(event.target.value)}
              placeholder="Name your template"
              value={templateName}
            />
            <button
              className="teaching-studio__more"
              disabled={templateBusy || !savedTemplates}
              onClick={() => {
                void onSaveTemplate(templateName, true).then((saved) => {
                  if (saved) setTemplateName("");
                });
              }}
              type="button"
            >
              Save selection as template
            </button>
            <button
              className="teaching-studio__more"
              disabled={templateBusy || !savedTemplates}
              onClick={() => {
                void onSaveTemplate(templateName, false).then((saved) => {
                  if (saved) setTemplateName("");
                });
              }}
              type="button"
            >
              Save current page as template
            </button>
            {savedTemplates && savedTemplates.length > 0 && (
              <>
                <select
                  aria-label="Saved architecture templates"
                  onChange={(event) => onSelectTemplate(event.target.value)}
                  value={selectedTemplateId}
                >
                  {savedTemplates.map((template) => (
                    <option key={template.id} value={template.id}>{template.name}</option>
                  ))}
                </select>
                <div className="teaching-studio__template-grid">
                  <button
                    disabled={templateBusy}
                    draggable={!templateBusy}
                    onClick={() => onInsertTemplate()}
                    onDragStart={(event) => startTemplateDrag(event, `saved:${selectedTemplateId}`)}
                    title="Click or drag the selected template onto the canvas"
                    type="button"
                  >Insert on this page</button>
                  <button disabled={templateBusy} onClick={onUpdateTemplate} type="button">Update from selection</button>
                  <button disabled={templateBusy} onClick={onDeleteTemplate} type="button">Delete template</button>
                </div>
              </>
            )}
            {templateError && <p className="teaching-studio__hint" role="alert">{templateError}</p>}
          </div>

          <div className="teaching-studio__section">
            <h2>Architecture templates</h2>
            <p className="teaching-studio__subtitle">
              Insert complete diagrams with local icons and bound connectors.
            </p>
            <div className="teaching-studio__template-grid">
              <button
                draggable
                onClick={() => onAddTemplate(architectureIcons, "gitops")}
                onDragStart={(event) => startTemplateDrag(event, "architecture:gitops")}
                title="Click or drag onto the canvas"
                type="button"
              >
                GitOps CI/CD delivery
              </button>
              <button
                draggable
                onClick={() =>
                  onAddTemplate(architectureIcons, "aws-kubernetes")
                }
                onDragStart={(event) => startTemplateDrag(event, "architecture:aws-kubernetes")}
                title="Click or drag onto the canvas"
                type="button"
              >
                AWS + Kubernetes platform
              </button>
            </div>
          </div>

          <div className="teaching-studio__section">
            <h2>Drop in a teaching prompt</h2>
            <div className="teaching-studio__prompt-row">
              {teachingPrompts.map(({ title, color }, index) => (
                <button
                  draggable
                  key={title}
                  onClick={() => addTeachingPrompt(api, title, color)}
                  onDragStart={(event) => startTemplateDrag(event, `prompt:${index}`)}
                  style={{ backgroundColor: color }}
                  type="button"
                >
                  {title}
                </button>
              ))}
            </div>
          </div>
          </div>
          )}

          <p className="teaching-studio__hint">
            Jenkins artwork: <a href="https://www.jenkins.io/" target="_blank" rel="noreferrer">Jenkins project</a>, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>.
          </p>
        </section>
      )}
    </div>
  );
}

function LibraryToolbar({
  rootRef,
  activeTab,
  isOpen,
  onOpen,
  onNewCode,
  onEditCode,
  hasSelectedCode,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  activeTab: LibraryTab;
  isOpen: boolean;
  onOpen: (tab: LibraryTab) => void;
  onNewCode: () => void;
  onEditCode: () => void;
  hasSelectedCode: boolean;
}) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const element = document.createElement("div");
    element.className = "library-toolbar";
    const place = () => {
      const toolbar = root.querySelector(".App-toolbar-container");
      const parent = toolbar ?? root;
      if (element.parentElement !== parent) parent.appendChild(element);
      element.classList.toggle("library-toolbar--fallback", !toolbar);
      setSlot(element);
    };
    const observer = new MutationObserver(place);
    observer.observe(root, { childList: true, subtree: true });
    place();
    return () => {
      observer.disconnect();
      element.remove();
    };
  }, [rootRef]);
  return slot && createPortal(
    <>
    {(["icons", "templates"] as const).map((tab) => (
      <button
        aria-label={tab === "icons" ? "Icons" : "Templates"}
        aria-expanded={isOpen && activeTab === tab}
        key={tab}
        onClick={() => onOpen(tab)}
        title={tab === "icons" ? "Icons" : "Templates"}
        type="button"
      >
        {tab === "icons" ? (
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <circle cx="17.5" cy="6.5" r="3.5" />
            <path d="M6.5 14 3 21h7l-3.5-7ZM14 17.5h7M17.5 14v7" />
          </svg>
        ) : (
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18M10 9v12" />
          </svg>
        )}
      </button>
    ))}
    <button aria-label="Code block" onClick={onNewCode} title="Add code block" type="button">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2.5" y="4" width="19" height="16" rx="2" />
        <path d="m9 9-3 3 3 3M15 9l3 3-3 3M13 8l-2 8" />
      </svg>
    </button>
    {hasSelectedCode && <button aria-label="Edit code block" onClick={onEditCode} title="Edit code block" type="button">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="m8 7-4 4 4 4M13 7l3 3M13 15l-1 4 4-1 5-5-3-3-5 5ZM17.5 10.5l3 3" />
      </svg>
    </button>}
    </>,
    slot,
  );
}

function CanvasColors({
  api,
  color,
  gridStyle,
  onGridStyleChange,
  isOpen,
  onToggle,
}: {
  api: ExcalidrawAPI;
  color: string;
  gridStyle: "none" | "dots" | "line";
  onGridStyleChange: (style: "none" | "dots" | "line") => void;
  isOpen: boolean;
  onToggle: () => void;
}) {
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
        onClick={onToggle}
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
  const recoveryLockRef = useRef(false);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [board, setBoard] = useState<SavedBoard | null>(null);
  const [api, setApi] = useState<ExcalidrawAPI | null>(null);
  const [icons, setIcons] = useState<IconEntry[]>([]);
  const [initialPreferences] = useState(loadIconPreferences);
  const [iconPreferences, setIconPreferences] = useState(initialPreferences.value);
  const iconPreferencesRef = useRef(iconPreferences);
  const [preferenceError, setPreferenceError] = useState(initialPreferences.error);
  const [elements, setElements] = useState<readonly ExcalidrawElement[]>([]);
  const [canvasColor, setCanvasColor] = useState("#000000");
  const [gridView, setGridView] = useState({
    snap: false,
    size: 20,
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [codeEditor, setCodeEditor] = useState<{ block: ExcalidrawElement | null } | null>(null);
  const [penActive, setPenActive] = useState(false);
  const [currentStrokeWidth, setCurrentStrokeWidth] = useState(1);
  const appShellRef = useRef<HTMLDivElement>(null);
  const lastIconTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const [isPresenting, setIsPresenting] = useState(false);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(
    null,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [presentationError, setPresentationError] = useState<string | null>(null);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState("Loading board");
  const saveStatusRef = useRef(saveStatus);
  useEffect(() => { saveStatusRef.current = saveStatus; }, [saveStatus]);
  const [openPanel, setOpenPanel] = useState<"icons" | "canvas" | "export" | "pages" | null>(null);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("icons");
  const [iconQuery, setIconQuery] = useState("");
  const [iconCategory, setIconCategory] = useState("All categories");
  const [replacementId, setReplacementId] = useState<string | null>(null);
  const [quickIconPicker, setQuickIconPicker] = useState<{ id: string; pageId: string; position: { x: number; y: number } } | null>(null);
  const closeQuickIconPicker = useCallback(() => setQuickIconPicker(null), []);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[] | null>(null);
  const [backupFolder, setBackupFolder] = useState<string | null>(null);
  const lastAutomaticBackupRef = useRef<string | null>(null);
  const automaticBackupBusyRef = useRef(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const templateBusyRef = useRef(false);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke<string | null>("backup_folder")
      .then(setBackupFolder)
      .catch((error: unknown) => setBackupMessage(`Could not load automatic backup settings: ${String(error)}`));
  }, []);

  useEffect(() => {
    const unsaved = () => pendingSceneRef.current !== null ||
      !["Saved locally", "Loading board"].includes(saveStatusRef.current) ||
      recoveryLockRef.current || templateBusyRef.current;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (unsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    if (!isTauri()) return () => window.removeEventListener("beforeunload", beforeUnload);
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested((event) => {
      if (unsaved() && !window.confirm("There are unsaved changes or a save is in progress. Close anyway?")) {
        event.preventDefault();
      }
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch((error: unknown) => setPersistenceError(`Close protection could not be enabled: ${String(error)}`));
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);

  const automaticBackup = useCallback(async () => {
    const current = boardRef.current;
    if (!api || !current || !savedTemplates || !backupFolder || automaticBackupBusyRef.current || recoveryLockRef.current) return;
    automaticBackupBusyRef.current = true;
    try {
      const snapshot = serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), "local");
      const boardSnapshot = {
        ...current,
        pages: current.pages.map((page) => page.id === current.activePageId ? { ...page, scene: snapshot } : page),
      };
      const contents = createBackup(boardSnapshot, savedTemplates);
      if (contents === lastAutomaticBackupRef.current) return;
      await invoke("write_automatic_backup", { contents });
      lastAutomaticBackupRef.current = contents;
    } catch (error) {
      setBackupMessage(`Automatic backup failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      automaticBackupBusyRef.current = false;
    }
  }, [api, backupFolder, savedTemplates]);

  useEffect(() => {
    if (!backupFolder || !api || !savedTemplates) return;
    const initial = window.setTimeout(() => void automaticBackup(), 0);
    const timer = window.setInterval(() => void automaticBackup(), 5 * 60 * 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [api, automaticBackup, backupFolder, savedTemplates]);

  const chooseBackupFolder = async () => {
    try {
      const folder = await invoke<string | null>("choose_backup_folder");
      if (folder) {
        lastAutomaticBackupRef.current = null;
        setBackupFolder(folder);
        setBackupMessage(`Automatic backups will be saved in ${folder}.`);
        if (folder === backupFolder) void automaticBackup();
      }
    } catch (error) {
      setBackupMessage(`Could not choose a backup folder: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const closePanel = useCallback(() => {
    setReplacementId(null);
    setOpenPanel(null);
  }, []);

  useEffect(() => {
    if (!backupBusy) return;
    const blockKeys = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", blockKeys, true);
    return () => window.removeEventListener("keydown", blockKeys, true);
  }, [backupBusy]);

  const togglePanel = useCallback((panel: "icons" | "canvas" | "export" | "pages") => {
    if (api && openPanel !== panel) {
      api.updateScene({ appState: { openPopup: null, openMenu: null, openSidebar: null } });
    }
    setReplacementId(null);
    setOpenPanel((current) => current === panel ? null : panel);
  }, [api, openPanel]);

  useEffect(() => {
    if (!openPanel) return;
    const closeOutside = (event: Event) => {
      if (event.target instanceof Element &&
          !event.target.closest(".teaching-studio, .library-toolbar, .quick-connect, .canvas-colors, .export-menu, .pages-bar")) {
        closePanel();
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("click", closeOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("click", closeOutside, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openPanel, closePanel]);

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
    const replacement = position ? undefined : replacementId ?? undefined;
    if (position) setReplacementId(null);
    void insertIcon(api, icon, position, () => boardRef.current?.activePageId === pageId, replacement)
      .then(() => {
        if (replacement) setReplacementId((current) => current === replacement ? null : current);
        setLibraryError(null);
        const current = iconPreferencesRef.current;
        saveIconPreferences({ ...current, recent: [icon.id, ...current.recent.filter((id) => id !== icon.id)].slice(0, 12) });
      })
      .catch((error: unknown) => setLibraryError(`Could not insert ${icon.name}: ${error instanceof Error ? error.message : String(error)}`));
  }, [api, replacementId, saveIconPreferences]);

  const addTemplate = useCallback((templateIcons: IconEntry[], template: "gitops" | "aws-kubernetes", position?: DropPosition) => {
    if (!api || !boardRef.current) return;
    const pageId = boardRef.current.activePageId;
    const scenePosition = position ? viewportCoordsToSceneCoords(position, api.getAppState()) : undefined;
    void addArchitectureTemplate(api, templateIcons, template, () => boardRef.current?.activePageId === pageId, scenePosition)
      .then(() => setLibraryError(null))
      .catch((error: unknown) => setLibraryError(`Could not insert the ${template} template: ${error instanceof Error ? error.message : String(error)}`));
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    void loadSavedTemplates().then((templates) => {
      if (cancelled) return;
      setSavedTemplates(templates);
      setSelectedTemplateId(templates[0]?.id ?? "");
    }).catch((error: unknown) => {
      if (!cancelled) setTemplateError(`Could not load templates: ${error instanceof Error ? error.message : String(error)}`);
    });
    return () => { cancelled = true; };
  }, []);

  const saveCurrentTemplate = useCallback(async (name: string, selectionOnly: boolean, updateId?: string): Promise<boolean> => {
    if (!api || !savedTemplates || templateBusyRef.current) return false;
    const existing = updateId ? savedTemplates.find((template) => template.id === updateId) : undefined;
    if (updateId && !existing) {
      setTemplateError("The selected template is no longer available.");
      return false;
    }
    const trimmed = existing?.name ?? name.trim();
    if (!trimmed) {
      setTemplateError("Enter a template name.");
      return false;
    }
    if (!existing && savedTemplates.some((template) => template.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setTemplateError("A template with that name already exists.");
      return false;
    }
    const appState = api.getAppState();
    const elements = selectionOnly
      ? selectedTemplateElements(api.getSceneElements(), appState.selectedElementIds)
      : api.getSceneElements();
    if (!elements.length) {
      setTemplateError(selectionOnly ? "Select objects on the canvas before saving a selection." : "Add something to this page before saving it as a template.");
      return false;
    }
    const files = api.getFiles();
    if (elements.some((element) => element.type === "image" && (!element.fileId || !files[element.fileId]?.dataURL))) {
      setTemplateError("An image is not available yet. Wait for it to load before saving.");
      return false;
    }
    if (existing && !window.confirm(`Replace template "${existing.name}" with the current selection? Existing drawings will not change.`)) return false;
    templateBusyRef.current = true;
    setTemplateBusy(true);
    try {
      const copied = selectionOnly ? duplicateTemplate(elements, files, { x: 0, y: 0 }) : null;
      const templateFiles = copied ? Object.fromEntries(copied.files.map((file) => [file.id, file])) : files;
      const template: SavedTemplate = {
        id: existing?.id ?? crypto.randomUUID(),
        name: trimmed,
        scene: serializeAsJSON(copied?.elements ?? elements, appState, templateFiles, "local"),
      };
      const next = existing
        ? savedTemplates.map((item) => item.id === existing.id ? template : item)
        : [...savedTemplates, template];
      await saveTemplates(next);
      setSavedTemplates(next);
      setSelectedTemplateId(template.id);
      setTemplateError(null);
      return true;
    } catch (error) {
      setTemplateError(`Could not save template: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      templateBusyRef.current = false;
      setTemplateBusy(false);
    }
  }, [api, savedTemplates]);

  const insertSavedTemplate = useCallback((position?: DropPosition, templateId = selectedTemplateId) => {
    const template = savedTemplates?.find(({ id }) => id === templateId);
    if (!api || !template) return;
    try {
      const parsed: unknown = JSON.parse(template.scene);
      if (typeof parsed !== "object" || parsed === null || !("elements" in parsed) || !Array.isArray(parsed.elements)) {
        throw new Error("The template data is malformed.");
      }
      const restored = restore(parsed as Pick<ImportedDataState, "appState" | "elements" | "files">, null, null);
      if (!restored.elements.length) throw new Error("The template is empty.");
      const [x1, y1, x2, y2] = getCommonBounds(restored.elements);
      const appState = api.getAppState();
      const { width, height, scrollX, scrollY, zoom } = appState;
      const center = position
        ? viewportCoordsToSceneCoords(position, appState)
        : { x: (width / 2 - scrollX) / zoom.value, y: (height / 2 - scrollY) / zoom.value };
      const copy = duplicateTemplate(restored.elements, restored.files, {
        x: center.x - (x1 + x2) / 2,
        y: center.y - (y1 + y2) / 2,
      });
      api.addFiles(copy.files);
      api.updateScene({
        elements: [...api.getSceneElements(), ...copy.elements],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      if (!position) api.scrollToContent(copy.elements, { fitToContent: false, duration: 250 });
      setTemplateError(null);
    } catch (error) {
      setTemplateError(`Could not insert template: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [api, savedTemplates, selectedTemplateId]);

  const deleteSavedTemplate = useCallback(async () => {
    const template = savedTemplates?.find(({ id }) => id === selectedTemplateId);
    if (!savedTemplates || !template || templateBusyRef.current) return;
    if (!window.confirm(`Delete template "${template.name}"? This will not affect drawings already inserted.`)) return;
    templateBusyRef.current = true;
    setTemplateBusy(true);
    try {
      const next = savedTemplates.filter(({ id }) => id !== template.id);
      await saveTemplates(next);
      setSavedTemplates(next);
      setSelectedTemplateId(next[0]?.id ?? "");
      setTemplateError(null);
    } catch (error) {
      setTemplateError(`Could not delete template: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      templateBusyRef.current = false;
      setTemplateBusy(false);
    }
  }, [savedTemplates, selectedTemplateId]);

  const exportBoard = useCallback(async (format: "jpeg" | "pdf") => {
    const current = boardRef.current;
    if (!api || !current) return;
    setExporting(true);
    setExportError(null);
    try {
      if (format === "jpeg") await exportCurrentJpeg(current, api);
      else await printAllPages(current, api);
      setOpenPanel(null);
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
    if (recoveryLockRef.current) return;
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
      if (appState.activeTool) setPenActive(appState.activeTool.type === "freedraw");
      if (appState.currentItemStrokeWidth !== undefined) setCurrentStrokeWidth(appState.currentItemStrokeWidth);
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
      if (recoveryLockRef.current) return;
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
          `Could not load the icon catalog: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }, []);

  useEffect(() => {
    if (!api) return;
    return resetArrowheadsOnToolChange(api);
  }, [api]);

  useEffect(() => {
    if (!api || !icons.length) return;
    void api.updateLibrary({
      libraryItems: libraryItemsRef.current,
      merge: true,
      prompt: false,
    }).catch((error: unknown) => {
      setLibraryError(`Could not update the Excalidraw library: ${error instanceof Error ? error.message : String(error)}`);
    });
  }, [api, icons]);

  const selectPage = (pageId: string) => {
    savePendingScene();
    const current = boardRef.current;
    if (!current || pageId === current.activePageId) return;
    setQuickIconPicker(null);
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    closePanel();
    persistBoard({ ...current, activePageId: pageId });
  };

  const addPage = () => {
    savePendingScene();
    const current = boardRef.current;
    if (!current) return;
    const id = crypto.randomUUID();
    let number = current.pages.length + 1;
    while (current.pages.some((page) => page.name === `Page ${number}`)) number++;
    setQuickIconPicker(null);
    setReplacementId(null);
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    persistBoard({
      ...current,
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
    if (!window.confirm(`Move "${page.name}" to page trash?`)) return;
    savePendingScene();
    const latest = boardRef.current!;
    const pages = latest.pages.filter(({ id }) => id !== latest.activePageId);
    setQuickIconPicker(null);
    setReplacementId(null);
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    const deleted = latest.pages.find(({ id }) => id === latest.activePageId)!;
    persistBoard({ ...latest, pages, activePageId: pages[0].id, trash: [...(latest.trash ?? []), { ...deleted, deletedAt: Date.now() }] });
  };

  const duplicatePage = (pageId: string) => {
    savePendingScene();
    const current = boardRef.current;
    const page = current?.pages.find(({ id }) => id === pageId);
    if (!current || !page) return;
    const id = crypto.randomUUID();
    const index = current.pages.findIndex((item) => item.id === pageId);
    const pages = [...current.pages];
    pages.splice(index + 1, 0, { ...page, id, name: `${page.name} copy` });
    setQuickIconPicker(null);
    setReplacementId(null);
    setApi(null);
    setElements([]);
    setSelectedIds([]);
    setHighlightedElementId(null);
    persistBoard({ ...current, pages, activePageId: id });
  };

  const reorderPage = (pageId: string, targetId: string) => {
    savePendingScene();
    const current = boardRef.current;
    if (!current || pageId === targetId) return;
    const from = current.pages.findIndex(({ id }) => id === pageId);
    const to = current.pages.findIndex(({ id }) => id === targetId);
    if (from < 0 || to < 0) return;
    const pages = [...current.pages];
    const [page] = pages.splice(from, 1);
    pages.splice(to, 0, page);
    persistBoard({ ...current, pages });
  };

  const restorePage = (pageId: string) => {
    savePendingScene();
    const current = boardRef.current;
    const page = current?.trash?.find(({ id }) => id === pageId);
    if (!current || !page) return;
    const { deletedAt: _deletedAt, ...restored } = page;
    persistBoard({ ...current, pages: [...current.pages, restored], trash: current.trash?.filter(({ id }) => id !== pageId) });
  };

  const permanentlyDeletePage = (pageId: string) => {
    const current = boardRef.current;
    const page = current?.trash?.find(({ id }) => id === pageId);
    if (!current || !page || !window.confirm(`Permanently delete "${page.name}"? This cannot be undone.`)) return;
    savePendingScene();
    const latest = boardRef.current!;
    persistBoard({ ...latest, trash: latest.trash?.filter(({ id }) => id !== pageId) });
  };

  const downloadBackup = () => {
    const current = boardRef.current;
    if (!api || !current || !savedTemplates) {
      setExportError("Wait for the board and templates to finish loading.");
      return;
    }
    try {
      const snapshot = serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), "local");
      const boardSnapshot = {
        ...current,
        pages: current.pages.map((page) => page.id === current.activePageId ? { ...page, scene: snapshot } : page),
      };
      const blob = new Blob([createBackup(boardSnapshot, savedTemplates)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `itkdraw-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setExportError(null);
      setBackupMessage("Backup downloaded. Store a copy somewhere safe.");
      setOpenPanel(null);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
    }
  };

  const importBackup = async (file: File) => {
    if (!boardRef.current || !savedTemplates || recoveryLockRef.current || templateBusyRef.current) {
      setExportError("Wait for current board and template operations to finish.");
      return;
    }
    savePendingScene();
    recoveryLockRef.current = true;
    templateBusyRef.current = true;
    setBackupBusy(true);
    setExportError(null);
    setBackupMessage(null);
    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const backup = parseBackup(await file.text());
      await saveQueueRef.current;
      const current = boardRef.current;
      if (!current) throw new Error("The current board is unavailable.");
      const pending = pendingSceneRef.current;
      const snapshot = pending && pending.pageId === current.activePageId
        ? serializeAsJSON(...pending.snapshot)
        : null;
      const latest = snapshot ? {
        ...current,
        pages: current.pages.map((page) => page.id === pending!.pageId ? { ...page, scene: snapshot } : page),
      } : current;
      const merged = mergeBackup(latest, savedTemplates, backup);
      await saveBoardAndTemplates(merged.board, merged.templates);
      boardRef.current = merged.board;
      setBoard(merged.board);
      setSavedTemplates(merged.templates);
      setPersistenceError(null);
      setSaveStatus("Saved locally");
      setBackupMessage(`Restored ${backup.board.pages.length} pages and ${backup.templates.length} templates alongside your existing work.`);
      setOpenPanel(null);
    } catch (error) {
      setExportError(`Backup restore failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      recoveryLockRef.current = false;
      templateBusyRef.current = false;
      setBackupBusy(false);
      savePendingScene();
    }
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

  const isLibraryCanvasDrag = (event: DragEvent<HTMLDivElement>) =>
    (event.dataTransfer.types.includes(ICON_DRAG_TYPE) || event.dataTransfer.types.includes(TEMPLATE_DRAG_TYPE)) &&
    event.target instanceof Element &&
    Boolean(event.target.closest("canvas.excalidraw__canvas.interactive"));

  const handleIconDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!isLibraryCanvasDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleIconDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!isLibraryCanvasDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!api) {
      setLibraryError("The canvas is not ready. Please try again.");
      return;
    }
    const position = { clientX: event.clientX, clientY: event.clientY };
    if (event.dataTransfer.types.includes(ICON_DRAG_TYPE)) {
      const icon = icons.find(({ id }) => id === event.dataTransfer.getData(ICON_DRAG_TYPE));
      if (!icon) {
        setLibraryError("The dragged icon could not be added. Please try again.");
        return;
      }
      addIcon(icon, position);
      return;
    }
    const value = event.dataTransfer.getData(TEMPLATE_DRAG_TYPE);
    const [kind, id] = value.split(":");
    if (kind === "starter" && /^\d+$/.test(id ?? "") && templates[Number(id)]) {
      addTemplateToCanvas(api, templates[Number(id)].nodes, position);
    } else if (kind === "prompt" && /^\d+$/.test(id ?? "") && teachingPrompts[Number(id)]) {
      const prompt = teachingPrompts[Number(id)];
      addTeachingPrompt(api, prompt.title, prompt.color, position);
    } else if (kind === "architecture" && (id === "gitops" || id === "aws-kubernetes")) {
      addTemplate(icons.filter((icon) => Boolean(icon.item || icon.svgUrl || icon.imageUrl)), id, position);
    } else if (kind === "saved" && savedTemplates?.some((template) => template.id === id)) {
      insertSavedTemplate(position, id);
    } else {
      setLibraryError("The dragged template could not be added. Please try again.");
    }
  };

  const setPresentationMode = (presenting: boolean) => {
    closePanel();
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
  const selectedCodeBlock = elements.find((element) =>
    selectedIds.includes(element.id) && !element.isDeleted && getCodeBlock(element)) ?? null;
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
    if (page?.scene) {
      const saved = JSON.parse(page.scene) as Pick<ImportedDataState, "appState" | "elements" | "files">;
      const restored = restore(saved, null, null);
      return {
        ...restored,
        appState: {
          ...restored.appState,
          currentItemStrokeColor: saved.appState?.currentItemStrokeColor ?? "#ffffff",
          ...defaultArrowheads,
        },
      };
    }
    return {
      appState: {
        currentItemStrokeColor: "#ffffff",
        ...defaultArrowheads,
        viewBackgroundColor: "#000000",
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

  const openIconPickerAt = (clientX: number, clientY: number) => {
    if (!api || isPresenting || !activePageId) return false;
    const point = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState());
    const scene = api.getSceneElements();
    const hit = targetAt(scene, point, []);
    const anchor = iconAnchor(scene, hit?.type === "text" && hit.containerId
      ? scene.find((element) => element.id === hit.containerId)
      : hit, icons);
    if (!anchor) return false;
    const dx = point.x - anchor.x - anchor.width / 2;
    const dy = point.y - anchor.y - anchor.height / 2;
    if (Math.abs(dx * Math.cos(anchor.angle) + dy * Math.sin(anchor.angle)) > anchor.width / 2 ||
        Math.abs(-dx * Math.sin(anchor.angle) + dy * Math.cos(anchor.angle)) > anchor.height / 2) return false;
    setQuickIconPicker({ id: anchor.id, pageId: activePageId, position: { x: clientX, y: clientY } });
    return true;
  };

  return (
    <>
    <div
      ref={appShellRef}
      inert={backupBusy}
      className={`app-shell${isPresenting ? " is-presenting" : ""}${activeGridStyle === "dots" ? " has-dot-grid" : ""}${openPanel === "icons" ? " has-open-icon-panel" : ""}`}
      onDragOverCapture={handleIconDragOver}
      onDropCapture={handleIconDrop}
      onDoubleClickCapture={(event) => {
        if (event.target instanceof Element && event.target.matches("canvas.excalidraw__canvas.interactive") &&
            openIconPickerAt(event.clientX, event.clientY)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onTouchEndCapture={(event) => {
        if (!(event.target instanceof Element) || !event.target.matches("canvas.excalidraw__canvas.interactive") ||
            event.changedTouches.length !== 1 || event.touches.length) {
          lastIconTap.current = null;
          return;
        }
        const touch = event.changedTouches[0];
        const previous = lastIconTap.current;
        const now = Date.now();
        lastIconTap.current = { time: now, x: touch.clientX, y: touch.clientY };
        if (previous && now - previous.time < 350 && Math.hypot(previous.x - touch.clientX, previous.y - touch.clientY) < 24 &&
            openIconPickerAt(touch.clientX, touch.clientY)) {
          lastIconTap.current = null;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      style={gridStyle}
    >
      {activePage && (
        <Excalidraw
          key={activePage.id}
          initialData={loadPageData}
          onChange={onCanvasChange}
          theme="dark"
          excalidrawAPI={handleExcalidrawAPI}
        >
          {boardMainMenu}
        </Excalidraw>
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
          <select
            aria-label="Select page"
            className="pages-bar__select"
            onChange={(event) => selectPage(event.target.value)}
            value={activePage.id}
          >
            {board.pages.map((page) => (
              <option key={page.id} value={page.id}>{page.name}</option>
            ))}
          </select>
          <button aria-label="Add page" className="pages-bar__add" onClick={addPage} title="Add page" type="button">+</button>
          <button aria-expanded={openPanel === "pages"} onClick={() => togglePanel("pages")} type="button">Manage</button>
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
          {openPanel === "pages" && (
            <PageManager board={board} onSelect={selectPage} onDuplicate={duplicatePage} onReorder={reorderPage} onRestore={restorePage} onPermanentlyDelete={permanentlyDeletePage} />
          )}
        </nav>
      )}
      {api && (
        <>
          <LibraryToolbar rootRef={appShellRef} activeTab={libraryTab} isOpen={openPanel === "icons"} onOpen={(tab) => {
            if (openPanel !== "icons") api.updateScene({ appState: { openPopup: null, openMenu: null, openSidebar: null } });
            setReplacementId(null);
            setOpenPanel(openPanel === "icons" && libraryTab === tab ? null : "icons");
            setLibraryTab(tab);
          }} onNewCode={() => { closePanel(); setCodeEditor({ block: null }); }} onEditCode={() => {
            if (selectedCodeBlock) { closePanel(); setCodeEditor({ block: selectedCodeBlock }); }
          }} hasSelectedCode={!!selectedCodeBlock} />
          {icons.length > 0 && <IconLibrary api={api} icons={icons} favorites={iconPreferences.favorites} recent={iconPreferences.recent} onInsert={addIcon} onFavorite={toggleFavorite} onAddTemplate={addTemplate} savedTemplates={savedTemplates} selectedTemplateId={selectedTemplateId} onSelectTemplate={setSelectedTemplateId} onSaveTemplate={saveCurrentTemplate} onUpdateTemplate={() => void saveCurrentTemplate("", true, selectedTemplateId)} onInsertTemplate={insertSavedTemplate} onDeleteTemplate={() => void deleteSavedTemplate()} templateBusy={templateBusy} templateError={templateError} preferenceError={preferenceError} isOpen={openPanel === "icons"} onClose={closePanel} libraryTab={libraryTab} setLibraryTab={(tab) => { if (tab !== "icons") setReplacementId(null); setLibraryTab(tab); }} replacing={!!replacementId} onCancelReplacement={() => setReplacementId(null)} query={iconQuery} setQuery={setIconQuery} category={iconCategory} setCategory={setIconCategory} />}
        </>
      )}
      {api && codeEditor && <CodeBlockEditor key={`${activePageId}-${codeEditor.block?.id ?? "new"}`} api={api} selectedBlock={codeEditor.block} onClose={() => setCodeEditor(null)} />}
      {api && (
        <>
          <HighlightLayer
            api={api}
            elements={elements}
            highlightedElementId={highlightedElementId}
          />
          <WritingToolbar api={api} elements={elements} selectedIds={selectedIds} />
          <PenWidthOption api={api} rootRef={appShellRef} elements={elements} selectedIds={selectedIds} penActive={penActive} currentWidth={currentStrokeWidth} />
          <ExtraColorRows api={api} rootRef={appShellRef} elements={elements} />
          <CurveEditOption api={api} rootRef={appShellRef} elements={elements} selectedIds={selectedIds} />
          <ConnectOption api={api} rootRef={appShellRef} elements={elements} selectedIds={selectedIds} onReplace={(id) => {
            if (!icons.length) {
              setLibraryError("The icon library is not available.");
              return;
            }
            setReplacementId(id);
            setIconQuery("");
            setIconCategory("All categories");
            setLibraryTab("icons");
            setOpenPanel("icons");
          }} />
          {!isPresenting && <QuickConnect api={api} elements={elements} selectedIds={selectedIds} onDrop={(draft, targetId, via) => {
            try {
              if (targetId) createQuickArrow(api, draft, targetId);
              else {
                const scene = api.getSceneElements();
                const source = iconAnchor(scene, scene.find((element) => element.id === draft.sourceId), icons);
                const newId = duplicateQuickConnection(api, draft);
                if (source && via === "drag" && activePageId) {
                  const position = sceneCoordsToViewportCoords({ sceneX: draft.position.x, sceneY: draft.position.y }, api.getAppState());
                  setQuickIconPicker({ id: newId, pageId: activePageId, position });
                }
              }
              setLibraryError(null);
              setReplacementId(null);
            } catch (error) {
              setLibraryError(`Could not create the connector: ${error instanceof Error ? error.message : String(error)}`);
            }
          }} />}
          {!isPresenting && quickIconPicker && quickIconPicker.pageId === activePageId && <QuickIconPicker
            api={api}
            icons={icons}
            onClose={closeQuickIconPicker}
            onChoose={async (icon) => {
              const { id, pageId } = quickIconPicker;
              await insertIcon(api, icon, undefined, () => boardRef.current?.activePageId === pageId, id);
              const current = iconPreferencesRef.current;
              saveIconPreferences({ ...current, recent: [icon.id, ...current.recent.filter((item) => item !== icon.id)].slice(0, 12) });
            }}
            position={quickIconPicker.position}
          />}
          {!isPresenting && !codeEditor && <CodeBlockResize api={api} elements={elements} selectedIds={selectedIds} />}
          <ArrowheadGrid api={api} rootRef={appShellRef} elements={elements} selectedIds={selectedIds} />
          <CanvasColors api={api} color={canvasColor} gridStyle={activeGridStyle} onGridStyleChange={changeGridStyle} isOpen={openPanel === "canvas"} onToggle={() => togglePanel("canvas")} />
          <div className="export-menu">
            <button
              aria-expanded={openPanel === "export"}
              disabled={exporting}
              onClick={() => togglePanel("export")}
              type="button"
            >
              {exporting ? "Preparing export…" : "Export"}
            </button>
            {openPanel === "export" && (
              <div className="export-menu__options">
                <button disabled={exporting} onClick={() => void exportBoard("jpeg")} type="button">
                  JPEG · current page
                </button>
                <button disabled={exporting} onClick={() => void exportBoard("pdf")} type="button">
                  PDF · all pages
                </button>
                <button disabled={exporting || !savedTemplates} onClick={downloadBackup} type="button">
                  Download editable backup
                </button>
                {isTauri() && <button onClick={() => void chooseBackupFolder()} type="button">
                  {backupFolder ? "Change automatic backup folder" : "Choose automatic backup folder"}
                </button>}
                <button disabled={exporting || !savedTemplates} onClick={() => backupInputRef.current?.click()} type="button">
                  Restore backup alongside current work
                </button>
                <input
                  ref={backupInputRef}
                  accept=".json,application/json"
                  aria-label="Select an ITKDraw backup"
                  hidden
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void importBackup(file);
                  }}
                  type="file"
                />
                <small>For PDF, choose Save as PDF in the print dialog.</small>
                {backupFolder && <small>Automatic backups: {backupFolder}. Keeps the latest 20.</small>}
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
      {backupMessage && (
        <p className="app-error app-notice" role="status">
          {backupMessage}
          <button onClick={() => setBackupMessage(null)} type="button" aria-label="Dismiss backup message">×</button>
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
      <div className="save-status">
        <span className="board-brand"><span>IT</span>kannadigaru</span>
        <span aria-live="polite">{saveStatus}</span>
      </div>
    </div>
    {backupBusy && <div className="backup-progress" role="status">Restoring backup… Please wait.</div>}
    </>
  );
}
