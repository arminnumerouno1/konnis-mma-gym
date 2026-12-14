import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContactHandler } from './contact.mjs'
import { createCancelHandler } from './cancel.mjs'
import { createInviteMailHandler } from './invite-mail.mjs'
import { createOpeningMailHandler } from './opening-mail.mjs'
import { createSignupOpenMailHandler } from './signup-open-mail.mjs'
import { createMembershipHandler } from './membership.mjs'
import { createAdminHandler } from './admin.mjs'
import { createMemberStore } from './member-store.mjs'
import { createPhotoUploadHandler } from './photo-upload.mjs'
import { createWaitlistHandler } from './waitlist.mjs'
import { createPreregHandler } from './prereg.mjs'
import { createCheckinHandler } from './checkin.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dist = join(root, 'dist')
const dataDir = join(root, 'data')
const port = Number(process.env.PORT || 43177)
const handleWaitlist = createWaitlistHandler({ dataDir, env: process.env })
const handleMembership = createMembershipHandler({ dataDir, env: process.env })
const handleAdmin = createAdminHandler({ dataDir, env: process.env })
const memberStore = createMemberStore({ dataDir, env: process.env })
const handlePortrait = createPhotoUploadHandler({ env: process.env, store: memberStore })
const handleContact = createContactHandler({ dataDir, env: process.env })
const handleCancel = createCancelHandler({ dataDir, env: process.env })
const handlePrereg = createPreregHandler({ dataDir, env: process.env })
const handleInviteMail = createInviteMailHandler({ env: process.env })
const handleOpeningMail = createOpeningMailHandler({ env: process.env })
const handleSignupOpenMail = createSignupOpenMailHandler({ env: process.env })
const handleCheckin = createCheckinHandler({ dataDir, env: process.env })

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
}

function safeFile(urlPath) {
  const decoded = decodeURIComponent((urlPath.split('?')[0] || '/').replace(/\\/g, '/'))
  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\//, '')
  const absolute = resolve(dist, relativePath)
  const rel = relative(dist, absolute)
  if (rel.startsWith('..') || normalize(rel).startsWith('..')) return null
  return absolute
}

async function sendFile(res, file, status = 200) {
  let info
  try {
    info = await stat(file)
  } catch {
    return false
  }
  if (info.isDirectory()) {
    const index = join(file, 'index.html')
    return sendFile(res, index, status)
  }
  res.statusCode = status
  res.setHeader('content-type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream')
  res.setHeader('content-length', String(info.size))
  createReadStream(file).pipe(res)
  return true
}

/** Same public SPA paths as vercel.json rewrites — everything else is a real 404. */
const SPA_PATHS = new Set([
  '/',
  '/mitglied',
  '/mma-leipzig',
  '/kampfsport-leipzig',
  '/portrait',
  '/checkin',
  '/verwaltung',
  '/impressum',
  '/impressum/konrad',
  '/datenschutz',
  '/agb',
  '/widerruf',
  '/kuendigen',
  '/hausordnung',
  '/vertrag/6',
  '/vertrag/12',
  '/vertrag/24',
])

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  const path = url.split('?')[0]
  if (path === '/api/waitlist') {
    void handleWaitlist(req, res)
    return
  }
  if (path === '/api/mitglied') {
    void handleMembership(req, res)
    return
  }
  if (path === '/api/admin') {
    void handleAdmin(req, res)
    return
  }
  if (path === '/api/portrait') {
    void handlePortrait(req, res)
    return
  }
  if (path === '/api/voranmeldung') {
    void handlePrereg(req, res)
    return
  }
  if (path === '/api/kontakt') {
    void handleContact(req, res)
    return
  }
  if (path === '/api/kuendigen') {
    void handleCancel(req, res)
    return
  }
  if (path === '/api/invite-mail') {
    void handleInviteMail(req, res)
    return
  }
  if (path === '/api/opening-mail') {
    void handleOpeningMail(req, res)
    return
  }
  if (path === '/api/signup-open-mail') {
    void handleSignupOpenMail(req, res)
    return
  }
  if (path === '/api/checkin') {
    void handleCheckin(req, res)
    return
  }

  void (async () => {
    try {
      const query = url.includes('?') ? url.slice(url.indexOf('?')) : ''
      if (path.length > 1 && path.endsWith('/')) {
        res.statusCode = 301
        res.setHeader('location', `${path.replace(/\/+$/, '')}${query}`)
        res.end()
        return
      }
      const file = safeFile(url)
      if (file && (await sendFile(res, file))) return
      if (SPA_PATHS.has(path)) {
        const prerendered =
          path === '/' ? join(dist, 'index.html') : join(dist, path.slice(1), 'index.html')
        if (await sendFile(res, prerendered)) return
        if (await sendFile(res, join(dist, 'index.html'))) return
      }
      if (await sendFile(res, join(dist, '404.html'), 404)) return
      if (await sendFile(res, join(dist, 'index.html'), 404)) return
      res.statusCode = 404
      res.end('Not found')
    } catch {
      res.statusCode = 500
      res.end('Server error')
    }
  })()
})

server.listen(port, '127.0.0.1', () => {
  console.log(`KONNI MMA GYM at http://127.0.0.1:${port}`)
})
