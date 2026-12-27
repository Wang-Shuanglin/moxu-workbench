// 全站统一术语与展示名称映射（避免在界面中暴露 agy/dsh/chat 等内部代号或混用多套称谓）。
export const PROVIDER_NAMES: Record<string, string> = {
  off: '手动模式',
  codex: 'Codex',
  agy: 'Antigravity',
  dsh: 'DeepSeek Harness',
  chat: 'Chat API',
  responses: 'Responses API',
}

export const ROLE_NAMES: Record<string, string> = {
  plan: '总览 AI',
  write: '撰写 AI',
  review: '审核 AI',
}

export const EFFORT_NAMES: Record<string, string> = {
  none: '关闭',
  minimal: '极简',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
  ultra: '超高',
  persistent: '持续',
}

export function providerLabel(type?: string) {
  if (!type) return '手动模式'
  return PROVIDER_NAMES[type] || type
}

export function effortLabel(v?: string) {
  if (!v) return '默认'
  return EFFORT_NAMES[v] || v
}

export function shortModelName(m?: string) {
  if (!m) return ''
  return (
    {
      'gemini-4-neon': 'Gemini Neon',
      'gemini-helium': 'Gemini Helium',
      'gpt-6.3-astra': 'GPT-6.3-Astra',
    }[m] || m
  )
}

export function roleConnectionLabel(cfg?: any) {
  if (!cfg?.type || cfg.type === 'off') return '手动模式'
  const base = providerLabel(cfg.type)
  return cfg.model ? `${base} · ${shortModelName(cfg.model)}` : base
}
