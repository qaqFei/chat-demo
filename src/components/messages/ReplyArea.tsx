import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { useState } from 'react'
import {
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconThinkOutline16,
} from '../base/icons.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { getAreaTitle, type ReplyView, type Step } from '../../services/chat/view.js'
import { Markdown } from '../markdown/Markdown.js'
import styles from './ReplyArea.module.css'
import './thinking.markdown.css'

/** 思考过程的时间线：可折叠标题（正在思考 / 已思考（用时 N 秒）） */
export const ReplyArea = ({
  message,
  view,
  streaming,
  hasResponse,
}: {
  message: AssistantMessage
  view: ReplyView
  streaming: boolean
  hasResponse: boolean
}) => {
  const t = useTranslate()
  const [open, setOpen] = useState(true)
  if (view.steps.length === 0 && !(message.thinking && streaming)) {
    return null
  }
  const thinking = message.thinking ?? view.steps.some((step) => step.type === 'thinking')
  // 只要还有未结束的思考块，就不显示标题，避免「正在思考」这类前置标签
  const hasOpenThinking = view.steps.some(
    (step) =>
      step.type === 'thinking' &&
      step.blocks.some((block) => block.startedAt !== undefined && block.endedAt === undefined)
  )
  const title = thinking && !hasOpenThinking ? getAreaTitle(view, streaming, Date.now(), hasResponse) : null
  const stopped = !streaming && !hasResponse
  const titleActive = streaming && !hasResponse
  return (
    <div className={styles.area}>
      {title ? (
        <div className={styles.title} onClick={() => setOpen((value) => !value)}>
          <span className={clsx(styles.titleIcon, stopped && styles.stoppedIcon)}>
            <IconThinkOutline16 />
          </span>
          <span className={clsx(styles.titleText, titleActive && styles.shimmer)}>{title}</span>
          {open ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
        </div>
      ) : null}
      {open || !title ? (
        <div className={styles.steps}>
          {view.steps.map((step, index) => (
            <StepItem
              key={step.type === 'thinking' || step.type === 'text' ? step.key : index}
              step={step}
              message={message}
              streaming={streaming}
              isLast={index === view.steps.length - 1}
            />
          ))}
        </div>
      ) : null}
      {stopped ? <div className={styles.content}>{t('messageThinkStopped')}</div> : null}
    </div>
  )
}

const StepItem = ({
  step,
  message,
  streaming,
  isLast,
}: {
  step: Step
  message: AssistantMessage
  streaming: boolean
  isLast: boolean
}) => {
  if (step.type === 'thinking') {
    const lastBlock = step.blocks.at(-1)
    const thinking =
      streaming && lastBlock?.startedAt !== undefined && lastBlock.endedAt === undefined
    return (
      <div className={styles.content}>
        <Markdown
          content={step.blocks.map((block) => block.thinking).join('')}
          loading={thinking}
          cacheKey={`${message.id}-${step.key}`}
        />
      </div>
    )
  }
  if (step.type === 'text') {
    return (
      <div className={styles.content}>
        <Markdown
          content={step.markdown}
          loading={streaming && isLast}
          cacheKey={`${message.id}-${step.key}`}
        />
      </div>
    )
  }
  return null
}
