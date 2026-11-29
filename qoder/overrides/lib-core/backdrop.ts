import { cookies } from 'next/headers';
import { BACKDROP_COOKIE, GLASS_COOKIE, backdropUrl, parseBackdrop, parseGlass } from '@/lib/backdrop-preference';
import { hasUpload } from '@/qoder/src/platform/upload-store';

/** 回顾、记录页的背景：没设置或自定义背景图文件丢失时自动回退到默认冷银灰 */
export async function readBackdrop() {
  const jar = await cookies();
  const name = parseBackdrop(jar.get(BACKDROP_COOKIE)?.value);
  if (!name || !hasUpload(name)) return null;
  return { url: backdropUrl(name), glass: parseGlass(jar.get(GLASS_COOKIE)?.value) };
}

/** 「我的」里的设置面板要知道当前状态，文件丢失时 url 回退为 null */
export async function readBackdropSettings() {
  const jar = await cookies();
  const name = parseBackdrop(jar.get(BACKDROP_COOKIE)?.value);
  const validName = name && hasUpload(name) ? name : null;
  return { url: validName ? backdropUrl(validName) : null, glass: parseGlass(jar.get(GLASS_COOKIE)?.value) };
}
