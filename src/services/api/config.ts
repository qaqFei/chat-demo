/** 运行时注入的模型服务配置；只保存在内存中，不写入 localStorage。 */
export type ApiConfig = {
  endpoint: string
  apikey: string
  name: string
  system_prompt?: string
}

let config: ApiConfig | null = null

const normalizeEndpoint = (endpoint: string) => endpoint.replace(/\/+$/, '')

/** 由页面上的 window.initialize 调用，切换配置不需要刷新页面。 */
export const initializeApi = (value: ApiConfig) => {
  config = {
    endpoint: normalizeEndpoint(value.endpoint ?? ''),
    apikey: value.apikey ?? '',
    name: value.name ?? '',
    system_prompt: value.system_prompt ?? '',
  }
}

export const getApiConfig = (): ApiConfig | null => config

export const isApiConfigured = (): boolean =>
  Boolean(config?.endpoint && config.apikey && config.name)
