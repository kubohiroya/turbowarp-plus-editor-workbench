// SPDX-License-Identifier: MPL-2.0
/** What this package adds to how the GUI loads a project: a load that was stopped, and where it leaves the GUI. */
import React from 'react';
import {stoppedProjectLoadState} from './project-load-failure.js';

const CANCEL_PROJECT_LOAD = 'turbowarp-plus-editor/CANCEL_PROJECT_LOAD';

/** End a load without fetching the default project or showing the GUI's own error. */
export const cancelProjectLoad = () => ({type: CANCEL_PROJECT_LOAD});

/** The GUI's project state asks this about each action that it does not know. */
export const reduceProjectState = (state: any, action: {type: string}) => (action.type === CANCEL_PROJECT_LOAD ?
    stoppedProjectLoadState(state, {NOT_LOADED: 'NOT_LOADED'}) : state);

/** Report each project that the GUI's VM manager loaded, and let the host take over a load that failed. */
export function extendVMManager (VMManager: React.ComponentType<any>, {loaded, recoverLoad}: {
    loaded(vm: any): void;
    /** True when the host has ended the load itself. */
    recoverLoad(error: unknown): boolean;
}) {
    return function RecoveringVMManager (props: any) {
        return <VMManager {...props}
            onLoadedProject={(...args: unknown[]) => {
                props.onLoadedProject(...args);
                loaded(props.vm);
            }}
            onError={(error: unknown) => {
                if (!recoverLoad(error)) props.onError(error);
            }} />;
    };
}
