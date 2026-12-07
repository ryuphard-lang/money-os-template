import { yen } from '../supabase.js'
import { md, monthShort, addMonths, statementBreakdown, cycleWarnings } from '../lib/money.js'
import { Detail, MonthNav, Empty } from './ui.jsx'

const KIND_LABEL = {
  income: '入金',
  partner: '契約分',
  mainCard: 'メインカード',
  subCard: 'サブカード',
  other: 'その他',
  withdraw: '現金引出',
  transfer: '口座間移動',
  cover: '口座間移動',
}

function AccountRow({ entry, state, temporary }) {
  const accs = state.accounts
  const negative = Object.values(entry.balances || {}).some((v) => v < 0)
  return (
    <tr className={'tl-row ' + entry.kind}>
      <td className="tl-date">
        <span className="tl-d">{md(entry.date)}</span>
        <span className="tl-k">{KIND_LABEL[entry.kind] || ''}</span>
      </td>
      <td className="tl-label">
        {entry.label}
        {entry.delta !== 0 && (
          <span className={'tl-delta ' + (entry.delta > 0 ? 'plus' : 'minus')}>
            {entry.delta > 0 ? '+' : '−'}
            {yen(Math.abs(entry.delta))}
          </span>
        )}
        {temporary && negative && <span className="pill xs">一時</span>}
      </td>
      {accs.map((a) => (
        <td key={a.id} className={'num' + (entry.balances[a.id] < 0 ? ' neg' : '')}>
          {entry.balances[a.id] < 0 ? '−' : ''}
          {yen(Math.abs(entry.balances[a.id] || 0))}
        </td>
      ))}
      <td className="num strong">{entry.total < 0 ? '−' : ''}{yen(Math.abs(entry.total || 0))}</td>
    </tr>
  )
}

