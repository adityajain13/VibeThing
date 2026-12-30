import React, { useContext, useEffect, useRef, useState } from 'react'

import { DevModeContext } from '@/contexts/DevModeContext.js'
import { ModalContext } from '@/contexts/ModalContext.js'

import Loader from '@/components/Loader/Loader.js'
import Switch from '@/components/Switch/Switch.js'
import { useUpdateState, type UpdateState } from '@/hooks/useUpdateState.js'

import styles from './Settings.module.css'

import icon from '@/assets/icon.png'
import iconNightly from '@/assets/icon-nightly.png'
import adij13 from '@/assets/adij13.png'
import { useNavigate } from 'react-router-dom'
import { ChannelContext } from '@/contexts/ChannelContext.js'

enum Tab {
  General,
  Startup,
  Advanced,
  Logs,
  About
}

const Settings: React.FC = () => {
  const { openModals, setModalOpen } = useContext(ModalContext)
  const { devMode } = useContext(DevModeContext)

  const [currentTab, setCurrentTab] = useState<Tab>(Tab.General)

  function onClickBackground(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget) setModalOpen('settings', false)
  }

  useEffect(() => {
    if (!openModals.includes('settings') && currentTab !== Tab.General) {
      setTimeout(() => setCurrentTab(Tab.General), 200)
    }
  }, [openModals.includes('settings'), currentTab])

  useEffect(() => {
    if (!devMode && currentTab === Tab.Advanced) setCurrentTab(Tab.General)
  })

  return (
    <div
      className={styles.settings}
      data-open={openModals.includes('settings')}
      onClick={onClickBackground}
    >
      <div className={styles.box}>
        <h2>
          Settings
          <button onClick={() => setModalOpen('settings', false)}>
            <span className="material-icons">close</span>
          </button>
        </h2>
        <div className={styles.content}>
          <div className={styles.tabs}>
            <button
              onClick={() => setCurrentTab(Tab.General)}
              data-active={currentTab === Tab.General}
            >
              <span className="material-icons">settings</span>
              General
            </button>
            <button
              onClick={() => setCurrentTab(Tab.Startup)}
              data-active={currentTab === Tab.Startup}
            >
              <span className="material-icons">security</span>
              Startup
            </button>
            {devMode ? (
              <>
                <button
                  onClick={() => setCurrentTab(Tab.Advanced)}
                  data-active={currentTab === Tab.Advanced}
                >
                  <span className="material-icons">code</span>
                  Advanced
                </button>
                <button
                  onClick={() => setCurrentTab(Tab.Logs)}
                  data-active={currentTab === Tab.Logs}
                >
                  <span className="material-icons">description</span>
                  Logs
                </button>
              </>
            ) : null}
            <button
              onClick={() => setCurrentTab(Tab.About)}
              data-active={currentTab === Tab.About}
            >
              <span className="material-icons">info</span>
              About
            </button>
          </div>
          <div className={styles.tab}>
            {currentTab === Tab.General ? (
              <GeneralTab />
            ) : currentTab === Tab.Startup ? (
              <StartupTab />
            ) : currentTab === Tab.Advanced ? (
              <AdvancedTab />
            ) : currentTab === Tab.Logs ? (
              <LogsTab />
            ) : currentTab === Tab.About ? (
              <AboutTab />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

const ToggleSetting: React.FC<{
  label: string
  description?: string
  defaultValue?: boolean
  value?: boolean
  onChange: (value: boolean) => void
}> = ({ label, description, defaultValue, value, onChange }) => {
  return (
    <div className={styles.toggleSetting}>
      <div className={styles.text}>
        <p className={styles.label}>{label}</p>
        <p className={styles.description}>{description}</p>
      </div>
      <Switch
        defaultValue={defaultValue}
        value={value}
        onChange={onChange}
      />
    </div>
  )
}

const ButtonSetting: React.FC<{
  label: string
  description?: string
  onClick: () => void
}> = ({ label, description, onClick }) => {
  return (
    <div className={styles.buttonSetting}>
      <div className={styles.text}>
        <p className={styles.label}>{label}</p>
        <p className={styles.description}>{description}</p>
      </div>
      <button onClick={onClick}>
        <span className="material-icons">arrow_forward</span>
      </button>
    </div>
  )
}

const SelectSetting: React.FC<{
  label: string
  description?: string
  defaultValue?: string | number
  value?: string | number
  options: { value: string | number; label: string }[]
  onChange: (value: string | number) => void
}> = ({ label, description, defaultValue, value, options, onChange }) => {
  return (
    <div className={styles.selectSetting}>
      <div className={styles.text}>
        <p className={styles.label}>{label}</p>
        <p className={styles.description}>{description}</p>
      </div>
      <select
        defaultValue={defaultValue}
        value={value}
        onChange={e => onChange(e.target.value)}
      >
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

const InputSubmitSetting: React.FC<{
  label: string
  description?: string
  disabled?: boolean
  defaultValue?: string
  placeholder?: string
  regex?: RegExp
  onSubmit: (value: string) => void
  clearOnSubmit?: boolean
  submitLabel: string
}> = ({
  label,
  description,
  disabled,
  defaultValue,
  placeholder,
  regex,
  onSubmit,
  clearOnSubmit,
  submitLabel
}) => {
  const [value, setValue] = useState(defaultValue ?? '')

  function submit() {
    if (disabled) return
    onSubmit(value.trim())
    if (clearOnSubmit) setValue('')
  }

  return (
    <div className={styles.inputWithSubmitSetting}>
      <div className={styles.title}>
        <p>{label}</p>
        <p className={styles.description}>{description}</p>
      </div>
      <div className={styles.form}>
        <input
          type="text"
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          onKeyDown={e => {
            const controlKeys = [
              'Backspace',
              'ArrowUp',
              'ArrowDown',
              'ArrowLeft',
              'ArrowRight',
              'Delete'
            ]

            if (
              regex &&
              !regex.test(e.key) &&
              !controlKeys.includes(e.key)
            )
              e.preventDefault()
            else if (e.key === 'Enter') submit()
          }}
          onChange={e => setValue(e.target.value)}
        />
        <button data-type="primary" disabled={disabled} onClick={submit}>
          {submitLabel}
        </button>
      </div>
    </div>
  )
}

const GeneralTab: React.FC = () => {
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState(false)

  const settings = useRef<{
    installAutomatically?: boolean
  }>({})

  useEffect(() => {
    async function loadSettings() {
      settings.current = {
        installAutomatically:
          (await window.api.getStorageValue('installAutomatically')) ===
          true
      }
      setLoaded(true)
    }

    loadSettings()
  }, [])

  return (
    loaded && (
      <div className={styles.settingsTab}>
        <ToggleSetting
          label="Install Automatically"
          description="Automatically installs the web app to the CarThing when it is connected."
          defaultValue={settings.current.installAutomatically ?? false}
          onChange={value =>
            window.api.setStorageValue('installAutomatically', value)
          }
        />
        <ButtonSetting
          label="Playback Setup"
          description="Run the playback setup again to change how playback is handled."
          onClick={() => navigate('/setup?step=3')}
        />
        <UpdateSetting />
        <BackupSetting />
        <div className={styles.buttonSetting}>
          <div className={styles.text}>
            <p className={styles.label}>Quit VibeThing</p>
            <p className={styles.description}>
              Fully exit instead of staying in the tray. The CarThing loses its
              connection until you open VibeThing again.
            </p>
          </div>
          <button onClick={() => window.api.quitApp()}>
            <span className="material-icons">power_settings_new</span>
          </button>
        </div>
      </div>
    )
  )
}

function updateMessage(s: UpdateState, currentVersion: string | null): string {
  switch (s.status) {
    case 'checking':
      return 'Checking for updates...'
    case 'current':
      return currentVersion
        ? `You have the latest version (${currentVersion})`
        : 'You have the latest version'
    case 'downloading':
      return `Downloading ${s.version} (${s.percent ?? 0}%)`
    case 'ready':
      return `Version ${s.version} is ready. Restart to finish.`
    case 'available':
      return `Version ${s.version} is available`
    case 'error':
      return `Could not check for updates: ${s.error ?? 'unknown error'}`
    default:
      return ''
  }
}

/** An installed copy downloads and installs updates itself; a portable copy only says where to get them */
const UpdateSetting: React.FC = () => {
  const update = useUpdateState()
  const [autoUpdate, setAutoUpdate] = useState<boolean | null>(null)
  const [currentVersion, setCurrentVersion] = useState<string | null>(null)

  useEffect(() => {
    // on by default: only an explicit false turns automatic checks off
    window.api.getStorageValue('autoUpdate').then(value => setAutoUpdate(value !== false))
    window.api.getVersion().then(setCurrentVersion)
  }, [])

  if (!update || autoUpdate === null) return null

  const busy = update.status === 'checking' || update.status === 'downloading'
  const ready = update.status === 'ready'
  const available = update.status === 'available'
  const message = updateMessage(update, currentVersion)

  return (
    <div className={styles.updates}>
      <p className={styles.groupTitle}>Updates</p>
      <ToggleSetting
        label={update.canInstall ? 'Install updates automatically' : 'Check for updates automatically'}
        description={
          update.canInstall
            ? 'Downloads new versions in the background and installs them when VibeThing restarts.'
            : 'Checks for new versions in the background and tells you when one is available.'
        }
        defaultValue={autoUpdate}
        onChange={value => window.api.setStorageValue('autoUpdate', value)}
      />
      <div className={styles.updateRow} data-type={update.status === 'error' ? 'error' : undefined}>
        <p className={styles.updateMessage}>{message}</p>
        <div className={styles.updateActions}>
          <button disabled={busy || ready} onClick={() => window.api.checkUpdate()}>
            <span className="material-icons">refresh</span>
            Check for updates
          </button>
          {ready && (
            <button data-type="primary" onClick={() => window.api.installUpdate()}>
              <span className="material-icons">restart_alt</span>
              Restart now
            </button>
          )}
          {available && (
            <button data-type="primary" onClick={() => window.api.openUpdatePage()}>
              <span className="material-icons">open_in_new</span>
              Get it
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const BackupSetting: React.FC = () => {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  async function run(kind: 'export' | 'import') {
    setBusy(true)
    setStatus(null)
    const res =
      kind === 'export'
        ? await window.api.exportSettings()
        : await window.api.importSettings()
    setBusy(false)
    if (!res.ok) {
      if (!res.canceled)
        setStatus({ type: 'error', message: res.error ?? 'Something went wrong.' })
      return
    }
    setStatus({
      type: 'success',
      message:
        kind === 'export'
          ? `Saved ${res.count} settings to ${'path' in res ? res.path : 'file'}`
          : `Imported ${res.count} settings and sent them to your CarThing.`
    })
  }

  return (
    <div className={styles.screensaverSettings}>
      <div className={styles.header}>
        <div className={styles.text}>
          <p className={styles.label}>Back up settings</p>
          <p className={styles.description}>
            Screens, buttons, macros, appearance, app shortcuts, weather,
            calendars and the screensaver image. Your Spotify login isn’t
            included.
          </p>
        </div>
      </div>
      <div className={styles.actions}>
        <button disabled={busy} onClick={() => run('export')} style={{ gap: 6, alignItems: 'center' }}>
          <span className="material-icons">file_download</span>
          Export
        </button>
        <button disabled={busy} onClick={() => run('import')} style={{ gap: 6, alignItems: 'center' }}>
          <span className="material-icons">file_upload</span>
          Import
        </button>
      </div>
      {status && (
        <div className={styles.status} data-type={status.type}>
          <span className="material-icons">
            {status.type === 'success' ? 'check_circle' : 'error'}
          </span>
          {status.message}
        </div>
      )}
    </div>
  )
}

/** Device patches (developer mode); the CarThing's everyday settings live in Customize > Device */
const PatchesSection: React.FC = () => {
  const [patches, setPatches] = useState<
    | { name: string; description: string; installed: boolean }[]
    | false
    | null
  >(null)

  async function loadPatches() {
    setPatches(null)
    setPatches(await window.api.getPatches())
  }

  async function applyPatch(patchName: string) {
    await window.api.applyPatch(patchName)
    loadPatches()
  }

  useEffect(() => {
    loadPatches()
  }, [])

  useEffect(() => {
    const removeListener = window.api.on('carThingState', async s => {
      if (patches && s !== 'ready') setPatches(false)
      else if (!patches && s === 'ready') loadPatches()
    })
    return () => removeListener()
  })

  if (patches === null) return null

  return (
    <div className={styles.patches}>
      <h2>Patches</h2>
      {patches ? (
        patches.map(patch => (
          <Patch key={patch.name} {...patch} onApply={() => applyPatch(patch.name)} />
        ))
      ) : (
        <div className={styles.status}>
          <span className="material-icons">info_outline</span>
          Please connect your CarThing to see and install patches!
        </div>
      )}
    </div>
  )
}

const Patch: React.FC<{
  name: string
  description: string
  installed: boolean
  onApply: () => void
}> = ({ name, description, installed, onApply }) => {
  const [applying, setApplying] = useState(false)

  return (
    <div className={styles.patch}>
      <div className={styles.info}>
        <h3>{name}</h3>
        <p>{description}</p>
      </div>
      {applying ? (
        <Loader />
      ) : installed ? (
        <span className="material-icons">check</span>
      ) : (
        <button
          onClick={() => {
            setApplying(true)
            onApply()
          }}
        >
          <span className="material-icons">get_app</span>
        </button>
      )}
    </div>
  )
}

const StartupTab: React.FC = () => {
  const [loaded, setLoaded] = useState(false)
  const settings = useRef<{
    launchOnStartup?: boolean
    launchMinimized?: boolean
    installOnStartup?: boolean
  }>({})

  useEffect(() => {
    async function loadSettings() {
      settings.current = {
        launchOnStartup:
          (await window.api.getStorageValue('launchOnStartup')) === true,
        launchMinimized:
          (await window.api.getStorageValue('launchMinimized')) === true
      }
      setLoaded(true)
    }

    loadSettings()
  }, [])

  return (
    loaded && (
      <div className={styles.settingsTab}>
        <ToggleSetting
          label="Launch on startup"
          description="Starts the app when you log in. This will also start the server."
          defaultValue={settings.current.launchOnStartup ?? false}
          onChange={value =>
            window.api.setStorageValue('launchOnStartup', value)
          }
        />
        <ToggleSetting
          label="Launch minimized"
          description="Starts the app minimized in the system tray."
          defaultValue={settings.current.launchMinimized ?? false}
          onChange={value =>
            window.api.setStorageValue('launchMinimized', value)
          }
        />
      </div>
    )
  )
}

const AdvancedTab: React.FC = () => {
  const { setDevMode } = useContext(DevModeContext)
  const [loaded, setLoaded] = useState(false)
  const settings = useRef<{
    disableSocketAuth?: boolean
    logLevel?: number
    port?: number | null
  }>({})

  useEffect(() => {
    async function loadSettings() {
      settings.current = {
        disableSocketAuth:
          (await window.api.getStorageValue('disableSocketAuth')) === true,
        logLevel: ((await window.api.getStorageValue('logLevel')) ||
          1) as number,
        port: ((await window.api.getStorageValue('port')) || null) as
          | number
          | null
      }

      setLoaded(true)
    }

    loadSettings()
  }, [])

  const [portNotice, setPortNotice] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  async function changePort(newPort: number | null) {
    setPortNotice(null)

    if (newPort === settings.current.port) return

    if (newPort === null) {
      await window.api.setStorageValue('port', null)
      settings.current.port = null
    } else {
      if (isNaN(newPort) || newPort < 1024 || newPort > 65535)
        return setPortNotice({
          type: 'error',
          message: 'Port is not valid (must be between 1024 and 65535)'
        })

      if (!(await window.api.isPortOpen(newPort)))
        return setPortNotice({
          type: 'error',
          message: 'The port is unavailable, choose another one'
        })

      await window.api.setStorageValue('port', newPort)
      settings.current.port = newPort
    }

    setPortNotice({
      type: 'success',
      message: 'Port changed and server restarted!'
    })
  }

  useEffect(() => {
    if (portNotice) {
      const timeout = setTimeout(() => setPortNotice(null), 5000)

      return () => clearTimeout(timeout)
    }

    return
  }, [portNotice])

  return (
    loaded && (
      <div className={styles.settingsTab}>
        <ToggleSetting
          label="Developer Mode"
          description="Enables some options for development purposes."
          defaultValue={true}
          onChange={() => setDevMode(false)}
        />
        <SelectSetting
          label="Log Level"
          description="Useful for debugging purposes."
          defaultValue={settings.current.logLevel}
          options={[
            { value: 0, label: 'Debug' },
            { value: 1, label: 'Info' },
            { value: 2, label: 'Warn' },
            { value: 3, label: 'Error' }
          ]}
          onChange={value =>
            window.api.setStorageValue(
              'logLevel',
              parseInt(value as string)
            )
          }
        />
        <ToggleSetting
          label="Disable WebSocket Authentication"
          description="Allows connections to the WebSocket server without authentication."
          defaultValue={settings.current.disableSocketAuth ?? false}
          onChange={value =>
            window.api.setStorageValue('disableSocketAuth', value)
          }
        />
        <div className={styles.customPort}>
          <InputSubmitSetting
            label="Server Port"
            description="The port the server listens on. Leave empty to use a random available port."
            defaultValue={settings.current.port?.toString()}
            placeholder="1337"
            regex={/[\d]/}
            onSubmit={async value => {
              const port = parseInt(value)
              changePort(isNaN(port) ? null : port)
            }}
            submitLabel="Change"
          />
          {portNotice && (
            <p className={styles.notice} data-type={portNotice.type}>
              <span className="material-icons">
                {portNotice.type === 'success' ? 'check_circle' : 'error'}
              </span>
              {portNotice.message}
            </p>
          )}
        </div>
        <PatchesSection />
      </div>
    )
  )
}

const LogsTab: React.FC = () => {
  const logsRef = useRef<HTMLDivElement>(null)
  const [logs, setLogs] = useState<string[]>([])

  const [loaded, setLoaded] = useState(false)
  const settings = useRef<{
    logLevel?: number
  }>({})

  useEffect(() => {
    async function loadSettings() {
      settings.current = {
        logLevel: ((await window.api.getStorageValue('logLevel')) ||
          1) as number
      }
      setLoaded(true)
    }

    loadSettings()
  }, [])

  useEffect(() => {
    const updateLogs = async () => setLogs(await window.api.getLogs())

    const interval = setInterval(() => {
      updateLogs()
    }, 500)

    updateLogs()

    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (logsRef.current) {
      logsRef.current.scroll({
        top: logsRef.current.scrollHeight,
        behavior: 'smooth'
      })
    }
  }, [logsRef.current])

  useEffect(() => {
    if (logsRef.current) {
      const currentScroll =
        logsRef.current.scrollHeight - logsRef.current.clientHeight

      if (currentScroll <= logsRef.current.scrollTop + 200) {
        logsRef.current.scroll({
          top: logsRef.current.scrollHeight,
          behavior: 'smooth'
        })
      }
    }
  }, [logs])

  return loaded ? (
    <div className={styles.logsTab}>
      <div className={styles.logs} ref={logsRef}>
        {logs.map((log, i) => (
          <p key={i} className={styles.log}>
            {log}
          </p>
        ))}
      </div>
      <div className={styles.controls}>
        <div className={styles.level}>
          <p>Log level</p>
          <select
            defaultValue={settings.current.logLevel}
            onChange={e =>
              window.api.setStorageValue(
                'logLevel',
                parseInt(e.target.value as string)
              )
            }
          >
            <option value="0">Debug</option>
            <option value="1">Info</option>
            <option value="2">Warn</option>
            <option value="3">Error</option>
          </select>
        </div>
        <div className={styles.buttons}>
          <button
            onClick={() => window.api.clearLogs().then(() => setLogs([]))}
            className={styles.clear}
          >
            <span className="material-icons">delete_forever</span>
          </button>
          <button
            onClick={() => window.api.downloadLogs()}
            className={styles.download}
          >
            <span className="material-icons">download</span>
          </button>
        </div>
      </div>
    </div>
  ) : null
}

const AboutTab: React.FC = () => {
  const { devMode, setDevMode } = useContext(DevModeContext)
  const { channel } = useContext(ChannelContext)

  const [version, setVersion] = useState<string | null>(null)
  const [timesClicked, setTimesClicked] = useState(0)

  useEffect(() => {
    window.api.getVersion().then(setVersion)
  }, [])

  useEffect(() => {
    if (timesClicked <= 0) return

    if (devMode) return

    if (timesClicked >= 5) setDevMode(true)
  }, [timesClicked])

  return (
    <div className={styles.aboutTab}>
      <div className={styles.app}>
        <img src={channel === 'nightly' ? iconNightly : icon} alt="" />
        <div className={styles.info}>
          <h2>VibeThing{channel === 'nightly' ? ' Nightly' : ''}</h2>
          <p
            onClick={() => setTimesClicked(t => (t += 1))}
            className={styles.version}
          >
            Version {version}
          </p>
          <p className={styles.version}>Based on GlanceThing by BluDood</p>
        </div>
      </div>
      <h2>Credits</h2>
      <div className={styles.credit}>
        <img src={adij13} alt="" />
        <div className={styles.info}>
          <span className={styles.creditName}>AdiJ13</span>
          <p>Creator of VibeThing, based on GlanceThing</p>
        </div>
      </div>
      <div className={styles.credit}>
        <img src="https://api.bludood.com/avatar?size=48" alt="" />
        <div className={styles.info}>
          <a href="https://bludood.com" target="_blank" rel="noreferrer">
            BluDood
          </a>
          <p>GlanceThing Developer</p>
        </div>
      </div>
      <div className={styles.credit}>
        <img
          src="https://avatars.githubusercontent.com/u/131838720?size=48"
          alt=""
        />
        <div className={styles.info}>
          <a
            href="https://github.com/ItsRiprod"
            target="_blank"
            rel="noreferrer"
          >
            ItsRiprod
          </a>
          <p>Developer of DeskThing, heavily inspired this project</p>
        </div>
      </div>
    </div>
  )
}

export default Settings
