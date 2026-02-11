// ==========================================
// Offline Cache Manager
// IndexedDB-based with in-memory fallback
// ==========================================

var DB_NAME = 'lightman-cache';
var STORE_NAME = 'entries';
var DB_VERSION = 1;
var DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
var PREFIX = '[OfflineCache]';

// ==========================================
// Types
// ==========================================

interface CacheEntry {
  key: string;
  data: unknown;
  cachedAt: number;
  expiresAt: number;
}

// ==========================================
// In-memory fallback
// ==========================================

var memoryStore: { [key: string]: CacheEntry } = {};

function memoryGet(key: string): CacheEntry | null {
  var entry = memoryStore[key];
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    delete memoryStore[key];
    return null;
  }
  return entry;
}

function memorySet(key: string, data: unknown, ttlMs: number): void {
  var now = Date.now();
  memoryStore[key] = {
    key: key,
    data: data,
    cachedAt: now,
    expiresAt: now + ttlMs,
  };
}

function memoryRemove(key: string): void {
  delete memoryStore[key];
}

function memoryClear(): void {
  var keys = Object.keys(memoryStore);
  for (var i = 0; i < keys.length; i++) {
    delete memoryStore[keys[i]];
  }
}

function memoryHas(key: string): boolean {
  var entry = memoryStore[key];
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    delete memoryStore[key];
    return false;
  }
  return true;
}

// ==========================================
// IndexedDB helpers
// ==========================================

var _dbInstance: IDBDatabase | null = null;
var _dbFailed = false;

function isIDBAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch (_e) {
    return false;
  }
}

function openDB(): Promise<IDBDatabase> {
  if (_dbInstance) {
    return Promise.resolve(_dbInstance);
  }

  if (_dbFailed) {
    return Promise.reject(new Error('IndexedDB previously failed to open'));
  }

  return new Promise(function (resolve, reject) {
    try {
      var request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };

      request.onsuccess = function () {
        _dbInstance = request.result;

        // Handle unexpected close
        _dbInstance.onclose = function () {
          _dbInstance = null;
        };

        resolve(_dbInstance);
      };

      request.onerror = function () {
        _dbFailed = true;
        console.warn(PREFIX, 'Failed to open IndexedDB, falling back to memory');
        reject(request.error);
      };
    } catch (e) {
      _dbFailed = true;
      console.warn(PREFIX, 'IndexedDB not available, falling back to memory');
      reject(e);
    }
  });
}

function idbGet(key: string): Promise<CacheEntry | null> {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var store = tx.objectStore(STORE_NAME);
        var request = store.get(key);

        request.onsuccess = function () {
          var entry = request.result as CacheEntry | undefined;
          if (!entry) {
            resolve(null);
            return;
          }
          // Check expiration
          if (Date.now() > entry.expiresAt) {
            // Expired — remove in background, return null
            idbRemove(key).catch(function () { /* ignore cleanup errors */ });
            resolve(null);
            return;
          }
          resolve(entry);
        };

        request.onerror = function () {
          reject(request.error);
        };
      } catch (e) {
        reject(e);
      }
    });
  });
}

function idbSet(key: string, data: unknown, ttlMs: number): Promise<void> {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      try {
        var now = Date.now();
        var entry: CacheEntry = {
          key: key,
          data: data,
          cachedAt: now,
          expiresAt: now + ttlMs,
        };

        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var request = store.put(entry);

        request.onsuccess = function () {
          resolve();
        };

        request.onerror = function () {
          reject(request.error);
        };
      } catch (e) {
        reject(e);
      }
    });
  });
}

function idbRemove(key: string): Promise<void> {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var request = store.delete(key);

        request.onsuccess = function () {
          resolve();
        };

        request.onerror = function () {
          reject(request.error);
        };
      } catch (e) {
        reject(e);
      }
    });
  });
}

function idbClear(): Promise<void> {
  return openDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var request = store.clear();

        request.onsuccess = function () {
          resolve();
        };

        request.onerror = function () {
          reject(request.error);
        };
      } catch (e) {
        reject(e);
      }
    });
  });
}

function idbHas(key: string): Promise<boolean> {
  return idbGet(key).then(function (entry) {
    return entry !== null;
  });
}

// ==========================================
// Public API — wraps IDB with memory fallback
// ==========================================

var offlineCache = {
  get: function (key: string): Promise<unknown | null> {
    if (!isIDBAvailable() || _dbFailed) {
      var entry = memoryGet(key);
      return Promise.resolve(entry ? entry.data : null);
    }

    return idbGet(key).then(
      function (entry) {
        return entry ? entry.data : null;
      },
      function (_err) {
        console.warn(PREFIX, 'IDB get failed for key "' + key + '", using memory fallback');
        var fallback = memoryGet(key);
        return fallback ? fallback.data : null;
      }
    );
  },

  set: function (key: string, data: unknown, ttlMs?: number): Promise<void> {
    var ttl = ttlMs !== undefined ? ttlMs : DEFAULT_TTL_MS;

    // Always write to memory as backup
    memorySet(key, data, ttl);

    if (!isIDBAvailable() || _dbFailed) {
      return Promise.resolve();
    }

    return idbSet(key, data, ttl).then(
      function () { /* success */ },
      function (_err) {
        console.warn(PREFIX, 'IDB set failed for key "' + key + '", stored in memory only');
      }
    );
  },

  remove: function (key: string): Promise<void> {
    memoryRemove(key);

    if (!isIDBAvailable() || _dbFailed) {
      return Promise.resolve();
    }

    return idbRemove(key).then(
      function () { /* success */ },
      function (_err) {
        console.warn(PREFIX, 'IDB remove failed for key "' + key + '"');
      }
    );
  },

  clear: function (): Promise<void> {
    memoryClear();

    if (!isIDBAvailable() || _dbFailed) {
      return Promise.resolve();
    }

    return idbClear().then(
      function () { /* success */ },
      function (_err) {
        console.warn(PREFIX, 'IDB clear failed');
      }
    );
  },

  has: function (key: string): Promise<boolean> {
    if (!isIDBAvailable() || _dbFailed) {
      return Promise.resolve(memoryHas(key));
    }

    return idbHas(key).then(
      function (exists) {
        return exists;
      },
      function (_err) {
        console.warn(PREFIX, 'IDB has failed for key "' + key + '", using memory fallback');
        return memoryHas(key);
      }
    );
  },
};

export { offlineCache };
export type { CacheEntry };
