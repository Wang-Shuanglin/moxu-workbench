// Only pass public answer text. Never forward CLI logs, tool arguments or reasoning.
function antigravityStream(c, emit, check) {
  let pending = '',
    ready = false,
    blocked = false
  return (chunk) => {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop()
    for (const line of lines) {
      let e
      try {
        e = JSON.parse(line)
      } catch {
        continue
      }
      if (e?.event === 'init') {
        const model = e.init?.model
        const effort = e.init?.effort || model?.match(/-(none|low|medium|high|xhigh|max)$/)?.[1]
        try {
          check(c, { model, effort })
        } catch {
          blocked = true
          continue
        }
        ready = true
        emit({ phase: '工具已就绪', model, effort, receipt: '启动参数' })
      }
      if (blocked || !ready || e?.event !== 'step_update') continue
      const step = e.step_update
      if (
        /run_command|write_to_file|mcp_tool|read_file|browser_subagent|search_web|view_file/.test(
          step?.step_type,
        )
      )
        blocked = true
      if (step?.step_type === 'user_input') emit({ phase: '工具已接收任务' })
      if (step?.step_type === 'agent_response' && typeof step.text_delta === 'string' && step.text_delta)
        emit({ delta: step.text_delta })
    }
  }
}
async function readSSE(res, responses, emit) {
  const decoder = new TextDecoder()
  let pending = '',
    answer = '',
    complete = false,
    finished = false,
    metadata = {},
    size = 0,
    parts = []
  function event() {
    const payload = parts.join('\n')
    parts = []
    if (!payload || complete) return
    if (payload === '[DONE]') {
      if (!responses && finished) complete = true
      return
    }
    let obj
    try {
      obj = JSON.parse(payload)
    } catch {
      throw Error('流式事件异常，已保留原稿')
    }
    if (obj.error || ['error', 'response.failed', 'response.incomplete'].includes(obj.type))
      throw Error('流式请求未完成')
    let delta
    if (responses) {
      if (obj.type === 'response.output_text.delta') delta = obj.delta
      if (obj.type === 'response.completed') {
        if (obj.response?.status !== 'completed') throw Error('响应未正常结束')
        metadata = obj.response
        complete = true
      }
    } else {
      if (obj.model) {
        if (metadata.model && obj.model !== metadata.model) throw Error('流式响应的模型发生变化')
        metadata.model = obj.model
      }
      if (obj.usage) metadata.usage = obj.usage
      if (obj.reasoning_effort) metadata.reasoning_effort = obj.reasoning_effort
      const item = obj.choices?.find((x) => !x.index)
      if (item?.finish_reason && item.finish_reason !== 'stop') throw Error('输出被截断，已保留原稿')
      if (item?.finish_reason === 'stop') finished = true
      delta = item?.delta?.content
    }
    if (typeof delta === 'string' && delta) {
      answer += delta
      emit({ delta })
    }
  }
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > 16000000) throw Error('流式返回过大')
    pending += decoder.decode(chunk, { stream: true })
    const lines = pending.split(/\r?\n/)
    pending = lines.pop()
    for (const line of lines) {
      if (!line) event()
      else if (line.startsWith('data:')) parts.push(line.slice(5).trimStart())
    }
    if (complete) break
  }
  if (!complete) throw Error('流式连接提前中断，已保留原稿')
  if (responses) return metadata
  return { ...metadata, choices: [{ message: { content: answer } }] }
}
module.exports = { antigravityStream, readSSE }
