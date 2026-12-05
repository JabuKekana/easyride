import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { MessageCircle, Send } from 'lucide-react'
import { api } from '../lib/api'
import type { JobMessage } from '../lib/types'
import { formatDate } from '../lib/utils'

interface JobChatProps {
  jobId: string
  driverToken?: string | null
  jobToken?: string | null
  open: boolean
  quickReplies?: string[]
}

export function JobChat({ jobId, driverToken, jobToken, open, quickReplies = [] }: JobChatProps) {
  const [messages, setMessages] = useState<JobMessage[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await api<{ messages: JobMessage[] }>(`/jobs/${jobId}/messages`, { driverToken, jobToken })
      setMessages(data.messages)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load messages')
    }
  }, [driverToken, jobId, jobToken])

  useEffect(() => {
    if (!open) return
    const initial = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(() => void load(), 6000)
    return () => { window.clearTimeout(initial); window.clearInterval(timer) }
  }, [load, open])

  async function sendMessage(value: string) {
    if (!value.trim()) return
    setSending(true)
    try {
      await api(`/jobs/${jobId}/messages`, { method: 'POST', body: { message: value }, driverToken, jobToken })
      setMessage('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message')
    } finally {
      setSending(false)
    }
  }

  function send(event: FormEvent) { event.preventDefault(); void sendMessage(message) }

  return (
    <section className="card chat-card" aria-labelledby="chat-heading">
      <div className="section-heading">
        <div><span className="eyebrow">Trip messages</span><h2 id="chat-heading"><MessageCircle size={21} /> Job chat</h2></div>
        <span className="live-label">Updates every 6s</span>
      </div>
      <div className="messages" aria-live="polite">
        {messages.length === 0 ? <p className="empty-copy">No messages yet. Use chat for pickup details and trip updates.</p> : messages.map((item) => (
          <article className={`message message--${item.sender_role.toLowerCase()}`} key={item.id}>
            <strong>{item.sender_role === 'DRIVER' ? 'Driver' : 'Rider / sender'}</strong>
            <p>{item.message}</p>
            <time>{formatDate(item.created_at)}</time>
          </article>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {open && quickReplies.length > 0 && <div className="quick-replies" aria-label="Quick replies">{quickReplies.map((reply) => <button type="button" key={reply} onClick={() => void sendMessage(reply)} disabled={sending}>{reply}</button>)}</div>}
      {open && <form className="chat-form" onSubmit={send}>
        <label className="sr-only" htmlFor={`chat-${jobId}`}>Message</label>
        <input id={`chat-${jobId}`} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={500} placeholder="Type a message…" />
        <button className="icon-button" type="submit" disabled={sending || !message.trim()} aria-label="Send message"><Send size={19} /></button>
      </form>}
    </section>
  )
}
