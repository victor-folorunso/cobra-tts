import * as FS from 'expo-file-system/legacy';

import { DICTIONARY_BASE, DICTIONARY_FILES, KOKORO_BASE, KOKORO_FILES } from '@/lib/kokoro-files';

import { CobraVoice, type EngineKind } from '../../modules/cobra-voice';

/** Heading a voice is listed under on the Voices screen. */
export type VoiceGroup = 'United States' | 'United Kingdom' | 'Characters';
export type Voice = {
  /** the name the engine knows it by */
  id: string;
  name: string;
  group: VoiceGroup;
  gender?: 'Female' | 'Male';
};

export type VoiceModel = {
  id: EngineKind;
  /** Cobra's own name for it. The credits page names the open-source model behind it. */
  name: string;
  tagline: string;
  voices: Voice[];
  defaultVoice: string;
  /** exact sizes, so a file that was cut short is never taken for a finished one */
  files: { url: string; path: string; bytes: number }[];
  /** the single file is a zip to check and unpack */
  zip?: { sha256: string };
};

const kokoroVoice = (id: string): Voice => {
  const name = id.slice(3);
  return {
    id,
    name: name[0].toUpperCase() + name.slice(1),
    group: id[0] === 'a' ? 'United States' : 'United Kingdom',
    gender: id[1] === 'f' ? 'Female' : 'Male',
  };
};

const KOKORO_VOICES = (
  'af_heart af_bella af_nova af_sarah af_sky af_alloy af_aoede af_jessica af_kore af_nicole af_river ' +
  'am_michael am_fenrir am_adam am_echo am_eric am_liam am_onyx am_puck am_santa ' +
  'bf_emma bf_alice bf_isabella bf_lily bm_george bm_daniel bm_fable bm_lewis'
)
  .split(' ')
  .map(kokoroVoice);

const named = (group: VoiceGroup, gender: Voice['gender'], names: string) =>
  names.split(', ').map((name): Voice => ({ id: name, name, group, gender }));

const PHONON_VOICES = [
  ...named('United States', 'Male', 'Easton, Russell, Micah, Trevor, Preston, Miles, Sterling'),
  ...named('United States', 'Female', 'Harper, Zoey, Juniper, Everly, Hadley, Delia, Marlowe, Brooklyn'),
  ...named('United Kingdom', 'Female', 'Maeve, Freya, Pippa, Elodie-Rose, Imogen, Lottie, Bryony, Tilly'),
  ...named('United Kingdom', 'Male', 'Alfie, Hugh, Edwin, Spencer, Toby, Teddy, Reuben'),
  ...named(
    'Characters',
    undefined,
    'Azgorath, Captain Silas Blackwater, Fairy Godmother, Fennick the Young Elf, Grub the Ogre, Master Aldric, ' +
      'Morwenna of the Deep, Old Mortlake, Sir Bramwell, The Snow Queen, The Thing Under the Stairs, Vyrmathrax the Ancient',
  ),
];

export const MODELS: VoiceModel[] = [
  {
    id: 'kokoro',
    name: 'Cobra Clear',
    tagline: 'Warm and clear. The best one to start with.',
    voices: KOKORO_VOICES,
    defaultVoice: 'af_heart',
    files: [
      ...KOKORO_FILES.map(([from, path, bytes]) => ({ url: KOKORO_BASE + from, path, bytes })),
      ...KOKORO_VOICES.map(({ id }) => ({ url: `${KOKORO_BASE}voices/${id}.bin`, path: `voices/${id}.bin`, bytes: 522_240 })),
      ...DICTIONARY_FILES.map(([from, path, bytes]) => ({ url: DICTIONARY_BASE + from, path, bytes })),
    ],
  },
  {
    id: 'phonon',
    name: 'Cobra Quick',
    tagline: 'Small and quick, with more voices and some storybook characters.',
    voices: PHONON_VOICES,
    defaultVoice: 'Easton',
    files: [
      {
        url: 'https://github.com/gradium-ai/xn-ptts/releases/download/v0.10.1/phonon-31m-en-coreml.zip',
        path: 'bundle.zip',
        bytes: 95_743_095,
      },
    ],
    zip: { sha256: '4019f3cda8e9922872243e5fdbcf33b359ff47f09b66050d7715f993450a4d14' },
  },
];

export const DEFAULT_MODEL = MODELS[0];
export const modelById = (id: string) => MODELS.find((m) => m.id === id) ?? DEFAULT_MODEL;
/** The voice with this id, or the model's standard one. */
export const voiceOf = (m: VoiceModel, id?: string) =>
  m.voices.find((v) => v.id === id) ?? m.voices.find((v) => v.id === m.defaultVoice)!;

/** Folders of models older builds offered. Deleted at launch to free their space. */
const RETIRED_MODEL_IDS = ['qwen3-1.7b-4bit', 'qwen3-0.6b-4bit'];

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

export function sizeText(m: VoiceModel) {
  return `${Math.round(totalBytes(m) / 1e6)} MB`;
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
  await FS.makeDirectoryAsync(dir, { intermediates: true });
  CobraVoice?.excludeFromBackup(ROOT);
  const total = totalBytes(m);
  let done = 0;
  for (const f of m.files) {
    if (cancelled) throw new Error('Download cancelled');
    const dest = dir + f.path;
    const info = await FS.getInfoAsync(dest);
    if (info.exists && info.size === f.bytes) {
      done += f.bytes;
      onProgress(done / total);
      continue;
    }
    await FS.makeDirectoryAsync(dest.slice(0, dest.lastIndexOf('/')), { intermediates: true });
    active = FS.createDownloadResumable(f.url, dest, {}, (p) => {
      onProgress(Math.min(0.999, (done + p.totalBytesWritten) / total));
    });
    const res = await active.downloadAsync();
    active = null;
    if (cancelled) throw new Error('Download cancelled');
    if (!res || res.status >= 400) {
      await FS.deleteAsync(dest, { idempotent: true });
      throw new Error(`Download failed (${res?.status ?? 'no response'}) for ${f.path}`);
    }
    const got = await FS.getInfoAsync(dest);
    if (!got.exists || got.size !== f.bytes) {
      await FS.deleteAsync(dest, { idempotent: true });
      throw new Error(`the connection dropped during ${f.path}`);
    }
    done += f.bytes;
  }
  if (m.zip) {
    const zip = dir + m.files[0].path;
    try {
      await CobraVoice!.unpack(zip, dir, m.zip.sha256);
    } finally {
      await FS.deleteAsync(zip, { idempotent: true }); // unpacked, or damaged: get it again
    }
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

