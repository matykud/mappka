// Sdílení: na mobilu nativní nabídka (navigator.share), jinak zkopírování do schránky.
import { SITE_URL } from './config';

const isMobile = () => matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function';

/** Vrací 'shared' | 'copied' | null (uživatel sdílení zavřel). */
export async function shareOrCopy(text: string, title = 'Mappka'): Promise<'shared' | 'copied' | null> {
  if (isMobile()) {
    try { await navigator.share({ title, text }); return 'shared'; }
    catch (e) { if ((e as DOMException)?.name === 'AbortError') return null; /* jinak zkus schránku */ }
  }
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  return 'copied';
}
export const siteUrl = (path = '') => SITE_URL + path;
