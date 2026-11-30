import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

for (const locale of ['en', 'ja'] as const) {
    test(`the project menu opens the host display and runtime ports in ${locale}`, async t => {
        const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
        const previous = new Map<string, PropertyDescriptor | undefined>();
        for (const [key, value] of Object.entries({
            window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
            HTMLElement: dom.window.HTMLElement, HTMLButtonElement: dom.window.HTMLButtonElement,
            HTMLLIElement: dom.window.HTMLLIElement, IS_REACT_ACT_ENVIRONMENT: true
        })) {
            previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
            Object.defineProperty(globalThis, key, {configurable: true, writable: true, value});
        }
        const React = await import('react');
        const {act, createElement: h} = React;
        const {createRoot} = await import('react-dom/client');
        const {ProjectInfoMenu} = await import('../dist/info-menu.js');
        const document = dom.window.document;
        const root = createRoot(document.querySelector('main')!);
        t.after(() => {
            act(() => root.unmount());
            dom.window.close();
            for (const [key, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, key, descriptor);
                else Reflect.deleteProperty(globalThis, key);
            }
        });

        const calls: string[] = [];
        const record = (name: string) => () => { calls.push(name); };
        const action = (name: string) => ({icon: '/icon.svg', onClick: record(name)});
        const Host = ({coursesUrl}: {coursesUrl?: string} = {}) => {
            const [open, setOpen] = React.useState(false);
            return h(ProjectInfoMenu, {
                locale, version: '0.4.1', logo: '/logo.svg', leading: true, coursesUrl,
                displaySettings: {
                    open,
                    onOpen() { calls.push('display-open'); setOpen(true); },
                    onClose() { calls.push('display-close'); setOpen(false); },
                    items: h('li', null, h('button', {onClick: record('display-item')}, 'Host setting'))
                },
                renderRuntimeSettings: Item => h(React.Fragment, null,
                    h(Item, {onClick: record('runtime')}, 'Host runtime'),
                    h(Item, {closeOnSelect: true, onClick: record('runtime-dialog')}, 'Host dialog')),
                addons: action('addons'), advanced: action('advanced'),
                githubConnection: action('github'), aiAgents: action('ai-agents'),
                cacheManager: {onClick: record('cache')}
            });
        };

        act(() => root.render(h(Host)));
        const details = document.querySelector('details')!;
        const summary = document.querySelector('summary')!;
        const nav = document.querySelector('nav')!;
        const entries = [...nav.querySelectorAll(':scope > a, :scope > button, :scope > div > button')];
        assert.deepEqual(entries.map(entry => entry.textContent), locale === 'en' ? [
            'Display settings', 'Runtime settings', 'Addons',
            'Advanced Settings', 'GitHub Connection Settings…', 'AI agent settings…', 'Cache management…',
            'About TurboWarp Plus Editor 0.4.1', 'TurboWarp Plus Editor source code', 'TurboWarp licenses and credits'
        ] : [
            '表示設定', '動作設定', 'アドオン',
            '高度な設定', 'GitHub 接続設定…', 'AI エージェント設定…', 'キャッシュ管理…',
            'TurboWarp Plus Editor 0.4.1について', 'TurboWarp Plus Editorのソースコード', 'TurboWarpのライセンスとクレジット'
        ]);
        const click = (element: Element) => act(() => (element as HTMLElement).click());
        const key = (element: Element, value: string) => act(() => {
            element.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key: value, bubbles: true, cancelable: true}));
        });
        click(summary);
        click(entries[0]);
        const displayItem = nav.querySelector('li')!;
        assert.equal(displayItem.tabIndex, 0);
        key(displayItem, 'Enter');
        assert.deepEqual(calls, ['display-open', 'display-item']);
        click(entries[1]);
        assert.equal(nav.querySelector('ul'), null);
        assert.equal(calls.at(-1), 'display-close');
        const [runtime, dialog] = nav.querySelectorAll('[role="group"] button');
        click(runtime);
        assert.equal(calls.at(-1), 'runtime');
        assert.equal(details.open, true);
        click(dialog);
        assert.equal(calls.at(-1), 'runtime-dialog');
        assert.equal(details.open, false);
        for (const [index, name] of [[2, 'addons'], [3, 'advanced'], [4, 'github'], [5, 'ai-agents'], [6, 'cache']] as const) {
            click(summary);
            click(entries[index]);
            assert.equal(calls.at(-1), name);
            assert.equal(details.open, false);
        }

        const coursesUrl = 'https://example.org/dashboard/#category-courses';
        act(() => root.render(h(Host, {coursesUrl})));
        click(summary);
        const courses = Array.from(nav.querySelectorAll('a')).find(link => link.href === coursesUrl);
        assert.ok(courses);
        assert.equal(courses.textContent, locale === 'ja' ? 'TurboWarp Plus Editorチュートリアル' : 'TurboWarp Plus Editor tutorial');
        // The tutorial follows the About entry.
        const links = Array.from(nav.querySelectorAll('.tw-info-menu__entry'));
        assert.equal(links[links.indexOf(courses) - 1].textContent.includes(locale === 'ja' ? 'について' : 'About '), true);
        assert.equal(courses.target, '_blank');
        assert.equal(courses.rel, 'noopener noreferrer');
        courses.addEventListener('click', event => event.preventDefault(), {once: true});
        click(courses);
        assert.equal(details.open, false);
        assert.equal(document.activeElement, summary);
    });
}
