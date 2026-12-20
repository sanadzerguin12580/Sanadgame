import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import { LIMITS, type MediaDTO, type MediaPurpose } from '@chat/shared';
import { mediaApi } from '../api/endpoints';

export type MediaErrorCode = 'TOO_LARGE' | 'PERMISSION' | 'UNSUPPORTED' | 'EMPTY' | 'CANCELLED';

export class MediaError extends Error {
  readonly code: MediaErrorCode;
  constructor(code: MediaErrorCode, message: string) {
    super(message);
    this.name = 'MediaError';
    this.code = code;
  }
}

export interface PickedMedia {
  uri: string;
  name: string;
  type: string;
  size?: number;
  width?: number;
  height?: number;
  durationMs?: number;
}

const IMAGE_MIMES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const DOCUMENT_MIMES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  rtf: 'application/rtf',
};

function extensionOf(nameOrUri: string): string {
  const clean = nameOrUri.split('?')[0] ?? '';
  const match = /\.([a-zA-Z0-9]+)$/.exec(clean);
  return match?.[1]?.toLowerCase() ?? '';
}

function baseName(uri: string, fallback: string): string {
  const clean = (uri.split('?')[0] ?? uri).split('/').pop() ?? '';
  return clean.length > 0 ? clean : fallback;
}

function mimeForImage(uri: string, fileName: string | null | undefined, provided: string | null | undefined): string {
  if (provided && provided.startsWith('image/')) return provided;
  const ext = extensionOf(fileName ?? uri);
  return IMAGE_MIMES[ext] ?? 'image/jpeg';
}

export function mimeForAudioUri(uri: string): string {
  switch (extensionOf(uri)) {
    case 'mp4':
      return 'audio/mp4';
    case 'm4a':
      return 'audio/m4a';
    case 'aac':
      return 'audio/aac';
    case 'mp3':
      return 'audio/mpeg';
    case 'ogg':
      return 'audio/ogg';
    case 'webm':
      return 'audio/webm';
    case 'wav':
      return 'audio/wav';
    case '3gp':
      return 'audio/3gpp';
    default:
      return 'audio/m4a';
  }
}

async function compressImage(asset: { uri: string; width?: number; height?: number }): Promise<{ uri: string; width?: number; height?: number }> {
  const actions: ImageManipulator.Action[] = [];
  const maxSide = 1600;
  const width = asset.width ?? 0;
  const height = asset.height ?? 0;
  if (width > maxSide || height > maxSide) {
    if (width >= height && width > 0) actions.push({ resize: { width: maxSide } });
    else if (height > 0) actions.push({ resize: { height: maxSide } });
  }
  const result = await ImageManipulator.manipulateAsync(asset.uri, actions, { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG });
  return { uri: result.uri, width: result.width, height: result.height };
}

function friendlyName(prefix: string, uri: string, extension: string): string {
  return `${prefix}-${Date.now()}.${extension}`;
}

/** Pick one photo from the library or take a new one. Images are resized and compressed to JPEG. */
export async function pickImage(source: 'library' | 'camera'): Promise<PickedMedia | null> {
  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new MediaError('PERMISSION', 'Photo access is not allowed');
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsMultipleSelection: false });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const mime = mimeForImage(asset.uri, asset.fileName, asset.mimeType);
  if (asset.fileSize && asset.fileSize > LIMITS.MEDIA_IMAGE_MAX_BYTES) throw new MediaError('TOO_LARGE', 'The photo is too large');
  if (mime === 'image/gif') {
    // Keep GIF animations untouched.
    if (asset.fileSize && asset.fileSize > LIMITS.MEDIA_IMAGE_MAX_BYTES) throw new MediaError('TOO_LARGE', 'The photo is too large');
    return { uri: asset.uri, name: asset.fileName ?? baseName(asset.uri, 'photo.gif'), type: mime, size: asset.fileSize, width: asset.width, height: asset.height };
  }
  const compressed = await compressImage({ uri: asset.uri, width: asset.width, height: asset.height });
  return {
    uri: compressed.uri,
    name: friendlyName('photo', compressed.uri, 'jpg'),
    type: 'image/jpeg',
    width: compressed.width,
    height: compressed.height,
  };
}

