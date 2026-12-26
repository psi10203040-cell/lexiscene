import { Directory, File, Paths } from 'expo-file-system';
import type { MediaAssetKind } from '@/types/domain';

function extensionForMime(mimeType: string): string {
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'bin';
}

function ensureMediaDir(kind: MediaAssetKind): Directory {
  const root = new Directory(Paths.document, 'lexiscene-media');
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  const sub = new Directory(root, kind);
  if (!sub.exists) {
    sub.create({ intermediates: true, idempotent: true });
  }
  return sub;
}

export function saveBase64MediaFile(params: {
  kind: MediaAssetKind;
  fileStem: string;
  base64: string;
  mimeType: string;
}): { localUri: string; bytes: number } {
  const dir = ensureMediaDir(params.kind);
  const safeStem = params.fileStem.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ext = extensionForMime(params.mimeType);
  const file = new File(dir, `${safeStem}_${Date.now()}.${ext}`);
  file.create({ overwrite: true });
  file.write(params.base64, { encoding: 'base64' });
  const bytes = Math.floor((params.base64.length * 3) / 4);
  return {
    localUri: file.uri,
    bytes,
  };
}

export async function downloadRemoteMediaFile(params: {
  kind: MediaAssetKind;
  fileStem: string;
  url: string;
  mimeType: string;
}): Promise<{ localUri: string; bytes: number }> {
  const dir = ensureMediaDir(params.kind);
  const safeStem = params.fileStem.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ext = extensionForMime(params.mimeType);
  const target = new File(dir, `${safeStem}_${Date.now()}.${ext}`);
  const downloaded = await File.downloadFileAsync(params.url, target, { idempotent: true });
  return {
    localUri: downloaded.uri,
    bytes: downloaded.size ?? 0,
  };
}
