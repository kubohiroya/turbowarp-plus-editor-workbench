// SPDX-License-Identifier: MPL-2.0
import {LoaderError} from '@kubohiroya/turbowarp-extension-loader';
import type {ProjectIO} from '@kubohiroya/turbowarp-extension-loader/project-codec';
import {tutorialCancellation} from '../project-load-failure.js';
import {isTutorialProject} from '../project-startup.js';
import {readPropertiesProject} from './properties.js';

/** A direct-start story can run on PROJECT_LOADED, before the host presses the green flag. */
export function gateTutorialLoad(io: ProjectIO, shouldAsk: () => boolean,
    confirm: (signal?: AbortSignal) => Promise<boolean>): ProjectIO {
    const prepare: ProjectIO['prepare'] = async (input, options) => {
        const prepared = await io.prepare(input, options);
        // Only a VM load supplies the archive sharing choice. Other reads validate payloads.
        if (options?.shareArchive === undefined || !shouldAsk()) return prepared;
        const project = prepared.originalArchive?.project ?? await readPropertiesProject(input);
        const signal = options.signal;
        const accepted = !isTutorialProject(project) || (!signal?.aborted && await confirm(signal));
        if (!accepted || signal?.aborted) {
            throw new LoaderError('CANCELLED', tutorialCancellation);
        }
        return prepared;
    };
    return Object.freeze({...io, prepare});
}
