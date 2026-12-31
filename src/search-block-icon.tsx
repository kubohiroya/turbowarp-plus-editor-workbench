import React from 'react';
import type {ProjectSearchResult, SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';
import {connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {namedFunctionExtensions} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-function-pane';

type BlockResult = Extract<ProjectSearchResult, {block: unknown}>;
type Definition = {
    type: string;
    colour?: string;
    output?: string | null;
    previousStatement?: unknown;
    nextStatement?: unknown;
};
type RenderedBlock = {
    getColour?(): string;
    outputConnection?: unknown;
    previousConnection?: unknown;
    nextConnection?: unknown;
    getOutputShape?(): number;
};
const paths = {
    hat: 'M1 8Q8 -2 19 6H25Q27 6 27 8V13Q27 15 25 15H14L12 17H7L5 15H3Q1 15 1 13Z',
    stack: 'M3 2H5L7 4H12L14 2H25Q27 2 27 4V13Q27 15 25 15H14L12 17H7L5 15H3Q1 15 1 13V4Q1 2 3 2Z',
    reporter: 'M8 2H20A7 7 0 0 1 20 16H8A7 7 0 0 1 8 2Z',
    boolean: 'M7 2H21L27 9L21 16H7L1 9Z'
};
type Shape = keyof typeof paths;
const colours: Record<string, string> = {
    motion: '#4c97ff', looks: '#9966ff', sounds: '#cf63cf', event: '#ffbf00', control: '#ffab19',
    sensing: '#5cb1d6', operators: '#59c059', data: '#ff8c1a', data_lists: '#ff661a', more: '#ff6680', pen: '#0fbd8c'
};
const aliases: Record<string, string> = {operator: 'operators', sound: 'sounds', procedures: 'more', argument: 'more'};
const predicates = new Set(['operator_lt', 'operator_gt', 'operator_equals', 'operator_contains', 'operator_and',
    'operator_or', 'operator_not', 'argument_reporter_boolean', 'data_listcontainsitem', 'sensing_touchingobject',
    'sensing_touchingcolor', 'sensing_coloristouchingcolor', 'sensing_keypressed', 'sensing_mousedown']);
const reporters = new Set(['motion_xposition', 'motion_yposition', 'motion_direction', 'looks_costumenumbername',
    'looks_backdropnumbername', 'looks_size', 'sound_volume', 'argument_reporter_string_number', 'data_variable',
    'data_listcontents', 'data_itemoflist', 'data_itemnumoflist', 'data_lengthoflist', 'sensing_answer',
    'sensing_distanceto', 'sensing_mousex', 'sensing_mousey', 'sensing_loudness', 'sensing_timer', 'sensing_of',
    'sensing_current', 'sensing_dayssince2000', 'sensing_username']);

function shapeOf(block: BlockResult['block'], live?: RenderedBlock, definition?: Definition): Shape {
    if (live?.outputConnection) return live.getOutputShape?.() === 1 ? 'boolean' : 'reporter';
    if (live?.previousConnection) return 'stack';
    if (live?.nextConnection) return 'hat';
    if (definition) {
        if ('output' in definition) return definition.output === 'Boolean' ? 'boolean' : 'reporter';
        return 'nextStatement' in definition && !('previousStatement' in definition) ? 'hat' : 'stack';
    }
    const {opcode} = block;
    if (opcode === 'procedures_call') {
        const output = Number((block.mutation as {return?: string})?.return);
        return output === 2 ? 'boolean' : output === 1 ? 'reporter' : 'stack';
    }
    if (opcode === 'control_start_as_clone' || opcode.startsWith('event_when')) return 'hat';
    if (predicates.has(opcode)) return 'boolean';
    if (opcode.startsWith('operator_') || reporters.has(opcode)) return 'reporter';
    return 'stack';
}

/** A function with a unique id is saved as `id:name`. The id finds it; people read the name. */
const withoutFunctionIds = (text: string) => text.replace(/(?<![0-9a-f])[0-9a-f]{32}:/g, '');

// The generic block description includes the extension template and every JSON input.
function namedFunctionDetail({block, target, label}: BlockResult) {
    const input = block.inputs?.NAME;
    const literal = input?.block && target.blocks.getBlock(input.block);
    const info = (block.mutation as {blockInfo?: {namedFunction?: {name?: unknown}; namedDefinition?: {name?: unknown}}} | undefined)?.blockInfo;
    const value = info?.namedFunction?.name ?? info?.namedDefinition?.name ?? block.fields?.FUNCTION?.value ?? (literal?.shadow ? literal.fields?.TEXT?.value : undefined);
    const name = withoutFunctionIds(String(value ?? '')).trim();
    return name && name !== withoutFunctionIds(label).trim() ? name : undefined;
}

// Only the current sprite has rendered blocks. Use VM extension definitions and the theme palette
// for other sprites without switching targets or instantiating any blocks while typing.
export function searchBlockPresentation(project: SearchProject, japanese: boolean) {
    const navigation = connectionFor(project).navigation;
    const context = navigation?.replacementContext?.();
    const editing = navigation?.getEditingTarget();
    const palette = (context?.Blockly as {Colours?: Record<string, {primary?: string}>})?.Colours;
    const runtime = project as SearchProject & {getBlocksJSON?(): (Definition | undefined)[]};
    const definitions = new Map<string, Definition>();
    for (const item of runtime.getBlocksJSON?.() ?? []) if (item?.type) definitions.set(item.type, item);

    return (result: BlockResult) => {
        const {block, target} = result;
        const {opcode} = block;
        const live = target === editing ? context?.workspace.getBlockById(block.id) as RenderedBlock : undefined;
        const definition = definitions.get(opcode);
        const [prefix, operation] = opcode.split('_');
        const category = prefix === 'data' && opcode.includes('list') ? 'data_lists' : aliases[prefix] ?? prefix;
        const colour = live?.getColour?.() || definition?.colour || palette?.[category]?.primary || colours[category] || '#0fbd8c';
        const named = namedFunctionExtensions.includes(prefix);
        const define = opcode === 'procedures_definition' || (named && ['defineFunction', 'defineFunctionWithArguments'].includes(operation));
        const call = opcode === 'procedures_call' ||
            (named && ['callFunction', 'startFunction', 'callFunctionFromMenu', 'callFunctionWithInputs'].includes(operation));
        const shape = define ? 'hat' : named && call && !definition && !live ? 'reporter' : shapeOf(block, live, definition);
        const icon = <>
            <svg className="tw-project-search__block" width="28" height="18" viewBox="0 0 28 18"
                aria-hidden="true" data-shape={shape}>
                <path d={paths[shape]} style={{color: colour}} fill="currentColor" stroke="#000" strokeOpacity=".2"/>
            </svg>
            {(define || call) && <span className="tw-project-search__role" data-role={define ? 'definition' : 'call'}>
                {define ? (japanese ? '定義' : 'Definition') : (japanese ? '呼び出し' : 'Call')}
            </span>}
        </>;
        const detail = named && (define || call) && result.detail ? namedFunctionDetail(result) : result.detail;
        return named ? {icon, label: withoutFunctionIds(result.label), detail: detail && withoutFunctionIds(detail)} :
            {icon, label: result.label, detail};
    };
}
