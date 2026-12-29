/** A software renderer uses the same timed chapter stills as a missing context. */
export function hardwareContext(canvas: OffscreenCanvas | HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    failIfMajorPerformanceCaveat: true,
  }) as WebGL2RenderingContext | null;
  if (!gl) return false;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  const usable = !/swiftshader|llvmpipe|software rasterizer|softpipe/i.test(
    name,
  );
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return usable;
}
