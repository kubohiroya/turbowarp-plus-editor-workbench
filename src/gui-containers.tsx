// SPDX-License-Identifier: MPL-2.0
/** What this package adds to the GUI's own containers. The GUI hands each container over and uses the result. */
import React from 'react';
import type {SpriteAssetSelection} from './sprite-tabs.js';

const assetTabs = {
    costume: {index: 'selectedCostumeIndex', assets: 'getCostumes', select: 'handleSelectCostume',
        fallback: (target: any) => target.currentCostume},
    sound: {index: 'selectedSoundIndex', assets: 'getSounds', select: 'handleSelectSound', fallback: () => 0}
} as const;

/** Keep the costume or sound tab's selection in its `assetSelection` prop, which each sprite tab has its own of. */
export function extendAssetTab (AssetTab: new (props: any) => React.Component<any, any>, kind: keyof typeof assetTabs) {
    const {index, assets, select, fallback} = assetTabs[kind];
    const restore = (props: {assetSelection?: SpriteAssetSelection; vm: any}, otherwise: number) => {
        const target = props.vm.editingTarget;
        return (target && props.assetSelection?.restore(target, target[assets]())) ?? otherwise;
    };
    return class extends AssetTab {
        constructor (props: any) {
            super(props);
            this.state = {...this.state, [index]: restore(props, this.state[index])};
        }
        componentDidMount () {
            super.componentDidMount?.();
            this.rememberSelection();
        }
        componentWillReceiveProps (next: any) {
            super.componentWillReceiveProps?.(next, undefined);
            const target = next.sprites[next.editingTarget] ?? next.stage;
            if (!target?.[`${kind}s`] || !next.assetSelection || (this.props.assetSelection === next.assetSelection &&
                this.props.editingTarget === next.editingTarget)) return;
            this.setState({[index]: restore(next, fallback(target))});
        }
        componentDidUpdate (...args: [any, any, any]) {
            super.componentDidUpdate?.(...args);
            this.rememberSelection();
        }
        rememberSelection () {
            const {assetSelection, vm} = this.props;
            const target = vm.editingTarget;
            if (target) assetSelection?.remember(target, target[assets]()[this.state[index]], (this as any)[select]);
        }
    };
}

const spriteName = {
    id: 'gui.SpriteInfo.spritePlaceholder',
    defaultMessage: 'Name',
    description: 'Placeholder text for sprite name'
};

/** Let a sprite be renamed from its menu, in the GUI's own prompt, where the sprite's properties are in a tab. */
export function extendTargetPane (TargetPane: React.ComponentType<any>, {Prompt}: {Prompt: React.ComponentType<any>}) {
    return function RenamingTargetPane (props: any) {
        const {vm, intl, renameSpriteLabel} = props;
        const [target, setTarget] = React.useState<any>(null);
        if (!renameSpriteLabel) return <TargetPane {...props} />;
        const close = () => setTarget(null);
        const rename = (value: string) => {
            const name = value.trim();
            if (name && vm.runtime.getTargetById(target.id) === target) vm.renameSprite(target.id, name);
            close();
        };
        return <>
            <TargetPane {...props} onRenameSprite={(id: string) => {
                const chosen = vm.runtime.getTargetById(id);
                if (chosen && !chosen.isStage) setTarget(chosen);
            }} />
            {target && <Prompt defaultValue={target.getName()} isStage={false} label={intl.formatMessage(spriteName)}
                showCloudOption={false} showListMessage={false} showVariableOptions={false} title={renameSpriteLabel}
                onCancel={close} onOk={rename} />}
        </>;
    };
}
