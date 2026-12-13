declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

declare module '*.css' {}

/** 由宿主页面注入模型服务配置，见 services/api/config.ts */
type ChatInitializeConfig = {
  endpoint: string
  apikey: string
  name: string
  system_prompt?: string
}

interface Window {
  initialize?: (config: ChatInitializeConfig) => void
}

/** Prism 语言包通过副作用注册到全局 Prism */
declare module 'prismjs/components/*' {}

/** KaTeX 化学公式扩展通过副作用注册到 KaTeX */
declare module 'katex/contrib/mhchem' {}
