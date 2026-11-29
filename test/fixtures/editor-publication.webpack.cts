// SPDX-License-Identifier: MPL-2.0
// Local integration preview; never changes the Editor or GUI checkout.
const path = require('node:path');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');

const editor = process.env.TW_PLUS_ASSET_PUBLICATION_EDITOR_ROOT;
const gui = process.env.E2E_GUI_ROOT;
if (![editor, gui].every(value => value && path.isAbsolute(value))) {
    throw new Error('Set absolute TW_PLUS_ASSET_PUBLICATION_EDITOR_ROOT and E2E_GUI_ROOT paths');
}
const pins = JSON.parse(fs.readFileSync(path.join(editor, 'site/source.json'), 'utf8'));
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: gui, encoding: 'utf8'}).trim();
if (revision !== pins.guiRevision) throw new Error('The preview GUI must match the Editor pin');
const config = require(path.join(editor, 'scripts/site/webpack.config.cts'));
config.output.path = path.join(gui, 'build-publication');
config.module.rules.push({
    include: path.join(editor, 'site/project-tools/index.ts'),
    enforce: 'pre',
    use: path.join(__dirname, 'expose-asset-publication.cts')
});
config.plugins.push({
    apply(compiler) {
        compiler.hooks.emit.tap('AssetPublicationFixture', compilation => {
            const previous = JSON.parse(compilation.assets['build-info.json'].source());
            const json = JSON.stringify({...previous, revision, localAssetPublicationPreview: true,
                fixtureRepository: 'kubohiroya/turbowarp-plus-editor-workbench',
                fixtureRevision: execFileSync('git', ['rev-parse', 'HEAD'], {
                    cwd: path.join(__dirname, '../..'), encoding: 'utf8'
                }).trim()}) + '\n';
            compilation.assets['build-info.json'] = {source: () => json, size: () => Buffer.byteLength(json)};
        });
    }
});
module.exports = config;