/** Pick one video. Returns duration in milliseconds when the picker reports it. */
export async function pickVideo(source: 'library' | 'camera', maxDurationSeconds = 60): Promise<PickedMedia | null> {
  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new MediaError('PERMISSION', 'Media access is not allowed');
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: maxDurationSeconds, quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsMultipleSelection: false, quality: 0.8 });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const durationMs = typeof asset.duration === 'number' ? asset.duration : undefined;
  if (durationMs !== undefined && durationMs > maxDurationSeconds * 1000 + 500) throw new MediaError('TOO_LARGE', 'The video is too long');
  if (asset.fileSize && asset.fileSize > LIMITS.MEDIA_VIDEO_MAX_BYTES) throw new MediaError('TOO_LARGE', 'The video is too large');
  const mime = asset.mimeType && asset.mimeType.startsWith('video/') ? asset.mimeType : 'video/mp4';
  return {
    uri: asset.uri,
    name: asset.fileName ?? baseName(asset.uri, 'video.mp4'),
    type: mime,
    size: asset.fileSize,
    width: asset.width,
    height: asset.height,
    durationMs,
  };
}

/** Pick a document (PDF, Office files, text, CSV, ZIP). */
export async function pickDocument(): Promise<PickedMedia | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: Object.values(DOCUMENT_MIMES),
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const mime = asset.mimeType && Object.values(DOCUMENT_MIMES).includes(asset.mimeType) ? asset.mimeType : DOCUMENT_MIMES[extensionOf(asset.name)] ?? '';
  if (!mime) throw new MediaError('UNSUPPORTED', 'This file type is not supported');
  if (asset.size && asset.size > LIMITS.MEDIA_DOCUMENT_MAX_BYTES) throw new MediaError('TOO_LARGE', 'The file is too large');
  return { uri: asset.uri, name: asset.name, type: mime, size: asset.size };
}

/** Pick an image for a story (up to 1600 px, max 15 MB). */
export async function pickStoryMedia(kind: 'image' | 'video'): Promise<PickedMedia | null> {
  if (kind === 'image') return pickImage('library');
  const picked = await pickVideo('library', 30);
  return picked;
}

/** Square sticker image: PNG output, max 2 MB. */
export async function pickStickerImage(): Promise<PickedMedia | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new MediaError('PERMISSION', 'Photo access is not allowed');
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const actions: ImageManipulator.Action[] = [];
  if ((asset.width ?? 0) > 512) actions.push({ resize: { width: 512 } });
  const output = await ImageManipulator.manipulateAsync(asset.uri, actions, { compress: 0.9, format: ImageManipulator.SaveFormat.PNG });
  return { uri: output.uri, name: friendlyName('sticker', output.uri, 'png'), type: 'image/png', width: output.width, height: output.height };
}

/** Square avatar image: JPEG, max 512 px. */
export async function pickAvatarImage(source: 'library' | 'camera'): Promise<PickedMedia | null> {
  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new MediaError('PERMISSION', 'Photo access is not allowed');
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const actions: ImageManipulator.Action[] = [];
  if ((asset.width ?? 0) > 512) actions.push({ resize: { width: 512 } });
  const output = await ImageManipulator.manipulateAsync(asset.uri, actions, { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG });
  return { uri: output.uri, name: friendlyName('avatar', output.uri, 'jpg'), type: 'image/jpeg', width: output.width, height: output.height };
}

export interface UploadExtras {
  durationMs?: number;
  waveform?: number[];
  name?: string;
}

/** Upload a picked file to the backend and return the stored media record. */
export async function uploadPicked(
  picked: PickedMedia,
  purpose: MediaPurpose,
  extras: UploadExtras = {},
  onProgress?: (ratio: number) => void,
): Promise<MediaDTO> {
  const { media } = await mediaApi.upload({ uri: picked.uri, name: picked.name, type: picked.type }, purpose, { durationMs: extras.durationMs ?? picked.durationMs, waveform: extras.waveform, name: extras.name ?? picked.name }, onProgress);
  return media;
}
