import MonitorTools from './monitor/MonitorTools'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router-dom'
import { queryClient } from '@/lib/queryClient'
import { router } from '@/routes'

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MonitorTools />
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
