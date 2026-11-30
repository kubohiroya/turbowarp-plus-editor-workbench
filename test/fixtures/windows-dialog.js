// SPDX-License-Identifier: MPL-2.0
// The React-free part of @kubohiroya/turbowarp-plus-editor-windows (the dialog frame and its action row), for
// browser hosts that load dist/ through an import map without a bundler. The package root also re-exports
// React components, which such a host cannot resolve.
export * from '../../node_modules/@kubohiroya/turbowarp-plus-editor-windows/dist/dialog.js';
export * from '../../node_modules/@kubohiroya/turbowarp-plus-editor-windows/dist/dialog-actions.js';
