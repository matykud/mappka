// Stránka Soukromí (CZ/EN). NÁVRH pro právníka: popisuje jen to, co kód hry skutečně ukládá.
// Údaje, které z kódu nejdou zjistit (provozovatel, kontakt, doba uložení), jsou označené [DOPLNIT].
import { useT } from '../i18n';
import type { Player } from '../api';
import { Icon } from '../components/ui';

type Block = { h: string; p?: string[]; li?: string[] };

const CS: Block[] = [
  { h: 'Kdo hru provozuje', p: ['Provozovatel: [DOPLNIT jméno / název, adresa, IČO]. Kontakt pro dotazy k soukromí: [DOPLNIT e-mail].', 'Tento text je pracovní návrh a nebyl právně posouzen.'] },
  { h: 'Co se ukládá na serveru', p: ['Hra nevyžaduje registraci, e-mail ani heslo. Když si zvolíš přezdívku, server (databáze Cloudflare D1) uloží:'], li: [
    'hráče: náhodné ID, otisk (hash) tajného klíče, přezdívku, čas vytvoření a sérii odehraných dní,',
    'odehrané hry: datum, sadu, druh hry (denní výzva, hra pro třídu), tipnuté země, počet nápověd, časy kol a body,',
    'třídy (režim Pro učitele): název, kód, ID učitele, datum založení, nastavení „Vtipné komentáře“ a seznam žáků (ID hráče, čas připojení a poslední návštěvy třídy, zda učitel skryl přezdívku nebo žáka odebral),',
    'hry pro třídu: třídu, ID učitele, zvolené kontinenty, počet zemí, čas a vylosované země,',
    'ze starých lig (už skončily) zůstávají v databázi jejich název, sada, ID zakladatele a seznam členů; nové se nevytvářejí.',
  ] },
  { h: 'Co uvidí ostatní', li: [
    'Přezdívku a body z denní výzvy ve veřejném žebříčku (prvních 100 míst).',
    'Přezdívku, body a průběh ve hrách třídy – vidí je učitel a každý, kdo zná šestimístný kód třídy (třeba spolužáci na projektoru). Učitel může přezdívku ve třídě skrýt; pak se ukáže jen „Žák N“.',
    'Učitel navíc vidí seznam žáků své třídy s přezdívkami a tím, kdo je právě připojený.',
    'Statistiky v Komunitě jsou souhrnné (které země se hledají nejhůř), bez přezdívek.',
  ] },
  { h: 'Doporučení k přezdívce', p: ['Nepoužívej celé jméno ani nic, podle čeho tě lze snadno poznat. Ve třídě stačí třeba křestní jméno a číslo nebo vymyšlená přezdívka.'] },
  { h: 'Co se ukládá v tomto zařízení', p: ['V úložišti prohlížeče (localStorage, ne cookies): ID hráče, tajný klíč a přezdívka (atlas.player), zvolený jazyk, sada, vzhled glóbu, režim projektoru, poslední otevřená třída a to, zda už jsi viděl(a) „Jak hrát“. Hra nepoužívá reklamní ani analytické cookies.'] },
  { h: 'IP adresa a provoz', p: ['Hra běží na Cloudflare Workers. Cloudflare jako poskytovatel hostingu zpracovává IP adresy a technické údaje o požadavcích podle svých podmínek. Hra sama IP adresu do databáze neukládá; krátce ji drží jen v paměti kvůli omezení počtu požadavků (ochrana proti zahlcení). Rozšířené logy Workeru (Workers Logs) nejsou v konfiguraci zapnuté. Písma, vlajky a mapy se načítají ze stejné adresy jako hra, ne od třetích stran.'] },
  { h: 'Jak dlouho se data uchovávají', p: ['Kód hry zatím nic automaticky nemaže. Doba uložení: [DOPLNIT, např. „do 12 měsíců od poslední hry“]. Zálohy databáze: [DOPLNIT].'] },
  { h: 'Jak požádat o smazání nebo kopii dat', p: ['Napiš provozovateli na [DOPLNIT e-mail] a uveď své ID hráče (je níže). Smazání dat v prohlížeči tvá data na serveru nesmaže, jen ztratíš přístup ke svému profilu. Učitel může třídu smazat (smaže se třída a seznam žáků, odehrané hry zůstávají).'] },
  { h: 'Děti a školy', p: ['[DOPLNIT: věková hranice a postup pro školy, např. zda vyučující potřebuje souhlas rodičů.]'] },
];

