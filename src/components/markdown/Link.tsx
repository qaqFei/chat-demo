import type { Image, Link as LinkNode } from 'mdast'
import { memo, type ReactNode } from 'react'

/** Markdown 中的链接只显示文字，不生成可点击的外部链接。 */
export const Link = memo(function Link({
  node,
  children,
}: {
  node: LinkNode
  children: ReactNode
}) {
  return <span title={node.title || undefined}>{children}</span>
})

/** Markdown 图片显示为纯文本地址，不生成可点击的外部链接。 */
export function ImageAsLink({ node }: { node: Image }) {
  return <span>{node.url}</span>
}
