function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Dosya okunamadı."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Görsel açılamadı. Başka bir dosya dene."));
    image.src = src;
  });
}

/**
 * Prepares a profile photo. GIFs are uploaded as-is so the photo keeps
 * its animation; other images are cropped to a square and compressed.
 */
export async function fileToAvatarDataUrl(file: File): Promise<{ dataUrl: string; animated: boolean }> {
  if (file.type === 'image/gif') {
    if (file.size > 3 * 1024 * 1024) throw new Error("GIF dosyası çok büyük. En fazla 3 MB olabilir.");
    return { dataUrl: await readAsDataUrl(file), animated: true };
  }
  const dataUrl = await fileToSquareDataUrl(file, 256, { quality: 0.88 });
  return { dataUrl, animated: false };
}

/**
 * Crops an image to a centered square and compresses it.
 * GIFs can be kept as-is (for animated custom emojis) when allowGif is true.
 */
export async function fileToSquareDataUrl(
  file: File,
  size = 256,
  options: { quality?: number; allowGif?: boolean; maxGifBytes?: number } = {},
): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  if (!allowed.includes(file.type)) {
    throw new Error("Lütfen PNG, JPG, WEBP veya GIF formatında bir görsel seç.");
  }
  if (options.allowGif && file.type === 'image/gif') {
    const maxBytes = options.maxGifBytes ?? 1_500_000;
    if (file.size > maxBytes) throw new Error("GIF dosyası çok büyük. Daha küçük bir GIF seç.");
    return readAsDataUrl(file);
  }
  if (file.size > 4 * 1024 * 1024) throw new Error("Görsel çok büyük (en fazla 4 MB).");

  const dataUrl = await readAsDataUrl(file);
  const image = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error("Görsel işlenemedi.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const side = Math.min(image.naturalWidth || image.width, image.naturalHeight || image.height);
  const sx = ((image.naturalWidth || image.width) - side) / 2;
  const sy = ((image.naturalHeight || image.height) - side) / 2;
  ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/webp', options.quality ?? 0.86);
}
