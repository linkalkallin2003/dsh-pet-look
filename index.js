/**
 * Host half of dsh-pet-look: a timer that peeks at the active screen and asks
 * dsh-pet to comment, plus the tiny HTTP surface the settings page reads and
 * writes. The pet itself is untouched: comments go through its own /chat route,
 * so persona, bubbles, memory and display rules all stay dsh-pet's business.
 */
import { execFile } from 'node:child_process'
import { appendFile, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

// llm / agentDefaultModel 是极简通道要用的核心服务，必须声明在 inject 里，
// 否则 DSH 的严格 getter 一读就抛（"cannot get property llm without inject"）。
export const inject = ['webServer', 'llm', 'agentDefaultModel']

const ROUTE = '/dsh-pet-look'
const PET_SEGMENT = '/dsh-pet-7340'
const TICK_MS = 30_000
const CHAT_TIMEOUT_MS = 150_000
const MAX_BODY_BYTES = 64 * 1024
const MAX_PROMPT_CHARS = 2000

// 右键菜单入口：挂进 dsh-pet 自己的第三方菜单表（/menu/item），不碰它任何文件。
// label 受 dsh-pet 限制（1–32 字），owner 也有限长——两者都远在限内。
const MENU_OWNER = 'dsh-pet-look'
const MENU_LABEL = '看看我在干嘛'
const MENU_WAIT_MS = 10_000
const MENU_RETRY_MS = 5000
const MENU_TIMEOUT_MS = 10_000

const DEFAULT_PROMPT =
  '（你偷偷瞄了一眼我的屏幕：前台应用是 {app}，窗口标题是「{title}」，现在是 {time}）请用一句话（40 字以内）评论我正在干什么：用你平时那种口吻吐槽或感叹一句，不要提问，不要复述窗口标题。'

// 极简通道的 system：只说身份与口吻，不带表情包清单、不带动作清单、不带历史。
const DEFAULT_PERSONA =
  '你是住在主人电脑桌面上的桌宠，说话口语化、像熟人随口一句，偶尔吐槽但不出恶言。只回一句话，不解释、不提问、不列点、不复述窗口标题。'

// 极简通道的 user 提示：能省就省，控制在几十字，够模型定位情境即可。
const DEFAULT_MINIMAL_PROMPT = '前台是 {app}，窗口标题「{title}」，现在是 {time}。一句话评论我在干嘛，30 字以内。'

const DEFAULTS = Object.freeze({
  enabled: true,
  petId: 'main',
  intervalMinutes: 10,
  // 截图时机：never 从不发图、manual 只有手动触发才发（默认，最省）、always 每次都发
  captureMode: 'manual',
  maxWidth: 1280,
  jpegQuality: 70,
  // 活跃时段：只约束自动轮次，手动随时可用。start === end 视为全天
  activeStartHour: 9,
  activeEndHour: 23,
  // 每日自动轮次上限，0 = 不限。手动触发不计入
  dailyLimit: 30,
  // 触发逻辑：'time' 到点就说；'change' 到点且前台窗口有变化才说（更省）
  triggerRule: 'change',
  // 同应用 + 同窗口标题就不重复调模型；超过 unchangedCooldownMinutes 再放行一次，免得一整天不吭声
  unchangedCooldownMinutes: 120,
  // 调用方式：minimal 自己调模型 + /broadcast 写气泡（最省）；chat 走 dsh-pet 的 /chat（带历史、表情包、动作）
  callMode: 'minimal',
  persona: DEFAULT_PERSONA,
  minimalPrompt: DEFAULT_MINIMAL_PROMPT,
  // 极简通道带几条历史评论（0 = 不带，最省）。带历史能接上前几次的话，但每条都要花 token
  historyRounds: 0,
  rememberObservations: false,
  saveLocally: false,
  saveComment: true,
  saveContext: true,
  saveScreenshot: false,
  retentionDays: 14,
  skipApps: ['KeePassXC', 'KeePass', '1Password', 'Bitwarden', 'LastPass', 'Dashlane', 'Keeper'],
  prompt: DEFAULT_PROMPT,
})

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function normalizeConfig(raw) {
  const out = { ...DEFAULTS, skipApps: [...DEFAULTS.skipApps] }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled
  if (typeof raw.petId === 'string' && raw.petId.trim() !== '') out.petId = raw.petId.trim().slice(0, 80)
  if (Number.isFinite(raw.intervalMinutes)) out.intervalMinutes = clamp(Math.round(raw.intervalMinutes), 1, 1440)
  if (typeof raw.sendScreenshot === 'boolean' && raw.captureMode === undefined) {
    // 旧配置兼容：以前只有一个「发送屏幕截图」总开关。关着就当从不发，开着当每次都发
    out.captureMode = raw.sendScreenshot ? 'always' : 'never'
  }
  if (raw.captureMode === 'never' || raw.captureMode === 'manual' || raw.captureMode === 'always') out.captureMode = raw.captureMode
  if (Number.isFinite(raw.maxWidth)) out.maxWidth = clamp(Math.round(raw.maxWidth), 320, 3840)
  if (Number.isFinite(raw.jpegQuality)) out.jpegQuality = clamp(Math.round(raw.jpegQuality), 30, 95)
  if (Number.isFinite(raw.activeStartHour)) out.activeStartHour = clamp(Math.round(raw.activeStartHour), 0, 23)
  if (Number.isFinite(raw.activeEndHour)) out.activeEndHour = clamp(Math.round(raw.activeEndHour), 0, 24)
  if (Number.isFinite(raw.dailyLimit)) out.dailyLimit = clamp(Math.round(raw.dailyLimit), 0, 500)
  if (typeof raw.skipUnchanged === 'boolean') out.skipUnchanged = raw.skipUnchanged
  if (Number.isFinite(raw.unchangedCooldownMinutes)) {
    out.unchangedCooldownMinutes = clamp(Math.round(raw.unchangedCooldownMinutes), 10, 1440)
  }
  if (raw.triggerRule === 'time' || raw.triggerRule === 'change') out.triggerRule = raw.triggerRule
  else if (typeof raw.skipUnchanged === 'boolean') out.triggerRule = raw.skipUnchanged ? 'change' : 'time'
  if (raw.callMode === 'minimal' || raw.callMode === 'chat') out.callMode = raw.callMode
  if (typeof raw.persona === 'string' && raw.persona.trim() !== '') out.persona = raw.persona.trim().slice(0, 2000)
  if (typeof raw.minimalPrompt === 'string' && raw.minimalPrompt.trim() !== '') {
    out.minimalPrompt = raw.minimalPrompt.trim().slice(0, 2000)
  }
  if (Number.isFinite(raw.historyRounds)) out.historyRounds = clamp(Math.round(raw.historyRounds), 0, 20)
  if (typeof raw.rememberObservations === 'boolean') out.rememberObservations = raw.rememberObservations
  if (typeof raw.saveLocally === 'boolean') out.saveLocally = raw.saveLocally
  if (typeof raw.saveComment === 'boolean') out.saveComment = raw.saveComment
  if (typeof raw.saveContext === 'boolean') out.saveContext = raw.saveContext
  if (typeof raw.saveScreenshot === 'boolean') out.saveScreenshot = raw.saveScreenshot
  if (Number.isFinite(raw.retentionDays)) out.retentionDays = clamp(Math.round(raw.retentionDays), 1, 365)
  if (out.saveLocally && !out.saveComment && !out.saveContext && !out.saveScreenshot) out.saveComment = true
  if (Array.isArray(raw.skipApps)) {
    out.skipApps = raw.skipApps
      .filter((item) => typeof item === 'string' && item.trim() !== '')
      .map((item) => item.trim().slice(0, 80))
      .slice(0, 50)
  }
  if (typeof raw.prompt === 'string' && raw.prompt.trim() !== '') {
    out.prompt = raw.prompt.trim().slice(0, MAX_PROMPT_CHARS)
  }
  return out
}

function renderPrompt(template, app, title) {
  const now = new Date()
  const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
  return template
    .split('{app}').join(app || '未知应用')
    .split('{title}').join(title || '无标题窗口')
    .split('{time}').join(time)
}

function textFallback(app, title) {
  return (
    '(你看不到我的屏幕，只知道前台应用是 ' + (app || '未知应用') + '，窗口标题是「' + (title || '无标题窗口') + '」) ' +
    '请用一句话（40 字以内）评论我正在干什么：用你平时那种口吻吐槽或感叹一句，不要提问。'
  )
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
    req.on('aborted', () => reject(new Error('请求被中断')))
  })
}

