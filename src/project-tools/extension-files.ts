// SPDX-License-Identifier: MPL-2.0
/** How large the code of an extension is, and when this browser stored its copy. */
import type {ExtensionMetadata} from '@kubohiroya/turbowarp-extension-security-dialog';
import {createIndexedDBContentCache} from '@kubohiroya/turbowarp-extension-loader/indexeddb-cache';

export interface CachedCode {
    readonly bytes: number;
    /** When the stored copy was written, in milliseconds since the epoch. */
    readonly storedAt: number;
    /** The stored copy itself, when it could be read. */
    readonly code?: Uint8Array;
}

/**
 * What the Extension Loader's cache holds of these digests, by SHA-256. A claim's time is written when the bytes
 * are stored and not when they are read, so the newest one says when the copy was made; the
 * entry's own `lastAccess` moves with every use.
 */
export async function readCachedCode(digests: readonly string[], open = () => createIndexedDBContentCache()): Promise<ReadonlyMap<string, CachedCode>> {
    const cache = open();
    try {
        const entries = (await cache.listEntries()).filter(entry => entry.claims.length && digests.includes(entry.key));
        return new Map(await Promise.all(entries.map(async entry => {
            const code = await cache.get(entry.key).catch(() => undefined);
            return [entry.key, {bytes: entry.originalBytes, storedAt: Math.max(...entry.claims.map(claim => claim.lastAccess)),
                ...(code ? {code} : {})}] as const;
        })));
    } finally {
        await cache.close();
    }
}

export function formatBytes(bytes: number, locale: string): string {
    const units = ['B', 'KB', 'MB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return `${new Intl.NumberFormat(locale, {maximumFractionDigits: unit ? 1 : 0}).format(value)} ${units[unit]}`;
}

/** Whether these bytes are the ones the project names. */
export async function matchesDigest(code: Uint8Array, sha256: string) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', code as Uint8Array<ArrayBuffer>));
    return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === sha256;
}

export interface ExtensionFile {
    readonly bytes?: number;
    /** Set for an extension whose stored form allows a cached copy: its time, or null when there is none. */
    readonly storedAt?: number | null;
    /** What referenced code says about itself, which the project does not hold. */
    readonly metadata?: ExtensionMetadata;
}

/** The size and cache time as a row says them. */
export function fileFacts({bytes, storedAt}: ExtensionFile, locale: string): string {
    const ja = locale.startsWith('ja');
    const size = `${ja ? 'ファイルサイズ' : 'File size'}: ${bytes === undefined ? ja ? '不明' : 'Unknown' : formatBytes(bytes, locale)}`;
    if (storedAt === undefined) return size;
    const time = storedAt === null ? ja ? 'なし（未保存）' : 'None (not stored)' :
        new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'}).format(storedAt);
    return `${size} · ${ja ? 'キャッシュ日時' : 'Cached'}: ${time}`;
}

/** The size before and after a change of code. */
export function sizeChange(from: number | undefined, to: number | undefined, locale: string): string | undefined {
    if (to === undefined) return undefined;
    const ja = locale.startsWith('ja');
    return `${ja ? 'ファイルサイズ' : 'File size'}: ${from === undefined ? ja ? '不明' : 'unknown' : formatBytes(from, locale)} → ${formatBytes(to, locale)}`;
}
