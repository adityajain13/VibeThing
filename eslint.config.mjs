import react from 'eslint-plugin-react'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig([
  // the CarThing client has its own config; setup/ is Rust
  globalIgnores(['client/', 'setup/', 'dist/', 'out/']),
  tseslint.configs.recommended,
  react.configs.flat.recommended,
  react.configs.flat['jsx-runtime'],
  { settings: { react: { version: 'detect' } } }
])
