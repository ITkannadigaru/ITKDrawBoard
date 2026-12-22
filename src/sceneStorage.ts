const DATABASE_NAME = "itk-architecture-studio";
const STORE_NAME = "scene";
const SCENE_KEY = "current";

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

export async function loadSavedScene() {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(SCENE_KEY);
    return await new Promise<string | null>((resolve, reject) => {
      request.onsuccess = () =>
        resolve(typeof request.result === "string" ? request.result : null);
      request.onerror = () =>
        reject(request.error ?? new Error("Unable to read the saved board."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Reading the saved board was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function saveScene(serializedScene: string) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(serializedScene, SCENE_KEY);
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
