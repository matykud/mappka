# Návrh: hvězdy obtížnosti (★ / ★★ / ★★★)

Stav: **NÁVRH, čeká na schválení.** Ve hře se zatím nic nezměnilo (pravidlo je v `shared/game.ts`, funkce `difficulty`).

## Proč to měnit

Dnešní pravidlo bere „známost“ země z pořadí v **HDP na obyvatele**. To měří bohatství, ne to, jak dobře zemi lidé znají a najdou na mapě. Proto:

- **Turkmenistán** má ★ (bohatý na plyn, ale málokdo ho najde),
- **Bhútán** má ★, **Katar** a **Lucembursko** ★ (bohaté, ale malé),
- velké a dobře viditelné země jako **Čad, Mali, Niger, Súdán, DR Kongo** mají ★★, i když jsou na glóbu obří.

## Navrhované pravidlo

Body se sčítají (výchozí 1 = ★★); výsledek 0 a méně = ★, 1 = ★★, 2 a více = ★★★.

| Úprava | Body |
|---|---|
| výchozí stav | 1 |
| drobné území (na mapě jen bod) | +2 |
| závislé nebo sporné území | +1 |
| menší ostrov bez pozemní hranice (rozloha mimo top 60) | +1 |
| **velká ekonomika (top 50 podle celkového HDP) NEBO velká rozloha (top 35)** | −1 |
| **malá ekonomika (mimo top 110 celkového HDP) A zároveň malá rozloha (mimo top 90)** | +1 |

Celkové HDP = HDP na obyvatele (PPP, Světová banka) × počet obyvatel (Natural Earth); rozloha je přibližná, vypočtená z mapy Natural Earth 1:50m. Obojí už v datech hry je, nic nového se nestahuje.

## Dopad

| Sada | Nyní ★ / ★★ / ★★★ | Návrh ★ / ★★ / ★★★ |
|---|---|---|
| Svět (197) | 86 / 80 / 31 | 60 / 64 / 73 |
| Území (55) | 0 / 1 / 54 | 0 / 1 / 54 |

Mění se 93 zemí. Sada Svět bude v průměru o něco těžší, takže násobek ×1,5 se objeví častěji (víc ★★★ u malých a málo známých států). Pokud chceš, aby zůstalo rozložení zhruba třetinové, dá se hranice „malé ekonomiky“ posunout z 110. na 130. místo.

Ukázky: Turkmenistán ★ → ★★, Bhútán ★ → ★★★, Katar a Lucembursko ★ → ★★, Singapur ★★ → ★★★, Čad / Mali / Niger ★★ → ★, Česko, Norsko a Švýcarsko zůstávají ★.

## Všechny změny po kontinentech

**Afrika**: Angola ★★ → ★ · Benin ★★ → ★★★ · Botswana ★ → ★★ · Burundi ★★ → ★★★ · Čad ★★ → ★ · Demokratická republika Kongo ★★ → ★ · Džibutsko ★★ → ★★★ · Rovníková Guinea ★ → ★★★ · Eritrea ★★ → ★★★ · Eswatini ★★ → ★★★ · Etiopie ★★ → ★ · Gabon ★ → ★★ · Gambie ★★ → ★★★ · Guinea-Bissau ★★ → ★★★ · Lesotho ★★ → ★★★ · Libérie ★★ → ★★★ · Madagaskar ★★★ → ★★ · Malawi ★★ → ★★★ · Mali ★★ → ★ · Mauritánie ★★ → ★ · Namibie ★★ → ★ · Niger ★★ → ★ · Nigérie ★★ → ★ · Rwanda ★★ → ★★★ · Sierra Leone ★★ → ★★★ · Súdán ★★ → ★ · Tanzanie ★★ → ★ · Togo ★★ → ★★★

**Severní Amerika**: Bahamy ★★ → ★★★ · Belize ★★ → ★★★ · Kostarika ★ → ★★ · Dominikánská republika ★ → ★★ · Haiti ★★ → ★★★ · Honduras ★★ → ★★★ · Nikaragua ★★ → ★★★ · Panama ★ → ★★ · Trinidad a Tobago ★★ → ★★★

**Jižní Amerika**: Bolívie ★★ → ★ · Ekvádor ★ → ★★ · Guyana ★ → ★★ · Paraguay ★ → ★★ · Surinam ★ → ★★★ · Uruguay ★ → ★★ · Venezuela ★★ → ★

**Asie**: Arménie ★ → ★★★ · Ázerbájdžán ★ → ★★ · Bahrajn ★★ → ★★★ · Bangladéš ★★ → ★ · Bhútán ★ → ★★★ · Brunej ★ → ★★★ · Gruzie ★ → ★★ · Indie ★★ → ★ · Kuvajt ★ → ★★ · Severní Korea ★★ → ★★★ · Omán ★ → ★★ · Pákistán ★★ → ★ · Palestina ★★ → ★★★ · Filipíny ★★★ → ★★ · Katar ★ → ★★ · Singapur ★★ → ★★★ · Srí Lanka ★★ → ★★★ · Tádžikistán ★★ → ★★★ · Východní Timor ★★ → ★★★ · Turkmenistán ★ → ★★ · Uzbekistán ★★ → ★

**Evropa**: Albánie ★ → ★★★ · Andorra ★★ → ★★★ · Bělorusko ★ → ★★ · Bosna a Hercegovina ★ → ★★ · Bulharsko ★ → ★★ · Chorvatsko ★ → ★★ · Kypr ★ → ★★★ · Dánsko ★ → ★★ · Estonsko ★ → ★★★ · Finsko ★ → ★★ · Řecko ★ → ★★ · Maďarsko ★ → ★★ · Island ★ → ★★★ · Kosovo ★ → ★★★ · Lotyšsko ★ → ★★ · Litva ★ → ★★ · Lucembursko ★ → ★★ · Malta ★★ → ★★★ · Moldavsko ★ → ★★★ · Černá Hora ★ → ★★★ · Severní Makedonie ★ → ★★★ · Portugalsko ★ → ★★ · San Marino ★★ → ★★★ · Srbsko ★ → ★★ · Slovensko ★ → ★★ · Slovinsko ★ → ★★

**Austrálie a Oceánie**: Fidži ★★ → ★★★ · Nový Zéland ★★ → ★★★

## Co se stane po schválení

1. Úprava funkce `difficulty` v `shared/game.ts` + test v `scripts/test-shared.ts`.
2. Hvězdy se počítají při každém kole, takže platí od nasazení. Už odehrané výsledky si svoje body nechají (v databázi jsou uložené i s hvězdami kola).
3. Změnu hvězd nepovažuju za novou verzi bodování (`rules` zůstává 2), protože jde o malý posun. Kdybys chtěl úplně čisté srovnání, dá se zvednout na 3 a žebříčky pak začnou od nuly (staré výsledky zůstanou v databázi).
