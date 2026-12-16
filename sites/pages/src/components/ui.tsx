import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

const btnBase = 'inline-flex items-center justify-center rounded-lg border px-3.5 py-2 text-sm font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60'
export const btn = `${btnBase} border-[var(--br-line)] bg-white text-[var(--br-ink)] hover:border-[var(--br-red)]`
export const btnPrimary = `${btnBase} border-[var(--br-red)] bg-[var(--br-red)] text-white hover:brightness-95`

export function Crumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav className="mb-4 text-sm text-[var(--br-muted)]" aria-label="Breadcrumb">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`}>
          {i > 0 ? ' › ' : null}
          {item.to ? <Link to={item.to} className="font-semibold text-[var(--br-red)] no-underline">{item.label}</Link> : item.label}
        </span>
      ))}
    </nav>
  )
}

export function Tile({ to, name, desc, icon, soon = false, badge }: { to?: string; name: string; desc: string; icon: ReactNode; soon?: boolean; badge?: string }) {
  const className = `flex aspect-square flex-col justify-between rounded-2xl border bg-white p-6 text-[var(--br-ink)] no-underline shadow-sm transition hover:-translate-y-0.5 hover:border-[var(--br-red)] hover:shadow-[0_8px_24px_rgba(200,16,46,.15)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--br-red)] max-sm:rounded-xl max-sm:p-3.5 ${soon ? 'border-dashed border-[var(--br-line)] shadow-none hover:translate-y-0 hover:shadow-none' : 'border-[var(--br-line)]'}`
  const body = (
    <>
      <div className={`flex size-16 items-center justify-center rounded-[14px] max-sm:size-11 max-sm:rounded-[10px] ${soon ? 'bg-[#E5E7EB] text-[#9CA3AF]' : 'bg-[var(--br-red)] text-white'}`}>
        <div className="size-[34px] max-sm:size-6">{icon}</div>
      </div>
      <div>
        <div className={`text-xl font-bold max-sm:text-base ${soon ? 'text-[#9CA3AF]' : ''}`}>{name}{badge ? <span className="ml-1.5 inline-block rounded-full bg-[#9CA3AF] px-2 py-px align-middle text-xs font-bold whitespace-nowrap text-white">{badge}</span> : null}</div>
        <div className="mt-1 text-sm text-[var(--br-muted)] max-sm:text-xs">{desc}</div>
      </div>
    </>
  )
  if (!to) return <div className={className}>{body}</div>
  return <Link to={to} className={className}>{body}</Link>
}

export function StatCard({ k, v, s, tone = '' }: { k: string; v: ReactNode; s?: ReactNode; tone?: 'hot' | 'alert' | 'ok' | 'warn' | 'hi' | 'wa' | '' }) {
  const valueColor = tone === 'hot' || tone === 'hi' || tone === 'alert' ? 'text-[var(--br-bad)]' : tone === 'ok' ? 'text-[var(--br-good)]' : tone === 'warn' || tone === 'wa' ? 'text-[var(--br-warn)]' : ''
  const border = tone === 'hot' ? 'border-[var(--br-red)]' : 'border-[var(--br-line)]'
  return (
    <div className={`rounded-[14px] border bg-white px-4 py-3.5 ${border}`}>
      <div className="text-[13px] font-bold uppercase tracking-wide text-[var(--br-muted)]">{k}</div>
      <div className={`mt-1 text-4xl font-extrabold leading-none max-sm:text-3xl ${valueColor}`}>{v}</div>
      {s ? <div className="mt-1 min-h-[18px] text-[13px] text-[var(--br-muted)]">{s}</div> : null}
    </div>
  )
}

export function EmptyState({ title, detail, bad = false }: { title: string; detail?: string; bad?: boolean }) {
  return (
    <div className={`mb-4 rounded-[14px] border px-5 py-6 text-lg font-bold ${bad ? 'border-[var(--br-bad)] bg-[var(--br-bad-bg)] text-[var(--br-bad)]' : 'border-[var(--br-line)] bg-white'}`} role="status">
      {title}
      {detail ? <small className={`mt-1.5 block text-[13px] font-normal ${bad ? 'text-[#7f1d1d]' : 'text-[var(--br-muted)]'}`}>{detail}</small> : null}
    </div>
  )
}

export function Note({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'warn' | 'bad' | 'ok' | 'pace' }) {
  const tone = kind === 'warn' ? 'bg-[var(--br-warn-bg)] text-[var(--br-warn)]' : kind === 'bad' ? 'bg-[var(--br-bad-bg)] font-semibold text-[var(--br-bad)]' : kind === 'ok' ? 'bg-[var(--br-good-bg)] text-[var(--br-good)]' : kind === 'pace' ? 'bg-[#F3F4F6] text-[#1F2937]' : 'bg-[var(--br-info-bg)] text-[var(--br-info)]'
  return <div className={`mb-2.5 rounded-[10px] px-3.5 py-2.5 text-sm ${tone}`}>{children}</div>
}

export function Panel({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-4 rounded-[14px] border border-[var(--br-line)] bg-white p-4">
      {title ? <h3 className="mb-1 text-base font-extrabold">{title}</h3> : null}
      {hint ? <p className="mb-3 text-[13px] text-[var(--br-muted)]">{hint}</p> : null}
      {children}
    </section>
  )
}
