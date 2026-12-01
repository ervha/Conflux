// ブラウザの IndexedDB を使った KeyValueStore（追加の依存なしで動く）。
import type { MutableKeyValueStore } from './localStore';

export const DEFAULT_IDB_NAME = 'conflux-guest';
export const DEFAULT_IDB_STORE = 'entries';
const DB_VERSION = 1;

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB リクエストに失敗しました。'));
  });
}

function promisifyTx(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB トランザクションに失敗しました。'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB トランザクションが中断されました。'));
  });
}

export class IndexedDbStore implements MutableKeyValueStore {
  private readonly dbName: string;
  private readonly storeName: string;
  private openPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName = DEFAULT_IDB_NAME, storeName = DEFAULT_IDB_STORE) {
    this.dbName = dbName;
    this.storeName = storeName;
  }

  private open(): Promise<IDBDatabase> {
    if (this.openPromise) return this.openPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB が利用できません。'));
    }
    this.openPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.openPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        this.openPromise = null;
        reject(request.error ?? new Error('IndexedDB を開けません。'));
      };
      request.onblocked = () => {
        this.openPromise = null;
        reject(new Error('IndexedDB がブロックされています。'));
      };
    });
    return this.openPromise;
  }

  async keys(): Promise<string[]> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, 'readonly');
    const store = tx.objectStore(this.storeName);
    const all = await promisifyRequest(store.getAllKeys());
    await promisifyTx(tx);
    return all.map((k) => String(k));
  }

  async get(key: string): Promise<string | undefined> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, 'readonly');
    const store = tx.objectStore(this.storeName);
    const val = await promisifyRequest(store.get(key));
    await promisifyTx(tx);
    return typeof val === 'string' ? val : undefined;
  }

  async set(key: string, value: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, 'readwrite');
    const store = tx.objectStore(this.storeName);
    store.put(value, key);
    await promisifyTx(tx);
  }

  async mutate(key: string, update: (current: string | undefined) => string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, 'readwrite');
    const store = tx.objectStore(this.storeName);
    const done = promisifyTx(tx);
    const request = store.get(key);
    let updateError: unknown;
    request.onsuccess = () => {
      try {
        const value: unknown = request.result;
        store.put(update(typeof value === 'string' ? value : undefined), key);
      } catch (error) {
        updateError = error;
        tx.abort();
      }
    };
    await done.catch((error: unknown) => { throw updateError ?? error; });
  }

  async deleteIf(key: string, expected: string): Promise<boolean> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, 'readwrite');
    const store = tx.objectStore(this.storeName);
    const done = promisifyTx(tx);
    const request = store.get(key);
    let deleted = false;
    request.onsuccess = () => {
      if (request.result === expected) {
        store.delete(key);
        deleted = true;
      }
    };
    await done;
    return deleted;
  }

  async delete(key: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(this.storeName, 'readwrite');
    const store = tx.objectStore(this.storeName);
    store.delete(key);
    await promisifyTx(tx);
  }

  async close(): Promise<void> {
    if (!this.openPromise) return;
    const db = await this.openPromise.catch(() => null);
    this.openPromise = null;
    db?.close();
  }
}
