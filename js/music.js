import { uid } from './utils.js';

const DB_NAME = 'pulse-music-db';
const DB_VERSION = 1;
const META_STORE = 'meta';
const BLOB_STORE = 'blobs';

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open music storage.'));
  });
}

function txStore(db, storeName, mode = 'readonly') {
  return db.transaction(storeName, mode).objectStore(storeName);
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function listMeta() {
  const db = await openDB();
  const items = await requestToPromise(txStore(db, META_STORE).getAll());
  db.close();
  return items.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
}

async function getBlob(id) {
  const db = await openDB();
  const blob = await requestToPromise(txStore(db, BLOB_STORE).get(id));
  db.close();
  return blob || null;
}

async function saveMeta(meta) {
  const db = await openDB();
  await requestToPromise(txStore(db, META_STORE, 'readwrite').put(meta));
  db.close();
}

export async function addTracksToLibrary(files) {
  const db = await openDB();
  const added = [];
  const skipped = [];
  for (const file of files) {
    const looksAudio = file.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|oga|flac|opus|weba)$/i.test(file.name);
    if (!looksAudio) {
      skipped.push({ name: file.name, reason: 'Not an audio file' });
      continue;
    }
    if (file.size > 150 * 1024 * 1024) {
      skipped.push({ name: file.name, reason: 'Larger than 150 MB' });
      continue;
    }
    const meta = {
      id: uid('track'),
      name: file.name.replace(/\.[^.]+$/, ''),
      fileName: file.name,
      type: file.type || 'audio/mpeg',
      size: file.size,
      duration: 0,
      addedAt: Date.now(),
    };
    try {
      await requestToPromise(txStore(db, BLOB_STORE, 'readwrite').put(file, meta.id));
      await requestToPromise(txStore(db, META_STORE, 'readwrite').put(meta));
      added.push(meta);
    } catch {
      skipped.push({ name: file.name, reason: 'Could not be stored' });
    }
  }
  db.close();
  return { added, skipped };
}

