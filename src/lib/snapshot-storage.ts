import { compressJSON, decompressJSON } from './compression';
import { json } from './db';
import type { Snapshot } from '@/types/domain';

export const storeSnapshot = async (snapshot: Snapshot) => json(await compressJSON(snapshot));
export const loadSnapshot = (snapshot: unknown) => decompressJSON<Snapshot | null>(snapshot);
