// The portable app reads its built assets here. The one-file companion bundles
// the same allowlisted assets into the script at build time.
import { readFile } from 'node:fs/promises'
import packageInfo from '../package.json' with { type: 'json' }

export const standalone = false
export const website = packageInfo.homepage
export const asset = (name) => readFile(new URL('../dist/' + name, import.meta.url))
