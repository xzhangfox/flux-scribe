import { useSyncExternalStore } from 'react'
import { getPreferences, getServerPreferences, subscribe } from '../../flux-ui/ambient'

// The Flux family's language switch (Settings → Language, shared with every
// Flux app through flux-ui/ambient.ts). Scribe's own words are written
// side by side: t('Minutes', '纪要').

export type T = (en: string, zh: string) => string

export const isZh = () => getPreferences().language === 'zh'

/** Re-renders when the language changes. */
export function useZh() {
  return useSyncExternalStore(subscribe, getPreferences, getServerPreferences).language === 'zh'
}

export function useT(): T {
  const zh = useZh()
  return (en, zh2) => (zh ? zh2 : en)
}

/** For dates and times: the browser's own locale, or Chinese when chosen. */
export const locale = () => (isZh() ? 'zh-CN' : undefined)

/** The server's messages are English: the ones people meet, in Chinese. */
const SERVER_ZH: [RegExp, string][] = [
  [/^Please sign in to use Flux Scribe/, '请先登录再使用 Flux Scribe。'],
  [/^This account can no longer use Flux Scribe/, '这个账号已不能使用 Flux Scribe。'],
  [/^This account doesn't have access to Flux Scribe yet/, '这个账号还没有开通 Flux Scribe。可以先以访客身份看看演示。'],
  [/^Email or password is incorrect/, '邮箱或密码不对。'],
  [/^Enter your email and password/, '请输入邮箱和密码。'],
  [/^Too many sign-in attempts/, '登录尝试太多次了，请 15 分钟后再试。'],
  [/^The account service is unavailable/, '账号服务暂时不可用，请稍后再试。'],
  [/^Too many AI requests/, 'AI 请求太频繁了，请稍等一会儿再试。'],
  [/^The AI service is busy/, 'AI 服务正忙，稍等一下再试通常就好。'],
  [/^The AI service failed/, 'AI 服务没有回应，请再试一次。'],
  [/^The model returned/, 'AI 返回的内容不完整，请再试一次。'],
  [/^The assistant returned an empty reply/, '助手没有给出回答，请再问一次。'],
  [/^Insufficient Flux Tokens/, 'Flux Tokens 不够这次 AI 请求了。'],
  [/^Please review and accept the AI usage policy/, '请先阅读并同意 AI 使用政策。'],
  [/^AI request limit reached/, '已到 AI 请求上限，请等进行中的请求完成或稍后再试。'],
  [/^AI billing is not configured/, '服务器还没有配置 AI 计费，没有发出请求。'],
  [/^The AI cost ledger could not be confirmed/, 'AI 费用记录暂时无法确认，请稍后再试。'],
  [/^Connection lost/, '连接断了，请检查网络。'],
  [/^The server took too long/, '服务器响应超时。'],
  [/^This recording part was too large/, '这一段录音太大，发不出去。'],
  [/^Upload failed/, '上传失败，请检查网络后再试。'],
  [/^No speech was found/, '这段录音里没有听到说话。'],
  [/^This meeting's recording was removed/, '这场会议的录音已删除，无法重新转录。'],
  [/^This recording is too long to convert in the browser/, '这种格式的录音太长，浏览器里转不了。请导出成 MP3 或 M4A 再上传，这两种多长都可以。'],
  [/^This file's audio couldn't be read/, '读不出这个文件的音频。请试试 MP3、M4A、WAV 或带声音的视频。'],
  [/^No audio frames were found/, '这个文件里没有找到音频。'],
  [/^Request origin is not allowed/, '请求来源不被允许。'],
  [/^Request failed \((\d+)\)/, '请求失败（$1）。'],
  [/^Sign-in failed \((\d+)\)/, '登录失败（$1）。'],
]

export function localError(message: string, zh = isZh()) {
  if (!zh) return message
  for (const [re, text] of SERVER_ZH) if (re.test(message)) return message.replace(re, text).replace(/^(.*?。).*$/s, '$1')
  return message
}

/** A processing stage as saved ("Transcribing part 2 of 5"), in the chosen language. */
export function stageLabel(stage: string, zh = isZh()) {
  if (!zh) return stage
  return stage
    .replace(/^Preparing audio$/, '正在准备音频')
    .replace(/^Transcribing & separating speakers$/, '正在转录并区分说话人')
    .replace(/^Transcribing part (\d+) of (\d+)$/, '正在转录第 $1/$2 段')
    .replace(/^Writing the minutes$/, '正在写会议纪要')
    .replace(/^Part (\d+) of (\d+) · /, '第 $1/$2 段 · ')
    .replace(/Uploading/, '上传中')
    .replace(/^Paused — waiting to come back online$/, '已暂停，等网络或页面恢复')
    .replace(/^Connection trouble — retrying \((\d+)\/(\d+)\)$/, '连接不稳，正在重试（$1/$2）')
}
