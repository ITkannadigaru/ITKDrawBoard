import type { BoardPage, SavedBoard, SavedTemplate, TrashedPage } from "./sceneStorage";

type BoardBackup = {
  format: "itkdraw-backup";
  version: 1;
  board: SavedBoard;
  templates: SavedTemplate[];
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateScene(scene: unknown, label: string, allowEmpty: boolean): asserts scene is string | null {
  if (scene === null && allowEmpty) return;
  if (typeof scene !== "string") throw new Error(`${label} has invalid scene data.`);
  let data: unknown;
  try {
    data = JSON.parse(scene);
  } catch {
    throw new Error(`${label} contains invalid scene JSON.`);
  }
  if (!record(data) || data.type !== "excalidraw" || !record(data.appState) ||
      !Array.isArray(data.elements) ||
      (data.files !== undefined && !record(data.files))) {
    throw new Error(`${label} has invalid scene data.`);
  }
  const files = record(data.files) ? data.files : {};
  const ids = new Set<string>();
  for (const element of data.elements) {
    if (!record(element) || typeof element.id !== "string" || !element.id ||
        typeof element.type !== "string" || !element.type || ids.has(element.id) ||
        !["x", "y", "width", "height"].every((key) => typeof element[key] === "number" && Number.isFinite(element[key]))) {
      throw new Error(`${label} contains an invalid drawing element.`);
    }
    ids.add(element.id);
    if (element.type === "image" && !element.isDeleted) {
      const file = typeof element.fileId === "string" ? files[element.fileId] : undefined;
      if (!record(file) || file.id !== element.fileId || typeof file.dataURL !== "string" || !file.dataURL.startsWith("data:image/")) {
        throw new Error(`${label} is missing an embedded image.`);
      }
    }
  }
}

function validatePage(value: unknown, trashed: boolean): asserts value is BoardPage | TrashedPage {
  if (!record(value) || typeof value.id !== "string" || !value.id ||
      typeof value.name !== "string" || !value.name.trim() ||
      (value.gridStyle !== undefined && value.gridStyle !== "none" && value.gridStyle !== "dots") ||
      (trashed && (typeof value.deletedAt !== "number" || !Number.isFinite(value.deletedAt)))) {
    throw new Error("The backup contains an invalid page.");
  }
  validateScene(value.scene, `Page "${value.name}"`, true);
}

export function parseBackup(text: string): BoardBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid backup JSON.");
  }
  if (!record(data) || data.format !== "itkdraw-backup" || data.version !== 1 ||
      !record(data.board) || !Array.isArray(data.board.pages) || !data.board.pages.length ||
      typeof data.board.activePageId !== "string" ||
      (data.board.trash !== undefined && !Array.isArray(data.board.trash)) ||
      !Array.isArray(data.templates)) {
    throw new Error("This is not a supported ITKDraw backup.");
  }
  const board = data.board;
  const pages = board.pages as unknown[];
  const trash = (board.trash ?? []) as unknown[];
  pages.forEach((page) => validatePage(page, false));
  trash.forEach((page) => validatePage(page, true));
  const ids = [...pages, ...trash].map((page) => (page as BoardPage).id);
  if (new Set(ids).size !== ids.length || !pages.some((page) => (page as BoardPage).id === board.activePageId)) {
    throw new Error("The backup contains duplicate or invalid page IDs.");
  }
  const templateIds = new Set<string>();
  for (const template of data.templates) {
    if (!record(template) || typeof template.id !== "string" || !template.id ||
        typeof template.name !== "string" || !template.name.trim() || templateIds.has(template.id)) {
      throw new Error("The backup contains an invalid template.");
    }
    templateIds.add(template.id);
    validateScene(template.scene, `Template "${template.name}"`, false);
  }
  return data as BoardBackup;
}

export function createBackup(board: SavedBoard, templates: SavedTemplate[]): string {
  const text = JSON.stringify({ format: "itkdraw-backup", version: 1, board, templates });
  parseBackup(text);
  return text;
}

export function mergeBackup(current: SavedBoard, templates: SavedTemplate[], backup: BoardBackup) {
  const uniqueName = (name: string, used: Set<string>) => {
    let result = name;
    let number = 1;
    while (used.has(result.toLocaleLowerCase())) {
      result = `${name} (imported${number > 1 ? ` ${number}` : ""})`;
      number++;
    }
    used.add(result.toLocaleLowerCase());
    return result;
  };
  const pageNames = new Set([...current.pages, ...(current.trash ?? [])].map(({ name }) => name.toLocaleLowerCase()));
  const templateNames = new Set(templates.map(({ name }) => name.toLocaleLowerCase()));
  const copyPage = <T extends BoardPage>(page: T): T => ({
    ...page,
    id: crypto.randomUUID(),
    name: uniqueName(page.name, pageNames),
  });
  return {
    board: {
      ...current,
      pages: [...current.pages, ...backup.board.pages.map(copyPage)],
      trash: [...(current.trash ?? []), ...(backup.board.trash ?? []).map(copyPage)],
    },
    templates: [...templates, ...backup.templates.map((template) => ({
      ...template,
      id: crypto.randomUUID(),
      name: uniqueName(template.name, templateNames),
    }))],
  };
}
