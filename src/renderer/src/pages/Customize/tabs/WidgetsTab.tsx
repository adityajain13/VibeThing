import React, { useEffect, useRef, useState } from 'react'

import Switch from '@/ui/Switch.js'

import type { WeatherLocation } from '@/types/Config.js'

import Segmented from '../Segmented.js'
import styles from '../Customize.module.css'

interface CalendarSource {
  url: string
  name?: string
  color?: string
}

const CAL_COLORS = ['#4f8cff', '#ff7a59', '#2ec27e', '#c061cb', '#f5c211']

const VlcCard: React.FC = () => {
  const [enabled, setEnabled] = useState(false)
  const [port, setPort] = useState('8080')
  const [password, setPassword] = useState('')
  const [hasPassword, setHasPassword] = useState(false)
  const [status, setStatus] = useState<'ok' | 'auth' | 'offline' | 'testing' | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    window.api.getVlcSettings().then(s => {
      setEnabled(s.enabled)
      setPort(String(s.port))
      setHasPassword(s.hasPassword)
      setLoaded(true)
    })
  }, [])

  function save(patch: { enabled?: boolean; port?: string; password?: string }) {
    const next = {
      enabled: patch.enabled ?? enabled,
      port: Number(patch.port ?? port) || 8080
    }
    window.api.saveVlcSettings({
      ...next,
      ...(patch.password !== undefined ? { password: patch.password } : {})
    })
    if (patch.password !== undefined) setHasPassword(patch.password.length > 0)
  }

  async function test() {
    setStatus('testing')
    const res = await window.api.testVlc({
      port: Number(port) || 8080,
      ...(password ? { password } : {})
    })
    if (password) save({ password })
    setStatus(res)
  }

  if (!loaded) return null

  return (
    <section className={styles.card}>
      <div className={styles.field}>
        <h3>
          <span className="material-icons">smart_display</span>VLC
        </h3>
        <Switch
          value={enabled}
          onChange={v => {
            setEnabled(v)
            save({ enabled: v })
          }}
        />
      </div>
      <p className={styles.help}>
        Reads VLC directly, no plugin needed. While VLC is playing it takes over Now playing, with seek, volume, shuffle and
        repeat.
      </p>
      <div className={styles.dimmable} data-off={!enabled}>
        <ol className={styles.steps}>
          <li className={styles.helpStep}>
            In VLC: <b>Tools → Preferences</b>, then <b>Show settings: All</b> (bottom left).
          </li>
          <li className={styles.helpStep}>
            <b>Interface → Main interfaces</b>: tick <b>Web</b>.
          </li>
          <li className={styles.helpStep}>
            <b>Main interfaces → Lua</b>: set a <b>password</b> and enter it below. Save, then restart VLC.
          </li>
        </ol>
        <div className={styles.calRow}>
          <input
            type="text"
            className={styles.calName}
            value={port}
            placeholder="8080"
            onChange={e => setPort(e.target.value.replace(/\D/g, ''))}
            onBlur={() => save({ port })}
          />
          <input
            type="password"
            className={styles.grow}
            value={password}
            placeholder={hasPassword ? 'Password saved (type to change)' : 'VLC Lua password'}
            onChange={e => setPassword(e.target.value)}
            onBlur={() => password && save({ password })}
          />
          <button className={styles.ghostBtn} onClick={test} disabled={status === 'testing'}>
            <span className="material-icons">wifi_tethering</span>
            {status === 'testing' ? 'Testing…' : 'Test'}
          </button>
        </div>
        {status && status !== 'testing' && (
          <p className={status === 'ok' ? styles.okNote : styles.problem}>
            <span className="material-icons">{status === 'ok' ? 'check_circle' : 'error'}</span>
            {status === 'ok'
              ? 'Connected to VLC.'
              : status === 'auth'
                ? 'VLC answered, but the password is wrong.'
                : 'Couldn’t reach VLC. Is it open, with the Web interface on and restarted?'}
          </p>
        )}
      </div>
    </section>
  )
}

interface RecentToast {
  app: string
  source: string
  at: string
  matches: boolean
  title: string
  details: string
}

interface NotificationTest {
  ok: boolean
  error?: string
  recent?: RecentToast[]
}

