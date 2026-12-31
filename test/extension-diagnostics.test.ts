// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {diagnosticText, failureText} from '../dist/project-tools/extension-diagnostics.js';

const types = fs.readFileSync(fileURLToPath(import.meta.resolve('@kubohiroya/sb3-toolchain/project-extensions'))
    .replace(/\.js$/u, '.d.ts'), 'utf8');
const codes = [.../ProjectExtensionDiagnosticCode =([^;]+);/u.exec(types)![1].matchAll(/['"]([A-Z_]+)['"]/gu)].map(match => match[1]);

test('every diagnostic of the pinned toolchain is said in Japanese, never in its English words', () => {
    assert.ok(codes.length > 30);
    for (const code of [...codes, 'NOT_KNOWN_YET']) {
        const text = diagnosticText({code: code as any, message: 'Some unexpected english sentence.'}, 'ja');
        assert.match(text, /[ぁ-ん]/u, code);
        assert.doesNotMatch(text, /unexpected|sentence/u, code);
        if (code !== 'NOT_KNOWN_YET') assert.doesNotMatch(text, /確認が必要な点があります/u, `${code} has its own sentence`);
        assert.equal(diagnosticText({code: code as any, message: 'As it is.'}, 'en'), 'As it is.');
    }
});

test('the Japanese sentence keeps the versions and names', () => {
    for (const [code, message, expected] of [
        ['SOURCE_SUGGESTED', 'The address says it is @kubohiroya/turbowarp-html 0.8.0. Confirm it to use it as the reference.',
            '読み込み元のアドレスによると、取得元は @kubohiroya/turbowarp-html 0.8.0 です。使うには確認が必要です。'],
        ['SOURCE_IDENTIFIED', 'This is exactly the code published as @kubohiroya/turbowarp-html 0.8.0.',
            'コードの内容が @kubohiroya/turbowarp-html 0.8.0 の公開版と一致しました。'],
        ['NEWER_MAJOR_AVAILABLE', '2.0.0 is outside ^1.0.0; name it as an exact version to move to it.',
            '新しいメジャー版 2.0.0 がありますが、互換性が保証されないため自動では選びません。'],
        ['NO_COMPATIBLE_RELEASE', 'No stable release within ^1.0.0 is published; the code is kept.',
            '1.0.0 と互換性のある公開版がないため、今のコードをそのまま使います。'],
        ['RESOLVE_FAILED', '@a/b@1.0.0: Unsupported distribution format', '公開版を取得できませんでした（@a/b@1.0.0）。'],
        ['BLOCK_IN_USE_REMOVED', 'Blocks used by this project are not in 1.1.0: go, stop.',
            '作品で使っているブロックが 1.1.0 にありません：go、stop'],
        ['CAPABILITIES_CHANGED', 'Declared capabilities change from [] to [camera, microphone].',
            '必要な権限が変わります：なし → camera、microphone'],
        ['EXECUTION_UNSUPPORTED', '1.1.0 is published to run sandboxed, not unsandboxed.',
            '1.1.0 はサンドボックス内用で、サンドボックス外では動きません。']
    ]) assert.equal(diagnosticText({code: code as any, message}, 'ja'), expected);
});

test('a failed check is said in Japanese, with the original words in the console', t => {
    const logged = t.mock.method(console, 'error', () => {});
    const error = Object.assign(new Error('Another project was opened; open this screen again.'), {code: 'PROJECT_REPLACED'});
    assert.equal(failureText(error, 'ja'), '別の作品が開かれました。この画面を開き直してください。');
    assert.doesNotMatch(failureText(new TypeError('Failed to fetch'), 'ja'), /fetch/u);
    assert.equal(logged.mock.callCount(), 2);
    assert.equal(failureText(error, 'en'), error.message);
});
