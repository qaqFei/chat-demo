import { translate, type TranslationMessage } from '../../i18n/index.js'
import { readServerSentEvents } from './sse.js'
import { getApiConfig } from './config.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  MessageStreamEvent,
  MessageUsage,
  StopReason,
} from './types.js'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在正常结束前断开 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

const chatCompletionsUrl = (endpoint: string) =>
  /\/chat\/completions\/?$/.test(endpoint) ? endpoint : `${endpoint}/chat/completions`

const toUsage = (value: unknown): MessageUsage | undefined => {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  const usage = value as Record<string, unknown>
  const input = usage.prompt_tokens
  const output = usage.completion_tokens
  if (typeof input !== 'number' || typeof output !== 'number') {
    return undefined
  }
  return {
    input_tokens: input,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: output,
  }
}

const stopReason = (reason: unknown): StopReason =>
  reason === 'length' ? 'max_tokens' : reason === 'content_filter' ? 'refusal' : 'end_turn'

const readDelta = (value: unknown) => {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  return value as Record<string, unknown>
}

/**
 * POST {endpoint}/chat/completions（stream: true），把 OpenAI 兼容的增量转换成
 * 应用内部使用的流式事件。推理内容（reasoning_content / reasoning）作为思考块输出。
 */
export async function* streamMessage(
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const config = getApiConfig()
  if (!config?.endpoint || !config.apikey || !config.name) {
    throw new ApiError('protocol', {
      key: 'apiNotInitialized',
    })
  }

  const messages = body.system
    ? [{ role: 'system' as const, content: body.system }, ...body.messages]
    : body.messages
  const response = await request(chatCompletionsUrl(config.endpoint), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      AccessToken: config.apikey,
      model: config.name,
      messages,
      stream: true,
      thinking: { type: body.thinking ? 'enabled' : 'disabled' },
    }),
    signal,
  })

  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }

  yield { type: 'message_start', message: { id: '', model: config.name } }

  let blockIndex = 0
  let thinkingIndex: number | null = null
  let textIndex: number | null = null
  let usage: MessageUsage | undefined
  let finish: StopReason = 'end_turn'

  const closeThinking = function* () {
    if (thinkingIndex !== null) {
      yield { type: 'content_block_stop' as const, index: thinkingIndex }
      thinkingIndex = null
      blockIndex += 1
    }
  }
  const closeText = function* () {
    if (textIndex !== null) {
      yield { type: 'content_block_stop' as const, index: textIndex }
      textIndex = null
      blockIndex += 1
    }
  }

  for await (const { data } of readServerSentEvents(response.body, signal)) {
    if (data === '[DONE]') {
      break
    }
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    const chunk = payload as Record<string, unknown>
    usage = toUsage(chunk.usage) ?? usage
    const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined
    if (typeof choice !== 'object' || choice === null) {
      continue
    }
    const delta = readDelta((choice as Record<string, unknown>).delta)
    if (!delta) {
      continue
    }

    const reasoning =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : ''
    if (reasoning) {
      if (textIndex !== null) {
        yield* closeText()
      }
      if (thinkingIndex === null) {
        thinkingIndex = blockIndex
        yield {
          type: 'content_block_start',
          index: thinkingIndex,
          content_block: { type: 'thinking', thinking: '', signature: '' },
        }
      }
      yield {
        type: 'content_block_delta',
        index: thinkingIndex,
        delta: { type: 'thinking_delta', thinking: reasoning },
      }
    }

    const content = typeof delta.content === 'string' ? delta.content : ''
    if (content) {
      if (thinkingIndex !== null) {
        yield* closeThinking()
      }
      if (textIndex === null) {
        textIndex = blockIndex
        yield {
          type: 'content_block_start',
          index: textIndex,
          content_block: { type: 'text', text: '' },
        }
      }
      yield {
        type: 'content_block_delta',
        index: textIndex,
        delta: { type: 'text_delta', text: content },
      }
    }

    const reason = (choice as Record<string, unknown>).finish_reason
    if (reason) {
      finish = stopReason(reason)
    }
  }

  yield* closeThinking()
  yield* closeText()
  yield {
    type: 'message_delta',
    delta: { stop_reason: finish, stop_sequence: null },
    usage,
  }
  yield { type: 'message_stop' }
}
