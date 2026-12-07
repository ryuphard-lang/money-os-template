import { yen } from '../supabase.js'
import { addMonths, md, monthShort, diffText, cycleWarnings, cycleDates } from '../lib/money.js'
import { Detail, Money, MonthNav, Empty } from './ui.jsx'

function Delta({ now, prev, invert }) {
  const d = diffText(now, prev)
  if (!d) return null
  const good = invert ? d.diff < 0 : d.diff > 0
  return (
    <span className={'delta ' + (good ? 'up' : 'down')}>
      前月比 {d.diff > 0 ? '+' : '−'}
      {yen(Math.abs(d.diff))}
      {d.pct != null ? `（${d.pct > 0 ? '+' : ''}${d.pct}%）` : ''}
    </span>
  )
}

export default function Summary({ state, proj, cycle, onSelectMonth, onOpenUsage, onOpenIncome, onOpenSettings, onView }) {
  if (!cycle) return <Empty>読み込み中…</Empty>
  const prev = proj.byMonth[addMonths(cycle.month, -1)]
  const d = cycle.dates
  const warns = cycleWarnings(state, cycle, proj)
  const s = state.settings
  const nextCycle = proj.byMonth[addMonths(cycle.month, 1)]

  return (
    <div className="view-grid">
      <section className="card hero">
        <div className="hero-top">
          <span className="pill accent">{monthShort(cycle.month)}使用分サイクル</span>
          <span className="pill">{md(d.mainCardDue)} メインカード ・ {md(d.subCardDue)} サブカード まで</span>
          {cycle.locked && <span className="pill strong">実績</span>}
          <span className="hero-nav">
            <MonthNav month={cycle.month} onChange={onSelectMonth} />
          </span>
        </div>

        <div className="summary-head">
          <div className="hero-amount">
            <div className="hero-label">{md(cycle.lastDate || d.subCardDue)}時点の残高（2口座合計）</div>
            <div className={'hero-num' + (cycle.closing < 0 ? ' over' : '')}>
              <span className="yen">¥</span>
              {Math.abs(cycle.closing).toLocaleString('ja-JP')}
            </div>
            <div className="hero-footline">
              <Delta now={cycle.closing} prev={prev?.closing} />
              <span className="pill">最低キープ {yen(s.minKeep)}</span>
            </div>

            <div className="hero-used">
              <span>前回 {yen(cycle.opening)}</span>
              <span className="slash">＋</span>
              <span className="plus">入金 {yen(cycle.income.net)}</span>
              <span className="slash">−</span>
              <span>
                カード・契約 {yen(Number(cycle.mainCard?.amount || 0) + Number(cycle.subCard?.amount || 0) + Number(cycle.partner || 0))}
              </span>
              {cycle.otherOut > 0 && (
                <>
                  <span className="slash">−</span>
                  <span>その他 {yen(cycle.otherOut)}</span>
                </>
              )}
            </div>
          </div>

          <div className="acc-chips">
            {state.accounts.map((a) => {
              const v = Number(cycle.closingBalances?.[a.id] || 0)
              return (
                <div className="acc-chip" key={a.id}>
                  <span className="acc-dot" data-acc={a.id} aria-hidden="true" />
                  <span className="acc-k">{a.short || a.name}</span>
                  <span className={'acc-v' + (v < 0 ? ' neg' : '')}>
                    {v < 0 ? '−' : ''}
                    {yen(Math.abs(v))}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <Detail summary="支払い総額の内訳" meta={`${yen(cycle.payTotal)}`}>
          <div className="lines">
            <div className="line">
              <div className="line-main">
                <div className="line-name">サブカード</div>
                <div className="line-meta">{md(d.subCardDue)} ・ メイン銀行</div>
              </div>
              <div className="row-amt">{yen(cycle.subCard?.amount)}</div>
            </div>
            <div className="line">
              <div className="line-main">
                <div className="line-name">メインカード</div>
                <div className="line-meta">{md(d.mainCardDue)} ・ サブ銀行</div>
              </div>
              <div className="row-amt">{yen(cycle.mainCard?.amount)}</div>
            </div>
            <div className="line">
              <div className="line-main">
                <div className="line-name">現金（財布）</div>
                <div className="line-meta">口座外・月の利用見込み</div>
              </div>
              <div className="row-amt">{yen(cycle.cash)}</div>
            </div>
            <div className="line strong">
              <div className="line-main">
                <div className="line-name">パートナーへ（契約分）</div>
                <div className="line-meta">{md(d.incomeDue)} ・ 税抜報酬と制作費の10%＋消費税</div>
              </div>
              <div className="row-amt">{yen(cycle.partner)}</div>
            </div>
            <div className="line strong">
              <div className="line-main">
                <div className="line-name">支払い総額</div>
              </div>
              <div className="row-amt">{yen(cycle.payTotal)}</div>
            </div>
          </div>
        </Detail>

        <div className="hero-actions">
          <button type="button" className="btn primary" onClick={onOpenUsage}>
            ＋ 利用を記録
          </button>
          <button type="button" className="btn ghost" onClick={onOpenIncome}>
            ＋ 売上を追加
          </button>
          <button type="button" className="btn ghost" onClick={() => onView('monthly')}>
            月別の収支へ
          </button>
        </div>
      </section>

      {/* 今月の内訳 */}
      <section className="card">
        <div className="card-head">
          <span className="card-title">今月の内訳</span>
          <span className="card-sub">{monthShort(cycle.month)}使用分 ・ 入金と支払い</span>
        </div>
        <div className="hero-split five">
          <div className="mini">
            <div className="mini-label">入金見込み（{md(d.incomeDue)}）</div>
            <div className="mini-num income">{yen(cycle.income.net)}</div>
            <div className="mini-sub">
              <Delta now={cycle.income.net} prev={prev?.income.net} />
              {!prev && (cycle.income.locked ? '実績' : '源泉控除後')}
            </div>
          </div>
          <div className="mini">
            <div className="mini-label">自分の利用分</div>
            <div className="mini-num">{yen(cycle.ownUsage)}</div>
            <div className="mini-sub">
              <Delta now={cycle.ownUsage} prev={prev?.ownUsage} invert />
            </div>
          </div>
          <div className="mini">
            <div className="mini-label">パートナーへ（契約分）</div>
            <div className="mini-num">{yen(cycle.partner)}</div>
            <div className="mini-sub">税抜報酬・制作費の10%＋消費税</div>
          </div>
          <div className="mini">
            <div className="mini-label">支払い総額</div>
            <div className="mini-num">{yen(cycle.payTotal)}</div>
            <div className="mini-sub">利用分 ＋ 契約分</div>
          </div>
          <div className="mini">
            <div className="mini-label">差引（入金 − 支払い）</div>
            <div className={'mini-num ' + (cycle.net < 0 ? 'over' : 'good')}>{yen(cycle.net)}</div>
            <div className="mini-sub">現金 {yen(cycle.cash)} は口座外</div>
          </div>
        </div>
      </section>

      {/* 5サイクルの残高見通し */}
      <section className="card">
        <div className="card-head">
          <span className="card-title">残高の見通し（{proj.cycles.length}サイクル）</span>
          <span className="card-sub">{proj.months[0]} 〜 {proj.months[proj.months.length - 1]}</span>
        </div>
        <div className="cy-strip">
          {proj.cycles.map((c) => {
            const active = c.month === cycle.month
            const below = c.closing < (s.minKeep || 0)
            return (
              <button
                key={c.month}
                type="button"
                className={'cy-item' + (active ? ' on' : '')}
                onClick={() => onSelectMonth(c.month)}
                aria-pressed={active}
              >
                <span className="cy-m">{monthShort(c.month)}使用分</span>
                <span className={'cy-v' + (below ? ' over' : '')}>{yen(c.closing)}</span>
                <span className="cy-d">{c.closed ? `${md(c.lastDate)}時点` : `${md(c.subCardDue || c.dates.subCardDue)} 支払い後`}</span>
                {c.short.length > 0 && <span className="cy-flag">不足</span>}
              </button>
            )
          })}
        </div>
        <div className="cy-foot">
          <span>起点（{md(proj.anchor.date)} 前回の支払い後）{yen(proj.startTotal)}</span>
          <span>最低キープ {yen(s.minKeep)}</span>
          {nextCycle && <span>次の {monthShort(nextCycle.month)} は {yen(nextCycle.closing)}</span>}
        </div>
        <Detail summary="この予測の前提" meta="入金・カード・契約分">
          <ul className="notes">
            <li>入金は翌月末（{monthShort(addMonths(cycle.month, 1))}末日）に、メイン銀行へ入る想定です。</li>
            <li>メインカードは{state.cards.find((c) => c.id === 'mainCard')?.closeDay >= 31 ? '末日締め・翌月27日' : '10日締め'}引き落とし（サブ銀行）、サブカードは10日締め・翌月4日引き落とし（メイン銀行）。</li>
            {Number(state.cards.find((c) => c.id === 'subCard')?.budgetMonthly || 0) > 0 && (
              <li>サブカードは月の予算 {yen(state.cards.find((c) => c.id === 'subCard')?.budgetMonthly)} を「見込み予算」として、使い切らなかった分も支払いとして計上しています。</li>
            )}
            <li>現金 {yen(s.cashPlan)} は「自分の利用分」に表示しますが、口座残高の連鎖には入れていません。</li>
            <li>銀行休業日（土日）は翌営業日で計算しています（祝日は考慮していません）。</li>
            <li>起点は本人の銀行画面で確認した実残高（{proj.anchor.date} メイン銀行 ¥{Number(proj.anchor.balances.mainBank || 0).toLocaleString('ja-JP')}・サブ銀行 ¥{Number(proj.anchor.balances.subBank || 0).toLocaleString('ja-JP')}）です。</li>
            <li>締め済みの月（実績）は、設定した起点の残高から動かさず、そのサイクルだけを別に組み立てて表示します。</li>
          </ul>
        </Detail>
      </section>

      {/* 今月の確認事項 */}
      <section className="card">
        <div className="card-head">
          <span className="card-title">この月の確認事項</span>
          <span className="card-sub">{warns.length} 件</span>
        </div>
        {warns.length === 0 ? (
          <p className="empty">確認が必要な項目はありません。</p>
        ) : (
          <ul className="warn-list">
            {warns.map((w, i) => (
              <li key={i} className={'warn ' + w.level}>
                <span className="warn-dot" aria-hidden="true" />
                <span>{w.text}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="hero-actions tight">
          <button type="button" className="btn ghost" onClick={() => onView('cards')}>
            カード明細と照合
          </button>
          <button type="button" className="btn ghost" onClick={onOpenSettings}>
            口座残高を更新
          </button>
        </div>
      </section>
    </div>
  )
}
