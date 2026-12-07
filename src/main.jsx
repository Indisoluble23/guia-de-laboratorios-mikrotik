import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Estilos de la plantilla de Vite desactivados: chocan con Tailwind en la vista previa
// import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
