// SPDX-License-Identifier: MPL-2.0
/**
 * The GUI opens the Packager in a window and sends the project to it. A host may package some projects on a page of
 * its own, so it looks at the project first. The GUI keeps the exchange with the Packager for all the others.
 */
import React from 'react';

type Message = MessageEvent<any>;
interface HostPackager {
    open(popup: Window, fallbackURL: string): unknown;
    claim(source: Window, project: ArrayBuffer, cancelImport: () => void): Promise<boolean>;
    handleMessage(event: Message): boolean;
}
interface PackagerParts {
    handleClickPackager(): void;
    handleMessage(event: Message): void;
}

export function extendPackagerIntegration (
    PackagerIntegration: new (props: any) => React.Component<any, any> & PackagerParts, packagerURL: string,
    {connectPackager, serialize}: {
        /** Answers null when the host packages nothing itself. */
        connectPackager(getVM: () => any, getTitle: () => string): HostPackager | null;
        serialize(vm: any): Promise<ArrayBuffer>;
    }
) {
    return class extends PackagerIntegration {
        packager = connectPackager(() => this.props.vm, () => this.props.reduxProjectTitle);
        handleClickPackager () {
            if (!this.packager) return super.handleClickPackager();
            if (!this.props.canOpenPackager) return;
            // Only a window opened during the click is allowed, so it opens before the project is read.
            const popup = window.open('about:blank');
            if (popup) void this.packager.open(popup, `${packagerURL}/?import_from=${location.origin}`);
        }
        handleMessage (event: Message) {
            if (this.packager?.handleMessage(event)) return;
            const {origin} = event;
            const source = event.source as Window | null;
            // The window may have gone already.
            if (!source) return;
            const saveProjectSb3 = () => serialize(this.props.vm).then(async project => {
                const claimed = await this.packager?.claim(source, project, () =>
                    source.postMessage({p4: {type: 'cancel-import'}}, origin));
                // The GUI sends what it receives here. A claimed project is never sent, so it waits for nothing.
                return claimed ? new Promise<never>(() => {}) : project;
            });
            // The GUI reads the title only when it sends the project.
            super.handleMessage.call(Object.create(this, {props: {
                get: () => ({...this.props, vm: Object.create(this.props.vm, {saveProjectSb3: {value: saveProjectSb3}})})
            }}), event);
        }
    };
}
