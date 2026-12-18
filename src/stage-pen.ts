// SPDX-License-Identifier: MPL-2.0

// The pinned renderer stretches the previous pen texture across the entire new stage.
// Copy the shared region around (0, 0) before the GUI changes the display resolution.
// The pen skin has no public lookup, so leave other renderer implementations untouched.
export function preservePen(renderer) {
    const id = renderer?._penSkinId;
    const skin = id == null ? undefined : renderer._allSkins?.[id];
    if (!renderer?.exports?.PenSkin || !(skin instanceof renderer.exports.PenSkin)) return;
    const gl: WebGLRenderingContext = renderer.gl;
    const previous = skin.getTexture();
    const from = skin._framebuffer;
    if (!previous || !from || gl.isContextLost()) return;
    renderer.once('NativeSizeChanged', () => {
        const next = skin.getTexture();
        const to = skin._framebuffer;
        if (!next || next === previous || !to || !gl.isTexture(previous)) return;
        const width = Math.min(from.width, to.width);
        const height = Math.min(from.height, to.height);
        if (!width || !height) return;
        const offset = (a: number, b: number) => Math.max(0, Math.floor(a / 2) - Math.floor(b / 2));
        renderer.penClear(id);
        const buffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        const texture = gl.getParameter(gl.TEXTURE_BINDING_2D);
        try {
            gl.bindFramebuffer(gl.FRAMEBUFFER, from.framebuffer);
            gl.bindTexture(gl.TEXTURE_2D, next);
            gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, offset(to.width, from.width), offset(to.height, from.height),
                offset(from.width, to.width), offset(from.height, to.height), width, height);
        } finally {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        }
    });
}
