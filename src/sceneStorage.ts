const DATABASE_NAME = "itk-architecture-studio";
const STORE_NAME = "scene";
const SCENE_KEY = "current";
const BOARD_KEY = "pages-v1";
const TEMPLATES_KEY = "templates-v1";

export type BoardPage = {
  id: string;
  name: string;
  scene: string | null;
  gridStyle?: "none" | "dots";
};

export type TrashedPage = BoardPage & { deletedAt: number };

export type SavedBoard = {
  pages: BoardPage[];
  activePageId: string;
  trash?: TrashedPage[];
};

export type SavedTemplate = {
  id: string;
  name: string;
  scene: string;
};

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Unable to open local board storage."));
    request.onblocked = () =>
      reject(new Error("Local board storage upgrade is blocked."));
  });
}

export async function loadSavedBoard(): Promise<SavedBoard> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const boardRequest = store.get(BOARD_KEY);
    const legacyRequest = store.get(SCENE_KEY);
    return await new Promise<SavedBoard>((resolve, reject) => {
      transaction.oncomplete = () => {
        const board: unknown = boardRequest.result;
        if (board !== undefined) {
          if (
            typeof board !== "object" || board === null ||
            !("pages" in board) || !Array.isArray(board.pages) ||
            !board.pages.length ||
            !board.pages.every((page: unknown) =>
              typeof page === "object" && page !== null &&
              "id" in page && typeof page.id === "string" &&
              "name" in page && typeof page.name === "string" &&
              "scene" in page && (page.scene === null || typeof page.scene === "string") &&
              (!("gridStyle" in page) || page.gridStyle === "none" || page.gridStyle === "dots"),
            ) ||
            ("trash" in board && (!Array.isArray(board.trash) ||
              !board.trash.every((page: unknown) =>
                typeof page === "object" && page !== null &&
                "id" in page && typeof page.id === "string" &&
                "name" in page && typeof page.name === "string" &&
                "scene" in page && (page.scene === null || typeof page.scene === "string") &&
                "deletedAt" in page && typeof page.deletedAt === "number" && Number.isFinite(page.deletedAt) &&
                (!("gridStyle" in page) || page.gridStyle === "none" || page.gridStyle === "dots"),
              ))) ||
            !("activePageId" in board) || typeof board.activePageId !== "string" ||
            !board.pages.some((page: BoardPage) => page.id === board.activePageId) ||
            new Set([...board.pages, ...("trash" in board ? board.trash as TrashedPage[] : [])].map((page) => page.id)).size !==
              board.pages.length + ("trash" in board ? (board.trash as TrashedPage[]).length : 0)
          ) {
            reject(new Error("The saved pages data is malformed."));
            return;
          }
          resolve(board as SavedBoard);
          return;
        }

        const legacy: unknown = legacyRequest.result;
        if (legacy !== undefined && typeof legacy !== "string") {
          reject(new Error("The saved board data is malformed."));
          return;
        }
        const id = crypto.randomUUID();
        resolve({
          pages: [{ id, name: "Page 1", scene: legacy ?? null }],
          activePageId: id,
        });
      };
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Unable to read the saved board."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Reading the saved board was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function saveBoard(board: SavedBoard) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(board, BOARD_KEY);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Unable to save the board."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Saving the board was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function loadSavedTemplates(): Promise<SavedTemplate[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(TEMPLATES_KEY);
    return await new Promise<SavedTemplate[]>((resolve, reject) => {
      transaction.oncomplete = () => {
        const templates: unknown = request.result;
        if (templates === undefined) {
          resolve([]);
        } else if (
          Array.isArray(templates) &&
          templates.every((template: unknown) =>
            typeof template === "object" && template !== null &&
            "id" in template && typeof template.id === "string" &&
            "name" in template && typeof template.name === "string" &&
            "scene" in template && typeof template.scene === "string",
          ) &&
          new Set(templates.map((template: SavedTemplate) => template.id)).size === templates.length
        ) {
          resolve(templates as SavedTemplate[]);
        } else {
          reject(new Error("The saved templates data is malformed."));
        }
      };
      transaction.onerror = () => reject(transaction.error ?? new Error("Unable to read saved templates."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Reading saved templates was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function saveTemplates(templates: SavedTemplate[]) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(templates, TEMPLATES_KEY);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Unable to save templates."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Saving templates was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function saveBoardAndTemplates(board: SavedBoard, templates: SavedTemplate[]) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    try {
      store.put(board, BOARD_KEY);
      store.put(templates, TEMPLATES_KEY);
    } catch (error) {
      transaction.abort();
      throw error;
    }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Unable to restore the backup."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Restoring the backup was aborted."));
    });
  } finally {
    database.close();
  }
}
