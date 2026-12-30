import { useContext, useEffect } from 'react'

import { UIContext } from '@/contexts/UIContext.tsx'

import { send } from '@/lib/link.ts'

import { timer } from '@/lib/timerStore.ts'

/** When the timer finishes, wherever you are: toast here, notification on the PC */
const TimerAlerts: React.FC = () => {
  const { toast } = useContext(UIContext)

  useEffect(
    () =>
      timer.onDone(() => {
        toast('timer', "Time's up")
        send('timer', timer.get().setMs, 'done')
      }),
    [toast]
  )

  return null
}

export default TimerAlerts
