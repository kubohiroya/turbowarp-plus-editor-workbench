// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import {showNotice} from './project-notice.js';
import {fetchProjectUrl, projectFileURL, projectURLFilename} from './project-url.js';
import {openProjectInNewTab} from './project-open-tabs.js';
import {observeStage} from './stage-viewport.js';
import {copyName, enableProjectViews, projectMode, type ProjectMode} from './project-view-mode.js';

interface Host {
    Player: React.ComponentType<any>;
    loadBlocks(vm: any): Promise<any>;
    dynamicBlock(blocks: any, category: any, entry: any, opcode: string): unknown;
    loading(): void;
    loaded(success: boolean): void;
    basePath: string;
}

function Code({vm, target, host, ja}: {vm: any; target: any; host: Host; ja: boolean}) {
    const ref = React.useRef<HTMLDivElement>(null);
    const [error, setError] = React.useState(false);
    React.useEffect(() => {
        const element = ref.current;
        let active = true, workspace, resize: ResizeObserver;
        setError(false);
        host.loadBlocks(vm).then(blocks => {
            if (!active) return;
            // A separate, read-only workspace receives no VM editing listeners.
            blocks.ScratchMsgs.setLocale(vm.getLocale());
            for (const category of vm.runtime._blockInfo ?? []) {
                const fields = Object.values(category.customFieldTypes ?? {}).map((f: any) => f.scratchBlocksDefinition);
                for (const entry of [...fields, ...(category.menus ?? []), ...(category.blocks ?? [])]) {
                    if (entry?.info?.isDynamic) {
                        const opcode = category.id + '_' + entry.info.opcode;
                        blocks.Blocks[opcode] = host.dynamicBlock(blocks, category, entry, opcode);
                    } else if (entry?.json && !blocks.Blocks[entry.json.type]) {
                        blocks.defineBlocksWithJsonArray([entry.json]);
                    }
                }
            }
            workspace = blocks.inject(element, {
                readOnly: true, scrollbars: true, sounds: false, media: host.basePath + 'static/blocks-media/default/',
                move: {scrollbars: true, drag: true, wheel: true},
                zoom: {controls: true, wheel: false, startScale: 0.74, minScale: 0.2, maxScale: 2}
            });
            const stage = vm.runtime.getTargetForStage();
            const variables = t => Object.values(t.variables).map((v: any) => v.toXML(!t.isStage)).join('');
            const xml = '<xml><variables>' + variables(stage) + (target.isStage ? '' : variables(target)) +
                '</variables>' + target.blocks.toXML(target.comments) + '</xml>';
            blocks.Xml.domToWorkspace(blocks.Xml.textToDom(xml), workspace);
            // Start near the first scripts even if other stacks are several screens away.
            const bounds = workspace.getBlocksBoundingBox();
            const metrics = workspace.getMetrics();
            workspace.scrollbar.set(bounds.x * workspace.scale - metrics.contentLeft - 18,
                bounds.y * workspace.scale - metrics.contentTop - 18);
            resize = new ResizeObserver(() => blocks.svgResize(workspace));
            resize.observe(element);
        }).catch(error => {
            if (active) {
                console.error('Could not display project blocks', error);
                setError(true);
            }
        });
        return () => {
            active = false;
            resize?.disconnect();
            workspace?.dispose();
        };
    }, [target, vm, host, ja]);
    const empty = target.blocks.getScripts().length === 0;
    return <div className="tw-view-code">
        <div ref={ref} className="tw-view-blocks" />
        {error ? <p role="alert">{ja ? 'ブロックを表示できません。' : 'Cannot display blocks.'}</p> :
            empty && <p>{ja ? 'ここにはコードがありません。' : 'No code here.'}</p>}
    </div>;
}

function Variables({vm, target, ja}) {
    const [, refresh] = React.useReducer(n => n + 1, 0);
    React.useEffect(() => {
        const timer = window.setInterval(refresh, 250);
        return () => window.clearInterval(timer);
    }, []);
    const variables = [vm.runtime.getTargetForStage(), ...(target.isStage ? [] : [target])]
        .flatMap(actor => Object.values(actor.variables) as any[]).filter(v => v.type !== 'broadcast_msg');
    return <div className="tw-view-vars">
        <h2>{ja ? '変数とリスト' : 'Variables and lists'}</h2>
        {!variables.length && <span>{ja ? 'なし' : 'None'}</span>}
        {variables.map(v => <div key={v.id}><span>{v.name}</span><output>{Array.isArray(v.value) ?
            v.value.slice(0, 60).join(', ') + (v.value.length > 60 ? '…' : '') : String(v.value)}</output></div>)}
    </div>;
}

function Inspector({vm, host, ja}) {
    const targets = vm.runtime.targets.filter(t => t.isOriginal !== false);
    const [id, select] = React.useState(() => targets.find(t => t.blocks.getScripts().length)?.id);
    const target = targets.find(t => t.id === id) || targets[0];
    return <section className="tw-view-inspector">
        <nav aria-label={ja ? 'スプライト' : 'Sprites'}>
            {targets.map(t => <button key={t.id} type="button" aria-pressed={t === target}
                onClick={() => select(t.id)}>{t.isStage ? (ja ? 'ステージ' : 'Stage') : t.getName()}</button>)}
        </nav>
        <Code {...{vm, target, host, ja}} />
        <Variables {...{vm, target, ja}} />
    </section>;
}