export async function estimateMusicStorage() {
  if (!navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}

export class MusicPlayer extends EventTarget {
  constructor() {
    super();
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.volume = 0.8;
    this.tracks = [];
    this.currentId = null;
    this.shuffle = false;
    this.repeat = 'off';
    this._url = null;
    this._ready = false;
    this._pendingPlay = false;
    this._setupAudio();
    this._setupMediaSession();
  }

  _emit(reason = 'change') {
    this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  }

  _setupAudio() {
    this.audio.addEventListener('play', () => this._emit('play'));
    this.audio.addEventListener('pause', () => this._emit('pause'));
    this.audio.addEventListener('timeupdate', () => this._emit('time'));
    this.audio.addEventListener('loadedmetadata', () => {
      const track = this.currentTrack;
      if (track && Number.isFinite(this.audio.duration)) {
        track.duration = this.audio.duration;
        saveMeta(track).catch(() => {});
      }
      if (this._pendingPlay) {
        this._pendingPlay = false;
        this.audio.play().catch(() => {});
      }
      this._emit('meta');
    });
    this.audio.addEventListener('ended', () => {
      if (this.repeat === 'one') {
        this.audio.currentTime = 0;
        this.audio.play().catch(() => {});
        return;
      }
      const atEnd = this.tracks.length && this.tracks[this.tracks.length - 1]?.id === this.currentId;
      if (this.repeat === 'off' && atEnd && !this.shuffle) {
        this._emit('ended');
        return;
      }
      this.next(true);
    });
    this.audio.addEventListener('error', () => this._emit('error'));
  }

  _setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => this.toggle());
    ms.setActionHandler('pause', () => this.pause());
    ms.setActionHandler('nexttrack', () => this.next());
    ms.setActionHandler('previoustrack', () => this.prev());
    ms.setActionHandler('stop', () => this.pause());
    try {
      ms.setActionHandler('seekto', (details) => {
        if (Number.isFinite(details.seekTime)) this.seek(details.seekTime);
      });
    } catch {
      /* noop */
    }
  }

  _updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const track = this.currentTrack;
    if (track) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.name || 'Untitled track',
          artist: 'Pulse Sports',
          album: 'Workout playlist',
          artwork: [
            { src: './assets/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: './assets/icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        });
      } catch {
        /* noop */
      }
    }
    navigator.mediaSession.playbackState = this.audio.paused ? 'paused' : 'playing';
  }

  async init() {
    try {
      this.tracks = await listMeta();
    } catch {
      this.tracks = [];
    }
    this._ready = true;
    this._emit('ready');
  }

  get currentTrack() {
    return this.tracks.find((t) => t.id === this.currentId) || null;
  }

  get currentIndex() {
    return this.tracks.findIndex((t) => t.id === this.currentId);
  }

  get playing() {
    return !this.audio.paused && !this.audio.ended;
  }

  get duration() {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : this.currentTrack?.duration || 0;
  }

  get currentTime() {
    return this.audio.currentTime || 0;
  }

  async addFiles(files) {
    const result = await addTracksToLibrary(Array.from(files));
    this.tracks = await listMeta();
    this._emit('library');
    return result;
  }

  async removeTrack(id) {
    const db = await openDB();
    await requestToPromise(txStore(db, BLOB_STORE, 'readwrite').delete(id));
    await requestToPromise(txStore(db, META_STORE, 'readwrite').delete(id));
    db.close();
    const wasCurrent = this.currentId === id;
    this.tracks = this.tracks.filter((t) => t.id !== id);
    if (wasCurrent) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this.currentId = null;
      this._revokeUrl();
    }
    this._emit('library');
  }

  _revokeUrl() {
    if (this._url) {
      URL.revokeObjectURL(this._url);
      this._url = null;
    }
  }

  async playTrack(id) {
    const track = this.tracks.find((t) => t.id === id);
    if (!track) return false;
    if (this.currentId === id && this.audio.src) {
      try {
        await this.audio.play();
        this._updateMediaSession();
        return true;
      } catch {
        return false;
      }
    }
    try {
      const blob = await getBlob(id);
      if (!blob) throw new Error('Missing file');
      this._revokeUrl();
      this._url = URL.createObjectURL(blob);
      this.currentId = id;
      this.audio.src = this._url;
      this._pendingPlay = true;
      this.audio.load();
      try {
        await this.audio.play();
      } catch {
        /* autoplay may wait for a gesture */
      }
      this._updateMediaSession();
      this._emit('track');
      return true;
    } catch {
      this._emit('error');
      return false;
    }
  }

  async toggle() {
    if (!this.tracks.length) return false;
    if (!this.currentId) return this.playTrack(this.tracks[0].id);
    if (this.audio.paused) {
      try {
        await this.audio.play();
        this._updateMediaSession();
      } catch {
        /* noop */
      }
    } else {
      this.audio.pause();
    }
    this._updateMediaSession();
    return true;
  }

  pause() {
    this.audio.pause();
    this._updateMediaSession();
  }

  next(auto = false) {
    if (!this.tracks.length) return;
    if (this.repeat === 'one' && auto) {
      this.audio.currentTime = 0;
      this.audio.play().catch(() => {});
      return;
    }
    let index = this.currentIndex;
    if (this.shuffle) {
      if (this.tracks.length === 1) index = 0;
      else {
        let nextIndex = index;
        while (nextIndex === index) nextIndex = Math.floor(Math.random() * this.tracks.length);
        index = nextIndex;
      }
    } else {
      index = index < 0 ? 0 : (index + 1) % this.tracks.length;
    }
    this.playTrack(this.tracks[index].id);
  }

  prev() {
    if (!this.tracks.length) return;
    if (this.audio.currentTime > 4) {
      this.audio.currentTime = 0;
      return;
    }
    let index = this.currentIndex;
    index = index <= 0 ? this.tracks.length - 1 : index - 1;
    this.playTrack(this.tracks[index].id);
  }

  seek(seconds) {
    if (!Number.isFinite(this.audio.duration)) return;
    this.audio.currentTime = Math.min(this.audio.duration, Math.max(0, seconds));
    this._emit('time');
  }

  seekBy(delta) {
    this.seek((this.audio.currentTime || 0) + delta);
  }

  setVolume(value) {
    this.audio.volume = Math.min(1, Math.max(0, Number(value) || 0));
    this._emit('volume');
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    this._emit('shuffle');
  }

  cycleRepeat() {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    this._emit('repeat');
  }

  clearQueueIfEmpty() {
    return this.tracks.length === 0;
  }
}

export const music = new MusicPlayer();
