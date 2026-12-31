import { useChoice, useOption, useSlider } from '@/lib/useOption.ts'
import { isPreview } from '@/lib/preview.ts'
import { useServerTime } from '@/lib/useServerTime.ts'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { MediaContext } from '@/contexts/MediaContext.tsx'
import { FullscreenView, UIContext } from '@/contexts/UIContext.tsx'
import { useLinger } from '@/lib/useLinger.ts'
import { useTopic, useWantTopic } from '@/contexts/TopicsContext.tsx'

import Progress from '@/components/Progress/Progress.tsx'
import LyricsView from '@/components/LyricsView/LyricsView.tsx'
import UnreadPill, { LEAVE_MS, Unread } from '@/components/UnreadPill/UnreadPill.tsx'
import VolumeOverlay from '@/components/VolumeOverlay/VolumeOverlay.tsx'

import styles from './FullscreenPlayer.module.css'

interface WindowsNotification {
  id: number
  title: string
  body: string
  source: string
  at: number
}

const SAMPLE_UNREAD: Unread = { count: 3, senders: ['Sam', 'Alex'] }

const VIEWS: { id: FullscreenView; label: string }[] = [
  { id: 'cover', label: 'Now playing' },
  { id: 'lyrics', label: 'Lyrics' },
  { id: 'queue', label: 'Up next' }
]

