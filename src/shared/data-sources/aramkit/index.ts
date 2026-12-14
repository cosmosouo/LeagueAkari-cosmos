import { z } from 'zod'

const base = 'https://data.aramkit.cn'
const rate = z.number().min(0).max(1)
const id = z.number().int().positive()
const stageRow = z.object({
  id,
  sampleCount: id,
  tier: z.string().max(6),
  winRate: rate,
  pickRate: rate
})
const pair = z.object({ augmentIds: z.tuple([id, id]), sampleCount: id, winRate: rate })
const versionList = z.object({
  latest: z.string(),
  versions: z.array(z.object({ version: z.string(), dataPath: z.string() }))
})
const championDetails = z.object({
  champion: z.object({ id, stats: z.object({ winRate: rate }) }),
  augments: z.object({
    all: z.array(stageRow),
    stages: z.record(z.string(), z.array(stageRow))
  }),
  augmentCombinations: z.array(pair).default([])
})

export type AramkitDetails = z.infer<typeof championDetails>

async function read(path: string, signal: AbortSignal) {
  const response = await fetch(`${base}/${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
    credentials: 'omit'
  })
  if (!response.ok) throw new Error(`ARAMKit HTTP ${response.status}`)
  return response.json()
}

// ARAMKit's high bracket covers a different population than AramHex's top 5%.
// Use the all-player dataset for stage effects and joint samples only.
export async function loadAramkitDetails(championId: number, signal: AbortSignal) {
  const versions = versionList.parse(await read('data/versions.json', signal))
  const path = versions.versions.find((item) => item.version === versions.latest)?.dataPath
  if (!path || !/^data\/[\w.-]+$/.test(path)) throw new Error('Invalid ARAMKit version')
  const details = championDetails.parse(
    await read(`${path}/stats/all/champion-details/${championId}.json`, signal)
  )
  if (details.champion.id !== championId) throw new Error('Wrong ARAMKit champion')
  return details
}
