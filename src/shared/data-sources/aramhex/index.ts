export type AramhexBand = 'casual' | 'mid' | 'high'

export interface AramhexHeroStats {
  championId: number
  games: number
  wins: number
  winRate: number
  rank: number
  total: number
  lowSample: boolean
  band: AramhexBand | null
}

export interface AramhexAugmentStats {
  augmentId: number
  games: number
  wins: number
  winRate: number
  lowSample: boolean
  band: AramhexBand | null
}

export interface AramhexCoreBuild {
  games: number
  wins: number
  winRate: number
  itemIds: number[]
}

export interface AramhexDestinyItems {
  items: Array<{ itemId: number; games: number; wins: number; winRate: number }>
  band: AramhexBand | null
}

export interface AramhexDatasetVersion {
  patch: string
  snapshotAt: string
  sequence: number
}

interface AramhexManifest {
  schema_version: number
  patch: string
  snapshot_at: string
  seq: number
  path: string
  files: Record<string, { sha256: string; size: number }>
}

interface AramhexStatsRow {
  games: number
  wins: number
  win_rate: number
  rank?: number
  low_sample?: boolean
}

const RAW_BASE = 'https://raw.githubusercontent.com/czgreat/aramhex-data/main'
const API_BASE = 'https://api.github.com/repos/czgreat/aramhex-data/contents'
const MAX_JSON_BYTES = 8 * 1024 * 1024
const CACHE_DURATION_MS = 10 * 60 * 1000

const cache = new Map<string, { expiresAt: number; checksum?: string; value: unknown }>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isManifest(value: unknown): value is AramhexManifest {
  if (!isRecord(value) || !isRecord(value.files)) {
    return false
  }

  return (
    value.schema_version === 1 &&
    typeof value.path === 'string' &&
    /^patches\/\d+\.\d+\/normal$/.test(value.path) &&
    typeof value.patch === 'string' &&
    typeof value.snapshot_at === 'string' &&
    typeof value.seq === 'number'
  )
}

function parseStatsRow(value: unknown): AramhexStatsRow | null {
  if (!isRecord(value)) {
    return null
  }

  const { games, wins, win_rate, rank, low_sample } = value
  if (
    typeof games !== 'number' ||
    !Number.isInteger(games) ||
    games <= 0 ||
    typeof wins !== 'number' ||
    !Number.isInteger(wins) ||
    wins < 0 ||
    wins > games ||
    typeof win_rate !== 'number' ||
    !Number.isFinite(win_rate) ||
    win_rate < 0 ||
    win_rate > 1
  ) {
    return null
  }

  return {
    games,
    wins,
    win_rate,
    ...(typeof rank === 'number' ? { rank } : {}),
    ...(typeof low_sample === 'boolean' ? { low_sample } : {})
  }
}

function toVersion(manifest: AramhexManifest): AramhexDatasetVersion {
  return {
    patch: manifest.patch,
    snapshotAt: manifest.snapshot_at,
    sequence: manifest.seq
  }
}

function toBandFile(band: AramhexBand | null, file: string) {
  return band ? `bands/${band}/${file}` : file
}

function toStatsRow(
  championId: number,
  stats: AramhexStatsRow,
  total: number,
  band: AramhexBand | null
): AramhexHeroStats {
  return {
    championId,
    games: stats.games,
    wins: stats.wins,
    winRate: stats.win_rate,
    rank: stats.rank ?? 0,
    total,
    lowSample: stats.low_sample ?? false,
    band
  }
}

export class AramhexDataSource {
  async loadHeroes(championIds: readonly number[], band: AramhexBand | null, signal: AbortSignal) {
    const manifest = await this._loadManifest(signal)
    const selectedTable = await this._loadTable(manifest, 'heroes.json', band, signal)
    const selectedBand = selectedTable.band
    let allTable: Record<string, unknown> | null = null

    if (
      selectedBand !== null &&
      championIds.some((id) => !parseStatsRow(selectedTable.table[id]))
    ) {
      allTable = await this._loadTable(manifest, 'heroes.json', null, signal).then(
        (result) => result.table
      )
    }

    const rows: Record<number, AramhexHeroStats> = {}

    for (const championId of championIds) {
      const selected = parseStatsRow(selectedTable.table[championId])
      const overall = selectedBand === null ? null : parseStatsRow(allTable?.[championId])
      const stats = selected ?? overall

      if (stats) {
        const total = Object.keys(selected ? selectedTable.table : (allTable ?? {})).length
        rows[championId] = toStatsRow(championId, stats, total, selected ? selectedBand : null)
      }
    }

    return { version: toVersion(manifest), rows }
  }

  async loadAugments(championId: number, band: AramhexBand | null, signal: AbortSignal) {
    const manifest = await this._loadManifest(signal)
    const selectedTable = await this._loadTable(manifest, 'hero_augments.json', band, signal)
    const selectedBand = selectedTable.band
    const selected = isRecord(selectedTable.table[championId])
      ? (selectedTable.table[championId] as Record<string, unknown>)
      : {}
    let overall: Record<string, unknown> = {}

    if (selectedBand !== null) {
      try {
        const allTable = await this._loadTable(manifest, 'hero_augments.json', null, signal)
        const champion = allTable.table[championId]
        overall = isRecord(champion) ? champion : {}
      } catch (error) {
        if (signal.aborted || !Object.keys(selected).length) throw error
      }
    }

    const rows = Object.entries({ ...overall, ...selected }).flatMap(([id, value]) => {
      const stats = parseStatsRow(value) ?? parseStatsRow(overall[id])
      if (!stats || !/^\d+$/.test(id)) {
        return []
      }

      return [
        {
          augmentId: Number(id),
          games: stats.games,
          wins: stats.wins,
          winRate: stats.win_rate,
          lowSample: stats.low_sample ?? false,
          band: parseStatsRow(selected[id]) ? selectedBand : null
        }
      ]
    })

    return { version: toVersion(manifest), rows }
  }

