import { hardwareContext } from "./capability";
// Probe a single pixel before transferring the visible canvas or loading the DEM.
self.onmessage = () =>
  self.postMessage(hardwareContext(new OffscreenCanvas(1, 1)));
