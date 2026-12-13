// Builds CVI-Tasks-Presentation.html from src.html with the logo embedded.
// Run from the project folder: node docs/presentation/build.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const logo = 'data:image/png;base64,' + readFileSync('src/assets/logo.png').toString('base64')
const html = readFileSync('docs/presentation/src.html', 'utf8').split('{{LOGO}}').join(logo)
writeFileSync('docs/presentation/CVI-Tasks-Presentation.html', html)
console.log('built', Math.round(html.length / 1024), 'KB')
