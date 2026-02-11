'use client';

/**
 * IndexedDB-based cache for offline support.
 * Stores: device configs, app configs, playlists, content metadata.
 * Designed to work on Chromium 56+ (IndexedDB is supported).
 */

var DB_NAME = 'lightman-cache';
var DB_VERSION = 1;

var STORES = {
  configs: 'configs',       // App instance configs
  playlists: 'playlists',   // Playlist data
  content: 'content',       // Content metadata
  deviceConfig: 'deviceConfig', // Device configuration
};

function openDB(): Promise<IDBDatabase> {
  return new Promise(function(resolve, reject) {
    var request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = function(event) {
      var db = (event.target as IDBOpenDBRequest).result;
      // Create object stores if they don't exist
      if (!db.objectStoreNames.contains(STORES.configs)) {
        db.createObjectStore(STORES.configs, { keyPath: 'instanceId' });
      }
      if (!db.objectStoreNames.contains(STORES.playlists)) {
        db.createObjectStore(STORES.playlists, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.content)) {
        db.createObjectStore(STORES.content, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.deviceConfig)) {
        db.createObjectStore(STORES.deviceConfig, { keyPath: 'deviceId' });
      }
    };

    request.onsuccess = function(event) {
      resolve((event.target as IDBOpenDBRequest).result);
    };

    request.onerror = function(event) {
      reject(new Error('Failed to open IndexedDB: ' + (event.target as IDBOpenDBRequest).error));
    };
  });
}

function dbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  return openDB().then(function(db) {
    return new Promise(function(resolve, reject) {
      var tx = db.transaction(storeName, 'readonly');
      var store = tx.objectStore(storeName);
      var request = store.get(key);

      request.onsuccess = function() {
        resolve(request.result as T | undefined);
      };
      request.onerror = function() {
        reject(new Error('Failed to get from ' + storeName));
      };
    });
  });
}

function dbPut<T>(storeName: string, value: T): Promise<void> {
  return openDB().then(function(db) {
    return new Promise(function(resolve, reject) {
      var tx = db.transaction(storeName, 'readwrite');
      var store = tx.objectStore(storeName);
      var request = store.put(value);

      request.onsuccess = function() {
        resolve();
      };
      request.onerror = function() {
        reject(new Error('Failed to put to ' + storeName));
      };
    });
  });
}

function dbDelete(storeName: string, key: string): Promise<void> {
  return openDB().then(function(db) {
    return new Promise(function(resolve, reject) {
      var tx = db.transaction(storeName, 'readwrite');
      var store = tx.objectStore(storeName);
      var request = store.delete(key);

      request.onsuccess = function() {
        resolve();
      };
      request.onerror = function() {
        reject(new Error('Failed to delete from ' + storeName));
      };
    });
  });
}

// Public API

export var cache = {
  // Configs
  getConfig: function(instanceId: string) {
    return dbGet(STORES.configs, instanceId);
  },
  setConfig: function(config: { instanceId: string; [key: string]: unknown }) {
    return dbPut(STORES.configs, config);
  },

  // Playlists
  getPlaylist: function(playlistId: string) {
    return dbGet(STORES.playlists, playlistId);
  },
  setPlaylist: function(playlist: { id: string; [key: string]: unknown }) {
    return dbPut(STORES.playlists, playlist);
  },

  // Content
  getContent: function(contentId: string) {
    return dbGet(STORES.content, contentId);
  },
  setContent: function(content: { id: string; [key: string]: unknown }) {
    return dbPut(STORES.content, content);
  },

  // Device config
  getDeviceConfig: function(deviceId: string) {
    return dbGet(STORES.deviceConfig, deviceId);
  },
  setDeviceConfig: function(config: { deviceId: string; [key: string]: unknown }) {
    return dbPut(STORES.deviceConfig, config);
  },
  deleteDeviceConfig: function(deviceId: string) {
    return dbDelete(STORES.deviceConfig, deviceId);
  },
};
