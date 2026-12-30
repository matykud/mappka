// Konfigurace webu. Adresa hry pro sdílení, QR kódy a náhledy (OG): VITE_SITE_URL ve web/.env.production
// (ve vývoji se použije adresa, ze které běží stránka). Vlastní doménu pak stačí změnit tam.
export const SITE_URL = ((import.meta.env.VITE_SITE_URL as string | undefined) || location.origin).replace(/\/$/, '');
