import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { setLong, SET_KEYS, setLabel } from '../data';
import { api, type Me, type Player } from '../api';
import type { SetKey } from '../../../shared/game';
import type { Mode } from '../engine';
import { Countdown, Icon, Segmented, AnimatedNumber } from '../components/ui';
import { HowToPlay } from '../components/HowToPlay';

interface Props {
  player: Player | null;
  set: SetKey; setSet: (s: SetKey) => void;
  onDaily: (again: boolean) => void; onTraining: (m: Mode) => void; onLeague: () => void; onBoard: () => void; onNick: () => void;
  projector: boolean; setProjector: (b: boolean) => void;
  pixel: boolean; setPixel: (b: boolean) => void;
}

export function Home({ player, set, setSet, onDaily, onTraining, onLeague, onBoard, onNick, projector, setProjector, pixel, setPixel }: Props) {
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
  const today = me?.today[set];
  // dohraná hra a ještě nevyčerpaný denní limit → klik spustí další hru (jiných 7 zemí)
  const canAgain = today?.status === 'done' && today.games < today.maxGames;

  return (
    <div className="screen home">
      <header className="topbar">
        <div className="logo"><span className="logo-mark" /> Atlas</div>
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

        <button className="daily glass" onClick={() => onDaily(canAgain)}>
          <span className="daily-glow" />
          <span className="daily-text">
            <span className="daily-title">{t.daily}</span>
            <span className="daily-sub">
              {today?.status === 'done'
                ? <>{t.playedOf(today.games, today.maxGames)} · {t.best} <b><AnimatedNumber value={today.best ?? today.score} lang={lang} /></b> {t.points}{canAgain && <> · <span className="accent">{t.playAgain}</span></>}</>
                : today?.status === 'playing'
                  ? <>{t.inProgress(today.games, today.maxGames)}{today.best != null && <> · {t.best} <b>{today.best}</b> {t.points}</>}</>
                  : t.dailySub}
            </span>
          </span>
          <span className="daily-cta"><Icon name={today?.status === 'done' && !canAgain ? 'trophy' : 'arrow'} size={26} /></span>
          <span className="daily-count"><Icon name="clock" size={13} /> {t.nextIn} <Countdown /></span>
        </button>

        <div className="tiles">
          <button className="tile glass" onClick={() => setShowTrain((x) => !x)}>
            <Icon name="target" size={22} /><b>{t.training}</b><small>{t.trainingSub}</small>
          </button>
          <button className="tile glass" onClick={onLeague}>
            <Icon name="users" size={22} /><b>{t.league}</b><small>{t.leagueSub}</small>
          </button>
          <button className="tile glass" onClick={onBoard}>
            <Icon name="trophy" size={22} /><b>{t.leaderboard}</b><small>{t.leaderboardSub}</small>
          </button>
        </div>

        {showTrain && (
          <div className="glass card train-pick">
            <Segmented value={trainMode} onChange={setTrainMode} options={[{ value: 'find', label: t.modeFind }, { value: 'name', label: t.modeName }]} />
            <div className="muted small center">{trainMode === 'find' ? t.modeFindSub : t.modeNameSub} · {setLong(set, t)}</div>
            <button className="btn primary wide" onClick={() => onTraining(trainMode)}>{t.start}<Icon name="arrow" size={18} /></button>
          </div>
        )}
      </main>

      {howTo && <HowToPlay onClose={() => setHowTo(false)} />}
      <footer className="home-foot">
        <div className="row gap toggles">
          <label className="toggle"><input type="checkbox" checked={pixel} onChange={(e) => setPixel(e.target.checked)} /><span />{t.pixelStyle}</label>
          <label className="toggle"><input type="checkbox" checked={projector} onChange={(e) => setProjector(e.target.checked)} /><span />{t.projector}</label>
        </div>
        <div className="muted tiny explore-hint">{t.exploreHint}</div>
        <div className="muted tiny">{t.keys}</div>
        <div className="muted tiny">{t.sources}</div>
      </footer>
    </div>
  );
}
