// SPDX-License-Identifier: MPL-2.0
import type {StageRect} from './stage-geometry.ts';

const symbolsKey = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const eventsKey = Symbol.for('@kubohiroya/turbowarp-events/events/v1');
type Change = {previous: StageRect; current: StageRect};
type Target = {id: string};
type Binding = {
    send(change: Change): {accepted: number; full: number; unavailable: number};
    release(): void;
    pending?: Change;
};

/** A target owns one optional notification. Its lifetime is independent of its layout pin. */
export function stageEvents(vm) {
    const {runtime} = vm;
    const bindings = new Map<Target, Binding>();
    const unbind = (target: Target) => {
        const binding = bindings.get(target);
        bindings.delete(target);
        binding?.release();
    };
    const clear = () => {
        for (const target of bindings.keys()) unbind(target);
    };
    for (const name of ['PROJECT_STOP_ALL', 'PROJECT_START', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']) runtime.on(name, clear);
    runtime.on('targetWasRemoved', unbind);
    return {
        menu() {
            const caller = vm.editingTarget ?? runtime.getEditingTarget?.();
            const symbols = runtime[symbolsKey];
            if (!caller || !symbols?.resolveFor) return [];
            return symbols.menuItems?.(caller.id, 'event') ?? [];
        },
        bind(target: Target, event: unknown) {
            const service = runtime[eventsKey];
            const port = service?.version === 1 && service.forTarget?.(target);
            if (!port?.bind || !port.tryEmit) return {ok: false, code: 'UNAVAILABLE'};
            const source = {};
            const registration = port.bind(source, event);
            if (!registration.ok) return registration;
            unbind(target);
            bindings.set(target, {release: registration.value, send: change => port.tryEmit(source, change)});
            return {ok: true};
        },
        unbind,
        changed(current: StageRect, previous: StageRect) {
            for (const binding of bindings.values()) {
                binding.pending = {previous: {...(binding.pending?.previous ?? previous)}, current: {...current}};
            }
        },
        flush() {
            for (const [target, binding] of bindings) {
                const data = binding.pending;
                if (!data) continue;
                try {
                    const result = binding.send(data);
                    // Never replay to a receiver that already accepted this change.
                    if (result.unavailable) unbind(target);
                    else if (result.accepted || !result.full) binding.pending = undefined;
                } catch {
                    unbind(target);
                }
            }
        }
    };
}
export type StageEvents = ReturnType<typeof stageEvents>;