function ProjectView({host, mode}: {host: Host; mode: ProjectMode}) {
    const params = new URLSearchParams(location.search);
    const ja = (params.get('lang') || navigator.language).startsWith('ja');
    const inspect = mode === 'view';
    const label = inspect ? (ja ? '閲覧専用' : 'View only') : (ja ? '再生専用' : 'Play only');
    const [file, setFile] = React.useState<File>();
    const [source, setSource] = React.useState(params.get('project_url') || '');
    const [vm, setVM] = React.useState<any>();
    const [loaded, setLoaded] = React.useState(false);
    const [error, setError] = React.useState(false);
    const original = React.useRef<File>(null);
    const player = React.useRef<HTMLElement>(null);
    const Player = host.Player;
    const active = file || source;
    const name = original.current?.name || file?.name || '';
    const title = name.replace(/\.sb3$/i, '');
    React.useEffect(() => { document.title = [title, label, 'TurboWarp Plus Editor'].filter(Boolean).join(' · '); }, [title, label]);
    React.useEffect(() => {
        if (!vm || !active) return;
        let cancelled = false;
        const load = async () => {
            host.loading();
            let input = file;
            if (!input) {
                const url = projectFileURL(new URL(source, location.href).href);
                const response = await fetchProjectUrl(url.href);
                if (!response.ok) throw new Error('Project download failed: ' + response.status);
                input = new File([await response.blob()], projectURLFilename(url));
            }
            if (cancelled) return;
            // Keep the immutable source, never a snapshot of a running VM or a writable handle.
            await vm.loadProject(await input.arrayBuffer());
            if (cancelled) return;
            original.current = input;
            host.loaded(true);
            setLoaded(true);
            vm.renderer?.draw();
        };
        load().catch(reason => {
            if (!cancelled) {
                console.error('Project view load failed', reason);
                host.loaded(false);
                setError(true);
            }
        });
        return () => { cancelled = true; };
    }, [vm, active]);
    React.useEffect(() => {
        const preventSave = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        const preventDrop = (event: DragEvent) => {
            if (event.dataTransfer?.types.includes('Files')) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        window.addEventListener('keydown', preventSave, true);
        window.addEventListener('dragover', preventDrop, true);
        window.addEventListener('drop', preventDrop, true);
        return () => {
            window.removeEventListener('keydown', preventSave, true);
            window.removeEventListener('dragover', preventDrop, true);
            window.removeEventListener('drop', preventDrop, true);
        };
    }, []);
    // A stage wider than the window would lose its right side. Fit it, and show a chat lesson as a chat,
    // because its speech bubbles and figures are too small to read at that scale.
    React.useEffect(() => {
        const node = player.current;
        const narrow = window.matchMedia('(max-width: 600px)');
        const stage = node?.querySelector<HTMLElement>('[data-gui-stage]');
        if (!loaded || !stage) return;
        let stop: (() => void) | undefined;
        const sync = () => {
            stop?.();
            node.toggleAttribute('data-fitted', narrow.matches);
            stop = narrow.matches ? observeStage(vm, node, node.querySelector<HTMLElement>('[class*="stage-header_stage-menu-wrapper"]'),
                false, false, false, ja ? 'ja' : 'en', true) : undefined;
        };
        sync();
        narrow.addEventListener('change', sync);
        return () => {
            narrow.removeEventListener('change', sync);
            stop?.();
        };
    }, [vm, loaded, ja]);
    const copy = () => {
        const input = original.current;
        if (!input) return;
        const file = new File([input], copyName(input.name, ja), {type: input.type});
        if (!openProjectInNewTab(vm, {kind: 'file', file})) {
            showNotice(document, ja ? 'コピーを開けませんでした。' : 'Could not open a copy.', {locale: ja ? 'ja' : 'en'});
        }
    };
    return <main className="tw-project-view" data-mode={mode}>
        <header><strong>TurboWarp Plus</strong><span>{label}</span><b>{title}</b>
            {inspect && loaded && <button type="button" onClick={copy}>{ja ? 'コピーを作って編集' : 'Edit a copy'}</button>}
        </header>
        {!active ? <section className="tw-view-open">
            <h1>{ja ? '作品を開く' : 'Open a project'}</h1>
            <p>{inspect ? (ja ? 'コードや変数を見ながら実行できます。編集するときはコピーを作ります。' :
                'Inspect the code and variables while running. Make a copy to edit.') :
                (ja ? '緑の旗で作品を始め、赤い停止ボタンで止めます。' : 'Use the green flag to start and the red button to stop.')}</p>
            <input type="file" accept=".sb3" aria-label={ja ? 'SB3ファイル' : 'SB3 file'}
                onChange={e => e.target.files?.[0] && setFile(e.target.files[0])} />
            <form onSubmit={e => {e.preventDefault(); setSource(String(new FormData(e.currentTarget).get('project')).trim());}}>
                <label>{ja ? '作品のURL' : 'Project URL'}<input type="url" name="project" required placeholder="https://…/project.sb3" /></label>
                <button type="submit">{ja ? '開く' : 'Open'}</button>
            </form>
        </section> : error ? <section className="tw-view-open" role="alert">
            <p>{ja ? '作品を開けませんでした。ファイルやURLを確認してください。' : 'Could not open this project. Check the file or URL.'}</p>
            <a href={'?mode=' + mode + '&lang=' + (ja ? 'ja' : 'en')}>{ja ? '別の作品を開く' : 'Open another project'}</a>
        </section> : <div className="tw-view-body">
            {inspect && loaded && <Inspector {...{vm, host, ja}} />}
            <section className="tw-view-player" ref={player}>
                <Player isPlayerOnly canManageFiles={false} canSave={false} canUseCloud={false} hasCloudPermission={false}
                    basePath={host.basePath} onVmInit={setVM} />
            </section>
        </div>}
    </main>;
}

export function projectView(host: Host) {
    enableProjectViews();
    const mode = projectMode(location.search);
    return mode ? <ProjectView host={host} mode={mode} /> : null;
}