function sendJson(res, status, body) {
  if (res.destroyed || res.writableEnded) return
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload) })
  res.end(payload)
}

/**
 * Mount the peek timer, its settings file, and the settings-page routes.
 * @param ctx - the Harness host plugin context.
 */
export function apply(ctx) {
  const dshHome = (process.env.DSH_HOME || '').trim() || path.join(os.homedir(), '.dsh')
  const dataDir = path.join(dshHome, 'dsh-pet-look')
  const configPath = path.join(dataDir, 'config.json')
  const captureScript = fileURLToPath(new URL('./assets/capture.ps1', import.meta.url))
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

  let busy = false
  let lastAutoAt = Date.now()
  let lastResult = null
  // 最近一次极简通道的失败原因：宿主日志不一定能落到文件里，留在内存里供设置页 / 排查查看
  let lastMinimalError = ''
  // 上一轮实际带了几条历史（诊断用，设置页/排查能确认「带历史」是否真的生效）
  let lastHistoryCount = 0

  const log = (level, message) => {
    try {
      const logger = ctx.logger
      if (logger && typeof logger[level] === 'function') logger[level]('[dsh-pet-look] ' + message)
      else if (level === 'warn' || level === 'error') console.warn('[dsh-pet-look] ' + message)
    } catch {
      // Logging never takes the plugin down.
    }
  }

  const readConfig = async () => {
    try {
      const text = await readFile(configPath, 'utf8')
      return normalizeConfig(JSON.parse(text.replace(/^\uFEFF/, '')))
    } catch (error) {
      if (error && error.code !== 'ENOENT') log('warn', '读取配置失败，使用默认值：' + String(error.message || error))
      return normalizeConfig(null)
    }
  }

  const saveConfig = async (raw) => {
    const config = normalizeConfig(raw)
    await mkdir(dataDir, { recursive: true })
    const temp = configPath + '.tmp'
    await writeFile(temp, JSON.stringify(config, null, 2), 'utf8')
    await rename(temp, configPath)
    return config
  }

  const archiveDir = path.join(dataDir, 'archive')
  const archiveImagesDir = path.join(archiveDir, 'images')
  const archiveFile = path.join(archiveDir, 'history.jsonl')
  const statePath = path.join(dataDir, 'state.json')

  // 用量统计单独存，不依赖归档（saveLocally 关掉时也能算准今日次数）
  const readState = async () => {
    try {
      const raw = await readFile(statePath, 'utf8')
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }

  const writeState = async (next) => {
    try {
      await mkdir(dataDir, { recursive: true })
      const temp = statePath + '.tmp'
      await writeFile(temp, JSON.stringify(next), 'utf8')
      await rename(temp, statePath)
    } catch {
      // 统计写不进去不影响偷看本身
    }
  }

  const todayKey = (now) => {
    const date = now || new Date()
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
  }

  // start === end 或 start === 0 / end === 24 之外的情形都按区间算，支持跨夜（如 22 点到次日 6 点）
  const inActiveWindow = (config, now) => {
    const hour = (now || new Date()).getHours()
    const start = config.activeStartHour
    const end = config.activeEndHour
    if (start === end) return true
    if (start < end) return hour >= start && hour < end
    return hour >= start || hour < end
  }

  const archiveNameOf = (at) => {
    const date = new Date(at)
    const pad = (value, width) => String(value).padStart(width || 2, '0')
    return (
      date.getFullYear() +
      pad(date.getMonth() + 1) +
      pad(date.getDate()) +
      '-' +
      pad(date.getHours()) +
      pad(date.getMinutes()) +
      pad(date.getSeconds()) +
      '-' +
      pad(date.getMilliseconds(), 3) +
      '.jpg'
    )
  }

  const readArchive = async (limit) => {
    try {
      const text = await readFile(archiveFile, 'utf8')
      const records = []
      for (const line of text.split('\n')) {
        if (line.trim() === '') continue
        try {
          const record = JSON.parse(line)
          if (record && typeof record === 'object') records.push(record)
        } catch {
          // A broken line never hides the valid ones.
        }
      }
      return records.slice(-limit).reverse()
    } catch {
      return []
    }
  }

  const pruneArchive = async (retentionDays) => {
    let lines
    try {
      lines = (await readFile(archiveFile, 'utf8')).split('\n').filter((line) => line.trim() !== '')
    } catch {
      return
    }
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000
    const kept = []
    for (const line of lines) {
      try {
        const record = JSON.parse(line)
        if (record && Number(record.at) >= cutoff) kept.push({ line, image: record.image })
      } catch {
        // Drop unreadable records with the same retention pass.
      }
    }
    const capped = kept.slice(-2000)
    const nextText = capped.map((item) => item.line).join('\n')
    if (capped.length !== lines.length) {
      if (nextText === '') await unlink(archiveFile).catch(() => {})
      else await writeFile(archiveFile, nextText + '\n', 'utf8')
    }
    const referenced = new Set(capped.map((item) => item.image).filter(Boolean))
    try {
      for (const name of await readdir(archiveImagesDir)) {
        if (!referenced.has(name)) await unlink(path.join(archiveImagesDir, name)).catch(() => {})
      }
    } catch {
      // No image directory yet.
    }
  }

  const saveArchive = async (config, shot, text, trigger) => {
    const at = Date.now()
    const record = { at, trigger }
    if (config.saveContext) {
      record.app = shot.app
      record.title = shot.title
    }
    if (config.saveComment) record.text = text
    if (config.saveScreenshot && shot.jpeg) {
      await mkdir(archiveImagesDir, { recursive: true })
      const name = archiveNameOf(at)
      await writeFile(path.join(archiveImagesDir, name), Buffer.from(shot.jpeg, 'base64'))
      record.image = name
    }
    if (record.text === undefined && record.app === undefined && record.image === undefined) return
    await mkdir(archiveDir, { recursive: true })
    await appendFile(archiveFile, JSON.stringify(record) + '\n', 'utf8')
    await pruneArchive(config.retentionDays)
  }

  const originOf = () => {    try {
      const origin = ctx.webServer.getOrigin()
      if (origin) return String(origin).replace(/\/+$/, '')
    } catch {
      // Not bound yet; fall back to the port.
    }
    const port = ctx.webServer.port
    return port ? 'http://127.0.0.1:' + port : ''
  }

  // 宠物列表读 /config 的键，不读 /state.pets：后者只有「桌面端实例」的实时状态，
// display 设为 web 时恒为空，拿它当名册会把明明存在的宠物判成不存在。
  const fetchPetIds = async (petBase) => {
    let response
    try {
      response = await fetch(petBase + '/config', { signal: AbortSignal.timeout(5000) })
    } catch {
      // 连不上和「宠物 id 不对」是两回事：前者要装/启用 dsh-pet，后者只要换一只。
      // 混成一句「找不到桌宠」会让人往错的方向查。
      throw new Error('连不上 dsh-pet，确认它已安装并在 DSH 里启用')
    }
    if (!response.ok) throw new Error('dsh-pet 配置接口 HTTP ' + response.status)
    const body = await response.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return []
    return Object.keys(body).filter((id) => body[id] && typeof body[id] === 'object' && !Array.isArray(body[id]))
  }

  const readPetState = async (petBase, petId) => {
    const ids = await fetchPetIds(petBase)
    if (ids.indexOf(petId) === -1) return { exists: false, sleeping: false }
    // 睡眠状态是桌面端的实时信息，网页端显示时读不到 —— 读不到就按「没在睡」继续，不能因此拦下这一轮
    let sleeping = false
    try {
      const response = await fetch(petBase + '/state', { signal: AbortSignal.timeout(5000) })
      const body = await response.json().catch(() => null)
      const pet = body && body.pets ? body.pets[petId] : undefined
      sleeping = Boolean(pet && pet.sleep && pet.sleep.data && pet.sleep.data.sleeping === true)
    } catch {
      // 状态读不到不影响这一轮
    }
    return { exists: true, sleeping }
  }

  const capture = async (config, withShot) => {
    const stamp = process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
    const infoFile = path.join(os.tmpdir(), 'dsh-pet-look-' + stamp + '.json')
    const jpegFile = withShot ? path.join(os.tmpdir(), 'dsh-pet-look-' + stamp + '.jpg') : ''
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      captureScript,
      '-InfoFile',
      infoFile,
      '-MaxWidth',
      String(config.maxWidth),
      '-Quality',
      String(config.jpegQuality),
    ]
    if (jpegFile) args.push('-OutFile', jpegFile)
    try {
      await execFileAsync(powershell, args, { timeout: 30_000, windowsHide: true })
      const raw = await readFile(infoFile, 'utf8')
      const info = JSON.parse(raw.replace(/^\uFEFF/, ''))
      if (!info || info.ok !== true) throw new Error((info && info.error) || '抓屏失败')
      let jpeg
      if (jpegFile) jpeg = (await readFile(jpegFile)).toString('base64')
      return { app: String(info.app || ''), title: String(info.title || ''), jpeg }
    } finally {
      await unlink(infoFile).catch(() => {})
      if (jpegFile) await unlink(jpegFile).catch(() => {})
    }
  }

  const postChat = async (petBase, petId, text, attachment) => {
    const url = petBase + '/chat?pet=' + encodeURIComponent(petId) + '&surface=any'
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(attachment ? { text, attachment } : { text }),
      signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    })
    const body = await response.json().catch(() => null)
    if (!body || typeof body !== 'object') return { ok: false, reason: 'bad-response', message: '对话接口 HTTP ' + response.status }
    return body
  }

  const forgetRound = async (petBase, petId, prompt) => {
    try {
      const history = await fetch(petBase + '/chat?pet=' + encodeURIComponent(petId) + '&rounds=200', {
        signal: AbortSignal.timeout(15000),
      }).then((response) => response.json())
      const messages = Array.isArray(history && history.messages) ? history.messages : []
      let match = null
      for (const message of messages) {
        if (message && message.role === 'user' && message.content === prompt) {
          if (match === null || message.ts > match) match = message.ts
        }
      }
      if (match !== null) {
        await fetch(petBase + '/chat?pet=' + encodeURIComponent(petId) + '&ts=' + match, {
          method: 'DELETE',
          signal: AbortSignal.timeout(15000),
        })
      }
    } catch (error) {
      log('warn', '清理偷看记录失败：' + String(error.message || error))
    }
  }

  // ---- 极简通道 ----
  // 自己调 ctx.llm，不经过 dsh-pet 的 /chat，所以天然不带历史、表情包清单、动作清单；
  // 生成的句子再用 /broadcast 投喂进气泡，与桌宠平时说话走同一个叶子。
  // 任何一环不可用时返回空/抛错，由 runOnce 整轮回落到 /chat，保证功能不会因为宿主差异而消失。
  const minimalReady = () => {
    try {
      const llm = ctx.llm
      const model = ctx.agentDefaultModel
      return Boolean(llm && typeof llm.stream === 'function' && model && typeof model.currentSelection === 'function')
    } catch {
      return false
    }
  }

  // 软取可选服务：DSH 的 ctx 是严格 getter，读未 inject 的服务会抛；
