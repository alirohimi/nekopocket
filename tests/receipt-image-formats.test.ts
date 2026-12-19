// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import * as image from '../src/lib/image';

describe('chat attachment format detection', () => {
  it('recognizes photos from iOS and other platforms even when MIME is missing or generic', () => {
    const entries = [
      ['receipt.HEIC', '', 'image/heic'],
      ['receipt.heif', 'application/octet-stream', 'image/heif'],
      ['receipt.JPG', '', 'image/jpeg'],
      ['screenshot.PNG', '', 'image/png'],
      ['receipt.webp', 'image/webp', 'image/webp'],
      ['receipt.avif', '', 'image/avif'],
      ['receipt.gif', '', 'image/gif'],
      ['receipt.bmp', '', 'image/bmp'],
      ['receipt.tiff', '', 'image/tiff'],
    ];
    for (const [name, type, expected] of entries) {
      expect(image.attachmentImageType(new File(['dummy'], name, { type }))).toBe(expected);
    }
  });

  it('does not mistake documents or SVG for a supported receipt photo', () => {
    expect(image.attachmentImageType(new File(['dummy'], 'invoice.pdf', { type: 'application/pdf' }))).toBeNull();
    expect(image.attachmentImageType(new File(['dummy'], 'vector.svg', { type: 'image/svg+xml' }))).toBeNull();
    expect(image.attachmentImageType(new File(['dummy'], 'not-really.png', { type: 'text/html' }))).toBeNull();
  });
});