function formatToastTime(at: string) {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

const NotificationsCard: React.FC = () => {
  const [filter, setFilter] = useState('')
  const [clears, setClears] = useState('windows')
  const [titles, setTitles] = useState(false)
  const [copied, setCopied] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [status, setStatus] = useState<NotificationTest | 'testing' | null>(null)
  const [sent, setSent] = useState<boolean | 'sending' | null>(null)

  useEffect(() => {
    window.api.getStorageValue('unreadClear').then(v => v === 'tap' && setClears('tap'))
    window.api.getStorageValue('notificationFilter').then(v => {
      setFilter(v === null || v === undefined ? 'messages.google.com' : String(v))
      setLoaded(true)
    })
  }, [])

  async function test() {
    setStatus('testing')
    const res = await window.api.testNotifications()
    setStatus(res)
  }

  /** Lets through everything from the website, or from the app when no website is named */
  async function allow(t: RecentToast) {
    const next = [filter.trim(), t.source || t.app.toLowerCase()].filter(Boolean).join(', ')
    setFilter(next)
    await window.api.setStorageValue('notificationFilter', next)
    setStatus(await window.api.testNotifications())
  }

  async function copyDetails(recent: RecentToast[]) {
    const text = recent.map(
      t => `${t.app} | ${t.source || 'no website'} | ${t.matches ? 'shown' : 'filtered out'}\n${t.details}`
    )
    await navigator.clipboard.writeText(text.join('\n\n'))
    setCopied(true)
  }

  async function sendTest() {
    setSent('sending')
    setSent(await window.api.sendTestNotification())
  }

  if (!loaded) return null

  return (
    <section className={styles.card}>
      <h3>
        <span className="material-icons">notifications</span>Notifications
      </h3>
      <p className={styles.help}>
        Shows who has unread messages, or each new message, at the top of the fullscreen player on the CarThing. Turn it on
        and choose which under Appearance → Fullscreen player. For Google Messages, keep messages.google.com open in Firefox
        with notifications allowed.
      </p>
      <div className={styles.field}>
        <label>Only show notifications containing (commas separate several)</label>
      </div>
      <div className={styles.calRow}>
        <input
          type="text"
          className={styles.grow}
          value={filter}
          placeholder="Leave empty for all notifications"
          onChange={e => setFilter(e.target.value)}
          onBlur={() => window.api.setStorageValue('notificationFilter', filter.trim())}
        />
        <button className={styles.ghostBtn} onClick={test} disabled={status === 'testing'}>
          <span className="material-icons">notifications_active</span>
          {status === 'testing' ? 'Testing…' : 'Test'}
        </button>
      </div>
      {status && status !== 'testing' && (
        <>
          <p className={status.ok ? styles.okNote : styles.problem}>
            <span className="material-icons">{status.ok ? 'check_circle' : 'error'}</span>
            {status.ok ? 'VibeThing can read your Windows notifications' : `Couldn’t read notifications: ${status.error}`}
          </p>
          {status.ok &&
            (status.recent && status.recent.length > 0 ? (
              <>
                <ul className={styles.recentList}>
                  {status.recent.map((t, i) => (
                    <li key={i} className={styles.recentRow}>
                      <span className={styles.recentTime}>{formatToastTime(t.at)}</span>
                      <span className={styles.recentApp}>{t.app}</span>
                      <span className={styles.recentSource}>
                        {t.source || 'No website named'}
                        {titles && <b> {t.title || '(no title)'}</b>}
                      </span>
                      {t.matches ? (
                        <span className={styles.recentWill}>Will show</span>
                      ) : (
                        <>
                          <span className={styles.recentSkip}>Filtered out</span>
                          <button className={styles.ghostBtn} title={`Show everything from ${t.source || t.app}`} onClick={() => allow(t)}>
                            Show these
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
                <div className={styles.calRow}>
                  <button className={styles.ghostBtn} onClick={() => setTitles(!titles)}>
                    <span className="material-icons">{titles ? 'visibility_off' : 'visibility'}</span>
                    {titles ? 'Hide titles' : 'Show titles'}
                  </button>
                  <button className={styles.ghostBtn} onClick={() => copyDetails(status.recent ?? [])}>
                    <span className="material-icons">content_copy</span>
                    {copied ? 'Copied' : 'Copy details'}
                  </button>
                </div>
                <p className={styles.help}>
                  Show titles to see which row is your text. Copied details hold only the app, the website and the layout,
                  never names or messages.
                </p>
              </>
            ) : (
              <p className={styles.help}>No recent notifications. Send yourself a message, then test again.</p>
            ))}
        </>
      )}
      <div className={styles.field}>
        <label>Unread names go away when</label>
        <Segmented
          value={clears}
          options={[
            { value: 'windows', label: 'Read or dismissed' },
            { value: 'tap', label: 'I tap them' }
          ]}
          onChange={v => {
            setClears(v)
            window.api.setStorageValue('unreadClear', v)
          }}
        />
      </div>
      <div className={styles.calRow}>
        <button className={styles.ghostBtn} onClick={sendTest} disabled={sent === 'sending'}>
          <span className="material-icons">send</span>
          Send test to CarThing
        </button>
      </div>
      {sent !== null && sent !== 'sending' && (
        <p className={sent ? styles.okNote : styles.warn}>
          <span className="material-icons">{sent ? 'check_circle' : 'info'}</span>
          {sent
            ? 'Sent to the CarThing. It should appear at the top of the fullscreen player.'
            : 'Turn on Notifications in the header first, and open the fullscreen player on the CarThing.'}
        </p>
      )}
    </section>
  )
}

const DEFAULT_GAME_IGNORE = 'Wallpaper Engine, Lossless Scaling, SteamVR, Steamworks Common Redistributables'

const GameCard: React.FC = () => {
  const [enabled, setEnabled] = useState(true)
  const [override, setOverride] = useState<'always' | 'idle'>('always')
  const [ignore, setIgnore] = useState(DEFAULT_GAME_IGNORE)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    Promise.all([
      window.api.getStorageValue('gameMode'),
      window.api.getStorageValue('gameOverride'),
      window.api.getStorageValue('gameIgnore')
    ]).then(([m, o, i]) => {
      setEnabled(m !== false)
      setOverride(o === 'idle' ? 'idle' : 'always')
      setIgnore(typeof i === 'string' ? i : DEFAULT_GAME_IGNORE)
      setLoaded(true)
    })
  }, [])

  if (!loaded) return null

  return (
    <section className={styles.card}>
      <h3>
        <span className="material-icons">sports_esports</span>Games
      </h3>
      <p className={styles.help}>
        While you’re playing a game, Now playing shows the game instead of your music. Steam games are found automatically,
        and so are other games Windows’ Game Bar recognises.
      </p>
      <div className={styles.field}>
        <label>Show the game you’re playing</label>
        <Switch
          value={enabled}
          onChange={v => {
            setEnabled(v)
            window.api.setStorageValue('gameMode', v)
          }}
        />
      </div>
      <div className={styles.dimmable} data-off={!enabled}>
        <div className={styles.field}>
          <label>When music is playing too</label>
          <Segmented<'always' | 'idle'>
            value={override}
            options={[
              { value: 'always', label: 'Show the game' },
              { value: 'idle', label: 'Show the music' }
            ]}
            onChange={v => {
              setOverride(v)
              window.api.setStorageValue('gameOverride', v)
            }}
          />
        </div>
        <div className={styles.field}>
          <label>
            Never show
            <small>Names or Steam app IDs, separated by commas</small>
          </label>
        </div>
        <input
          type="text"
          className={styles.grow}
          value={ignore}
          onChange={e => setIgnore(e.target.value)}
          onBlur={() => window.api.setStorageValue('gameIgnore', ignore.trim())}
        />
      </div>
    </section>
  )
}

const WidgetsTab: React.FC = () => {
  const [location, setLocation] = useState<WeatherLocation | null>(null)
  const [units, setUnits] = useState<'metric' | 'imperial'>('metric')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<WeatherLocation[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [calendars, setCalendars] = useState<CalendarSource[]>([])
  const [loaded, setLoaded] = useState(false)
  const calTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    Promise.all([
      window.api.getStorageValue('weatherLocation'),
      window.api.getStorageValue('weatherUnits'),
      window.api.getStorageValue('calendars')
    ]).then(([l, u, c]) => {
      setLocation((l as WeatherLocation) ?? null)
      setUnits(u === 'imperial' ? 'imperial' : 'metric')
      setCalendars(Array.isArray(c) ? (c as CalendarSource[]) : [])
      setLoaded(true)
    })
  }, [])

  async function search(e?: React.FormEvent) {
    e?.preventDefault()
    if (!query.trim()) return
    setSearching(true)
    const r = await window.api.geocodeLocation(query.trim()).catch(() => [])
    setResults(r)
    setSearching(false)
  }

  function pick(l: WeatherLocation) {
    setLocation(l)
    setResults(null)
    setQuery('')
    window.api.setStorageValue('weatherLocation', l)
  }

  function changeCalendars(next: CalendarSource[]) {
    setCalendars(next)
    // feeds are fetched on save, so don't hammer them while typing a URL
    clearTimeout(calTimer.current)
    calTimer.current = setTimeout(
      () =>
        window.api.setStorageValue(
          'calendars',
          next.filter(c => c.url.trim())
        ),
      800
    )
  }

  if (!loaded) return null

  return (
    <div className={styles.scrollTab}>
      <section className={styles.card}>
        <h3>
          <span className="material-icons">wb_sunny</span>Weather
        </h3>
        <p className={styles.help}>Forecasts come from Open-Meteo. No account needed.</p>
        <div className={styles.field}>
          <label>Location</label>
          <span className={location ? '' : styles.muted}>{location?.name ?? 'Not set'}</span>
        </div>
        <form className={styles.searchRow} onSubmit={search}>
          <input
            type="text"
            className={styles.grow}
            value={query}
            placeholder="Search a city, e.g. Mississauga"
            onChange={e => setQuery(e.target.value)}
          />
          <button type="submit" className={styles.primaryBtn} disabled={searching}>
            <span className="material-icons">search</span>
            {searching ? 'Searching…' : 'Search'}
          </button>
        </form>
        {results && (
          <ul className={styles.results}>
            {results.length === 0 ? (
              <li className={styles.muted}>No places found</li>
            ) : (
              results.map(r => (
                <li key={`${r.latitude},${r.longitude}`}>
                  <button onClick={() => pick(r)}>
                    <span className="material-icons">place</span>
                    {r.name}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
        <div className={styles.field}>
          <label>Units</label>
          <div className={styles.segmented}>
            {(['metric', 'imperial'] as const).map(u => (
              <button
                key={u}
                data-active={units === u}
                onClick={() => {
                  setUnits(u)
                  window.api.setStorageValue('weatherUnits', u)
                }}
              >
                {u === 'metric' ? '°C, km/h' : '°F, mph'}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.card}>
        <h3>
          <span className="material-icons">event</span>Calendars
        </h3>
        <p className={styles.help}>
          Paste a private ICS / iCal link. In Google Calendar: Settings → your calendar → “Secret address in iCal format”.
          Outlook: Settings → Shared calendars → Publish → ICS.
        </p>
        {calendars.map((c, i) => (
          <div key={i} className={styles.calRow}>
            <input
              type="color"
              className={styles.color}
              value={c.color ?? CAL_COLORS[i % CAL_COLORS.length]}
              onChange={e => changeCalendars(calendars.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))}
            />
            <input
              type="text"
              className={styles.calName}
              placeholder="Name"
              value={c.name ?? ''}
              onChange={e => changeCalendars(calendars.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <input
              type="text"
              className={styles.grow}
              placeholder="https://calendar.google.com/…/basic.ics"
              value={c.url}
              onChange={e => changeCalendars(calendars.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
            />
            <button className={styles.iconBtn} onClick={() => changeCalendars(calendars.filter((_, j) => j !== i))}>
              <span className="material-icons">close</span>
            </button>
          </div>
        ))}
        <button
          className={styles.ghostBtn}
          onClick={() =>
            changeCalendars([
              ...calendars,
              {
                url: '',
                name: '',
                color: CAL_COLORS[calendars.length % CAL_COLORS.length]
              }
            ])
          }
        >
          <span className="material-icons">add</span>Add calendar
        </button>
      </section>

      <VlcCard />

      <NotificationsCard />

      <GameCard />

      <section className={styles.card}>
        <h3>
          <span className="material-icons">memory</span>PC stats & mixer
        </h3>
        <p className={styles.help}>
          Nothing to set up. They only collect data while they’re on the screen you’re looking at on the CarThing. The mixer
          needs Windows; GPU load shows up when your graphics driver reports it.
        </p>
      </section>
    </div>
  )
}

export default WidgetsTab
