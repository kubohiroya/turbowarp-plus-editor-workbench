// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import {flushPendingSurfaceEdits} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import {getDocumentWorkspace} from './document-workspace.ts';
import {askConfirmation} from './workbench-dialog.js';
import {showNotice} from './project-notice.ts';

export const newLayoutStorageKey = 'twPlusNewLayoutEnabled';
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;
const browserStorage = () => typeof window === 'undefined' ? undefined : window.localStorage;
const syncURL = (enabled: boolean) => {
    if (!globalThis.location || !globalThis.history) return;
    const url = new URL(globalThis.location.href);
    if (enabled && url.searchParams.get('newbie') === '1') url.searchParams.delete('newbie');
    if (url.searchParams.has('twPlusStandardLayout')) url.searchParams.set('twPlusStandardLayout', enabled ? '1' : '0');
    if (url.href === globalThis.location.href) return;
    globalThis.history.replaceState(globalThis.history.state, '', url.href);
};

/** URL overrides are session-only; only an explicit menu selection writes the preference. */
export function readNewLayoutPreference(search = '', storage: () => PreferenceStorage = browserStorage): boolean {
    const params = new URLSearchParams(search);
    if (params.get('newbie') === '1') return false;
    if (params.has('twPlusStandardLayout')) return params.get('twPlusStandardLayout') === '1';
    try {
        return storage()?.getItem(newLayoutStorageKey) !== '0';
    } catch {
        return true;
    }
}

export interface LayoutPreference {
    read(): boolean;
    setEnabled(enabled: boolean): void;
    subscribe(listener: () => void): () => void;
}

/** Keep working in memory when browser storage is denied or full. */
export function createLayoutPreference({search = '', storage = browserStorage, updateURL = syncURL}: {
    search?: string; storage?: () => PreferenceStorage; updateURL?: (enabled: boolean) => void;
} = {}): LayoutPreference {
    let enabled = readNewLayoutPreference(search, storage);
    const listeners = new Set<() => void>();
    return {
        read: () => enabled,
        setEnabled(value) {
            try {
                storage()?.setItem(newLayoutStorageKey, value ? '1' : '0');
            } catch {
                // The layout choice still applies for the current session.
            }
            try { updateURL(value); } catch {
                // A sandboxed host may deny history updates as well as storage.
            }
            if (enabled === value) return;
            enabled = value;
            for (const listener of listeners) listener();
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        }
    };
}

const pendingTutorial = new WeakMap<LayoutPreference, Promise<boolean>>();

/** Share one decision between the menu, project startup and conversation guide. */
export function requestTutorialLayout(preference: LayoutPreference, document: Document, locale: string,
    beforeChange?: (enabled: boolean) => Promise<boolean>, isCurrent: () => boolean = () => true): Promise<boolean> {
    if (preference.read()) return Promise.resolve(true);
    const pending = pendingTutorial.get(preference);
    if (pending) return pending;
    const question = askConfirmation(document, locale, locale.startsWith('ja') ? {
        title: '新レイアウトでチュートリアルを開きますか？',
        message: 'プラとモコは新レイアウトのボタンやパネルを使って説明します。切り替えると、次回からも新レイアウトで開きます。Plus メニューでいつでも元に戻せます。',
        confirmLabel: '切り替えて続ける'
    } : {
        title: 'Open the tutorial in the new layout?',
        message: 'Pura and Moko use the buttons and panels in the new layout. This choice will be saved. You can switch back from the Plus menu at any time.',
        confirmLabel: 'Switch and continue'
    }).then(async confirmed => {
        if (!confirmed || !isCurrent()) return false;
        if (beforeChange && !await beforeChange(true)) return false;
        if (!isCurrent()) return false;
        preference.setEnabled(true);
        return true;
    }).finally(() => pendingTutorial.delete(preference));
    pendingTutorial.set(preference, question);
    return question;
}

/** Use subscription APIs supported by React 16 hosts. */
export function useLayoutPreference(preference?: LayoutPreference): boolean {
    const [enabled, setEnabled] = React.useState(() => preference?.read() ?? false);
    React.useLayoutEffect(() => {
        const update = () => setEnabled(preference?.read() ?? false);
        const unsubscribe = preference?.subscribe(update);
        update();
        return unsubscribe;
    }, [preference]);
    return enabled;
}

/** Collect detached edits before changing surfaces, and retain dirty file tabs until they are saved. */
export async function prepareLayoutChange(vm: object, enabled: boolean, locale: string,
    document: Document = globalThis.document): Promise<boolean> {
    const ja = /^ja(?:-|$)/i.test(locale);
    try {
        await flushPendingSurfaceEdits();
        if (!enabled && getDocumentWorkspace(vm).fileEdits().length) {
            showNotice(document, ja ? 'レイアウトを切り替える前に、編集中のファイルを保存するか閉じてください。' :
                'Save or close edited files before switching layouts.', {locale});
            return false;
        }
        return true;
    } catch {
        showNotice(document, ja ? '別の画面の編集内容を回収できませんでした。レイアウトを変更せずに保持しました。' :
            'Edits from another window could not be collected. The layout has been kept.', {locale});
        return false;
    }
}