const EN: Block[] = [
  { h: 'Who runs the game', p: ['Operator: [TO FILL IN name, address, company ID]. Privacy contact: [TO FILL IN e-mail].', 'This text is a working draft and has not been reviewed by a lawyer.'] },
  { h: 'What is stored on the server', p: ['No sign-up, e-mail or password is needed. Once you pick a nickname, the server (Cloudflare D1 database) stores:'], li: [
    'player: a random ID, a hash of the secret key, the nickname, creation time and your streak of played days,',
    'games played: date, set, game type (daily challenge, class game), the places you guessed, number of hints, round times and points,',
    'classes (For teachers mode): name, code, the teacher’s ID, creation date, the “Funny comments” setting and the student list (player ID, time joined and last visit, whether the teacher hid the nickname or removed the student),',
    'class games: the class, the teacher’s ID, chosen continents, number of places, time limit and the drawn places,',
    'from the old leagues (they have ended) the database still holds their name, set, founder’s ID and member list; no new ones are created.',
  ] },
  { h: 'What others can see', li: [
    'Your nickname and daily-challenge points on the public leaderboard (top 100).',
    'Your nickname, points and progress in class games – visible to the teacher and anyone who knows the 6-character class code (e.g. classmates on the projector). The teacher can hide your nickname in the class; it then shows only as “Student N”.',
    'The teacher also sees the student list of their class with nicknames and who is connected right now.',
    'Community stats are aggregated (which places are hardest), without nicknames.',
  ] },
  { h: 'About your nickname', p: ['Don’t use your full name or anything that easily identifies you. In class a first name plus a number, or a made-up nickname, is enough.'] },
  { h: 'What is stored on this device', p: ['In browser storage (localStorage, not cookies): player ID, secret key and nickname (atlas.player), chosen language, set, globe style, projector mode, the last opened class and whether you have seen “How to play”. The game uses no advertising or analytics cookies.'] },
  { h: 'IP address and traffic', p: ['The game runs on Cloudflare Workers. As the hosting provider, Cloudflare processes IP addresses and technical request data under its own terms. The game itself does not store your IP address in the database; it keeps it briefly in memory only for rate limiting (protection against overload). Extended Worker logs (Workers Logs) are not enabled in the configuration. Fonts, flags and maps load from the game’s own address, not from third parties.'] },
  { h: 'How long data is kept', p: ['The game’s code does not delete anything automatically yet. Retention period: [TO FILL IN, e.g. “up to 12 months after your last game”]. Database backups: [TO FILL IN].'] },
  { h: 'How to request deletion or a copy', p: ['Write to the operator at [TO FILL IN e-mail] and include your player ID (shown below). Clearing your browser data does not delete your data on the server; you only lose access to your profile. A teacher can delete their class (the class and student list are deleted, games played remain).'] },
  { h: 'Children and schools', p: ['[TO FILL IN: age limit and process for schools, e.g. whether teachers need parental consent.]'] },
];

export function Privacy({ player, onBack }: { player: Player | null; onBack: () => void }) {
  const { lang, t } = useT();
  const blocks = lang === 'cs' ? CS : EN;
  return (
    <div className="screen panel-screen">
      <div className="glass card panel privacy">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack} aria-label={t.back}><Icon name="back" /></button>
          <h2>{t.privacy}</h2>
        </header>
        <div className="scroll">
          <div className="draft-note"><Icon name="alert" size={16} /> {lang === 'cs' ? 'Návrh – před zveřejněním doplnit údaje označené [DOPLNIT] a nechat zkontrolovat.' : 'Draft – fill in the [TO FILL IN] items and have it reviewed before publishing.'}</div>
          {blocks.map((b) => (
            <section key={b.h}>
              <h3>{b.h}</h3>
              {b.p?.map((x, i) => <p key={i}>{x}</p>)}
              {b.li && <ul>{b.li.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            </section>
          ))}
          <section>
            <h3>{lang === 'cs' ? 'Tvoje ID hráče' : 'Your player ID'}</h3>
            <p>{player ? <code className="pid">{player.id}</code> : (lang === 'cs' ? 'Zatím nemáš profil – nic o tobě není uloženo.' : 'You have no profile yet – nothing about you is stored.')}</p>
          </section>
          <p className="muted tiny">{lang === 'cs' ? 'Verze návrhu: 26. 12. 2026' : 'Draft version: 26 Dec 2026'}</p>
        </div>
      </div>
    </div>
  );
}
