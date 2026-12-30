// Sdílené pomůcky obrazovek třídy: QR kód, adresa pro připojení a téměř živá obnova dat.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { SITE_URL } from './config';

/** Odkaz z QR kódu: ?join=KÓD (otevře třídu, po případném zadání přezdívky). */
export const joinUrl = (code: string) => `${SITE_URL}/?join=${code}`;

export function useQr(text: string, size = 512) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: size, errorCorrectionLevel: 'M', color: { dark: '#04060b', light: '#ffffff' } }).then(setSrc).catch(() => {});
  }, [text, size]);
  return src;
}

/** Téměř živá obnova: dotaz každých `ms`, bez překrývání, pauza ve skrytém panelu, okamžitě po návratu. */
export function usePoll(load: () => Promise<unknown>, ms: number, deps: unknown[]) {
  useEffect(() => {
    let alive = true, busy = false;
    const tick = () => {
      if (!alive || busy || document.hidden) return;
      busy = true;
      load().finally(() => { busy = false; });
    };
    tick();
    const id = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
