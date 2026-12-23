import * as FS from 'expo-file-system/legacy';

import { CobraVoice } from '../../modules/cobra-voice';

export type VoiceModel = {
  id: string;
  name: string;
  tagline: string;
  repo: string;
  /** rough minimum phone memory for it to load without iOS stopping the app */
  minMemoryMB: number;
  files: { path: string; bytes: number }[];
};

const COMMON = [
  { path: 'config.json', bytes: 5_000 },
  { path: 'generation_config.json', bytes: 300 },
  { path: 'preprocessor_config.json', bytes: 200 },
  { path: 'tokenizer_config.json', bytes: 7_500 },
  { path: 'vocab.json', bytes: 2_776_833 },
  { path: 'merges.txt', bytes: 1_671_839 },
  { path: 'model.safetensors.index.json', bytes: 100_000 },
  { path: 'speech_tokenizer/config.json', bytes: 5_000 },
  { path: 'speech_tokenizer/configuration.json', bytes: 200 },
  { path: 'speech_tokenizer/preprocessor_config.json', bytes: 300 },
  { path: 'speech_tokenizer/model.safetensors', bytes: 682_300_000 },
];

/** Qwen3-TTS (Apache-2.0), MLX 4-bit builds from mlx-community on Hugging Face. */
export const MODELS: VoiceModel[] = [
  {
    id: 'qwen3-0.6b-4bit',
    name: 'Cobra Swift',
    tagline: 'Qwen3-TTS 0.6B · 1.7 GB · for phones with 4 GB+',
    repo: 'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit',
    minMemoryMB: 3500,
    files: [...COMMON, { path: 'model.safetensors', bytes: 1_006_800_000 }],
  },
];

/** Cobra uses one model (Swift: Max was too unstable on phones) ... */
export const MODEL = MODELS[0];

/** ... and one standard voice, with no style instructions: predictable before anything else. */
export const SPEAKER = 'aiden';

/** Folders of models older builds offered (Cobra Max). Deleted at launch to free their space. */
const RETIRED_MODEL_IDS = ['qwen3-1.7b-4bit'];

const ROOT = `${FS.documentDirectory}models/`;

/** Frees the space of models this build no longer uses. */
export async function deleteRetiredModels() {
  for (const id of RETIRED_MODEL_IDS) {
    const dir = `${ROOT}${id}/`;
    const info = await FS.getInfoAsync(dir);
    if (info.exists) await FS.deleteAsync(dir, { idempotent: true });
  }
}

export function modelDir(m: VoiceModel) {
  return `${ROOT}${m.id}/`;
}

export function totalBytes(m: VoiceModel) {
  return m.files.reduce((a, f) => a + f.bytes, 0);
}

export async function isDownloaded(m: VoiceModel) {
  const marker = await FS.getInfoAsync(`${modelDir(m)}.complete`);
  return marker.exists;
}

let active: FS.DownloadResumable | null = null;
let cancelled = false;

/** Downloads every file of the model (resumable per file). Progress is 0..1. */
export async function downloadModel(m: VoiceModel, onProgress: (p: number) => void) {
  cancelled = false;
  const dir = modelDir(m);
  await FS.makeDirectoryAsync(`${dir}speech_tokenizer`, { intermediates: true });
  CobraVoice?.excludeFromBackup(ROOT);
  const total = totalBytes(m);
  let done = 0;
  for (const f of m.files) {
    if (cancelled) throw new Error('Download cancelled');
    const dest = dir + f.path;
    const info = await FS.getInfoAsync(dest);
    if (info.exists && info.size && info.size >= f.bytes * 0.98) {
      done += f.bytes;
      onProgress(done / total);
      continue;
    }
    const url = `https://huggingface.co/${m.repo}/resolve/main/${f.path}`;
    active = FS.createDownloadResumable(url, dest, {}, (p) => {
      onProgress(Math.min(0.999, (done + p.totalBytesWritten) / total));
    });
    const res = await active.downloadAsync();
    active = null;
    if (!res || res.status >= 400) throw new Error(`Download failed (${res?.status ?? 'no response'}) for ${f.path}`);
    done += f.bytes;
  }
  await FS.writeAsStringAsync(`${dir}.complete`, String(Date.now()));
  CobraVoice?.excludeFromBackup(ROOT);
  onProgress(1);
}

export async function cancelDownload() {
  cancelled = true;
  await active?.pauseAsync().catch(() => {});
  active = null;
}

export async function deleteModel(m: VoiceModel) {
  await FS.deleteAsync(modelDir(m), { idempotent: true });
}

// ---- One shared download, so the setup screen and Voices show the same progress ----

export type DownloadState = { modelId: string; progress: number; error?: string } | null;
let state: DownloadState = null;
const listeners = new Set<(s: DownloadState) => void>();
const emit = (s: DownloadState) => {
  state = s;
  listeners.forEach((l) => l(s));
};

export function subscribeDownload(l: (s: DownloadState) => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const currentDownload = () => state;

/** Starts (or joins) the download of a model; resolves true once it is complete. */
export async function startDownload(m: VoiceModel): Promise<boolean> {
  if (state && !state.error) return state.modelId === m.id ? waitFor(m.id) : false;
  emit({ modelId: m.id, progress: 0 });
  try {
    await downloadModel(m, (p) => emit({ modelId: m.id, progress: p }));
    emit(null);
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    emit(cancelled ? null : { modelId: m.id, progress: state?.progress ?? 0, error: friendly(msg) });
    return false;
  }
}

function waitFor(id: string) {
  return new Promise<boolean>((resolve) => {
    const off = subscribeDownload((s) => {
      if (!s || s.modelId !== id || s.error) {
        off();
        resolve(!s);
      }
    });
  });
}

function friendly(msg: string) {
  if (/network|offline|internet|timed out|connection/i.test(msg)) {
    return 'The download stopped because the connection dropped. Tap to continue where it left off.';
  }
  return `The download stopped: ${msg}. Tap to try again.`;
}

