import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/** Escrita atomica: arquivo temporario + rename (R12.3). */
export async function atomicWriteJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Le JSON. Retorna { status: 'ok' | 'missing' | 'corrupt', data }.
 */
export async function readJson(file) {
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { status: 'missing', data: null };
    throw err;
  }
  try {
    return { status: 'ok', data: JSON.parse(raw) };
  } catch {
    return { status: 'corrupt', data: null };
  }
}

/** Preserva o arquivo corrompido como .bak (R12.4). */
export async function backupCorrupt(file) {
  await fs.copyFile(file, `${file}.bak`).catch(() => {});
}
