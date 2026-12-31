// SPDX-License-Identifier: MPL-2.0
import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync} from 'node:fs';

const run = (command: string, args: string[]) =>
    execFileSync(command, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']}).trim();

export function checkRelease(name: string, version: string, query = run) {
    const tag = `v${version}`;
    // A tag records a successful publish even while registry reads are stale.
    if (query('git', ['ls-remote', '--refs', '--tags', 'origin', `refs/tags/${tag}`])) {
        return {publish: false, reason: `タグ ${tag} がすでに存在するため公開を省略します。`};
    }

    // This package already exists. Only a valid version list can confirm absence.
    const versions: unknown = JSON.parse(query('npm', [
        'view', name, 'versions', '--json', '--prefer-online', '--registry=https://registry.npmjs.org'
    ]));
    if (!Array.isArray(versions) || !versions.length || !versions.every(v => typeof v === 'string' && v.length > 0)) {
        throw new Error(`Invalid npm version list for ${name}`);
    }
    if (versions.includes(version)) {
        return {publish: false, reason: 'npm に公開済みのため公開を省略します。'};
    }
    return {publish: true, reason: 'タグがなく、npm のバージョン一覧にも含まれていません。'};
}

if (import.meta.main) {
    const {name, version} = JSON.parse(readFileSync('package.json', 'utf8'));
    const {publish, reason} = checkRelease(name, version);
    const spec = `${name}@${version}`;
    console.log(spec, reason);
    appendFileSync(process.env.GITHUB_OUTPUT!, `package=${spec}\npublish=${publish}\n`);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY!, `${spec} — ${reason}\n`);
}
