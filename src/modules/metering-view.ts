import type { MeteringState } from './metering'
import { getString } from '../utils/locale'

const pricingURL = 'https://www.jianguoyun.com/s/pricing?utm_campaign=TR_UQbXchxp&utm_content=&utm_medium=%E5%9D%9A%E6%9E%9C%E4%BA%91&utm_source=CH_bp5O3GDt&utm_term='

function bytes(value: bigint) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  let index = 0
  while (value >= 1024n ** BigInt(index + 1) && index < units.length - 1)
    index++
  const amount = Number(value) / 1024 ** index
  return `${amount.toLocaleString(Zotero.locale, { maximumFractionDigits: 2 })} ${units[index]}`
}

export function renderUsage(container: Element, state: MeteringState | undefined, onReauthorize: () => void) {
  container.replaceChildren()
  if (!state)
    return
  const { data, error } = state

  function add(parent: Element, className: string, text = '') {
    const node = container.ownerDocument!.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement
    node.className = className
    node.textContent = text
    parent.append(node)
    return node
  }

  function meter(label: string, { used, total, full }: { used: bigint, total: bigint, full: boolean }) {
    const block = add(container, full && !error ? 'nutstore-full' : '')
    const row = add(block, 'nutstore-meter-row')
    add(row, '', label)
    add(row, 'nutstore-amount', getString('meter-usage', { args: { used: bytes(used), total: bytes(total) } }))
    if (total === 0n) {
      add(block, 'nutstore-meter-note', getString('meter-zero-quota'))
      return
    }
    const track = add(block, 'nutstore-track')
    const fill = add(track, 'nutstore-fill')
    fill.style.width = `${Math.min(100, Number(used) / Number(total) * 100)}%`
  }

  function warning(title: string, description?: string, action?: { label: string, run: () => void, className?: string }) {
    const box = add(container, 'nutstore-warning')
    const copy = add(box, '')
    add(copy, 'nutstore-warning-title', title)
    if (description)
      add(copy, '', description)
    if (action) {
      const button = container.ownerDocument!.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement
      button.type = 'button'
      button.textContent = action.label
      if (action.className)
        button.className = action.className
      button.addEventListener('click', action.run)
      box.append(button)
    }
  }

  function estimatedDate(timestamp: number, updated: number) {
    const date = new Date(timestamp)
    if (!Number.isNaN(date.getTime()))
      return date.toLocaleDateString(Zotero.locale)
    const days = Math.floor((timestamp - updated) / 86400000)
    return new Intl.RelativeTimeFormat(Zotero.locale).format(days, 'day')
  }

  if (error && data)
    add(container, 'nutstore-meter-note', getString('meter-last-result'))

  if (data?.kind === 'free') {
    const { up, down, reset } = data
    meter(getString('meter-upload'), up)
    meter(getString('meter-download'), down)
    add(container, 'nutstore-meter-note', getString('meter-reset', { args: { date: estimatedDate(reset, data.updated) } }))
    if (!error && (up.full || down.full)) {
      const title = up.full && down.full ? 'meter-both-full' : up.full ? 'meter-upload-full' : 'meter-download-full'
      warning(getString(title), getString('meter-wait'), { label: getString('meter-upgrade'), run: () => Zotero.launchURL(pricingURL) })
    }
  }
  else if (data?.kind === 'paid') {
    const { team, storage, expires } = data
    meter(getString(team ? 'meter-personal' : 'meter-storage'), storage)
    if (expires !== null)
      add(container, 'nutstore-meter-note', getString('meter-expires', { args: { date: estimatedDate(expires, data.updated) } }))
    const action = team ? undefined : { label: getString('meter-purchase'), run: () => Zotero.launchURL(pricingURL) }
    if (!error && expires === null) {
      const renewal = getString(team ? 'meter-team-renew' : 'meter-renew')
      const exhausted = getString(team ? 'meter-personal-full-also' : 'meter-storage-full-also')
      warning(getString('meter-expired'), storage.full ? `${exhausted} ${renewal}` : renewal, action)
    }
    else if (!error && storage.full) {
      warning(getString('meter-full'), getString(team ? 'meter-team-clean' : 'meter-clean'), action)
    }
  }

  if (error === 'meter-unauthorized') {
    warning(getString(error), getString('meter-reauthorize-description'), {
      label: getString('meter-reauthorize'),
      run: onReauthorize,
      className: 'nutstore-reauthorize',
    })
  }
  else if (error === 'meter-busy') {
    warning(getString(error), getString('meter-busy-description'), {
      label: getString('meter-access-limits'),
      run: () => Zotero.launchURL('https://help.jianguoyun.com/?p=2064'),
    })
  }
  else if (error) {
    warning(getString(data ? error : 'meter-unavailable-initial'))
  }
  else if (data?.kind === 'frozen') {
    warning(getString('meter-frozen'), getString('meter-frozen-description'), {
      label: getString('meter-open-website'),
      run: () => Zotero.launchURL('https://www.jianguoyun.com/'),
    })
  }
  else if (!data) {
    add(container, 'nutstore-meter-note', getString('meter-loading'))
  }
}
