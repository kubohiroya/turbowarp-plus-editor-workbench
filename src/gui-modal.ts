// SPDX-License-Identifier: MPL-2.0
import type React from 'react';

/**
 * The GUI's modal, which adds an entry to the browser's history when it opens. One that is given `manageHistory: false`
 * adds none.
 */
export function extendModal (Modal: new (props: any) => React.Component<any, any>) {
    return class extends Modal {
        componentDidMount () {
            if (this.props.manageHistory !== false) super.componentDidMount?.();
        }
    };
}
