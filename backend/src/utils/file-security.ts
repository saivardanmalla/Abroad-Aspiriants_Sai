import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GridFSBucket } from "mongodb";
import { env } from "../config/env.js";
import { getDb } from "../repositories/db.js";
import { BadRequestError, NotFoundError } from "./errors.js";

export const ALLOWED_UPLOAD_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const EXT_TO_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 4) return false;
  switch (mimeType) {
    case "application/pdf":
      return buf.subarray(0, 5).toString("ascii") === "%PDF-";
    case "image/png":
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    case "image/jpeg":
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    default:
      return false;
  }
}

export function scanFileBuffer(buf: Buffer): { clean: boolean; reason?: string } {
  const headText = buf.subarray(0, Math.min(buf.length, 4096)).toString("latin1");
  // EICAR standard AV test string
  if (headText.includes("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")) {
    return { clean: false, reason: "Malware test signature detected" };
  }
  // Reject Windows PE / Linux ELF / script payloads masquerading as documents
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    return { clean: false, reason: "Executable MZ header rejected" };
  }
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return { clean: false, reason: "Executable ELF header rejected" };
  }
  return { clean: true };
}

export function validateUploadedDocument(params: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): { safeExt: string; normalizedMime: string; sha256: string } {
  const normalizedMime = params.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_UPLOAD_MIMES.has(normalizedMime)) {
    throw new BadRequestError("Unsupported MIME type");
  }
  if (params.buffer.length === 0 || params.buffer.length > env.MAX_UPLOAD_SIZE) {
    throw new BadRequestError(`File size must be between 1 byte and ${env.MAX_UPLOAD_SIZE} bytes`);
  }

  const ext = path.extname(params.fileName).toLowerCase();
  const expectedMimeForExt = EXT_TO_MIME[ext];
  if (!expectedMimeForExt || expectedMimeForExt !== normalizedMime) {
    throw new BadRequestError("File extension does not match MIME type");
  }

  if (!matchesMagicBytes(params.buffer, normalizedMime)) {
    throw new BadRequestError("File signature does not match declared MIME type");
  }

  const scan = scanFileBuffer(params.buffer);
  if (!scan.clean) {
    throw new BadRequestError(scan.reason ?? "File failed security scan");
  }

  const sha256 = crypto.createHash("sha256").update(params.buffer).digest("hex");
  return { safeExt: ext, normalizedMime, sha256 };
}

export function resolveVaultPath(objectKey: string, rootDir = env.storageDir): string {
  const root = path.resolve(rootDir);
  const normalizedRoot = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  const target = path.resolve(root, objectKey);
  if (!target.startsWith(normalizedRoot)) {
    throw new BadRequestError("Invalid storage object path");
  }
  return target;
}

export function writeVaultFile(
  objectKey: string,
  buffer: Buffer,
  rootDir = env.storageDir,
): string {
  const target = resolveVaultPath(objectKey, rootDir);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer, { mode: 0o600 });
  return target;
}

export function readVaultFile(objectKey: string, rootDir = env.storageDir): Buffer {
  const target = resolveVaultPath(objectKey, rootDir);
  return fs.readFileSync(target);
}

/**
 * Persist an uploaded document either to MongoDB GridFS (`STORAGE_PROVIDER=mongodb`)
 * for stateless/ephemeral hosts like Render, or to the local vault directory.
 */
export async function writeVaultObject(objectKey: string, buffer: Buffer): Promise<string> {
  if (env.STORAGE_PROVIDER === "mongodb") {
    const db = await getDb();
    const bucket = new GridFSBucket(db, { bucketName: "document_vault" });
    await new Promise<void>((resolve, reject) => {
      const uploadStream = bucket.openUploadStream(objectKey, {
        metadata: { objectKey },
      });
      uploadStream.on("error", reject);
      uploadStream.on("finish", () => resolve());
      uploadStream.end(buffer);
    });
    return objectKey;
  }
  return writeVaultFile(objectKey, buffer);
}

export async function readVaultObject(objectKey: string): Promise<Buffer> {
  if (env.STORAGE_PROVIDER === "mongodb") {
    const db = await getDb();
    const bucket = new GridFSBucket(db, { bucketName: "document_vault" });
    const files = await bucket.find({ filename: objectKey }).limit(1).toArray();
    if (files.length === 0) {
      throw new NotFoundError("Document file not found in vault");
    }
    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const downloadStream = bucket.openDownloadStreamByName(objectKey);
      downloadStream.on("data", (chunk: Buffer) => chunks.push(chunk));
      downloadStream.on("error", reject);
      downloadStream.on("end", () => resolve(Buffer.concat(chunks)));
    });
  }
  return readVaultFile(objectKey);
}

/**
 * Permanently delete a stored document object from MongoDB GridFS (`document_vault`)
 * or the local vault directory. Safe to call even if the object is already gone.
 */
export async function deleteVaultObject(objectKey: string): Promise<boolean> {
  if (!objectKey) return false;
  if (env.STORAGE_PROVIDER === "mongodb") {
    const db = await getDb();
    const bucket = new GridFSBucket(db, { bucketName: "document_vault" });
    const files = await bucket.find({ filename: objectKey }).toArray();
    if (files.length === 0) return false;
    for (const f of files) {
      await bucket.delete(f._id);
    }
    return true;
  }
  const target = resolveVaultPath(objectKey);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
    return true;
  }
  return false;
}
