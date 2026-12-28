// SPDX-License-Identifier: MPL-2.0
/** The steps of a project load, shown where the GUI's loading screen writes its message. */
import React from 'react';
import {replace, type Element} from './gui-elements.js';
import {ProjectLoadProgress} from './project-load-progress-view.js';

interface Loader extends React.Component<any, any> {
    /** The GUI writes its message straight into the element that this receives. */
    messageRef(element: HTMLElement | null): void;
}

export function extendLoader (LoaderComponent: new (props: any) => React.Component<any, any>) {
    return class extends (LoaderComponent as new (props: any) => Loader) {
        render () {
            const {vm, intl} = this.props;
            const isMessage = (element: Element) => (element as {ref?: unknown}).ref === this.messageRef;
            // The GUI replaces all that its element holds, so the message gets one of its own beside the steps.
            return replace(super.render(), isMessage, message => React.cloneElement(message, {ref: null},
                <ProjectLoadProgress vm={vm} locale={intl.locale}>
                    <span ref={this.messageRef} />
                </ProjectLoadProgress>));
        }
    };
}