// ctx.get(name, false) 缺失时返回 undefined 而不是异常。
  const optionalService = (name) => {
    try {
      const get = ctx.get
      if (typeof get === 'function') return get.call(ctx, name, false)
      return ctx[name]
    } catch {
      return undefined
    }
  }

  const attachmentService = () => {
    const service = optionalService('attachments')
    return service && typeof service.saveImages === 'function' ? service : null
  }

  // 把 base64 交给宿主附件服务落盘，换回图片块需要的引用；服务缺失或失败就返回 null（走纯文字）
  const saveShotRef = async (base64) => {
    const service = attachmentService()
    if (!service) return null
    try {
      const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
      const refs = await service.saveImages([{ data: bytes, mediaType: 'image/jpeg' }])
      const ref = Array.isArray(refs) ? refs[0] : null
      return ref && ref.attachmentId ? ref : null
    } catch (error) {
      log('warn', '截图交给附件服务失败：' + String((error && error.message) || error))
      return null
    }
  }

  // 只有模型自己声明支持 "off" 时才传 reasoningEffort：
  // 无 reasoning 元数据的模型显式传 effort 会被 dsh-llm 判 UNSUPPORTED_REASONING_EFFORT，
  // 请求发不出去、折叠成空流，表现就是「模型没有返回文本」（deepseek-flash 只吐 reasoning-delta 正是这个坑）。
  const supportsReasoningOff = async (llm, provider, model) => {
    try {
      if (!llm || typeof llm.resolveModelInfo !== 'function') return false
      const info = await llm.resolveModelInfo(provider, model)
      return Boolean(info && info.reasoning && Array.isArray(info.reasoning.efforts) && info.reasoning.efforts.some((e) => e && e.id === 'off'))
    } catch {
      return false
    }
  }

  // 收流里的正文：主路径是 {type:'text'}；再兜一层 text-delta 形态，避免换了适配器就哑掉
  const collectText = (chunk, current) => {
    if (!chunk || typeof chunk !== 'object') return current
    if (chunk.type === 'text' && typeof chunk.text === 'string') return current + chunk.text
    if (chunk.type === 'text-delta') {
      if (typeof chunk.text === 'string') return current + chunk.text
      if (typeof chunk.delta === 'string') return current + chunk.delta
    }
    return current
  }

  const generateMinimal = async (config, shot, history) => {
    const llm = ctx.llm
    const selection = ctx.agentDefaultModel.currentSelection()
    if (!selection || !selection.provider || !selection.model) throw new Error('当前对话没有选择模型')
    const content = [{ type: 'text', text: renderPrompt(config.minimalPrompt, shot.app, shot.title) }]
    if (shot.jpeg) {
      const ref = await saveShotRef(shot.jpeg)
      // 图片块排在文本块之后：先给情境，再给像素
      if (ref) content.push({ type: 'image', attachment: ref })
      else log('warn', '附件服务不可用，这一轮只发文字')
    }
    // 历史：只回放「当时看的是什么 + 当时说了什么」，不带截图也不带完整旧提示，控制成本
    const messages = []
    for (const item of Array.isArray(history) ? history : []) {
      if (!item || typeof item.text !== 'string' || item.text === '') continue
      messages.push({
        role: 'user',
        content: [{ type: 'text', text: '前台是 ' + (item.app || '未知') + '，窗口标题「' + (item.title || '') + '」' }],
        source: { kind: 'user' },
      })
      messages.push({
        role: 'assistant',
        content: [{ type: 'text', text: item.text }],
        source: { provider: selection.provider, model: selection.model },
      })
    }
    messages.push({ role: 'user', content, source: { kind: 'user' } })
    const options = {
      provider: selection.provider,
      model: selection.model,
      // 调用身份 / 性质与 dsh-pet 自己的辅助调用同口径：代理据此不再按 system 指纹另开会话
      sessionId: 'dsh-pet-look',
      purpose: 'pet-look',
      messages,
      system: config.persona,
      temperature: 1,
      // 关掉深度思考：评论一句不需要推理，开着只会把 token 花在 reasoning 上还不给正文
      ...((await supportsReasoningOff(llm, selection.provider, selection.model)) ? { reasoningEffort: 'off' } : {}),
      signal: AbortSignal.timeout(60_000),
    }
    let text = ''
    for await (const chunk of llm.stream(options)) {
      text = collectText(chunk, text)
    }
    text = text.trim()
    if (text === '') throw new Error('模型没有返回文本')
    return text
  }

  // 第三方投喂端点：只写气泡、不生成。返回空串表示成功，否则是失败原因。
  const sayInBubble = async (petBase, petId, text) => {
    try {
      const response = await fetch(petBase + '/broadcast?pet=' + encodeURIComponent(petId) + '&surface=any', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, duration: 15000, anim: false }),
        signal: AbortSignal.timeout(10_000),
      })
      const body = await response.json().catch(() => null)
      if (body && body.ok === true) return ''
      return String((body && (body.message || body.reason)) || 'HTTP ' + response.status)
    } catch (error) {
      return String((error && error.message) || error)
    }
  }

  const runOnce = async (config, trigger) => {
    if (busy) return { ok: false, message: '上一轮还没结束' }
    // 手动（右键菜单 / 设置页「现在看一次」）不受时段、上限、变化检测约束，点了就看
    const manual = trigger === 'manual' || trigger === 'menu'
    busy = true
    try {
      const origin = originOf()
      if (!origin) return { ok: false, message: 'DSH Web 服务还没就绪' }
      const petBase = origin + PET_SEGMENT
      const state = await readPetState(petBase, config.petId)
      if (!state.exists) return { ok: false, message: '找不到桌宠「' + config.petId + '」，在设置页换一只已存在的就好' }
      if (state.sleeping) return { ok: false, skipped: 'sleeping', message: '桌宠在睡觉，这一轮跳过' }

      // 自动轮次的第一道闸：不满足就直接返回，连抓屏都不做
      const usage = await readState()
      const day = todayKey()
      const usedToday = usage.day === day ? Number(usage.autoCount) || 0 : 0
      // 只回放最近 N 条「看过什么 + 说了什么」，给极简通道一点上下文；0 条时完全不带
      const history =
        config.historyRounds > 0 && Array.isArray(usage.recent) ? usage.recent.slice(-config.historyRounds) : []
      lastHistoryCount = history.length
      if (!manual) {
        if (!inActiveWindow(config)) {
          return {
            ok: false,
            skipped: 'outside-hours',
            message: '现在不在活跃时段（' + config.activeStartHour + ':00–' + config.activeEndHour + ':00），这一轮跳过',
          }
        }
        if (config.dailyLimit > 0 && usedToday >= config.dailyLimit) {
          return { ok: false, skipped: 'daily-limit', message: '今天的自动评论到上限了（' + config.dailyLimit + ' 次），明天再聊' }
        }
      }

      // 截图只在配置允许的时机发生：manual 模式下自动轮次只拿应用名和标题，几乎不花图片 token
      const withShot = config.captureMode === 'always' || (config.captureMode === 'manual' && manual)
      const shot = await capture(config, withShot)
      if (config.skipApps.some((app) => app.toLowerCase() === (shot.app || '').toLowerCase())) {
        return { ok: false, skipped: 'blocked-app', message: '前台是受保护的应用（' + shot.app + '），这一轮跳过' }
      }

      // 自动轮次的第二道闸：按「触发逻辑」决定要不要说
      //   time   —— 到点就说，不管窗口有没有变
      //   change —— 同一个应用同一个窗口标题就不说，除非已经超过冷却时间
      const windowKey = String(shot.app || '') + '|' + String(shot.title || '')
      if (!manual && config.triggerRule === 'change') {
        const lastSeenAt = Number(usage.lastAt) || 0
        const cooled = Date.now() - lastSeenAt >= config.unchangedCooldownMinutes * 60 * 1000
        if (usage.lastKey === windowKey && !cooled) {
          return {
            ok: false,
            skipped: 'unchanged',
            message: '还是「' + (shot.app || '未知应用') + '」这个窗口，内容没变，这轮不重复说',
          }
        }
      }

      const prompt = renderPrompt(config.prompt, shot.app, shot.title)
      let answerText = ''
      let via = 'chat'
      // 极简通道：自己调 ctx.llm + /broadcast 写气泡，不带历史 / 表情包清单 / 动作清单。
      // 任何一步不可用（没 llm、没模型、投喂被拒）都整轮回落到原来的 /chat，不让功能消失。
      if (config.callMode === 'minimal' && minimalReady()) {
        try {
          answerText = await generateMinimal(config, shot, history)
          const bubbleError = await sayInBubble(petBase, config.petId, answerText)
          if (bubbleError) {
            lastMinimalError = '气泡投喂失败：' + bubbleError
            log('warn', '气泡投喂失败（' + bubbleError + '），改用 /chat')
            answerText = ''
          } else {
            via = 'minimal'
            lastMinimalError = ''
          }
        } catch (error) {
          lastMinimalError = String((error && error.message) || error)
          log('warn', '极简调用失败（' + lastMinimalError + '），回落 /chat')
          answerText = ''
        }
      }
      if (answerText === '') {
        let result = null
        if (shot.jpeg) {
          result = await postChat(petBase, config.petId, prompt, { mediaType: 'image/jpeg', data: shot.jpeg })
          if (result.ok !== true) log('warn', '带图评论失败（' + String(result.reason || 'unknown') + '），改用纯文字重试')
        }
        if (!result || result.ok !== true) {
          result = await postChat(petBase, config.petId, textFallback(shot.app, shot.title), null)
        }
        if (result.ok !== true) {
          return { ok: false, message: '桌宠没有回复：' + String(result.message || result.reason || '未知原因') }
        }
        answerText = String(result.text || '')
      }
      // 只有走 /chat 的那一轮才在 dsh-pet 的记忆里留了痕迹，需要按配置清掉；极简通道不写记忆
      if (via === 'chat' && !config.rememberObservations) await forgetRound(petBase, config.petId, prompt)
      // 真调过一次模型才记账；手动不占每日自动额度，但会刷新「上次看到的窗口」
      // recent 保留最近 20 条，供「带几条历史」回放；只存文本与窗口信息，不留截图
      const prevRecent = Array.isArray(usage.recent) ? usage.recent : []
      const recent = prevRecent
        .concat([{ t: Date.now(), app: shot.app, title: shot.title, text: answerText.slice(0, 200) }])
        .slice(-20)
      await writeState({
        day,
        autoCount: manual ? usedToday : usedToday + 1,
        lastKey: windowKey,
        lastAt: Date.now(),
        recent,
      })
      if (config.saveLocally) {
        try {
          await saveArchive(config, shot, answerText, trigger)
        } catch (error) {
          log('warn', '保存本地记录失败：' + String((error && error.message) || error))
        }
      }
      const answer = { ok: true, text: answerText, app: shot.app, title: shot.title, at: Date.now(), trigger, via }
      lastResult = answer
      log('info', '已评论 [' + shot.app + '] ' + answer.text)
      return answer
    } catch (error) {
      const message = String((error && error.message) || error)
      log('warn', '这一轮失败：' + message)
      return { ok: false, message }
    } finally {
      busy = false
    }
  }

  const handle = async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost')
    const rest = url.pathname.slice(ROUTE.length).replace(/\/+$/, '')
    try {
      if (rest === '/config' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, config: await readConfig(), lastResult })
        return
      }
      if (rest === '/config' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const patch = body && typeof body.config === 'object' && body.config !== null ? body.config : body
        const current = await readConfig()
        const saved = await saveConfig(Object.assign({}, current, patch && typeof patch === 'object' ? patch : {}))
        sendJson(res, 200, { ok: true, config: saved })
        return
      }
      if (rest === '/run' && req.method === 'POST') {
        await readJsonBody(req).catch(() => ({}))
        const result = await runOnce(await readConfig(), 'manual')
        sendJson(res, 200, result)
        return
      }
      if (rest === '/status' && req.method === 'GET') {
        const usage = await readState()
        const day = todayKey()
        const usedToday = usage.day === day ? Number(usage.autoCount) || 0 : 0
        sendJson(res, 200, {
          ok: true,
          busy,
          lastResult,
          today: usedToday,
          day,
          // 能力探测：设置页据此显示「极简通道可用 / 只能走对话」
          capabilities: { llm: minimalReady(), attachment: Boolean(attachmentService()) },
          lastMinimalError,
          lastHistoryCount,
        })
        return
      }
      // 设置页的「宠物」下拉：把 dsh-pet 的 /state 转成一份 id 列表。
      // 让宿主代取而不是让浏览器直连，是为了在这里统一处理「装没装 / 起没起」并给出人话原因。
      if (rest === '/pets' && req.method === 'GET') {
        const origin = originOf()
        if (!origin) {
          sendJson(res, 200, { ok: false, pets: [], message: 'DSH Web 服务还没就绪，稍后重试' })
          return
        }
        try {
          const pets = await fetchPetIds(origin + PET_SEGMENT)
          sendJson(res, 200, { ok: true, pets })
        } catch (error) {
          sendJson(res, 200, { ok: false, pets: [], message: String((error && error.message) || error) })
        }
        return
      }
      if (rest === '/probe-llm' && req.method === 'POST') {
        // 诊断用：用最简 options 跑一次流，把真实 chunk 类型回出来。
        // 纯文本、无图、无历史，用来区分「流参数不对」还是「图片块的问题」。
        const out = { ok: false, selection: null, types: [], text: '', error: '' }
        try {
          const llm = ctx.llm
          const selection = ctx.agentDefaultModel.currentSelection()
          out.selection = selection || null
          if (!llm || typeof llm.stream !== 'function') throw new Error('没有 llm.stream')
          const off = await supportsReasoningOff(llm, selection.provider, selection.model)
          out.reasoningOff = off
          const options = {
            provider: selection.provider,
            model: selection.model,
            sessionId: 'dsh-pet-look',
            messages: [{ role: 'user', content: [{ type: 'text', text: '回一句：收到。' }], source: { kind: 'user' } }],
            system: '你只回一句话，不超过 10 个字。',
            temperature: 1,
            ...(off ? { reasoningEffort: 'off' } : {}),
            signal: AbortSignal.timeout(45_000),
          }
          for await (const chunk of llm.stream(options)) {
            const kind = chunk && typeof chunk === 'object' ? String(chunk.type || chunk.kind || typeof chunk) : String(chunk)
            if (out.types.length < 12) out.types.push(kind)
            out.text = collectText(chunk, out.text)
          }
          out.ok = out.text.trim() !== ''
        } catch (error) {
          out.error = String((error && error.message) || error)
        }
        sendJson(res, 200, out)
        return
      }
      if (rest === '/archive' && req.method === 'GET') {
        const rawLimit = Number(url.searchParams.get('limit'))
        const limit = Number.isFinite(rawLimit) ? clamp(Math.round(rawLimit), 1, 200) : 20
        sendJson(res, 200, { ok: true, entries: await readArchive(limit), dir: archiveDir })
        return
      }
      if (rest === '/archive/image' && req.method === 'GET') {
        const name = url.searchParams.get('name') || ''
        if (!/^[A-Za-z0-9._-]+\.jpg$/.test(name)) {
          sendJson(res, 400, { ok: false, message: '非法的图片名' })
          return
        }
        try {
          const bytes = await readFile(path.join(archiveImagesDir, name))
          if (!res.destroyed && !res.writableEnded) {
            res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': bytes.length, 'cache-control': 'no-store' })
            res.end(bytes)
          }
        } catch {
          sendJson(res, 404, { ok: false, message: '没有这张图' })
        }
        return
      }
      if (rest === '/archive/open' && req.method === 'POST') {
        await mkdir(archiveDir, { recursive: true })
        execFile('explorer.exe', [archiveDir], () => {})
        sendJson(res, 200, { ok: true, dir: archiveDir })
        return
      }
      sendJson(res, 404, { ok: false, message: 'not found' })
    } catch (error) {
      sendJson(res, 500, { ok: false, message: String((error && error.message) || error) })
    }
  }

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: ROUTE,
        handler: handle,
      }),
    'dsh-pet-look: settings and run routes',
  )

  ctx.effect(() => {
    const timer = setInterval(() => {
      void (async () => {
        const config = await readConfig()
        if (!config.enabled || busy) return
        if (Date.now() - lastAutoAt < config.intervalMinutes * 60_000) return
        lastAutoAt = Date.now()
        await runOnce(config, 'auto')
      })().catch((error) => log('warn', '定时轮次失败：' + String((error && error.message) || error)))
    }, TICK_MS)
    if (typeof timer.unref === 'function') timer.unref()
    return () => clearInterval(timer)
  }, 'dsh-pet-look: peek timer')

  // 右键菜单：让桌宠身上有个人工入口，点一下就偷看一次，不用进设置页。
  // 走 dsh-pet 的第三方菜单表（dsh-pet 自己渲染，第三方项统一收在「更多」下），所以：
  //   · 不修改 dsh-pet 的任何文件，它升级/重装都不会冲掉这个入口；
  //   · 注册表是 dsh-pet 进程内存态，它重启即清空 —— 事件流回 unknown-owner 时重新注册再挂；
  //   · 点击经长轮询取回，直接复用 runOnce，与设置页「立即看一次」同一条执行路径。
  ctx.effect(() => {
    const controller = new AbortController()
    let stopped = false
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const petBaseOf = () => {
      const origin = originOf()
      return origin ? origin + PET_SEGMENT : ''
    }

    const register = async (petBase) => {
      const response = await fetch(petBase + '/menu/item', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ owner: MENU_OWNER, labels: [MENU_LABEL], target: 'both' }),
        signal: AbortSignal.timeout(MENU_TIMEOUT_MS),
      })
      const body = await response.json().catch(() => null)
      if (!body || body.ok !== true) throw new Error((body && body.message) || 'HTTP ' + response.status)
    }

    void (async () => {
      let registered = false
      while (!stopped) {
        const petBase = petBaseOf()
        if (!petBase) {
          await sleep(MENU_RETRY_MS)
          continue
        }
        try {
          if (!registered) {
            await register(petBase)
            registered = true
            log('info', '右键菜单已挂上「' + MENU_LABEL + '」（在「更多」子菜单里）')
          }
          const response = await fetch(
            petBase + '/menu/events?owner=' + encodeURIComponent(MENU_OWNER) + '&wait=' + MENU_WAIT_MS,
            { signal: controller.signal },
          )
          const body = await response.json().catch(() => null)
          if (!body || body.ok !== true) {
            // unknown-owner：dsh-pet 重启过（注册表在它的进程内存里），重新注册再继续挂
            registered = false
            await sleep(1000)
            continue
          }
          const petId = body.events && body.events[MENU_LABEL]
          if (petId) {
            const config = await readConfig()
            const result = await runOnce(config, 'menu')
            if (result && result.ok) log('info', '右键触发的评论：' + result.text)
            else if (result && result.message) log('warn', '右键触发没跑成：' + result.message)
          }
        } catch (error) {
          if (stopped) break
          // 网络/超时一类：清掉注册标记，退避后重新注册 + 重挂
          registered = false
          await sleep(MENU_RETRY_MS)
        }
      }
    })().catch((error) => log('warn', '菜单监听退出：' + String((error && error.message) || error)))

    return () => {
      stopped = true
      controller.abort()
      const petBase = petBaseOf()
      if (petBase) {
        void fetch(petBase + '/menu/item?owner=' + encodeURIComponent(MENU_OWNER), { method: 'DELETE' }).catch(() => {})
      }
    }
  }, 'dsh-pet-look: context menu item')
}
