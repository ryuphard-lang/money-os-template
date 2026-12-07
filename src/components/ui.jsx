import { useEffect, useRef } from 'react'
import { yen } from '../supabase.js'
import { addMonths, monthLabel } from '../lib/money.js'

/* モーダル（iPhone は下から出るシート、PC は中央ダイアログ） */
export function Modal({ title, subtitle, onClose, children, footer, wide, label }) {
  const ref = useRef(null)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (ref.current) ref.current.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={label || title} tabIndex={-1} ref={ref}>
        <span className="sheet-grab" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <div className="sheet-title">{title}</div>
            {subtitle && <div className="sheet-sub">{subtitle}</div>}
          </div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  )
}

/* セグメント（2〜4択のボタン列） */
export function Seg({ items, value, onChange, label }) {
  return (
    <div className="seg-group" role="group" aria-label={label}>
      {items.map((it) => {
        const v = typeof it === 'string' ? it : it.value
        const t = typeof it === 'string' ? it : it.label
        return (
          <button
            key={v}
            type="button"
            className={'seg-btn' + (value === v ? ' on' : '')}
            aria-pressed={value === v}
            onClick={() => onChange(v)}
          >
            {t}
          </button>
        )
      })}
    </div>
  )
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={'field' + (className ? ' ' + className : '')}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function Money({ value, tone, diff, className }) {
  const n = Number(value) || 0
  const cls = 'money' + (tone ? ' ' + tone : '') + (className ? ' ' + className : '')
  return (
    <span className={cls}>
      {diff && n > 0 ? '+' : ''}
      {yen(n)}
    </span>
  )
}

export function Detail({ summary, children, meta, defaultOpen }) {
  return (
    <details className="detail" {...(defaultOpen ? { open: true } : {})}>
      <summary>
        <span>{summary}</span>
        {meta && <span className="detail-meta">{meta}</span>}
      </summary>
      <div className="detail-body">{children}</div>
    </details>
  )
}

export function Bar({ value, max, tone }) {
  const p = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <span className="bar" role="img" aria-label={`${Math.round(p)}%`}>
      <i className={'bar-fill ' + (tone || '')} style={{ width: `${p}%` }} />
    </span>
  )
}

export function Empty({ children }) {
  return <p className="empty">{children}</p>
}

/* 使用月の送り */
export function MonthNav({ month, onChange, label }) {
  return (
    <div className="month-nav" role="group" aria-label={label || '使用月を切り替え'}>
      <button type="button" className="mn-btn" onClick={() => onChange(addMonths(month, -1))} aria-label="前の月">
        ‹
      </button>
      <span className="mn-label">{monthLabel(month)}</span>
      <button type="button" className="mn-btn" onClick={() => onChange(addMonths(month, 1))} aria-label="次の月">
        ›
      </button>
    </div>
  )
}
