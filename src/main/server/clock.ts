import moment from 'moment'

import * as store from '../core/store.js'
import { broadcast } from './clients.js'

/** The time and date as the CarThing shows them, using the user's formats */
export function formatNow(d = new Date()): { time: string; date: string } {
  const timeFormat = store.get<string>('timeFormat') || 'HH:mm'
  const dateFormat = store.get<string>('dateFormat') || 'ddd, D MMM'
  return {
    time: moment(d).format(timeFormat),
    date: moment(d).format(dateFormat)
  }
}

/** Pushes 'time' at each minute change. Returns the stop function. */
export function startClock(): () => void {
  let timer: NodeJS.Timeout | null = null
  let stopped = false

  const schedule = () => {
    if (stopped) return
    // a few ms past the minute, so the new minute is already current when it fires
    const wait = 60000 - (Date.now() % 60000) + 20
    timer = setTimeout(tick, wait)
  }
  const tick = () => {
    broadcast('time', formatNow())
    schedule()
  }

  schedule()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    timer = null
  }
}
