// SPDX-License-Identifier: MPL-2.0
export type ProjectMode = 'play' | 'view';

export function projectMode(search: string): ProjectMode | undefined {
    const params = new URLSearchParams(search);
    if (params.get('mode') === 'play') return 'play';
    if (params.get('mode') === 'view' || ['1', 'true'].includes(params.get('readonly'))) return 'view';
}

// Only the web entry installs the viewer. Other hosts retain their existing file menu.
let available = false;
export function enableProjectViews() { available = true; }
export function hasProjectViews() { return available; }

export function openProjectView(mode: ProjectMode, locale: string) {
    const url = new URL('editor.html', window.location.href);
    url.searchParams.set('lang', locale);
    url.searchParams.set('mode', mode);
    window.open(url.href, '_blank', 'noopener');
}

export function copyName(name: string, ja: boolean) {
    const base = name.replace(/\.sb3$/i, '').slice(0, 90) || 'project';
    return base + (ja ? ' のコピー' : ' - Copy') + '.sb3';
}
