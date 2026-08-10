// Minimal type declaration for the `gif-encoder-2` package (no bundled types).
// Mirrors server/src/types/utif.d.ts — used by services/gifGenerator.ts to
// encode animated GIFs from decoded RGBA frames.
declare module 'gif-encoder-2' {
  export default class GIFEncoder {
    constructor(width: number, height: number, algorithm?: 'neuquant' | 'octree', useOptimizer?: boolean);
    setDelay(ms: number): void;
    setRepeat(repeat: number): void;
    setQuality(quality: number): void;
    start(): void;
    addFrame(rgbaBuffer: Buffer | Uint8Array): void;
    finish(): void;
    readonly out: { getData(): Buffer };
  }
}
