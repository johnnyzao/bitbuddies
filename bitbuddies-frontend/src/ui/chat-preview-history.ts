export const MAX_PREVIEW_IMAGE_BYTES = 8 * 1024 * 1024;
export const PREVIEW_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_PIXELS = 4_000_000;
const DB = 'bitbuddies-preview-history';
const STORE = 'captures';

export type SavedPreviewImage = { id: string; at: number; image: Blob };

export function previewHistoryKey(project?: string, session?: string, preview?: string): string | undefined {
  if (!project || !session || !preview) return;
  const slashes = project.replaceAll('\\', '/').replace(/\/+$/, '');
  const path = /^[a-z]:\/|^\/\//i.test(slashes) ? slashes.toLowerCase() : slashes;
  return JSON.stringify([path || '/', session, preview]);
}

async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: ['scope', 'id'] }).createIndex('scope', 'scope');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = operation(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? request.error);
    });
  } finally { db.close(); }
}

export async function savedPreviewImages(scope: string): Promise<SavedPreviewImage[]> {
  const rows: SavedPreviewImage[] = await transaction('readonly', store => store.index('scope').getAll(scope));
  return rows.sort((a, b) => b.at - a.at);
}

export async function savePreviewImage(scope: string, file: Blob): Promise<void> {
  if (!PREVIEW_IMAGE_TYPES.includes(file.type) || !file.size || file.size > MAX_PREVIEW_IMAGE_BYTES) throw new Error('Invalid image');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    const { width, height } = bitmap;
    if (!width || !height || width * height > MAX_PIXELS) throw new Error('Invalid image size');
    canvas.width = width;
    canvas.height = height;
    const paint = canvas.getContext('2d');
    if (!paint) throw new Error('Canvas unavailable');
    paint.drawImage(bitmap, 0, 0);
  } finally { bitmap.close(); }
  // Persist only raster pixels, without the file name or embedded file metadata.
  const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!image?.size || image.size > MAX_PREVIEW_IMAGE_BYTES) throw new Error('Invalid image size');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await image.arrayBuffer()));
  const id = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  try {
    await transaction('readwrite', store => store.add({ scope, id, at: Date.now(), image }));
  } catch (reason) {
    if (!(reason instanceof DOMException) || reason.name !== 'ConstraintError') throw reason;
  }
}
