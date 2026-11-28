import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
const mocks = vi.hoisted(() => ({ send: vi.fn(), create: vi.fn(), findUnique: vi.fn() }));
vi.mock('@aws-sdk/client-s3', async (original) => ({
  ...(await original<typeof import('@aws-sdk/client-s3')>()),
  S3Client: class {
    send = mocks.send;
  },
}));
vi.mock('../../src/lib/db', () => ({
  db: { upload: { create: mocks.create, findUnique: mocks.findUnique } },
}));
import { upload, readUpload } from '../../src/lib/storage';

beforeEach(() => {
  vi.stubEnv('STORAGE_PROVIDER', 's3');
  vi.stubEnv('STORAGE_BUCKET', 'isolated-test-bucket');
  mocks.send.mockReset();
  mocks.create.mockImplementation(async ({ data }) => ({ id: 'test-upload', ...data }));
});
afterEach(() => vi.unstubAllEnvs());
async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.setSubject('Preserve original PDF metadata '.repeat(3000));
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}
describe('compressed private object storage', () => {
  it('uploads encrypted compact objects and downloads byte-identical PDF attachments', async () => {
    const source = await fixture();
    mocks.send.mockResolvedValueOnce({});
    const row = await upload(
      new File([new Uint8Array(source)], 'signed-document.pdf'),
      'test-owner',
    );
    const input = mocks.send.mock.calls[0][0].input;
    expect(input.ServerSideEncryption).toBe('AES256');
    expect(input.IfNoneMatch).toBe('*');
    expect(input.ContentType).toBe('application/octet-stream');
    expect(input.Body.length).toBeLessThan(source.length / 2);
    expect(row.encoding).toBe('br');
    mocks.findUnique.mockResolvedValue(row);
    mocks.send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => input.Body } });
    expect((await readUpload(row.id)).buffer.equals(source)).toBe(true);
  });
  it('retries concurrent object conflicts and reuses an existing object without overwriting it', async () => {
    mocks.send
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 409 } })
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 412 } });
    const row = await upload(
      new File([new Uint8Array(await fixture())], 'duplicate.pdf'),
      'test-owner',
    );
    expect(row.key).toMatch(/^v1-/);
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.send.mock.calls.every(([command]) => command.input.IfNoneMatch === '*')).toBe(
      true,
    );
  });
  it('propagates storage failures instead of creating a missing-file record', async () => {
    mocks.create.mockClear();
    mocks.send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 403 } });
    await expect(
      upload(new File([new Uint8Array(await fixture())], 'denied.pdf'), 'test-owner'),
    ).rejects.toBeDefined();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
