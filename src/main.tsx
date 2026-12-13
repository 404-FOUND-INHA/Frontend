import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@radix-ui/colors/slate.css'
import '@radix-ui/colors/blue.css'
import '@radix-ui/colors/teal.css'
import '@radix-ui/colors/amber.css'
import '@radix-ui/colors/red.css'
import '@/styles/global.css'
import '@/styles/pages'
import App from './App.tsx'
import './monitor/frame.css'
import './monitor/records.css'
import './monitor/distribution.css'
import './monitor/dashboard.css'
import './monitor/scan.css'
import './monitor/shelf.css'
import './monitor/catalog.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
