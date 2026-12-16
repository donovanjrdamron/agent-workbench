import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import { Editor } from './App'
import { installKeys } from './keys'

import { REVIEW } from './mode'

const root = createRoot(document.getElementById('root')!)
if (!REVIEW && new URLSearchParams(location.search).has('timeline')) {
  import('./timeline/Timeline').then(({ Timeline }) => root.render(<Timeline />))
} else {
  if (!REVIEW) installKeys()
  root.render(<Editor />)
}
