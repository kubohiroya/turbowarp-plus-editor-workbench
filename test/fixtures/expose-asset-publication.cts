// SPDX-License-Identifier: MPL-2.0
// Append to the Editor's existing adapter so the fixture uses its module instance.
module.exports = (source: string) => {
    if (!source.includes('bindAssetPublication} = tools;')) {
        throw new Error('The Editor publication binding adapter has changed');
    }
    return `${source}\n(globalThis as any).assetPublicationFixture = {bindAssetPublication};\n`;
};
