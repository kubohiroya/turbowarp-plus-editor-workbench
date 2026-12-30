const {createHash} = require('node:crypto');
const Zip = require('@turbowarp/jszip');

// Start with a real download so new project defaults, costumes and sprite metadata
// come from the build under test. Each scenario changes only its own inputs.
async function fixture(seed, title, configure) {
    const zip = await Zip.loadAsync(seed);
    const project = JSON.parse(await zip.file('project.json').async('string'));
    project.turboWarpPlusProject.title = title;
    configure(project, zip);
    zip.file('project.json', JSON.stringify(project));
    return {title, bytes: await zip.generateAsync({type: 'nodebuffer'})};
}

function disconnected(opcode) {
    return {opcode, topLevel: true, next: null, parent: null, inputs: {}, fields: {}, shadow: false, x: 64, y: 65};
}

function extension(id) {
    return Buffer.from(`Scratch.extensions.register({
        getInfo() { return {id: "${id}", name: "E2E ${id}", blocks: [
            {opcode: "value", blockType: Scratch.BlockType.REPORTER, text: "E2E ${id} value"}
        ]}; },
        value() { return 42; }
    });`);
}

const required = ['testbase', 'testdata', 'testlocal', 'testused'];
const all = [...required, 'testidle'];
function embedded(project, zip) {
    delete project.turboWarpPlusProject.includeUnusedExtensions;
    project.extensions = all;
    project.turboWarpPlus = {schemaVersion: 1, extensions: all.map(id => {
        const bytes = extension(id);
        const path = `extensions/${id}.js`;
        zip.file(path, bytes);
        return {
            id, execution: 'unsandboxed', sha256: createHash('sha256').update(bytes).digest('hex'),
            source: {type: 'embedded-file', path}, dependencies: id === 'testused' ? ['testbase'] : []
        };
    })};
    const sprite = project.targets.find(target => !target.isStage);
    sprite.blocks.rep = disconnected('testused_value');
    project.extensionStorage = {testdata: {count: 7}};
    sprite.extensionStorage = {testlocal: {note: 'keep'}};
}

const customURL = 'data:text/javascript;base64,' + extension('testcustom').toString('base64');
function custom(project) {
    project.turboWarpPlusProject.includeUnusedExtensions = true;
    project.extensions = ['testcustom'];
    project.extensionURLs = {testcustom: customURL};
}

module.exports = {fixture, disconnected, embedded, all, required, custom, customURL};
