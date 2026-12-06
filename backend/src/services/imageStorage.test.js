/**
 * imageStorage.test.js
 *
 * Tests for imageStorage local + cloud fallback + error paths.
 * Cleans up any saved files immediately so storage/uploads/products stays empty.
 */

const fs = require('fs');
const path = require('path');

describe('imageStorage', () => {
  const UPLOAD_DIR = path.join(__dirname, '../../../storage/uploads/products');
  const savedPaths = [];
  const origEnv = process.env.IMAGE_STORAGE;

  afterEach(async () => {
    if (origEnv === undefined) {
      delete process.env.IMAGE_STORAGE;
    } else {
      process.env.IMAGE_STORAGE = origEnv;
    }
    jest.resetModules();
    while (savedPaths.length > 0) {
      const p = savedPaths.pop();
      const abs = path.join(UPLOAD_DIR, path.basename(p));
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    }
  });

  it('saves and deletes a local base64 image and exposes storage type', async () => {
    const imageStorage = require('./imageStorage');
    expect(imageStorage.getStorageType()).toBe('local');

    const base64Png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const url = await imageStorage.saveImage(base64Png, 'TEST-IMG');
    savedPaths.push(url);

    expect(url).toMatch(/^\/uploads\/products\/TEST-IMG_.*\.png$/);
    const abs = path.join(UPLOAD_DIR, path.basename(url));
    expect(fs.existsSync(abs)).toBe(true);

    const delOk = await imageStorage.deleteImage(url);
    expect(delOk).toBe(true);
    expect(fs.existsSync(abs)).toBe(false);

    // Deleting non-existent or empty/external path returns true cleanly
    expect(await imageStorage.deleteImage(null)).toBe(true);
    expect(await imageStorage.deleteImage('https://example.com/x.png')).toBe(true);
    expect(await imageStorage.deleteImage('/uploads/products/does-not-exist.png')).toBe(true);
  });

  it('throws on invalid image data or malformed base64 format', async () => {
    const imageStorage = require('./imageStorage');
    await expect(imageStorage.saveImage(null, 'X')).rejects.toThrow('Invalid image data');
    await expect(imageStorage.saveImage('not-data-url', 'X')).rejects.toThrow('Invalid image data');
    await expect(imageStorage.saveImage('data:image/png;notbase64', 'X')).rejects.toThrow('Failed to save image locally');
  });

  it('handles cloud storage fallback and unknown storage type', async () => {
    jest.resetModules();
    process.env.IMAGE_STORAGE = 'cloud';
    const cloudStorage = require('./imageStorage');
    expect(cloudStorage.getStorageType()).toBe('cloud');

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const base64Png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const url = await cloudStorage.saveImage(base64Png, 'TEST-CLOUD');
    savedPaths.push(url);
    expect(url).toMatch(/^\/uploads\/products\/TEST-CLOUD_/);
    expect(await cloudStorage.deleteImage(url)).toBe(true);
    warnSpy.mockRestore();

    jest.resetModules();
    process.env.IMAGE_STORAGE = 's3-invalid';
    const invalidStorage = require('./imageStorage');
    await expect(invalidStorage.saveImage('data:image/png;base64,AA==', 'X')).rejects.toThrow('Unknown storage type: s3-invalid');
    expect(await invalidStorage.deleteImage('/uploads/x.png')).toBe(true);
  });
});