const Queue: React.FC = () => {
  const { queue, playerData, actions } = useContext(MediaContext)
  const listRef = useRef<HTMLDivElement>(null)
  const trackId = playerData?.track.id ?? playerData?.track.name

  useEffect(() => {
    actions.requestQueue()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId])

  if (!playerData?.supportedActions.includes('queue'))
    return <p className={styles.empty}>Your player doesn't share its queue</p>
  if (!queue) return <p className={styles.empty}>Loading the queue…</p>
  if (queue.length === 0) return <p className={styles.empty}>Nothing queued up</p>

  return (
    <div className={styles.queue} ref={listRef}>
      {queue.map((item, i) => (
        <div key={i} className={styles.queueItem}>
          {item.image ? (
            <img src={item.image} alt="" />
          ) : (
            <span className={`material-icons ${styles.queueArt}`}>music_note</span>
          )}
          <div className={styles.queueText}>
            <p className={styles.queueName}>{item.name}</p>
            <p className={styles.queueArtists}>{item.artists.join(', ')}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

const FullscreenPlayer: React.FC = () => {
  const { fullscreen, setFullscreen } = useContext(UIContext)
  const showAlbum = useOption('fullscreen', 'showAlbum')
  const showTime = useOption('fullscreen', 'showTime')
  const showNotifications = useOption('fullscreen', 'showNotifications')
  const notifStyle = useChoice('fullscreen', 'notifStyle')
  const showPopup = showNotifications && notifStyle === 'popup'
  const showUnread = showNotifications && notifStyle === 'unread'
  const notifSeconds = useSlider('fullscreen', 'notifSeconds')
  const show = {
    artist: useOption('fullscreen', 'showArtist'),
    progress: useOption('fullscreen', 'showProgress'),
    times: useOption('fullscreen', 'showTimes'),
    controls: useOption('fullscreen', 'showControls'),
    skip: useOption('fullscreen', 'showSkip'),
    shuffleRepeat: useOption('fullscreen', 'showShuffleRepeat'),
    like: useOption('fullscreen', 'showLike'),
    background: useOption('fullscreen', 'showBackground')
  }
  const layout = useChoice('fullscreen', 'layout')
  const timesBelow = useChoice('fullscreen', 'times') === 'below'
  const time = useServerTime()
  const { image, playerData, actions, supports, lyrics, queue } = useContext(MediaContext)

  // keep the art's own shape (video thumbnails are 16:9) inside a box that fits the layout
  // on top, the cover gets whatever height the text leaves (text sizes are adjustable)
  const nowRef = useRef<HTMLDivElement>(null)
  const infoRef = useRef<HTMLDivElement>(null)
  const [aboveHeight, setAboveHeight] = useState(160)
  const box = layout === 'above' ? { w: 360, h: aboveHeight } : { w: 420, h: 300 }
  const [aspect, setAspect] = useState(1)
  useEffect(() => {
    if (!image) return setAspect(1)
    const img = new Image()
    img.onload = () =>
      setAspect(img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1)
    img.src = image
  }, [image])
  const coverWidth = Math.round(Math.min(box.w, box.h * aspect))
  const coverSize = { width: coverWidth, height: Math.round(coverWidth / aspect) }

  useLayoutEffect(() => {
    if (layout !== 'above' || !nowRef.current || !infoRef.current) return
    const now = nowRef.current
    const cs = getComputedStyle(now)
    const free =
      now.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - infoRef.current.offsetHeight - 30
    const next = Math.max(80, Math.min(240, Math.floor(free)))
    if (Math.abs(next - aboveHeight) > 2) setAboveHeight(next)
  })
  const shown = fullscreen !== null

  // Windows notifications for the header banner; only streamed while the player is open
  useWantTopic('notifications', showPopup && shown)
  // kept up to date with the player closed too, so the count is right when it opens
  useWantTopic('unread', showUnread)
  const unreadTopic = useTopic<Unread>('unread')
  // the desktop app's preview always has something to show, also when nobody has written
  const unreadNow = isPreview && !unreadTopic?.count ? SAMPLE_UNREAD : unreadTopic
  // stays a moment longer than the messages do, to animate away
  const { value: unread, leaving: unreadLeaving } = useLinger(
    showUnread && unreadNow && unreadNow.count > 0 ? unreadNow : null,
    LEAVE_MS
  )
  const unreadOnTop = useChoice('unread', 'place') === 'top'
  const latestNotif = useTopic<WindowsNotification | null>('notifications')
  const [notif, setNotif] = useState<WindowsNotification | null>(null)
  const shownNotifId = useRef<number | null>(null)
  const notifTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    if (!showPopup || !latestNotif) return
    // only what arrives while the player is open is shown, never a replay of an old one
    if (latestNotif.id === shownNotifId.current) return
    shownNotifId.current = latestNotif.id
    if (!shown) return
    setNotif(latestNotif)
    clearTimeout(notifTimer.current)
    notifTimer.current = setTimeout(() => setNotif(null), notifSeconds * 1000)
  }, [latestNotif, showPopup, shown, notifSeconds])
  useEffect(() => () => clearTimeout(notifTimer.current), [])

  // only offer views that have something in them
  const hasLyrics = !!(lyrics?.synced?.length || lyrics?.plain)
  const hasQueue = supports('queue') && (queue === null || queue.length > 0)
  const views = VIEWS.filter(v => (v.id === 'lyrics' ? hasLyrics : v.id === 'queue' ? hasQueue : true))
  const requested = fullscreen ?? 'cover'
  const view = views.some(v => v.id === requested) ? requested : 'cover'
  const trackKey = playerData?.track.id ?? playerData?.track.name
  useEffect(() => {
    // know whether there's anything up next before showing its tab
    if (shown && supports('queue')) actions.requestQueue()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, trackKey])

  const latest = useRef({ shown, actions, view })
  latest.current = { shown, actions, view }

  // knob: volume, knob press: play/pause (the queue scrolls via touch)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const { shown, actions } = latest.current
      if (!shown || e.deltaX === 0) return
      e.preventDefault()
      actions.changeVolume(e.deltaX > 0 ? 1 : -1)
    }
    const onKey = (e: KeyboardEvent) => {
      const { shown, actions } = latest.current
      if (!shown) return
      if (e.key === 'Enter') actions.playPause()
      else if (e.key === 'ArrowLeft') actions.changeVolume(-1)
      else if (e.key === 'ArrowRight') actions.changeVolume(1)
    }
    document.addEventListener('wheel', onWheel, { passive: false })
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('wheel', onWheel)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => {
    if (shown) (document.activeElement as HTMLElement | null)?.blur()
  }, [shown])

  const repeatIcon = playerData?.repeat === 'one' ? 'repeat_one' : 'repeat'
  const showShuffle = show.shuffleRepeat && supports('shuffle')
  const showRepeat = show.shuffleRepeat && supports('repeat')
  const showPrev = show.skip && supports('previous')
  const showNext = show.skip && supports('next')
  const hasExtraButtons = showShuffle || showRepeat || showPrev || showNext
  const canPlayPause = supports('play') || supports('pause')
  // a PC game in place of music: just its name and cover
  const isGame = playerData?.game === true
  const playButton = (
    <button
      className={styles.play}
      onClick={actions.playPause}
      aria-label={playerData?.isPlaying ? 'Pause' : 'Play'}
    >
      <span className="material-icons">{playerData?.isPlaying ? 'pause' : 'play_arrow'}</span>
    </button>
  )

  return (
    <div className={styles.player} data-shown={shown} data-view={view}>
      {image && show.background && <img src={image} alt="" className={styles.background} />}

      <div className={styles.top} data-unread={unread !== null && unreadOnTop}>
        <button className={styles.close} onClick={() => setFullscreen(null)} aria-label="Close">
          <span className="material-icons">keyboard_arrow_down</span>
        </button>
        {showTime && time && <span className={`${styles.clock} tnum`}>{time.time}</span>}
        {notif && showPopup ? (
          <button className={styles.notif} onClick={() => setNotif(null)}>
            <span className="material-icons">chat</span>
            <span className={styles.notifText}>
              <b className={styles.notifTitle}>{notif.title}</b>
              <span className={styles.notifBody}>{notif.body}</span>
            </span>
          </button>
        ) : (
          <div className={styles.tabs}>
            {views.length > 1 && views.map(v => (
              <button
                key={v.id}
                className={styles.tab}
                data-active={v.id === view}
                onClick={() => setFullscreen(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        {unread && unreadOnTop && <UnreadPill unread={unread} leaving={unreadLeaving} />}
        {show.like && supports('like') && playerData && !isGame ? (
          <button
            className={styles.like}
            data-liked={playerData.track.liked === true}
            onClick={actions.toggleLike}
            aria-label={playerData.track.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
          >
            <span className="material-icons">
              {playerData.track.liked ? 'favorite' : 'favorite_border'}
            </span>
          </button>
        ) : (
          <span className={styles.spacer} />
        )}
      </div>

      {!playerData ? (
        <p className={styles.empty}>Nothing playing</p>
      ) : (
        <div className={styles.body}>
          {view === 'cover' && (
            <div className={styles.now} data-layout={layout} ref={nowRef}>
              <div className={styles.cover} style={coverSize}>
                {image ? <img src={image} alt="" /> : <span className="material-icons">music_note</span>}
              </div>
              <div className={styles.info} ref={infoRef}>
                <p className={styles.title}>{playerData.track.name}</p>
                {!isGame && show.artist && <p className={styles.artist}>{playerData.track.artists.join(', ')}</p>}
                {!isGame && showAlbum && <p className={styles.album}>{playerData.track.album}</p>}
                {/* a lone play button sits beside the bar instead of taking a row of its own */}
                {!isGame && (show.progress || (show.controls && !hasExtraButtons && canPlayPause)) && (
                  <div className={styles.progressRow}>
                    {show.controls && !hasExtraButtons && canPlayPause && playButton}
                    {show.progress && <Progress className={styles.progress} showTimes={show.times} timesBelow={timesBelow} />}
                  </div>
                )}
                {!isGame && show.controls && hasExtraButtons && (
                  <div className={styles.controls}>
                    {/* only offer what the current player can actually do */}
                    {showShuffle && (
                      <button
                        data-toggle={playerData.shuffle}
                        onClick={() => actions.shuffle(!playerData.shuffle)}
                        aria-label="Shuffle"
                      >
                        <span className="material-icons">shuffle</span>
                      </button>
                    )}
                    {showPrev && (
                      <button onClick={actions.skipBackward} aria-label="Previous">
                        <span className="material-icons">skip_previous</span>
                      </button>
                    )}
                    {playButton}
                    {showNext && (
                      <button onClick={actions.skipForward} aria-label="Next">
                        <span className="material-icons">skip_next</span>
                      </button>
                    )}
                    {showRepeat && (
                      <button
                        data-toggle={playerData.repeat !== 'off'}
                        onClick={() =>
                          actions.repeat(playerData.repeat === 'off' ? 'on' : playerData.repeat === 'on' ? 'one' : 'off')
                        }
                        aria-label="Repeat"
                      >
                        <span className="material-icons">{repeatIcon}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {view === 'lyrics' && (
            <div className={styles.lyrics}>
              <LyricsView size="large" />
            </div>
          )}

          {view === 'queue' && <Queue />}

          {view !== 'cover' && (
            <div className={styles.mini}>
              {image && <img src={image} alt="" />}
              <div className={styles.miniText}>
                <p className={styles.miniTitle}>{playerData.track.name}</p>
                <p className={styles.miniArtist}>{playerData.track.artists.join(', ')}</p>
              </div>
              <Progress showTimes={false} className={styles.miniProgress} />
              <button className={styles.miniPlay} onClick={actions.playPause} aria-label={playerData.isPlaying ? 'Pause' : 'Play'}>
                <span className="material-icons">{playerData.isPlaying ? 'pause' : 'play_arrow'}</span>
              </button>
            </div>
          )}
        </div>
      )}
      {unread && !unreadOnTop && (
        <div className={styles.bottom}>
          <UnreadPill unread={unread} leaving={unreadLeaving} />
        </div>
      )}
      <VolumeOverlay />
    </div>
  )
}

export default FullscreenPlayer
