import assert from 'node:assert/strict';
import test from 'node:test';
import {extendModal} from '../dist/gui-modal.js';

test('only a modal that asks for it stays out of the browser history', () => {
    const entries: string[] = [];
    class Modal {
        props: any;
        constructor (props: any) { this.props = props; }
        componentDidMount () { entries.push(this.props.id); }
    }
    const Extended: any = extendModal(Modal as any);
    for (const props of [{id: 'plain'}, {id: 'asked', manageHistory: true}, {id: 'none', manageHistory: false}]) {
        new Extended(props).componentDidMount();
    }
    assert.deepEqual(entries, ['plain', 'asked']);
});
