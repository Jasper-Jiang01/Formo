import { svg, palette } from './artwork.js';

async function rasterize(frame, source) {
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = frame.width * 3;
    canvas.height = frame.height * 3;
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('PNG 编码失败'))), 'image/png')
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadFrame(frame, format) {
  if (!frame) throw Error('请先点选一个画板');
  let blob;
  if (format === 'json') {
    blob = new Blob([JSON.stringify({ name: frame.name, colors: palette(frame) }, null, 2)], {
      type: 'application/json',
    });
  } else {
    blob = new Blob([svg(frame)], { type: 'image/svg+xml;charset=utf-8' });
    if (format === 'png') blob = await rasterize(frame, blob);
  }
  const link = document.createElement('a');
  link.download = frame.name.replace(/[\\/:*?"<>|]/g, '-') + '.' + format;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
