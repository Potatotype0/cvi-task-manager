import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { installWay } from '@/features/pwa/installGuide'
import { screenVars } from '@/lib/viewport'

const phone = { standalone: false, ios: false, android: true, canAsk: true }

describe('installing the app', () => {
  it('Android: the button opens the phone\'s own install question', () => {
    expect(installWay(phone)).toBe('ask')
  })
  it('Android browsers that do not offer it get the steps', () => {
    expect(installWay({ ...phone, canAsk: false })).toBe('android')
  })
  it('iPhone never offers it to a site: always the steps', () => {
    expect(installWay({ ...phone, ios: true, android: false, canAsk: false })).toBe('ios')
  })
  it('nothing to offer inside the installed app, or on a computer', () => {
    expect(installWay({ ...phone, standalone: true })).toBeNull()
    expect(installWay({ standalone: false, ios: false, android: false, canAsk: true })).toBeNull()
  })
  it('the app description has what Android asks for before it installs', () => {
    const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
    expect(m).toMatchObject({ display: 'standalone', start_url: './' })
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    expect(readFileSync('public/sw.js', 'utf8')).toContain("addEventListener('fetch'")
  })
})

describe('the part of the screen left free', () => {
  it('keyboard open: windows end above it, with no gap for the home bar', () => {
    expect(screenVars({ inner: 852, height: 516, top: 0 })).toEqual({ '--vvh': '516px', '--vvt': '0px', '--kb': '336px', '--sab': '0px' })
  })
  it('keyboard open and the page pushed up: windows follow what is seen', () => {
    expect(screenVars({ inner: 852, height: 516, top: 100 })).toMatchObject({ '--vvt': '100px', '--kb': '236px', '--sab': '0px' })
  })
  it('keyboard closed: iPhone can leave a small offset behind, which must not push windows down', () => {
    expect(screenVars({ inner: 852, height: 852, top: 24 })).toEqual({ '--vvh': '852px', '--vvt': '0px', '--kb': '0px', '--sab': null })
  })
})
