/**
 * Quita las franjas negras de una imagen: busca, a resolución completa, las filas y columnas del borde que
 * están en negro, recorta el contenido y lo estira a la misma medida (el arte queda un poco estirado).
 */
export async function removeImageBars(file: Blob, mime = 'image/jpeg'): Promise<{ blob: Blob; removed: boolean }> {
  const bmp = await createImageBitmap(file);
  const W = bmp.width;
  const H = bmp.height;
  const src = document.createElement('canvas');
  src.width = W;
  src.height = H;
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = sctx.getImageData(0, 0, W, H).data;
  const dark = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] <= 24;
  };
  const step = Math.max(1, Math.floor(Math.min(W, H) / 400));
  const rowDark = (y: number) => {
    for (let x = 0; x < W; x += step) if (!dark(x, y)) return false;
    return true;
  };
  const colDark = (x: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y += step) if (!dark(x, y)) return false;
    return true;
  };
  let top = 0;
  while (top < H && rowDark(top)) top++;
  let bottom = H;
  while (bottom > top && rowDark(bottom - 1)) bottom--;
  let left = 0;
  while (left < W && colDark(left, top, bottom)) left++;
  let right = W;
  while (right > left && colDark(right - 1, top, bottom)) right--;
  const cw = right - left;
  const ch = bottom - top;
  if (cw < W * 0.3 || ch < H * 0.3 || (W - cw <= 8 && H - ch <= 8)) return { blob: file, removed: false };
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, left, top, cw, ch, 0, 0, W, H);
  const type = /png|webp/.test(mime) ? mime : 'image/jpeg';
  const blob = await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo crear la imagen'))), type, 0.95));
  return { blob, removed: true };
}
