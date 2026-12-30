import React from 'react'
import ReactDOM from 'react-dom/client'

import App from './app/App.js'

import './index.css'
import '@fontsource-variable/inter'
import '@fontsource/material-icons'

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement)

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