export default function Monthly({ state, proj, cycle, onSelectMonth, onOpenUsage, onOpenIncome, onOpenStatement, onOpenSettings }) {
  if (!cycle) return <Empty>読み込み中…</Empty>
  const inc = cycle.income
  const prev = proj.byMonth[addMonths(cycle.month, -1)]
  const s = state.settings
  const rak = cycle.mainCard ? statementBreakdown(state, cycle.mainCard, proj.extraUsage || []) : null
  const sai = cycle.subCard ? statementBreakdown(state, cycle.subCard, proj.extraUsage || []) : null
  const warns = cycleWarnings(state, cycle, proj)
  const openBalances = cycle.timeline?.[0]?.before || proj.anchor.balances
  const dipDates = new Set((cycle.dips || []).map((d) => d.date))

  return (
    <div className="view-grid">
      <div className="view-head">
        <div>
          <div className="vh-title">{cycle.label} 売上・使用分</div>
          <div className="vh-sub">
            {md(cycle.dates.incomeDue)}の入金・{md(cycle.mainCardDue || cycle.dates.mainCardDue)}のメインカードから、{md(cycle.subCardDue || cycle.dates.subCardDue)}のサブカード支払いまで
            {cycle.closed && '（締め済み・実績）'}
          </div>
        </div>
        <MonthNav month={cycle.month} onChange={onSelectMonth} />
      </div>

      <div className="two-col">
        {/* 収入 */}
        <section className="card">
          <div className="card-head">
            <span className="card-title">収入</span>
            <button type="button" className="mini-btn" onClick={onOpenIncome}>
              ＋ 売上を追加
            </button>
          </div>
          <div className="big-line">
            <div>
              <div className="big-label">入金見込み（{md(cycle.dates.incomeDue)}・メイン銀行）</div>
              <div className="big-num income">{yen(inc.net)}</div>
              <div className="big-sub">{inc.locked ? inc.note : '源泉控除後・パートナーへの支払前'}</div>
            </div>
          </div>

          {inc.locked ? (
            <p className="hint">{monthShort(cycle.month)}分は実績のため、内訳の編集はできません（設定で解除できます）。</p>
          ) : (
            <Detail summary="入金の内訳" meta={`税・源泉`} defaultOpen>
              <div className="lines">
                <Line label={`${monthShort(cycle.month)} 固定報酬`} meta="毎月の報酬・税抜" amount={inc.fixed} />
                {inc.invoices.filter((i) => i.kind !== '立替').map((i) => (
                  <Line
                    key={i.id}
                    label={`${i.title}（${i.client}）`}
                    meta={`${i.kind}・${i.status}・税抜`}
                    amount={Number(i.unitPrice) * Number(i.qty || 1)}
                  />
                ))}
                {!inc.productionReal && (
                  <Line label="まだ登録されていない単発案件の見込み" meta="未登録案件・請求書には含めません" amount={inc.production} muted />
                )}
                <Line label={`消費税 ${Math.round(s.taxRate * 100)}%`} meta="報酬・制作費に加算" amount={inc.tax} />
                <Line label={`源泉徴収 ${(s.withholdingRate * 100).toFixed(2)}%`} meta={`制作費 ${yen(inc.production)} に対して`} amount={-inc.withholding} />
                {inc.reimb > 0 && <Line label="立替" meta="税・源泉の対象外" amount={inc.reimb} />}
                {inc.other > 0 && <Line label="その他の入金" amount={inc.other} />}
                <Line label="入金見込み" amount={inc.net} strong />
              </div>
            </Detail>
          )}
        </section>

        {/* 支出 */}
        <section className="card">
          <div className="card-head">
            <span className="card-title">支出</span>
            <button type="button" className="mini-btn" onClick={onOpenUsage}>
              ＋ 利用を追加
            </button>
          </div>
          <div className="big-line">
            <div>
              <div className="big-label">自分の利用分・支払い見込み</div>
              <div className="big-num accent">{yen(cycle.ownUsage)}</div>
              <div className="big-sub">登録済みの分割・サブスク・固定費を反映</div>
            </div>
          </div>

          <div className="card-pair">
            <button type="button" className="pair" onClick={() => onOpenStatement('subCard', cycle.dates.subCardStatement)}>
              <span className="pair-k">サブカード</span>
              <span className="pair-d">{md(cycle.dates.subCardDue)}</span>
              <span className="pair-v">{yen(cycle.subCard?.amount)}</span>
            </button>
            <button type="button" className="pair" onClick={() => onOpenStatement('mainCard', cycle.dates.mainCardStatement)}>
              <span className="pair-k">メインカード</span>
              <span className="pair-d">{md(cycle.dates.mainCardDue)}</span>
              <span className="pair-v">{yen(cycle.mainCard?.amount)}</span>
            </button>
          </div>

          {sai && (
            <Detail summary={`サブカード ${monthShort(cycle.dates.subCardStatement)}請求の内訳`} meta={`${sai.over ? '請求額オーバー' : yen(cycle.subCard.amount)}`} defaultOpen>
              <div className="lines">
                <Line label="サブスク・固定費" amount={sai.fixed} />
                <Line label="分割" meta={`${sai.insts?.length || 0}件`} amount={sai.installments} />
                <Line label="登録した利用" meta={`${sai.rows.length}件（うち計上ON）`} amount={sai.entered} />
                <Line
                  label={cycle.subCard.authoritative ? '明細未登録分（サイト請求額との差）' : '通常利用枠の未入力分'}
                  meta={cycle.subCard.authoritative ? '公式請求額を優先' : '予算のうち、まだ使っていない枠'}
                  amount={sai.rest}
                  muted
                />
                <Line label="請求額" amount={Number(cycle.subCard.amount)} strong />
              </div>
            </Detail>
          )}

          {rak && (
            <Detail summary={`メインカード ${monthShort(cycle.dates.mainCardStatement)}請求の内訳`} meta={cycle.mainCard.status}>
              <div className="lines">
                <Line label="分割" meta={`${rak.insts?.length || 0}件`} amount={rak.installments} />
                <Line label="サブスク・固定費" amount={rak.fixed} />
                <Line label="登録した利用" meta={`${rak.rows.length}件`} amount={rak.entered} />
                {rak.other > 0 && <Line label="入力済み（移行分）" amount={rak.other} muted />}
                {rak.fee > 0 && <Line label="再振替手数料" amount={rak.fee} />}
                <Line label="通常利用枠の未入力分" amount={rak.rest} muted />
                <Line label="請求額" meta={cycle.mainCard.status} amount={Number(cycle.mainCard.amount)} strong />
              </div>
            </Detail>
          )}

          <div className="lines">
            <Line label="現金（財布）" meta="口座残高の連鎖には入れない" amount={cycle.cash} />
            <Line label="パートナーへ（契約分）" meta={`${md(cycle.dates.incomeDue)} 支払（仮）`} amount={cycle.partner} />
            <Line label="支払い総額" amount={cycle.payTotal} strong />
            <Line label="差引（入金 − 支払い）" amount={cycle.net} strong tone={cycle.net >= 0 ? 'good' : 'over'} />
          </div>
        </section>
      </div>

      {/* サイクル一覧 */}
      <section className="card">
        <div className="card-head">
          <span className="card-title">支払いサイクル一覧</span>
          <span className="card-sub">メインカードとサブカードの支払いを終える日で締める</span>
        </div>
        <div className="scroll-x">
          <table className="cmp">
            <thead>
              <tr>
                <th className="cmp-h">お金の動き</th>
                {proj.cycles.map((c) => (
                  <th key={c.month} className={c.month === cycle.month ? 'on' : ''}>
                    {monthShort(c.month)}使用分
                    {c.closed && <span className="cmp-th-sub">実績</span>}
                    <span className="cmp-th-sub">〜{md(c.subCardDue || c.dates.subCardDue)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <Row5 label="前回の支払い後" cycles={proj.cycles} pick={(c) => c.opening} active={cycle.month} />
              <Row5 label="報酬・入金" cycles={proj.cycles} pick={(c) => c.income.net} active={cycle.month} tone="income" />
              <Row5 label="パートナーへ" cycles={proj.cycles} pick={(c) => -c.partner} active={cycle.month} tone="minus" />
              <Row5 label="メインカード" cycles={proj.cycles} pick={(c) => -Number(c.mainCard?.amount || 0)} active={cycle.month} tone="minus" />
              <Row5 label="サブカード" cycles={proj.cycles} pick={(c) => -Number(c.subCard?.amount || 0)} active={cycle.month} tone="minus" />
              <Row5 label="その他の出金" cycles={proj.cycles} pick={(c) => -c.otherOut} active={cycle.month} tone="minus" />
              <tr className="cmp-total">
                <th>支払い後の最終残高</th>
                {proj.cycles.map((c) => (
                  <td key={c.month} className={(c.month === cycle.month ? 'on ' : '') + (c.closing < s.minKeep ? 'over' : '')}>
                    {yen(c.closing)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="cy-foot">
          <span>
            締め済みの月（実績）は「実績」の印が付き、その月だけの入金・支払いで組み立てます。
          </span>
          <span>{proj.months[0]} 以降は {proj.anchor.date} の実残高 {yen(proj.startTotal)} を起点に計算しています。現金 {yen(s.cashPlan)} は「自分の利用分」に含めていますが、残高の連鎖には入れていません。</span>
        </div>
      </section>

      {/* 口座の動き */}
      <section className="card">
        <div className="card-head">
          <span className="card-title">口座の動き（{monthShort(cycle.month)}使用分）</span>
          <span className="card-sub">
            {state.accounts.map((a) => a.short || a.name).join(' / ')} / 2口座の合計
          </span>
        </div>
        <div className="scroll-x">
          <table className="tl">
            <thead>
              <tr>
                <th>予定</th>
                <th>内容</th>
                {state.accounts.map((a) => (
                  <th key={a.id} className="num">
                    {a.name}
                  </th>
                ))}
                <th className="num">2口座の合計</th>
              </tr>
            </thead>
            <tbody>
              <tr className="tl-open">
                <td className="tl-date">{md(cycle.openingDate || proj.anchor.date)}</td>
                <td className="tl-label">前回の支払い後</td>
                {state.accounts.map((a) => (
                  <td key={a.id} className={'num' + ((openBalances[a.id] || 0) < 0 ? ' neg' : '')}>
                    {(openBalances[a.id] || 0) < 0 ? '−' : ''}
                    {yen(Math.abs(openBalances[a.id] || 0))}
                  </td>
                ))}
                <td className="num strong">{yen(cycle.opening)}</td>
              </tr>
              {cycle.timeline.map((t, i) => (
                <AccountRow key={i} entry={t} state={state} temporary={dipDates.has(t.date)} />
              ))}
            </tbody>
          </table>
        </div>
        {cycle.short.length > 0 ? (
          <div className="alert warn">
            <b>支払いの対策</b>
            {cycle.short.map((i, k) => (
              <p key={k}>
                {md(i.date)}の支払い後、2口座の合計が {yen(i.amount)} 不足します。
                メインカードの支払いを入金（{md(cycle.dates.incomeDue)}）の後にずらすか、支出を減らしてください。
              </p>
            ))}
          </div>
        ) : (
          <div className="alert good">
            このサイクルは、支払い後に {yen(cycle.closing)} 残ります（不足しません）。
          </div>
        )}
        {cycle.short.length === 0 && cycle.dips?.length > 0 && (
          <div className="alert info">
            <b>参考・一時的なマイナス</b>
            {cycle.dips.map((d, k) => (
              <p key={k}>
                {md(d.date)}に{state.accounts.find((a) => a.id === d.account)?.name}が一時的に {yen(d.amount)} マイナスになりますが、
                {d.recoverDate ? `${md(d.recoverDate)}の入金` : 'サイクル内の入金'}で戻ります。支払い後は {yen(cycle.closing)} 残るので、対応は不要です。
              </p>
            ))}
          </div>
        )}
        {cycle.short.length === 0 && cycle.opening < 0 && (
          <div className="alert warn">
            起点の時点で2口座の合計が {yen(Math.abs(cycle.opening))} マイナスです。口座残高を更新してください。
          </div>
        )}
        <div className="hero-actions tight">
          <button type="button" className="btn ghost" onClick={onOpenSettings}>
            残高・入金日を編集
          </button>
        </div>
      </section>

      {warns.length > 0 && (
        <section className="card">
          <div className="card-head">
            <span className="card-title">この月の確認事項</span>
            <span className="card-sub">{warns.length} 件</span>
          </div>
          <ul className="warn-list">
            {warns.map((w, i) => (
              <li key={i} className={'warn ' + w.level}>
                <span className="warn-dot" aria-hidden="true" />
                <span>{w.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Line({ label, meta, amount, strong, muted, tone }) {
  const n = Number(amount) || 0
  return (
    <div className={'line' + (strong ? ' strong' : '')}>
      <div className="line-main">
        <div className="line-name">{label}</div>
        {meta && <div className="line-meta">{meta}</div>}
      </div>
      <div className={'row-amt' + (tone ? ' ' + tone : n < 0 ? ' minus' : '')}>
        {n < 0 ? '−' : ''}
        {yen(Math.abs(n))}
      </div>
    </div>
  )
}

function Row5({ label, cycles, pick, active, tone }) {
  return (
    <tr>
      <th>{label}</th>
      {cycles.map((c) => {
        const v = pick(c)
        return (
          <td key={c.month} className={(c.month === active ? 'on ' : '') + (tone || '') + (v < 0 ? ' minus' : '')}>
            {v === 0 ? '¥0' : (v < 0 ? '−' : '') + yen(Math.abs(v))}
          </td>
        )
      })}
    </tr>
  )
}
