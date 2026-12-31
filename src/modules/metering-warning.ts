import type { MeteringState } from './metering'
import { getString } from '../utils/locale'

const pricingURL = 'https://www.jianguoyun.com/s/pricing?utm_campaign=TR_UQbXchxp&utm_content=&utm_medium=%E5%9D%9A%E6%9E%9C%E4%BA%91&utm_source=CH_bp5O3GDt&utm_term='

export interface AccountWarning {
  title: string
  description: string
  action?: { label: string, url: string }
}

export function getAccountWarning(data: NonNullable<MeteringState['data']>): AccountWarning | undefined {
  if (data.kind === 'frozen') {
    return {
      title: getString('meter-frozen'),
      description: getString('meter-frozen-description'),
      action: { label: getString('meter-open-website'), url: 'https://www.jianguoyun.com/' },
    }
  }
  if (data.kind === 'free') {
    const { up, down } = data
    if (!up.full && !down.full)
      return
    const title = up.full && down.full ? 'meter-both-full' : up.full ? 'meter-upload-full' : 'meter-download-full'
    return {
      title: getString(title),
      description: getString('meter-wait'),
      action: { label: getString('meter-upgrade'), url: pricingURL },
    }
  }

  const { team, storage, expires } = data
  const action = team ? undefined : { label: getString('meter-purchase'), url: pricingURL }
  if (expires === null) {
    const renewal = getString(team ? 'meter-team-renew' : 'meter-renew')
    const exhausted = getString(team ? 'meter-personal-full-also' : 'meter-storage-full-also')
    return {
      title: getString('meter-expired'),
      description: storage.full ? `${exhausted} ${renewal}` : renewal,
      action,
    }
  }
  if (storage.full) {
    return {
      title: getString('meter-full'),
      description: getString(team ? 'meter-team-clean' : 'meter-clean'),
      action,
    }
  }
}
