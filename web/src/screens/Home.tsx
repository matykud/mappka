import { lazy, Suspense, useEffect, useState } from 'react';
import { useT } from '../i18n';
import { setLong, SET_KEYS, setLabel } from '../data';
import { api, type Me, type Player, type CzechToday } from '../api';
import type { SetKey } from '../../../shared/game';
import type { Mode } from '../engine';
import { Countdown, Icon, Segmented, AnimatedNumber } from '../components/ui';
const HowToPlay = lazy(() => import('../components/HowToPlay').then((m) => ({ default: m.HowToPlay })));

interface Props {
  player: Player | null;
  set: SetKey; setSet: (s: SetKey) => void;
  onDaily: () => void; onCzech: () => void; onTraining: (m: Mode) => void; onTeacher: () => void; onBoard: () => void; onCommunity: () => void; onNick: () => void; onPrivacy: () => void;
  projector: boolean; setProjector: (b: boolean) => void;
  pixel: boolean; setPixel: (b: boolean) => void;
}

export function Home({ player, set, setSet, onDaily, onCzech, onTraining, onTeacher, onBoard, onCommunity, onNick, onPrivacy, projector, setProjector, pixel, setPixel }: Props) {
  const { lang, t, setLang } = useT();
  const [me, setMe] = useState<Me | null>(null);
  const [trainMode, setTrainMode] = useState<Mode>('find');
  const [showTrain, setShowTrain] = useState(false);
  // „Jak hrát“ se sám otevře při první návštěvě (po zadání přezdívky)
  const [howTo, setHowTo] = useState(false);
  useEffect(() => {
    if (player && !localStorage.getItem('atlas.howto')) { localStorage.setItem('atlas.howto', '1'); setHowTo(true); }
  }, [player]);

  useEffect(() => { if (player) api.me().then(setMe).catch(() => {}); }, [player]);
  const daily = me?.today[set]?.daily ?? null;
  // Česká edice: jen česky a jen v pátek s tématem (server vrátí theme: null jindy)
  const [czech, setCzech] = useState<CzechToday | null>(null);
  useEffect(() => { if (lang === 'cs') api.czechToday().then(setCzech).catch(() => setCzech(null)); }, [lang, player]);
  const cz = lang === 'cs' && czech?.theme ? czech : null;

  return (
    <div className="screen home">
      <header className="topbar">
        <div className="logo"><span className="logo-mark" /> Mappka</div>
        <div className="row gap-s">
          {player && (
            <button className="chip-btn" onClick={onNick} title={t.nickname}>
              {me && me.streak > 0 && <span className="streak"><Icon name="flame" size={15} />{me.streak}</span>}
              <span className="nick">{player.nickname}</span>
              <Icon name="edit" size={14} />
            </button>
          )}
          <button className="icon-btn sm" onClick={() => setHowTo(true)} title={t.howTo} aria-label={t.howTo}><Icon name="help" size={19} /></button>
          <Segmented size="sm" value={lang} onChange={setLang} options={[{ value: 'cs', label: 'CZ' }, { value: 'en', label: 'EN' }]} />
        </div>
      </header>

      <main className="home-main">
        <p className="tagline">{t.appTagline}</p>
        <button className="howto-link" onClick={() => setHowTo(true)}><Icon name="help" size={15} />{t.howTo}</button>

        <div className="set-pick">
          <Segmented value={set} onChange={setSet} options={SET_KEYS.map((k) => ({ value: k, label: setLabel(k, t) }))} />
          <div className="muted small center">{setLong(set, t)}</div>
        </div>

        <button className="daily glass" onClick={onDaily}>
          <span className="daily-glow" />
          <span className="daily-text">
            <span className="daily-title">{t.daily}</span>
            <span className="daily-sub">
              {daily?.status === 'done'
                ? <>{t.dailyDoneSub('')}<b><AnimatedNumber value={daily.score} lang={lang} /></b> {t.points} · <span className="accent">{t.yourResult}</span></>
                : daily?.status === 'playing' ? t.dailyResume : t.dailyOnce}
            </span>
          </span>
          <span className="daily-cta"><Icon name={daily?.status === 'done' ? 'trophy' : 'arrow'} size={26} /></span>
          <span className="daily-count"><Icon name="clock" size={13} /> {daily?.status === 'done' ? t.tomorrowIn : t.nextIn} <Countdown /></span>
        </button>

        {cz && cz.theme && (
          <button className="czech-card glass" onClick={onCzech}>
            <svg className="czech-flag" viewBox="0 0 30 20" aria-hidden><rect width="30" height="10" fill="#fff" /><rect y="10" width="30" height="10" fill="#d7141a" /><path d="M0 0 15 10 0 20Z" fill="#11457e" /></svg>
            <span className="czech-text">
              <span className="czech-title">Česká edice <small>pátek · bonus</small></span>
              <span className="czech-sub">
                {cz.result?.done
                  ? <>Hotovo: <b>{cz.result.score.toLocaleString('cs-CZ')}</b> b. · {cz.theme.title}</>
                  : <>{cz.theme.title} · {cz.theme.total} otázek{cz.result ? ' · pokračovat' : ''}</>}
              </span>
            </span>
            <Icon name={cz.result?.done ? 'trophy' : 'arrow'} size={22} />
          </button>
        )}

        <div className="tiles">
          <button className="tile glass" onClick={() => setShowTrain((x) => !x)}>
            <Icon name="target" size={22} /><b>{t.training}</b><small>{t.trainingSub}</small>
          </button>
          <button className="tile glass" onClick={onTeacher}>
            <Icon name="present" size={22} /><b>{t.teacher}</b><small>{t.teacherSub}</small>
          </button>
          <button className="tile glass" onClick={onBoard}>
            <Icon name="trophy" size={22} /><b>{t.leaderboard}</b><small>{t.leaderboardSub}</small>
          </button>
          <button className="tile glass" onClick={onCommunity}>
            <Icon name="globe" size={22} /><b>{t.community}</b><small>{t.communitySub}</small>
          </button>
        </div>

        {showTrain && (
          // na mobilu spodní panel přes nabídku (nadpis ani přepínač sady se neposunou přes glóbus), na desktopu přímo pod dlaždicemi
          <div className="train-layer" onClick={() => setShowTrain(false)}>
          <div className="glass card train-pick" role="dialog" aria-label={t.training} onClick={(e) => e.stopPropagation()}>
            <div className="train-head"><b>{t.training}</b><button className="icon-btn sm" onClick={() => setShowTrain(false)} aria-label="×"><Icon name="x" size={18} /></button></div>
            <Segmented value={trainMode} onChange={setTrainMode} options={[{ value: 'find', label: t.modeFind }, { value: 'name', label: t.modeName }, { value: 'econ', label: t.modeEcon }, { value: 'clues', label: t.modeClues }]} />
            <div className="muted small center">{trainMode === 'find' ? t.modeFindSub : trainMode === 'name' ? t.modeNameSub : trainMode === 'econ' ? t.modeEconSub : t.modeCluesSub} · {setLong(set, t)}</div>
            <div className="muted tiny center">{t.trainingBadge}</div>
            <button className="btn primary wide" onClick={() => onTraining(trainMode)}>{t.start}<Icon name="arrow" size={18} /></button>
          </div>
          </div>
        )}
      </main>

      {howTo && <Suspense fallback={null}><HowToPlay onClose={() => setHowTo(false)} display={{ pixel, setPixel, projector, setProjector }} /></Suspense>}
      <footer className="home-foot">
        <div className="muted tiny"><button className="link" onClick={onPrivacy}>{t.privacy}</button></div>
      </footer>
    </div>
  );
}
