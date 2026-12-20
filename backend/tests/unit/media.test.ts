import { classifyUpload, sanitizeFileName, validateUpload, type UploadedFile } from '../../src/services/media';
import { AppError } from '../../src/lib/errors';

// 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function file(buffer: Buffer, originalname: string, mimetype: string): UploadedFile {
  return { buffer, originalname, mimetype, size: buffer.length };
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
    throw new Error('Expected rejection');
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
  }
}

describe('media upload validation', () => {
  it('accepts a real PNG as chat media and reads its dimensions', async () => {
    const result = await validateUpload(file(PNG, 'photo.png', 'image/png'), 'CHAT');
    expect(result.mime).toBe('image/png');
    expect(result.kind).toBe('IMAGE');
    expect(result.width).toBe(1);
    expect(result.height).toBe(1);
    expect(result.name).toBe('photo.png');
  });

  it('accepts a PNG as avatar and sticker, but not a sticker larger than 2 MB', async () => {
    expect((await validateUpload(file(PNG, 'a.png', 'image/png'), 'AVATAR')).kind).toBe('AVATAR');
    expect((await validateUpload(file(PNG, 's.png', 'image/png'), 'STICKER')).kind).toBe('STICKER');
    const padded = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 10)]);
    await expectCode(validateUpload(file(padded, 'big.png', 'image/png'), 'STICKER'), 'UPLOAD_TOO_LARGE');
  });

  it('rejects videos and documents for avatars, stickers and notes', async () => {
    await expectCode(validateUpload(file(PNG, 's.jpg', 'image/jpeg'), 'STICKER'), 'UNSUPPORTED_MEDIA');
    await expectCode(validateUpload(file(PNG, 'a.pdf', 'application/pdf'), 'NOTE'), 'UNSUPPORTED_MEDIA');
  });

  it('rejects executables and markup even when they pretend to be images', async () => {
    const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00This program cannot be run', 'latin1');
    await expectCode(validateUpload(file(exe, 'photo.jpg', 'image/jpeg'), 'CHAT'), 'UNSUPPORTED_MEDIA');
    await expectCode(validateUpload(file(exe, 'photo.png', 'image/png'), 'CHAT'), 'UNSUPPORTED_MEDIA');
    const html = Buffer.from('<!doctype html><script>alert(1)</script>', 'utf8');
    await expectCode(validateUpload(file(html, 'photo.png', 'image/png'), 'CHAT'), 'UNSUPPORTED_MEDIA');
    await expectCode(validateUpload(file(Buffer.from('echo hi'), 'run.exe', 'application/octet-stream'), 'CHAT'), 'UNSUPPORTED_MEDIA');
    await expectCode(validateUpload(file(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.svg', 'image/svg+xml'), 'CHAT'), 'UNSUPPORTED_MEDIA');
    await expectCode(validateUpload(file(Buffer.from('plain text'), 'notes.txt', 'text/html'), 'CHAT'), 'UNSUPPORTED_MEDIA');
  });

  it('accepts plain text documents in chat only when declared as text', async () => {
    const text = Buffer.from('hello world', 'utf8');
    const result = await validateUpload(file(text, 'notes.txt', 'text/plain'), 'CHAT');
    expect(result.kind).toBe('DOCUMENT');
    expect(result.mime).toBe('text/plain');
    expect(result.extension).toBe('txt');
    await expectCode(validateUpload(file(text, 'notes.txt', 'text/plain'), 'AVATAR'), 'UNSUPPORTED_MEDIA');
  });

  it('rejects empty files and unknown binary data', async () => {
    await expectCode(validateUpload(file(Buffer.alloc(0), 'empty.png', 'image/png'), 'CHAT'), 'VALIDATION_ERROR');
    await expectCode(validateUpload(file(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8]), 'blob.bin', 'application/octet-stream'), 'CHAT'), 'UNSUPPORTED_MEDIA');
  });

  it('maps purposes and mime types to kinds and size limits', () => {
    expect(classifyUpload('CHAT', 'image/jpeg').kind).toBe('IMAGE');
    expect(classifyUpload('CHAT', 'video/mp4').kind).toBe('VIDEO');
    expect(classifyUpload('CHAT', 'audio/mp4').kind).toBe('AUDIO');
    expect(classifyUpload('CHAT', 'application/pdf').kind).toBe('DOCUMENT');
    expect(classifyUpload('STORY', 'video/mp4').kind).toBe('VIDEO');
    expect(classifyUpload('NOTE', 'audio/mp4').kind).toBe('AUDIO');
    expect(() => classifyUpload('STORY', 'application/pdf')).toThrow();
    expect(() => classifyUpload('CHAT', 'text/html')).toThrow();
  });

  it('sanitizes file names', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('a<b>:"c".png')).toBe('a_b___c_.png');
    expect(sanitizeFileName('')).toBe('file');
  });
});
