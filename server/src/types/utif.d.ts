// Minimal type declaration for the `utif` package (no bundled types).
// Mirrors admin/src/types/utif.d.ts — the server decodes TIFF page previews
// in services/previewCache.ts.
declare module 'utif' {
  export interface IFD {
    width: number;
    height: number;
    [key: string]: unknown;
  }
  interface UTIFStatic {
    decode(buffer: ArrayBuffer | Uint8Array): IFD[];
    decodeImage(buffer: ArrayBuffer | Uint8Array, ifd: IFD, ifds?: IFD[]): void;
    toRGBA8(ifd: IFD): Uint8Array;
  }
  const UTIF: UTIFStatic;
  export default UTIF;
}
