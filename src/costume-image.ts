// SPDX-License-Identifier: MPL-2.0
export type CostumeAsset = {encodeDataURI(): string};

const thumbnails = new WeakMap<CostumeAsset, string>();

/** Share the encoded image across the editor panes and repeated search hits. */
export function assetImage(asset?: CostumeAsset): string | undefined {
    if (!asset?.encodeDataURI) return undefined;
    if (!thumbnails.has(asset)) {
        try {
            thumbnails.set(asset, asset.encodeDataURI());
        } catch {
            // An unavailable costume must not prevent the rest of a pane from rendering.
            return undefined;
        }
    }
    return thumbnails.get(asset);
}