  async loadCoreBuilds(championId: number, signal: AbortSignal) {
    const manifest = await this._loadManifest(signal)
    const { table } = await this._loadTable(manifest, 'core_builds.json', null, signal)
    const value = table[championId]

    if (!Array.isArray(value)) {
      return { version: toVersion(manifest), builds: [] as AramhexCoreBuild[] }
    }

    const builds = value.flatMap((row) => {
      if (!isRecord(row) || !Array.isArray(row.items) || row.ordered !== true) {
        return []
      }

      const stats = parseStatsRow({
        games: row.games,
        wins: row.wins,
        win_rate: row.win
      })
      const itemIds = row.items.map(Number)

      if (
        !stats ||
        itemIds.length !== 3 ||
        itemIds.some((id) => !Number.isInteger(id) || id <= 0)
      ) {
        return []
      }

      return [{ games: stats.games, wins: stats.wins, winRate: stats.win_rate, itemIds }]
    })

    return { version: toVersion(manifest), builds }
  }

  async loadDestinyItems(
    championId: number,
    band: AramhexBand | null,
    signal: AbortSignal
  ): Promise<{ version: AramhexDatasetVersion; data: AramhexDestinyItems }> {
    const manifest = await this._loadManifest(signal)
    const selected = await this._loadTable(manifest, 'hero_augment_items.json', band, signal)
    const champion = selected.table[championId]
    const value = isRecord(champion) ? champion['3081'] : null
    const items = isRecord(value) && Array.isArray(value.items) ? value.items : []
    if (selected.band && !items.length) return this.loadDestinyItems(championId, null, signal)

    return {
      version: toVersion(manifest),
      data: {
        items: items.flatMap((row) => {
          if (!isRecord(row)) {
            return []
          }

          const itemId = Number(row.item)
          const stats = parseStatsRow({
            games: row.games,
            wins: row.wins,
            win_rate:
              typeof row.games === 'number' && row.games > 0 && typeof row.wins === 'number'
                ? row.wins / row.games
                : Number.NaN
          })

          return stats && Number.isInteger(itemId) && itemId > 0
            ? [{ itemId, games: stats.games, wins: stats.wins, winRate: stats.win_rate }]
            : []
        }),
        band: selected.band
      }
    }
  }

  private async _loadManifest(signal: AbortSignal) {
    const manifest = await this._requestJson(`${RAW_BASE}/latest.json`, signal)
    if (!isManifest(manifest)) {
      throw new Error('AramHex 数据清单格式无效')
    }

    return manifest
  }

  private async _loadTable(
    manifest: AramhexManifest,
    file: string,
    band: AramhexBand | null,
    signal: AbortSignal
  ) {
    const selectedName = toBandFile(band, file)

    if (band && manifest.files[selectedName]) {
      try {
        const table = await this._requestTable(manifest, selectedName, signal)
        return { band, table }
      } catch {
        signal.throwIfAborted()
      }
    }

    return { band: null, table: await this._requestTable(manifest, file, signal) }
  }

  private async _requestTable(manifest: AramhexManifest, file: string, signal: AbortSignal) {
    const expected = manifest.files[file]
    if (
      !expected ||
      typeof expected.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(expected.sha256) ||
      !Number.isInteger(expected.size) ||
      expected.size <= 0 ||
      expected.size > MAX_JSON_BYTES
    ) {
      throw new Error(`AramHex 数据清单中的 ${file} 无效`)
    }

    const url = `${RAW_BASE}/${manifest.path}/${file}`
    const value = await this._requestJson(url, signal, expected)
    if (!isRecord(value)) {
      throw new Error(`AramHex ${file} 的数据格式无效`)
    }

    return value
  }

  private async _requestJson(
    url: string,
    signal: AbortSignal,
    expected?: { sha256: string; size: number }
  ) {
    const cached = cache.get(url)
    if (cached && cached.expiresAt > Date.now() && cached.checksum === expected?.sha256) {
      return cached.value
    }

    const read = async (source: string, timeout: number) => {
      const response = await fetch(source, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
        headers: { Accept: 'application/vnd.github.raw+json' },
        cache: 'no-cache',
        credentials: 'omit'
      })
      if (!response.ok) {
        throw new Error(`AramHex 数据请求失败：HTTP ${response.status}`)
      }

      const bytes = await response.arrayBuffer()
      if (bytes.byteLength > MAX_JSON_BYTES || (expected && bytes.byteLength !== expected.size)) {
        throw new Error('AramHex 数据大小与清单不符')
      }

      if (expected) {
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        const checksum = Array.from(new Uint8Array(digest), (value) =>
          value.toString(16).padStart(2, '0')
        ).join('')

        if (checksum !== expected.sha256) {
          throw new Error('AramHex 数据 SHA-256 校验失败')
        }
      }

      return JSON.parse(new TextDecoder().decode(bytes)) as unknown
    }

    const value = await read(url, 5000).catch(() => {
      signal.throwIfAborted()
      return read(`${url.replace(RAW_BASE, API_BASE)}?ref=main`, 12000)
    })
    cache.set(url, { expiresAt: Date.now() + CACHE_DURATION_MS, checksum: expected?.sha256, value })

    return value
  }
}
