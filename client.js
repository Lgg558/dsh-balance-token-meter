/**
 * Browser half of the balance-token-meter bundle.
 *
 * It contributes one readout to the frame-wide `shell.bottom` seat, which the
 * layout reserves at the bottom-left of the window. The balance comes from the
 * same account Remote that Settings uses; token usage comes from the durable
 * `tokenUsage` Session projection of the Session open in the main view.
 */
window.__ModuleLoader__.load({
  id: 'dsh-balance-token-meter',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const SLOT = 'shell.bottom'
    const NS = 'balanceTokenMeter'
    const POLL_MS = 60000
    const USAGE_DEBOUNCE_MS = 1200
    const FOCUS_THROTTLE_MS = 5000

    const en = {
      balance: 'Balance',
      tokens: 'Session tokens',
      bonus: 'Bonus',
      input: 'Input',
      cacheRead: 'Cache read',
      cacheWrite: 'Cache write',
      output: 'Output',
      loadingShort: 'Loading…',
      signedOutShort: 'Signed out',
      failedShort: 'Unavailable',
      unavailableShort: 'Unavailable',
      staleShort: 'last known',
      loadingHint: 'Loading balance…',
      signedOutHint: 'Sign in to a DeepSeek account to view your balance.',
      failedHint: 'Balance is unavailable. Click to retry.',
      unavailableHint: 'Balance is unavailable in this environment.',
      staleHint: 'Could not refresh just now. Showing the last known balance; click to retry.',
      balanceLine: 'Balance: {value}',
      bonusLine: 'Bonus: {value}',
      tokensLine: 'Current session tokens: {value}',
      breakdownLine: 'Input {input} · Cache read {cacheRead} · Cache write {cacheWrite} · Output {output}',
      tokensUnavailableLine: 'Current session tokens: — (waiting for usage data)',
      refreshedAtLine: 'Updated {time}',
      refreshing: 'Refreshing balance…',
      clickToRefresh: 'Click to refresh the balance',
    }

    const zh = {
      balance: '余额',
      tokens: '本会话 Token',
      bonus: '赠金',
      input: '输入',
      cacheRead: '缓存读取',
      cacheWrite: '缓存写入',
      output: '输出',
      loadingShort: '加载中…',
      signedOutShort: '未登录',
      failedShort: '暂不可用',
      unavailableShort: '不可用',
      staleShort: '上次读数',
      loadingHint: '正在获取余额…',
      signedOutHint: '登录 DeepSeek 账号后即可查看余额。',
      failedHint: '余额暂时无法获取，点击重试。',
      unavailableHint: '当前环境无法获取余额。',
      staleHint: '刚刚刷新失败，显示的是上次成功获取的余额；点击重试。',
      balanceLine: '余额：{value}',
      bonusLine: '赠金：{value}',
      tokensLine: '当前会话 Token：{value}',
      breakdownLine: '输入 {input} · 缓存读取 {cacheRead} · 缓存写入 {cacheWrite} · 输出 {output}',
      tokensUnavailableLine: '当前会话 Token：—（等待用量数据）',
      refreshedAtLine: '更新于 {time}',
      refreshing: '正在刷新余额…',
      clickToRefresh: '点击刷新余额',
    }

    // Only --dsw-alias-* / --dsw-* tokens are used, so both themes follow the host.
    const CSS = [
      '.dsh-btm-bar{display:flex;align-items:center;box-sizing:border-box;width:100%;height:30px;min-width:0;padding:0 8px;overflow:hidden;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);font-family:inherit}',
      '.dsh-btm-pill{display:inline-flex;align-items:center;gap:12px;height:24px;min-width:0;max-width:100%;margin:0;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:18px;text-align:left;cursor:pointer}',
      '@media (hover:hover){.dsh-btm-pill:hover{background-color:var(--dsw-alias-interactive-bg-hover)}}',
      '.dsh-btm-pill:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:-1px}',
      '.dsh-btm-pair{display:inline-flex;align-items:baseline;gap:6px;min-width:0;white-space:nowrap}',
      '.dsh-btm-label{flex:none;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.dsh-btm-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:18px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.01em}',
      '.dsh-btm-divider{flex:none;width:1px;height:12px;background:var(--dsw-alias-border-l1)}',
      '.dsh-btm-placeholder{color:var(--dsw-alias-label-secondary);font-weight:500}',
      '.dsh-btm-note{flex:none;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;white-space:nowrap}',
      '.dsh-btm-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}',
      '.dsh-btm-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
      '.dsh-btm-pill[data-refreshing="true"] .dsh-btm-balance-value{opacity:.55}',
    ].join('')

    /** A small identity-stable observable snapshot, consumed by slot selector hooks. */
    function createStore(initial) {
      let snapshot = initial
      const listeners = new Set()
      return {
        getSnapshot() { return snapshot },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          if (Object.is(snapshot, next)) return
          snapshot = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

    const emptyUsage = {
      ready: false, sessionId: null, total: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0,
    }

    function usageFromList(list) {
      const next = { ...emptyUsage }
      if (!list || !list.byId) return next
      let main
      for (const id of Object.keys(list.byId)) {
        const row = list.byId[id]
        if (row && (row.retainedBy?.mainView ?? 0) > 0) { main = row; break }
      }
      if (!main) {
        // No Session selected: the session total is genuinely zero.
        next.ready = list.phase === 'ready'
        return next
      }
      next.sessionId = main.id ?? null
      const store = list.projectionsBySession?.[main.id]
      const buckets = store?.values?.tokenUsage ?? main.projectionValues?.tokenUsage
      if (!buckets || typeof buckets !== 'object') return next
      next.input = positive(buckets.uncachedInputTokens)
      next.cacheRead = positive(buckets.cacheReadTokens)
      next.cacheWrite = positive(buckets.cacheWriteTokens)
      next.output = positive(buckets.outputTokens)
      next.total = next.input + next.cacheRead + next.cacheWrite + next.output
      next.ready = true
      return next
    }

    function aggregateTokens(list) {
      if (!list || !list.byId) return 0
      let total = 0
      for (const id of Object.keys(list.byId)) {
        const store = list.projectionsBySession?.[id]
        const buckets = store?.values?.tokenUsage ?? list.byId[id]?.projectionValues?.tokenUsage
        if (buckets) {
          total += positive(buckets.uncachedInputTokens) + positive(buckets.cacheReadTokens)
            + positive(buckets.cacheWriteTokens) + positive(buckets.outputTokens)
        }
      }
      return total
    }

    function sameUsage(a, b) {
      return a.ready === b.ready && a.sessionId === b.sessionId && a.total === b.total
        && a.input === b.input && a.cacheRead === b.cacheRead && a.cacheWrite === b.cacheWrite
        && a.output === b.output
    }

    function formatter(locale, options) {
      try { return new Intl.NumberFormat(locale || undefined, options) } catch {}
      try { return new Intl.NumberFormat('en', options) } catch {}
      return null
    }

    function formatCount(value, locale, compact) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      const opts = compact && Math.abs(number) >= 10000
        ? { notation: 'compact', maximumFractionDigits: 1 }
        : { maximumFractionDigits: 0 }
      const f = formatter(locale, opts)
      return f ? f.format(number) : String(number)
    }

    function currencySymbol(currency) {
      if (currency === 'CNY') return '¥'
      if (currency === 'USD') return '$'
      return typeof currency === 'string' && currency ? currency + ' ' : ''
    }

    function formatCurrency(raw, currency, locale, compact) {
      const number = Number(raw)
      const symbol = currencySymbol(currency)
      if (!Number.isFinite(number)) return typeof raw === 'string' && raw ? raw : '—'
      const sign = number < 0 ? '-' : ''
      const absolute = Math.abs(number)
      if (compact && absolute >= 1000) {
        const f = formatter(locale, { notation: 'compact', maximumFractionDigits: 1 })
        return sign + symbol + (f ? f.format(absolute) : String(absolute))
      }
      if (number === 0) return symbol + '0.00'
      if (number > 0 && number < 0.01) return '<' + symbol + '0.01'
      if (number < 0 && number > -0.01) return '-' + symbol + '0.01'
      const f = formatter(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      return sign + symbol + (f ? f.format(absolute) : absolute.toFixed(2))
    }

    function formatWallets(wallets, locale, compact) {
      if (!Array.isArray(wallets) || wallets.length === 0) return ''
      const list = compact ? wallets.slice(0, 1) : wallets
      return list.map(wallet => formatCurrency(wallet?.balance, wallet?.currency, locale, compact)).join(' · ')
    }

    function Meter(props) {
      const { t, useBalance, useUsage, useLocale, refresh } = props
      const balance = useBalance(value => value)
      const usage = useUsage(value => value)
      const locale = useLocale(value => value)

      const wallets = Array.isArray(balance.wallets) ? balance.wallets : []
      const bonusWallets = Array.isArray(balance.bonusWallets) ? balance.bonusWallets : []
      const hasBalance = balance.status === 'ready' && wallets.length > 0
      let balanceText
      if (hasBalance) balanceText = formatWallets(wallets, locale, false)
      else if (balance.status === 'signed-out') balanceText = t('signedOutShort')
      else if (balance.status === 'failed') balanceText = t('failedShort')
      else if (balance.status === 'unavailable') balanceText = t('unavailableShort')
      else balanceText = t('loadingShort')
      const tokensText = usage.ready ? formatCount(usage.total, locale, false) : '—'

      const positiveBonus = bonusWallets.filter(wallet => {
        const value = Number(wallet?.balance)
        return !Number.isFinite(value) || value > 0
      })

      const lines = []
      if (hasBalance) {
        lines.push(t('balanceLine', { value: balanceText }))
        if (positiveBonus.length > 0) {
          lines.push(t('bonusLine', { value: formatWallets(positiveBonus, locale, false) }))
        }
        if (balance.stale === true) lines.push(t('staleHint'))
      } else if (balance.status === 'signed-out') {
        lines.push(t('signedOutHint'))
      } else if (balance.status === 'failed') {
        lines.push(t('failedHint'))
      } else if (balance.status === 'unavailable') {
        lines.push(t('unavailableHint'))
      } else {
        lines.push(t('loadingHint'))
      }

      if (usage.ready) {
        lines.push(t('tokensLine', { value: tokensText }))
        lines.push(t('breakdownLine', {
          input: formatCount(usage.input, locale),
          cacheRead: formatCount(usage.cacheRead, locale),
          cacheWrite: formatCount(usage.cacheWrite, locale),
          output: formatCount(usage.output, locale),
        }))
      } else {
        lines.push(t('tokensUnavailableLine'))
      }

      let updateText = ''
      if (hasBalance && balance.updatedAt > 0) {
        try {
          updateText = t('refreshedAtLine', {
            time: new Date(balance.updatedAt).toLocaleTimeString(locale || undefined, {
              hour: '2-digit', minute: '2-digit', second: '2-digit',
            }),
          })
        } catch {
          updateText = t('refreshedAtLine', { time: new Date(balance.updatedAt).toLocaleTimeString() })
        }
        lines.push(updateText)
      }
      if (hasBalance) lines.push(balance.refreshing ? t('refreshing') : t('clickToRefresh'))
      const tooltip = lines.join('\n')
      const announcement = hasBalance
        ? t('balanceLine', { value: balanceText }) + (balance.stale === true ? ' ' + t('staleShort') : '')
        : lines[0]

      return h(
        'div',
        { className: 'dsh-btm-bar' },
        h('style', { 'data-dsh-btm': '' }, CSS),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-btm-pill',
            title: tooltip,
            'aria-label': tooltip,
            'aria-busy': balance.refreshing ? true : undefined,
            'data-refreshing': balance.refreshing ? 'true' : 'false',
            'data-balance-status': balance.status,
            onClick: () => { void refresh() },
          },
          h(
            'span',
            { className: 'dsh-btm-pair' },
            h('span', { className: 'dsh-btm-label' }, t('balance')),
            h(
              'span',
              { className: hasBalance ? 'dsh-btm-value dsh-btm-balance-value' : 'dsh-btm-value dsh-btm-balance-value dsh-btm-placeholder' },
              balanceText,
            ),
            hasBalance && balance.stale === true
              ? h('span', { className: 'dsh-btm-note' }, t('staleShort'))
              : null,
          ),
          h('span', { className: 'dsh-btm-divider', 'aria-hidden': 'true' }),
          h(
            'span',
            { className: 'dsh-btm-pair' },
            h('span', { className: 'dsh-btm-label' }, t('tokens')),
            h(
              'span',
              { className: usage.ready ? 'dsh-btm-value' : 'dsh-btm-value dsh-btm-placeholder' },
              tokensText,
            ),
          ),
          updateText === ''
            ? null
            : h('span', { className: 'dsh-btm-divider', 'aria-hidden': 'true' }),
          updateText === ''
            ? null
            : h('span', { className: 'dsh-btm-meta' }, updateText),
        ),
        h('span', { className: 'dsh-btm-sr', role: 'status', 'aria-live': 'polite' }, announcement),
      )
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'remote', 'remote.account', 'remoteAccess'],

      apply(ctx) {
        const balance = createStore({
          status: 'loading', wallets: [], bonusWallets: [], updatedAt: 0,
          refreshing: false, stale: false,
        })
        const usage = createStore({ ...emptyUsage })
        const locale = createStore(ctx.locale.getSnapshot().active)

        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'balance-token-meter: dictionaries')
        ctx.effect(() => ctx.locale.subscribe(() => {
          const next = ctx.locale.getSnapshot().active
          if (locale.getSnapshot() !== next) locale.set(next)
        }), 'balance-token-meter: active locale')

        let currentAccess = false
        let requestSeq = 0
        let inflight
        let pendingRefresh = false
        let refreshTimer
        let lastAttemptAt = 0
        let lastAggregate

        const patchBalance = patch => { balance.set({ ...balance.getSnapshot(), ...patch }) }

        function clientMetadata() {
          const activeLocale = ctx.locale.getSnapshot().active
          const accountUi = ctx.get('accountUi')
          if (accountUi && typeof accountUi.clientMetadata === 'function') {
            try {
              const metadata = accountUi.clientMetadata(activeLocale)
              if (metadata) return metadata
            } catch {}
          }
          let version
          try {
            version = typeof process !== 'undefined' && process && process.env
              ? process.env.DSH_CLIENT_VERSION : undefined
          } catch {}
          if (typeof version !== 'string' || version === '') version = '0.0.0'
          return {
            version,
            locale: activeLocale,
            timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
          }
        }

        async function runRefresh(seq) {
          try {
            const account = ctx.remote && ctx.remote.account
            if (!account || typeof account.getBalance !== 'function') {
              if (seq === requestSeq) patchBalance({ status: 'unavailable', refreshing: false, stale: false })
              return
            }
            const result = await account.getBalance(clientMetadata())
            if (seq !== requestSeq) return
            if (!result || !result.ok) {
              const current = balance.getSnapshot()
              if (current.status === 'ready') patchBalance({ refreshing: false, stale: true })
              else patchBalance({ status: 'failed', refreshing: false, stale: false })
              return
            }
            const value = result.value
            if (value === null) {
              balance.set({
                status: 'signed-out', wallets: [], bonusWallets: [], updatedAt: 0,
                refreshing: false, stale: false,
              })
              return
            }
            if (value.status === 'ready') {
              balance.set({
                status: 'ready',
                wallets: Array.isArray(value.value) ? value.value : [],
                bonusWallets: Array.isArray(value.bonusWallets) ? value.bonusWallets : [],
                updatedAt: Date.now(),
                refreshing: false,
                stale: false,
              })
              return
            }
            const current = balance.getSnapshot()
            if (current.status === 'ready') patchBalance({ refreshing: false, stale: true })
            else patchBalance({ status: 'failed', refreshing: false, stale: false })
          } catch (error) {
            if (seq !== requestSeq) return
            console.error('[balance-token-meter] balance refresh failed', error)
            const current = balance.getSnapshot()
            if (current.status === 'ready') patchBalance({ refreshing: false, stale: true })
            else patchBalance({ status: 'failed', refreshing: false, stale: false })
          }
        }

        function refreshBalance() {
          if (!currentAccess) return Promise.resolve()
          if (inflight) {
            pendingRefresh = true
            return inflight
          }
          const seq = ++requestSeq
          lastAttemptAt = Date.now()
          if (!balance.getSnapshot().refreshing) patchBalance({ refreshing: true })
          const task = runRefresh(seq).finally(() => {
            if (inflight === task) inflight = undefined
            if (pendingRefresh) {
              pendingRefresh = false
              if (currentAccess) void refreshBalance()
            }
          })
          inflight = task
          return task
        }

        function scheduleRefresh() {
          if (!currentAccess) return
          if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
          refreshTimer = window.setTimeout(() => {
            refreshTimer = undefined
            if (currentAccess) void refreshBalance()
          }, USAGE_DEBOUNCE_MS)
        }

        function syncUsage() {
          const list = ctx.sessions.list.getSnapshot()
          const next = usageFromList(list)
          if (!sameUsage(usage.getSnapshot(), next)) usage.set(next)
          const aggregate = aggregateTokens(list)
          if (lastAggregate !== undefined && aggregate !== lastAggregate) scheduleRefresh()
          lastAggregate = aggregate
        }

        function handleAccountChange() {
          const accountUi = ctx.get('accountUi')
          const view = accountUi && typeof accountUi.getSnapshot === 'function'
            ? accountUi.getSnapshot().view : undefined
          if (view && view.status !== 'credential-stored') {
            requestSeq += 1
            inflight = undefined
            pendingRefresh = false
            balance.set({
              status: 'signed-out', wallets: [], bonusWallets: [], updatedAt: 0,
              refreshing: false, stale: false,
            })
            return
          }
          if (view) void refreshBalance()
        }

        ctx.remoteAccess.whenAccess('account/watch', () => {
          currentAccess = true
          pendingRefresh = false
          const disposers = []

          const offChange = ctx.on('account-ui/change', handleAccountChange)
          if (typeof offChange === 'function') disposers.push(offChange)
          const offRefresh = ctx.on('account-ui/refresh', () => { void refreshBalance() })
          if (typeof offRefresh === 'function') disposers.push(offRefresh)

          const maybeRefresh = () => {
            if (document.hidden) return
            if (Date.now() - lastAttemptAt < FOCUS_THROTTLE_MS) return
            void refreshBalance()
          }
          window.addEventListener('focus', maybeRefresh)
          document.addEventListener('visibilitychange', maybeRefresh)
          disposers.push(() => window.removeEventListener('focus', maybeRefresh))
          disposers.push(() => document.removeEventListener('visibilitychange', maybeRefresh))

          const timer = window.setInterval(() => {
            if (!document.hidden) void refreshBalance()
          }, POLL_MS)
          disposers.push(() => window.clearInterval(timer))

          const accountUi = ctx.get('accountUi')
          const view = accountUi && typeof accountUi.getSnapshot === 'function'
            ? accountUi.getSnapshot().view : undefined
          if (view && view.status !== 'credential-stored') {
            balance.set({
              status: 'signed-out', wallets: [], bonusWallets: [], updatedAt: 0,
              refreshing: false, stale: false,
            })
          } else {
            void refreshBalance()
          }

          return () => {
            currentAccess = false
            requestSeq += 1
            inflight = undefined
            pendingRefresh = false
            for (let i = disposers.length - 1; i >= 0; i -= 1) {
              try { disposers[i]() } catch {}
            }
            balance.set({
              status: 'unavailable', wallets: [], bonusWallets: [], updatedAt: 0,
              refreshing: false, stale: false,
            })
          }
        })

        ctx.effect(() => {
          syncUsage()
          const unsubscribe = ctx.sessions.list.subscribe(syncUsage)
          return () => {
            unsubscribe()
            if (refreshTimer !== undefined) {
              window.clearTimeout(refreshTimer)
              refreshTimer = undefined
            }
          }
        }, 'balance-token-meter: session token usage')

        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          locale: NS,
          inject: () => ({
            hooks: { balance, usage, locale },
            refresh: () => refreshBalance(),
          }),
        }, Meter))
      },
    }
  },
})
