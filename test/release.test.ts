// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {parse} from 'yaml';
import {checkRelease} from '../.github/scripts/check-release.ts';

const name = '@kubohiroya/turbowarp-plus-editor-workbench';
const version = '0.108.2';
const previous = '0.108.1';

test('the published tag prevents another publish even if npm reads are stale', () => {
    const result = checkRelease(name, version, (command, args) => {
        assert.equal(command, 'git');
        assert.deepEqual(args, ['ls-remote', '--refs', '--tags', 'origin', 'refs/tags/v0.108.2']);
        return '5d26ae10f062509fe394fc278a29466b5bd0da89\trefs/tags/v0.108.2';
    });
    assert.equal(result.publish, false);
});

test('a version published while tests run is skipped even before its tag appears', () => {
    const versions = [previous];
    const query = (command: string, args: string[]) => {
        if (command === 'git') return '';
        assert.equal(command, 'npm');
        assert.deepEqual(args.slice(0, 4), ['view', name, 'versions', '--json']);
        assert.ok(args.includes('--prefer-online'));
        return JSON.stringify(versions);
    };
    assert.equal(checkRelease(name, version, query).publish, true);
    versions.push(version, '0.109.0');
    assert.equal(checkRelease(name, version, query).publish, false);
});

test('git and npm failures propagate instead of granting permission to publish', () => {
    for (const failure of ['git', 'npm']) {
        assert.throws(() => checkRelease(name, version, command => {
            if (command === failure) throw new Error(failure + ' unavailable');
            return '';
        }), new RegExp(failure + ' unavailable'));
    }
});

test('an empty, malformed or incomplete registry response stops the release', () => {
    for (const response of ['', 'invalid', '{}', '[]', '[null]', '[""]']) {
        assert.throws(() => checkRelease(name, version, command => command === 'git' ? '' : response));
    }
});

test('the workflow serializes a package version and gates both npm and tagging on the final check', () => {
    const {jobs: {check, publish}} = parse(readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8'));
    const guard = 'node .github/scripts/check-release.ts';
    assert.equal(check.steps.find(step => step.id === 'version').run, guard);
    assert.equal(check.outputs.publish, '${{ steps.version.outputs.publish }}');
    assert.equal(check.outputs.package, '${{ steps.version.outputs.package }}');
    assert.equal(publish.if, "needs.check.outputs.publish == 'true'");
    assert.deepEqual(publish.concurrency, {group: 'release-${{ needs.check.outputs.package }}', 'cancel-in-progress': false});
    const steps = publish.steps;
    const index = steps.findIndex(step => step.id === 'recheck');
    assert.equal(steps[index].run, guard);
    assert.equal(steps[index - 1].run, 'npm run test:browser');
    assert.equal(steps[index + 1].run, 'npm publish');
    assert.equal(steps[index + 1].if, "steps.recheck.outputs.publish == 'true'");
    assert.match(steps[index + 2].run, /git push origin/);
    assert.equal(steps[index + 2].if, "steps.recheck.outputs.publish == 'true'");
});
