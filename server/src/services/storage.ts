import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../env.js';

/**
 * Storage adapter.
 *
 * Every uploaded artefact (Fayda photo, driving licence, car photos, car video,
 * payment receipt) goes through this interface so the local-disk implementation
 * can be swapped for S3/R2 without touching any route code.
 */
export interface StoredObject {
  key: string;
  sizeBytes: number;
  mimeType: string;
}

export interface StorageDriver {
  readonly name: string;
  put(key: string, body: Buffer, mimeType: string): Promise<StoredObject>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  /** Absolute URL an admin browser can open. */
  url(key: string): string;
}

const KEY_RE = /^[a-z0-9][a-z0-9/_-]*\.[a-z0-9]+$/;

function assertSafeKey(key: string) {
  if (!KEY_RE.test(key)) throw new Error(`unsafe storage key: ${key}`);
}

class LocalDiskStorage implements StorageDriver {
  readonly name = 'local';
  constructor(private readonly root: string) {}

  private pathFor(key: string) {
    assertSafeKey(key);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root))) throw new Error('path traversal blocked');
    return full;
  }

  async put(key: string, body: Buffer, mimeType: string): Promise<StoredObject> {
    const full = this.pathFor(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, body);
    return { key, sizeBytes: body.byteLength, mimeType };
  }

  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.pathFor(key));
  }

  async remove(key: string): Promise<void> {
    await fs.rm(this.pathFor(key), { force: true });
  }

  url(key: string): string {
    return `/files/${key}`;
  }
}

/**
 * S3 / R2 driver using AWS Signature V4 over the platform fetch, so no heavy
 * SDK is needed. Activate with STORAGE_DRIVER=s3 plus bucket/region/credentials.
 */
class S3Storage implements StorageDriver {
  readonly name = 's3';

  constructor(
    private readonly bucket: string,
    private readonly region: string,
    private readonly endpoint: string | undefined,
    private readonly accessKeyId: string,
    private readonly secretAccessKey: string,
    private readonly publicBaseUrl: string | undefined,
  ) {}

  private host(): string {
    if (this.endpoint) return new URL(this.endpoint).host;
    return `${this.bucket}.s3.${this.region}.amazonaws.com`;
  }

  private async signedRequest(method: 'GET' | 'PUT' | 'DELETE', key: string, body: Buffer) {
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = createHash('sha256').update(body).digest('hex');
    const canonicalUri = `/${this.bucket}/${key}`
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    const canonicalHeaders =
      `host:${this.host()}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const scope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');

    const kDate = createHmac('sha256', `AWS4${this.secretAccessKey}`).update(dateStamp).digest();
    const kRegion = createHmac('sha256', kDate).update(this.region).digest();
    const kService = createHmac('sha256', kRegion).update('s3').digest();
    const kSigning = createHmac('sha256', kService).update('aws4_request').digest();
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    return {
      url: `https://${this.host()}${canonicalUri}`,
      headers: {
        Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
        'x-amz-date': amzDate,
        'x-amz-content-sha256': payloadHash,
      },
    };
  }

  async put(key: string, body: Buffer, mimeType: string): Promise<StoredObject> {
    assertSafeKey(key);
    const { url, headers } = await this.signedRequest('PUT', key, body);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { ...headers, 'content-type': mimeType },
      body,
    });
    if (!res.ok) throw new Error(`s3 upload failed: ${res.status}`);
    return { key, sizeBytes: body.byteLength, mimeType };
  }

  async get(key: string): Promise<Buffer> {
    assertSafeKey(key);
    const { url, headers } = await this.signedRequest('GET', key, Buffer.alloc(0));
    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) throw new Error(`s3 download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async remove(key: string): Promise<void> {
    assertSafeKey(key);
    const { url, headers } = await this.signedRequest('DELETE', key, Buffer.alloc(0));
    await fetch(url, { method: 'DELETE', headers });
  }

  url(key: string): string {
    if (this.publicBaseUrl) return `${this.publicBaseUrl.replace(/\/$/, '')}/${key}`;
    return `/${key}`;
  }
}

export const storage: StorageDriver =
  env.STORAGE_DRIVER === 's3'
    ? new S3Storage(
        env.STORAGE_S3_BUCKET!,
        env.STORAGE_S3_REGION!,
        env.STORAGE_S3_ENDPOINT,
        env.STORAGE_S3_ACCESS_KEY_ID!,
        env.STORAGE_S3_SECRET_ACCESS_KEY!,
        env.STORAGE_PUBLIC_BASE_URL,
      )
    : new LocalDiskStorage(path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR));

export function buildKey(parts: {
  scope: string;
  id: number | string;
  kind: string;
  ext: string;
}): string {
  const ext = parts.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  return `${parts.scope}/${parts.id}/${parts.kind}-${Date.now()}.${ext}`;
}
