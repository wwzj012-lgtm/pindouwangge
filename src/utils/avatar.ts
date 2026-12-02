import { apiPostBlob, apiPublicUrl } from './api';

/**
 * 头像压缩与上传。选择本地图片后：
 * 1. 先按目标边长（512px）缩放（缩放优先，而不是反复降质）；
 * 2. 在该尺寸下做 WebP/JPEG 质量阶梯，仍超限再逐步缩小边长；
 * 3. 压缩后的二进制经 POST /api/user/avatar 上传，后端存对象存储并
 *    返回稳定相对路径，前端只把相对路径写入资料（不再传 base64 data URL）。
 */

/** 头像公开访问端点（后端 userAvatar 约定的稳定相对路径前缀）。 */
const AVATAR_PUBLIC_PATH = '/api/user/avatar/public';

/**
 * 把各种形态的头像值归一为可直接用于 <img src> 的 URL：
 * - 相对路径 `/api/...`：经统一 apiBase 拼接（Pages 同源代理 / workers.dev / 本地 dev）；
 * - 历史脏数据：绝对 URL 但 pathname 是头像端点（如落库的
 *   `https://stellabean-api.internal/api/user/avatar/public?id=...`）→ 剥离坏 origin 后重建；
 * - data: URL 与外部绝对 URL：原样返回（兼容预设头像等遗留值）；
 * - 空/无法解析：返回 null。
 */
export function resolvePhotoUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('/api/')) return apiPublicUrl(value);
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (url.pathname === AVATAR_PUBLIC_PATH) {
        return apiPublicUrl(`${url.pathname}${url.search}`);
      }
    } catch {
      // 解析失败则按原值返回，交由浏览器加载失败逻辑兜底。
    }
    return value;
  }
  return value;
}

export interface UploadedAvatar {
  id: string;
  url: string;
  contentType: string;
  byteLength: number;
}

const MAX_AVATAR_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_AVATAR_SOURCE_PIXELS = 40_000_000;
/** 服务端单文件上限（POST /api/user/avatar）。 */
export const AVATAR_SERVER_LIMIT_BYTES = 2 * 1024 * 1024;
/** 压缩目标上限：留足余量，避免接近服务端限制。 */
const MAX_AVATAR_BYTES = 512 * 1024;
const AVATAR_EDGE = 512;
const AVATAR_MIN_EDGE = 96;
const AVATAR_QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5];
const AVATAR_EDGE_STEP = 0.8;

type AvatarImageSource = {
  drawable: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
};

function canvasToBlob(canvas: HTMLCanvasElement, type: 'image/webp' | 'image/jpeg', quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('当前浏览器无法压缩头像图片')), type, quality);
  });
}

function loadAvatarImage(file: File): Promise<AvatarImageSource> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      if (!image.naturalWidth || !image.naturalHeight) {
        image.src = '';
        reject(new Error('无法读取头像图片，请换一张图片重试'));
        return;
      }
      resolve({
        drawable: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        dispose: () => { image.src = ''; },
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      image.src = '';
      reject(new Error('无法读取头像图片，请换一张图片重试'));
    };
    image.src = url;
  });
}

function hasTransparency(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  const pixels = context.getImageData(0, 0, width, height).data;
  for (let index = 3; index < pixels.length; index += 4) {
    if (pixels[index] !== 255) return true;
  }
  return false;
}

/** 校验文件类型与体积，给出可直接操作的错误文案。 */
export function validateAvatarFile(file: File): void {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片文件（支持 JPG / PNG / WebP）');
  }
  if (file.size > MAX_AVATAR_SOURCE_BYTES) {
    throw new Error(`原图 ${Math.round(file.size / 1024 / 1024)}MB 超过 20MB 限制，请先裁剪或压缩后再上传`);
  }
}

export async function compressAvatar(file: File): Promise<Blob> {
  const image = await loadAvatarImage(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    if (image.width * image.height > MAX_AVATAR_SOURCE_PIXELS) {
      throw new Error('图片分辨率过高（超过 4000 万像素），请先裁剪后再上传');
    }

    // 目标尺寸缩放优先：先落到 512px 以内，再做质量阶梯。
    let maxEdge = Math.min(AVATAR_EDGE, Math.max(image.width, image.height));
    const minimumEdge = Math.min(AVATAR_MIN_EDGE, maxEdge);

    while (maxEdge >= minimumEdge) {
      const scale = maxEdge / Math.max(image.width, image.height);
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { alpha: true });
      if (!context) throw new Error('当前浏览器无法处理头像图片');

      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      // Browser image decoding applies EXIF orientation before this draw call.
      context.drawImage(image.drawable, 0, 0, width, height);

      const formats: Array<'image/webp' | 'image/jpeg'> = hasTransparency(context, width, height)
        ? ['image/webp']
        : ['image/webp', 'image/jpeg'];
      for (const type of formats) {
        for (const quality of AVATAR_QUALITIES) {
          const blob = await canvasToBlob(canvas, type, quality);
          // 某些浏览器不支持目标格式时会回退成 PNG；跳过避免误判体积。
          if (blob.type !== type) continue;
          if (blob.size > MAX_AVATAR_BYTES) continue;
          return blob;
        }
      }

      canvas.width = 1;
      canvas.height = 1;
      canvas = null;
      maxEdge = Math.floor(maxEdge * AVATAR_EDGE_STEP);
    }

    throw new Error('头像压缩后仍超过 512KB，请尝试裁剪画面主体后再上传');
  } finally {
    image.dispose();
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
  }
}

/** 压缩并上传头像，返回后端生成的公开访问 URL。 */
export async function uploadAvatar(file: File): Promise<UploadedAvatar> {
  validateAvatarFile(file);
  const blob = await compressAvatar(file);
  const result = await apiPostBlob<{ avatar: UploadedAvatar }>('/api/user/avatar', blob, blob.type);
  if (!result.ok || !result.data?.avatar) {
    throw new Error(result.error || '头像上传失败，请检查网络后重试');
  }
  return result.data.avatar;
}
