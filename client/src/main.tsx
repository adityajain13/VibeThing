import { createRoot } from 'react-dom/client'

import { ConfigContextProvider } from '@/contexts/ConfigContext.tsx'
import { MediaContextProvider } from '@/contexts/MediaContext.tsx'
import { SleepContextProvider } from '@/contexts/SleepContext.tsx'
import { TopicsContextProvider } from '@/contexts/TopicsContext.tsx'
import { UIContextProvider } from '@/contexts/UIContext.tsx'

import App from '@/App.tsx'

import { connect } from '@/lib/link.ts'

import './index.css'
import '@fontsource-variable/manrope'
import '@fontsource/material-icons'

connect()

createRoot(document.getElementById('root')!).render(
  <ConfigContextProvider>
    <TopicsContextProvider>
      <UIContextProvider>
        <SleepContextProvider>
          <MediaContextProvider>
            <App />
          </MediaContextProvider>
        </SleepContextProvider>
      </UIContextProvider>
    </TopicsContextProvider>
  </ConfigContextProvider>
)
