import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { BUSINESS_OS_HOME_URL } from '../src/utils/oauthLoginNavigation.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
const server = await createServer({
  root,
  configFile: false,
  plugins: [react()],
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
})

try {
  const { default: Login } = await server.ssrLoadModule('/src/pages/Login.jsx')
  const oauthSearch = '?' + new URLSearchParams({
    returnTo: '/api/oauth/authorize?client_id=business-os&response_type=code',
  })

  function render({ native = false, androidBrowser = false, search = '' } = {}) {
    const navigator = { userAgent: androidBrowser || native ? 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile Safari/537.36' : 'Mozilla/5.0 Chrome/130.0 Safari/537.36' }
    const window = { navigator, location: new URL('/login' + search, 'https://propulsetechnologies.online') }
    if (native) window.ProPulseAndroid = { postMessage() {} }
    Object.defineProperty(globalThis, 'window', { configurable: true, value: window })
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator })
    return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/login' + search] }, createElement(Login)))
  }

  for (const androidBrowser of [false, true]) {
    for (const search of ['', oauthSearch]) {
      const html = render({ androidBrowser, search })
      const expectedHome = search ? BUSINESS_OS_HOME_URL : '/'
      assert.ok(html.includes(`class="login-topbar-brand" href="${expectedHome}"`), 'Website branding must remain linked to the correct home')
      assert.ok(html.includes(`class="login-back-home" href="${expectedHome}"`), 'Website back-home navigation must remain available')
      assert.ok(html.includes(search ? 'Back to Business OS' : 'Back to Home'), 'Website home navigation must retain its destination label')
    }
  }

  for (const search of ['', oauthSearch]) {
    const html = render({ native: true, search })
    assert.match(html, /<div class="login-topbar-brand">/, 'Android login must show noninteractive branding')
    assert.doesNotMatch(html, /<a\b[^>]*class="login-topbar-brand"/, 'Android branding must not be a home link')
    assert.doesNotMatch(html, /login-back-home|Back to Home|Back to Business OS/, 'Android login must not expose a back-home control')
    assert.doesNotMatch(html, /<a\b[^>]*href="(?:\/|https:\/\/sghomesinterior\.in\/)"/, 'Android login must not contain another home exit')
    assert.match(html, /<strong>ProPulse<\/strong>/, 'Android login must retain the brand')
    assert.match(html, /href="\/forgot-password"/, 'Password recovery must remain accessible')
    assert.match(html, /href="\/signup"/, 'Account creation must remain accessible')
    assert.match(html, /id="propulse-login-email"/, 'Email sign-in must remain available')
    assert.match(html, /class="google-button-wrap"/, 'Google sign-in must remain available')
  }

  console.log('PASS login navigation: desktop website, Android browser, OAuth return, and installed Android app')
} finally {
  await server.close()
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
  else delete globalThis.window
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  else delete globalThis.navigator
}
