// SPDX-License-Identifier: MPL-2.0
/** The GUI's component that saves the project, with each save prepared, guarded and finished by the host. */
import React from 'react';
import {connectProjectSave, type ProjectSaveComponent, type ProjectSavePorts} from './project-save-connection.js';

type SaveProps = Record<string, unknown>;
interface ProjectSaverParts extends Omit<ProjectSaveComponent, 'props' | 'saveToHandle'> {
    downloadProject(): unknown;
    saveToHandle(handle: FileSystemFileHandle): Promise<void>;
}

export function extendProjectSaver (ProjectSaver: new (props: any) => React.Component<any, any> & ProjectSaverParts,
    downloadBlob: (filename: string, content: Blob) => void, ports: ProjectSavePorts) {
    return class extends ProjectSaver {
        hostSave? = connectProjectSave(this as unknown as ProjectSaveComponent, downloadBlob, ports);
        downloadProject () {
            if (this.props.canSaveProject) return this.hostSave.downloadProject();
        }
        saveToHandle (handle: FileSystemFileHandle) {
            // While the host writes the file it hides `hostSave`, and the GUI's own stream does the writing.
            return this.hostSave ? this.hostSave.saveToHandle(handle) : super.saveToHandle(handle);
        }
        render () {
            const {children} = this.props;
            return super.render.call(Object.create(this, {props: {value: {...this.props,
                children: (className: string, downloadProject: () => unknown, saveProps: SaveProps) =>
                    children(className, downloadProject, {...saveProps, ...this.hostSave.menuProps()})
            }}}));
        }
    };
}
